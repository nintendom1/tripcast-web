import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type {
  BackgroundGeolocationPlugin,
  Location,
  CallbackError,
} from "@capgo/background-geolocation";
import { debugLoggerFor } from "../debug/useDebugLogger";
import {
  getNativePublishingState,
  resetNativePublishingState,
  setNativePublishingState,
  type NativePublishingPhase,
} from "./nativePublishingState";
import { setNativeTrackingMode, type NativeTrackingMode } from "./nativeTrackingState";
import { reportNativePublishingRevoked } from "./nativePublishingSignal";
import type { LiveGpsUploadIntervalSeconds } from "../lib/liveGpsUploadIntervalPreference";
import {
  markNativeCaptureStarting,
  resetNativeReadinessState,
  setNativeReadinessState,
  type NativeActivityStatus,
  type NativeCaptureReadiness,
} from "./nativeReadinessState";
import type { LocalTrailPoint } from "../features/map/usePendingTrail";
import {
  resetNativeMotionState,
  setNativeMotionState,
  type NativeMotionClassification,
  type NativeMotionConfidence,
  type NativeMotionPublishStatus,
} from "./nativeMotionState";

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>(
  "BackgroundGeolocation",
);

type AdaptiveLocationEvent = {
  mode?: Exclude<NativeTrackingMode, "legacy">;
  liveRequested?: boolean;
  changedAt?: number;
  reason?: string;
  lat?: number;
  lon?: number;
  accuracy?: number;
  speed?: number;
  timestamp?: number;
  error?: string;
  code?: number;
  action?: string;
  level?: "info" | "warn" | "error";
  details?: Record<string, unknown>;
  publishingPhase?: NativePublishingPhase;
  queueDepth?: number;
  breadcrumbQueueDepth?: number;
  configurationReady?: boolean;
  liveTrailEnabled?: boolean;
  capacityReached?: boolean;
  completedDrainCount?: number;
  captureReadiness?: NativeCaptureReadiness;
  activityStatus?: NativeActivityStatus;
  failureReason?: string;
  queueRevision?: number;
  motionState?: NativeMotionClassification;
  motionConfidence?: NativeMotionConfidence;
  motionChangedAt?: number;
  motionPublishStatus?: NativeMotionPublishStatus;
  motionPendingClassification?: NativeMotionClassification | null;
  motionPublishFailureReason?: string | null;
  snoozeUntil?: number | null;
  notificationsAllowed?: boolean;
};

type NativeTrailSnapshot = { queueRevision: number; points: LocalTrailPoint[] };

/**
 * The phone's route record (bridge contract shared with the native side). The map asks for the viewed current trip's
 * entries it does not hold yet; an older native build ignores the request and returns no `route`.
 */
export type RouteRequest = { tripId: string | null; sinceSeq: number | null; generation: string | null };
export type NativeRoutePoint = { clientSampleId: string; lat: number; lon: number; sampledAt: number; seq: number };
export type NativeRouteBlock = {
  tripId: string | null;  // echo of the request; the web drops a block for a trip it no longer shows
  generation: string;     // new on load and on every removal except age/cap pruning
  replace: boolean;       // points = the trip's whole record (generation differs, or sinceSeq null)
  firstSeq: number;       // drop held points below this (pruned by age or cap)
  lastSeq: number;        // send back as sinceSeq
  points: NativeRoutePoint[]; // the trip's entries with seq > sinceSeq, oldest first
  recordSize: number; totalSize: number; bytesOnDisk: number; prunedSinceLastRead: number;
};
export type NativeLocalTrailSnapshot = NativeTrailSnapshot & { route?: NativeRouteBlock };
/** `{}` wipes all; `{tripId}` that trip; `{tripId, startMs, endExclusiveMs}` or `{tripId, sampledAt}` those entries. */
export type ClearRouteRecordOptions = {
  tripId?: string | null;
  startMs?: number;
  endExclusiveMs?: number;
  sampledAt?: number[];
};

