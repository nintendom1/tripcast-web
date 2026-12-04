import { useEffect, useRef, useState, type RefObject } from "react";
import { useMutation } from "convex/react";
import { tripcastApi } from "../../../convex/tripcastApi";
import { useDebugLogger } from "../../../debug/useDebugLogger";
import {
  evaluateBreadcrumbSample,
  SAMPLER_CONFIGS,
  type BreadcrumbSamplerState,
  type GeoFix,
} from "../../../lib/breadcrumbSampler";
import { pushRecentFix, type RecentFix } from "../../../lib/pendingFixesBuffer";
import { useSamplerMode } from "../../../lib/samplerMode";
import { isAdaptiveNativeTrackingActive } from "../../../native/locationWatcher";
import {
  getNativePublishingTags,
  isNativePublishingReady,
  subscribeNativePublishingTags,
} from "../../../native/nativePublishingSignal";
import { decideMarkerPublish, jsShouldSend, type LastSentLocation } from "./decisions";
import { newClientSampleId, samePublishingTags, type Fix, type PublishingTags } from "./fix";

type LocationPublisherOptions = {
  token: string;
  role: string;
  trailStatus: unknown;
  liveTrailEnabled: boolean;
  latestSample: { lat: number; lon: number; sampledAt: number } | null | undefined;
  isLocationSharingRef: RefObject<boolean>;
  liveTrailEnabledRef: RefObject<boolean>;
  liveTrailCanRecordRef: RefObject<boolean>;
  isAppActiveRef: RefObject<boolean>;
  /** True while the cloaking zones are unknown: nothing is sent. */
  isHeld: () => boolean;
  isInsideCloakingZone: (lat: number, lon: number) => boolean;
  /** Follows watcher fixes only, so it can differ from a position test. */
  insideCloakingZoneRef: RefObject<boolean>;
};

