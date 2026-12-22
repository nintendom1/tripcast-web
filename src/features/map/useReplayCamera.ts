import { useEffect, type RefObject } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { useDebugLogger } from "../../debug/useDebugLogger";
import { readFocusGeometry, readOccluderPadding } from "./focusCoordinate";
import { roundedCoordinate, type FocusEntry } from "./mapCamera";
import { replayTransitionMs, writeReplayResume, type ReplayPin, type ReplaySource } from "./replaySession";
import { FINALE_FIT_MAX_ZOOM, replayBeatMs } from "./replayTiming";

/**
 * Moves the camera to the pin the Replay playhead stands on, fits the whole route on the end beat, and saves the resume
 * point. The refs are TripMap's: sheet focus and Photo Roulette write the focus refs too.
 */
export function useReplayCamera({
  log,
  token,
  tripCacheKey,
  finaleReplayActive,
  replayPins,
  replayActive,
  replayPlayheadIndex,
  replaySource,
  effectiveReplaySpeed,
  snappedReplayEventRef,
  mapRef,
  mapServiceUnavailableRef,
  cardsWrapperRef,
  pendingFocusRef,
  focusAdjustArmRef,
}: {
  log: ReturnType<typeof useDebugLogger>;
  token: string;
  tripCacheKey: string | null;
  finaleReplayActive: boolean;
  replayPins: ReplayPin[];
  replayActive: boolean;
  replayPlayheadIndex: number | null;
  replaySource: ReplaySource | null;
  effectiveReplaySpeed: number;
  snappedReplayEventRef: RefObject<string | null>;
  mapRef: RefObject<MapLibreMap | null>;
  mapServiceUnavailableRef: RefObject<boolean>;
  cardsWrapperRef: RefObject<HTMLDivElement | null>;
  pendingFocusRef: RefObject<FocusEntry | null>;
  focusAdjustArmRef: RefObject<(FocusEntry & { until: number }) | null>;
}) {
  useEffect(() => {
    if (!replayActive || replayPlayheadIndex === null || replayPins.length === 0) return;
    const map = mapRef.current;

    // End beat: fit the entire route in view.
    if (replayPlayheadIndex >= replayPins.length) {
      const endKey = "__end__";
      if (snappedReplayEventRef.current === endKey) return;
      snappedReplayEventRef.current = endKey;
      if (!map || mapServiceUnavailableRef.current) {
        log.logInteraction("replay:coordinate-snap:blocked", {
          eventId: endKey,
          reason: map ? "map-service-unavailable" : "map-unavailable",
        });
        return;
      }
      let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
      for (const pin of replayPins) {
        if (pin.locationless) continue;
        if (pin.lat < minLat) minLat = pin.lat;
        if (pin.lat > maxLat) maxLat = pin.lat;
        if (pin.lon < minLon) minLon = pin.lon;
        if (pin.lon > maxLon) maxLon = pin.lon;
      }
      log.logInteraction("replay:fit-end", { total: replayPins.length });
      log.logMap("map:camera:focus", {
        trigger: "replay:fit-end",
        minLat, maxLat, minLon, maxLon,
      });
      pendingFocusRef.current = null;
      focusAdjustArmRef.current = null;
      // The TripReplayHud is the bottom occluder during replay; treat it like a
      // sheet so fitBounds keeps the route above it.
      const padding = readOccluderPadding(map, {
        topOccluderEl: finaleReplayActive
          ? document.querySelector<HTMLElement>("[data-finale-header]")
          : cardsWrapperRef.current,
        sheetSelector: finaleReplayActive ? "[data-finale-banner]" : "[data-replay-hud]",
      });
      if (!Number.isFinite(minLat)) return;
      map.fitBounds(
        [[minLon, minLat], [maxLon, maxLat]],
        { padding, duration: 800, maxZoom: finaleReplayActive ? FINALE_FIT_MAX_ZOOM : 14 },
      );
      return;
    }

    const target = replayPins[replayPlayheadIndex];
    if (!target) return;
    const snapKey = `${replayPlayheadIndex}:${target.eventId}`;
    if (snappedReplayEventRef.current === snapKey) return;
    snappedReplayEventRef.current = snapKey;

    // Persist the resume point on every successful pin transition (not End).
    if (replaySource) {
      writeReplayResume(token, {
        version: 2,
        eventId: target.eventId,
        index: replayPlayheadIndex,
        occurredAt: target.occurredAt,
        source: replaySource,
      }, tripCacheKey);
    }

    if (!map || mapServiceUnavailableRef.current) {
      log.logInteraction("replay:coordinate-snap:blocked", {
        eventId: target.eventId,
        reason: map ? "map-service-unavailable" : "map-unavailable",
      });
      return;
    }

    log.logInteraction("replay:coordinate-snap", {
      eventId: target.eventId,
      index: replayPlayheadIndex,
      total: replayPins.length,
      kind: target.kind,
      lat: roundedCoordinate(target.lat),
      lon: roundedCoordinate(target.lon),
    });
    // Geometry-driven focus (no bottom sheet during replay). Mirrors
    // focusCoordinate() so the observability triad still fires; defined inline
    // because that closure lives in TripMap.
    if (target.locationless) return;
    const coord = { lat: target.lat, lon: target.lon };
    const isBreadcrumb = target.kind === "breadcrumb";
    const geometry = readFocusGeometry(map, {
      topOccluderEl: finaleReplayActive
        ? document.querySelector<HTMLElement>("[data-finale-header]")
        : cardsWrapperRef.current,
      // Reserve the replay HUD (and finale banner) as the bottom occluder so the
      // pin centers in the band *above* the controls, never under them.
      sheetSelector: finaleReplayActive ? "[data-finale-banner]" : "[data-replay-hud]",
      minZoom: 13,
      // On checkpoint beats, drop the pin into the lower part of the band so the
      // fixed POI card (which sits above it) has headroom. y is 0..1 of the band
      // (header bottom -> HUD top); 0.5 = center, higher = lower on screen.
      anchor: (finaleReplayActive || target.kind === "checkpoint") ? { x: 0.5, y: 0.62 } : undefined,
    });

    // Variable ease for breadcrumbs vs checkpoints. Breadcrumbs use linear easing and
    // match the beat duration so the camera slides smoothly between points (and the
    // centered focus dot glides with it). Checkpoints use ease-out to settle on the pin.
    // Checkpoint ease is capped at 550ms but shrinks to fit a short high-speed dwell so
    // the camera settles before the beat advances. Breadcrumbs match their beat exactly.
    const duration = isBreadcrumb
      ? (target.breakBefore ? 0 : replayTransitionMs(target, replayPins[replayPlayheadIndex + 1], effectiveReplaySpeed, replayBeatMs))
      : Math.min(550, Math.round(replayBeatMs("checkpoint", effectiveReplaySpeed) * 0.6));
    const easing = isBreadcrumb ? (t: number) => t : (t: number) => t * (2 - t);

    log.logMap("map:camera:focus", {
      trigger: "replay:coordinate-snap",
      lat: coord.lat,
      lon: coord.lon,
      viewport: geometry.viewport,
      topOccluder: geometry.topOccluder,
      bottomOccluder: geometry.bottomOccluder,
      band: geometry.band,
      target: geometry.target,
      anchor: geometry.anchor,
      padding: geometry.padding,
      zoom: geometry.zoom,
      isBreadcrumb,
      duration,
    });
    pendingFocusRef.current = {
      coord,
      trigger: "replay:coordinate-snap",
      sheetSelector: null,
      minZoom: 13,
      geometry,
    };
    focusAdjustArmRef.current = null;
    map.easeTo({
      center: [coord.lon, coord.lat],
      zoom: geometry.zoom,
      duration,
      easing,
      padding: geometry.padding,
    });
    // The refs on the last line never change identity, so they never re-run this.
  }, [
    log, finaleReplayActive, replayActive, replayPins, replayPlayheadIndex, replaySource, token, effectiveReplaySpeed, tripCacheKey,
    snappedReplayEventRef, mapRef, mapServiceUnavailableRef, cardsWrapperRef, pendingFocusRef, focusAdjustArmRef,
  ]);
}