export type NativeUsageBucket = {
  hourStart: number;
  requests: number;
  uploads: number;
  samplesSent: number;
  samplesAcked: number;
  bytesSent: number;
  bytesReceived: number;
  retries: number;
  failures: {
    network: number;
    server: number;
    rateLimited: number;
    auth: number;
    paused: number;
    rejected: number;
  };
  samplesSetAside: number;
  samplesThinned: number;
  secondsByMode: Partial<Record<Exclude<NativeTrackingMode, "off">, number>>;
};

export type NativeUsagePolicy = {
  emissionIntervalSeconds: LiveGpsUploadIntervalSeconds | null;
  maxBatchSize: number;
  maxQueueDepth: number;
  minEmissionIntervalSeconds: number;
  heartbeatIntervalSeconds: number;
  minDistanceMeters: number;
  minBearingDistanceMeters: number;
  turnThresholdDegrees: number;
};

export type NativeUsageEstimate = {
  monthKey: string;
  uploads: number;
  bytes: number;
  limitBytes: number | null;
  paused: boolean;
};

export type NativeUsageLedger = {
  buckets: NativeUsageBucket[];
  policy: NativeUsagePolicy;
  estimate: NativeUsageEstimate;
};

export type NativeUsageGuard = {
  bytesPerUpload: number;
  monthlyLimitBytes: number;
  pausePercent: number;
};

export type NativeMysteryMissionSync = {
  enabled: boolean;
  revision: number;
  debugIncluded?: boolean;
  missions: Array<{
    mysteryMissionDocumentId: string;
    stablePackId: string;
    linkedMissionId: string;
    lat: number;
    lon: number;
    resolveRadiusMeters: number;
    narration: string;
    priority: number;
    expiresAt?: number;
    updatedAt: number;
    debugOnly?: boolean;
  }>;
};

export type NativeMysteryProximityState = {
  enabled: boolean;
  revision: number;
  missionCount: number;
  triggeredCount: number;
  speechQueueDepth: number;
  muted: boolean;
};

export type NativeMysteryNarrationPlaybackState = {
  state: "idle" | "playing" | "paused";
  missionId: string | null;
  source: "arrival" | "manual" | "test" | null;
  characterOffset: number;
  characterLength: number;
  totalCharacters: number;
};

export type NativePublishingConfiguration = {
  endpoint: string;
  token: string;
  liveTrailEnabled: boolean;
  movementDetectionEnabled: boolean;
  emissionIntervalSeconds: LiveGpsUploadIntervalSeconds;
  alertThresholdSeconds: number;
  cloakTimeoutSeconds: number;
  cloakZones: Array<{ lat: number; lon: number; radiusMeters: number }>;
  includeDebugMysteryMissions: boolean;
  usageGuard?: NativeUsageGuard;
  /**
   * The shared current trip (never the viewed trip), sent only while the server reports multi-trip enabled. The
   * phone stamps samples with it at capture; a live session keeps the epoch it started with and stops itself
   * (`gps:native-publish:revoked`) when configured with another one.
   */
  captureTripId?: string;
  /** Publishing epoch of `captureTripId`; sent with it. */
  publishingEpoch?: number;
  /** Title of `captureTripId` for the Live Activity ("Live · <title>"); sent with it. */
  tripTitle?: string;
};

