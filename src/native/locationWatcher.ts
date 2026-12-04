import { Capacitor } from "@capacitor/core";
import {
  nativeLocationManager,
  type NativeLocationFix,
} from "./nativeLocationManager";
import type { NativePublishingConfiguration } from "./nativeLocationManager";
import type { NativeStopOptions } from "./nativeLocationManager";
import type { NativeMysteryMissionSync } from "./nativeLocationManager";
import type { NativeMysteryNarrationPlaybackState } from "./nativeLocationManager";
import type {
  ClearRouteRecordOptions,
  NativeLocalTrailSnapshot,
  RouteRequest,
} from "./nativeLocationManager";

/**
 * Native (Capacitor) location source. iOS browsers / PWAs cannot emit GPS while
 * the screen is locked; the native background-geolocation plugin can. This
 * module wraps that plugin behind a platform guard so the web build (and jsdom
 * tests) never touch the native bridge — `isNativeLocationAvailable()` is false
 * off-device, and callers fall back to `navigator.geolocation`.
 */

// Meters the device must move before the Legacy background-geolocation plugin
// fires a new fix. This applies to the Legacy plugin only; the Adaptive iOS
// service uses its own native settings. Set to 50m so the GPS wakes less often.
// The server's live trail filter is mirrored in SERVER_LIVE_TRAIL_FILTER in
// src/lib/breadcrumbSampler.ts.
const DISTANCE_FILTER_METERS = 50;

export type { NativeLocationFix };

export function isNativeLocationAvailable(): boolean {
  return Capacitor.isNativePlatform();
}

export function isAdaptiveLocationAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
}

/** Open the iOS Settings page for this app, so a user who denied location can re-enable it. */
export function openNativeLocationSettings(): void {
  nativeLocationManager.openSettings();
}

/**
 * Start a background-capable location watch. Defining `backgroundMessage` is
 * what tells the plugin to keep delivering fixes while backgrounded/locked
 * (the message is only surfaced as a notification on Android; iOS ignores it).
 * Returns a cleanup function that removes the watcher.
 */
export function startNativeLocationWatch(
  onFix: (fix: NativeLocationFix) => void,
  onError: (error: unknown) => void,
  adaptiveEnabled = true,
  highFrequency = false,
): () => void {
  const id = nativeLocationManager.addWatcher(
    {
      backgroundMessage: "TripCast is sharing your live location.",
      backgroundTitle: "TripCast — Live location",
      requestPermissions: true,
      distanceFilter: DISTANCE_FILTER_METERS,
      purpose: "live",
      adaptive: adaptiveEnabled && isAdaptiveLocationAvailable(),
      highFrequency,
    },
    onFix,
    onError,
  );

  return () => {
    nativeLocationManager.removeWatcher(id);
  };
}

export function stopNativeLocationTracking(options: NativeStopOptions = {}): Promise<void> {
  return nativeLocationManager.explicitStop(options);
}

export function snoozeNativeLocationTracking(until: number): Promise<boolean | undefined> {
  if (!isAdaptiveLocationAvailable()) {
    return nativeLocationManager.explicitStop({ pendingSamples: "preserve" }).then(() => undefined);
  }
  return nativeLocationManager.snooze(until);
}

export function isAdaptiveNativeTrackingActive(): boolean {
  return nativeLocationManager.isAdaptiveActive();
}

export function configureNativeLocationPublishing(
  configuration: NativePublishingConfiguration,
): Promise<void> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve();
  return nativeLocationManager.configurePublishing(configuration);
}

export function getNativeBootstrapPublishingState() {
  if (!isAdaptiveLocationAvailable()) {
    return Promise.resolve({ configurationReady: false, liveTrailEnabled: null });
  }
  return nativeLocationManager.getBootstrapPublishingState();
}

export function beginNativeLegacyBootstrapPublishing(): Promise<void> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve();
  return nativeLocationManager.beginLegacyBootstrapPublishing();
}

export function acceptNativeLegacyBootstrapFix(fix: NativeLocationFix): Promise<void> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve();
  return nativeLocationManager.acceptLegacyBootstrapFix(fix);
}

export function foregroundNativeLocationTracking(options?: { clearSnooze?: boolean }): void {
  if (!isAdaptiveLocationAvailable()) return;
  nativeLocationManager.foreground(options?.clearSnooze === true);
}

export function retryNativeLocationTracking(): Promise<void> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve();
  return nativeLocationManager.retryAdaptiveStart();
}

/** `route` also asks for the phone's route record; a build without it answers without `route`. */
export function getNativeLocalTrailSnapshot(options?: { route?: RouteRequest }): Promise<NativeLocalTrailSnapshot> {
  if (!isAdaptiveLocationAvailable()) {
    return Promise.resolve({ queueRevision: 0, points: [] });
  }
  return nativeLocationManager.getLocalTrailSnapshot(options);
}

/**
 * Removes entries from the phone's route record after a deletion succeeded. Rejects on a native build without the
 * record; callers ignore that. Off iOS there is no record.
 */
export function clearNativeRouteRecord(options: ClearRouteRecordOptions): Promise<{ removed: number }> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve({ removed: 0 });
  return nativeLocationManager.clearRouteRecord(options);
}

export function syncNativeMysteryMissions(payload: NativeMysteryMissionSync) {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve(null);
  return nativeLocationManager.syncMysteryMissions(payload);
}

export function getNativeMysteryProximityState() {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve(null);
  return nativeLocationManager.getMysteryProximityState();
}

export function setNativeMysteryAudioMuted(muted: boolean) {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve({ muted });
  return nativeLocationManager.setMysteryAudioMuted(muted);
}

export function testNativeMysterySpeech() {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve();
  return nativeLocationManager.testMysterySpeech();
}

export function getNativeMysteryNarrationPlaybackState(): Promise<NativeMysteryNarrationPlaybackState | null> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve(null);
  return nativeLocationManager.getMysteryNarrationPlaybackState();
}

export function controlNativeMysteryNarration(options: {
  action: "play" | "pause" | "restart";
  missionId: string;
  narration?: string;
}): Promise<NativeMysteryNarrationPlaybackState | null> {
  if (!isAdaptiveLocationAvailable()) return Promise.resolve(null);
  return nativeLocationManager.controlMysteryNarration(options);
}