/** The JavaScript (browser and Legacy) publisher: owns the sampler state, the last send and both mutations. */
export function useLocationPublisher({
  token,
  role,
  trailStatus,
  liveTrailEnabled,
  latestSample,
  isLocationSharingRef,
  liveTrailEnabledRef,
  liveTrailCanRecordRef,
  isAppActiveRef,
  isHeld,
  isInsideCloakingZone,
  insideCloakingZoneRef,
}: LocationPublisherOptions) {
  const log = useDebugLogger("TripMap", "src/features/map/TripMap.tsx");
  // trip-audit-ok: JS publisher names the shared trip from the bridge's tags
  const updateTravelerLocation = useMutation(tripcastApi.travelerLocations.updateTravelerLocation);
  // trip-audit-ok: JS publisher names the shared trip from the bridge's tags
  const recordLiveTrailSample = useMutation(tripcastApi.liveTrail.travelerRecordLiveTrailSample);

  const tagsRef = useRef<PublishingTags>(null);
  const lastPublishingEpochRef = useRef<number | null>(null);
  const lastSentRef = useRef<LastSentLocation>(null);
  const samplerStateRef = useRef<BreadcrumbSamplerState>({});
  const samplerMode = useSamplerMode();
  const samplerModeRef = useRef(samplerMode);
  const lastRejectionLogAtRef = useRef(0);
  const suppressedRejectionsRef = useRef(0);
  const markerPublishIdRef = useRef(0);
  const trailPublishIdRef = useRef(0);
  const recentFixesRef = useRef<RecentFix[]>([]);
  const [recentFixes, setRecentFixes] = useState<RecentFix[]>([]);

  // The JS publisher sends the tags LivePublishingBridge configures: the shared current trip (never the viewed trip),
  // or its last known identity while the trip state loads or fails; none while multi-trip is off. They are applied
  // when the bridge publishes them, not at the next render, so no fix goes out under stale tags. A new epoch (a switch
  // here, on another device or while closed) stops the publisher in the same step; the bridge turns the preference off.
  useEffect(() => {
    const apply = () => {
      const next = role === "traveler" ? getNativePublishingTags() : null;
      const previousEpoch = lastPublishingEpochRef.current;
      if (next && previousEpoch !== null && previousEpoch !== next.publishingEpoch) {
        isLocationSharingRef.current = false;
        lastSentRef.current = null;
      }
      if (next) lastPublishingEpochRef.current = next.publishingEpoch;
      tagsRef.current = next ? { tripId: next.tripId, publishingEpoch: next.publishingEpoch } : null;
    };
    apply();
    return subscribeNativePublishingTags(apply);
  }, [isLocationSharingRef, role]);

  useEffect(() => {
    if (!trailStatus || latestSample === undefined) return;
    if (latestSample) {
      samplerStateRef.current = {
        ...samplerStateRef.current,
        lastEmitted: {
          lat: latestSample.lat,
          lon: latestSample.lon,
          sampledAt: latestSample.sampledAt,
          // Note: bearing is lost on refresh since the backend doesn't store it,
          // which is acceptable; the next segment will re-establish it.
        },
      };
    } else {
      samplerStateRef.current = {};
    }
  }, [latestSample, liveTrailEnabled, trailStatus]);

  useEffect(() => {
    if (samplerModeRef.current !== samplerMode) {
      samplerModeRef.current = samplerMode;
      samplerStateRef.current = {};
    }
  }, [samplerMode]);

  const javascriptSends = () =>
    jsShouldSend({
      adaptiveTrackingActive: isAdaptiveNativeTrackingActive(),
      publishingReady: isNativePublishingReady(),
    });
  const trailRecording = () => liveTrailEnabledRef.current && liveTrailCanRecordRef.current;
  const tagArgs = (tags: PublishingTags) =>
    tags ? { tripId: tags.tripId, publishingEpoch: tags.publishingEpoch } : {};

  function publishMarker(fix: Fix) {
    // Held fixes are dropped, before the throttle state, so the first fix after the zones load publishes.
    if (isHeld()) return;
    const now = Date.now();
    const { publish, moved, elapsedMs } = decideMarkerPublish(lastSentRef.current, fix, now);
    if (!publish) return;

    lastSentRef.current = { lat: fix.lat, lon: fix.lon, sentAt: now };
    const publishId = ++markerPublishIdRef.current;
    const startedAt = performance.now();
    log.logGps("gps:current-location:publish:attempt", {
      publishId,
      hasAccuracy: typeof fix.accuracy === "number",
      elapsedSincePreviousMs: elapsedMs,
      moved,
      isAppActive: isAppActiveRef.current,
    });
    void updateTravelerLocation({
      token,
      lat: fix.lat,
      lon: fix.lon,
      accuracy: fix.accuracy,
      ...tagArgs(fix.tags),
      clientSampleId: newClientSampleId(),
    })
      .then(() => {
        // The result is always null; the server may have dropped the fix (stale epoch, untagged after a switch).
        // That is "not published", never retried or reported as an error.
        log.logGps("gps:current-location:publish:ack", {
          publishId,
          latencyMs: Math.round(performance.now() - startedAt),
        });
      })
      .catch((error) => {
        log.error("gps:current-location:publish:failure", "error", {
          publishId,
          latencyMs: Math.round(performance.now() - startedAt),
          errorType: error instanceof Error ? error.name : typeof error,
        });
      });
  }

  function publishTrailSample(source: Fix, force: boolean) {
    // Before the sampler state, as for the marker.
    if (isHeld()) return;
    // Never later than this device's clock.
    const fix: GeoFix = {
      lat: source.lat,
      lon: source.lon,
      accuracy: source.accuracy,
      sampledAt: Math.min(source.capturedAt, Date.now()),
    };
    const mode = samplerModeRef.current;
    const { shouldEmit, reason, nextState } =
      evaluateBreadcrumbSample(samplerStateRef.current, fix, SAMPLER_CONFIGS[mode], force);

    samplerStateRef.current = nextState;

    recentFixesRef.current = pushRecentFix(
      recentFixesRef.current,
      {
        lat: fix.lat,
        lon: fix.lon,
        sampledAt: fix.sampledAt,
        outcome: shouldEmit ? "emitted" : "rejected",
      },
      fix.sampledAt,
    );
    setRecentFixes(recentFixesRef.current);

    if (!shouldEmit) {
      suppressedRejectionsRef.current += 1;
      if (fix.sampledAt - lastRejectionLogAtRef.current >= 30_000) {
        log.logGps("gps:live-trail:sampler:rejected", {
          mode,
          reason,
          rejectedSinceLastLog: suppressedRejectionsRef.current,
          force,
        });
        lastRejectionLogAtRef.current = fix.sampledAt;
        suppressedRejectionsRef.current = 0;
      }
      return;
    }

    log.logGps("gps:live-trail:sampler:emitted", { mode, reason, force });

    if (reason === "turn" && nextState.lastEmitted?.bearing !== undefined) {
      log.logGps("gps:live-trail:sampler:turn", {
        bearing: Math.round(nextState.lastEmitted.bearing),
      });
    }

    const publishId = ++trailPublishIdRef.current;
    const startedAt = performance.now();
    log.logGps("gps:live-trail:publish:attempt", {
      publishId,
      mode,
      reason,
      hasAccuracy: typeof fix.accuracy === "number",
      isAppActive: isAppActiveRef.current,
    });
    void recordLiveTrailSample({
      token,
      lat: fix.lat,
      lon: fix.lon,
      accuracy: fix.accuracy,
      sampledAt: fix.sampledAt,
      ...tagArgs(source.tags),
      clientSampleId: newClientSampleId(),
    })
      .then(() => {
        log.logGps("gps:live-trail:publish:ack", {
          publishId,
          latencyMs: Math.round(performance.now() - startedAt),
        });
      })
      .catch((error) => {
        log.error("gps:live-trail:publish:failure", "error", {
          publishId,
          latencyMs: Math.round(performance.now() - startedAt),
          errorType: error instanceof Error ? error.name : typeof error,
        });
      });
  }

  /** A fix just delivered by a watcher or probe. */
  function handleFix(fix: Fix) {
    if (!isLocationSharingRef.current || !javascriptSends()) return;
    publishMarker(fix);
    if (trailRecording()) publishTrailSample(fix, false);
  }

  /**
   * Sends the remembered position when Live turns on. One captured under other tags is dropped, never re-tagged;
   * one inside a cloaking zone is not sent.
   */
  function sendRemembered(fix: Fix) {
    if (!samePublishingTags(fix.tags, tagsRef.current)) return;
    if (isInsideCloakingZone(fix.lat, fix.lon)) return;
    publishMarker(fix);
    if (trailRecording()) publishTrailSample(fix, true);
  }

  function resetSampler() {
    samplerStateRef.current = {};
  }

  /** Records a closing breadcrumb at the last shown position, then forgets the session. */
  function stop(lastShown: Fix | null) {
    // Never while inside a cloaking zone, nor for a position inside one: the flag only follows
    // watcher fixes, so it misses the launch probe and pins that arrived after the last fix.
    if (
      !insideCloakingZoneRef.current &&
      trailRecording() &&
      lastShown &&
      !isInsideCloakingZone(lastShown.lat, lastShown.lon) &&
      samePublishingTags(lastShown.tags, tagsRef.current) &&
      javascriptSends()
    ) {
      publishTrailSample(lastShown, true);
    }
    lastSentRef.current = null;
    resetSampler();
  }

  return {
    tagsRef,
    recentFixes,
    handleFix,
    /** Live turned on by the Traveler. */
    start: sendRemembered,
    /** Live turned back on by an expired snooze. */
    resume: sendRemembered,
    stop,
    resetSampler,
  };
}