interface AdaptiveLocationPlugin {
  start(options?: { trigger?: "javascript" | "retry" }): Promise<AdaptiveLocationEvent>;
  stop(options?: NativeStopOptions): Promise<AdaptiveLocationEvent>;
  snooze(options: { until: number; pendingSamples: "preserve" }): Promise<AdaptiveLocationEvent>;
  clearSnooze(): Promise<AdaptiveLocationEvent>;
  configurePublishing(options: NativePublishingConfiguration): Promise<AdaptiveLocationEvent>;
  getBootstrapPublishingState(): Promise<AdaptiveLocationEvent>;
  beginLegacyBootstrapPublishing(): Promise<AdaptiveLocationEvent>;
  acceptLegacyBootstrapFix(options: {
    lat: number;
    lon: number;
    accuracy?: number;
    timestamp: number;
  }): Promise<void>;
  foreground(): Promise<AdaptiveLocationEvent>;
  setHighFrequencyActive(options: { active: boolean }): Promise<AdaptiveLocationEvent>;
  getState(): Promise<AdaptiveLocationEvent>;
  getLocalTrailSnapshot(o?: { route?: RouteRequest }): Promise<NativeTrailSnapshot & { route?: NativeRouteBlock }>;
  // {} wipes all; {tripId} that trip; {tripId, startMs, endExclusiveMs} or {tripId, sampledAt} those entries
  clearRouteRecord(o: { tripId?: string | null; startMs?: number; endExclusiveMs?: number; sampledAt?: number[] }): Promise<{ removed: number }>;
  getUsageLedger(): Promise<NativeUsageLedger>;
  resetUsageLedger(): Promise<NativeUsageLedger>;
  syncMysteryMissions(options: { payload: NativeMysteryMissionSync }): Promise<NativeMysteryProximityState>;
  getMysteryProximityState(): Promise<NativeMysteryProximityState>;
  setMysteryAudioMuted(options: { muted: boolean }): Promise<{ muted: boolean }>;
  testMysterySpeech(): Promise<void>;
  getMysteryNarrationPlaybackState(): Promise<NativeMysteryNarrationPlaybackState>;
  controlMysteryNarration(options: {
    action: "play" | "pause" | "restart";
    missionId: string;
    narration?: string;
  }): Promise<NativeMysteryNarrationPlaybackState>;
  addListener(
    eventName: "locationUpdate",
    listener: (event: AdaptiveLocationEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export type NativeStopOptions = {
  clearCredentials?: boolean;
  pendingSamples?: "discard" | "preserve";
};

export type NativeBootstrapPublishingState = {
  configurationReady: boolean;
  liveTrailEnabled: boolean | null;
};

const AdaptiveLocation = registerPlugin<AdaptiveLocationPlugin>("AdaptiveLocation");
const log = debugLoggerFor(
  "NativeLocationManager",
  "src/native/nativeLocationManager.ts",
);

export type NativeLocationFix = {
  lat: number;
  lon: number;
  accuracy?: number;
  speed?: number;
  at: number;
};

export type WatcherOptions = {
  distanceFilter: number;
  backgroundMessage?: string;
  backgroundTitle?: string;
  requestPermissions?: boolean;
  purpose?: "live";
  adaptive?: boolean;
  highFrequency?: boolean;
};

export type WatcherCallback = (fix: NativeLocationFix) => void;
export type ErrorCallback = (error: unknown) => void;

type WatcherRecord = {
  id: string;
  options: WatcherOptions;
  onFix: WatcherCallback;
  onError: ErrorCallback;
};

class NativeLocationManager {
  private watchers: WatcherRecord[] = [];
  private isStarted = false;
  private currentOptions: WatcherOptions | null = null;
  private adaptiveStarted = false;
  private adaptiveListener: PluginListenerHandle | null = null;
  private nextId = 1;
  private syncPromise: Promise<void> = Promise.resolve();
  private lastCallbackAt: number | null = null;
  private hasAttemptedAlreadyStartedRecovery = false;
  private publishingConfigurationPromise: Promise<AdaptiveLocationEvent> | null = null;
  private adaptiveStopRequested = false;
  private snoozedUntil: number | null = null;

  public addWatcher(
    options: WatcherOptions,
    onFix: WatcherCallback,
    onError: ErrorCallback,
  ): string {
    const id = String(this.nextId++);
    this.watchers.push({ id, options, onFix, onError });
    if (options.purpose === "live" && options.adaptive === true) {
      this.adaptiveStopRequested = false;
      this.snoozedUntil = null;
    }
    this.scheduleSync();
    return id;
  }

  public removeWatcher(id: string): void {
    this.watchers = this.watchers.filter((watcher) => watcher.id !== id);
    this.scheduleSync();
  }

  public openSettings(): void {
    void BackgroundGeolocation.openSettings();
  }

  public explicitStop(options: NativeStopOptions = {}): Promise<void> {
    this.adaptiveStopRequested = true;
    this.snoozedUntil = null;
    this.adaptiveStarted = false;
    log.logGps("gps:adaptive:stop:requested", {
      preserveSamples: options.pendingSamples === "preserve",
      clearCredentials: options.clearCredentials === true,
    });
    // Submit teardown to both native plugins immediately. Waiting for the
    // existing JS command chain before crossing the bridge would let iOS
    // suspend the WebView while an older start was still resolving.
    // The native plugin's stop is idempotent. Call it even when the JavaScript
    // bookkeeping says Legacy is idle so an orphaned CLLocationManager cannot
    // survive a stale or reconstructed WebView state.
    const legacyStop = BackgroundGeolocation.stop();
    this.isStarted = false;
    this.currentOptions = null;
    this.hasAttemptedAlreadyStartedRecovery = false;
    const adaptiveStop = AdaptiveLocation.stop(options);
    const nativeStop = Promise.all([legacyStop, adaptiveStop])
      .then(([, event]) => {
        this.applyAdaptiveState(event);
        log.logGps("gps:adaptive:stop:acknowledged", {
          preserveSamples: options.pendingSamples === "preserve",
        });
      });
    const operation = Promise.all([this.syncPromise.catch(() => {}), nativeStop]).then(() => {});
    this.syncPromise = operation.then(() => {}).catch((error) => {
      log.error("gps:adaptive:stop:failure", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
    });
    setNativeTrackingMode("off");
    resetNativeReadinessState();
    resetNativeMotionState();
    if (options.pendingSamples !== "preserve") resetNativePublishingState();
    return operation;
  }

  public snooze(until: number): Promise<boolean | undefined> {
    this.adaptiveStopRequested = true;
    this.snoozedUntil = until;
    this.adaptiveStarted = false;
    const legacyStop = BackgroundGeolocation.stop();
    this.isStarted = false;
    this.currentOptions = null;
    const nativeSnooze = AdaptiveLocation.snooze({ until, pendingSamples: "preserve" });
    const operation = Promise.all([legacyStop, nativeSnooze]).then(([, event]) => {
      this.applyAdaptiveState(event);
      return event.notificationsAllowed;
    });
    this.syncPromise = operation.then(() => {}).catch((error) => {
      log.error("gps:adaptive:snooze:failure", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
    });
    setNativeTrackingMode("off");
    resetNativeReadinessState();
    resetNativeMotionState();
    return operation;
  }

  public isAdaptiveActive(): boolean {
    return this.adaptiveStarted;
  }

  public async clearSnooze(): Promise<void> {
    this.snoozedUntil = null;
    const state = await AdaptiveLocation.clearSnooze();
    this.applyAdaptiveState(state);
  }

  public async configurePublishing(options: NativePublishingConfiguration): Promise<void> {
    const pending = AdaptiveLocation.configurePublishing(options);
    this.publishingConfigurationPromise = pending;
    try {
      const state = await pending;
      this.applyAdaptiveState(state);
    } catch (error) {
      setNativeReadinessState({ captureReadiness: "degraded", failureReason: "configuration-failed" });
      throw error;
    }
  }

  public async getBootstrapPublishingState(): Promise<NativeBootstrapPublishingState> {
    const state = await AdaptiveLocation.getBootstrapPublishingState();
    this.applyAdaptiveState(state);
    return {
      configurationReady: state.configurationReady === true,
      liveTrailEnabled:
        typeof state.liveTrailEnabled === "boolean" ? state.liveTrailEnabled : null,
    };
  }

  public async beginLegacyBootstrapPublishing(): Promise<void> {
    await this.ensureAdaptiveListener();
    const state = await AdaptiveLocation.beginLegacyBootstrapPublishing();
    this.applyAdaptiveState(state);
  }

  public acceptLegacyBootstrapFix(fix: NativeLocationFix): Promise<void> {
    return AdaptiveLocation.acceptLegacyBootstrapFix({
      lat: fix.lat,
      lon: fix.lon,
      accuracy: fix.accuracy,
      timestamp: fix.at,
    });
  }

  public async retryAdaptiveStart(): Promise<void> {
    this.adaptiveStopRequested = false;
    const operation = this.syncPromise
      .catch(() => {})
      .then(async () => {
        if (!this.hasAdaptiveLiveWatcher()) return;
        markNativeCaptureStarting();
        if (this.publishingConfigurationPromise) await this.publishingConfigurationPromise;
        if (this.adaptiveStopRequested || !this.hasAdaptiveLiveWatcher()) return;
        const state = await AdaptiveLocation.start({ trigger: "retry" });
        if (this.adaptiveStopRequested || !this.hasAdaptiveLiveWatcher()) {
          await AdaptiveLocation.stop({ pendingSamples: "preserve" });
          return;
        }
        this.adaptiveStarted = true;
        this.applyAdaptiveState(state);
      });
    this.syncPromise = operation.catch(() => {});
    return operation;
  }

  public async getLocalTrailSnapshot(options?: { route?: RouteRequest }): Promise<NativeLocalTrailSnapshot> {
    return options ? AdaptiveLocation.getLocalTrailSnapshot(options) : AdaptiveLocation.getLocalTrailSnapshot();
  }

  /** Rejects (UNIMPLEMENTED) on a native build without the route record. */
  public clearRouteRecord(options: ClearRouteRecordOptions): Promise<{ removed: number }> {
    return AdaptiveLocation.clearRouteRecord(options);
  }

  public getUsageLedger(): Promise<NativeUsageLedger> {
    return AdaptiveLocation.getUsageLedger();
  }

  public resetUsageLedger(): Promise<NativeUsageLedger> {
    return AdaptiveLocation.resetUsageLedger();
  }

  public syncMysteryMissions(payload: NativeMysteryMissionSync) {
    return AdaptiveLocation.syncMysteryMissions({ payload });
  }

  public getMysteryProximityState() {
    return AdaptiveLocation.getMysteryProximityState();
  }

  public setMysteryAudioMuted(muted: boolean) {
    return AdaptiveLocation.setMysteryAudioMuted({ muted });
  }

  public testMysterySpeech() {
    return AdaptiveLocation.testMysterySpeech();
  }

  public getMysteryNarrationPlaybackState() {
    return AdaptiveLocation.getMysteryNarrationPlaybackState();
  }

  public controlMysteryNarration(options: {
    action: "play" | "pause" | "restart";
    missionId: string;
    narration?: string;
  }) {
    return AdaptiveLocation.controlMysteryNarration(options);
  }

  public foreground(clearSnooze = false): void {
    if (clearSnooze) {
      void this.clearSnooze().catch((error) => {
        log.error("gps:adaptive:snooze-clear-failure", "error", {
          errorType: error instanceof Error ? error.name : typeof error,
        });
      });
      return;
    }
    if (this.snoozedUntil !== null) {
      const operation = AdaptiveLocation.foreground().then((state) => {
        this.applyAdaptiveState(state);
        if (this.snoozedUntil !== null && this.snoozedUntil <= Date.now()) {
          this.snoozedUntil = null;
        }
      });
      this.syncPromise = operation.catch(() => {});
      return;
    }
    if (this.adaptiveStopRequested) {
      void this.explicitStop({ pendingSamples: "preserve" });
      return;
    }
    const operation = this.syncPromise
      .catch(() => {})
      .then(async () => {
        if (this.adaptiveStopRequested) return;
        const state = await AdaptiveLocation.foreground();
        this.applyAdaptiveState(state);
      });
    this.syncPromise = operation.catch((error) => {
      log.error("gps:adaptive:foreground:failure", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
    });
  }

  private scheduleSync(): void {
    this.syncPromise = this.syncPromise
      .then(() => this.syncPlugin())
      .catch((error) => {
        if (this.watchers.some((watcher) => watcher.options.purpose === "live" && watcher.options.adaptive)) {
          setNativeReadinessState({ captureReadiness: "degraded", failureReason: "native-start-failed" });
        }
        log.error("gps:native:sync:error", "error", {
          errorType: error instanceof Error ? error.name : typeof error,
        });
        this.watchers.forEach((watcher) => watcher.onError(error));
      });
  }

  private scheduleAlreadyStartedRecovery(): void {
    if (this.hasAttemptedAlreadyStartedRecovery) return;
    this.hasAttemptedAlreadyStartedRecovery = true;
    this.syncPromise = this.syncPromise
      .then(async () => {
        await BackgroundGeolocation.stop();
        this.isStarted = false;
        this.currentOptions = null;
        this.lastCallbackAt = null;
        await this.syncPlugin();
      })
      .catch((error) => {
        this.watchers.forEach((watcher) => watcher.onError(error));
      });
  }

  private async syncPlugin(): Promise<void> {
    const adaptiveLive = this.hasAdaptiveLiveWatcher();

    if (adaptiveLive) {
      await this.syncAdaptivePlugin();
      return;
    }

    // A disappearing WebView removes its JavaScript listeners. Adaptive Live
    // remains a native request until an explicit Live-off/sign-out/reset.
    if (this.watchers.length === 0) {
      if (this.isStarted) {
        await BackgroundGeolocation.stop();
        this.isStarted = false;
        this.currentOptions = null;
        setNativeTrackingMode("off");
      }
      return;
    }

    if (this.adaptiveStarted) {
      this.adaptiveStarted = false;
      await AdaptiveLocation.stop();
    }

    const aggregated = this.aggregateOptions();
    if (this.isStarted && this.isSameOptions(aggregated, this.currentOptions)) return;

    if (this.isStarted) {
      await BackgroundGeolocation.stop();
      this.isStarted = false;
    }

    try {
      await BackgroundGeolocation.start(
        {
          distanceFilter: aggregated.distanceFilter,
          backgroundMessage: aggregated.backgroundMessage,
          backgroundTitle: aggregated.backgroundTitle,
          requestPermissions: aggregated.requestPermissions,
        },
        (location?: Location, error?: CallbackError) => {
          if (error) {
            if (error.code === "ALREADY_STARTED" && !this.hasAttemptedAlreadyStartedRecovery) {
              this.scheduleAlreadyStartedRecovery();
              return;
            }
            this.watchers.forEach((watcher) => watcher.onError(error));
            return;
          }
          if (!location) return;
          // A delivered location proves the start worked; allow one recovery
          // per later start.
          this.hasAttemptedAlreadyStartedRecovery = false;
          const now = Date.now();
          log.logGps("gps:native:callback:received", {
            gapMs: this.lastCallbackAt === null ? null : now - this.lastCallbackAt,
            watcherCount: this.watchers.length,
            hasAccuracy: typeof location.accuracy === "number",
            hasSpeed: typeof location.speed === "number" && location.speed >= 0,
          });
          this.lastCallbackAt = now;
          const fix: NativeLocationFix = {
            lat: location.latitude,
            lon: location.longitude,
            accuracy: location.accuracy,
            speed:
              typeof location.speed === "number" && location.speed >= 0
                ? location.speed
                : undefined,
            at: location.time ?? now,
          };
          this.watchers.forEach((watcher) => watcher.onFix(fix));
        },
      );
      this.isStarted = true;
      this.currentOptions = aggregated;
      setNativeTrackingMode("legacy");
    } catch (error) {
      this.watchers.forEach((watcher) => watcher.onError(error));
    }
  }

  private async syncAdaptivePlugin(): Promise<void> {
    if (this.adaptiveStopRequested || !this.hasAdaptiveLiveWatcher()) return;
    if (this.isStarted) {
      await BackgroundGeolocation.stop();
      this.isStarted = false;
      this.currentOptions = null;
    }

    await this.ensureAdaptiveListener();

    markNativeCaptureStarting();
    if (this.publishingConfigurationPromise) await this.publishingConfigurationPromise;
    if (this.adaptiveStopRequested || !this.hasAdaptiveLiveWatcher()) return;
    const state = await AdaptiveLocation.start({ trigger: "javascript" });
    if (this.adaptiveStopRequested || !this.hasAdaptiveLiveWatcher()) {
      await AdaptiveLocation.stop({ pendingSamples: "preserve" });
      return;
    }
    this.adaptiveStarted = true;
    this.applyAdaptiveState(state);
    const highFrequencyState = await AdaptiveLocation.setHighFrequencyActive({
      active: this.watchers.some((watcher) => watcher.options.highFrequency === true),
    });
    this.applyAdaptiveState(highFrequencyState);
  }

  private async ensureAdaptiveListener(): Promise<void> {
    if (this.adaptiveListener) return;
    this.adaptiveListener = await AdaptiveLocation.addListener(
      "locationUpdate",
      (event) => this.handleAdaptiveEvent(event),
    );
  }

  private hasAdaptiveLiveWatcher(): boolean {
    return this.watchers.some(
      (watcher) => watcher.options.purpose === "live" && watcher.options.adaptive === true,
    );
  }

  private handleAdaptiveEvent(event: AdaptiveLocationEvent): void {
    this.applyAdaptiveState(event);
    if (event.error) {
      this.watchers.forEach((watcher) => watcher.onError({
        code: event.code,
        message: event.error,
      }));
      return;
    }
    if (typeof event.lat !== "number" || typeof event.lon !== "number") return;
    log.logGps("gps:adaptive:callback:received", {
      mode: event.mode,
      watcherCount: this.watchers.length,
      hasAccuracy: typeof event.accuracy === "number",
      hasSpeed: typeof event.speed === "number",
    });
    const fix: NativeLocationFix = {
      lat: event.lat,
      lon: event.lon,
      accuracy: event.accuracy,
      speed: event.speed,
      at: event.timestamp ?? Date.now(),
    };
    this.watchers.forEach((watcher) => watcher.onFix(fix));
  }

  private applyAdaptiveState(event: AdaptiveLocationEvent): void {
    if (
      event.motionState || event.motionConfidence || typeof event.motionChangedAt === "number" ||
      event.motionPublishStatus || "motionPendingClassification" in event ||
      "motionPublishFailureReason" in event
    ) {
      setNativeMotionState({
        ...(event.motionState ? { classification: event.motionState } : {}),
        ...(event.motionConfidence ? { confidence: event.motionConfidence } : {}),
        ...(typeof event.motionChangedAt === "number" ? { changedAt: event.motionChangedAt } : {}),
        ...(event.motionPublishStatus ? { publishStatus: event.motionPublishStatus } : {}),
        ...("motionPendingClassification" in event
          ? { pendingClassification: event.motionPendingClassification ?? null }
          : {}),
        ...("motionPublishFailureReason" in event
          ? { publishFailureReason: event.motionPublishFailureReason ?? null }
          : {}),
      });
    }
    if (
      event.captureReadiness || event.activityStatus || event.failureReason ||
      typeof event.queueRevision === "number"
    ) {
      setNativeReadinessState({
        ...(event.captureReadiness ? { captureReadiness: event.captureReadiness } : {}),
        ...(event.activityStatus ? { activityStatus: event.activityStatus } : {}),
        ...("failureReason" in event ? { failureReason: event.failureReason ?? null } : {}),
        ...(typeof event.queueRevision === "number" ? { queueRevision: event.queueRevision } : {}),
      });
    }
    if (
      event.publishingPhase ||
      typeof event.queueDepth === "number" ||
      typeof event.breadcrumbQueueDepth === "number"
    ) {
      setNativePublishingState({
        ...(event.publishingPhase ? { phase: event.publishingPhase } : {}),
        ...(typeof event.queueDepth === "number" ? { queueDepth: event.queueDepth } : {}),
        ...(typeof event.breadcrumbQueueDepth === "number"
          ? { breadcrumbQueueDepth: event.breadcrumbQueueDepth }
          : {}),
        ...(typeof event.capacityReached === "boolean"
          ? { capacityReached: event.capacityReached }
          : {}),
        ...(typeof event.completedDrainCount === "number"
          ? { completedDrainCount: event.completedDrainCount }
          : {}),
      });
    }
    if (event.action === "gps:native-publish:ack" && event.details?.currentLocationConfirmed === true) {
      setNativePublishingState({ confirmedCount: getNativePublishingState().confirmedCount + 1 });
    }
    if (event.action) {
      log.logGps(event.action, event.details ?? {}, event.level === "error" ? "error" : event.level === "warn" ? "warn" : undefined);
      if (event.action === "mystery:native:arrival") {
        window.dispatchEvent(new CustomEvent("tripcast:mystery-native-arrival", {
          detail: event.details,
        }));
      }
      if (event.action === "gps:native-publish:revoked") {
        const details = event.details ?? {};
        reportNativePublishingRevoked({
          reason: details.reason === "tags-introduced" ? "tags-introduced" : "trip-changed",
          ...(typeof details.epoch === "number" ? { epoch: details.epoch } : {}),
        });
      }
      if (event.action === "mystery:native:playback-state") {
        window.dispatchEvent(new CustomEvent("tripcast:mystery-native-playback-state", {
          detail: event.details,
        }));
      }
    }
    if (!event.mode) return;
    const effectiveMode =
      event.mode === "off" &&
      this.isStarted &&
      this.watchers.length > 0 &&
      !this.hasAdaptiveLiveWatcher()
        ? "legacy"
        : event.mode;
    log.logGps("gps:adaptive:mode", {
      mode: effectiveMode,
      liveRequested: event.liveRequested,
      changedAt: event.changedAt,
      reason: event.reason,
    });
    setNativeTrackingMode(effectiveMode, event.changedAt);
  }

  private aggregateOptions(): WatcherOptions {
    let minDistanceFilter = Infinity;
    let backgroundMessage: string | undefined;
    let backgroundTitle: string | undefined;
    let requestPermissions = false;

    for (const watcher of this.watchers) {
      minDistanceFilter = Math.min(minDistanceFilter, watcher.options.distanceFilter);
      backgroundMessage = watcher.options.backgroundMessage ?? backgroundMessage;
      backgroundTitle = watcher.options.backgroundTitle ?? backgroundTitle;
      requestPermissions ||= watcher.options.requestPermissions === true;
    }

    return {
      distanceFilter: minDistanceFilter === Infinity ? 0 : minDistanceFilter,
      backgroundMessage,
      backgroundTitle,
      requestPermissions,
    };
  }

  private isSameOptions(a: WatcherOptions, b: WatcherOptions | null): boolean {
    if (!b) return false;
    return (
      a.distanceFilter === b.distanceFilter &&
      a.backgroundMessage === b.backgroundMessage &&
      a.backgroundTitle === b.backgroundTitle &&
      a.requestPermissions === b.requestPermissions
    );
  }
}

export const nativeLocationManager = new NativeLocationManager();
