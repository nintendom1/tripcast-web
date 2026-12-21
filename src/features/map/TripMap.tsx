import "maplibre-gl/dist/maplibre-gl.css";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useIsDesktop } from "../../lib/useIsDesktop";
import { DesktopMapFrame } from "../layout/DesktopMapFrame";
import { useConvex, useMutation, useQuery } from "convex/react";
import maplibregl, { Marker } from "maplibre-gl";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Crosshair, DollarSign, EyeOff, Pause, Play, Plus, RotateCcw, Trash2, X } from "lucide-react";
import {
  tripcastApi,
  type AddCheckpointArgs,
  type AgentWriteAction,
  type BadgeType,
  type CheckpointMapPin,
  type CloakingPin,
  type JournalEvent,
  type Role,
  type RouteVoteMapOverlay as RouteVoteMapOverlayType,
  type Transaction,
} from "../../convex/tripcastApi";
import type {
  CheckpointPrefill,
  SelectedCoordinate,
} from "./AddCheckpointSheet";
import ReplayPoiCard from "./ReplayPoiCard";
import { TripReplayHud, formatReplayTime } from "./TripReplayHud";
import {
  ProgressiveReplaySession,
  replayTransitionMs,
  REPLAY_PREFETCH_SECONDS,
  REPLAY_TARGET_BUFFER_SECONDS,
  clearReplayResume,
  estimateReplayBufferMs,
  readLegacyReplayResume,
  readReplayResume,
  setReplayCacheIdentity,
  writeReplayResume,
  type ReplayPin,
  type ReplaySessionSnapshot,
  type ReplaySource,
  type ReplaySourceMode,
} from "./replaySession";
import RouteVoteMapOverlay from "./RouteVoteMapOverlay";
import {
  MapPickerConfirmPanel,
  MapPickerCrosshair,
  MapPickerHelperBanner,
} from "./MapPicker";
import MissionMarkers from "./MissionMarkers";
import MysteryMissionMarkers from "./MysteryMissionMarkers";
import VoteTimeSplash from "../routevote/VoteTimeSplash";
import { useFollowerCutoffPreview } from "../options/followerCutoffPreview";
import {
  getLiveTrailCache,
  type LiveTrailCacheSnapshot,
} from "./liveTrailCache";
import { useLiveTrailBackfill } from "./useLiveTrailBackfill";
import { useFreshUntil } from "./useFreshUntil";
import { useNativeDock } from "../hud/useNativeDock";
import { fanMenuAnchor } from "../hud/fanMenuAnchor";
import {
  applyRouteBlock,
  buildFallbackTravelerPathSamples,
  buildTravelerPathSamples,
  emptyRouteRecord,
  routeRequestOf,
  type RouteRecordState,
} from "./routeRecord";
import {
  Dock,
  type DockTab,
  FanMenu,
  type FanAction,
  FundsCompactConnected,
  LivePill,
  SnoozeLiveSheet,
  LiveSafetyNotice,
  OfflineBreadcrumbNotice,
  PendingBreadcrumbPauseDialog,
  MapCenterButton,
  MusicMuteIndicator,
  StatusCardConnected,
  BackgroundUploadBar,
  BackgroundSaveRetryToast,
  ACTIVITY_NOTICE_DELAY_MS,
  breadcrumbNoticeDelayMs,
  SustainedNotice,
} from "../hud";
import {
  clearNativeRouteRecord,
  foregroundNativeLocationTracking,
  getNativeLocalTrailSnapshot,
  isAdaptiveLocationAvailable,
  isAdaptiveNativeTrackingActive,
  isNativeLocationAvailable,
  openNativeLocationSettings,
  syncNativeMysteryMissions,
  startNativeLocationWatch,
  stopNativeLocationTracking,
  snoozeNativeLocationTracking,
} from "../../native/locationWatcher";
import { clearLiveSnooze, readLiveSnooze, writeLiveSnooze } from "../../lib/liveSnooze";
import { useAdaptiveGpsEnabled } from "../../lib/adaptiveGpsPreference";
import {
  getLiveSharingEnabled,
  setLiveSharingEnabled,
  useLiveSharingEnabled,
} from "../../lib/liveSharingPreference";
import {
  clearLiveSharingStopNotice,
  getLiveSharingStopNotice,
  getNativePublishingTags,
  requestNativePublishingRetry,
  subscribeLiveSharingStopped,
  subscribeNativePublishingTags,
} from "../../native/nativePublishingSignal";
import { useTripContext } from "../../providers/TripContextProvider";
import { isCalmNow, shouldPauseBrowserWatcher } from "../calm/calmMode";
import { useHeldWhileCalm, useIsCalm } from "../calm/useCalmMode";
import { useTripConvex, useTripMutation, useTripPaginatedQuery, useTripQuery } from "../../convex/useTrip";
import { tripErrorInfo } from "../trips/tripSwitchState";
import { useTripClientKey } from "../trips/privateTripView";
import type { TripTarget } from "../trips/tripTypes";
import { announcePaneOpened, subscribePaneOpened } from "../trips/paneExclusion";
import { isBusyFor, type AgentOpenRequest } from "../agents/followQueue";
import { useIsBusy } from "../agents/useIsBusy";
import { useNativeTrackingState } from "../../native/nativeTrackingState";
import { useNativeReadinessState } from "../../native/nativeReadinessState";
import { usePendingTrail, type LocalTrailPoint } from "./usePendingTrail";
import {
  clearCompletedNativeDrain,
  useNativePublishingState,
} from "../../native/nativePublishingState";
import LinkedTransactionsSection from "../travelfunds/LinkedTransactionsSection";
import {
  Sheet,
  SheetCloseButton,
  SheetContent,
  SheetTitle,
} from "../../components/ui/sheet";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { GpsKillBanner, type GpsKillStatus } from "./GpsKillBanner";
import { useImagePrefetch } from "../journal/useImagePrefetch";
import { useEgressMeter } from "../journal/useEgressMeter";
import { uploadStoryImage, type StoryImageDraft } from "../journal/storyImageUpload";
import {
  PhotoRouletteSheet,
  type PhotoRouletteSelection,
} from "../photo-roulette/PhotoRouletteSheet";
import { isPhotoRouletteAvailable } from "../photo-roulette/photoLibrary";
import { useBackgroundSave } from "../../providers/BackgroundSaveProvider";
import { useMessagingUnread } from "../messaging/useMessagingUnread";
import { useJournalUnread } from "../journal/useJournalUnread";
import { FeatureBoundary } from "../../components/resilience/FeatureBoundary";
import { useMusicSafe } from "../../providers/MusicProvider";
import { useTripAudioScenario } from "../../lib/audio/useTripAudioScenario";
import { useDebugLogger } from "../../debug/useDebugLogger";
import { useCenteringCalibration } from "../../debug/useCenteringCalibration";
import {
  bandFractionOf,
  isOccluded,
  readFocusGeometry,
  readOccluderPadding,
  type FocusGeometry,
} from "./focusCoordinate";
import { circlePolygon } from "./circlePolygon";
import { useTripPath } from "./useTripPath";
import { distanceMeters } from "../../lib/geoUtils";
import { createBrowserFixGate } from "./browserFixGate";
import { fixFromBrowserPosition, fixFromNative, type Fix } from "./publishing/fix";
import { useLocationPublisher } from "./publishing/useLocationPublisher";
import { useFixOverlayEnabled } from "../../lib/fixOverlayToggle";
import { useFixOverlay } from "./useFixOverlay";
import { useCloakingZones } from "./useCloakingZones";
import { DebugChip } from "../../debug/DebugChip";
import { useTheme } from "../../providers/ThemeProvider";
import React, { Suspense } from "react";
import { cn } from "../../lib/utils";
import { isEnabled, isCategoryEnabled, log as rawLog, logMapError, logMapEvent } from "../../debug/debugLogger";
import {
  MOOD_LABELS,
  MOOD_VALUES,
  ENERGY_LABELS,
  ENERGY_VALUES,
  STOMACH_LABELS,
  STOMACH_VALUES,
  STRESS_LABELS,
  STRESS_VALUES,
  SCHEDULE_LABELS,
  SCHEDULE_VALUES,
  ENERGY_SCORE_FOR_LEVEL,
  STRESS_SCORE_FOR_LEVEL,
  STOMACH_SCORE_FOR_LEVEL,
} from "../travelstate/travelerStateUtils";
import { isFiniteRouteCoordinate } from "../../lib/routeVoteUtils";
import { TERMS } from "../../copy/terminology";
import { useSheetPersonalities } from "../redesign/sheetPersonality";
import {
  getActiveMapCooldown,
  getMapProxyConfigHint,
  getMapStyleResolution,
  MAP_COOLDOWN_EVENT,
  MAP_COOLDOWN_KEY,
  readMapCooldownState,
  resetMapCooldown,
  triggerMapCooldown,
  type MapCooldownState,
} from "./mapService";

const AddCheckpointSheet = React.lazy(() => import("./AddCheckpointSheet"));
const ReplaySpeedSheet = React.lazy(() => import("./ReplaySpeedSheet"));
const ReplayDateRangeSheet = React.lazy(() => import("./ReplayDateRangeSheet"));
const ReplayStartSheet = React.lazy(() => import("./ReplayStartSheet"));
const ReplaySettingsSheet = React.lazy(() => import("./ReplaySettingsSheet"));
const MissionPanel = React.lazy(() => import("../missions/MissionPanel"));
const RouteVotePanel = React.lazy(() => import("../routevote/RouteVotePanel"));
const TravelerStateSheet = React.lazy(() => import("../travelstate/TravelerStateSheet"));
const TravelFundsSheet = React.lazy(() => import("../travelfunds/TravelFundsSheet"));
const JournalSheet = React.lazy(() => import("../journal/JournalSheet"));
const StoryDetailSheet = React.lazy(() => import("../journal/StoryDetailSheet"));
const AchievementsConnected = React.lazy(() => import("../achievements/AchievementsConnected"));
const MessagingSheet = React.lazy(() => import("../messaging/MessagingSheet").then(m => ({ default: m.MessagingSheet })));

const SEATTLE_CENTER: [number, number] = [-122.3321, 47.6062];

// Max gap between a gesture-driven follow drop and the app backgrounding for us
// to treat the drop as an accidental swipe-away graze and restore follow on
// resume. A swipe-up-to-background fires both well within this window.
const FOLLOW_RESTORE_GRACE_MS = 2000;

/** How long a device fix counts as current without a newer one; after it the Traveler reads the server position again. */
const OWN_FIX_FRESH_MS = 2 * 60_000;

/** Map pins requested per page of `listTripMapPins` (the backend's page ceiling). */
const PIN_PAGE_SIZE = 200;
/** How long a Traveler's server backfill waits for the phone's first route answer: the phone answers in about a second, and a silent one must not leave the map with neither source. */
const ROUTE_RECORD_WAIT_MS = 5000;

/**
 * Pins once each, in the order `listCheckpointMapPins` returns them (`happenedAt`, else `createdAt`; ties by
 * `createdAt`). Pages arrive newest-created first, and the map draws the trip path in this order.
 */
function sortPinsByStoryTime(rows: readonly CheckpointMapPin[]): CheckpointMapPin[] {
  const byId = new Map(rows.map((row) => [row._id, row]));
  return [...byId.values()].sort((a, b) => {
    const aTime = a.happenedAt ?? a.createdAt;
    const bTime = b.happenedAt ?? b.createdAt;
    return aTime !== bTime ? aTime - bTime : a.createdAt - b.createdAt;
  });
}

function pickLatestCheckpointCenter(
  checkpoints: CheckpointMapPin[] | undefined,
): [number, number] | null {
  if (!checkpoints?.length) return null;
  let best: CheckpointMapPin | null = null;
  let bestTs = -Infinity;
  for (const c of checkpoints) {
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
    const ts = c.happenedAt ?? c.createdAt;
    if (ts > bestTs) {
      best = c;
      bestTs = ts;
    }
  }
  return best ? [best.lon as number, best.lat as number] : null;
}
// Debug-only: while the GPS Fix Overlay is on, poll a fresh fix this often so the
// sampler sees a dense stream (~5m apart at walking pace). This surfaces the
// "rejected" (red) fixes that the native 50m distanceFilter would otherwise eat
// before the sampler ever runs. Off by default; no effect when the overlay is off.
const FIX_OVERLAY_DEBUG_POLL_MS = 4_000;
const REPLAY_BASE_BEAT_MS = 200;
// Checkpoint pins dwell longer than the base beat so the POI overlay has room to
// slide in, be read, and slide out. Scales with replaySpeed like the base beat, but
// never below the floor so the card still plays its slide-in/out even at high speed.
const REPLAY_CHECKPOINT_DWELL_MS = 3000;
const REPLAY_CHECKPOINT_DWELL_FLOOR_MS = 700;
// The finale credits play the map replay at a fixed cinematic 0.5x. Scoped to the
// finale via effectiveReplaySpeed so it never persists to the user's normal replay.
const FINALE_REPLAY_SPEED = 0.5;
// Cap for the delay before the POI overlay appears on a checkpoint beat (so the card
// animates in after the camera eases onto the pin). The actual delay scales down with
// the checkpoint dwell at higher speeds — see the overlay effect.
const REPLAY_OVERLAY_SETTLE_MS = 650;
// Single source of truth for a replay pin's beat duration: breadcrumbs tick at the
// base beat (60ms floor), checkpoints dwell longer (REPLAY_CHECKPOINT_DWELL_FLOOR_MS
// floor); both scale by replaySpeed. Used by the beat scheduler, the camera ease, and
// the marker glide so the three can never drift out of sync.
export function replayBeatMs(kind: "checkpoint" | "breadcrumb", replaySpeed: number) {
  const base = kind === "checkpoint" ? REPLAY_CHECKPOINT_DWELL_MS : REPLAY_BASE_BEAT_MS;
  const floor = kind === "checkpoint" ? REPLAY_CHECKPOINT_DWELL_FLOOR_MS : 60;
  return Math.max(floor, Math.round(base / replaySpeed));
}
// Above the ~3.3x beat floor, ticking faster than 60ms just floods the render loop, so
// higher speeds stop covering more ground. Instead, advance multiple breadcrumbs per
// floored beat = how many breadcrumbs *would* have elapsed in one floored beat at this
// speed. So 30x genuinely traverses ~6x faster than 5x without a faster tick rate.
export function replayPinStep(replaySpeed: number) {
  const idealBeatMs = REPLAY_BASE_BEAT_MS / replaySpeed;
  return Math.max(1, Math.round(replayBeatMs("breadcrumb", replaySpeed) / idealBeatMs));
}
// Advance the playhead by up to `step` pins, but never skip past a checkpoint (story) —
// stop on the first one in range so every story still gets its dwell and card.
export function advanceReplayIndex(
  current: number,
  pins: readonly { kind: "checkpoint" | "breadcrumb" }[],
  endIndex: number,
  step: number,
) {
  const target = Math.min(current + Math.max(1, step), endIndex);
  for (let i = current + 1; i <= target && i < endIndex; i += 1) {
    if (pins[i]?.kind === "checkpoint") return i;
  }
  return target;
}
const FINALE_FIT_MAX_ZOOM = 18;
// Discrete playback speeds offered in the Speed sheet. 20x/30x clamp at the
// 60ms beat floor in the beat-scheduling effect, so they top out near 16x of
// visible cadence — kept for parity with the design's fast-shuttle affordance.
const REPLAY_SPEED_OPTIONS = [0.5, 1, 2, 5, 10, 20, 30] as const;


const BOTTOM_SHEET_ERROR_CLASS =
  "fold-error-bottom absolute inset-x-0 bottom-0 z-[4] grid gap-3 border-t bg-background p-4 text-sm shadow-lg";
const CARD_ERROR_CLASS =
  "grid w-56 gap-3 rounded-md border bg-background/95 p-3 text-xs shadow-md backdrop-blur-sm";


type CoordinatePickMode = {
  label: string;
  callback: (coord: { lat: number; lon: number }) => void;
  /** Sheet selector that owns the originating form, used to re-center the
   * map above it after confirm so the picked point isn't hidden by the sheet. */
  sheetSelector: string | null;
  /** Existing coordinate the form holds (e.g. when editing an existing pin via
   * "Change"). The picker eases the map to this point on entry so the user
   * starts looking at the original location instead of wherever they were panning. */
  initialCoord?: { lat: number; lon: number } | null;
};

export type CoordinatePickOptions = {
  initialCoord?: { lat: number; lon: number } | null;
};

export type CoordinatePickRequest = (
  callback: (coord: { lat: number; lon: number }) => void,
  options?: CoordinatePickOptions,
) => void;

export type RouteVoteCoordinatePickRequest = (
  optionIndex: number,
  callback: (coord: { lat: number; lon: number }) => void,
  options?: CoordinatePickOptions,
) => void;

type DebugOpenSource = {
  source: string;
  sourceLabel: string;
};


type FocusEntry = {
  coord: { lat: number; lon: number };
  trigger: string;
  sheetSelector: string | null;
  minZoom?: number;
  geometry: FocusGeometry;
};

type ActiveFocus =
  | {
      kind: "center";
      coord: { lat: number; lon: number };
      trigger: string;
      sheetSelector: string | null;
      minZoom?: number;
      duration?: number;
    }
  | {
      kind: "fit";
      bounds: [[number, number], [number, number]];
      trigger: string;
      sheetSelector: string | null;
      maxZoom?: number;
      duration?: number;
    };

/** How long after a focus the user's first pan counts as "teach me the spot". */
const FOCUS_TEACH_WINDOW_MS = 8_000;
/** In calibration mode, ignore teach drags smaller than this (mouse jitter). */
const FOCUS_ADJUST_MIN_PX = 20;
/** Sheet height change (px) below which a resize does not trigger a recenter. */
const SHEET_RESIZE_THRESHOLD_PX = 8;
/** A sheet shorter than this is closing/animating out — never recenter for it. */
const SHEET_MIN_OPEN_PX = 120;
/** Debounce window collapsing animate-in resize frames into one recenter. */
const SHEET_RESIZE_DEBOUNCE_MS = 120;
/** Photo Roulette targets the center of the map area visible between HUD and sheet. */
const PHOTO_ROULETTE_ANCHOR = { x: 0.5, y: 0.5 } as const;

const UNKNOWN_DEBUG_SOURCE: DebugOpenSource = {
  source: "unknown",
  sourceLabel: "Unknown",
};

function isFiniteLngLatBounds(
  bounds: [[number, number], [number, number]],
) {
  return bounds.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function getNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}


function formatReplayDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
}

function roundedCoordinate(value: number) {
  return Number(value.toFixed(4));
}


function mapLibreErrorDetails(event: unknown) {
  const eventRecord = asRecord(event);
  const error = asRecord(eventRecord?.error) ?? eventRecord;
  const response = asRecord(error?.response);
  const request = asRecord(error?.request);
  const resource = asRecord(error?.resource);
  const status =
    getNumber(error?.status) ??
    getNumber(error?.statusCode) ??
    getNumber(response?.status);
  const url =
    getString(error?.url) ??
    getString(request?.url) ??
    getString(resource?.url) ??
    getString(response?.url);

  return {
    message: getString(error?.message),
    status,
    url,
    component: getString(error?.component),
  };
}

function mapResourceKind(url?: string, component?: string): "style" | "tilejson" | "tile" | "asset" | "unknown" {
  if (component === "style") return "style";
  if (!url) return "unknown";
  try {
    const path = new URL(url, window.location.origin).pathname;
    if (path.includes("/map/style")) return "style";
    if (path.includes("/map/tilejson/")) return "tilejson";
    if (path.includes("/map/tile/")) return "tile";
    if (path.includes("/map/asset/")) return "asset";
  } catch {
    return "unknown";
  }
  return "unknown";
}

function createMapFailureStats() {
  return {
    counts: {} as Record<string, number>,
    sampleKeys: new Set<string>(),
    samples: [] as Array<{
      status?: number;
      url?: string;
      kind: string;
      message?: string;
    }>,
    total: 0,
  };
}

function setMapInteractionsEnabled(map: maplibregl.Map, enabled: boolean) {
  const handlers = [
    map.dragPan,
    map.scrollZoom,
    map.boxZoom,
    map.dragRotate,
    map.keyboard,
    map.doubleClickZoom,
    map.touchZoomRotate,
  ];
  for (const handler of handlers) {
    if (enabled) {
      handler.enable();
    } else {
      handler.disable();
    }
  }
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------


function CheckpointMarkers({
  map,
  checkpoints,
  onCheckpointClick,
}: {
  map: maplibregl.Map | null;
  checkpoints: CheckpointMapPin[];
  onCheckpointClick: (checkpoint: CheckpointMapPin) => void;
}) {
  const markersRef = useRef<Marker[]>([]);
  const onClickRef = useRef(onCheckpointClick);
  onClickRef.current = onCheckpointClick;

  useEffect(() => {
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = checkpoints.filter((cp) => cp.lat !== undefined && cp.lon !== undefined).map((checkpoint) => {
      const marker = new maplibregl.Marker({ color: "#d92332" })
        .setLngLat([checkpoint.lon!, checkpoint.lat!])
        .addTo(map);

      const el = marker.getElement();
      el.style.cursor = "pointer";
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onClickRef.current(checkpoint);
      });

      return marker;
    });

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
    };
  // onCheckpointClick intentionally omitted — kept fresh via onClickRef

  }, [map, checkpoints]);

  return null;
}

function AccuracyCircle({
  map,
  position,
  isVisible,
  color,
}: {
  map: maplibregl.Map | null;
  position: { lat: number; lon: number; accuracy?: number } | null;
  isVisible: boolean;
  color: string;
}) {
  useEffect(() => {
    if (!map) return;

    const isStyleReady = () => map.isStyleLoaded() === true;
    const removeAccuracyCircle = () => {
      if (!isStyleReady()) return;
      if (map.getLayer("accuracy-circle-fill")) map.removeLayer("accuracy-circle-fill");
      if (map.getLayer("accuracy-circle-stroke")) map.removeLayer("accuracy-circle-stroke");
      if (map.getSource("accuracy-circle")) map.removeSource("accuracy-circle");
    };

    const syncAccuracyCircle = () => {
      if (!position || !position.accuracy || !isVisible) {
        removeAccuracyCircle();
        return;
      }

      if (!isStyleReady()) return;

      const geojson = circlePolygon(position.lat, position.lon, position.accuracy);
      const source = map.getSource("accuracy-circle") as maplibregl.GeoJSONSource | undefined;

      if (source) {
        if (typeof source.setData === "function") {
          source.setData(geojson);
        }
        if (typeof map.setPaintProperty === "function") {
          if (map.getLayer("accuracy-circle-fill")) {
            map.setPaintProperty("accuracy-circle-fill", "fill-color", color);
          }
          if (map.getLayer("accuracy-circle-stroke")) {
            map.setPaintProperty("accuracy-circle-stroke", "line-color", color);
          }
        }
      } else if (typeof map.addSource === "function") {
        map.addSource("accuracy-circle", {
          type: "geojson",
          data: geojson,
        });
      }

      if (!map.getLayer("accuracy-circle-fill") && typeof map.addLayer === "function") {
        map.addLayer({
          id: "accuracy-circle-fill",
          type: "fill",
          source: "accuracy-circle",
          paint: {
            "fill-color": color,
            "fill-opacity": 0.12,
          },
        });
      }

      if (!map.getLayer("accuracy-circle-stroke") && typeof map.addLayer === "function") {
        map.addLayer({
          id: "accuracy-circle-stroke",
          type: "line",
          source: "accuracy-circle",
          paint: {
            "line-color": color,
            "line-width": 1,
            "line-opacity": 0.25,
          },
        });
      }
    };

    syncAccuracyCircle();
    const loadSubscription = map.on("load", syncAccuracyCircle);
    const styleLoadSubscription = map.on("style.load", syncAccuracyCircle);

    return () => {
      if (typeof loadSubscription.unsubscribe === "function") {
        loadSubscription.unsubscribe();
      } else if (typeof (map as { off?: (event: string, listener: () => void) => void }).off === "function") {
        (map as { off: (event: string, listener: () => void) => void }).off("load", syncAccuracyCircle);
      }
      if (typeof styleLoadSubscription.unsubscribe === "function") {
        styleLoadSubscription.unsubscribe();
      } else if (typeof (map as { off?: (event: string, listener: () => void) => void }).off === "function") {
        (map as { off: (event: string, listener: () => void) => void }).off("style.load", syncAccuracyCircle);
      }
    };
  }, [map, position, isVisible, color]);

  // Final cleanup on unmount
  useEffect(() => {
    return () => {
      if (map) {
        if (map.isStyleLoaded() !== true) return;
        if (map.getLayer("accuracy-circle-fill")) map.removeLayer("accuracy-circle-fill");
        if (map.getLayer("accuracy-circle-stroke")) map.removeLayer("accuracy-circle-stroke");
        if (map.getSource("accuracy-circle")) map.removeSource("accuracy-circle");
      }
    };
  }, [map]);

  return null;
}

function PreviewPinMarker({
  map,
  coord,
}: {
  map: maplibregl.Map | null;
  coord: { lat: number; lon: number } | null;
}) {
  const markerRef = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    if (!map) return;
    if (!coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lon)) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (markerRef.current) {
      markerRef.current.setLngLat([coord.lon, coord.lat]);
    } else {
      const el = document.createElement("div");
      el.className = "preview-pin-marker";
      el.setAttribute("aria-label", "Selected location");
      el.style.cssText = "pointer-events:none;line-height:0";
      el.innerHTML = `
        <svg width="36" height="48" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.55))">
          <path d="M15 0 C23.284 0 30 6.716 30 15 C30 23.5 15 40 15 40 C15 40 0 23.5 0 15 C0 6.716 6.716 0 15 0 Z" style="fill:#10b981;stroke:white;stroke-width:2"/>
          <circle cx="15" cy="15" r="5" style="fill:white"/>
        </svg>
      `;
      markerRef.current = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([coord.lon, coord.lat])
        .addTo(map);
    }
    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
    };
  }, [map, coord]);
  return null;
}

function ReplayFocusMarker({
  map,
  position,
  duration = 0,
}: {
  map: maplibregl.Map | null;
  position: { lat: number; lon: number } | null;
  duration?: number;
}) {
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const rafRef = useRef<number | null>(null);
  const addedRef = useRef(false);
  // The marker's currently displayed coordinate, so each new target tweens from where
  // the dot actually is rather than snapping.
  const displayedRef = useRef<{ lat: number; lon: number } | null>(null);

  // Create the marker once per map and reuse it. (A fresh marker on every position
  // change would teleport the dot and defeat the glide.)
  useEffect(() => {
    if (!map) return;
    const el = document.createElement("div");
    el.className = "replay-focus-marker";
    const ring = document.createElement("div");
    ring.className = "replay-focus-ring";
    const dot = document.createElement("div");
    dot.className = "replay-focus-dot";
    el.appendChild(ring);
    el.appendChild(dot);
    markerRef.current = new maplibregl.Marker({ element: el, anchor: "center" });
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      markerRef.current?.remove();
      markerRef.current = null;
      addedRef.current = false;
      displayedRef.current = null;
    };
  }, [map]);

  // Glide toward each new target. Keyed on the primitive lat/lon (not the object) so a
  // re-render with the same pin doesn't restart the tween. duration <= 0 jumps instantly
  // (checkpoints); breadcrumbs interpolate linearly over the beat so the dot slides.
  const lat = position?.lat ?? null;
  const lon = position?.lon ?? null;
  useEffect(() => {
    const marker = markerRef.current;
    if (!map || !marker) return;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (lat === null || lon === null) {
      if (addedRef.current) {
        marker.remove();
        addedRef.current = false;
      }
      displayedRef.current = null;
      return;
    }

    // First reveal (or after being hidden): place and add without a tween.
    if (!addedRef.current || !displayedRef.current || duration <= 0) {
      marker.setLngLat([lon, lat]);
      if (!addedRef.current) {
        marker.addTo(map);
        addedRef.current = true;
      }
      displayedRef.current = { lat, lon };
      return;
    }

    const start = performance.now();
    const { lat: startLat, lon: startLon } = displayedRef.current;
    const dLat = lat - startLat;
    const dLon = lon - startLon;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const curLat = startLat + dLat * t;
      const curLon = startLon + dLon * t;
      marker.setLngLat([curLon, curLat]);
      displayedRef.current = { lat: curLat, lon: curLon };
      rafRef.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    rafRef.current = requestAnimationFrame(step);
  }, [map, lat, lon, duration]);

  return null;
}

function ReplayCheckpointOverlay({
  pin,
  note,
  onClick,
  token,
  finale = false,
  transitionScale = 1,
}: {
  pin: ReplayPin;
  note?: string;
  onClick: () => void;
  token: string;
  finale?: boolean;
  transitionScale?: number;
}) {
  const log = useDebugLogger("ReplayCheckpointOverlay", "src/features/map/TripMap.tsx");
  // Performance instrumentation only — refs so timing capture doesn't trigger renders.
  const metricsRef = useRef<{ startAt: number; urlReadyAt?: number; imageId?: string } | null>(null);

  useEffect(() => {
    metricsRef.current = pin.imageId ? { startAt: performance.now(), imageId: pin.imageId } : null;
  }, [pin.eventId, pin.imageId]);

  const image = useTripQuery(
    tripcastApi.replayImages.resolveUrl,
    pin.imageId ? { token, imageId: pin.imageId, context: "replay" } : "skip",
  );
  const imageUrl = image?.url;

  useEffect(() => {
    const m = metricsRef.current;
    if (imageUrl && m && !m.urlReadyAt) m.urlReadyAt = performance.now();
  }, [imageUrl]);

  // Stable scrapbook tilt in [-2, 2] degrees, seeded by the pin so it doesn't
  // jitter as the card re-renders.
  const tilt = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < pin.eventId.length; i++) {
      hash = (hash * 31 + pin.eventId.charCodeAt(i)) | 0;
    }
    return ((Math.abs(hash) % 41) - 20) / 10;
  }, [pin.eventId]);

  // Fixed band, decoupled from the pin's screen position so it never drifts when
  // the user pans and never collides with the chrome. z below the dock/HUD so
  // they always win if they ever overlap. The card is anchored by its bottom
  // edge so it grows upward (away from the pin) when a photo is present, sitting
  // just above the camera-centered pin:
  // - Normal replay: pin centers ~0.62 of the band above the HUD.
  // - Finale: pin centers in the band between the finale header and the credits
  //   banner, so the card tucks into the open space above it.
  const bandClass = finale ? "bottom-[68%]" : "bottom-[52%]";
  return (
    <div
      data-replay-poi=""
      data-fold-segment="poi"
      className={cn("pointer-events-none absolute inset-x-0 z-[19] flex justify-center px-4", bandClass)}
    >
      <ReplayPoiCard
        imageUrl={imageUrl}
        photoPending={!!pin.imageId && !imageUrl}
        title={pin.title || "Checkpoint"}
        note={note}
        tilt={tilt}
        onClick={onClick}
        transitionScale={transitionScale}
        onImageLoad={(w, h) => {
          const m = metricsRef.current;
          const now = performance.now();
          const totalMs = m ? Math.round(now - m.startAt) : undefined;
          const urlFetchMs = m?.urlReadyAt ? Math.round(m.urlReadyAt - m.startAt) : undefined;
          const downloadMs = m?.urlReadyAt ? Math.round(now - m.urlReadyAt) : undefined;
          log.logPerformance("story-image:render", {
            source: "replay",
            totalMs,
            urlFetchMs,
            downloadMs,
            naturalWidth: w,
            naturalHeight: h,
            eventId: pin.eventId,
          });
        }}
      />
    </div>
  );
}

function TravelerLocationMarker({
  map,
  position,
  isPulsing,
  caption = null,
}: {
  map: maplibregl.Map | null;
  position: { lat: number; lon: number } | null;
  isPulsing?: boolean;
  caption?: string | null;
}) {
  const markerRef = useRef<maplibregl.Marker | null>(null);

  useEffect(() => {
    if (!map) return;

    if (!position) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    const markerClassName = isPulsing
      ? "traveler-location-marker traveler-location-marker--pulsing"
      : "traveler-location-marker";

    if (markerRef.current) {
      markerRef.current.setLngLat([position.lon, position.lat]);
      markerRef.current.getElement().className = markerClassName;
    } else {
      const el = document.createElement("div");
      el.className = markerClassName;

      const ring = document.createElement("div");
      ring.className = "traveler-location-ring";

      const dot = document.createElement("div");
      dot.className = "traveler-location-dot";

      el.appendChild(ring);
      el.appendChild(dot);

      if (caption) {
        const label = document.createElement("div");
        label.dataset.travelerParkedCaption = "";
        label.textContent = caption;
        label.style.cssText =
          "position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:4px;white-space:nowrap;padding:2px 8px;border-radius:999px;background:var(--bg-card);color:var(--ink-1);font-size:11px;font-weight:600;box-shadow:var(--shadow-card);pointer-events:none;";
        el.appendChild(label);
      }

      markerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([position.lon, position.lat])
        .addTo(map);
    }

    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
    };
  }, [map, position, isPulsing, caption]);

  return null;
}


const CLOAKING_RADIUS_OPTIONS = [
  { value: 100, label: "100 m" },
  { value: 200, label: "200 m" },
  { value: 500, label: "500 m" },
  { value: 1000, label: "1 km" },
];

function CloakingPinSheet({
  pin,
  token,
  onClose,
  onDeleted,
}: {
  pin: CloakingPin;
  token: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [labelInput, setLabelInput] = useState(pin.label ?? "");
  const [radiusMeters, setRadiusMeters] = useState(pin.radiusMeters);
  const updatePin = useMutation(tripcastApi.cloakingPins.travelerUpdateCloakingPin);
  const deletePin = useMutation(tripcastApi.cloakingPins.travelerDeleteCloakingPin);

  const isDirty = labelInput !== (pin.label ?? "") || radiusMeters !== pin.radiusMeters;

  function handleSave() {
    updatePin({ token, pinId: pin._id, radiusMeters, label: labelInput.trim() || undefined })
      .then(onClose)
      .catch(() => {});
  }

  function handleDelete() {
    deletePin({ token, pinId: pin._id }).catch(() => {});
    onDeleted();
  }

  return (
    <div className="flex flex-col gap-5 px-4 pb-6 pt-4">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#6b7280] text-white shadow-sm">
          <EyeOff className="h-4 w-4" />
        </span>
        <div>
          <h2 className="font-[var(--font-display)] text-lg font-extrabold tracking-tight text-[var(--ink-1)]">
            Cloaking Zone
          </h2>
          <p className="text-xs text-[var(--ink-3)]">
            {pin.lat.toFixed(5)}, {pin.lon.toFixed(5)}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-[var(--ink-2)]">Label (optional)</label>
        <input
          type="text"
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
          placeholder="e.g. Home, Hotel"
          maxLength={60}
          className="w-full rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper-2)] px-3 py-2 text-sm text-[var(--ink-1)] placeholder:text-[var(--ink-3)] focus:outline-none focus:ring-2 focus:ring-[#7a9cdc]"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-[var(--ink-2)]">Zone radius</label>
        <div className="flex gap-1.5">
          {CLOAKING_RADIUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`flex-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                radiusMeters === opt.value
                  ? "border-[#7a9cdc] bg-[#7a9cdc] text-white"
                  : "border-[var(--line-soft)] bg-[var(--bg-paper-2)] text-[var(--ink-2)] hover:bg-[var(--bg-paper-3)]"
              }`}
              onClick={() => setRadiusMeters(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {isDirty && (
          <button
            className="w-full rounded-lg bg-[#7a9cdc] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            onClick={handleSave}
          >
            Save changes
          </button>
        )}
        <button
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-500 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
          onClick={handleDelete}
        >
          <Trash2 className="h-4 w-4" />
          Delete zone
        </button>
      </div>
    </div>
  );
}

/** A Story form's prefill; a mission completion also carries the trip its mission was shown on (`trip`). */
type StoryPrefill = CheckpointPrefill & { trip?: TripTarget | null };

function ConvexCheckpointSheet({
  selectedCoordinate,
  token,
  onClose,
  prefill,
  prefillImage,
  onCheckpointCreated,
  onBack,
  setSelectedCoordinate,
  centerMapOnCoordinate,
  debugSource,
  onSaveQueued,
}: {
  selectedCoordinate: SelectedCoordinate | null;
  token: string;
  onClose: () => void;
  prefill?: StoryPrefill;
  prefillImage?: StoryImageDraft;
  onCheckpointCreated?: (id: string, prefill?: CheckpointPrefill) => void;
  onBack?: () => void;
  setSelectedCoordinate: (coord: SelectedCoordinate | null) => void;
  centerMapOnCoordinate: (coord: { lat: number; lon: number }) => void;
  debugSource?: DebugOpenSource;
  onSaveQueued?: () => void;
}) {
  const log = useDebugLogger("ConvexCheckpointSheet", "src/features/map/TripMap.tsx");
  const bgSave = useBackgroundSave();
  const convex = useConvex();
  // The trip this Story writes to (rule 3), captured when the form OPENS: a mission completion brings the trip its
  // mission was shown on, any other Story takes the trip on screen at that moment. It is kept until the form closes,
  // whatever the view does meanwhile (Return to current, a switch from another device), and stamped on the queued save.
  // Multi-trip off: `null`, so the save is untagged as today.
  const { viewingTrip } = useTripContext();
  const formOpen = selectedCoordinate !== null;
  const [openedOn, setOpenedOn] = useState<{ open: boolean; trip: TripTarget | null }>({ open: false, trip: null });
  if (openedOn.open !== formOpen) {
    setOpenedOn({ open: formOpen, trip: formOpen ? (prefill?.trip ?? viewingTrip) : null });
  }
  const isFromMission = Boolean(prefill?.missionId);
  const badgeDefinitions = useQuery(
    tripcastApi.badges.listBadgeDefinitions,
    isFromMission ? { token } : "skip",
  );

  const [stateOpen, setStateOpen] = useState(false);
  const [awardBadgeType, setAwardBadgeType] = useState<BadgeType | null>(null);
  // Pre-creation staging: transactions picked or newly-created via the
  // TransactionPickerSheet, linked to the new checkpoint after save. Cleared
  // when the sheet closes.
  const [stagedTransactions, setStagedTransactions] = useState<Transaction[]>([]);
  const [moodValue, setMoodValue] = useState<import("../../convex/tripcastApi").TravelerMoodValue | undefined>();
  const [energyLevel, setEnergyLevel] = useState<import("../../convex/tripcastApi").TravelerEnergyLevel | undefined>();
  const [stomachLevel, setStomachLevel] = useState<import("../../convex/tripcastApi").TravelerStomachLevel | undefined>();
  const [stressLevel, setStressLevel] = useState<import("../../convex/tripcastApi").TravelerStressLevel | undefined>();
  const [scheduleLevel, setScheduleLevel] = useState<import("../../convex/tripcastApi").TravelerSchedulePressureLevel | undefined>();
  const [quickNote, setQuickNote] = useState("");

  // Reset state fields when the sheet closes
  useEffect(() => {
    if (!selectedCoordinate) {
      setStateOpen(false);
      setMoodValue(undefined);
      setEnergyLevel(undefined);
      setStomachLevel(undefined);
      setStressLevel(undefined);
      setScheduleLevel(undefined);
      setQuickNote("");
      setAwardBadgeType(null);
      setStagedTransactions([]);
    }
  }, [selectedCoordinate]);

  function handleSave(args: Omit<AddCheckpointArgs, "token">, image?: StoryImageDraft) {
    void bgSave.startSave({
      ...args,
      showInStory: args.showInStory ?? true,
      moodValue,
      energyLevel,
      stomachLevel,
      stressLevel,
      schedulePressureLevel: scheduleLevel,
      statusNote: quickNote.trim() || undefined,
      stagedTransactionIds: stagedTransactions.map(tx => tx._id),
      awardBadgeType: awardBadgeType ?? undefined,
      prefill: prefill ? {
        completeMission: prefill.completeMission,
        mysteryReveal: prefill.mysteryReveal,
      } : undefined,
    } as any, image, onCheckpointCreated, openedOn.trip);
    onSaveQueued?.();
  }

  function Chips<T extends string>({ values, labels, selected, onSelect }: { values: T[]; labels: Record<T, string>; selected: T | undefined; onSelect: (v: T) => void }) {
    return (
      <div className="flex flex-wrap gap-1">
        {values.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onSelect(v)}
            className={`rounded-full px-2 py-0.5 text-xs font-medium transition-colors ${selected === v ? "bg-[var(--flag)] text-[var(--ink-on-brand)]" : "bg-[var(--bg-card)] text-[var(--ink-3)] hover:bg-[var(--meter-track)]"}`}
          >
            {labels[v]}
          </button>
        ))}
      </div>
    );
  }

  const stateSection = (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => setStateOpen((p) => !p)}
        className="flex items-center gap-1 text-xs font-semibold text-[var(--ink-3)] hover:text-[var(--ink-1)]"
      >
        <span>{stateOpen ? "▾" : "▸"}</span> Also update Traveler State
      </button>
      {stateOpen && (
        <div className="grid gap-3 rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] p-3 text-sm">
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Mood</span>
            <Chips values={MOOD_VALUES} labels={MOOD_LABELS} selected={moodValue} onSelect={setMoodValue} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Energy</span>
            <Chips values={ENERGY_VALUES} labels={ENERGY_LABELS} selected={energyLevel} onSelect={setEnergyLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Stomach</span>
            <Chips values={STOMACH_VALUES} labels={STOMACH_LABELS} selected={stomachLevel} onSelect={setStomachLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Stress</span>
            <Chips values={STRESS_VALUES} labels={STRESS_LABELS} selected={stressLevel} onSelect={setStressLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Schedule</span>
            <Chips values={SCHEDULE_VALUES} labels={SCHEDULE_LABELS} selected={scheduleLevel} onSelect={setScheduleLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Note</span>
            <textarea
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value.slice(0, 240))}
              rows={2}
              placeholder="How are you doing?"
              className="resize-none rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] px-2 py-1.5 text-sm text-[var(--ink-1)] outline-none placeholder:text-[var(--ink-3)] focus:border-[var(--flag)] focus:ring-1 focus:ring-[var(--flag)]"
            />
            <span className="text-right text-xs text-[var(--ink-3)]">{quickNote.length}/240</span>
          </div>
        </div>
      )}
      {isFromMission && (
        <div className="grid gap-2 rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] p-3 text-sm">
          <span className="text-xs font-semibold text-[var(--ink-3)]">
            Award a badge to the creator?{" "}
            <span className="font-normal">(optional)</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setAwardBadgeType(null)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                awardBadgeType === null
                  ? "bg-[var(--flag)] text-[var(--ink-on-brand)]"
                  : "bg-[var(--bg-card)] text-[var(--ink-3)] hover:bg-[var(--meter-track)]"
              }`}
            >
              None
            </button>
            {(badgeDefinitions ?? []).map((b) => (
              <button
                key={b.badgeType}
                type="button"
                onClick={() => {
                  setAwardBadgeType(b.badgeType);
                  log.logInteraction("badge:complete-as-story:select", {
                    badgeType: b.badgeType,
                  });
                }}
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  awardBadgeType === b.badgeType
                    ? "bg-[var(--flag)] text-[var(--ink-on-brand)]"
                    : "bg-[var(--bg-card)] text-[var(--ink-3)] hover:bg-[var(--meter-track)]"
                }`}
              >
                <span aria-hidden>{b.emoji}</span> {b.name}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[var(--ink-3)]">
            The badge is awarded to the Follower(s) credited on this Mission.
          </p>
        </div>
      )}
      <LinkedTransactionsSection
        token={token}
        mode="staging"
        staged={stagedTransactions}
        onStagedChange={setStagedTransactions}
      />
    </div>
  );

  return (
    <Suspense fallback={null}>
      <AddCheckpointSheet
        selectedCoordinate={selectedCoordinate}
        onClose={onClose}
        onSave={handleSave}
        tripTarget={openedOn.trip}
        stateSection={stateSection}
        prefill={prefill}
        prefillImage={prefillImage}
        onCheckpointCreated={onCheckpointCreated}
        onBack={onBack}
        onUploadImage={(file) => uploadStoryImage(file, () => convex.mutation(tripcastApi.checkpoints.generateStoryImageUploadUrl, { token }))}
        onCoordinateChange={(lat, lon) => {
          if (selectedCoordinate) {
            const next = { ...selectedCoordinate, lat, lon };
            setSelectedCoordinate(next);
            centerMapOnCoordinate(next);
          }
        }}
        debugSource={debugSource}
      />
    </Suspense>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

// Names which watcher (if any) currently owns GPS. `live-pill` is the only
// background-allowed reason. `map-foreground` is the foreground browser
// fallback that must be torn down on visibilitychange→hidden.
type GpsOwner =
  | { kind: "native"; reason: "live-pill"; startedAt: number }
  | { kind: "browser"; reason: "map-foreground"; startedAt: number }
  | null;
type SelectedStoryDetail = {
  eventId: string;
  checkpointId?: string;
  fallbackEvent: JournalEvent;
};

type StoryNavigationDirection = "previous" | "next";

type TripMapProps = {
  token: string;
  role: Role;
  locationResetNonce?: number;
  tripDataResetNonce?: number;
  gpsSuppressedUntil?: number | null;
  onEnableGps?: () => void;
  finaleReplayActive?: boolean;
  onOpenDebugPanel?: () => void;
  onMapLoaded?: () => void;
  /** Fires after the map's normal GPS watcher has registered, allowing App to
   * release its session-verification bootstrap watcher without a gap. */
  onGpsWatcherReady?: () => void;
  /** Fires when the crosshair location picker enters or exits. Used by App to
   * hide the TopBar / TripTicker so they don't overlap the helper banner. */
  onPickerActiveChange?: (active: boolean) => void;
  /** An agent write whose item to open; `onAgentItemTaken` fires once the map has it. */
  agentItem?: AgentOpenRequest | null;
  onAgentItemTaken?: () => void;
};

export default function TripMap({
  token,
  role,
  locationResetNonce = 0,
  tripDataResetNonce = 0,
  gpsSuppressedUntil = null,
  onEnableGps,
  finaleReplayActive = false,
  onOpenDebugPanel,
  onMapLoaded,
  onGpsWatcherReady,
  onPickerActiveChange,
  agentItem = null,
  onAgentItemTaken,
}: TripMapProps) {
  const storedLiveSharing = useLiveSharingEnabled();
  const isLocationSharing = role === "traveler" && storedLiveSharing;
  const {
    currentTrip,
    followerTrip,
    multiTripEnabled,
    viewingMode,
    viewingTripId,
    returnToCurrent,
    openPrivately,
    reportTripUnavailable,
    serverTripStatus = "known",
  } = useTripContext();
  // The map shows the viewed trip (`viewingTripId`); TripMap is never keyed by trip, so a view change resets and
  // rebinds below. The Traveler's live marker, accuracy circle, device trail and follow camera belong to the shared
  // current trip only: compared by trip id, never by viewing mode (a viewed trip can become the shared one).
  const showsLiveTraveler = role !== "traveler" || viewingTripId === null || viewingTripId === currentTrip?.tripId;
  const showsLiveTravelerRef = useRef(showsLiveTraveler);
  showsLiveTravelerRef.current = showsLiveTraveler;
  // Client caches and stored replay state are keyed by the viewed (Follower: followed) trip. The Legacy Trip (shared or
  // viewed privately), and no trip at all (multi-trip off, loading), keep today's keys (`null`), so existing caches keep
  // working. One rule for every feature: `useTripClientKey`.
  const tripCacheKey = useTripClientKey() || null;
  const viewingTripIdRef = useRef(viewingTripId);
  viewingTripIdRef.current = viewingTripId;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const activeMapStyleUrlRef = useRef<string | null>(null);
  const latestMapStyleUrlRef = useRef<string | null>(null);
  const placementModeRef = useRef(false);
  const browserLocationWatchRef = useRef<number | null>(null);
  // Names whichever watcher (if any) is currently delivering GPS. Read by the
  // visibilitychange listener and the debug logs so the user can answer
  // "what is keeping GPS on?" by reading a single log entry.
  const gpsOwnerRef = useRef<GpsOwner>(null);
  // Lets non-effect call sites (visibilitychange, pagehide, sign-out) tear down
  // the active watcher without waiting for the watcher effect to re-run.
  const gpsCleanupRef = useRef<(() => void) | null>(null);
  // Mirrors document.visibilityState. Used to refuse to start the foreground
  // browser watcher while the app is backgrounded (the leak scenario).
  const isAppActiveRef = useRef<boolean>(
    typeof document === "undefined" || document.visibilityState !== "hidden",
  );
  const gpsSuppressedRef = useRef(gpsSuppressedUntil !== null);
  const handledGpsKillDeadlineRef = useRef<number | null>(null);
  const lastGpsFixLogAtRef = useRef<number>(0);
  const lastHandledFixAtRef = useRef<number | null>(null);
  const isLocationSharingRef = useRef(role === "traveler" && getLiveSharingEnabled());
  const liveTrailEnabledRef = useRef(false);
  const liveTrailCanRecordRef = useRef(false);
  const liveTrailPermissionLoggedRef = useRef(false);
  const locationDeniedPromptedRef = useRef(false);
  const locationDeniedSettingsOpenedRef = useRef(false);
  const lastLocationFixAtRef = useRef<number | null>(null);
  const [locationStale, setLocationStale] = useState(false);
  const [gpsKillStatus, setGpsKillStatus] = useState<GpsKillStatus>("stopping");
  const [gpsKillSecondsRemaining, setGpsKillSecondsRemaining] = useState(0);
  const fixOverlayEnabled = useFixOverlayEnabled();
  const fixOverlayEnabledRef = useRef(fixOverlayEnabled);
  // The raw latest valid fix, written by every handled and every gate-rejected browser fix.
  // livePosition (state) is the displayed position and can be behind it while LIVE is off.
  const livePositionRef = useRef<Fix | null>(null);
  const coordinatePickModeRef = useRef<CoordinatePickMode | null>(null);
  const mapServiceUnavailableRef = useRef(false);
  const mapCooldownTriggeredRef = useRef(false);
  const mapDiagnosticFetchUrlRef = useRef<string | null>(null);
  const mapFailureStatsRef = useRef(createMapFailureStats());
  const mapLoadedRef = useRef(false);
  const didInitialCenterRef = useRef(false);
  // One-shot: the first local GPS fix may still turn Follow on. Outlives the pin fallback centering above.
  const autoFollowAllowedRef = useRef(true);
  // The viewed trip the camera still has to move to after a view change (null once done or cancelled by the user).
  const pendingTripCameraRef = useRef<string | null>(null);
  const didLaunchFixRef = useRef(false);
  // Follow-restore plumbing: an accidental pan while swiping the app away drops
  // follow just before iOS backgrounds us. We remember a *gesture-driven* drop
  // and, if the app backgrounds right after, re-engage follow on resume.
  const isFollowingRef = useRef(false);
  const lastGestureUnfollowAtRef = useRef<number>(0);
  const activeFollowEaseRef = useRef<{ lat: number; lon: number; until: number } | null>(null);
  const restoreFollowOnResumeRef = useRef(false);
  // Ref-pattern for onMapLoaded: the map-init effect must NOT re-run when the
  // parent passes a fresh callback identity (would tear down + rebuild the
  // entire MapLibre instance). We capture the latest callback here so the
  // `map.on("load", ...)` handler always invokes the freshest version.
  const onMapLoadedRef = useRef(onMapLoaded);
  onMapLoadedRef.current = onMapLoaded;
  const onGpsWatcherReadyRef = useRef(onGpsWatcherReady);
  onGpsWatcherReadyRef.current = onGpsWatcherReady;
  const mapInteractionsFrozenRef = useRef(false);
  const snappedReplayEventRef = useRef<string | null>(null);
  const finaleReplayStartedRef = useRef(false);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloakingPinsRef = useRef<CloakingPin[]>([]);
  // False until the zones query has returned: unknown is not "no zones", so the publisher holds.
  const cloakZonesKnownRef = useRef(false);
  const insideCloakingZoneRef = useRef(false);
  const enteredCloakAtRef = useRef<number | null>(null);
  const cloakToastShownRef = useRef(false);
  const cloakAutoShutoffFiredRef = useRef(false);
  const nativeOffReconciledRef = useRef(false);
  const cardsWrapperRef = useRef<HTMLDivElement>(null);
  // Focus-observability: pendingFocusRef carries the in-flight focus so the next
  // programmatic moveend can log where the pin actually settled; focusAdjustArmRef
  // is the short window where a user pan is interpreted as "teach me the spot."
  const pendingFocusRef = useRef<FocusEntry | null>(null);
  const focusAdjustArmRef = useRef<(FocusEntry & { until: number }) | null>(null);
  // The currently focused pin + which sheet occludes it. A ResizeObserver on that
  // sheet recenters as it animates in (and on list<->detail height changes), so the
  // pin lands centered even though the sheet is not at final height when focus fires.
  const activeFocusRef = useRef<ActiveFocus | null>(null);
  const sheetResizeObserverRef = useRef<ResizeObserver | null>(null);
  const sheetResizeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRecenterHeightRef = useRef<number>(-1);
  const music = useMusicSafe();
  const musicRef = useRef(music);
  const convex = useConvex();
  // Imperative trip calls (replay paging, resume targets, story pins, photo trail lookup) read the viewed trip.
  const tripConvex = useTripConvex();
  const log = useDebugLogger("TripMap", "src/features/map/TripMap.tsx");
  const calibration = useCenteringCalibration();
  // The moveend listener runs inside a mount-time closure, so mirror calibration
  // into a ref it can read at fire time.
  const calibrationRef = useRef(calibration);
  calibrationRef.current = calibration;
  const adaptiveGpsEnabled = useAdaptiveGpsEnabled();
  const nativeTrackingState = useNativeTrackingState();
  const nativePublishingState = useNativePublishingState();
  const nativeReadinessState = useNativeReadinessState();
  const nativeTrackingModeRef = useRef(nativeTrackingState.mode);
  nativeTrackingModeRef.current = nativeTrackingState.mode;

  const [mapInstance, setMapInstance] = useState<maplibregl.Map | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [selectedCoordinate, setSelectedCoordinate] = useState<SelectedCoordinate | null>(null);
  const [isPlacementMode, setIsPlacementMode] = useState(false);
  const [isPhotoRouletteOpen, setIsPhotoRouletteOpen] = useState(false);
  const [photoRouletteCoordinate, setPhotoRouletteCoordinate] = useState<{ lat: number; lon: number } | null>(null);
  const [photoRouletteDraftAssetId, setPhotoRouletteDraftAssetId] = useState<string | null>(null);
  const [photoRouletteQueuedAssetIds, setPhotoRouletteQueuedAssetIds] = useState<Set<string>>(() => new Set());
  const photoRouletteZoomRef = useRef<number | null>(null);
  const photoRouletteAvailable = useMemo(() => isPhotoRouletteAvailable(), []);
  const [isVotePanelOpen, setIsVotePanelOpen] = useState(false);
  const [isTravelerStateOpen, setIsTravelerStateOpen] = useState(false);
  const { dismissSave, retrySave } = useBackgroundSave();
  const [voteMapOverlay, setVoteMapOverlay] = useState<RouteVoteMapOverlayType | null>(null);
  const [voteOptionNumberById, setVoteOptionNumberById] = useState<Record<string, number> | null>(null);
  const [snoozedUntil, setSnoozedUntil] = useState<number | null>(() =>
    role === "traveler" ? readLiveSnooze() : null,
  );
  const [isSnoozeLiveOpen, setIsSnoozeLiveOpen] = useState(false);
  const [liveStartGate, setLiveStartGate] = useState<"private" | "completed" | null>(null);
  const [isStartTripLiveOpen, setIsStartTripLiveOpen] = useState(false);
  // The shared current trip the Reopen confirmation names (captured when it opens; the write goes to this trip).
  const [reopenTarget, setReopenTarget] = useState<{ tripId: string; title: string } | null>(null);
  const liveStopNotice = useSyncExternalStore(
    subscribeLiveSharingStopped,
    getLiveSharingStopNotice,
    getLiveSharingStopNotice,
  );
  const [localTrailPoints, setLocalTrailPoints] = useState<LocalTrailPoint[]>([]);
  const localTrailSnapshotRef = useRef<{ queueRevision: number; signature: string } | null>(null);
  // The phone's route record of the viewed current trip (Traveler, iOS): the ref is what the next snapshot asks from,
  // the state what the path draws (set once a block was applied), when it was last synced (the day window's "now", so a
  // return to the foreground moves the window) and the trip's entry count native reported (`recordSize`).
  const routeRecordRef = useRef<RouteRecordState | null>(null);
  const [routeRecord, setRouteRecord] = useState<{ record: RouteRecordState; syncedAt: number; recordSize: number } | null>(null);
  // The trip the phone has answered the route request for since the map became active (`undefined`: not yet): any answer.
  const [routeAnsweredTripId, setRouteAnsweredTripId] = useState<string | null | undefined>(undefined);
  const [routeWaitExpired, setRouteWaitExpired] = useState(false);
  const routeUnsupportedLoggedRef = useRef(false);
  // Debug Log volume (a snapshot follows every fix): the first `applied` after a load, a replace or a trip change only.
  const routeAppliedLoggedRef = useRef(false);
  const routeRenderLogRef = useRef<string | null>(null);
  // Mirrors document.visibilityState. Drives the foreground-only browser
  // watcher gate so it does not survive backgrounding (and to re-arm on
  // foreground without churning the native watcher when LIVE is on).
  const [isAppActive, setIsAppActive] = useState(
    typeof document === "undefined" || document.visibilityState !== "hidden",
  );
  const [displayedFix, setDisplayedFix] = useState<Fix | null>(null);
  // Position only: what the map and sheets read, without the publishing fields.
  const livePosition = useMemo(
    () => (displayedFix ? { lat: displayedFix.lat, lon: displayedFix.lon, accuracy: displayedFix.accuracy } : null),
    [displayedFix],
  );
  const [coordinatePickMode, setCoordinatePickMode] = useState<CoordinatePickMode | null>(null);
  // Live center of the map while the crosshair picker is active. Updated on
  // map "move" events so the helper banner reflects the candidate coordinate.
  const [pickCenter, setPickCenter] = useState<{ lat: number; lon: number } | null>(null);
  // Preview pin shown after a coordinate is confirmed but before the form
  // saves it (so the user can see where their selection landed while filling
  // out the rest of the form). Cleared when the picker re-opens (Change) or
  // the originating sheet closes.
  const [previewCoord, setPreviewCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastVariant, setToastVariant] = useState<"default" | "mystery">("default");
  const [debugShowAllMysteryPins, setDebugShowAllMysteryPins] = useState(() => {
    try {
      return localStorage.getItem("tripcast.mystery.showAllPinsDebug") === "true";
    } catch {
      return false;
    }
  });
  const [isJournalOpen, setIsJournalOpen] = useState(false);
  const [selectedStoryDetail, setSelectedStoryDetail] = useState<SelectedStoryDetail | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isPauseWithBreadcrumbsOpen, setIsPauseWithBreadcrumbsOpen] = useState(false);
  const [deletingBreadcrumbId, setDeletingBreadcrumbId] = useState<string | null>(null);
  const [storyOpenedFromJournal, setStoryOpenedFromJournal] = useState(false);
  const [isMessagingOpen, setIsMessagingOpen] = useState(false);
  const [isTravelFundsSheetOpen, setIsTravelFundsSheetOpen] = useState(false);
  const [selectedCloakingPin, setSelectedCloakingPin] = useState<CloakingPin | null>(null);
  const [isAchievementsOpen, setIsAchievementsOpen] = useState(false);
  const [isMissionsPanelOpen, setIsMissionsPanelOpen] = useState(false);
  const [isMissionDetailOpen, setIsMissionDetailOpen] = useState(false);
  const [journalDebugSource, setJournalDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [mapCooldownState, setMapCooldownState] = useState<MapCooldownState>(() => readMapCooldownState());
  // Basemap style fetch failure (e.g. a 404 from a misconfigured proxy host).
  // Distinct from the 403/429 cooldown path, which would otherwise leave the
  // basemap blank with no on-screen signal. Cleared on a successful map load.
  const [mapStyleError, setMapStyleError] = useState<{ status?: number } | null>(null);
  const [mapErrorDismissed, setMapErrorDismissed] = useState(false);
  const [mapInitRetryToken, setMapInitRetryToken] = useState(0);
  const [missionsDebugSource, setMissionsDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [votesDebugSource, setVotesDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [fundsDebugSource, setFundsDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [stateDebugSource, setStateDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [storyDebugSource, setStoryDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [checkInDebugSource, setCheckInDebugSource] = useState<DebugOpenSource>(UNKNOWN_DEBUG_SOURCE);
  const [pendingOpenMissionId, setPendingOpenMissionId] = useState<string | null>(null);
  const [pendingOpenMysteryMissionId, setPendingOpenMysteryMissionId] = useState<string | null>(null);
  const [missionPrefillCoordinate, setMissionPrefillCoordinate] = useState<{ lat: number; lon: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; lat: number; lon: number } | null>(null);
  // Mission Complete-as-Story flow: when the Traveler picks the "Complete as story"
  // branch in a mission detail, this prefill seeds AddCheckpointSheet with the
  // mission's title/location and carries the missionId through so we can call
  // `travelerCompleteMission` after the resulting story lands.
  const [storyPrefill, setStoryPrefill] = useState<StoryPrefill | null>(null);
  // Set alongside `storyPrefill` so hitting "← Back" inside the story sheet
  // can reopen MissionsPanel directly on the originating mission's detail
  // view (the four-button action set the Traveler expects to return to).
  const [pendingOpenDetailMissionId, setPendingOpenDetailMissionId] = useState<string | null>(null);
  const [pendingOpenVoteId, setPendingOpenVoteId] = useState<string | null>(null);
  const [prefillImage, setPrefillImage] = useState<StoryImageDraft | undefined>();
  const [replayActive, setReplayActive] = useState(false);
  // Apply and Reset close their sheets and load before `replayActive`; Follow AI Edits counts that as Replay.
  const [replayWindowLoads, setReplayWindowLoads] = useState(0);
  const [replayPlayheadIndex, setReplayPlayheadIndex] = useState<number | null>(null);
  const [replaySpeed, setReplaySpeed] = useState(1);
  // Speed that actually drives playback timing. The finale forces a cinematic 0.5x
  // without mutating the user's chosen replaySpeed, so 0.5x never persists past it.
  const effectiveReplaySpeed = finaleReplayActive ? FINALE_REPLAY_SPEED : replaySpeed;
  const [replayPaused, setReplayPaused] = useState(false);
  const [currentOverlayPin, setCurrentOverlayPin] = useState<ReplayPin | null>(null);
  const [replaySessionState, setReplaySessionState] = useState<ReplaySessionSnapshot>({
    pins: [], stories: [], breadcrumbs: [], hasMore: false, reachedTrueEnd: false, loading: false, error: null,
  });
  const replaySessionRef = useRef<ProgressiveReplaySession | null>(null);
  const replayManifest = useTripQuery(tripcastApi.replayRoutes.manifest, { token });
  const photoPreference = useQuery(tripcastApi.replayImages.preference, { token });
  const [replayContent, setReplayContent] = useState<"route" | "stories">("route");
  const replayWasActiveRef = useRef(false);
  const [replaySource, setReplaySource] = useState<ReplaySource | null>(null);
  const [replayBuffering, setReplayBuffering] = useState(false);
  const replayBufferStartedAtRef = useRef<number | null>(null);
  const replayIntendedToPlayRef = useRef(false);
  // Replay-only date window. Null = full trip (no narrowing). While active and
  // set, it filters all timestamped map state (checkpoints, journal, breadcrumbs,
  // missions, cloaking) and rebuilds the replay pins so the scrubber is bounded
  // to the window. Reset to null on every replay-stop path.
  const [replayWindow, setReplayWindow] = useState<{ startAt: number; endAt: number } | null>(null);
  const [isReplaySpeedSheetOpen, setIsReplaySpeedSheetOpen] = useState(false);
  const [isReplayDateSheetOpen, setIsReplayDateSheetOpen] = useState(false);
  const [isReplayStartSheetOpen, setIsReplayStartSheetOpen] = useState(false);
  const [replayStartError, setReplayStartError] = useState<string | null>(null);
  const [isReplaySettingsSheetOpen, setIsReplaySettingsSheetOpen] = useState(false);
  // Opening a replay control (speed/date) pauses playback; if it was playing when the
  // control opened, resume it once the control closes. Captured at open time.
  const replayResumeAfterControlRef = useRef(false);
  // Deliberate navigation: launch centering and auto-follow no longer own the camera.
  const supersedeLaunchCamera = useCallback(() => {
    didInitialCenterRef.current = true;
    autoFollowAllowedRef.current = false;
  }, []);
  const stopFollowing = useCallback(() => {
    supersedeLaunchCamera();
    setIsFollowing(false);
  }, [supersedeLaunchCamera]);
  // Follow drop triggered by a map pan/zoom gesture (not a sheet/nav action).
  // Stamps the time so the lifecycle handler can tell an accidental
  // swipe-away pan from a deliberate one and restore follow on resume.
  const stopFollowingFromGesture = useCallback(() => {
    if (isFollowingRef.current) lastGestureUnfollowAtRef.current = Date.now();
    pendingTripCameraRef.current = null;
    supersedeLaunchCamera();
    setIsFollowing(false);
  }, [supersedeLaunchCamera]);
  const canWrite = role === "traveler";
  const { resolvedMapBase, resolvedTheme } = useTheme();
  const routeLineColor = resolvedTheme === "constellation" ? "#ffd86a" : "#444444";
  const gpsPulseColor = resolvedTheme === "constellation" ? "#ffb84a" : "#7a9cdc";
  const sheetPersonalities = useSheetPersonalities();
  const FUNDS_PERSONALITY = sheetPersonalities.funds;
  const mapStyleResolution = useMemo(() => getMapStyleResolution(resolvedMapBase), [resolvedMapBase]);
  const mapStyleUrl = mapStyleResolution.styleUrl;
  latestMapStyleUrlRef.current = mapStyleUrl;
  const mapProxyConfigHint = useMemo(() => getMapProxyConfigHint(mapStyleResolution), [mapStyleResolution]);
  const mapCooldownUntil = mapCooldownState.until;
  const isMapServiceUnavailable = mapCooldownUntil !== null || !mapStyleUrl;

  const stopTravelerLocationSharing = useMutation(
    tripcastApi.travelerLocations.stopTravelerLocationSharing,
  );
  const setTripLifecycle = useTripMutation(tripcastApi.trips.setLifecycle);
  const reopenTrip = useTripMutation(tripcastApi.endTrip.travelerReopenTrip);
  const movementPrefs = useTripQuery(
    tripcastApi.travelerPreferences.travelerGetPreferences,
    role === "traveler" ? { token } : "skip",
  );
  const movementPrefsRef = useRef<typeof movementPrefs>(undefined);
  movementPrefsRef.current = movementPrefs;
  const addCloakingPin = useMutation(tripcastApi.cloakingPins.travelerAddCloakingPin);
  const deleteBreadcrumb = useTripMutation(tripcastApi.liveTrail.travelerDeleteLiveTrailSamples);
  // A delete outside the shared current trip names its trip (compared by the captured trip's id, never the view mode).
  const breadcrumbDeleteTripTitle =
    deleteBreadcrumb.target && deleteBreadcrumb.target.tripId !== currentTrip?.tripId ? deleteBreadcrumb.target.title : null;
  // TripMap outlives any one trip, so the client above and the replay's breadcrumb delete (only reachable from a replay
  // started on the current view; a view change stops replay) re-capture the viewed trip whenever it changes.
  const recaptureTripConvex = tripConvex.recapture;
  const recaptureDeleteBreadcrumb = deleteBreadcrumb.recapture;
  const tripConvexTripId = tripConvex.target?.tripId ?? null;
  const deleteBreadcrumbTripId = deleteBreadcrumb.target?.tripId ?? null;
  useEffect(() => {
    if (tripConvexTripId !== viewingTripId) recaptureTripConvex();
    if (deleteBreadcrumbTripId !== viewingTripId) recaptureDeleteBreadcrumb();
  }, [deleteBreadcrumbTripId, recaptureDeleteBreadcrumb, recaptureTripConvex, tripConvexTripId, viewingTripId]);
  const cloakingPinsData = useQuery(
    tripcastApi.cloakingPins.travelerListCloakingPins,
    role === "traveler" ? { token } : "skip",
  );
  // The phone's Mystery Missions are the shared current trip's, never the viewed trip's: its id is explicit while known
  // (untagged, exactly as before, otherwise).
  const nativeMysteryMissionRevision = useTripQuery(
    tripcastApi.mysteryMissions.travelerGetNativeMysteryMissionRevision,
    role === "traveler" && isAdaptiveLocationAvailable()
      ? { token, includeDebugAll: debugShowAllMysteryPins || undefined, ...(currentTrip ? { tripId: currentTrip.tripId } : {}) }
      : "skip",
  );
  const [nativeMysterySyncRetryNonce, setNativeMysterySyncRetryNonce] = useState(0);
  const lastNativeMysterySyncKeyRef = useRef<string | null>(null);
  const nativeMysteryRevision = nativeMysteryMissionRevision?.revision;
  const nativeMysteryDebugIncluded = nativeMysteryMissionRevision?.debugIncluded;
  const nativeMysteryTripId = currentTrip?.tripId;
  // Map pins. A request that carries a trip id (a multi-trip Traveler, either view) pages through `listTripMapPins`,
  // newest first, PIN_PAGE_SIZE per page: the backend caps an unpaginated tagged read at 2,000 rows. The first page
  // paints at once and the rest load in the background until done. Every loaded page stays a live subscription (a new
  // Story lands on the first page) and Convex pins each page's end cursor, so a shifting boundary neither duplicates
  // nor drops a pin. A view change resets the pages: the old trip's are dropped and nothing shows until the new first
  // page. Followers, multi-trip off and loading keep today's unpaginated call with today's arguments. The paged read
  // adds the viewed trip like `useTripQuery` (`pinPageTripId` is that same id).
  // While the trip status is not known (loading or failing) on a Traveler's device whose bridge holds remembered trip
  // tags (multi-trip was on), the viewed trip is unknown and today's (Legacy) key may hold the wrong trip: the trail
  // cache is neither read nor written, and the untagged pin read (up to 8,000 rows) is skipped, until it is known. Followers and untagged Travelers (multi-trip disabled, an
  // older backend, offline) stay on today's path. The latest-sample query is unchanged (the publisher's sampler reads it).
  const rememberedTripTags = useSyncExternalStore(subscribeNativePublishingTags, getNativePublishingTags, getNativePublishingTags);
  const tripStatusUnknown = serverTripStatus !== "known" && role === "traveler" && rememberedTripTags !== null;
  const pinPageTripId = role === "traveler" ? viewingTripId : null;
  const unpagedCheckpoints = useTripQuery(
    tripcastApi.checkpoints.listCheckpointMapPins,
    pinPageTripId || tripStatusUnknown ? "skip" : { token },
  );
  const pagedPins = useTripPaginatedQuery(
    tripcastApi.checkpoints.listTripMapPins,
    pinPageTripId ? { token } : "skip",
    { initialNumItems: PIN_PAGE_SIZE },
  );
  const { results: pagedPinRows, status: pinPageStatus, loadMore: loadMorePins } = pagedPins;
  useEffect(() => {
    if (pinPageTripId && pinPageStatus === "CanLoadMore") loadMorePins(PIN_PAGE_SIZE);
  }, [loadMorePins, pinPageStatus, pinPageTripId]);
  const pagedCheckpoints = useMemo(
    () => (pinPageStatus === "LoadingFirstPage" ? undefined : sortPinsByStoryTime(pagedPinRows)),
    [pagedPinRows, pinPageStatus],
  );
  const rawCheckpoints = pinPageTripId ? pagedCheckpoints : unpagedCheckpoints;
  const cutoffPreview = useFollowerCutoffPreview(role, token);
  const photoRouletteCutoffAt = useMemo<number | null | undefined>(() => {
    if (role !== "traveler") return null;
    if (movementPrefs === undefined || rawCheckpoints === undefined) return undefined;
    const savedCutoff = movementPrefs?.followerContentCutoffEnabled
      ? movementPrefs.followerContentCutoffAt
      : undefined;
    if (typeof savedCutoff === "number" && Number.isFinite(savedCutoff)) return savedCutoff;
    let earliestCheckpoint = Number.POSITIVE_INFINITY;
    for (const checkpoint of rawCheckpoints) {
      const timestamp = checkpoint.happenedAt ?? checkpoint.createdAt;
      if (Number.isFinite(timestamp)) earliestCheckpoint = Math.min(earliestCheckpoint, timestamp);
    }
    return Number.isFinite(earliestCheckpoint) ? earliestCheckpoint : null;
  }, [movementPrefs, rawCheckpoints, role]);
  // True unless an active, narrowed replay window excludes the timestamp. Used to
  // filter every timestamped map layer to the selected window during Replay.
  const inReplayWindow = useCallback(
    (ts: number) =>
      !(replayActive && replayWindow) || (ts >= replayWindow.startAt && ts <= replayWindow.endAt),
    [replayActive, replayWindow],
  );
  const checkpoints = useMemo(() => {
    const all = rawCheckpoints ?? [];
    const cutoffFiltered = cutoffPreview.cutoffAt
      ? all.filter((cp) => (cp.happenedAt ?? cp.createdAt) >= (cutoffPreview.cutoffAt as number))
      : all;
    return cutoffFiltered.filter((cp) => inReplayWindow(cp.happenedAt ?? cp.createdAt));
  }, [rawCheckpoints, cutoffPreview.cutoffAt, inReplayWindow]);
  // The server position is only the Traveler's fallback behind the device's own fix, so a Traveler on the current trip
  // with a recent fix does not subscribe (one fewer live subscription per Traveler upload). A fix goes stale after
  // OWN_FIX_FRESH_MS without a newer one (e.g. a stalled watcher or revoked permission).
  const [expiredOwnFix, setExpiredOwnFix] = useState<Fix | null>(null);
  useEffect(() => {
    if (!displayedFix) return;
    const timeout = setTimeout(() => setExpiredOwnFix(displayedFix), OWN_FIX_FRESH_MS);
    return () => clearTimeout(timeout);
  }, [displayedFix]);
  const hasOwnFix = role === "traveler" && showsLiveTraveler
    && displayedFix !== expiredOwnFix && isFiniteRouteCoordinate(displayedFix);
  const storedTravelerLocation = useQuery(
    tripcastApi.travelerLocations.getTravelerLocation,
    hasOwnFix ? "skip" : { token },
  );
  const followerLocationExpired = useFreshUntil(role === "follower" ? storedTravelerLocation : null);
  const followerTravelerLocation = followerLocationExpired ? null : (storedTravelerLocation ?? null);
  // The JS publisher reads these two (whether it may record trail samples, and its sampler's last point), so they are
  // the shared current trip's, never the viewed trip's: its id is explicit while known (untagged as before otherwise).
  const publisherTripArgs = currentTrip ? { token, tripId: currentTrip.tripId } : { token };
  const travelerLiveTrailStatus = useTripQuery(
    tripcastApi.liveTrail.travelerGetLiveTrailStatus,
    role === "traveler" ? publisherTripArgs : "skip",
  );
  const liveTrailEnabled = role === "traveler" && travelerLiveTrailStatus?.enabled === true;
  const followerPreferences = useTripQuery(
    tripcastApi.travelerPreferences.followerGetPreferences,
    role === "follower" ? { token } : "skip",
  );

  const travelerAllowsFollowerPath = followerPreferences?.visible
    ? (followerPreferences.allowFollowersTripPath ?? false)
    : false;
  const followerPermissionResolved = followerPreferences !== undefined;
  const followerCacheCutoffAt = followerPreferences?.visible
    ? followerPreferences.followerContentCutoffAt
    : undefined;
  const followerCacheAuthorized = role === "follower"
    && followerPermissionResolved
    && followerPreferences.visible
    && travelerAllowsFollowerPath
    && followerPreferences.liveTrailVisibleToFollowers;
  const cacheAuthorized = role === "traveler" || followerCacheAuthorized;
  const cacheUsable = cacheAuthorized && !tripStatusUnknown;
  const latestLiveTrailSample = useTripQuery(
    tripcastApi.liveTrail.getLatestLiveTrailSample,
    cacheAuthorized ? (role === "traveler" ? publisherTripArgs : { token }) : "skip",
  );
  // Reads only the pins ref, so it is stable.
  const isInsideCloakingZone = useCallback(
    (lat: number, lon: number) =>
      cloakingPinsRef.current.some(
        (pin) => distanceMeters({ lat, lon }, { lat: pin.lat, lon: pin.lon }) <= pin.radiusMeters,
      ),
    [],
  );

  const publisher = useLocationPublisher({
    token,
    role,
    trailStatus: travelerLiveTrailStatus,
    liveTrailEnabled,
    latestSample: latestLiveTrailSample,
    isLocationSharingRef,
    liveTrailEnabledRef,
    liveTrailCanRecordRef,
    isAppActiveRef,
    isHeld: () => !cloakZonesKnownRef.current,
    isInsideCloakingZone,
    insideCloakingZoneRef,
  });
  const liveTrailCache = useMemo(() => getLiveTrailCache(token, role, tripCacheKey), [token, role, tripCacheKey]);
  const [cachedLiveTrailEntry, setCachedLiveTrail] = useState<{ store: typeof liveTrailCache; snapshot: LiveTrailCacheSnapshot }>(() =>
    ({ store: liveTrailCache, snapshot: liveTrailCache.snapshot() }),
  );
  // A view change swaps the store before the effect below subscribes: never render the previous trip's snapshot.
  const cachedLiveTrail = cachedLiveTrailEntry.store === liveTrailCache ? cachedLiveTrailEntry.snapshot : liveTrailCache.snapshot();

  useEffect(() => {
    setCachedLiveTrail({ store: liveTrailCache, snapshot: liveTrailCache.snapshot() });
    const unsubscribe = liveTrailCache.subscribe(() => {
      setCachedLiveTrail({ store: liveTrailCache, snapshot: liveTrailCache.snapshot() });
    });
    if (cacheUsable) void liveTrailCache.hydrate();
    return unsubscribe;
  }, [cacheUsable, liveTrailCache]);

  useEffect(() => {
    if (role !== "follower" || !followerPermissionResolved || tripStatusUnknown) return;
    if (!followerCacheAuthorized) void liveTrailCache.clear();
  }, [followerCacheAuthorized, followerPermissionResolved, liveTrailCache, role, tripStatusUnknown]);

  useEffect(() => {
    if (followerCacheAuthorized && followerCacheCutoffAt !== undefined && !tripStatusUnknown) {
      liveTrailCache.pruneBefore(followerCacheCutoffAt);
    }
  }, [followerCacheAuthorized, followerCacheCutoffAt, liveTrailCache, tripStatusUnknown]);

  useEffect(() => {
    // The latest sample is the shared trip's (see above): it never joins a privately viewed trip's cache.
    if (cacheUsable && latestLiveTrailSample && showsLiveTraveler) liveTrailCache.addRecent(latestLiveTrailSample);
  }, [cacheUsable, latestLiveTrailSample, liveTrailCache, showsLiveTraveler]);
  const replayTimeZone = (role === "traveler"
    ? movementPrefs?.travelerTimeZone
    : followerPreferences?.visible ? followerPreferences.travelerTimeZone : undefined)
    ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    ?? "UTC";

  const liveTrailSamples = useMemo(() => {
    const all = cacheUsable ? cachedLiveTrail.samples : [];
    const cutoffFiltered = cutoffPreview.cutoffAt
      ? all.filter((s) => s.sampledAt >= (cutoffPreview.cutoffAt as number))
      : all;
    return cutoffFiltered.filter((s) => inReplayWindow(s.sampledAt));
  }, [cacheUsable, cachedLiveTrail.samples, cutoffPreview.cutoffAt, inReplayWindow]);
  const liveTrailPathVisible = liveTrailSamples.length >= 1;
  const replaySourceTrailSamples = replaySessionState.breadcrumbs.length > 0
    ? replaySessionState.breadcrumbs
    : liveTrailSamples;
  // The trip whose route record the snapshot asks for: the viewed current trip of a Traveler (`undefined`: none).
  const routeTripId = role === "traveler" && showsLiveTraveler && !tripStatusUnknown ? (currentTrip?.tripId ?? null) : undefined;
  const travelerRecordPath = useMemo(() => {
    if (replayActive || routeTripId === undefined || routeRecord?.record.tripId !== routeTripId) return null;
    const pendingIds = new Set(localTrailPoints.filter((point) => point.status === "pending").map((point) => point.clientSampleId));
    return buildTravelerPathSamples({
      cacheRows: liveTrailSamples,
      record: routeRecord.record.points,
      pendingIds,
      cutoffAt: cutoffPreview.cutoffAt ?? null,
      now: routeRecord.syncedAt,
    });
  }, [cutoffPreview.cutoffAt, liveTrailSamples, localTrailPoints, replayActive, routeRecord, routeTripId]);
  const pathTrailSamples = useMemo(() => {
    const base = replayActive ? replaySessionState.breadcrumbs : liveTrailSamples;
    // The device's own trail (native queue) is today's, so it belongs to the shared trip only.
    if (replayActive || role !== "traveler" || !showsLiveTraveler) return base.filter((s) => inReplayWindow(s.sampledAt));
    if (travelerRecordPath) return travelerRecordPath.samples;
    const acknowledged = localTrailPoints.filter((point) => point.status === "acknowledged");
    return buildFallbackTravelerPathSamples(base, acknowledged, inReplayWindow);
  }, [replayActive, replaySessionState.breadcrumbs, liveTrailSamples, localTrailPoints, role, inReplayWindow, showsLiveTraveler, travelerRecordPath]);
  useEffect(() => {
    const stats = travelerRecordPath?.stats;
    if (!stats) {
      routeRenderLogRef.current = null;
      return;
    }
    // Not on every fix: only when the cut, the window or the hundreds of drawn points change.
    const signature = `${stats.cut}:${stats.windowHours}:${Math.floor(stats.drawnCount / 100)}`;
    if (signature === routeRenderLogRef.current) return;
    routeRenderLogRef.current = signature;
    log.logMap("map:route-record:render", { ...stats });
  }, [log, travelerRecordPath]);
  const pathTrailVisible = pathTrailSamples.length >= 1;
  const pendingTrailPoints = useMemo(
    () => role === "traveler" && showsLiveTraveler ? localTrailPoints.filter((point) => point.status === "pending") : [],
    [localTrailPoints, role, showsLiveTraveler],
  );

  // The cache a replay session was started for: a view change swaps `liveTrailCache` before the replay state resets,
  // and the previous trip's breadcrumbs must never be written into the new trip's cache.
  const replaySessionCacheRef = useRef<typeof liveTrailCache | null>(null);
  useEffect(() => {
    if (replaySessionCacheRef.current !== null && replaySessionCacheRef.current !== liveTrailCache) return;
    if (!cacheUsable || replaySessionState.breadcrumbs.some(sample => sample.compact)) return;
    if (replaySessionState.loading || replayActive || replaySessionState.breadcrumbs.length > 0) {
      liveTrailCache.replaceReplay(replaySessionState.breadcrumbs);
    }
  }, [cacheUsable, liveTrailCache, replayActive, replaySessionState.breadcrumbs, replaySessionState.loading]);

  useEffect(() => {
    if (replayWasActiveRef.current && !replayActive) void liveTrailCache.flush("replay-exit");
    replayWasActiveRef.current = replayActive;
  }, [liveTrailCache, replayActive]);

  const [showTripPathLocal, setShowTripPathLocal] = useState(() => {
    const val = localStorage.getItem("tripcast.showTripPath");
    return val === null ? true : val === "true";
  });

  useEffect(() => {
    const handler = () => {
      const val = localStorage.getItem("tripcast.showTripPath");
      setShowTripPathLocal(val === null ? true : val === "true");
    };
    window.addEventListener("tripcast.preferencesUpdated", handler);
    return () => window.removeEventListener("tripcast.preferencesUpdated", handler);
  }, []);

  const showPath = role === "traveler"
    ? (finaleReplayActive || showTripPathLocal)
    : travelerAllowsFollowerPath && (finaleReplayActive || showTripPathLocal);
  const canAttemptReplay = showPath;
  // The phone's route record is asked first because it costs no Convex reads (about 100 rows, 34 KB, saved per load and per
  // return to the app); the server backfill is the fallback. Once the record holds entries for the viewed trip the
  // Traveler skips the backfill. An empty record (the first day on a build with it, or a trip tracked from another phone
  // or a browser), no `route` in the answer or a failed snapshot must not leave the map with neither, so then the
  // backfill runs.
  const routeRecordCoversTrip = routeTripId !== undefined && routeRecord?.record.tripId === routeTripId && routeRecord.recordSize > 0;
  const routeNative = routeTripId !== undefined && isAdaptiveLocationAvailable();
  // Until the phone has answered the first route request for the trip the backfill holds, or its answer might not be needed.
  const routeWaiting = routeNative && !routeRecordCoversTrip && routeAnsweredTripId !== routeTripId && !routeWaitExpired;
  // Each trip, and each return to the foreground, asks the phone again: the wait starts over (hidden: waiting, so a
  // foreground return that comes first is held). The timer bounds it, so a phone that never answers cannot leave the map
  // without either source.
  useEffect(() => {
    setRouteAnsweredTripId(undefined);
    setRouteWaitExpired(false);
    if (!routeNative || !isAppActive) return;
    const timer = setTimeout(() => setRouteWaitExpired(true), ROUTE_RECORD_WAIT_MS);
    return () => clearTimeout(timer);
  }, [isAppActive, routeNative, routeTripId]);
  // Stored samples the cache missed (it adds one per server update): the shared trip's, like the latest sample above.
  useLiveTrailBackfill({
    token,
    cache: liveTrailCache,
    tripId: role === "traveler" ? (currentTrip?.tripId ?? null) : null,
    latestSample: latestLiveTrailSample,
    cutoffAt: followerCacheCutoffAt,
    active: cacheUsable && showsLiveTraveler && !replayActive && !finaleReplayActive && showPath
      && (role === "follower" || (liveTrailEnabled && !routeRecordCoversTrip)),
    hold: routeWaiting,
  });

  useEffect(() => {
    setReplayCacheIdentity(token, role, cutoffPreview.cutoffAt ?? null, `${replayManifest?.authorization}:${replayManifest?.revision}:${replayManifest?.contentRevision}:${replayManifest?.ready}:${replayManifest?.originalOnly}`, tripCacheKey);
    setReplayPaused(true);
    setCurrentOverlayPin(null);
    replaySessionRef.current = null;
    replaySessionCacheRef.current = null;
    setReplaySessionState({ pins: [], stories: [], breadcrumbs: [], hasMore: false, reachedTrueEnd: false, loading: false, error: null });
  }, [token, role, cutoffPreview.cutoffAt, replayManifest?.authorization, replayManifest?.revision, replayManifest?.contentRevision, replayManifest?.ready, replayManifest?.originalOnly, tripCacheKey]);

  const handleCloakingPinClick = useCallback(
    (pin: CloakingPin) => {
      music.sfx("tap");
      stopFollowing();
      setSelectedCloakingPin(pin);
      mapInstance?.easeTo({ center: [pin.lon, pin.lat], duration: 500 });
    },
    [music, mapInstance, stopFollowing],
  );

  const cloakingPinsForMap = useMemo(
    () =>
      role === "traveler"
        ? (cloakingPinsData ?? []).filter((p) => inReplayWindow(p.createdAt))
        : [],
    [role, cloakingPinsData, inReplayWindow],
  );

  useCloakingZones(mapInstance, cloakingPinsForMap, handleCloakingPinClick);
  useFixOverlay(mapInstance, publisher.recentFixes, fixOverlayEnabled);

  useEffect(() => {
    logMapEvent("map:trip-path:gating", {
      role,
      showTripPathLocal,
      travelerAllowsFollowerPath,
      showPath,
    });
  }, [role, showTripPathLocal, travelerAllowsFollowerPath, showPath]);

  const sessionData = useQuery(tripcastApi.auth.currentSession, { token });
  const followerSession = useQuery(tripcastApi.followers.followerCurrentSession, { token });
  const currentUserId = sessionData?.userId || followerSession?.userId;
  const currentSessionId = sessionData?.sessionId || followerSession?.sessionId;

  const queriedJournalEvents = useTripQuery(
    tripcastApi.journalEvents.listJournalEvents,
    isJournalOpen || selectedStoryDetail !== null || replayActive ? { token } : "skip",
  );
  const journalEvents = useMemo(() => {
    const all = queriedJournalEvents ?? [];
    return cutoffPreview.cutoffAt
      ? all.filter((e) => e.occurredAt >= (cutoffPreview.cutoffAt as number))
      : all;
  }, [queriedJournalEvents, cutoffPreview.cutoffAt]);
  // Replay traverses the same cutoff-filtered set the map shows, so the Traveler's
  // replay never visits pins hidden by the Follower content cutoff. "Show all"
  // nulls the cutoff (in useFollowerCutoffPreview), restoring the full trip for
  // both the map and replay. Followers are already filtered server-side.
  // Full (pre-window) time span of the trip's timestamped data — the domain for
  // the date-range slider. Built from un-windowed sources so the slider keeps its
  // full range even while a window narrows the map.
  const tripTimeBounds = useMemo<{ min: number; max: number } | null>(() => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    const consider = (t?: number) => {
      if (typeof t === "number" && Number.isFinite(t)) {
        if (t < min) min = t;
        if (t > max) max = t;
      }
    };
    for (const cp of rawCheckpoints ?? []) consider(cp.happenedAt ?? cp.createdAt);
    for (const e of queriedJournalEvents ?? []) consider(e.occurredAt);
    for (const s of replaySourceTrailSamples) consider(s.sampledAt);
    return min <= max ? { min, max } : null;
  }, [rawCheckpoints, queriedJournalEvents, replaySourceTrailSamples]);
  const replayPins = replaySessionState.pins;
  const replayEndIndex = replaySessionState.reachedTrueEnd
    ? replayPins.length
    : Math.max(0, replayPins.length - 1);
  const isReplayWindowActive = replayActive && replayWindow !== null;
  const replayWindowLabel = replayWindow
    ? `${formatReplayDate(replayWindow.startAt)} – ${formatReplayDate(replayWindow.endAt)}`
    : "Full trip";
  // Categorize the current beat. End = synthetic terminal beat at index === length.
  const currentReplayPin = replayPlayheadIndex !== null && replayPlayheadIndex < replayPins.length
    ? replayPins[replayPlayheadIndex]
    : null;
  const currentReplayPinKind: "checkpoint" | "breadcrumb" = currentReplayPin?.kind ?? "checkpoint";
  // Reveal-to timestamp = current pin's time, so the trail grows point-by-point
  // as the replay progresses (instead of jumping ahead to the next checkpoint).
  const replayRevealUpTo = useMemo(() => {
    if (!replayActive || replayPlayheadIndex === null) return null;
    if (replayPlayheadIndex >= replayPins.length) return Number.POSITIVE_INFINITY;
    return replayPins[replayPlayheadIndex].occurredAt;
  }, [replayActive, replayPlayheadIndex, replayPins]);

  useTripPath(
    mapInstance,
    checkpoints,
    role === "traveler"
      ? (isLocationSharing && showsLiveTraveler && pendingTrailPoints.length === 0 ? livePosition : null)
      : (followerTravelerLocation ? { lat: followerTravelerLocation.lat, lon: followerTravelerLocation.lon } : null),
    showPath,
    replayRevealUpTo,
    routeLineColor,
    pathTrailSamples,
    pathTrailVisible,
  );
  usePendingTrail(
    mapInstance,
    pendingTrailPoints,
    pathTrailSamples.length > 0 ? pathTrailSamples[pathTrailSamples.length - 1] : null,
    role === "traveler" && !replayActive && showPath && liveTrailEnabled,
    resolvedTheme,
  );

  const {
    unreadCount: loadedJournalUnreadCount,
    markAllRead,
    lastReadAt: journalLastReadAt,
  } = useJournalUnread(journalEvents);
  const calm = useIsCalm();
  const journalUnreadCount = useHeldWhileCalm(useTripQuery(tripcastApi.journalEvents.getJournalUnreadCount, calm ? "skip" : {
    token,
    after: journalLastReadAt,
  }), calm);
  const unreadCount = journalUnreadCount ?? loadedJournalUnreadCount;

  const messages = useTripQuery(tripcastApi.messages.listMessages, { token }) ?? [];
  const { unreadCount: messagingUnread, markAllRead: markMessagingRead, lastReadAt } = 
    useMessagingUnread(messages, currentUserId, role, currentSessionId);
  const visibleMessagingUnread = isMessagingOpen ? 0 : messagingUnread;

  const missionBadgeState = useHeldWhileCalm(useTripQuery(
    tripcastApi.missions.travelerGetMissionBadgeState,
    role === "traveler" && !calm ? { token } : "skip",
  ), calm);
  const missionBadgeCount =
    role === "traveler"
      ? missionBadgeState?.proposedCount ?? 0
      : 0;
  const selectedStoryEvent = useMemo(() => {
    if (!selectedStoryDetail) return null;
    const freshEvent = journalEvents.find((event) => event._id === selectedStoryDetail.eventId)
      ?? (
        selectedStoryDetail.checkpointId
          ? journalEvents.find((event) => event.checkpointId === selectedStoryDetail.checkpointId)
          : undefined
      );
    if (freshEvent) return freshEvent;
    return queriedJournalEvents === undefined ? selectedStoryDetail.fallbackEvent : null;
  }, [journalEvents, queriedJournalEvents, selectedStoryDetail]);
  const selectedStoryMission = useTripQuery(
    tripcastApi.missions.getMission,
    selectedStoryEvent?.missionId
      ? { token, missionId: selectedStoryEvent.missionId }
      : "skip",
  );
  const storyNavigation = useMemo(() => {
    if (!selectedStoryEvent || selectedStoryEvent.type !== "story") return null;
    const chronologicalStories = journalEvents
      .filter((event) => event.type === "story")
      .slice()
      .sort((a, b) => {
        const occurredDelta = a.occurredAt - b.occurredAt;
        if (occurredDelta !== 0) return occurredDelta;
        return a._creationTime - b._creationTime;
      });
    const currentIndex = chronologicalStories.findIndex((event) =>
      event._id === selectedStoryEvent._id ||
      (event.checkpointId !== undefined && event.checkpointId === selectedStoryEvent.checkpointId)
    );
    if (currentIndex < 0) return null;
    return {
      events: chronologicalStories,
      currentIndex,
      total: chronologicalStories.length,
      hasPrevious: currentIndex > 0,
      hasNext: currentIndex < chronologicalStories.length - 1,
    };
  }, [journalEvents, selectedStoryEvent]);

  const voteAlert = useTripQuery(tripcastApi.routeVotes.getActiveRouteVoteAlert, { token });
  const hasUnseenVote = voteAlert?.hasUnseen ?? false;

  const [fanOpen, setFanOpen] = useState(false);
  const fanMenuItems = useMemo<FanAction[]>(() => photoRouletteAvailable
    ? ["checkin", "photo_roulette", "transaction", "mission", "status", "vote"]
    : ["checkin", "transaction", "mission", "status", "vote"], [photoRouletteAvailable]);
  const isDesktop = useIsDesktop();

  // Re-measure the map canvas when the desktop/mobile layout switches so
  // MapLibre doesn't show a blank canvas after the container changes size.
  useEffect(() => {
    if (role !== "traveler" || !isAppActive || !isAdaptiveLocationAvailable()) {
      if (role !== "traveler") setLocalTrailPoints([]);
      return;
    }
    let cancelled = false;
    // The route record: ask only for what the map does not hold yet of the viewed current trip.
    if (routeTripId !== undefined && routeRecordRef.current?.tripId !== routeTripId) {
      routeRecordRef.current = emptyRouteRecord(routeTripId);
    }
    const routeRequest = routeTripId !== undefined && routeRecordRef.current ? routeRequestOf(routeRecordRef.current) : null;
    void getNativeLocalTrailSnapshot(routeRequest ? { route: routeRequest } : undefined)
      .then((snapshot) => {
        if (cancelled) return;
        if (routeRequest) setRouteAnsweredTripId(routeRequest.tripId);
        if (routeRequest && !snapshot.route) {
          if (!routeUnsupportedLoggedRef.current) log.logMap("map:route-record:sync", { result: "unsupported" });
          routeUnsupportedLoggedRef.current = true;
        } else if (routeRequest && snapshot.route) {
          const block = snapshot.route;
          // A reset since the request (Stop with discard, a data reset) left nothing: only a whole record applies.
          const held = routeRecordRef.current ?? emptyRouteRecord(routeRequest.tripId);
          const { state, result } = applyRouteBlock(held, block);
          routeRecordRef.current = state;
          if (result === "applied" || result === "replaced" || result === "unchanged") {
            setRouteRecord({ record: state, syncedAt: Date.now(), recordSize: block.recordSize });
          }
          // A snapshot follows every fix: log all but the routine results, and the first `applied` after a load or a
          // replace (a trip change always starts with a replace).
          const routine = result === "unchanged" || (result === "applied" && routeAppliedLoggedRef.current);
          if (result === "applied") routeAppliedLoggedRef.current = true;
          if (result === "replaced") routeAppliedLoggedRef.current = false;
          if (!routine) {
            log.logMap("map:route-record:sync", {
              result,
              received: block.points.length,
              recordSize: block.recordSize,
              totalSize: block.totalSize,
              bytesOnDisk: block.bytesOnDisk,
              prunedSinceLastRead: block.prunedSinceLastRead,
            });
          }
        }
        const signature = JSON.stringify(snapshot.points.map((point) => [
          point.clientSampleId,
          point.sampledAt,
          point.status,
          point.lat,
          point.lon,
        ]));
        const previous = localTrailSnapshotRef.current;
        if (previous?.queueRevision === snapshot.queueRevision && previous.signature === signature) {
          log.logMap("map:pending-trail:native-sync", {
            result: "unchanged",
            queueRevision: snapshot.queueRevision,
          });
          return;
        }
        localTrailSnapshotRef.current = { queueRevision: snapshot.queueRevision, signature };
        setLocalTrailPoints(snapshot.points);
        log.logMap("map:pending-trail:native-sync", {
          result: "applied",
          pendingCount: snapshot.points.filter((point) => point.status === "pending").length,
          acknowledgedCount: snapshot.points.filter((point) => point.status === "acknowledged").length,
          queueRevision: snapshot.queueRevision,
        });
      })
      .catch((error) => {
        if (!cancelled && routeRequest) setRouteAnsweredTripId(routeRequest.tripId);
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("Local trail snapshots are foreground-only")) {
          log.logMap("map:pending-trail:native-sync", {
            result: "skipped",
            reason: "app-transition",
          });
          return;
        }
        log.error("map:pending-trail:native-sync-failure", "error", {
          errorType: error instanceof Error ? error.name : typeof error,
        });
      });
    return () => { cancelled = true; };
  }, [isAppActive, log, nativeReadinessState.queueRevision, role, routeTripId, token]);

  useEffect(() => {
    if (!mapRef.current) return;
    const id = requestAnimationFrame(() => { mapRef.current?.resize(); });
    return () => cancelAnimationFrame(id);
  }, [isDesktop]);

  useTripAudioScenario({
    storyOpen: selectedStoryDetail !== null || storyPrefill !== null,
    missionDetailOpen: isMissionDetailOpen,
    achievementsOpen: isAchievementsOpen,
    voteSheetOpen: isVotePanelOpen,
  });

  useEffect(() => {
    musicRef.current = music;
  }, [music]);

  useEffect(() => {
    function syncDebugPins(event?: Event) {
      const custom = event as CustomEvent<{ enabled?: boolean }>;
      if (custom.detail && typeof custom.detail.enabled === "boolean") {
        setDebugShowAllMysteryPins(custom.detail.enabled);
        return;
      }
      try {
        setDebugShowAllMysteryPins(localStorage.getItem("tripcast.mystery.showAllPinsDebug") === "true");
      } catch {
        setDebugShowAllMysteryPins(false);
      }
    }
    window.addEventListener("tripcast:mystery-debug-pins", syncDebugPins);
    window.addEventListener("storage", syncDebugPins);
    return () => {
      window.removeEventListener("tripcast:mystery-debug-pins", syncDebugPins);
      window.removeEventListener("storage", syncDebugPins);
    };
  }, []);

  const showToast = useCallback((message: string, variant: "default" | "mystery" = "default") => {
    musicRef.current.sfx("toast");
    if (toastTimeoutRef.current !== null) {
      clearTimeout(toastTimeoutRef.current);
    }
    setToastVariant(variant);
    setToastMessage(message);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
      setToastVariant("default");
      toastTimeoutRef.current = null;
    }, 3200);
  }, []);

  // LivePublishingBridge ended live sharing because the shared trip changed: show its notice once. Never restarts.
  useEffect(() => {
    if (!liveStopNotice || role !== "traveler") return;
    clearLiveSharingStopNotice(liveStopNotice.id);
    isLocationSharingRef.current = false;
    setSnoozedUntil(null);
    showToast(liveStopNotice.message);
  }, [liveStopNotice, role, showToast]);

  const previousTrailChoice = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!replayManifest) return;
    if (previousTrailChoice.current !== undefined && previousTrailChoice.current !== `${replayManifest.originalOnly}:${replayManifest.enabled}` && replayActive) {
      setReplayPaused(true);
      setIsReplayStartSheetOpen(true);
      showToast("Trail quality changed. Continue replay from your saved trip time.");
    }
    previousTrailChoice.current = `${replayManifest.originalOnly}:${replayManifest.enabled}`;
  }, [replayManifest, replayActive, showToast]);

  useEffect(() => {
    const count = nativePublishingState.completedDrainCount;
    if (count === null) return;
    if (count > 0) {
      showToast(`${count.toLocaleString()} saved breadcrumb${count === 1 ? "" : "s"} sent.`);
    }
    clearCompletedNativeDrain();
  }, [nativePublishingState.completedDrainCount, showToast]);

  useEffect(() => {
    if (!replayActive || replayPlayheadIndex === null || replayPaused) return;

    if (replaySessionState.hasMore && replayPlayheadIndex >= replayPins.length - 1) {
      replayIntendedToPlayRef.current = true;
      if (replayBufferStartedAtRef.current === null) {
        replayBufferStartedAtRef.current = performance.now();
        log.logMap("replay:buffer:start", {
          reason: "loaded-edge",
          playhead: replayPlayheadIndex,
          pins: replayPins.length,
        });
      }
      setReplayBuffering(true);
      setReplayPaused(true);
      return;
    }

    // Variable beat: breadcrumb beats tick at REPLAY_BASE_BEAT_MS; checkpoint
    // beats dwell longer so the POI overlay can breathe. Both scale by replaySpeed.
    const pin = replayPlayheadIndex < replayPins.length ? replayPins[replayPlayheadIndex] : null;
    const isAtEnd = replayPlayheadIndex >= replayEndIndex;
    const beatMs = isAtEnd
      ? 5000 // Pause for 5 seconds at the end before looping
      : replayTransitionMs(pin ?? undefined, replayPins[(replayPlayheadIndex ?? 0) + 1], effectiveReplaySpeed, replayBeatMs);

    // At high speed the beat floors at 60ms, so advance several breadcrumbs per beat
    // (without skipping stories) to make higher multipliers genuinely traverse faster.
    const step = pin?.compact ? 1 : replayPinStep(effectiveReplaySpeed);
    const timeout = window.setTimeout(() => {
      setReplayPlayheadIndex((current) => {
        if (current === null) return current;
        if (current >= replayEndIndex) {
          // Loop back to start
          snappedReplayEventRef.current = null;
          return 0;
        }
        return advanceReplayIndex(current, replayPins, replayEndIndex, step);
      });
    }, beatMs);
    return () => window.clearTimeout(timeout);
  }, [replayActive, replayPlayheadIndex, replayEndIndex, replayPins, replaySessionState.hasMore, effectiveReplaySpeed, replayPaused, log]);

  const requestReplayMore = useCallback(async (reason: "low-buffer" | "loaded-edge" | "next" | "retry") => {
    const session = replaySessionRef.current;
    if (!session || !session.snapshot().hasMore) return;
    const bufferBeforeMs = estimateReplayBufferMs(
      session.snapshot().pins,
      replayPlayheadIndex ?? 0,
      effectiveReplaySpeed,
      replayBeatMs,
      replayPinStep,
    );
    log.logMap("replay:load:trigger", {
      reason,
      playhead: replayPlayheadIndex,
      pins: session.snapshot().pins.length,
      bufferBeforeMs,
    });
    let next = session.snapshot();
    do {
      next = await session.loadMore(reason);
      // The session ended while this page loaded (a view change, a new replay): drop the page.
      if (replaySessionRef.current !== session) return;
      setReplaySessionState({ ...next });
      if (next.error) break;
    } while (
      next.hasMore &&
      estimateReplayBufferMs(
        next.pins,
        replayPlayheadIndex ?? 0,
        effectiveReplaySpeed,
        replayBeatMs,
        replayPinStep,
      ) < REPLAY_TARGET_BUFFER_SECONDS * 1_000
    );
    if (replayBufferStartedAtRef.current !== null) {
      log.logMap("replay:buffer:end", {
        reason,
        durationMs: Math.round(performance.now() - replayBufferStartedAtRef.current),
        playhead: replayPlayheadIndex,
        pins: next.pins.length,
        bufferAfterMs: estimateReplayBufferMs(next.pins, replayPlayheadIndex ?? 0, effectiveReplaySpeed, replayBeatMs, replayPinStep),
        error: next.error !== null,
      });
      replayBufferStartedAtRef.current = null;
    }
    setReplayBuffering(false);
    if (next.error) {
      setReplayPaused(true);
      return;
    }
    if (replayIntendedToPlayRef.current) {
      replayIntendedToPlayRef.current = false;
      setReplayPaused(false);
    }
  }, [effectiveReplaySpeed, log, replayPlayheadIndex]);

  const startReplaySession = useCallback(async (
    source: ReplaySource,
    resume?: { eventId: string; occurredAt?: number; fallbackIndex: number },
  ) => {
    if (cacheUsable) liveTrailCache.replaceReplay([]);
    source = { ...source, content: source.content ?? replayContent };
    // The trip this client reads (a caller's closure may predate a view change), else the view (no trip captured).
    const requestedTripId = tripConvex.target?.tripId ?? viewingTripIdRef.current;
    const manifest = await tripConvex.query(tripcastApi.replayRoutes.manifest, { token });
    // The view changed before or while the manifest loaded: that trip's replay must not start on this map.
    if (viewingTripIdRef.current !== requestedTripId) return false;
    const compact = source.content !== "stories" && !manifest.originalOnly && (manifest.enabled || (role === "traveler" && manifest.ready));
    const sessionKey = `${source.content}:${manifest.originalOnly}:${manifest.revision}:${manifest.contentRevision}:${source.mode}:${source.startAt ?? ""}:${source.endAt}`;
    const session = new ProgressiveReplaySession(sessionKey, source, {
      authorize: async () => {
        const access = await tripConvex.query(tripcastApi.replayRoutes.manifest, { token });
        if (access.originalOnly !== manifest.originalOnly || access.authorization !== manifest.authorization || access.revision !== manifest.revision || access.contentRevision !== manifest.contentRevision || access.ready !== manifest.ready) throw new Error("Replay changed. Restart to refresh access and content.");
      },
      breadcrumbs: (args) => compact ? tripConvex.query(tripcastApi.replayRoutes.page, { token, revision: manifest.revision, ...args }) : tripConvex.query(tripcastApi.liveTrail.listReplayLiveTrailSamples, {
        token,
        startAt: args.startAt,
        endAt: args.endAt,
        direction: args.direction,
        paginationOpts: { numItems: 64, cursor: args.cursor, maximumRowsRead: 128, maximumBytesRead: 256_000 },
      }),
      stories: (args) => tripConvex.query(tripcastApi.journalEvents.listReplayStoryEvents, {
        token,
        includeLocationless: true,
        startAt: args.startAt,
        endAt: args.endAt,
        direction: args.direction,
        paginationOpts: { numItems: 64, cursor: args.cursor, maximumRowsRead: 128, maximumBytesRead: 256_000 },
      }),
    }, resume?.occurredAt, resume !== undefined && resume.occurredAt === undefined, (entry) => {
      if (entry.level === "error") log.error(entry.action, "error", entry.details);
      else log.logMap(entry.action, entry.details);
    });
    replaySessionRef.current = session;
    replaySessionCacheRef.current = liveTrailCache;
    setReplaySessionState({ pins: [], stories: [], breadcrumbs: [], hasMore: true, reachedTrueEnd: false, loading: true, error: null });
    let next = await session.start(replaySpeed, replayBeatMs, replayPinStep);
    while (
      resume &&
      !next.error &&
      next.hasMore &&
      !next.pins.some((pin) => pin.eventId === resume.eventId) &&
      next.pins.length <= resume.fallbackIndex
    ) {
      next = await session.loadMore("resume-search");
    }
    if (replaySessionRef.current !== session) return false;
    setReplaySessionState({ ...next });
    if (next.error) return false;
    if (next.pins.length === 0) {
      showToast("Trip Replay needs a Story or a located breadcrumb.");
      return false;
    }
    let byId = resume ? next.pins.findIndex((pin) => pin.eventId === resume.eventId) : -1;
    if (byId < 0 && resume?.occurredAt !== undefined) byId = next.pins.findIndex(pin => pin.occurredAt >= resume.occurredAt!);
    const startIndex = byId >= 0
      ? byId
      : resume ? Math.min(Math.max(0, resume.fallbackIndex), next.pins.length - 1) : 0;
    setReplaySource(source);
    setReplayWindow(source.startAt !== undefined ? { startAt: source.startAt, endAt: source.endAt } : null);
    setReplayPlayheadIndex(startIndex);
    setReplayPaused(false);
    setReplayBuffering(false);
    replayIntendedToPlayRef.current = false;
    setReplayActive(true);
    setCurrentOverlayPin(null);
    return true;
  }, [cacheUsable, tripConvex, liveTrailCache, log, replaySpeed, showToast, token, replayContent, role]);

  useEffect(() => {
    if (!replayActive || replayPlayheadIndex === null || !replaySessionState.hasMore || replaySessionState.loading) return;
    const bufferedMs = estimateReplayBufferMs(
      replayPins,
      replayPlayheadIndex,
      effectiveReplaySpeed,
      replayBeatMs,
      replayPinStep,
    );
    if (replayBuffering || bufferedMs < REPLAY_PREFETCH_SECONDS * 1_000) {
      void requestReplayMore(replayBuffering ? "loaded-edge" : "low-buffer");
    }
  }, [replayActive, replayPlayheadIndex, replayPins, replaySessionState.hasMore, replaySessionState.loading, replayBuffering, effectiveReplaySpeed, requestReplayMore]);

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
    // because that closure is declared later in the component body.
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
  }, [log, finaleReplayActive, replayActive, replayPins, replayPlayheadIndex, replaySource, token, effectiveReplaySpeed, tripCacheKey]);

  useEffect(() => {
    let cancelled = false;
    if (!finaleReplayActive) {
      if (finaleReplayStartedRef.current) {
        finaleReplayStartedRef.current = false;
        snappedReplayEventRef.current = null;
        setReplayActive(false);
        setReplayPlayheadIndex(null);
        setReplayPaused(false);
        setReplayWindow(null);
        setIsReplaySpeedSheetOpen(false);
        setIsReplayDateSheetOpen(false);
        log.logInteraction("finale:map-replay:stop");
      }
      return;
    }

    if (!canAttemptReplay || finaleReplayStartedRef.current) return;
    finaleReplayStartedRef.current = true;
    const saved = readReplayResume(token, tripCacheKey);
    const legacy = readLegacyReplayResume(token, tripCacheKey);
    void (async () => {
      let started = false;
      if (legacy) {
        const target = await tripConvex.query(tripcastApi.journalEvents.resolveReplayResumeTarget, {
          token,
          eventId: legacy.eventId,
        });
        if (target && !cancelled) {
          const source = saved?.source ?? {
            mode: "beginning" as const,
            startAt: cutoffPreview.cutoffAt ?? undefined,
            endAt: Date.now(),
          };
          started = await startReplaySession(source, {
            eventId: target.eventId,
            occurredAt: target.occurredAt,
            fallbackIndex: legacy.index,
          });
        }
      }
      if (!started && !cancelled) {
        await startReplaySession({
          mode: "beginning",
          startAt: cutoffPreview.cutoffAt ?? undefined,
          endAt: Date.now(),
        });
      }
      if (!cancelled) {
        snappedReplayEventRef.current = null;
        log.logInteraction("finale:map-replay:start");
      }
    })().catch(() => { finaleReplayStartedRef.current = false; });
    return () => {
      cancelled = true;
    };
  }, [canAttemptReplay, tripConvex, cutoffPreview.cutoffAt, finaleReplayActive, log, startReplaySession, token, tripCacheKey]);

  // Drive the POI overlay off the playhead. Every beat change first clears the
  // current card so it animates *out* (during the camera ease and before the
  // end-of-replay fit). On checkpoint beats, the new card then animates *in* after a
  // settle delay that scales down with the (high-speed-floored) checkpoint dwell, so
  // the card still appears and plays its transition even at fast speeds.
  useEffect(() => {
    setCurrentOverlayPin(null);
    if (!replayActive || !currentReplayPin || currentReplayPin.kind !== "checkpoint") return;
    const pin = currentReplayPin;
    const dwell = replayBeatMs("checkpoint", effectiveReplaySpeed);
    const settleMs = Math.min(REPLAY_OVERLAY_SETTLE_MS, Math.max(120, Math.round(dwell * 0.3)));
    const timeout = window.setTimeout(() => setCurrentOverlayPin(pin), settleMs);
    return () => window.clearTimeout(timeout);
  }, [replayActive, currentReplayPin, effectiveReplaySpeed]);

  // Resume playback when a replay control (speed/date) closes, but only if it was
  // playing when the control opened. Covers every close path (dismiss, select speed,
  // apply/reset window) since they all flip the open flag back to false.
  useEffect(() => {
    if (isReplaySpeedSheetOpen || isReplayDateSheetOpen || isReplaySettingsSheetOpen || isReplayStartSheetOpen) return;
    if (replayResumeAfterControlRef.current && !replayBuffering && !replaySessionState.error) {
      replayResumeAfterControlRef.current = false;
      setReplayPaused(false);
    }
  }, [isReplaySpeedSheetOpen, isReplayDateSheetOpen, isReplaySettingsSheetOpen, isReplayStartSheetOpen, replayBuffering, replaySessionState.error]);

  // Close replay if any sheet/panel/menu opens. Pin taps, dock taps, and the
  // right-click context menu all funnel through these states, so a single effect
  // catches everything the user might do that isn't map panning/zooming. Finale
  // replays are not interactive — let them play through.
  useEffect(() => {
    if (!replayActive || finaleReplayActive) return;
    const anyUiOpen =
      selectedStoryDetail !== null ||
      isJournalOpen ||
      isMessagingOpen ||
      isTravelFundsSheetOpen ||
      isVotePanelOpen ||
      isTravelerStateOpen ||
      isAchievementsOpen ||
      isMissionsPanelOpen ||
      selectedCloakingPin !== null ||
      contextMenu !== null ||
      storyPrefill !== null;
    if (!anyUiOpen) return;
    music.sfx("close");
    snappedReplayEventRef.current = null;
    setReplayActive(false);
    setReplayPlayheadIndex(null);
    setReplayPaused(false);
    setCurrentOverlayPin(null);
    setReplayWindow(null);
    setReplaySource(null);
    replaySessionRef.current = null;
    setReplaySessionState({ pins: [], stories: [], breadcrumbs: [], hasMore: false, reachedTrueEnd: false, loading: false, error: null });
    setIsReplaySpeedSheetOpen(false);
    setIsReplayDateSheetOpen(false);
    setIsReplayStartSheetOpen(false);
    setIsReplaySettingsSheetOpen(false);
    log.logInteraction("replay:close", { reason: "ui-opened", speed: replaySpeed });
  }, [
    replayActive,
    finaleReplayActive,
    selectedStoryDetail,
    isJournalOpen,
    isMessagingOpen,
    isTravelFundsSheetOpen,
    isVotePanelOpen,
    isTravelerStateOpen,
    isAchievementsOpen,
    isMissionsPanelOpen,
    selectedCloakingPin,
    contextMenu,
    storyPrefill,
    log,
    music,
    replaySpeed,
  ]);

  useEffect(() => {
    logMapEvent("map:proxy-url:resolved", {
      source: mapStyleResolution.source,
      configured: Boolean(mapStyleResolution.baseUrl),
      styleUrl: mapStyleUrl ?? undefined,
      convexHost: mapStyleResolution.convexHost,
    });
  }, [mapStyleResolution, mapStyleUrl]);

  const logMapFailureSummary = useCallback((action: string) => {
    const stats = mapFailureStatsRef.current;
    if (stats.total === 0) return;
    logMapEvent(action, {
      total: stats.total,
      counts: stats.counts,
      samples: stats.samples,
    });
  }, []);

  const handleMapTryAgain = useCallback(async () => {
    const previousCooldown = mapCooldownState;
    mapCooldownTriggeredRef.current = false;
    mapDiagnosticFetchUrlRef.current = null;
    mapFailureStatsRef.current = createMapFailureStats();
    logMapEvent("map:cooldown:retry-start", {
      previousCooldownUntil: previousCooldown.until,
      previousStrikes: previousCooldown.strikes,
      previousBackoffMs: previousCooldown.backoffMs,
      styleUrl: mapStyleUrl ?? undefined,
    });

    try {
      if (!mapStyleUrl) {
        throw new Error("Map style URL is not configured.");
      }
      const response = await fetch(mapStyleUrl, {
        method: "GET",
        cache: "no-store",
      });

      if (response.ok) {
        const nextState = resetMapCooldown();
        setMapCooldownState(nextState);
        if (!mapRef.current) {
          setMapInitRetryToken((value) => value + 1);
        }
        logMapEvent("map:cooldown:retry-success", {
          previousCooldownUntil: previousCooldown.until,
          previousStrikes: previousCooldown.strikes,
          previousBackoffMs: previousCooldown.backoffMs,
          status: response.status,
          resultingStrikes: nextState.strikes,
          resultingBackoffMs: nextState.backoffMs,
          resultingCooldownUntil: nextState.until,
        });
        showToast("Map service resumed.");
        return;
      }

      const nextState = triggerMapCooldown(Date.now());
      mapCooldownTriggeredRef.current = true;
      setMapCooldownState(nextState);
      const remainingMs = nextState.until ? Math.max(0, nextState.until - Date.now()) : 0;
      logMapError("map:cooldown:retry-failed", {
        previousCooldownUntil: previousCooldown.until,
        previousStrikes: previousCooldown.strikes,
        previousBackoffMs: previousCooldown.backoffMs,
        status: response.status,
        resultingStrikes: nextState.strikes,
        resultingBackoffMs: nextState.backoffMs,
        resultingCooldownUntil: nextState.until,
        remainingMs,
      });
      const minutesRemaining = Math.max(1, Math.ceil(remainingMs / 60_000));
      showToast(`Map service is still unavailable. It will attempt to resume in ${minutesRemaining} min.`);
    } catch (error) {
      const nextState = triggerMapCooldown(Date.now());
      mapCooldownTriggeredRef.current = true;
      setMapCooldownState(nextState);
      const remainingMs = nextState.until ? Math.max(0, nextState.until - Date.now()) : 0;
      logMapError("map:cooldown:retry-failed", {
        previousCooldownUntil: previousCooldown.until,
        previousStrikes: previousCooldown.strikes,
        previousBackoffMs: previousCooldown.backoffMs,
        message: error instanceof Error ? error.message : String(error),
        resultingStrikes: nextState.strikes,
        resultingBackoffMs: nextState.backoffMs,
        resultingCooldownUntil: nextState.until,
        remainingMs,
      });
      const minutesRemaining = Math.max(1, Math.ceil(remainingMs / 60_000));
      showToast(`Map service is still unavailable. It will attempt to resume in ${minutesRemaining} min.`);
    }
  }, [mapCooldownState, mapStyleUrl, showToast]);

  const fetchMapFailureDiagnostic = useCallback((url: string) => {
    if (mapDiagnosticFetchUrlRef.current !== null) return;
    mapDiagnosticFetchUrlRef.current = url;

    fetch(url, {
      method: "GET",
      cache: "no-store",
    }).then(async (response) => {
      const contentType = response.headers.get("Content-Type") ?? undefined;
      const bodyPreview = /json|text|xml|html/i.test(contentType ?? "")
        ? (await response.clone().text()).slice(0, 500)
        : undefined;

      logMapEvent("map:proxy-diagnostic", {
        url,
        status: response.status,
        ok: response.ok,
        contentType,
        proxyKind: response.headers.get("X-Tripcast-Map-Proxy-Kind") ?? undefined,
        proxyRequestId: response.headers.get("X-Tripcast-Map-Request-Id") ?? undefined,
        upstreamPath: response.headers.get("X-Tripcast-Map-Upstream-Path") ?? undefined,
        upstreamStatus: response.headers.get("X-Tripcast-Map-Upstream-Status") ?? undefined,
        upstreamHeaderProfile:
          response.headers.get("X-Tripcast-Map-Upstream-Header-Profile") ?? undefined,
        bodyPreview,
      });
    }).catch((error) => {
      logMapError("map:proxy-diagnostic:error", {
        url,
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }, []);

  const recordMapResourceFailure = useCallback((details: ReturnType<typeof mapLibreErrorDetails>) => {
    const kind = mapResourceKind(details.url, details.component);
    const statusKey = details.status === undefined ? "unknown" : String(details.status);
    const countKey = `${kind}:${statusKey}`;
    const stats = mapFailureStatsRef.current;
    stats.total += 1;
    stats.counts[countKey] = (stats.counts[countKey] ?? 0) + 1;

    const sampleKey = `${statusKey}:${details.url ?? details.message ?? kind}`;
    if (stats.samples.length < 5 && !stats.sampleKeys.has(sampleKey)) {
      stats.sampleKeys.add(sampleKey);
      const sample = {
        status: details.status,
        url: details.url,
        kind,
        message: details.message,
      };
      stats.samples.push(sample);
      logMapEvent("map:resource-failure:sample", sample);
    }

    return {
      kind,
      counts: stats.counts,
      total: stats.total,
    };
  }, []);

  useEffect(() => {
    mapServiceUnavailableRef.current = isMapServiceUnavailable;
  }, [isMapServiceUnavailable]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapStyleUrl) return;
    if (activeMapStyleUrlRef.current === null) {
      activeMapStyleUrlRef.current = mapStyleUrl;
      return;
    }
    if (activeMapStyleUrlRef.current === mapStyleUrl) return;

    const previousStyleUrl = activeMapStyleUrlRef.current;
    logMapEvent("map:style-switch:start", {
      previousStyleUrl,
      styleUrl: mapStyleUrl,
    });
    try {
      map.setStyle(mapStyleUrl);
      activeMapStyleUrlRef.current = mapStyleUrl;
      mapLoadedRef.current = false;
      mapFailureStatsRef.current = createMapFailureStats();
      logMapEvent("map:style-switch:success", {
        previousStyleUrl,
        styleUrl: mapStyleUrl,
      });
    } catch (error) {
      logMapError("map:style-switch:error", {
        previousStyleUrl,
        styleUrl: mapStyleUrl,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [mapStyleUrl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isMapServiceUnavailable && !mapInteractionsFrozenRef.current) {
      setMapInteractionsEnabled(map, false);
      mapInteractionsFrozenRef.current = true;
      logMapEvent("map:degraded-mode:enter", {
        hasMapInstance: true,
        hasLoaded: mapLoadedRef.current,
        cooldownUntil: mapCooldownState.until,
        remainingMs: mapCooldownState.until ? Math.max(0, mapCooldownState.until - Date.now()) : null,
        strikes: mapCooldownState.strikes,
        backoffMs: mapCooldownState.backoffMs,
      });
      logMapFailureSummary("map:resource-failure:summary");
      return;
    }
    if (!isMapServiceUnavailable && mapInteractionsFrozenRef.current) {
      setMapInteractionsEnabled(map, true);
      mapInteractionsFrozenRef.current = false;
      logMapEvent("map:degraded-mode:exit", {
        hasMapInstance: true,
        hasLoaded: mapLoadedRef.current,
        strikes: mapCooldownState.strikes,
      });
      mapFailureStatsRef.current = createMapFailureStats();
    }
  }, [isMapServiceUnavailable, logMapFailureSummary, mapCooldownState]);

  useEffect(() => {
    function syncCooldown() {
      setMapCooldownState(readMapCooldownState());
    }

    function handleStorage(event: StorageEvent) {
      if (event.key === MAP_COOLDOWN_KEY) syncCooldown();
    }

    window.addEventListener(MAP_COOLDOWN_EVENT, syncCooldown);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(MAP_COOLDOWN_EVENT, syncCooldown);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    if (mapCooldownUntil === null) return;
    const delay = Math.max(0, mapCooldownUntil - Date.now());
    const timeout = setTimeout(() => {
      const nextState = readMapCooldownState();
      setMapCooldownState(nextState);
      if (nextState.until === null && !mapRef.current) {
        setMapInitRetryToken((value) => value + 1);
      }
    }, delay);
    return () => clearTimeout(timeout);
  }, [mapCooldownUntil]);

  function openJournal(debugSource: DebugOpenSource = UNKNOWN_DEBUG_SOURCE) {
    if (isJournalOpen) {
      log.logInteraction("panel:close", { panel: "journal" });
      music.sfx("close");
      setIsJournalOpen(false);
      return;
    }
    setJournalDebugSource(debugSource);
    log.logInteraction("panel:open", { panel: "journal" });
    performance.mark("tripcast:debug:journal:open");
    music.sfx("open");
    setIsJournalOpen(true);
    setIsMissionsPanelOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
  }
  function openMissions(debugSource: DebugOpenSource = UNKNOWN_DEBUG_SOURCE) {
    if (isMissionsPanelOpen) {
      log.logInteraction("panel:close", { panel: "Missions" });
      music.sfx("close");
      setIsMissionsPanelOpen(false);
      return;
    }
    setMissionsDebugSource(debugSource);
    log.logInteraction("panel:open", { panel: "Missions" });
    performance.mark("tripcast:debug:Missions:open");
    music.sfx("open");
    setIsMissionsPanelOpen(true);
    setIsJournalOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
  }
  function openVotes(debugSource: DebugOpenSource = UNKNOWN_DEBUG_SOURCE) {
    if (isVotePanelOpen) {
      log.logInteraction("panel:close", { panel: "votes" });
      music.sfx("close");
      setIsVotePanelOpen(false);
      return;
    }
    setVotesDebugSource(debugSource);
    log.logInteraction("panel:open", { panel: "votes" });
    performance.mark("tripcast:debug:votes:open");
    music.sfx("open");
    setIsVotePanelOpen(true);
    setIsJournalOpen(false);
    setIsMissionsPanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
  }
  function openVotesFromSplash() {
    openVotes({
      source: "vote-time-splash",
      sourceLabel: "Vote Time Splash -> Votes",
    });
  }
  function openFunds(debugSource: DebugOpenSource = UNKNOWN_DEBUG_SOURCE) {
    if (isTravelFundsSheetOpen) {
      log.logInteraction("panel:close", { panel: "funds" });
      music.sfx("close");
      setIsTravelFundsSheetOpen(false);
      return;
    }
    setFundsDebugSource(debugSource);
    log.logInteraction("panel:open", { panel: "funds" });
    performance.mark("tripcast:debug:funds:open");
    music.sfx("open");
    setIsTravelFundsSheetOpen(true);
    setIsJournalOpen(false);
    setIsMissionsPanelOpen(false);
    setIsVotePanelOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
  }
  function openMessaging() {
    if (isMessagingOpen) {
      music.sfx("close");
      setIsMessagingOpen(false);
      return;
    }
    music.sfx("open");
    setIsMessagingOpen(true);
    setIsJournalOpen(false);
    setIsMissionsPanelOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
  }
  function openAchievements() {
    if (isAchievementsOpen) {
      log.logInteraction("panel:close", { panel: "achievements" });
      music.sfx("close");
      setIsAchievementsOpen(false);
      return;
    }
    log.logInteraction("panel:open", { panel: "achievements" });
    performance.mark("tripcast:debug:achievements:open");
    music.sfx("open");
    setIsAchievementsOpen(true);
    setIsJournalOpen(false);
    setIsMissionsPanelOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsMessagingOpen(false);
  }

  const forceOpenMissions = useCallback((debugSource: DebugOpenSource = UNKNOWN_DEBUG_SOURCE) => {
    setMissionsDebugSource(debugSource);
    setIsMissionsPanelOpen(true);
    setIsJournalOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
  }, []);

  const activeDockTab: DockTab | null = isJournalOpen
    ? "journal"
    : isMissionsPanelOpen
      ? "missions"
      : isVotePanelOpen
        ? "votes"
        : isTravelFundsSheetOpen
          ? "funds"
          : isAchievementsOpen
            ? "achievements"
            : isMessagingOpen
              ? "messaging"
            : null;

  // Where Follow AI Edits must not open anything (App reports its own). The second group is what it opens itself.
  const isBusy = useIsBusy(
    {
      dockPane: activeDockTab !== null && activeDockTab !== "missions",
      travelerState: isTravelerStateOpen,
      checkIn: selectedCoordinate !== null,
      quickMenu: fanOpen || contextMenu !== null,
      coordinatePick: coordinatePickMode !== null,
      mapDialog:
        selectedCloakingPin !== null ||
        reopenTarget !== null ||
        isDeleteConfirmOpen ||
        isStartTripLiveOpen ||
        isPauseWithBreadcrumbsOpen ||
        isSnoozeLiveOpen ||
        isPhotoRouletteOpen ||
        isReplayStartSheetOpen ||
        isReplaySettingsSheetOpen ||
        isReplaySpeedSheetOpen ||
        isReplayDateSheetOpen,
      placement: isPlacementMode,
      replay: replayActive || replayWindowLoads > 0,
    },
    { dockPane: activeDockTab === "missions", storyDetail: selectedStoryDetail !== null },
  );

  // One bottom pane at a time (`paneExclusion.ts`): a Dock pane opening closes the Trips pane, and the Trips pane
  // opening closes the Dock panes. Every way of opening a Dock pane ends in `activeDockTab`.
  useEffect(() => {
    if (activeDockTab !== null) announcePaneOpened("map");
  }, [activeDockTab]);
  useEffect(
    () =>
      subscribePaneOpened((owner) => {
        if (owner !== "trips") return;
        setFanOpen(false);
        setIsTravelerStateOpen(false);
        setIsJournalOpen(false);
        setIsMissionsPanelOpen(false);
        setIsVotePanelOpen(false);
        setIsTravelFundsSheetOpen(false);
        setIsAchievementsOpen(false);
        setIsMessagingOpen(false);
      }),
    [],
  );

  function handleDockSelect(tab: DockTab) {
    if (coordinatePickModeRef.current) cancelCoordinatePick();
    setFanOpen(false);
    setIsTravelerStateOpen(false);
    if (tab === "journal") openJournal({ source: "dock:journal", sourceLabel: "Dock -> Journal" });
    else if (tab === "missions") openMissions({ source: "dock:missions", sourceLabel: "Dock -> Missions" });
    else if (tab === "votes") openVotes({ source: "dock:votes", sourceLabel: "Dock -> Votes" });
    else if (tab === "funds") openFunds({ source: "dock:funds", sourceLabel: "Dock -> Funds" });
    else if (tab === "messaging") openMessaging();
    else if (tab === "achievements") openAchievements();
  }

  function handleDockAdd() {
    if (coordinatePickModeRef.current) cancelCoordinatePick();
    music.sfx("tap");
    setFanOpen((prev) => !prev);
  }

  const dockBadges = {
    journal: unreadCount,
    missions: missionBadgeCount,
    votes: hasUnseenVote ? 1 : 0,
    votesPulsing: hasUnseenVote,
    messaging: visibleMessagingUnread,
    messagingPulsing: visibleMessagingUnread > 0,
  };
  // The native Dock (vertical iOS bar) replaces the HTML Dock where `useNativeDock` says so; hidden over full-screen layers.
  const nativeDock = useNativeDock({
    active: activeDockTab,
    fanOpen,
    showAdd: role === "traveler",
    showFunds: false,
    showAchievements: true,
    addLabel: role === "traveler" ? "Add" : `Propose ${TERMS.mission.toLowerCase()}`,
    badges: dockBadges,
    visible:
      !isPlacementMode &&
      coordinatePickMode === null &&
      selectedStoryDetail === null &&
      !replayActive &&
      !finaleReplayActive &&
      !isPhotoRouletteOpen &&
      selectedCoordinate === null,
    onSelect: handleDockSelect,
    onAdd: handleDockAdd,
  });
  const fanAnchor = fanMenuAnchor(nativeDock.frame, window.innerWidth);

  function handleFanPick(action: FanAction) {
    if (coordinatePickModeRef.current) cancelCoordinatePick();
    music.sfx("tap");
    setFanOpen(false);
    switch (action) {
      case "photo_roulette":
        log.logInteraction("photo-roulette:open", { trigger: "fan-menu" });
        performance.mark("tripcast:debug:photo-roulette:open");
        stopFollowing();
        setIsJournalOpen(false);
        setIsMissionsPanelOpen(false);
        setIsVotePanelOpen(false);
        setIsTravelFundsSheetOpen(false);
        setIsAchievementsOpen(false);
        setIsMessagingOpen(false);
        setIsTravelerStateOpen(false);
        setSelectedCoordinate(null);
        setStoryPrefill(null);
        setPrefillImage(undefined);
        setPhotoRouletteCoordinate(null);
        setPhotoRouletteDraftAssetId(null);
        setPhotoRouletteQueuedAssetIds(new Set());
        photoRouletteZoomRef.current = mapRef.current
          ? Math.max(10, Math.min(13, mapRef.current.getZoom()))
          : 11;
        setIsPhotoRouletteOpen(true);
        setCheckInDebugSource({ source: "fan-menu:photo-roulette", sourceLabel: "FanMenu -> Photo Roulette" });
        break;
      case "checkin":
        // Today's position is the shared trip's: a trip opened privately picks its location on the map instead.
        // The raw latest fix: with LIVE off the displayed position can be a few metres behind it.
        const checkInPosition = livePositionRef.current ?? livePosition;
        // Never preselect inside a cloaking zone, or while the zones are still unknown.
        if (checkInPosition && showsLiveTraveler && cloakZonesKnownRef.current
          && !isInsideCloakingZone(checkInPosition.lat, checkInPosition.lon)) {
          log.logInteraction("coordinate:picked", {
            lat: checkInPosition.lat,
            lon: checkInPosition.lon,
            source: "fan_menu",
          });
          performance.mark("tripcast:debug:placement:enter");
          setCheckInDebugSource({ source: "fan-menu:checkin", sourceLabel: "FanMenu -> Check In" });
          setSelectedCoordinate({
            lat: checkInPosition.lat,
            lon: checkInPosition.lon,
            source: "fan_menu",
          });
          // Immediate center so the map moves even before the sheet is measured,
          // then focusCoordinate will correct for the sheet height once it settles.
          centerMapOnCoordinate(checkInPosition);
          focusCoordinate(checkInPosition, {
            trigger: "fan-menu:checkin",
            sheetSelector: "[data-role='add-checkpoint-sheet']",
          });
        } else {
          log.logInteraction("placement:enter", { trigger: "fan:checkin" });
          performance.mark("tripcast:debug:placement:enter");
          setCheckInDebugSource({ source: "fan-menu:checkin", sourceLabel: "FanMenu -> Check In" });
          setSelectedCoordinate(null);
          setIsPlacementMode(true);
        }
        break;
      case "transaction":
        openFunds({ source: "fan-menu:transaction", sourceLabel: "FanMenu -> Add Transaction" });
        break;
      case "mission":
        openMissions({ source: "fan-menu:mission", sourceLabel: "FanMenu -> Add Mission" });
        break;
      case "status":
        setStateDebugSource({ source: "fan-menu:status", sourceLabel: "FanMenu -> Update Status" });
        setIsTravelerStateOpen(true);
        break;
      case "vote":
        openVotes({ source: "fan-menu:vote", sourceLabel: "FanMenu -> Add Vote" });
        break;
    }
  }

  // Keep placement mode ref in sync
  useEffect(() => {
    placementModeRef.current = isPlacementMode;
    if (isPlacementMode) {
      stopFollowing();
    }
  }, [isPlacementMode, stopFollowing]);

  // Clear the preview pin whenever every form-bearing sheet is closed — the
  // user is done with the flow that owned the picked coord.
  useEffect(() => {
    if (
      !isMissionsPanelOpen &&
      !isJournalOpen &&
      !isVotePanelOpen &&
      !isMissionDetailOpen
    ) {
      setPreviewCoord(null);
    }
  }, [isMissionsPanelOpen, isJournalOpen, isVotePanelOpen, isMissionDetailOpen]);

  // Called by form panels after a successful save so the preview pin retires
  // once the real mission/story marker takes over.
  const clearPreviewPin = useCallback(() => setPreviewCoord(null), []);

  const cancelCoordinatePick = useCallback(() => {
    log.logInteraction("coordinate:pick-mode:cancel");
    coordinatePickModeRef.current = null;
    setCoordinatePickMode(null);
    setPickCenter(null);
  }, [log]);

  function confirmCoordinatePick() {
    const pick = coordinatePickModeRef.current;
    const map = mapRef.current;
    if (!pick || !map) return;
    const center = map.getCenter();
    const coord = { lat: center.lat, lon: center.lng };
    log.logInteraction("coordinate:pick-mode:confirm", {
      lat: coord.lat,
      lon: coord.lon,
      label: pick.label,
    });
    log.logInteraction("coordinate:picked", {
      lat: coord.lat,
      lon: coord.lon,
      source: "coordinate-pick",
    });
    musicRef.current.sfx("pin");
    const sheetSelector = pick.sheetSelector;
    coordinatePickModeRef.current = null;
    setCoordinatePickMode(null);
    setPickCenter(null);
    setPreviewCoord(coord);
    pick.callback(coord);
    // Recenter the camera so the picked point lands above the returning sheet.
    // We bypass the focusCoordinate / applyActiveFocus pipeline here because it
    // measures DOM occluders (cardsWrapperRef, sheetSelector) — and the gotchas
    // in docs/agents/implementation-gotchas.md note that map vs. style/DOM
    // measurement races are fragile when overlays toggle visibility in the same
    // React commit. A direct easeTo with a measured offset is independent of
    // when the sheet's `invisible` class flushes. We schedule on rAF so the
    // sheet has dropped `invisible` before measuring its height.
    if (sheetSelector) {
      requestAnimationFrame(() => {
        const m = mapRef.current;
        if (!m) return;
        const sheetEl = document.querySelector(sheetSelector) as HTMLElement | null;
        const sheetH = sheetEl?.getBoundingClientRect().height ?? 0;
        const topEl = cardsWrapperRef.current;
        const topH = topEl ? topEl.getBoundingClientRect().height : 0;
        // Positive offset.y moves the target DOWN on screen, negative moves it
        // UP. We want the coord to land at the center of the visible band
        // between the status card (top, topH) and the returning sheet (bottom,
        // sheetH). Band center sits at (topH - sheetH)/2 relative to the
        // container center — negative when the sheet is taller than the card.
        const offsetY = (topH - sheetH) / 2;
        log.logMap("coordinate-pick:recenter", {
          lat: coord.lat,
          lon: coord.lon,
          sheetH: Math.round(sheetH),
          topH: Math.round(topH),
          offsetY: Math.round(offsetY),
        });
        stopFollowing();
        m.easeTo({
          center: [coord.lon, coord.lat],
          offset: [0, offsetY],
          duration: 600,
        });
      });
    }
  }

  // ESC cancels coordinate pick mode; live-track map center while picking.
  // The move listener is rAF-coalesced so React renders at most once per frame
  // regardless of how aggressively MapLibre fires `move` during a drag.
  useEffect(() => {
    onPickerActiveChange?.(Boolean(coordinatePickMode));
    if (!coordinatePickMode) {
      setPickCenter(null);
      return;
    }
    // Clear the preview pin from a previous confirm — re-entering pick mode
    // means the user is about to choose a new spot.
    setPreviewCoord(null);
    stopFollowing();
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") cancelCoordinatePick();
    }
    document.addEventListener("keydown", handleKeyDown);

    const map = mapRef.current;
    if (!map) {
      return () => document.removeEventListener("keydown", handleKeyDown);
    }
    // Reset MapLibre's camera padding when entering pick mode — any leftover
    // padding from a prior focusCoordinate call (e.g. the mission-detail focus
    // that put the pin in the band above the sheet) would otherwise place the
    // map center off-axis from the crosshair. With the originating sheet now
    // hidden, the picker should treat the full container as the visible map.
    // jumpTo (not easeTo) sidesteps a race: when picker enters, the top
    // wrapper collapses → map container resizes → MapLibre re-projects, and an
    // animated easeTo overlaps that resize unpredictably. jumpTo commits the
    // new center+padding atomically.
    const zeroPadding = { top: 0, right: 0, bottom: 0, left: 0 };
    const initialCoord = coordinatePickMode.initialCoord;
    if (
      initialCoord &&
      Number.isFinite(initialCoord.lat) &&
      Number.isFinite(initialCoord.lon)
    ) {
      map.jumpTo({
        center: [initialCoord.lon, initialCoord.lat],
        padding: zeroPadding,
      });
      setPickCenter({ lat: initialCoord.lat, lon: initialCoord.lon });
    } else {
      const initial = map.getCenter();
      map.jumpTo({
        center: [initial.lng, initial.lat],
        padding: zeroPadding,
      });
      setPickCenter({ lat: initial.lat, lon: initial.lng });
    }
    let rafId: number | null = null;
    const handleMove = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const c = map.getCenter();
        setPickCenter({ lat: c.lat, lon: c.lng });
      });
    };
    map.on("move", handleMove);
    return () => {
      map.off("move", handleMove);
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [coordinatePickMode, cancelCoordinatePick, stopFollowing, onPickerActiveChange]);

  // Map init
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const initialMapStyleUrl = latestMapStyleUrlRef.current;
    const activeCooldown = getActiveMapCooldown();
    if (activeCooldown) {
      const activeCooldownState = readMapCooldownState();
      logMapEvent("map:cooldown:active", {
        cooldownUntil: activeCooldown,
        remainingMs: Math.max(0, activeCooldown - Date.now()),
        strikes: activeCooldownState.strikes,
        backoffMs: activeCooldownState.backoffMs,
        source: "sessionStorage",
      });
      setMapCooldownState(activeCooldownState);
      return;
    }
    if (!initialMapStyleUrl) {
      logMapError("map:proxy-url:missing", {
        env: "VITE_CONVEX_SITE_URL",
        devFallback: import.meta.env.DEV,
      });
      return;
    }

    mapCooldownTriggeredRef.current = false;
    mapDiagnosticFetchUrlRef.current = null;
    mapFailureStatsRef.current = createMapFailureStats();
    logMapEvent("map:init:start", {
      styleUrl: initialMapStyleUrl,
    });
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: initialMapStyleUrl,
      center: SEATTLE_CENTER,
      zoom: 11,
      minZoom: 2,
      maxZoom: 18,
      collectResourceTiming: false,
    });

    map.on("load", () => {
      mapLoadedRef.current = true;
      setMapStyleError(null);
      logMapEvent("map:load:success", {
        styleUrl: activeMapStyleUrlRef.current ?? initialMapStyleUrl,
        zoom: map.getZoom(),
      });
      onMapLoadedRef.current?.();
    });

    map.on("error", (event) => {
      const details = mapLibreErrorDetails(event);
      const resourceFailure = recordMapResourceFailure(details);
      logMapError("map:error", {
        ...details,
        resourceKind: resourceFailure.kind,
      });
      // A failed basemap style fetch (any status) leaves a blank map. The
      // 403/429 cooldown path below already surfaces a banner; this captures
      // the other cases (e.g. a 404 from a misconfigured proxy host) so they
      // are not silent.
      if (resourceFailure.kind === "style") {
        setMapStyleError({ status: details.status });
      }
      if (details.status === 403 || details.status === 429) {
        if (mapCooldownTriggeredRef.current) {
          logMapEvent("map:cooldown:duplicate-error", {
            ...details,
            resourceKind: resourceFailure.kind,
            reason: "cooldown-already-triggered",
          });
          return;
        }
        if (details.url) {
          fetchMapFailureDiagnostic(details.url);
        }
        mapCooldownTriggeredRef.current = true;
        const cooldownState = triggerMapCooldown(Date.now());
        const cooldownUntil = cooldownState.until;
        logMapError("map:cooldown:triggered", {
          ...details,
          resourceKind: resourceFailure.kind,
          cooldownUntil,
          remainingMs: cooldownUntil ? Math.max(0, cooldownUntil - Date.now()) : 0,
          strikes: cooldownState.strikes,
          backoffMs: cooldownState.backoffMs,
          failureCounts: resourceFailure.counts,
          failureTotal: resourceFailure.total,
          reason: "maplibre-error-status",
        });
        logMapFailureSummary("map:resource-failure:summary");
        setMapCooldownState(cooldownState);
        setContextMenu(null);
        const minutesRemaining = cooldownUntil
          ? Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 60_000))
          : 1;
        showToast(`Map Service Unavailable. It will attempt to resume in ${minutesRemaining} min.`);
      }
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");

    map.on("contextmenu", (event) => {
      event.preventDefault();
      const { lat, lng: lon } = event.lngLat;
      const point = map.project(event.lngLat);
      log.logUi("map:context-menu:open", { lat, lon, trigger: "right-click" });
      setContextMenu({ x: point.x, y: point.y, lat, lon });
    });

    let touchTimer: ReturnType<typeof setTimeout> | null = null;
    map.on("touchstart", (e) => {
      if (e.points.length > 1) return;
      touchTimer = setTimeout(() => {
        const { lat, lng: lon } = e.lngLat;
        const point = map.project(e.lngLat);
        log.logUi("map:context-menu:open", { lat, lon, trigger: "long-press" });
        setContextMenu({ x: point.x, y: point.y, lat, lon });
      }, 600);
    });
    map.on("touchend", () => touchTimer && clearTimeout(touchTimer));
    map.on("touchmove", () => touchTimer && clearTimeout(touchTimer));
    map.on("mousedown", () => setContextMenu(null));
    map.on("dragstart", () => {
      stopFollowingFromGesture();
      setContextMenu(null);
    });
    map.on("zoomstart", (event) => {
      if ((event as { originalEvent?: unknown }).originalEvent) {
        stopFollowingFromGesture();
      }
      setContextMenu(null);
    });

    map.on("click", (event) => {
      setContextMenu(null);
      if (isEnabled() && isCategoryEnabled("interaction")) {
        const features = map.queryRenderedFeatures(event.point);
        rawLog("info", "TripMap", "map:click", "interaction", {
          screenX: Math.round(event.point.x),
          screenY: Math.round(event.point.y),
          viewportW: map.getContainer().clientWidth,
          viewportH: map.getContainer().clientHeight,
          lat: parseFloat(event.lngLat.lat.toFixed(5)),
          lon: parseFloat(event.lngLat.lng.toFixed(5)),
          zoom: parseFloat(map.getZoom().toFixed(2)),
          pointerType: (event.originalEvent as PointerEvent).pointerType || undefined,
          featuresHit: features.slice(0, 5).map((f) => ({ id: f.id, source: f.source, layer: f.layer?.id })),
          markerHit: features.length > 0,
        });
      }

      // Picker in progress — tapping anywhere recenters the map on that point
      // (the crosshair stays fixed at the center). The user confirms via the
      // bottom "Use this location" button, which reads map.getCenter().
      // Explicit zero padding is required: MapLibre retains the camera padding
      // from prior focusCoordinate calls, which would otherwise place the
      // clicked lngLat at the band center instead of the geometric center
      // (where the crosshair sits).
      if (coordinatePickModeRef.current) {
        map.easeTo({
          center: event.lngLat,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          duration: 300,
        });
        return;
      }

      if (!placementModeRef.current) return;
      log.logInteraction("coordinate:picked", { lat: event.lngLat.lat, lon: event.lngLat.lng, source: "placement" });
      setIsPlacementMode(false);
      musicRef.current.sfx("pin");
      setCheckInDebugSource({ source: "fan-menu:checkin", sourceLabel: "FanMenu -> Check In" });
      setSelectedCoordinate({
        lat: event.lngLat.lat,
        lon: event.lngLat.lng,
        source: "tap_add_mode",
      });
    });

    // Focus observability: after a programmatic focus, log where the pin
    // actually settled; then briefly treat a user pan as "teach me the spot."
    map.on("moveend", (event) => {
      const userDriven = Boolean((event as { originalEvent?: unknown }).originalEvent);

      if (!userDriven && pendingFocusRef.current) {
        const focus = pendingFocusRef.current;
        pendingFocusRef.current = null;
        const settledGeo = readFocusGeometry(map, {
          topOccluderEl: cardsWrapperRef.current,
          sheetSelector: focus.sheetSelector,
          minZoom: focus.minZoom,
        });
        const pt = map.project([focus.coord.lon, focus.coord.lat]);
        const screen = { x: Math.round(pt.x), y: Math.round(pt.y) };
        log.logMap("map:camera:focus:settled", {
          trigger: focus.trigger,
          screen,
          bandFraction: bandFractionOf(screen, settledGeo),
          occluded: isOccluded(screen, settledGeo),
        });
        focusAdjustArmRef.current = {
          ...focus,
          geometry: settledGeo,
          until: Date.now() + FOCUS_TEACH_WINDOW_MS,
        };
        return;
      }

      if (userDriven && focusAdjustArmRef.current) {
        const arm = focusAdjustArmRef.current;
        focusAdjustArmRef.current = null;
        if (Date.now() > arm.until) return;
        const pt = map.project([arm.coord.lon, arm.coord.lat]);
        const screen = { x: Math.round(pt.x), y: Math.round(pt.y) };
        const from = arm.geometry.target;
        const dx = screen.x - from.x;
        const dy = screen.y - from.y;
        // In calibration mode, drop sub-threshold mouse jitter and round the
        // implied anchor so the logged number is a clean teaching target.
        const calibrating = calibrationRef.current;
        if (calibrating && Math.hypot(dx, dy) < FOCUS_ADJUST_MIN_PX) return;
        const toBandFraction = bandFractionOf(screen, arm.geometry);
        const impliedAnchor = calibrating
          ? { x: Number(toBandFraction.x.toFixed(2)), y: Number(toBandFraction.y.toFixed(2)) }
          : toBandFraction;
        log.logMap("map:camera:focus:user-adjust", {
          trigger: arm.trigger,
          calibrating,
          deltaPx: { dx, dy },
          fromBandFraction: bandFractionOf(from, arm.geometry),
          toBandFraction,
          // The fraction the user dragged the pin to IS the anchor they want.
          impliedAnchor,
        });
      }
    });

    mapRef.current = map;
    activeMapStyleUrlRef.current = initialMapStyleUrl;
    setMapInstance(map);

    return () => {
      sheetResizeObserverRef.current?.disconnect();
      sheetResizeObserverRef.current = null;
      if (sheetResizeDebounceRef.current) clearTimeout(sheetResizeDebounceRef.current);
      sheetResizeDebounceRef.current = null;
      activeFocusRef.current = null;
      map.remove();
      mapRef.current = null;
      activeMapStyleUrlRef.current = null;
      setMapInstance(null);
      mapLoadedRef.current = false;
      mapInteractionsFrozenRef.current = false;
    };
  }, [
    canWrite,
    fetchMapFailureDiagnostic,
    forceOpenMissions,
    role,
    log,
    logMapFailureSummary,
    mapInitRetryToken,
    recordMapResourceFailure,
    showToast,
    stopFollowingFromGesture,
  ]);

  // When no focus-driving sheet is open, drop the active focus + observer so a
  // sheet's animate-out can't trigger a recenter (the map stays put on close).
  useEffect(() => {
    const focusSheetOpen =
      Boolean(selectedStoryDetail) || isMissionsPanelOpen || isJournalOpen || isVotePanelOpen;
    if (focusSheetOpen) return;
    activeFocusRef.current = null;
    sheetResizeObserverRef.current?.disconnect();
    sheetResizeObserverRef.current = null;
    if (sheetResizeDebounceRef.current) {
      clearTimeout(sheetResizeDebounceRef.current);
      sheetResizeDebounceRef.current = null;
    }
  }, [selectedStoryDetail, isMissionsPanelOpen, isJournalOpen, isVotePanelOpen]);

  useEffect(() => {
    isLocationSharingRef.current = isLocationSharing;
    if (role === "traveler") setLiveSharingEnabled(isLocationSharing);
  }, [isLocationSharing, role]);

  useEffect(() => {
    if (role !== "traveler" || snoozedUntil === null || !isAppActive) return;
    const resumeIfExpired = () => {
      if (Date.now() < snoozedUntil) return;
      // With multi-trip on, a trip change clears the stored snooze: never resume a session it ended. Untagged, the
      // snooze resumes at expiry as before multi-trip.
      if (publisher.tagsRef.current !== null && readLiveSnooze() === null) {
        setSnoozedUntil(null);
        return;
      }
      resumeLocationSharing("snooze-expired");
    };
    resumeIfExpired();
    const timeout = setTimeout(resumeIfExpired, Math.max(0, snoozedUntil - Date.now()));
    return () => clearTimeout(timeout);
  // resumeLocationSharing reads current refs and is intentionally a function declaration.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAppActive, role, snoozedUntil]);

  useEffect(() => {
    if (
      role !== "traveler" ||
      isLocationSharing ||
      snoozedUntil !== null ||
      nativeOffReconciledRef.current ||
      !isAdaptiveLocationAvailable()
    ) {
      if (isLocationSharing) nativeOffReconciledRef.current = false;
      return;
    }
    nativeOffReconciledRef.current = true;
    void stopNativeLocationTracking({ pendingSamples: "preserve" }).catch((error) => {
      nativeOffReconciledRef.current = false;
      log.error("gps:adaptive:off-reconcile-failure", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
    });
  }, [isLocationSharing, log, role, snoozedUntil]);

  useEffect(() => {
    isFollowingRef.current = isFollowing;
  }, [isFollowing]);

  useEffect(() => {
    fixOverlayEnabledRef.current = fixOverlayEnabled;
  }, [fixOverlayEnabled]);

  useEffect(() => {
    liveTrailEnabledRef.current = liveTrailEnabled;
    liveTrailCanRecordRef.current = liveTrailEnabled;
  }, [liveTrailEnabled]);

  useEffect(() => {
    if (nativeMysteryRevision === undefined || !isAdaptiveLocationAvailable()) return;
    const requestedKey = `${nativeMysteryRevision}:${nativeMysteryDebugIncluded === true}`;
    if (lastNativeMysterySyncKeyRef.current === requestedKey) return;

    let cancelled = false;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;
    // The phone's proximity missions are the shared current trip's, never the viewed trip's (explicit while known).
    void tripConvex
      .query(tripcastApi.mysteryMissions.travelerGetNativeMysteryMissionSync, {
        token,
        includeDebugAll: nativeMysteryDebugIncluded || undefined,
        ...(nativeMysteryTripId ? { tripId: nativeMysteryTripId } : {}),
      })
      .then(async (sync) => {
        if (cancelled) return;
        await syncNativeMysteryMissions(sync);
        if (!cancelled) {
          lastNativeMysterySyncKeyRef.current =
            `${sync.revision}:${sync.debugIncluded === true}`;
        }
      })
      .catch((error) => {
        if (cancelled) return;
        log.error("mystery:native:sync", "error", {
          errorType: error instanceof Error ? error.name : typeof error,
        });
        retryTimeout = setTimeout(() => {
          setNativeMysterySyncRetryNonce((value) => value + 1);
        }, 30_000);
      });
    return () => {
      cancelled = true;
      if (retryTimeout !== null) clearTimeout(retryTimeout);
    };
  }, [
    tripConvex,
    log,
    nativeMysteryDebugIncluded,
    nativeMysteryRevision,
    nativeMysterySyncRetryNonce,
    nativeMysteryTripId,
    token,
  ]);

  useEffect(() => {
    function handleNativeMysteryArrival() {
      music.sfx("success");
      showToast("Mystery Mission revealed.", "mystery");
    }
    window.addEventListener("tripcast:mystery-native-arrival", handleNativeMysteryArrival);
    return () => window.removeEventListener("tripcast:mystery-native-arrival", handleNativeMysteryArrival);
  }, [music, showToast]);

  useEffect(() => {
    const pins = cloakingPinsData ?? [];
    cloakingPinsRef.current = pins;
    cloakZonesKnownRef.current = cloakingPinsData !== undefined;

    // Re-evaluate zone membership whenever pins change (e.g. deleted while inside).
    // Uses livePositionRef so position changes don't trigger this effect.
    if (insideCloakingZoneRef.current) {
      const pos = livePositionRef.current;
      const stillInside =
        pos !== null &&
        pins.some((pin) => distanceMeters({ lat: pos.lat, lon: pos.lon }, { lat: pin.lat, lon: pin.lon }) <= pin.radiusMeters);
      if (!stillInside) {
        insideCloakingZoneRef.current = false;
        enteredCloakAtRef.current = null;
        cloakToastShownRef.current = false;
        cloakAutoShutoffFiredRef.current = false;
        try { localStorage.removeItem("tripcast.cloaking.enteredAt"); } catch { /* storage unavailable */ }
      }
    }
  }, [cloakingPinsData]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("tripcast.cloaking.enteredAt");
      if (stored) {
        const ts = Number(stored);
        if (!isNaN(ts)) enteredCloakAtRef.current = ts;
      }
    } catch { /* storage unavailable */ }
  }, []);

  useEffect(() => {
    if (!liveTrailPathVisible) return;
    log.logMap("live-trail:render", {
      role,
      sampleCount: liveTrailSamples.length,
      visible: true,
      renderSource: replayActive ? "active-replay" : "cache",
      cacheAuthorized,
      cacheHydrated: cachedLiveTrail.hydrated,
      cacheRecentCount: cachedLiveTrail.recent.length,
      cacheReplayCount: cachedLiveTrail.replay.length,
      cacheUniqueCount: cachedLiveTrail.samples.length,
      followerPermissionResolved,
    });
  }, [
    cacheAuthorized,
    cachedLiveTrail.hydrated,
    cachedLiveTrail.recent.length,
    cachedLiveTrail.replay.length,
    cachedLiveTrail.samples.length,
    followerPermissionResolved,
    liveTrailPathVisible,
    liveTrailSamples.length,
    log,
    replayActive,
    role,
  ]);

  const centerMapOnCoordinate = useCallback(
    (coordinate: { lat: number; lon: number }) => {
      const map = mapRef.current;
      if (!map) return;
      if (mapServiceUnavailableRef.current) {
        logMapEvent("map:camera:blocked", { trigger: "center:location" });
        showToast("Map movement is paused until the map service resumes.");
        return;
      }
      const activeEase = activeFollowEaseRef.current;
      if (
        activeEase &&
        activeEase.until > Date.now() &&
        Math.abs(activeEase.lat - coordinate.lat) < 0.00001 &&
        Math.abs(activeEase.lon - coordinate.lon) < 0.00001
      ) {
        log.logMap("map:camera:move-suppressed", { trigger: "center:location", reason: "equivalent-ease-active" });
        return;
      }
      log.logInteraction("map:camera:move", {
        lat: roundedCoordinate(coordinate.lat),
        lon: roundedCoordinate(coordinate.lon),
        trigger: "center:location",
      });
      // Reset any persistent padding set by handleNavigateToMission before easing
      activeFollowEaseRef.current = { lat: coordinate.lat, lon: coordinate.lon, until: Date.now() + 750 };
      map.easeTo({
        center: [coordinate.lon, coordinate.lat],
        zoom: Math.max(map.getZoom(), 14),
        duration: isCalmNow() ? 0 : 700,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
      });
    },
    [log, showToast],
  );

  const resolvePhotoRouletteTrail = useCallback((capturedAtMs: number[]) => (
    tripConvex.query(tripcastApi.liveTrail.travelerFindNearestLiveTrailSamples, {
      token,
      capturedAtMs,
    })
  ), [tripConvex, token]);

  const handlePhotoRouletteMapCoordinate = useCallback((
    coordinate: { lat: number; lon: number },
    settled: boolean,
  ) => {
    setPhotoRouletteCoordinate(coordinate);
    const map = mapRef.current;
    if (!map || mapServiceUnavailableRef.current) return;
    const zoom = photoRouletteZoomRef.current ?? Math.max(10, Math.min(13, map.getZoom()));
    photoRouletteZoomRef.current = zoom;
    const measuredGeometry = readFocusGeometry(map, {
      topOccluderEl: cardsWrapperRef.current,
      sheetSelector: "[data-role='photo-roulette-sheet']",
      minZoom: zoom,
      anchor: PHOTO_ROULETTE_ANCHOR,
    });
    const geometry: FocusGeometry = { ...measuredGeometry, zoom };
    const camera = {
      center: [coordinate.lon, coordinate.lat] as [number, number],
      zoom,
      padding: geometry.padding,
    };
    if (settled) {
      log.logMap("map:camera:focus", {
        trigger: "photo-roulette:swipe",
        reason: "active-photo",
        lat: coordinate.lat,
        lon: coordinate.lon,
        viewport: geometry.viewport,
        topOccluder: geometry.topOccluder,
        bottomOccluder: geometry.bottomOccluder,
        band: geometry.band,
        target: geometry.target,
        anchor: geometry.anchor,
        padding: geometry.padding,
        zoom: geometry.zoom,
      });
      pendingFocusRef.current = {
        coord: coordinate,
        trigger: "photo-roulette:swipe",
        sheetSelector: "[data-role='photo-roulette-sheet']",
        minZoom: zoom,
        geometry,
      };
      focusAdjustArmRef.current = null;
      map.easeTo({ ...camera, duration: 180 });
    } else {
      pendingFocusRef.current = null;
      focusAdjustArmRef.current = null;
      map.jumpTo(camera);
    }
  }, [log]);

  const handlePhotoRouletteSelection = useCallback((selection: PhotoRouletteSelection) => {
    setPrefillImage(selection.image);
    setStoryPrefill(selection.asset.capturedAt !== null
      ? { happenedAt: selection.asset.capturedAt }
      : null);
    setPhotoRouletteDraftAssetId(selection.asset.id);
    setCheckInDebugSource({
      source: "fan-menu:photo-roulette",
      sourceLabel: "Photo Roulette -> Check In",
    });
    if (selection.location) {
      const coordinate: SelectedCoordinate = {
        lat: selection.location.lat,
        lon: selection.location.lon,
        source: "fan_menu",
      };
      setSelectedCoordinate(coordinate);
      centerMapOnCoordinate(coordinate);
    } else {
      setIsPlacementMode(true);
    }
  }, [centerMapOnCoordinate]);

  const closePhotoRoulette = useCallback(() => {
    setIsPhotoRouletteOpen(false);
    setPhotoRouletteCoordinate(null);
    setPhotoRouletteDraftAssetId(null);
    setPhotoRouletteQueuedAssetIds(new Set());
    setPrefillImage(undefined);
    setStoryPrefill(null);
    photoRouletteZoomRef.current = null;
    const map = mapRef.current;
    if (map) {
      map.jumpTo({ padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    }
  }, []);

  useEffect(() => {
    if (!isFollowing) return;
    const currentLocation =
      role === "traveler"
        ? (showsLiveTraveler ? (livePosition ?? storedTravelerLocation ?? null) : null)
        : followerTravelerLocation;

    if (currentLocation) {
      centerMapOnCoordinate(currentLocation);
    }
  }, [centerMapOnCoordinate, isFollowing, livePosition, storedTravelerLocation, followerTravelerLocation, role, showsLiveTraveler]);

  // One-shot getCurrentPosition at launch so Travelers see their own location
  // even when Live is off (the watcher only runs while sharing on native, and
  // the launch-center effect needs livePosition populated to fire).
  useEffect(() => {
    if (didLaunchFixRef.current) return;
    if (role !== "traveler") return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    didLaunchFixRef.current = true;
    log.logGps("gps:launch-probe:request", {
      reason: "initial-centering",
    });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = fixFromBrowserPosition(pos, "launch-probe", publisher.tagsRef.current);
        livePositionRef.current = next;
        lastLocationFixAtRef.current = Date.now();
        setDisplayedFix(next);
        log.logGps("gps:launch-probe:ack", {
          hasAccuracy: typeof next.accuracy === "number",
        });
      },
      (error) => {
        log.error("gps:launch-probe:failure", "error", {
          code: error.code,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60_000 },
    );
  // publisher.tagsRef is a stable ref; this probe runs once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log, role]);

  // One-shot launch centering: live GPS → most recent pin → no-op (stays at
  // SEATTLE_CENTER from map constructor). Re-runs as async inputs resolve but
  // commits exactly once via didInitialCenterRef.
  useEffect(() => {
    if (didInitialCenterRef.current) return;
    if (!mapInstance) return;
    let center: [number, number] | null = null;
    if (role === "traveler" && livePosition && showsLiveTraveler) {
      center = [livePosition.lon, livePosition.lat];
    } else if (role === "follower" && isFiniteRouteCoordinate(storedTravelerLocation)) {
      center = [storedTravelerLocation.lon, storedTravelerLocation.lat];
    } else {
      center = pickLatestCheckpointCenter(rawCheckpoints);
    }
    if (!center) return;
    mapInstance.jumpTo({ center, zoom: 11 });
    didInitialCenterRef.current = true;
  }, [mapInstance, livePosition, storedTravelerLocation, rawCheckpoints, role, showsLiveTraveler]);

  // Lock onto the Traveler's GPS at the first fix, even one that arrives after the pin fallback; the follow effect
  // eases the camera in to zoom 14. A Follower, private trip or Replay view ends the chance.
  useEffect(() => {
    if (role !== "traveler" || !showsLiveTraveler || replayActive || finaleReplayActive) {
      autoFollowAllowedRef.current = false;
      return;
    }
    if (!autoFollowAllowedRef.current || !mapInstance || !livePosition) return;
    autoFollowAllowedRef.current = false;
    setIsFollowing(true);
  }, [mapInstance, livePosition, role, showsLiveTraveler, replayActive, finaleReplayActive]);

  // Browser-watcher gate. True whenever the foreground browser watch is the
  // *active* path — i.e. LIVE is off (display-only GPS dot) OR LIVE is on
  // but the platform is non-native (web/PWA share via WKWebView/browser API).
  // The native LIVE-on case takes the if-branch above and skips this gate
  // entirely, so visibility flips never churn the background-capable native
  // watcher.
  const gpsSuppressed = gpsSuppressedUntil !== null;
  gpsSuppressedRef.current = gpsSuppressed;
  const browserWatcherEnabled =
    !gpsSuppressed && isAppActive && (!isLocationSharing || !isNativeLocationAvailable())
    && !shouldPauseBrowserWatcher(calm, isLocationSharing);

  // Track location for Travelers. On a native (Capacitor) build, use the
  // background-capable watcher when "Live" is ON; otherwise fall back to
  // the foreground-only browser API to show the local GPS dot without
  // draining battery for background tracking.
  useEffect(() => {
    if (role !== "traveler") {
      setLocationStale(false);
      return;
    }
    if (gpsSuppressed) {
      setLocationStale(false);
      return;
    }

    lastLocationFixAtRef.current = Date.now();
    setLocationStale(false);

    // Zone membership and its timers (entry time, toast, auto shut-off) follow every valid
    // browser fix, including ones the display gate rejects. Returns true while inside a zone.
    const applyCloakingZone = (lat: number, lon: number): boolean => {
      const nowInsideZone = isInsideCloakingZone(lat, lon);

      if (nowInsideZone) {
        if (!insideCloakingZoneRef.current) {
          insideCloakingZoneRef.current = true;
          cloakToastShownRef.current = false;
          cloakAutoShutoffFiredRef.current = false;
          if (!enteredCloakAtRef.current) {
            const ts = Date.now();
            enteredCloakAtRef.current = ts;
            try { localStorage.setItem("tripcast.cloaking.enteredAt", String(ts)); } catch { /* storage unavailable */ }
          }
        }
        const enteredAt = enteredCloakAtRef.current;
        if (enteredAt) {
          const elapsed = Date.now() - enteredAt;
          if (!cloakToastShownRef.current && elapsed >= 30_000) {
            cloakToastShownRef.current = true;
            showToast("You have entered a cloaked zone.");
          }
          try {
            const timeoutMinutes = Number(
              localStorage.getItem("tripcast.cloaking.autoDisableGpsTimeoutMinutes") ?? "5",
            );
            if (
              timeoutMinutes > 0 &&
              !cloakAutoShutoffFiredRef.current &&
              elapsed >= timeoutMinutes * 60_000 &&
              isLocationSharingRef.current
            ) {
              cloakAutoShutoffFiredRef.current = true;
              stopLocationSharing();
            }
          } catch { /* storage unavailable */ }
        }
        return true;
      }

      if (!nowInsideZone && insideCloakingZoneRef.current) {
        insideCloakingZoneRef.current = false;
        enteredCloakAtRef.current = null;
        cloakToastShownRef.current = false;
        cloakAutoShutoffFiredRef.current = false;
        try { localStorage.removeItem("tripcast.cloaking.enteredAt"); } catch { /* storage unavailable */ }
      }
      return false;
    };

    const handleFix = (fix: Fix) => {
      if (gpsSuppressedRef.current) return;
      const { lat, lon, accuracy, speed, source } = fix;
      // Delivery time: these clocks measure the watcher, not the position.
      const receivedAt = Date.now();
      const callbackGapMs =
        lastHandledFixAtRef.current === null ? null : receivedAt - lastHandledFixAtRef.current;
      lastHandledFixAtRef.current = receivedAt;
      lastLocationFixAtRef.current = receivedAt;
      setLocationStale(false);
      // Debounced "who is delivering fixes" log so the user can correlate
      // background GPS usage with the watcher that produced it. Throttled to
      // once per 30s to keep the debug overlay legible. No coords or accuracy
      // by design — those are guarded by the privacy assertion in
      // TripMap.location.test.tsx; speed is a magnitude only.
      const fixLogElapsed = receivedAt - lastGpsFixLogAtRef.current;
      if (fixLogElapsed >= 30_000) {
        lastGpsFixLogAtRef.current = receivedAt;
        const owner = gpsOwnerRef.current;
        log.logGps("gps:fix:handled", {
          source,
          callbackGapMs,
          ownerKind: owner?.kind ?? "unknown",
          ownerReason: owner?.reason ?? null,
          isAppActive: isAppActiveRef.current,
          hasAccuracy: typeof accuracy === "number",
          hasSpeed: typeof speed === "number",
        });
      }
      if (liveTrailEnabledRef.current && !liveTrailPermissionLoggedRef.current) {
        liveTrailPermissionLoggedRef.current = true;
        log.logGps("gps:permission:result", { result: "granted" });
      }
      livePositionRef.current = fix;
      setDisplayedFix(fix);

      // Cloaking zone suppression: no publishing while inside a zone.
      if (applyCloakingZone(lat, lon)) return;

      publisher.handleFix(fix);
    };

    const handleError = (error: unknown) => {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? (error as { code?: unknown }).code
          : undefined;
      log.error("gps:watcher:callback:error", "error", {
        code,
        ownerKind: gpsOwnerRef.current?.kind ?? "unknown",
        isAppActive: isAppActiveRef.current,
      });
      // Native/Web: location was denied. Toast once per session, but do not let
      // passive foreground GPS consume the native settings handoff for Live.
      if (code === "NOT_AUTHORIZED" || code === 1) {
        if (!locationDeniedPromptedRef.current) {
          locationDeniedPromptedRef.current = true;
          showToast("Location access is off for TripCast. You can enable it in your device settings.");
        }
        if (
          isLocationSharingRef.current &&
          isNativeLocationAvailable() &&
          !locationDeniedSettingsOpenedRef.current
        ) {
          locationDeniedSettingsOpenedRef.current = true;
          openNativeLocationSettings();
        }
      }
      if (!liveTrailEnabledRef.current) return;
      log.logGps("gps:permission:result", { result: "denied", code });
    };

    let cleanup: () => void = () => {};

    if (isLocationSharing && isNativeLocationAvailable()) {
      log.logGps("gps:watcher:start", {
        kind: "native",
        reason: "live-pill",
        liveSharing: true,
        liveTrail: liveTrailEnabledRef.current,
        movementDetect: movementPrefsRef.current?.movementDetectionEnabled ?? false,
        isAppActive: isAppActiveRef.current,
      });
      gpsOwnerRef.current = { kind: "native", reason: "live-pill", startedAt: Date.now() };
      const stop = startNativeLocationWatch(
        (fix) => handleFix(fixFromNative(fix, publisher.tagsRef.current)),
        handleError,
        adaptiveGpsEnabled,
        fixOverlayEnabled,
      );
      onGpsWatcherReadyRef.current?.();
      cleanup = () => {
        if (gpsOwnerRef.current?.kind === "native") {
          log.logGps("gps:watcher:stop", {
            kind: "native",
            reason: "live-pill",
            trigger: "effect-cleanup",
          });
        }
        gpsOwnerRef.current = null;
        stop();
      };
    } else if (navigator.geolocation && browserWatcherEnabled) {
      // Foreground-only fallback. Skipped while backgrounded so the WKWebView
      // geolocation cannot keep CLLocationManager alive after the user swiped
      // home with the LIVE pill off (the reported leak).
      log.logGps("gps:watcher:start", {
        kind: "browser",
        reason: "map-foreground",
        liveSharing: false,
        liveTrail: liveTrailEnabledRef.current,
        movementDetect: movementPrefsRef.current?.movementDetectionEnabled ?? false,
        isAppActive: true,
      });
      gpsOwnerRef.current = { kind: "browser", reason: "map-foreground", startedAt: Date.now() };
      // Display-only GPS (LIVE off) has no distance filter, so the WebView can
      // deliver a fix every second. The gate skips only the display work (debug log,
      // setLivePosition and what follows from it). A rejected fix still updates the raw
      // latest position and the cloaking-zone membership. The gate lives in this effect
      // run, so a watcher restart resets it.
      const fixGate = createBrowserFixGate();
      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!isLocationSharingRef.current) {
            const rawLat = pos.coords.latitude;
            const rawLon = pos.coords.longitude;
            const rawAccuracy = pos.coords.accuracy ?? undefined;
            const rawFix = fixFromBrowserPosition(pos, "browser-watch", publisher.tagsRef.current);
            // Every valid fix, shown or not, updates the raw latest position and the zone membership.
            const insideBefore = insideCloakingZoneRef.current;
            if (!gpsSuppressedRef.current) {
              livePositionRef.current = rawFix;
              applyCloakingZone(rawLat, rawLon);
            }
            // A zone crossing changes what the map shows, so that fix is shown too.
            const { accept, report } = fixGate.check(
              { lat: rawLat, lon: rawLon, accuracy: rawAccuracy },
              Date.now(),
              insideCloakingZoneRef.current !== insideBefore,
            );
            if (report) log.logGps("gps:browser:callback:coalesced", report);
            if (!accept) return;
          }
          log.logGps("gps:browser:callback:received", {
            hasAccuracy: typeof pos.coords.accuracy === "number",
            hasSpeed: typeof pos.coords.speed === "number" && pos.coords.speed >= 0,
          });
          handleFix(fixFromBrowserPosition(pos, "browser-watch", publisher.tagsRef.current));
        },
        handleError,
        { enableHighAccuracy: true },
      );
      browserLocationWatchRef.current = watchId;
      cleanup = () => {
        if (gpsOwnerRef.current?.kind === "browser") {
          log.logGps("gps:watcher:stop", {
            kind: "browser",
            reason: "map-foreground",
            trigger: "effect-cleanup",
          });
        }
        gpsOwnerRef.current = null;
        navigator.geolocation.clearWatch(watchId);
        if (browserLocationWatchRef.current === watchId) {
          browserLocationWatchRef.current = null;
        }
      };
    }

    gpsCleanupRef.current = cleanup;

    // Native only: if LIVE is on but no fix has landed in a while, the plugin
    // may have silently stalled (iOS background-task timeout, system location
    // throttling). Try a one-shot getCurrentPosition poke — it bypasses the
    // distanceFilter, so it succeeds even when the user is standing still. Only
    // if the poke itself fails do we surface the stale banner.
    const STALE_AFTER_MS = 20 * 60_000;
    const staleInterval = setInterval(() => {
      if (!isNativeLocationAvailable()) return;
      if (nativeTrackingModeRef.current === "power-saving") return;
      const last = lastLocationFixAtRef.current;
      if (last !== null && Date.now() - last > STALE_AFTER_MS) {
        const staleForMs = Date.now() - last;
        log.logGps("gps:stale-probe:request", {
          staleForMs,
          ownerKind: gpsOwnerRef.current?.kind ?? "unknown",
          isAppActive: isAppActiveRef.current,
        }, "warn");
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            log.logGps("gps:stale-probe:ack", {
              staleForMs,
              hasAccuracy: typeof pos.coords.accuracy === "number",
            });
            handleFix(fixFromBrowserPosition(pos, "stale-probe", publisher.tagsRef.current));
          },
          (error) => {
            setLocationStale(true);
            log.error("gps:stale-probe:failure", "error", {
              staleForMs,
              code: error.code,
            });
          },
          { timeout: 10000 },
        );
      }
    }, 60_000);

    // Debug-only densifier: while the GPS Fix Overlay is on and we're actively
    // recording, poll a fresh fix on a short cadence and route it through the same
    // handleFix path as the live watcher. getCurrentPosition bypasses the native
    // 50m distanceFilter, so the sampler finally sees the close-spaced fixes it
    // would otherwise never get — repeated near-identical fixes while stationary
    // get rejected (red dots), movement past 50m emits (green). Platform-agnostic
    // (native, browser, DevTools-simulated location). No-op unless the overlay is
    // on, so it costs nothing in normal use.
    const fixOverlayDebugInterval = setInterval(() => {
      if (
        !fixOverlayEnabledRef.current ||
        !isLocationSharingRef.current ||
        !liveTrailEnabledRef.current ||
        !liveTrailCanRecordRef.current
      ) {
        return;
      }
      if (isAdaptiveNativeTrackingActive()) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => handleFix(fixFromBrowserPosition(pos, "overlay-probe", publisher.tagsRef.current)),
        (error) => {
          log.error("gps:overlay-probe:failure", "error", {
            code: error.code,
          });
        },
        { enableHighAccuracy: true, maximumAge: 0 },
      );
    }, FIX_OVERLAY_DEBUG_POLL_MS);

    return () => {
      cleanup();
      if (gpsCleanupRef.current === cleanup) {
        gpsCleanupRef.current = null;
      }
      clearInterval(staleInterval);
      clearInterval(fixOverlayDebugInterval);
    };
  // publisher.handleFix only uses refs plus stable mutation inputs. We depend on
  // `browserWatcherEnabled` (derived below) rather than `isAppActive` so
  // visibility changes do NOT tear down the native watcher while LIVE is on
  // — Travelers backgrounding with LIVE on must keep streaming fixes to
  // Followers without a gap.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adaptiveGpsEnabled, fixOverlayEnabled, gpsSuppressed, isLocationSharing, browserWatcherEnabled, role, token, log]);

  // Cleanup toast timeout on unmount
  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current !== null) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (locationResetNonce === 0) return;
    stopLocationSharing();
  // stopLocationSharing only touches refs + stable mutation handles; its
  // identity changes per render but its behavior is closure-stable here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationResetNonce]);

  // Force-stop whatever watcher is currently active, regardless of which
  // useEffect started it. Synchronous so pagehide / sign-out can guarantee
  // teardown before the JS context goes away. Logs name the trigger so the
  // user can read the debug log and immediately see WHO stopped GPS.
  function forceStopAllWatchers(
    trigger: "appstate-background" | "pagehide" | "sign-out" | "developer-kill",
  ) {
    const owner = gpsOwnerRef.current;
    const fn = gpsCleanupRef.current;
    if (owner) {
      log.logGps("gps:watcher:stop", {
        kind: owner.kind,
        reason: owner.reason,
        trigger,
      });
    }
    gpsOwnerRef.current = null;
    gpsCleanupRef.current = null;
    if (fn) fn();
    // Defensive: clear any stray browser watch that lost track of its closure.
    const stray = browserLocationWatchRef.current;
    if (stray !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(stray);
      browserLocationWatchRef.current = null;
    }
  }

  useEffect(() => {
    if (gpsSuppressedUntil === null) {
      handledGpsKillDeadlineRef.current = null;
      return;
    }
    if (handledGpsKillDeadlineRef.current === gpsSuppressedUntil) return;
    handledGpsKillDeadlineRef.current = gpsSuppressedUntil;
    setGpsKillStatus("stopping");
    setGpsKillSecondsRemaining(
      Math.max(0, Math.ceil((gpsSuppressedUntil - Date.now()) / 1000)),
    );
    log.logGps("gps:developer-kill:teardown-start", {
      liveSharing: isLocationSharingRef.current,
      nativeAvailable: isNativeLocationAvailable(),
      durationMs: Math.max(0, gpsSuppressedUntil - Date.now()),
      pendingSamples: "preserve",
    });
    forceStopAllWatchers("developer-kill");

    const nativeStop = isNativeLocationAvailable()
      ? stopNativeLocationTracking({ pendingSamples: "preserve" })
      : Promise.resolve();
    void nativeStop
      .then(() => {
        if (handledGpsKillDeadlineRef.current !== gpsSuppressedUntil) return;
        setGpsKillStatus("stopped");
        log.logGps("gps:developer-kill:teardown-acknowledged", {
          liveSharing: isLocationSharingRef.current,
          nativeAvailable: isNativeLocationAvailable(),
          pendingSamples: "preserve",
        });
      })
      .catch((error) => {
        if (handledGpsKillDeadlineRef.current !== gpsSuppressedUntil) return;
        setGpsKillStatus("unconfirmed");
        log.logGps("gps:developer-kill:teardown-failure", {
          liveSharing: isLocationSharingRef.current,
          nativeAvailable: isNativeLocationAvailable(),
          errorType: error instanceof Error ? error.name : typeof error,
        }, "error");
      });
  // forceStopAllWatchers reads refs only and is intentionally synchronous.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsSuppressedUntil, log]);

  useEffect(() => {
    if (gpsSuppressedUntil === null) return;
    const updateCountdown = () => {
      setGpsKillSecondsRemaining(
        Math.max(0, Math.ceil((gpsSuppressedUntil - Date.now()) / 1000)),
      );
    };
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [gpsSuppressedUntil]);

  // Visibilitychange is the WKWebView signal for "iOS suspended/resumed the
  // app" (swipe home, app switcher). On Capacitor it fires reliably without
  // adding @capacitor/app. When the app is hidden AND the LIVE pill is off,
  // tear down the browser fallback so it cannot keep CLLocationManager alive
  // through the iOS `UIBackgroundModes: location` entitlement. LIVE on is the
  // only permitted background-GPS owner.
  useEffect(() => {
    if (role !== "traveler") return;
    if (typeof document === "undefined") return;

    function handleVisibilityChange() {
      const nextActive = document.visibilityState !== "hidden";
      isAppActiveRef.current = nextActive;
      setIsAppActive(nextActive);
      log.logGps("gps:visibility:change", {
        isActive: nextActive,
        owner: gpsOwnerRef.current?.kind ?? "none",
        reason: gpsOwnerRef.current?.reason ?? null,
        liveSharing: isLocationSharingRef.current,
        liveTrail: liveTrailEnabledRef.current,
        movementDetect: movementPrefsRef.current?.movementDetectionEnabled ?? false,
      });
      if (gpsSuppressedRef.current) {
        forceStopAllWatchers("developer-kill");
        return;
      }
      if (nextActive) {
        if (
          !isLocationSharingRef.current &&
          readLiveSnooze() === null &&
          !nativeOffReconciledRef.current &&
          isAdaptiveLocationAvailable()
        ) {
          nativeOffReconciledRef.current = true;
          void stopNativeLocationTracking({ pendingSamples: "preserve" }).catch((error) => {
            nativeOffReconciledRef.current = false;
            log.error("gps:adaptive:off-reconcile-failure", "error", {
              errorType: error instanceof Error ? error.name : typeof error,
              trigger: "foreground",
            });
          });
        }
        if (
          isLocationSharingRef.current &&
          adaptiveGpsEnabled &&
          isAdaptiveLocationAvailable()
        ) {
          foregroundNativeLocationTracking();
        }
        // Re-engage follow if an accidental pan dropped it right before the
        // swipe-away backgrounded us (see FOLLOW_RESTORE_GRACE_MS).
        if (restoreFollowOnResumeRef.current) {
          restoreFollowOnResumeRef.current = false;
          const loc = livePositionRef.current;
          // Never onto a trip opened privately: the follow camera belongs to the shared trip.
          if (showsLiveTravelerRef.current) {
            if (loc) startFollowingTraveler(loc);
            else setIsFollowing(true);
          }
        }
        return; // foregrounded: watcher effect re-runs via dep
      }
      // Backgrounding: if follow was dropped by a pan/zoom moments ago, treat it
      // as the accidental graze of a swipe-away and restore on resume.
      if (Date.now() - lastGestureUnfollowAtRef.current < FOLLOW_RESTORE_GRACE_MS) {
        restoreFollowOnResumeRef.current = true;
      }
      if (isLocationSharingRef.current) return; // LIVE on: keep streaming
      forceStopAllWatchers("appstate-background");
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  // forceStopAllWatchers reads refs only; safe to omit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adaptiveGpsEnabled, role, log]);

  useEffect(() => {
    if (role !== "traveler") return;

    function handlePageHide() {
      if (
        isLocationSharingRef.current &&
        adaptiveGpsEnabled &&
        isAdaptiveLocationAvailable()
      ) {
        log.logGps("gps:pagehide:adaptive-detach", {
          liveSharing: true,
        });
        return;
      }
      // Tear down the watcher before the WebView disappears. iOS's
      // appstate-background path also covers this, but pagehide is the
      // PWA/Safari path and must work without Capacitor.
      log.logGps("gps:pagehide:cleanup", {
        owner: gpsOwnerRef.current?.kind ?? "none",
        liveSharing: isLocationSharingRef.current,
      });
      forceStopAllWatchers("pagehide");
      if (!isLocationSharingRef.current) return;
      stopTravelerLocationSharing({ token }).catch(() => {});
    }

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  // forceStopAllWatchers reads refs only; safe to omit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adaptiveGpsEnabled, role, stopTravelerLocationSharing, token]);

  // Runs on a trip-data reset (the nonce) and on a change of viewed trip between two known trips (another trip opened
  // privately, Return to current, the shared trip changed elsewhere, a Follower's trip switched). A view change clears
  // only what the map shows of the old trip: never the GPS sampler, live sharing or anything the publisher reads, and
  // not the old trip's own cache or resume point (they are keyed by trip). The camera then moves to the new trip once.
  const tripResetRef = useRef<{ nonce: number; tripId: string | null }>({ nonce: 0, tripId: viewingTripId });
  useEffect(() => {
    const previous = tripResetRef.current;
    const dataReset = tripDataResetNonce !== 0 && tripDataResetNonce !== previous.nonce;
    const viewChanged = viewingTripId !== null && previous.tripId !== null && viewingTripId !== previous.tripId;
    tripResetRef.current = { nonce: tripDataResetNonce, tripId: viewingTripId ?? previous.tripId };
    if (!dataReset && !viewChanged) return;
    if (viewChanged) {
      // A credits replay open across the change restarts for the new trip (its effect cancelled the old one).
      finaleReplayStartedRef.current = false;
      setIsDeleteConfirmOpen(false);
      setContextMenu(null);
      setPendingOpenMissionId(null);
      setPendingOpenMysteryMissionId(null);
      setPendingOpenVoteId(null);
      setIsReplayStartSheetOpen(false);
      setIsReplaySettingsSheetOpen(false);
      setReplayStartError(null);
      setReplaySource(null);
      didInitialCenterRef.current = true;
      pendingTripCameraRef.current = viewingTripId;
    }
    if (dataReset) {
      localTrailSnapshotRef.current = null;
      setLocalTrailPoints([]);
      routeRecordRef.current = null;
      setRouteRecord(null);
      void liveTrailCache.clear();
    }
    setIsVotePanelOpen(false);
    stopFollowing();
    setVoteMapOverlay(null);
    setVoteOptionNumberById(null);
    setCoordinatePickMode(null);
    coordinatePickModeRef.current = null;
    setPickCenter(null);
    setIsJournalOpen(false);
    setIsAchievementsOpen(false);
    setSelectedStoryDetail(null);
    snappedReplayEventRef.current = null;
    setReplayActive(false);
    setReplayPlayheadIndex(null);
    setReplayPaused(false);
    setCurrentOverlayPin(null);
    setReplayWindow(null);
    setIsReplaySpeedSheetOpen(false);
    setIsReplayDateSheetOpen(false);
    if (dataReset) {
      clearReplayResume(token);
      publisher.resetSampler();
    }
  // publisher.resetSampler only touches a ref.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveTrailCache, tripDataResetNonce, stopFollowing, token, viewingTripId]);

  // Opening the item of an agent write (toast or activity list). It is looked up first; for another trip the view then
  // switches on this device only, and the item opens once that trip is viewed. Keep the second effect below the view
  // reset above: in the commit that changes the view, the reset must run first.
  const latestAgentItemRef = useRef<AgentOpenRequest | null>(null);
  const [agentOpen, setAgentOpen] = useState<
    { write: AgentOpenRequest; tripId: string | null; story: JournalEvent | null; at: { lat?: number; lon?: number } | null } | null
  >(null);
  // A followed current activity only highlights the status card, for the trip it is on.
  const [highlightedActivity, setHighlightedActivity] = useState<{ tripId: string | null } | null>(null);

  async function lookUpAgentItem(write: AgentOpenRequest) {
    // No viewed trip (multi-trip off): ask untagged, as every other read does.
    const tripId = viewingTripIdRef.current === null ? null : write.tripId;
    const trip = tripId ? { tripId } : {};
    let story: JournalEvent | null = null;
    let found = false;
    let at: { lat?: number; lon?: number } | null = null;
    try {
      if (write.tool === "create_mission") {
        at = await tripConvex.query(tripcastApi.missions.getMission, { token, missionId: write.resultId, ...trip });
        found = Boolean(at);
      } else if (write.tool === "add_story" || write.tool === "update_story" || write.tool === "focus_story") {
        story = await tripConvex.query(tripcastApi.journalEvents.getStoryEventByCheckpoint, { token, checkpointId: write.resultId, ...trip });
        at = story;
        found = Boolean(story);
      } else if (write.tool === "set_current_activity") {
        const activity = await tripConvex.query(tripcastApi.currentActivity.travelerGetCurrentActivity, { token, ...trip });
        at = activity;
        found = activity?._id === write.resultId;
      } else if (write.tool === "focus_map") {
        // Nothing to look up: the place came with the write.
        at = write.target ?? null;
        found = Boolean(at);
      } else {
        // `delete_story` and tools this version does not know have nothing to open.
        return;
      }
    } catch (error) {
      // A deleted trip rejects the lookup.
      log.error("agent:open-item:error", "query", { message: error instanceof Error ? error.message : String(error) });
    }
    // A later tap wins.
    if (latestAgentItemRef.current !== write) return;
    // A followed item is dropped if the Traveler touched anything or became busy meanwhile.
    if (write.follow && (!write.follow.isCurrent() || isBusyFor(write))) return;
    if (!found) {
      // Following is unasked, so it stays quiet.
      if (!write.follow) showToast("That item no longer exists.");
      return;
    }
    if (tripId && tripId !== viewingTripIdRef.current) {
      if (tripId === currentTrip?.tripId) returnToCurrent();
      else openPrivately({ tripId, title: write.tripTitle ?? "" });
    }
    setAgentOpen({ write, tripId, story, at });
  }

  useEffect(() => {
    if (!agentItem) return;
    latestAgentItemRef.current = agentItem;
    onAgentItemTaken?.();
    void lookUpAgentItem(agentItem);
  // Runs once per request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentItem]);

  useEffect(() => {
    if (!agentOpen || (agentOpen.tripId && agentOpen.tripId !== viewingTripId)) return;
    const { write, story, at } = agentOpen;
    setAgentOpen(null);
    // Checked again: a trip switch may have come between.
    if (write.follow && (!write.follow.isCurrent() || isBusyFor(write))) return;
    // A map move opens nothing, so there is nothing for the Traveler to own.
    if (write.tool !== "focus_map") write.follow?.claim();
    setHighlightedActivity(null);
    const located = at?.lat !== undefined && at.lon !== undefined ? { lat: at.lat, lon: at.lon } : null;
    // The followed item's own focus wins over the new trip's camera fit.
    if (write.follow && located) pendingTripCameraRef.current = null;
    const source = { source: "agent-write", sourceLabel: "AI agent write" };
    setFanOpen(false);
    setSelectedStoryDetail(null);
    setStoryOpenedFromJournal(false);
    setIsTravelerStateOpen(false);
    setIsMessagingOpen(false);
    if (write.tool === "create_mission") {
      handleNavigateToMissionDetail(write.resultId, source);
      if (write.follow && located) {
        focusCoordinate(located, { trigger: "agent-follow:mission", sheetSelector: "[data-role='missions-sheet']" });
      }
      return;
    }
    if (write.tool !== "focus_map") music.sfx("page");
    setIsMissionsPanelOpen(false);
    setIsJournalOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    if (write.tool === "focus_map") {
      // A request to look at a place: the read-only Story was closed above; nothing else opens.
      const map = mapRef.current;
      if (located && map && !mapServiceUnavailableRef.current) {
        stopFollowing();
        activeFocusRef.current = null;
        pendingFocusRef.current = null;
        focusAdjustArmRef.current = null;
        // The agent's zoom is exact (the backend keeps it inside this map's range); with none the zoom stays.
        map.easeTo({
          center: [located.lon, located.lat],
          zoom: write.target?.zoom ?? map.getZoom(),
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          duration: 700,
        });
      }
      return;
    }
    if (story) {
      setStoryDebugSource(source);
      setSelectedStoryDetail({ eventId: story._id, checkpointId: story.checkpointId, fallbackEvent: story });
    } else if (write.follow) {
      setHighlightedActivity({ tripId: viewingTripId });
      if (located) focusCoordinate(located, { trigger: "agent-follow:activity", sheetSelector: null });
    } else {
      setStateDebugSource(source);
      setIsTravelerStateOpen(true);
    }
  // Runs when the request or the viewed trip changes; the rest are setters and per-render helpers.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentOpen, viewingTripId]);

  // After a view change (armed above, so this runs after it in the same commit): fit the new trip's located pins once,
  // without animation (the trip pane closing can resize the container in the same commit) and from zero padding
  // (camera padding is sticky). With no located pins the camera stays. A user pan or zoom first cancels it.
  useEffect(() => {
    if (pendingTripCameraRef.current === null || !mapInstance || rawCheckpoints === undefined) return;
    pendingTripCameraRef.current = null;
    let minLat = Number.POSITIVE_INFINITY;
    let maxLat = Number.NEGATIVE_INFINITY;
    let minLon = Number.POSITIVE_INFINITY;
    let maxLon = Number.NEGATIVE_INFINITY;
    for (const checkpoint of rawCheckpoints) {
      if (!isFiniteRouteCoordinate(checkpoint)) continue;
      minLat = Math.min(minLat, checkpoint.lat);
      maxLat = Math.max(maxLat, checkpoint.lat);
      minLon = Math.min(minLon, checkpoint.lon);
      maxLon = Math.max(maxLon, checkpoint.lon);
    }
    if (!Number.isFinite(minLat) || mapServiceUnavailableRef.current) return;
    mapInstance.jumpTo({ padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    mapInstance.fitBounds([[minLon, minLat], [maxLon, maxLat]], {
      padding: readOccluderPadding(mapInstance, { topOccluderEl: cardsWrapperRef.current, sheetSelector: null }),
      maxZoom: 14,
      animate: false,
    });
  }, [mapInstance, rawCheckpoints, viewingTripId]);

  function stopLocationSharing(pendingSamples: "discard" | "preserve" = "discard") {
    clearLiveSnooze();
    setSnoozedUntil(null);
    // Symmetric to the start-side forced emit: a closing breadcrumb at the shown
    // position, so the trail's tail reflects where the user actually stopped sharing.
    publisher.stop(displayedFix);
    isLocationSharingRef.current = false;
    nativeOffReconciledRef.current = true;
    setLiveSharingEnabled(false);
    void stopNativeLocationTracking({ pendingSamples }).catch((error) => {
      nativeOffReconciledRef.current = false;
      log.error("gps:adaptive:stop-unacknowledged", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
    });
    if (pendingSamples === "discard") {
      localTrailSnapshotRef.current = null;
      setLocalTrailPoints([]);
      // Native drops the discarded points from the record too; the next snapshot reads it whole.
      routeRecordRef.current = null;
      setRouteRecord(null);
    }
    stopFollowing();
    stopTravelerLocationSharing({ token }).catch(() => {});
  }

  function resumeLocationSharing(trigger: "manual" | "snooze-expired") {
    if (insideCloakingZoneRef.current) {
      clearLiveSnooze();
      setSnoozedUntil(null);
      nativeOffReconciledRef.current = true;
      void stopNativeLocationTracking({ pendingSamples: "preserve" });
      showToast("Live remains paused because you are currently in a cloaked zone.");
      return;
    }
    clearLiveSnooze();
    setSnoozedUntil(null);
    if (isAdaptiveLocationAvailable()) {
      foregroundNativeLocationTracking({ clearSnooze: true });
    }
    isLocationSharingRef.current = true;
    nativeOffReconciledRef.current = false;
    setLiveSharingEnabled(true);
    // The raw latest fix, not the displayed one: with LIVE off the display can be behind it.
    const resumePosition = livePositionRef.current ?? displayedFix;
    if (resumePosition) {
      if (trigger === "manual") publisher.start(resumePosition);
      else publisher.resume(resumePosition);
    }
    log.logGps("gps:live:resumed", { trigger });
  }

  function handleSnoozeLocationSharing(until: number) {
    try {
      writeLiveSnooze(until);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Choose a valid resume time.");
      return;
    }
    setSnoozedUntil(until);
    isLocationSharingRef.current = false;
    nativeOffReconciledRef.current = true;
    setLiveSharingEnabled(false);
    stopFollowing();
    stopTravelerLocationSharing({ token }).catch(() => {});
    void snoozeNativeLocationTracking(until)
      .then((notificationsAllowed) => {
        if (notificationsAllowed === false) {
          showToast("Notifications are off. Reopen TripCast to resume Live after the snooze.");
        }
      })
      .catch((error) => {
        log.error("gps:adaptive:snooze-unacknowledged", "error", {
          errorType: error instanceof Error ? error.name : typeof error,
        });
      });
  }

  function handleCancelLocationSnooze() {
    clearLiveSnooze();
    setSnoozedUntil(null);
    isLocationSharingRef.current = false;
    nativeOffReconciledRef.current = true;
    setLiveSharingEnabled(false);
    if (isAdaptiveLocationAvailable()) {
      foregroundNativeLocationTracking({ clearSnooze: true });
    }
    log.logGps("gps:live:snooze-cancelled");
  }

  function handleNavigateToMessageItem(type: string, id: string) {
    music.sfx("page");
    setIsMessagingOpen(false);
    if (type === "mission") {
      handleNavigateToMissionDetail(id);
    } else if (type === "checkpoint") {
      const event = journalEvents.find((e) => e.checkpointId === id);
      if (event) {
        setSelectedStoryDetail({
          eventId: event._id,
          checkpointId: event.checkpointId,
          fallbackEvent: event,
        });
      }
    } else if (type === "route_vote") {
      handleNavigateToVote(id);
    } else if (type === "transaction") {
      openFunds({ source: "message:link", sourceLabel: "Message Link" });
    }
  }

  /**
   * Going live with multi-trip enabled (07-going-live.md steps 1-2): only from the shared current trip, and only once
   * it is in progress. True when the start is held back (gate notice or confirmation shown). Stopping is never gated.
   */
  function holdLiveStart(): boolean {
    if (!multiTripEnabled || !currentTrip) return false;
    if (viewingMode === "private") {
      setLiveStartGate("private");
      return true;
    }
    if (currentTrip.lifecycle === "completed") {
      setLiveStartGate("completed");
      return true;
    }
    if (currentTrip.lifecycle === "planned") {
      setIsStartTripLiveOpen(true);
      return true;
    }
    return false;
  }

  async function handleStartTripAndGoLive() {
    if (!currentTrip) return;
    const trip = currentTrip;
    try {
      await setTripLifecycle({ token, tripId: trip.tripId, lifecycle: "in_progress" });
    } catch (error) {
      log.error("gps:live:start-trip-failure", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
      showToast(`Couldn't start ${trip.title}. Try again.`);
      return;
    }
    resumeLocationSharing("manual");
  }

  /** Reopens the completed shared current trip named in the confirmation. Sharing does not start by itself. */
  async function handleReopenTrip() {
    const trip = reopenTarget;
    setReopenTarget(null);
    if (!trip) return;
    try {
      await reopenTrip({ token, tripId: trip.tripId });
    } catch (error) {
      log.error("gps:live:reopen-trip-failure", "error", {
        errorType: error instanceof Error ? error.name : typeof error,
      });
      showToast(`Couldn't reopen ${trip.title}. Try again.`);
      return;
    }
    setLiveStartGate(null);
    showToast(`${trip.title} reopened. Tap Live to go live.`);
  }

  function handleToggleLocationSharing() {
    music.sfx("tap");
    if (snoozedUntil !== null) {
      if (holdLiveStart()) return;
      resumeLocationSharing("manual");
      return;
    }
    if (isLocationSharing) {
      if (
        isAdaptiveLocationAvailable() &&
        nativePublishingState.breadcrumbQueueDepth > 0
      ) {
        if (
          nativePublishingState.phase === "offline" ||
          nativePublishingState.phase === "retrying" ||
          nativePublishingState.phase === "storage-error" ||
          nativePublishingState.phase === "paused" ||
          nativePublishingState.phase === "sign-in-expired"
        ) {
          setIsPauseWithBreadcrumbsOpen(true);
          return;
        }
        log.logGps("gps:native-publish:healthy-stop-drain", {
          queueDepth: nativePublishingState.queueDepth,
          breadcrumbQueueDepth: nativePublishingState.breadcrumbQueueDepth,
          publishingPhase: nativePublishingState.phase,
        });
        stopLocationSharing("preserve");
        return;
      }
      stopLocationSharing("discard");
    } else {
      if (holdLiveStart()) return;
      if (liveTrailEnabledRef.current) {
        liveTrailPermissionLoggedRef.current = false;
        log.logGps("gps:permission:request", {
          available: Boolean(navigator.geolocation),
        });
      }
      resumeLocationSharing("manual");
    }
  }

  function handleStartReplay() {
    stopFollowing();
    if (!canAttemptReplay) {
      log.logInteraction("replay:start:boundary", { reason: "path-hidden" });
      showToast("Trip path is hidden.");
      return;
    }
    music.sfx("page");
    setReplayStartError(null);
    setIsReplayStartSheetOpen(true);
  }

  async function handleSelectReplaySource(mode: ReplaySourceMode | "continue") {
    setReplayStartError(null);
    if (mode === "custom") {
      setIsReplayStartSheetOpen(false);
      setIsReplaySettingsSheetOpen(false);
      setIsReplayDateSheetOpen(true);
      return;
    }
    setSelectedStoryDetail(null);
    setIsJournalOpen(false);
    setIsMessagingOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsVotePanelOpen(false);
    setIsTravelerStateOpen(false);
    setIsAchievementsOpen(false);
    setIsMissionsPanelOpen(false);
    setSelectedCloakingPin(null);
    setContextMenu(null);
    setStoryPrefill(null);
    snappedReplayEventRef.current = null;
    setIsReplaySettingsSheetOpen(false);
    const frozenEndAt = Date.now();
    const permittedStartAt = cutoffPreview.cutoffAt ?? undefined;
    let source: ReplaySource = { mode: mode === "recent" ? "recent" : "beginning", startAt: permittedStartAt, endAt: frozenEndAt };
    let resume: { eventId: string; occurredAt?: number; fallbackIndex: number } | undefined;
    // A start that finishes after a view change leaves the new trip's replay controls alone.
    const requestedTripId = viewingTripIdRef.current;
    try {
      if (mode === "continue") {
        const saved = readReplayResume(token, tripCacheKey);
        const legacy = readLegacyReplayResume(token, tripCacheKey);
        if (!legacy) return;
        const target = replayContent === "stories" ? (saved ? { eventId: saved.eventId, occurredAt: saved.occurredAt } : null) : await tripConvex.query(tripcastApi.journalEvents.resolveReplayResumeTarget, { token, eventId: legacy.eventId });
        if (saved) source = { ...saved.source, content: replayContent };
        if (target) {
          resume = { eventId: target.eventId, occurredAt: target.occurredAt, fallbackIndex: legacy.index };
        } else {
          resume = { eventId: legacy.eventId, fallbackIndex: legacy.index };
        }
      }
      const started = await startReplaySession(source, resume);
      if (viewingTripIdRef.current !== requestedTripId) return;
      if (started) setIsReplayStartSheetOpen(false);
      else setReplayStartError(replaySessionRef.current?.snapshot().error ?? "No replayable located activity was found for this source.");
      log.logInteraction(started ? "replay:start" : "replay:start:failed", { mode, speed: replaySpeed });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (viewingTripIdRef.current === requestedTripId) setReplayStartError(`Replay could not start: ${message}`);
      log.error("replay:start:error", "query", { mode, message });
      // The privately viewed trip is gone (deleted or no longer owned): the context returns to the current trip.
      const failedTripId = tripConvex.target?.tripId;
      if (failedTripId && tripErrorInfo(error).code === "trip_not_found") reportTripUnavailable?.(failedTripId);
    }
  }

  function handleReplayScrub(index: number) {
    const nextIndex = Math.min(replayEndIndex, Math.max(0, Math.round(index)));
    if (nextIndex !== replayPlayheadIndex) {
      setCurrentOverlayPin(null);
    }
    setReplayPlayheadIndex(nextIndex);
    // Touching the timeline implies the user wants to dwell on a specific pin —
    // auto-pause so they aren't fighting the auto-advance.
    setReplayPaused(true);
    log.logInteraction("replay:timeline:scrub", {
      index: nextIndex,
      progress: replayEndIndex === 0 ? 100 : Math.round((nextIndex / replayEndIndex) * 100),
    });
  }

  function handleReplaySpeedChange(speed: number) {
    // Snap to the nearest offered discrete speed so callers can't desync the HUD.
    const nextSpeed = REPLAY_SPEED_OPTIONS.reduce((closest, option) =>
      Math.abs(option - speed) < Math.abs(closest - speed) ? option : closest,
    );
    setReplaySpeed((currentSpeed) => {
      if (currentSpeed !== nextSpeed) {
        log.logInteraction("replay:speed-shift", {
          fromSpeed: currentSpeed,
          toSpeed: nextSpeed,
        });
      }
      return nextSpeed;
    });
    setIsReplaySpeedSheetOpen(false);
    if (replayActive) setIsReplaySettingsSheetOpen(true);
  }

  function loadReplayWindow(source: ReplaySource) {
    setReplayWindowLoads((loads) => loads + 1);
    void startReplaySession(source).finally(() => setReplayWindowLoads((loads) => loads - 1));
  }

  function handleApplyReplayWindow(startAt: number, endAt: number) {
    snappedReplayEventRef.current = null;
    setIsReplayDateSheetOpen(false);
    setIsReplaySettingsSheetOpen(false);
    loadReplayWindow({ mode: "custom", startAt: Math.max(startAt, cutoffPreview.cutoffAt ?? Number.NEGATIVE_INFINITY), endAt });
    log.logInteraction("replay:window:apply", {
      startAt,
      endAt,
      spanMs: endAt - startAt,
    });
  }

  function handleResetReplayWindow() {
    snappedReplayEventRef.current = null;
    setIsReplayDateSheetOpen(false);
    setIsReplaySettingsSheetOpen(false);
    loadReplayWindow({ mode: "beginning", startAt: cutoffPreview.cutoffAt ?? undefined, endAt: Date.now() });
    log.logInteraction("replay:window:reset");
  }

  function handleCloseReplay() {
    music.sfx("close");
    snappedReplayEventRef.current = null;
    setReplayActive(false);
    setReplayPlayheadIndex(null);
    setReplayPaused(false);
    setReplayBuffering(false);
    replayBufferStartedAtRef.current = null;
    setCurrentOverlayPin(null);
    setReplayWindow(null);
    setReplaySource(null);
    setIsReplaySpeedSheetOpen(false);
    setIsReplayDateSheetOpen(false);
    setIsReplayStartSheetOpen(false);
    setIsReplaySettingsSheetOpen(false);
    log.logInteraction("replay:close", { speed: replaySpeed });
  }

  function handleToggleReplayPause() {
    replayIntendedToPlayRef.current = replayPaused;
    setReplayPaused((prev) => {
      log.logInteraction(prev ? "replay:resume" : "replay:pause", {
        index: replayPlayheadIndex,
        speed: replaySpeed,
      });
      return !prev;
    });
  }

  function handleRestartReplay() {
    snappedReplayEventRef.current = null;
    setReplayPlayheadIndex(0);
    setReplayPaused(false);
    setCurrentOverlayPin(null);
    log.logInteraction("replay:restart", { speed: replaySpeed });
  }

  function handleRequestCoordinatePick(
    optionIndex: number,
    callback: (coord: { lat: number; lon: number }) => void,
    options?: CoordinatePickOptions,
  ) {
    log.logInteraction("coordinate:pick-mode:enter", {
      source: "route-vote",
      optionIndex,
      hasInitial: Boolean(options?.initialCoord),
    });
    music.sfx("page");
    const label = `Option ${optionIndex + 1} location`;
    const sheetSelector = "[data-role='route-votes-sheet']";
    const mode = { label, callback, sheetSelector, initialCoord: options?.initialCoord ?? null };
    coordinatePickModeRef.current = mode;
    setCoordinatePickMode(mode);
  }

  function disconnectSheetObserver() {
    sheetResizeObserverRef.current?.disconnect();
    sheetResizeObserverRef.current = null;
    if (sheetResizeDebounceRef.current) {
      clearTimeout(sheetResizeDebounceRef.current);
      sheetResizeDebounceRef.current = null;
    }
  }

  // Apply the active focus to the camera. Used both for the immediate move and
  // for the debounced re-apply once the sheet settles/resizes. Handles both a
  // "center a point" target and a "fit bounds" target with measured occluders.
  const applyActiveFocus = useCallback((reason: "initial" | "resize") => {
    const focus = activeFocusRef.current;
    const map = mapRef.current;
    if (!focus || !map) return;
    if (mapServiceUnavailableRef.current) {
      logMapEvent("map:camera:blocked", { trigger: focus.trigger });
      return;
    }
    // Sheet not mounted yet (fresh open) — skip; the ResizeObserver re-applies
    // once it appears. Do NOT clear here; close is owned by the no-sheet-open
    // effect, so clearing would drop a still-valid focus.
    if (focus.sheetSelector && !document.querySelector(focus.sheetSelector)) {
      return;
    }

    stopFollowing();

    if (focus.kind === "fit") {
      const padding = readOccluderPadding(map, {
        topOccluderEl: cardsWrapperRef.current,
        sheetSelector: focus.sheetSelector,
      });
      lastRecenterHeightRef.current = Math.max(0, padding.bottom - 24);
      log.logInteraction("map:camera:fitbounds", {
        trigger: focus.trigger,
        reason,
        sw: { lon: focus.bounds[0][0], lat: focus.bounds[0][1] },
        ne: { lon: focus.bounds[1][0], lat: focus.bounds[1][1] },
        padding,
      });
      pendingFocusRef.current = null;
      focusAdjustArmRef.current = null;
      map.fitBounds(focus.bounds, {
        padding,
        maxZoom: focus.maxZoom ?? 14,
        duration: focus.duration ?? 700,
      });
      return;
    }

    const geometry = readFocusGeometry(map, {
      topOccluderEl: cardsWrapperRef.current,
      sheetSelector: focus.sheetSelector,
      minZoom: focus.minZoom,
    });
    lastRecenterHeightRef.current = geometry.bottomOccluder?.h ?? 0;
    log.logMap("map:camera:focus", {
      trigger: focus.trigger,
      reason,
      lat: focus.coord.lat,
      lon: focus.coord.lon,
      viewport: geometry.viewport,
      topOccluder: geometry.topOccluder,
      bottomOccluder: geometry.bottomOccluder,
      band: geometry.band,
      target: geometry.target,
      anchor: geometry.anchor,
      padding: geometry.padding,
      zoom: geometry.zoom,
    });
    // Arm the settled-log (and teach window) for the resulting moveend.
    pendingFocusRef.current = {
      coord: focus.coord,
      trigger: focus.trigger,
      sheetSelector: focus.sheetSelector,
      minZoom: focus.minZoom,
      geometry,
    };
    focusAdjustArmRef.current = null;
    map.easeTo({
      center: [focus.coord.lon, focus.coord.lat],
      zoom: geometry.zoom,
      duration: focus.duration ?? 700,
      padding: geometry.padding,
    });
  }, [stopFollowing]);

  // Watch the active sheet so the pin recenters once it reaches final height
  // (animate-in) and whenever it changes size later (e.g. list <-> detail).
  const observeActiveSheet = useCallback((sheetSelector: string | null) => {
    disconnectSheetObserver();
    if (sheetSelector === null || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      const height = (document.querySelector(sheetSelector) as HTMLElement | null)?.offsetHeight ?? 0;
      // A collapsing sheet (animate-out on close) must never drive a recenter.
      if (height < SHEET_MIN_OPEN_PX) return;
      if (Math.abs(height - lastRecenterHeightRef.current) < SHEET_RESIZE_THRESHOLD_PX) return;
      // Debounce: collapse the burst of animate-in frames into one recenter.
      if (sheetResizeDebounceRef.current) clearTimeout(sheetResizeDebounceRef.current);
      sheetResizeDebounceRef.current = setTimeout(() => {
        sheetResizeDebounceRef.current = null;
        applyActiveFocus("resize");
      }, SHEET_RESIZE_DEBOUNCE_MS);
    });
    sheetResizeObserverRef.current = observer;

    // The element may not be mounted yet; poll a few frames for it to appear.
    const tryAttach = (attempt: number) => {
      if (sheetResizeObserverRef.current !== observer) return; // superseded
      const el = document.querySelector(sheetSelector);
      if (el) {
        observer.observe(el);
        return;
      }
      if (attempt < 30) requestAnimationFrame(() => tryAttach(attempt + 1));
    };
    tryAttach(0);
  }, [applyActiveFocus]);

  // Unified, measured focus: clamps the pin to the center of the visible band
  // between the status card and the active sheet, then logs the geometry so the
  // result is observable (see focusCoordinate.ts and docs/agents/debug-log.md).
  const focusCoordinate = useCallback(
    (
      coord: { lat: number; lon: number },
      opts: { trigger: string; sheetSelector: string | null; minZoom?: number; duration?: number },
    ) => {
      stopFollowing();
      activeFocusRef.current = { kind: "center", coord, ...opts };
      lastRecenterHeightRef.current = -1;
      applyActiveFocus("initial"); // move now with best-available measurement
      observeActiveSheet(opts.sheetSelector); // then correct as the sheet settles
    },
    [applyActiveFocus, observeActiveSheet, stopFollowing],
  );

  function handleNavigateToMission(coord: { lat: number; lon: number }) {
    focusCoordinate(coord, {
      trigger: "Mission:location-focus",
      sheetSelector: "[data-role='missions-sheet']",
    });
  }

  function handleNavigateToVote(voteId: string) {
    log.logInteraction("panel:navigate", { from: "Missions", to: "votes", voteId });
    music.sfx("page");
    setVotesDebugSource({ source: "missions:linked-vote", sourceLabel: "Missions -> Route Vote" });
    setIsMissionsPanelOpen(false);
    setIsVotePanelOpen(true);
    setIsJournalOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setPendingOpenVoteId(voteId);
  }

  function handleNavigateToMissionDetail(
    missionId: string,
    debugSource: DebugOpenSource = { source: "votes:linked-mission", sourceLabel: "Votes -> Mission" },
  ) {
    log.logInteraction("panel:navigate", { from: "votes", to: "Missions", missionId });
    music.sfx("page");
    setMissionsDebugSource(debugSource);
    setIsVotePanelOpen(false);
    setVoteMapOverlay(null);
    setVoteOptionNumberById(null);
    setIsMissionsPanelOpen(true);
    setIsJournalOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
    setPendingOpenDetailMissionId(missionId);
  }

  function handleNavigateToMysteryMissionDetail(mysteryMissionId: string) {
    log.logInteraction("panel:navigate", { from: "map", to: "Missions", mysteryMissionId });
    music.sfx("page");
    setMissionsDebugSource({ source: "map:mystery-pin", sourceLabel: "Mystery Pin -> Missions" });
    setIsVotePanelOpen(false);
    setVoteMapOverlay(null);
    setVoteOptionNumberById(null);
    setIsMissionsPanelOpen(true);
    setIsJournalOpen(false);
    setIsTravelFundsSheetOpen(false);
    setIsAchievementsOpen(false);
    setIsMessagingOpen(false);
    setPendingOpenMysteryMissionId(mysteryMissionId);
  }

  function handleMysterySignalAppeared(mission: { lat: number; lon: number }) {
    focusCoordinate(
      { lat: mission.lat, lon: mission.lon },
      {
        trigger: "mystery:signal-appeared",
        sheetSelector: null,
        minZoom: 14,
      },
    );
  }

  function handleOpenLinkedStory(event: JournalEvent) {
    log.logInteraction("panel:navigate", { from: "Missions", to: "story", eventId: event._id });
    music.sfx("page");
    setStoryDebugSource({ source: "missions:linked-story", sourceLabel: "Missions -> Story" });
    setSelectedStoryDetail({
      eventId: event._id,
      checkpointId: event.checkpointId,
      fallbackEvent: event,
    });
  }

  function handleOpenMissionFromStory(missionId: string) {
    log.logInteraction("panel:navigate", { from: "story", to: "Missions", missionId });
    setSelectedStoryDetail(null);
    handleNavigateToMissionDetail(missionId, { source: "story-detail:mission", sourceLabel: "Story detail -> Mission" });
  }

  const handleBreadcrumbCheckIn = useCallback(() => {
    if (!currentReplayPin || currentReplayPin.kind !== "breadcrumb") return;
    const coord = { lat: currentReplayPin.lat, lon: currentReplayPin.lon };
    music.sfx("tap");
    setCheckInDebugSource({ source: "replay_breadcrumb", sourceLabel: "Replay Breadcrumb -> Check In" });
    setSelectedCoordinate({
      ...coord,
      source: "replay_breadcrumb",
    });
    setStoryPrefill({
      happenedAt: currentReplayPin.occurredAt,
    });
    focusCoordinate(coord, {
      trigger: "replay:breadcrumb-check-in",
      sheetSelector: "[data-role='add-checkpoint-sheet']",
      minZoom: 13,
    });
  }, [currentReplayPin, music, focusCoordinate]);

  const handleDeleteBreadcrumb = useCallback(() => {
    if (!currentReplayPin || currentReplayPin.kind !== "breadcrumb" || !currentReplayPin.eventId) return;

    const sampleId = currentReplayPin.eventId;
    const session = replaySessionRef.current;
    let previousState: ReplaySessionSnapshot | null = null;

    setDeletingBreadcrumbId(sampleId);
    setReplaySessionState((prev) => {
      previousState = prev;
      return {
        ...prev,
        breadcrumbs: prev.breadcrumbs.filter((sample) => sample._id !== sampleId),
        pins: prev.pins.filter((pin) => pin.eventId !== sampleId),
      };
    });

    const recordTripId = deleteBreadcrumb.target?.tripId ?? null;
    const sampledAt = currentReplayPin.occurredAt;
    const deletion = deleteBreadcrumb({ token, sampleIds: [sampleId] });
    // After success the phone's route record drops it too, or the live map draws it again (an older iOS build rejects,
    // ignored). A separate chain: its failure never rolls the Replay back.
    void deletion.then(() => clearNativeRouteRecord({ tripId: recordTripId, sampledAt: [sampledAt] })).catch(() => {});
    void deletion
      .then(() => {
        liveTrailCache.removeIds([sampleId]);
      })
      .catch((err) => {
        // Restore only into the replay it came from: after a view change it is another trip's state.
        if (previousState && replaySessionRef.current === session) setReplaySessionState(previousState);
        log.error("replay:delete-breadcrumb:error", "mutation", { message: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => {
        setDeletingBreadcrumbId((current) => (current === sampleId ? null : current));
      });

    music.sfx("close");
    log.logInteraction("replay:breadcrumb-delete", { sampleId });
  }, [currentReplayPin, deleteBreadcrumb, token, log, music, liveTrailCache]);

  function handleNavigateStoryDetail(direction: StoryNavigationDirection) {
    if (!storyNavigation) {
      log.logInteraction("story:navigate:boundary", { direction, reason: "navigation-unavailable" });
      return;
    }
    const targetIndex =
      direction === "previous" ? storyNavigation.currentIndex - 1 : storyNavigation.currentIndex + 1;
    const target = storyNavigation.events[targetIndex];
    if (!target) {
      log.logInteraction("story:navigate:boundary", {
        direction,
        currentIndex: storyNavigation.currentIndex,
        total: storyNavigation.total,
      });
      return;
    }
    log.logInteraction("story:navigate:index-shift", {
      direction,
      fromIndex: storyNavigation.currentIndex,
      toIndex: targetIndex,
      total: storyNavigation.total,
      fromEventId: selectedStoryEvent?._id,
      toEventId: target._id,
    });
    music.sfx("page");
    setStoryDebugSource({
      source: `story-detail:${direction}`,
      sourceLabel: direction === "previous" ? "Story detail -> Previous" : "Story detail -> Next",
    });
    setSelectedStoryDetail({
      eventId: target._id,
      checkpointId: target.checkpointId,
      fallbackEvent: target,
    });
  }

  function handleRequestMissionCoordinatePick(
    callback: (coord: { lat: number; lon: number }) => void,
    options?: CoordinatePickOptions,
  ) {
    log.logInteraction("coordinate:pick-mode:enter", {
      source: "Mission",
      hasInitial: Boolean(options?.initialCoord),
    });
    music.sfx("page");
    const label = "Mission location";
    const sheetSelector = "[data-role='missions-sheet']";
    const mode = { label, callback, sheetSelector, initialCoord: options?.initialCoord ?? null };
    coordinatePickModeRef.current = mode;
    setCoordinatePickMode(mode);
  }

  function handleRequestStoryCoordinatePick(
    callback: (coord: { lat: number; lon: number }) => void,
    options?: CoordinatePickOptions,
  ) {
    log.logInteraction("coordinate:pick-mode:enter", {
      source: "Story",
      hasInitial: Boolean(options?.initialCoord),
    });
    music.sfx("page");
    const label = "Story location";
    const sheetSelector = "[data-role='journal-sheet']";
    const mode = { label, callback, sheetSelector, initialCoord: options?.initialCoord ?? null };
    coordinatePickModeRef.current = mode;
    setCoordinatePickMode(mode);
  }

  function handleVoteOverlayChange(
    overlay: RouteVoteMapOverlayType | null,
    optionNumberById?: Record<string, number> | null,
  ) {
    setVoteMapOverlay(overlay);
    setVoteOptionNumberById(optionNumberById ?? null);
  }

  // NOTE: the activity-complete-as-checkin flow (handleCompleteAsCheckIn +
  // handleCheckpointCreated + activityToComplete state) was removed when the
  // CurrentActivityCard came out with the legacy chrome. The Mission
  // Complete-as-Story flow below (Part 8) replaces it for the mission case;
  // an explicit "complete this freeform activity as a Story" flow can be
  // re-added in a later pass if Current Activity expands beyond status entry.

  function handleCompleteAsStory(Mission: {
    _id: string;
    status?: string;
    source?: string;
    title?: string;
    description?: string;
    locationLabel?: string;
    lat?: number;
    lon?: number;
    /** The trip the mission detail was opened on (set by MissionDetailSheet with multi-trip on). */
    tripTarget?: TripTarget | null;
  }) {
    music.sfx("page");
    setCheckInDebugSource({ source: "missions:complete-as-story", sourceLabel: "Mission detail -> Complete as Story" });
    setIsMissionsPanelOpen(false);
    setStoryPrefill({
      missionId: Mission._id,
      completeMission: Mission.status === "in_progress",
      mysteryReveal: Mission.source === "mystery",
      title: Mission.title,
      note: Mission.description,
      locationLabel: Mission.locationLabel,
      // The completion goes to the mission's trip, even if the view changed after its detail opened.
      ...(Mission.tripTarget ? { trip: Mission.tripTarget } : {}),
    });
    // Remember which mission to land on if the Traveler backs out of the story
    // form — the MissionPanel re-opens directly on this detail view.
    setPendingOpenDetailMissionId(Mission._id);
    if (Mission.lat !== undefined && Mission.lon !== undefined) {
      setSelectedCoordinate({
        lat: Mission.lat,
        lon: Mission.lon,
        source: "current_activity",
      });
    } else {
      // Mission has no location yet — drop the Traveler into placement mode so
      // they can tap where the story actually happened.
      setIsPlacementMode(true);
      showToast("Tap the map where the mission wrapped up.");
    }
  }

  function handleBackFromStory() {
    music.sfx("page");
    // "← Back" inside AddCheckpointSheet's mission-completion mode: dismiss
    // the story form (clears prefill + coordinate), then re-open the missions
    // panel; MissionPanel reads `pendingOpenDetailMissionId` and lands on
    // the originating mission's detail view (the full four-button set).
    setStoryPrefill(null);
    setSelectedCoordinate(null);
    setIsPlacementMode(false);
    setMissionsDebugSource({ source: "story-form:back", sourceLabel: "Back button" });
    setIsMissionsPanelOpen(true);
  }

  function handleStoryCheckpointCreated(_id: string, prefill?: CheckpointPrefill) {
    setStoryPrefill(null);
    setPendingOpenDetailMissionId(null);
    if (prefill?.completeMission) {
      music.sfx("success");
      showToast(prefill.mysteryReveal ? "Mystery Mission revealed." : "Mission completed.", prefill.mysteryReveal ? "mystery" : "default");
    } else if (prefill?.missionId) {
      music.sfx("success");
      showToast("Story added to mission.");
    }
  }

  // Recovery path: fires the mission completion UX for saves that completed
  // after the in-memory callback was lost (e.g. app closed mid-upload).
  useEffect(() => {
    function onBgSaveComplete(e: Event) {
      const detail = (e as CustomEvent).detail as { wasRestoredFromIDB?: boolean; prefill?: CheckpointPrefill };
      if (!detail?.wasRestoredFromIDB) return;
      setStoryPrefill(null);
      setPendingOpenDetailMissionId(null);
      if (detail.prefill?.completeMission) {
        music.sfx("success");
        showToast(detail.prefill.mysteryReveal ? "Mystery Mission revealed." : "Mission completed.", detail.prefill.mysteryReveal ? "mystery" : "default");
      } else if (detail.prefill?.missionId) {
        music.sfx("success");
        showToast("Story added to mission.");
      }
    }
    window.addEventListener("tripcast:bg-save-complete", onBgSaveComplete);
    return () => window.removeEventListener("tripcast:bg-save-complete", onBgSaveComplete);
  }, [music, showToast]);

  function handleRetrySave(save: any) {
    // A save that carries its trip, or any save while multi-trip is on, is re-sent from the queue as it was made: its
    // trip, time, linked expenses and state fields are kept, and an older untagged save is placed by its own time
    // (never the trip on screen). A save that couldn't be placed is offered to the trip on screen only by the toast's
    // explicit "Save to <trip>" choice.
    if (save.tripId || multiTripEnabled) {
      void retrySave(save.id);
      return;
    }
    // Multi-trip off: as today, re-populate the form with the failed save's data
    setStoryPrefill({
      missionId: save.data.missionId,
      completeMission: save.data.missionId ? true : false, // heuristic
      title: save.data.title,
      note: save.data.note,
      locationLabel: save.data.locationLabel,
    });

    setSelectedCoordinate({
      lat: save.data.lat,
      lon: save.data.lon,
      source: save.data.source as any,
    });

    // Restore the image file if available
    if (save.imageBlob) {
      setPrefillImage({
        file: new File([save.imageBlob], "image.jpg", { type: save.imageType }),
        width: save.imageWidth,
        height: save.imageHeight,
        alreadyCompressed: save.imageAlreadyCompressed,
      });
    } else {
      setPrefillImage(undefined);
    }

    // Dismiss the failed save from the background queue so it doesn't show the toast anymore
    dismissSave(save.id);

    music.sfx("open");
  }


  function startFollowingTraveler(coordinate: { lat: number; lon: number }) {
    pendingFocusRef.current = null;
    focusAdjustArmRef.current = null;
    setIsFollowing(true);
    centerMapOnCoordinate(coordinate);
  }

  function handleHistoryLocationFocus(coordinate: { lat: number; lon: number }) {
    focusCoordinate(coordinate, {
      trigger: "journal:location-focus",
      sheetSelector: "[data-role='journal-sheet']",
    });
  }

  function handleStoryDetailLocationFocus(coordinate: { lat: number; lon: number }) {
    focusCoordinate(coordinate, {
      trigger: "story-detail:location-focus",
      sheetSelector: "[data-role='story-detail']",
    });
  }


  function handleCenterLocation() {
    music.sfx("tap");
    const currentLocation =
      role === "traveler"
        ? (showsLiveTraveler ? (livePositionRef.current ?? livePosition ?? storedTravelerLocation ?? null) : null)
        : followerTravelerLocation;

    if (currentLocation) {
      startFollowingTraveler(currentLocation);
      return;
    }

    stopFollowing();
    const lastCheckpoint = checkpoints[checkpoints.length - 1];
    if (lastCheckpoint?.lat !== undefined && lastCheckpoint.lon !== undefined) {
      centerMapOnCoordinate(lastCheckpoint as { lat: number; lon: number });
      return;
    }

    showToast("Traveler location is unknown.");
  }

  // Fit the route-vote points (origin + options) into the visible band. Joins
  // the focus machinery so padding is measured from the real sheet/card and the
  // fit re-applies once the sheet settles (and clears on close).
  function handleRequestFitMap(bounds: [[number, number], [number, number]] | null) {
    stopFollowing();
    if (!bounds || !isFiniteLngLatBounds(bounds)) {
      if (activeFocusRef.current?.kind === "fit") {
        activeFocusRef.current = null;
        disconnectSheetObserver();
      }
      return;
    }
    activeFocusRef.current = {
      kind: "fit",
      bounds,
      trigger: "route-vote",
      sheetSelector: "[data-role='route-votes-sheet']",
      maxZoom: 14,
    };
    lastRecenterHeightRef.current = -1;
    applyActiveFocus("initial");
    observeActiveSheet("[data-role='route-votes-sheet']");
  }

  const mapClassName = useMemo(
    () =>
      isPlacementMode || coordinatePickMode
        ? "h-full min-h-[420px] w-full cursor-crosshair"
        : "h-full min-h-[420px] w-full",
    [isPlacementMode, coordinatePickMode],
  );

  const isPickingCoordinate = coordinatePickMode !== null;
  const mapCooldownMinutesRemaining = mapCooldownUntil
    ? Math.max(1, Math.ceil((mapCooldownUntil - Date.now()) / 60_000))
    : null;
  const showMapErrorBanner = (isMapServiceUnavailable || mapStyleError !== null) && !mapErrorDismissed;
  // The config hint is diagnostic detail, so it is shown only to the Traveler
  // with debug logging enabled. Everyone else sees the generic banner.
  const showMapDiagnosticDetail = role === "traveler" && isEnabled();
  // Re-show the banner when the underlying failure changes, even if a prior
  // instance was dismissed.
  const mapErrorSignature = `${mapCooldownUntil ?? ""}|${mapStyleUrl ? "" : "noproxy"}|${mapStyleError?.status ?? ""}`;
  useEffect(() => {
    setMapErrorDismissed(false);
  }, [mapErrorSignature]);

  const latestCheckpoint = checkpoints.at(-1) ?? null;
  const latestCheckpointLat = latestCheckpoint?.lat;
  const latestCheckpointLon = latestCheckpoint?.lon;
  const routeVoteFallbackOrigin = useMemo(() => {
    if (role === "traveler" && showsLiveTraveler && isFiniteRouteCoordinate(livePosition)) {
      return livePosition;
    }
    if (
      typeof latestCheckpointLat === "number" &&
      Number.isFinite(latestCheckpointLat) &&
      typeof latestCheckpointLon === "number" &&
      Number.isFinite(latestCheckpointLon)
    ) {
      return { lat: latestCheckpointLat, lon: latestCheckpointLon };
    }
    return null;
  }, [latestCheckpointLat, latestCheckpointLon, livePosition, role, showsLiveTraveler]);

  // Prefetch only the images the user is likely to see next: the one currently
  // on screen, the one they just opened, and the next handful in replay. A full
  // "every checkpoint" pass would fan out N parallel Convex queries on mount.
  const imageIdsToPrefetch = useMemo(() => {
    const ids = new Set<string>();
    if (currentOverlayPin?.imageId) ids.add(currentOverlayPin.imageId);
    if (selectedStoryEvent?.imageId) ids.add(selectedStoryEvent.imageId);
    if (replayActive && replayPlayheadIndex !== null) {
      let found = 0;
      for (let i = replayPlayheadIndex + 1; i < replayPins.length && found < 3; i++) {
        const pin = replayPins[i];
        if (pin.kind === "checkpoint" && pin.imageId) {
          ids.add(pin.imageId);
          found++;
        }
      }
    }
    return Array.from(ids);
  }, [currentOverlayPin?.imageId, replayActive, replayPins, replayPlayheadIndex, selectedStoryEvent?.imageId]);

  useImagePrefetch(token, imageIdsToPrefetch, photoPreference?.original ? "replay-original" : "replay");
  // Record served sizes of the images this device fetches for the Developer
  // egress estimate (same set the prefetch warms).
  useEgressMeter(token, selectedStoryEvent?.imageId ? [selectedStoryEvent.imageId] : []);

  return (
    <section className="relative min-h-0 flex-1 overflow-hidden" aria-label="Checkpoint map">
      <DesktopMapFrame
        isDesktop={isDesktop}
        activeDockTab={activeDockTab}
        onDockSelect={handleDockSelect}
        onAdd={handleDockAdd}
        fanOpen={fanOpen}
        role={role}
        badges={{
          journal: unreadCount,
          missions: missionBadgeCount,
          votes: hasUnseenVote ? 1 : 0,
          votesPulsing: hasUnseenVote,
          messaging: visibleMessagingUnread,
          messagingPulsing: visibleMessagingUnread > 0,
        }}
        addLabel={role === "traveler" ? "Add" : `Propose ${TERMS.mission.toLowerCase()}`}
        showAdd={role === "traveler"}
        showAchievements
      >
      <div ref={mapContainerRef} className={mapClassName} />

      {/* Side-effect marker components */}
      <PreviewPinMarker
        map={mapInstance}
        coord={isPhotoRouletteOpen ? photoRouletteCoordinate : previewCoord}
      />
      <CheckpointMarkers
        map={mapInstance}
        checkpoints={checkpoints}
        onCheckpointClick={(checkpoint) => {
          if (isPlacementMode || coordinatePickMode) return;
          const requestedTripId = viewingTripIdRef.current;
          void tripConvex.query(tripcastApi.journalEvents.getStoryEventByCheckpoint, {
            token,
            checkpointId: checkpoint._id,
          }).then((event) => {
            // A late answer for a trip that is no longer viewed is dropped.
            if (!event || viewingTripIdRef.current !== requestedTripId) return;
            music.sfx("page");
            setStoryOpenedFromJournal(false);
            setStoryDebugSource({ source: "story-pin", sourceLabel: "Story Pin" });
            setSelectedStoryDetail({
              eventId: event._id,
              checkpointId: event.checkpointId,
              fallbackEvent: event,
            });
          }).catch((error) => {
            log.error("story-pin:load", "error", {
              errorType: error instanceof Error ? error.name : typeof error,
            });
          });
        }}
      />
      {replayActive && (
        <ReplayFocusMarker
          map={mapInstance}
          position={currentReplayPin && !currentReplayPin.locationless ? { lat: currentReplayPin.lat, lon: currentReplayPin.lon } : null}
          duration={
            currentReplayPin?.kind === "breadcrumb"
              ? (currentReplayPin.breakBefore ? 0 : replayTransitionMs(currentReplayPin, replayPins[(replayPlayheadIndex ?? 0) + 1], effectiveReplaySpeed, replayBeatMs))
              : 0
          }
        />
      )}
      <AnimatePresence mode="wait">
        {replayActive && currentOverlayPin && (
          <ReplayCheckpointOverlay
            key={currentOverlayPin.eventId}
            finale={finaleReplayActive}
            pin={currentOverlayPin}
            note={
              currentOverlayPin.eventId
                ? (replaySessionState.stories.find((e) => e._id === currentOverlayPin.eventId)
                  ?? journalEvents.find((e) => e._id === currentOverlayPin.eventId))?.body
                : undefined
            }
            onClick={() => {
              const event = replaySessionState.stories.find((e) => e._id === currentOverlayPin.eventId)
                ?? journalEvents.find((e) => e._id === currentOverlayPin.eventId);
              if (event) {
                setSelectedStoryDetail({
                  eventId: event._id,
                  checkpointId: event.checkpointId,
                  fallbackEvent: event,
                });
              }
            }}
            token={token}
            transitionScale={Math.max(
              0.25,
              Math.min(1, replayBeatMs("checkpoint", effectiveReplaySpeed) / REPLAY_CHECKPOINT_DWELL_MS),
            )}
          />
        )}
        {replayActive && replayPaused && role === "traveler" && currentReplayPin?.kind === "breadcrumb" && (
          <motion.div
            key="breadcrumb-actions"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute inset-x-0 bottom-[56%] z-[19] flex flex-col items-center gap-2 px-4"
          >
            <button
              type="button"
              onClick={handleBreadcrumbCheckIn}
              className="pointer-events-auto flex items-center gap-2 rounded-full bg-[var(--flag)] px-4 py-2 text-sm font-bold text-[var(--ink-on-brand)] shadow-[var(--shadow-card)] hover:scale-105 active:scale-95"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Check In
            </button>
            <button
              type="button"
              onClick={() => setIsDeleteConfirmOpen(true)}
              disabled={deletingBreadcrumbId === currentReplayPin.eventId}
              className="pointer-events-auto flex items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-[var(--shadow-card)] hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {deletingBreadcrumbId === currentReplayPin.eventId ? "Deleting…" : "Delete"}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AccuracyCircle
        map={mapInstance}
        position={
          role === "traveler"
            ? (showsLiveTraveler ? livePosition : null)
            : followerTravelerLocation
        }
        isVisible={role === "traveler" || (followerTravelerLocation?.isSharing ?? false)}
        color={
          role === "traveler"
            ? (isLocationSharing ? gpsPulseColor : "#102a43")
            : gpsPulseColor
        }
      />
      <TravelerLocationMarker
        map={mapInstance}
        isPulsing={
          role === "traveler" ? isLocationSharing : followerTravelerLocation !== null
        }
        position={
          role === "traveler"
            ? (showsLiveTraveler ? livePosition : null)
            : followerTravelerLocation
        }
        caption={
          role === "follower" && followerTravelerLocation?.parkedAt !== undefined
            ? `Parked since ${new Date(followerTravelerLocation.parkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
            : null
        }
      />
      <RouteVoteMapOverlay
        key={tripDataResetNonce}
        map={mapInstance}
        overlay={isVotePanelOpen && !isReplayWindowActive ? voteMapOverlay : null}
        fallbackOrigin={routeVoteFallbackOrigin}
        optionNumberById={voteOptionNumberById}
      />
      {/* Mystery missions are a live signal/reveal mechanic with no stable
          historical timestamp, so hide them entirely while a replay window is
          active (mirrors the route-vote overlay). */}
      {!isReplayWindowActive ? (
        <MysteryMissionMarkers
          map={mapInstance}
          token={token}
          debugShowAll={debugShowAllMysteryPins}
          onMysteryMissionClick={handleNavigateToMysteryMissionDetail}
          onMysterySignalAppeared={handleMysterySignalAppeared}
          onMysteryMissionReveal={() => {
            music.sfx("success");
            showToast("Mystery Mission revealed.", "mystery");
          }}
        />
      ) : null}
      <MissionMarkers
        map={mapInstance}
        token={token}
        role={role}
        windowStartAt={isReplayWindowActive ? replayWindow!.startAt : null}
        windowEndAt={isReplayWindowActive ? replayWindow!.endAt : null}
        onMissionClick={(id) => {
          music.sfx("open");
          setIsMissionsPanelOpen(true);
          setIsAchievementsOpen(false);
          setPendingOpenMissionId(id);
        }}
      />

      {/* Placement / coordinate pick banners */}
      <AnimatePresence>
        {isPlacementMode && (
          <motion.div
            key="placement-banner"
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            className="absolute left-1/2 top-[calc(1rem+env(safe-area-inset-top,0px))] z-[5] flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 rounded-md bg-[var(--bg-card)] px-3 py-2.5 text-[var(--ink-1)] shadow-lg"
          >
            <span className="text-sm">Tap the map to place a pin.</span>
            <button
              type="button"
              className="rounded bg-[var(--meter-track)] px-2.5 py-1 text-sm font-medium text-[var(--ink-1)]"
              onClick={() => { log.logInteraction("placement:cancel"); setIsPlacementMode(false); }}
            >
              Cancel
            </button>
          </motion.div>
        )}

        {coordinatePickMode && (
          <motion.div
            key="coordinate-pick-helper"
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            className="absolute left-1/2 top-[calc(1rem+env(safe-area-inset-top,0px))] z-[6] flex max-w-[calc(100%-24px)] -translate-x-1/2"
          >
            <MapPickerHelperBanner
              label={coordinatePickMode.label}
              lat={pickCenter?.lat ?? null}
              lon={pickCenter?.lon ?? null}
            />
          </motion.div>
        )}
        {coordinatePickMode && <MapPickerCrosshair key="coordinate-pick-crosshair" />}
        {coordinatePickMode && (
          <motion.div
            key="coordinate-pick-confirm"
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 16, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            className="absolute bottom-[88px] left-1/2 z-[21] -translate-x-1/2"
          >
            <MapPickerConfirmPanel
              onCancel={cancelCoordinatePick}
              onConfirm={confirmCoordinatePick}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key="map-toast"
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 16, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            role="status"
            data-fold-segment="toast-map"
            className={cn(
              "absolute bottom-[112px] left-1/2 z-[6] max-w-[calc(100%-24px)] -translate-x-1/2 rounded-md px-4 py-2 text-sm font-medium shadow-lg",
              toastVariant === "mystery"
                ? "border border-zinc-500/60 bg-zinc-950 text-zinc-100"
                : "bg-[var(--bg-card)] text-[var(--ink-1)]",
            )}
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {replayActive && replayPlayheadIndex !== null ? (
          <TripReplayHud
            playheadIndex={replayPlayheadIndex}
            endIndex={replayEndIndex}
            currentPinKind={replayPlayheadIndex >= replayPins.length ? "end" : currentReplayPinKind}
            currentPinTime={currentReplayPin?.occurredAt ?? null}
            speed={replaySpeed}
            windowLabel={replayWindowLabel}
            isPaused={replayPaused}
            isBuffering={replayBuffering || (replaySessionState.loading && replayActive)}
            loadError={replaySessionState.error}
            onTogglePause={handleToggleReplayPause}
            onRestart={handleRestartReplay}
            onNext={() => {
              if (replaySessionState.hasMore && replayPlayheadIndex >= replayPins.length - 1) {
                replayIntendedToPlayRef.current = false;
                replayBufferStartedAtRef.current = performance.now();
                log.logMap("replay:buffer:start", {
                  reason: "next",
                  playhead: replayPlayheadIndex,
                  pins: replayPins.length,
                });
                setReplayBuffering(true);
                void requestReplayMore("next");
                return;
              }
              if (!replayPaused) setReplayPaused(true);
              handleReplayScrub((replayPlayheadIndex ?? 0) + 1);
            }}
            onPrevious={() => {
              if (!replayPaused) setReplayPaused(true);
              handleReplayScrub((replayPlayheadIndex ?? 0) - 1);
            }}
            onScrub={handleReplayScrub}
            onOpenDateSheet={() => {
              music.sfx("tap");
              replayResumeAfterControlRef.current = !replayPaused;
              setReplayPaused(true);
              setIsReplayDateSheetOpen(true);
              log.logInteraction("replay:date-sheet:open", {
                windowed: replayWindow !== null,
              });
            }}
            onOpenSettings={() => {
              music.sfx("tap");
              replayResumeAfterControlRef.current = !replayPaused;
              setReplayPaused(true);
              setIsReplaySettingsSheetOpen(true);
            }}
            onRetry={() => void requestReplayMore("retry")}
            onClose={handleCloseReplay}
          />
        ) : null}
      </AnimatePresence>

      <Suspense fallback={null}>
        <ReplayStartSheet
          open={isReplayStartSheetOpen}
          hasResume={readLegacyReplayResume(token, tripCacheKey) !== null}
          content={replayContent}
          onChangeContent={setReplayContent}
          loading={replaySessionState.loading && !replayActive}
          error={replayStartError}
          onSelect={(mode) => void handleSelectReplaySource(mode)}
          onClose={() => {
            setReplayStartError(null);
            setIsReplayStartSheetOpen(false);
          }}
        />
      </Suspense>
      <Suspense fallback={null}>
        <ReplaySettingsSheet
          open={isReplaySettingsSheetOpen}
          content={replaySource?.content ?? replayContent}
          onChangeContent={(content) => {
            setReplayContent(content);
            if (replaySource) void startReplaySession({ ...replaySource, content });
          }}
          speed={replaySpeed}
          onChangeSource={() => {
            setIsReplaySettingsSheetOpen(false);
            setIsReplayStartSheetOpen(true);
          }}
          onChangeSpeed={() => {
            setIsReplaySettingsSheetOpen(false);
            setIsReplaySpeedSheetOpen(true);
          }}
          onRestart={() => {
            handleRestartReplay();
            setIsReplaySettingsSheetOpen(false);
          }}
          onExit={handleCloseReplay}
          onClose={() => setIsReplaySettingsSheetOpen(false)}
        />
      </Suspense>
      <Suspense fallback={null}>
        <ReplaySpeedSheet
          open={isReplaySpeedSheetOpen}
          speed={replaySpeed}
          options={REPLAY_SPEED_OPTIONS}
          onSelect={handleReplaySpeedChange}
          onClose={() => setIsReplaySpeedSheetOpen(false)}
        />
      </Suspense>
      <Suspense fallback={null}>
        <ReplayDateRangeSheet
          open={isReplayDateSheetOpen}
          bounds={tripTimeBounds}
          window={replayWindow}
          timeZone={replayTimeZone}
          onApply={handleApplyReplayWindow}
          onReset={handleResetReplayWindow}
          onClose={() => setIsReplayDateSheetOpen(false)}
          tripKey={tripCacheKey}
        />
      </Suspense>

      <VoteTimeSplash
        token={token}
        enabled={role === "follower" && !isVotePanelOpen}
        onOpenVotes={openVotesFromSplash}
      />

      <AnimatePresence>
        {showMapErrorBanner ? (
          <motion.div
            key="map-service-unavailable"
            initial={{ y: -16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -16, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            role="alert"
            className="absolute left-1/2 top-[calc(1rem+env(safe-area-inset-top,0px))] z-[7] flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-col rounded-md border border-[var(--ink-danger)] bg-[var(--bg-danger)] py-2.5 pl-4 pr-9 text-sm font-medium text-[var(--ink-danger)] shadow-lg"
          >
            <button
              type="button"
              aria-label="Dismiss"
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded text-base leading-none opacity-70 hover:opacity-100"
              onClick={() => setMapErrorDismissed(true)}
            >
              ×
            </button>
            <span>{isMapServiceUnavailable ? "Map Service Unavailable" : "Basemap failed to load"}</span>
            <span className="text-xs font-normal opacity-85">
              {mapCooldownMinutesRemaining
                ? `It will attempt to resume in ${mapCooldownMinutesRemaining} min.`
                : !mapStyleUrl
                  ? "Map proxy is not configured."
                  : "The map background couldn't be loaded."}
            </span>
            {showMapDiagnosticDetail && mapProxyConfigHint ? (
              <span className="mt-1 text-[11px] font-normal leading-snug opacity-85">
                {mapProxyConfigHint}
              </span>
            ) : null}
            {mapCooldownUntil && role === "traveler" ? (
              <button
                type="button"
                className="mt-2 self-start rounded bg-[var(--bg-card)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-danger)]"
                onClick={handleMapTryAgain}
              >
                Try again
              </button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {contextMenu && (
        <div
          className="absolute z-[100] min-w-[140px] rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] p-1 shadow-xl animate-in fade-in zoom-in-95 duration-100"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {role === "traveler" && (
            <button
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-[var(--bg-paper-2)] text-[var(--ink-1)]"
              onClick={(e) => {
                e.stopPropagation();
              log.logUi("map:context-menu:add-pin", { lat: contextMenu.lat, lon: contextMenu.lon });
                musicRef.current.sfx("pin");
                setCheckInDebugSource({ source: "map:context-menu", sourceLabel: "Context Menu -> Add Pin" });
                setSelectedCoordinate({
                  lat: contextMenu.lat,
                  lon: contextMenu.lon,
                  source: "right_click",
                });
                setContextMenu(null);
              }}
            >
              Add Pin
            </button>
          )}
          {role === "traveler" && (
            <button
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-[var(--bg-paper-2)] text-[var(--ink-1)]"
              onClick={() => {
                const defaultRadius = Number(
                  localStorage.getItem("tripcast.cloaking.defaultCloakingRadiusMeters") ?? "200",
                );
                addCloakingPin({ token, lat: contextMenu.lat, lon: contextMenu.lon, radiusMeters: defaultRadius }).catch(() => {});
                music.sfx("pin");
                log.logUi("map:context-menu:add-cloaking-zone", { lat: contextMenu.lat, lon: contextMenu.lon });
                setContextMenu(null);
              }}
            >
              Add Cloaking Zone
            </button>
          )}
          <button
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-[var(--bg-paper-2)] text-[var(--ink-1)]"
            onClick={(e) => {
              e.stopPropagation();
              const action = role === "traveler" ? "add-mission" : "propose-mission";
              log.logUi(`map:context-menu:${action}`, { 
                lat: contextMenu.lat, 
                lon: contextMenu.lon 
              });
              setMissionPrefillCoordinate({ lat: contextMenu.lat, lon: contextMenu.lon });
              forceOpenMissions({
                source: "map:context-menu",
                sourceLabel: role === "traveler" ? "Context Menu -> Add Mission" : "Context Menu -> Propose Mission",
              });
              setContextMenu(null);
            }}
          >
            {role === "traveler" ? "Add Mission" : "Propose Mission"}
          </button>
        </div>
      )}

      {/* Debug chip — only visible when debug logging is enabled */}
      {onOpenDebugPanel ? (
        <DebugChip onOpen={onOpenDebugPanel} />
      ) : null}

      {/* Calibration indicator — signals that map sheets won't dismiss on map interaction */}
      {calibration ? (
        <div
          className="pointer-events-none absolute left-[calc(var(--safe-left)+0.75rem)] top-12 z-[3] flex items-center gap-1.5 rounded-full bg-[var(--flag)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-on-dark)] shadow-[var(--shadow-card)]"
          role="status"
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          CALIBRATE
        </div>
      ) : null}

      {/* Map utility — center on traveler (replaces the LocateFixed FAB) */}
      <div className="absolute bottom-[var(--map-utility-bottom)] left-1/2 z-[2] -translate-x-1/2 flex flex-col items-center gap-2">
        <BackgroundSaveRetryToast onRetry={handleRetrySave} />
        <BackgroundUploadBar />
      </div>

      <MapCenterButton
        className="absolute bottom-[var(--map-utility-bottom)] right-[calc(var(--safe-right)+0.75rem)] z-[2]"
        active={isFollowing}
        onClick={handleCenterLocation}
      />

      {/* Achievements sheet and queued toasts. The Dock owns the trigger. */}
      <FeatureBoundary
        resetKeys={[token, role, "achievements"]}
        title="Achievements hit a problem."
        message="Try again."
        fallbackClassName={CARD_ERROR_CLASS}
      >
        <Suspense fallback={null}>
          <AchievementsConnected
            token={token}
            open={isAchievementsOpen}
            onOpenChange={setIsAchievementsOpen}
            showButton={false}
          />
        </Suspense>
      </FeatureBoundary>

      {/* Bottom Dock */}
      {!nativeDock.active ? (
      <div className="pointer-events-none dock-frame z-[20] tripcast-frame">
        <Dock
          active={activeDockTab}
          onSelect={handleDockSelect}
          onAdd={handleDockAdd}
          fanOpen={fanOpen}
          addLabel={role === "traveler" ? "Add" : `Propose ${TERMS.mission.toLowerCase()}`}
          showAdd={role === "traveler"}
          showFunds={false}
          showAchievements
          badges={{
            journal: unreadCount,
            missions: missionBadgeCount,
            votes: hasUnseenVote ? 1 : 0,
            votesPulsing: hasUnseenVote,
            messaging: visibleMessagingUnread,
            messagingPulsing: visibleMessagingUnread > 0,
          }}
        />
      </div>
      ) : null}

      <FanMenu
        open={fanOpen && role === "traveler"}
        items={fanMenuItems}
        onClose={() => {
          music.sfx("close");
          setFanOpen(false);
        }}
        onPick={handleFanPick}
        className={fanAnchor?.className}
        style={fanAnchor?.style}
      />

      {canWrite && photoRouletteAvailable ? (
        <PhotoRouletteSheet
          open={isPhotoRouletteOpen}
          hidden={selectedCoordinate !== null || isPlacementMode}
          cutoffAt={photoRouletteCutoffAt}
          queuedAssetIds={photoRouletteQueuedAssetIds}
          resolveNearestTrail={resolvePhotoRouletteTrail}
          onMapCoordinate={handlePhotoRouletteMapCoordinate}
          onUsePhoto={handlePhotoRouletteSelection}
          onClose={closePhotoRoulette}
        />
      ) : null}

      {/* Checkpoint add sheet */}
      {canWrite && (
        <ConvexCheckpointSheet
          selectedCoordinate={selectedCoordinate}
          token={token}
          onClose={() => {
            music.sfx("close");
            setSelectedCoordinate(null);
            setStoryPrefill(null);
            setPrefillImage(undefined);
            setPhotoRouletteDraftAssetId(null);
            // Swipe-down / escape dismissal — drop the pending detail return
            // so a later unrelated open of the missions panel doesn't surprise
            // the Traveler by jumping to this mission's detail.
            setPendingOpenDetailMissionId(null);
          }}
          prefill={storyPrefill ?? undefined}
          prefillImage={prefillImage}
          onCheckpointCreated={handleStoryCheckpointCreated}
          onBack={storyPrefill?.missionId ? handleBackFromStory : undefined}
          setSelectedCoordinate={setSelectedCoordinate}
          centerMapOnCoordinate={centerMapOnCoordinate}
          debugSource={checkInDebugSource}
          onSaveQueued={() => {
            if (!photoRouletteDraftAssetId) return;
            setPhotoRouletteQueuedAssetIds((current) => {
              const next = new Set(current);
              next.add(photoRouletteDraftAssetId);
              return next;
            });
          }}
        />
      )}

      {/* Vote panels — kept mounted (not unmounted) during coordinate pick to
          preserve form state, and while closed so the close transition plays. */}
      <FeatureBoundary
        resetKeys={[isVotePanelOpen, role, token]}
        onClose={() => {
          music.sfx("close");
          setIsVotePanelOpen(false);
          setVoteMapOverlay(null);
          setVoteOptionNumberById(null);
        }}
        title={role === "traveler" ? "Route votes hit a problem." : "Votes hit a problem."}
        message="Try again, or close votes and reopen them."
        fallbackClassName={BOTTOM_SHEET_ERROR_CLASS}
      >
        <Suspense fallback={null}>
          <RouteVotePanel
            key={`${role}-vote-panel`}
            open={isVotePanelOpen}
            token={token}
            role={role}
            onClose={() => {
              music.sfx("close");
              setIsVotePanelOpen(false);
              setVoteMapOverlay(null);
              setVoteOptionNumberById(null);
            }}
            onRequestCoordinatePick={handleRequestCoordinatePick}
            onCoordinatePickSaved={clearPreviewPin}
            referenceLocation={showsLiveTraveler ? livePosition : null}
            onVoteOverlayChange={handleVoteOverlayChange}
            onRequestFitMap={handleRequestFitMap}
            fallbackOrigin={routeVoteFallbackOrigin}
            isPickingCoordinate={isPickingCoordinate}
            pendingOpenVoteId={pendingOpenVoteId}
            onClearPendingVoteId={() => setPendingOpenVoteId(null)}
            onRequestOpenMissionDetail={handleNavigateToMissionDetail}
            debugSource={votesDebugSource}
          />
        </Suspense>
      </FeatureBoundary>

      <AnimatePresence>
        {role === "traveler" && isTravelerStateOpen && (
          <div className={isPickingCoordinate ? "invisible pointer-events-none" : undefined}>
            <FeatureBoundary
              resetKeys={[isTravelerStateOpen, token]}
              onClose={() => setIsTravelerStateOpen(false)}
              title="Traveler state hit a problem."
              message="Try again, or close state and reopen it."
              fallbackClassName={BOTTOM_SHEET_ERROR_CLASS}
            >
              <Suspense fallback={null}>
                <TravelerStateSheet
                  token={token}
                  onClose={() => {
                    music.sfx("close");
                    setIsTravelerStateOpen(false);
                  }}
                  onToast={showToast}
                  debugSource={stateDebugSource}
                />
              </Suspense>
            </FeatureBoundary>
          </div>
        )}
      </AnimatePresence>

      <Suspense fallback={null}>
        <MessagingSheet
          open={isMessagingOpen}
          onOpenChange={(open) => {
            if (!open) {
              music.sfx("close");
              markMessagingRead();
            }
            setIsMessagingOpen(open);
          }}
          messages={messages}
          token={token}
          userId={currentUserId}
          sessionId={currentSessionId}
          role={role}
          lastReadAt={lastReadAt}
          onMarkRead={markMessagingRead}
          onNavigateToItem={handleNavigateToMessageItem}
        />
      </Suspense>

      <div
        ref={cardsWrapperRef}
        className={cn(
          "pointer-events-none absolute inset-x-3 top-3 z-[2] flex flex-col gap-2 tripcast-frame",
          coordinatePickMode && "invisible",
          finaleReplayActive && "invisible",
        )}
      >
        {role === "traveler" && gpsSuppressedUntil !== null ? (
          <GpsKillBanner
            status={gpsKillStatus}
            secondsRemaining={gpsKillSecondsRemaining}
            onEnable={() => onEnableGps?.()}
          />
        ) : null}
        {locationStale ? (
          <button
            type="button"
            onClick={openNativeLocationSettings}
            className="pointer-events-auto rounded-md border border-[var(--ink-danger)] bg-[var(--bg-danger)] px-3 py-2 text-left text-xs font-semibold text-[var(--ink-danger)] shadow-[var(--shadow-card)]"
          >
            TripCast can’t get your location. Tap to check location access — or reinstall from Xcode
            if the app build has expired.
          </button>
        ) : null}
        <SustainedNotice
          when={role === "traveler" && ((liveTrailEnabled && isLocationSharing) || nativePublishingState.breadcrumbQueueDepth > 0)}
          delayMs={breadcrumbNoticeDelayMs(nativePublishingState.phase, nativePublishingState.capacityReached)}
        >
          <OfflineBreadcrumbNotice
            phase={nativePublishingState.phase}
            breadcrumbCount={nativePublishingState.breadcrumbQueueDepth}
            capacityReached={nativePublishingState.capacityReached}
          />
        </SustainedNotice>
        {role === "traveler" && isLocationSharing && nativeReadinessState.captureReadiness === "degraded" ? (
          <LiveSafetyNotice kind="capture" onRetry={requestNativePublishingRetry} onOpenSettings={openNativeLocationSettings} />
        ) : (
          <SustainedNotice
            when={role === "traveler" && isLocationSharing && nativeReadinessState.captureReadiness === "ready" && ["disabled", "unsupported", "failed", "ended", "dismissed"].includes(nativeReadinessState.activityStatus)}
            delayMs={ACTIVITY_NOTICE_DELAY_MS}
          >
            <LiveSafetyNotice kind="activity" onRetry={requestNativePublishingRetry} onOpenSettings={openNativeLocationSettings} />
          </SustainedNotice>
        )}
        {role === "traveler" &&
        currentTrip &&
        ((liveStartGate === "private" && viewingMode === "private") ||
          (liveStartGate === "completed" && currentTrip.lifecycle === "completed")) ? (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] px-3 py-2 shadow-[var(--shadow-card)]"
          >
            <p className="min-w-0 flex-1 text-xs font-semibold text-[var(--ink-1)]">
              {liveStartGate === "private"
                ? `Return to ${currentTrip.title} to go live`
                : `Reopen ${currentTrip.title} to go live`}
            </p>
            {liveStartGate === "private" ? (
              <button
                type="button"
                onClick={() => {
                  setLiveStartGate(null);
                  returnToCurrent();
                }}
                className="rounded-md bg-[var(--ink-1)] px-2 py-1 text-[10px] font-bold text-[var(--bg-card)]"
              >
                Return
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setReopenTarget({ tripId: currentTrip.tripId, title: currentTrip.title })}
                className="rounded-md bg-[var(--ink-1)] px-2 py-1 text-[10px] font-bold text-[var(--bg-card)]"
              >
                Reopen
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setLiveStartGate(null)}
              className="rounded-md p-1 text-[var(--ink-2)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <FeatureBoundary
          resetKeys={[token, role, "hud-status-card"]}
          title="Status card hit a problem."
          message="Try again."
          fallbackClassName={CARD_ERROR_CLASS}
        >
          <StatusCardConnected
            token={token}
            role={role}
            className={
              highlightedActivity && highlightedActivity.tripId === viewingTripId
                ? "rounded-[var(--radius-sheet)] ring-4 ring-[var(--teal)]"
                : undefined
            }
            onOpenState={() => {
              setHighlightedActivity(null);
              music.sfx("open");
              setStateDebugSource({ source: "status-card:state", sourceLabel: "Status card" });
              setIsTravelerStateOpen(true);
            }}
          />
        </FeatureBoundary>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {role === "traveler" ? (
              <LivePill
                on={isLocationSharing}
                onToggle={handleToggleLocationSharing}
                trailEnabled={liveTrailEnabled}
                trackingMode={isLocationSharing ? nativeTrackingState.mode : "off"}
                publishingPhase={nativePublishingState.phase}
                pendingBreadcrumbs={nativePublishingState.breadcrumbQueueDepth}
                captureReadiness={nativeReadinessState.captureReadiness}
                activityStatus={nativeReadinessState.activityStatus}
                snoozedUntil={snoozedUntil}
                onSnoozeRequest={() => setIsSnoozeLiveOpen(true)}
                className="pointer-events-auto"
              />
            ) : null}
            <FeatureBoundary
              resetKeys={[token, role, "hud-funds-compact"]}
              title="Funds chip hit a problem."
              message="Try again."
              fallbackClassName={CARD_ERROR_CLASS}
            >
              <FundsCompactConnected
                token={token}
                role={role}
                onOpenSheet={role === "traveler" ? () => openFunds({ source: "funds-chip", sourceLabel: "Funds chip" }) : undefined}
                className="pointer-events-auto max-w-full"
              />
            </FeatureBoundary>
          </div>
          <div className="flex flex-col items-end gap-2">
            <button
              type="button"
              data-replay-toggle=""
              onClick={() => (replayActive ? handleCloseReplay() : handleStartReplay())}
              disabled={!replayActive && !canAttemptReplay}
              aria-pressed={replayActive}
              className="pointer-events-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--bg-card)] px-3 font-[var(--font-mono)] text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--ink-2)] shadow-[var(--shadow-card)] transition-colors hover:text-[var(--ink-1)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {replayActive ? `${replaySpeed}x Replay` : "Replay"}
            </button>
            <MusicMuteIndicator className="pointer-events-auto" />
          </div>
        </div>
      </div>

      <Sheet
        open={isTravelFundsSheetOpen}
        modal={false}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            music.sfx("close");
            setIsTravelFundsSheetOpen(false);
          }
        }}
      >
        <SheetContent
          side="bottom"
          showBackdrop={false}
          mapAdjacent
          className="z-[10] max-h-[78dvh] rounded-t-[var(--radius-sheet)] border-0 bg-[var(--bg-paper)] shadow-[var(--shadow-card)]"
          data-role="travel-funds-sheet"
        >
          <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-1 rounded-t-xl" style={{ background: FUNDS_PERSONALITY.color }} />
          <div
            className="relative flex items-start justify-between gap-2 border-b border-[var(--line-soft)] px-4 pb-3 pt-2"
            style={{ background: `linear-gradient(180deg, ${FUNDS_PERSONALITY.bg} 0%, var(--bg-paper) 100%)` }}
          >
            {/* Overlay the theme-aware gradient variable to allow cancellation in Constellation */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-full bg-[var(--header-gradient)]" />
            
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--ink-on-brand)] shadow-sm"
                  style={{ background: FUNDS_PERSONALITY.color }}
                >
                  <DollarSign className="h-4 w-4" />
                </span>
                <SheetTitle className="font-[var(--font-display)] text-xl font-extrabold tracking-tight text-[var(--ink-1)]">
                  {TERMS.travelFunds}
                </SheetTitle>
              </div>
            </div>
            <SheetCloseButton aria-label={`Close ${TERMS.travelFunds.toLowerCase()}`} />
          </div>
          <div className="flex flex-1 min-h-0 flex-col overflow-y-auto px-4 pb-4 pt-3">
            {role === "traveler" && isTravelFundsSheetOpen && (
              <FeatureBoundary
                resetKeys={[token, role, "travel-funds-sheet"]}
                title={`${TERMS.travelFunds} hit a problem.`}
                onClose={() => {
                  music.sfx("close");
                  setIsTravelFundsSheetOpen(false);
                }}
              >
                <Suspense fallback={null}>
                  <TravelFundsSheet
                    token={token}
                    onClose={() => {
                      music.sfx("close");
                      setIsTravelFundsSheetOpen(false);
                    }}
                    debugSource={fundsDebugSource}
                  />
                </Suspense>
              </FeatureBoundary>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet
        open={selectedCloakingPin !== null}
        modal={false}
        onOpenChange={(open) => {
          if (!open) {
            music.sfx("close");
            setSelectedCloakingPin(null);
          }
        }}
      >
        <SheetContent
          side="bottom"
          showBackdrop={false}
          mapAdjacent
          className="z-[10] max-h-[78dvh] rounded-t-[var(--radius-sheet)] border-0 bg-[var(--bg-paper)] shadow-[var(--shadow-card)]"
          data-role="cloaking-pin-sheet"
        >
          <SheetCloseButton aria-label="Close cloaking zone" />
          {selectedCloakingPin && (
            <CloakingPinSheet
              key={selectedCloakingPin._id}
              pin={selectedCloakingPin}
              token={token}
              onClose={() => { music.sfx("close"); setSelectedCloakingPin(null); }}
              onDeleted={() => { music.sfx("close"); setSelectedCloakingPin(null); }}
            />
          )}
        </SheetContent>
      </Sheet>

      <FeatureBoundary
        resetKeys={[isMissionsPanelOpen, token, role]}
        onClose={() => {
          music.sfx("close");
          setIsMissionsPanelOpen(false);
        }}
        title="Missions hit a problem."
        message="Try again, or close missions and reopen them."
        fallbackClassName={BOTTOM_SHEET_ERROR_CLASS}
      >
        <Suspense fallback={null}>
          <MissionPanel
            open={isMissionsPanelOpen}
            token={token}
            role={role}
            onClose={() => {
              music.sfx("close");
              setIsMissionsPanelOpen(false);
            }}
            onStartMission={() => {
              music.sfx("success");
              setIsMissionsPanelOpen(false);
            }}
            onRequestCoordinatePick={handleRequestMissionCoordinatePick}
            onCoordinatePickSaved={clearPreviewPin}
            isPickingCoordinate={isPickingCoordinate}
            pendingOpenMissionId={pendingOpenMissionId}
            pendingOpenMysteryMissionId={pendingOpenMysteryMissionId}
            onClearPendingMission={() => setPendingOpenMissionId(null)}
            onClearPendingMysteryMission={() => setPendingOpenMysteryMissionId(null)}
            onRequestNavigateToMission={handleNavigateToMission}
            onCompleteAsStory={handleCompleteAsStory}
            onMysteryMissionReveal={() => {
              music.sfx("success");
              showToast("Mystery Mission revealed.", "mystery");
            }}
            pendingOpenDetailMissionId={pendingOpenDetailMissionId}
            prefilledCoordinate={missionPrefillCoordinate}
            onClearPrefill={() => setMissionPrefillCoordinate(null)}
            onClearPendingDetail={() => setPendingOpenDetailMissionId(null)}
            onRequestNavigateToVote={handleNavigateToVote}
            onOpenLinkedStory={handleOpenLinkedStory}
            onDetailOpenChange={setIsMissionDetailOpen}
            debugSource={missionsDebugSource}
          />
        </Suspense>
      </FeatureBoundary>

      <FeatureBoundary
        resetKeys={[isJournalOpen, journalEvents.length]}
        onClose={() => {
          music.sfx("close");
          setIsJournalOpen(false);
        }}
        title="Journal hit a problem."
        message="Try again, or close journal and reopen it."
        fallbackClassName={BOTTOM_SHEET_ERROR_CLASS}
      >
        <Suspense fallback={null}>
          <JournalSheet
            open={isJournalOpen}
            events={journalEvents}
            token={token}
            role={role}
            onClose={() => {
              music.sfx("close");
              setIsJournalOpen(false);
            }}
            onStorySelect={(event) => {
              music.sfx("page");
              setIsJournalOpen(false);
              setStoryOpenedFromJournal(true);
              setStoryDebugSource({ source: "journal:story-select", sourceLabel: "Journal -> Story" });
              setSelectedStoryDetail({
                eventId: event._id,
                checkpointId: event.checkpointId,
                fallbackEvent: event,
              });
            }}
            onLocationFocus={handleHistoryLocationFocus}
            onMarkAllRead={markAllRead}
            onRequestCoordinatePick={handleRequestStoryCoordinatePick}
            onCoordinatePickSaved={clearPreviewPin}
            isPickingCoordinate={isPickingCoordinate}
            debugSource={journalDebugSource}
          />
        </Suspense>
      </FeatureBoundary>

      <ConfirmModal
        open={isDeleteConfirmOpen}
        onOpenChange={setIsDeleteConfirmOpen}
        title={breadcrumbDeleteTripTitle ? `Delete trail sample from ${breadcrumbDeleteTripTitle}?` : "Delete trail sample?"}
        description="Are you sure you want to delete this breadcrumb? This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Keep"
        onConfirm={handleDeleteBreadcrumb}
        variant="danger"
      />

      <ConfirmModal
        open={reopenTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReopenTarget(null);
        }}
        title={`Reopen ${reopenTarget?.title ?? "trip"}?`}
        description="Live sharing stays off until you turn it on."
        confirmLabel="Reopen trip"
        onConfirm={() => void handleReopenTrip()}
      />

      <ConfirmModal
        open={isStartTripLiveOpen && currentTrip?.lifecycle === "planned"}
        onOpenChange={setIsStartTripLiveOpen}
        title={`Start ${currentTrip?.title ?? "trip"} and go live?`}
        confirmLabel="Start trip and go live"
        onConfirm={() => void handleStartTripAndGoLive()}
      />

      <PendingBreadcrumbPauseDialog
        open={isPauseWithBreadcrumbsOpen}
        breadcrumbCount={nativePublishingState.breadcrumbQueueDepth}
        onOpenChange={setIsPauseWithBreadcrumbsOpen}
        onKeep={() => stopLocationSharing("preserve")}
        onDiscard={() => stopLocationSharing("discard")}
        phase={nativePublishingState.phase}
      />

      <SnoozeLiveSheet
        open={isSnoozeLiveOpen}
        snoozedUntil={snoozedUntil}
        onOpenChange={setIsSnoozeLiveOpen}
        onConfirm={handleSnoozeLocationSharing}
        onCancelSnooze={handleCancelLocationSnooze}
      />

      <Suspense fallback={null}>
        <StoryDetailSheet
          event={selectedStoryEvent}
          token={token}
          role={role}
          onClose={() => {
            music.sfx(storyOpenedFromJournal ? "page" : "close");
            const returnToJournal = storyOpenedFromJournal;
            setSelectedStoryDetail(null);
            setStoryOpenedFromJournal(false);
            if (returnToJournal) setIsJournalOpen(true);
          }}
          onLocationFocus={handleStoryDetailLocationFocus}
          missionTitle={
            selectedStoryEvent?.missionId
              ? selectedStoryMission?.title
              : undefined
          }
          missionId={selectedStoryEvent?.missionId ?? undefined}
          onNavigateToMission={handleOpenMissionFromStory}
          onRequestCoordinatePick={handleRequestStoryCoordinatePick}
          isPickingCoordinate={isPickingCoordinate}
          navigation={
            storyNavigation
              ? {
                  currentIndex: storyNavigation.currentIndex,
                  total: storyNavigation.total,
                  hasPrevious: storyNavigation.hasPrevious,
                  hasNext: storyNavigation.hasNext,
                }
              : null
          }
          onNavigateStory={handleNavigateStoryDetail}
          debugSource={storyDebugSource}
        />
      </Suspense>

      </DesktopMapFrame>
    </section>
  );
}
