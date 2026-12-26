import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ErrorBoundary } from "react-error-boundary";
import { AnimatePresence, motion } from "framer-motion";

import { tripcastApi, type AgentWriteAction } from "./convex/tripcastApi";
import { AgentWriteToasts } from "./features/agents/AgentWriteToast";
import { NOTHING_TO_OPEN, useFollowQueue, type AgentOpenRequest } from "./features/agents/followQueue";
import { getFollowEdits, getSwitchTrips } from "./features/agents/followEditsSetting";
import { useIsBusy } from "./features/agents/useIsBusy";
import { CalmChip } from "./features/calm/CalmChip";
import { useCalmMode } from "./features/calm/useCalmMode";
import { useDisplayLayout } from "./features/display/displayLayout";
import { useTripMutation, useTripQuery } from "./convex/useTrip";
import {
  clearStoredSession,
  getStoredSession,
  setStoredSession,
  type StoredSession,
} from "./lib/auth";
import { Button } from "./components/ui/button";
import LandingPage from "./features/auth/LandingPage";
import LoginModal from "./features/auth/LoginModal";
import type { OptionsView } from "./features/options/OptionsSheet";
import type { ConnectTarget } from "./features/agents/ConnectAgentPage";
import { TopBar, TripTicker, useTicker } from "./features/hud";
import { FoldBand } from "./features/display/FoldBand";
import { PendingBreadcrumbPauseDialog } from "./features/hud/PendingBreadcrumbPauseDialog";
import { SessionVerificationLiveControl } from "./features/auth/SessionVerificationLiveControl";
import { markLocalIntroSeen } from "./features/onboarding/introUtils";
import { FullScreenErrorFallback } from "./components/resilience/ErrorFallbacks";
import { FeatureBoundary } from "./components/resilience/FeatureBoundary";
import { CreditsAutoPlay } from "./features/endtrip/CreditsAutoPlay";
import { PendingNotice } from "./components/resilience/PendingNotice";
import { useDelayedPending } from "./components/resilience/useDelayedPending";
import { useOnlineStatus } from "./components/resilience/useOnlineStatus";
import { useMusicSafe } from "./providers/MusicProvider";
import { getLocalDateKey } from "./features/achievements/dateUtils";
import { useInteractionLogger } from "./debug/useInteractionLogger";
import DebugErrorBoundary from "./debug/DebugErrorBoundary";
import { CrashOnDemand, disarmCrash } from "./debug/crashTrigger";
import { log as debugLog } from "./debug/debugLogger";
import { ThemeProvider, TravelerThemeBridge } from "./providers/ThemeProvider";
import { BackgroundSaveProvider } from "./providers/BackgroundSaveProvider";
import { TripContextProvider, useTripContext, useOptionalTripContext } from "./providers/TripContextProvider";
import { LivePublishingBridge } from "./native/LivePublishingBridge";
import { clearPublishingIdentity } from "./native/useNativePublishingConfig";
import { FollowerTripNotice } from "./features/trips/FollowerTripNotice";
import { PrivateTripBanner } from "./features/trips/PrivateTripBanner";
import { resetSwitchState } from "./features/trips/tripSwitchState";
import type { ViewingMode } from "./features/trips/tripTypes";
import { TripUnavailableBoundary } from "./features/trips/TripUnavailableBoundary";
import { clearLiveTrailCachesForToken } from "./features/map/liveTrailCache";
import {
  clearNativeRouteRecord,
  isAdaptiveLocationAvailable,
  stopNativeLocationTracking,
} from "./native/locationWatcher";
import { useAdaptiveGpsEnabled } from "./lib/adaptiveGpsPreference";
import { clearLiveSnooze } from "./lib/liveSnooze";
import {
  setLiveSharingEnabled,
  useLiveSharingEnabled,
} from "./lib/liveSharingPreference";
import { getNativePublishingState, useNativePublishingState } from "./native/nativePublishingState";
import { nativeLocationManager } from "./native/nativeLocationManager";
import { useNativeTrackingState } from "./native/nativeTrackingState";
import { useVerificationLiveBootstrap } from "./native/useVerificationLiveBootstrap";

import OptionsSheet from "./features/options/OptionsSheet";
import { getEgressEstimateBytes } from "./lib/egressMeter";
import { clearUsageBaselines, foldUsageBaselines } from "./lib/usageBaselines";
import {
  assessResources,
  pendingResourceEscalation,
  usageResourceCopy,
  worstResourceLevel,
  type UsageResource,
} from "./lib/usageResources";
import {
  USAGE_STORAGE_MODEL,
  usageToastKey,
  type UsageLedger,
  type UsageLevel,
  type UsageReading,
} from "./lib/usageWarning";

const TripMap = React.lazy(() => import("./features/map/TripMap"));
const InviteRedemptionScreen = React.lazy(() => import("./features/auth/InviteRedemptionScreen"));
const PasswordResetScreen = React.lazy(() => import("./features/auth/PasswordResetScreen"));
const ConnectAgentPage = React.lazy(() => import("./features/agents/ConnectAgentPage"));
const EndTripSheet = React.lazy(() => import("./features/endtrip/EndTripSheet"));
const CreditsOverlay = React.lazy(() => import("./features/endtrip/CreditsOverlay"));
import FollowerManagementPage from "./features/followers/FollowerManagementPage";
import { CreateAccountIntroFlow, IntroSequence } from "./features/onboarding/IntroSequence";

const PANEL_MOTION = {
  initial: { y: 40, opacity: 0 },
  animate: { y: 0, opacity: 1 },
  exit: { y: 40, opacity: 0 },
  transition: { duration: 0.18, ease: "easeOut" as const },
};

const GPS_KILL_DURATION_MS = 30_000;
const USAGE_TOAST_STORAGE_KEY = "tripcast.usageToast.v1";
// Database I/O keeps the key above; every other resource has its entry in this JSON map.
const USAGE_RESOURCE_TOAST_STORAGE_KEY = "tripcast.usageToast.resources.v1";
const USAGE_TOAST_MS = 8000;
// The last usage toast key written this session, so a failing localStorage cannot repeat the toast.
let usageToastKeyInMemory: string | null = null;
let usageResourceToastKeysInMemory: Partial<Record<UsageResource, string>> | null = null;

function MapErrorFallback(props: React.ComponentProps<typeof FullScreenErrorFallback>) {
  const publishingPhase = useNativePublishingState().phase;
  useEffect(() => {
    debugLog("info", "App", "map:fallback:shown", "map", {
      message: props.error instanceof Error ? props.error.message : String(props.error),
    });
  }, [props.error]);

  return (
    <FullScreenErrorFallback
      {...props}
      resetErrorBoundary={() => {
        debugLog("info", "App", "map:fallback:retry", "map", {
          message: props.error instanceof Error ? props.error.message : String(props.error),
        });
        props.resetErrorBoundary();
      }}
      title="The map could not load."
      message={publishingPhase === "paused"
        ? "Try again, or reload the app if the map keeps failing. GPS uploads are paused and points are still being saved on this phone."
        : "Try again, or reload the app if the map keeps failing."}
    />
  );
}

/**
 * Leaving a session (every sign-out path, a change of account): forget the publishing identity the bridge remembered
 * for its token and any switch it had pending, before the token is dropped. The viewing state goes with the trip
 * context, which unmounts with the session, so the next session starts following the current trip.
 */
function leaveSessionTrips(token: string) {
  clearPublishingIdentity(token);
  resetSwitchState();
}

/** What the shell's event handlers need from the trip context, which sits below the shell. */
type ShellTrip = { viewingTripId: string | null; viewingMode: ViewingMode; returnToCurrent: () => void };

/**
 * Renders nothing. `ConnectedApp` sits above `TripContextProvider`, so this reports the shared current trip's id up to
 * it (a Traveler with multi-trip on; otherwise `null`) and keeps `shellTripRef` on the viewed trip for its handlers.
 */
function ShellTripBridge({
  onSharedTrip,
  shellTripRef,
}: {
  onSharedTrip: (tripId: string | null) => void;
  shellTripRef: React.MutableRefObject<ShellTrip | null>;
}) {
  const { role, currentTrip, viewingTripId, viewingMode, returnToCurrent } = useTripContext();
  const sharedTripId = role === "traveler" ? (currentTrip?.tripId ?? null) : null;
  useEffect(() => onSharedTrip(sharedTripId), [onSharedTrip, sharedTripId]);
  useEffect(() => {
    shellTripRef.current = { viewingTripId, viewingMode, returnToCurrent };
  });
  return null;
}

/**
 * The ticker bar shows the VIEWED trip's ticker (the trip on the map, which the banner names in a private view): the
 * same trip the ticker editor in Options reads and writes, so bar and editor always agree.
 */
function ConnectedTripTicker({ token, hidden }: { token: string; hidden: boolean }) {
  const { currentMessage, isPriority, onFunFactComplete } = useTicker(token);
  if (hidden) return null;
  return <TripTicker message={currentMessage} isPriority={isPriority} onComplete={onFunFactComplete} />;
}

function readUsageToastKey(): string | null {
  if (usageToastKeyInMemory !== null) return usageToastKeyInMemory;
  try {
    return localStorage.getItem(USAGE_TOAST_STORAGE_KEY);
  } catch {
    return null;
  }
}

function clearUsageToastKey() {
  usageToastKeyInMemory = null;
  try {
    localStorage.removeItem(USAGE_TOAST_STORAGE_KEY);
  } catch {
    // best-effort; a stale stored key only suppresses a repeat toast this month
  }
}

function writeUsageToastKey(key: string) {
  usageToastKeyInMemory = key;
  try {
    localStorage.setItem(USAGE_TOAST_STORAGE_KEY, key);
  } catch {
    // best-effort; the in-memory key still prevents repeats until the next launch
  }
}

function readUsageResourceToastKeys(): Partial<Record<UsageResource, string>> {
  if (usageResourceToastKeysInMemory !== null) return usageResourceToastKeysInMemory;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(USAGE_RESOURCE_TOAST_STORAGE_KEY) ?? "{}");
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeUsageResourceToastKey(resource: UsageResource, key: string) {
  usageResourceToastKeysInMemory = { ...readUsageResourceToastKeys(), [resource]: key };
  try {
    localStorage.setItem(USAGE_RESOURCE_TOAST_STORAGE_KEY, JSON.stringify(usageResourceToastKeysInMemory));
  } catch {
    // best-effort; the in-memory keys still prevent repeats until the next launch
  }
}

function clearUsageResourceToastKey(resource: UsageResource) {
  const keys = { ...readUsageResourceToastKeys() };
  delete keys[resource];
  usageResourceToastKeysInMemory = keys;
  try {
    localStorage.setItem(USAGE_RESOURCE_TOAST_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // best-effort; a stale stored key only suppresses a repeat toast this month
  }
}

function readUsageToastKeyFor(resource: UsageResource): string | null {
  if (resource === "databaseIo") return readUsageToastKey();
  const key = readUsageResourceToastKeys()[resource];
  return typeof key === "string" ? key : null;
}

function usageMetric(resource: UsageResource | undefined): string {
  return `${resource ?? "databaseIo"}Estimate`;
}

/** The connect link of an AI agent: `?connect=<requestId>` or `?connect_error=<code>`. */
function readConnectTarget(): ConnectTarget | null {
  const params = new URLSearchParams(window.location.search);
  const errorCode = params.get("connect_error");
  if (errorCode !== null) return { errorCode };
  const requestId = params.get("connect");
  return requestId === null ? null : { requestId };
}

type AppProps = {
  convexReady: boolean;
};

export default function App({ convexReady }: AppProps) {
  if (!convexReady) {
    return (
      <div className="flex flex-col h-dvh">
        <header className="flex items-center min-h-14 px-4 border-b bg-background">
          <h1 className="text-lg font-bold">TripCast</h1>
        </header>
        <div className="m-6 max-w-[520px]">
          <p>
            <strong>VITE_CONVEX_URL is not set.</strong> Configure Convex to use TripCast.
          </p>
        </div>
      </div>
    );
  }
  return (
    <ErrorBoundary
      FallbackComponent={FullScreenErrorFallback}
      onError={(error, info) => {
        console.error("Root render failure", error, info);
        const err = error instanceof Error ? error : null;
        debugLog("error", "App", "react:root-error", "error", {
          message: err?.message ?? String(error),
          name: err?.name ?? typeof error,
          stack: err?.stack?.slice(0, 400),
          componentStack: info.componentStack?.slice(0, 400),
        });
      }}
    >
      <DebugErrorBoundary>
        <ThemeProvider>
          <ConnectedApp />
        </ThemeProvider>
      </DebugErrorBoundary>
    </ErrorBoundary>
  );
}

function ConnectedApp() {
  const [inviteToken] = useState(() => new URLSearchParams(window.location.search).get("invite"));
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get("reset"));
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState(inviteToken);
  const [pendingResetToken, setPendingResetToken] = useState(resetToken);
  const [connectTarget, setConnectTarget] = useState(readConnectTarget);

  // The connect link leaves the address bar once read; the request is kept in state across sign-in.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("connect") && !url.searchParams.has("connect_error")) return;
    url.searchParams.delete("connect");
    url.searchParams.delete("connect_error");
    history.replaceState(history.state, "", url);
  }, []);

  const [session, setSession] = useState<StoredSession | null>(getStoredSession);
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  // The agent write the Traveler asked to open; TripMap takes it once mounted.
  const [agentItem, setAgentItem] = useState<AgentOpenRequest | null>(null);
  const [isEndTripOpen, setIsEndTripOpen] = useState(false);
  const [isCreditsOpen, setIsCreditsOpen] = useState(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapGpsWatcherReady, setMapGpsWatcherReady] = useState(false);
  // True while TripMap is in crosshair coordinate-pick mode. Used to hide the
  // TopBar / TripTicker so they don't overlap the picker's helper banner.
  const [isPickerActive, setIsPickerActive] = useState(false);
  const [hasAutoOpenedCredits, setHasAutoOpenedCredits] = useState(false);
  const [optionsDefaultView, setOptionsDefaultView] = useState<OptionsView>("options");
  const [preserveDebugContext, setPreserveDebugContext] = useState(false);
  const [view, setView] = useState<"map" | "follower-management">("map");
  const music = useMusicSafe();
  const [isIntroReplayOpen, setIsIntroReplayOpen] = useState(false);
  const [isCreateAccountIntroOpen, setIsCreateAccountIntroOpen] = useState(false);
  const [locationResetNonce, setLocationResetNonce] = useState(0);
  const [tripDataResetNonce, setTripDataResetNonce] = useState(0);
  const [sessionRetryNonce, setSessionRetryNonce] = useState(0);
  const [resetToastMessage, setResetToastMessage] = useState<string | null>(null);
  const [testToastMessage, setTestToastMessage] = useState<string | null>(null);
  const [gpsSuppressedUntil, setGpsSuppressedUntil] = useState<number | null>(null);
  const [isVerificationPauseOpen, setIsVerificationPauseOpen] = useState(false);
  const [usage, setUsage] = useState<UsageReading | undefined>(undefined);
  const lastUsageLevelRef = useRef<UsageLevel | null>(null);
  const resetToastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const testToastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The shared current trip, reported by `ShellTripBridge` for this session only (null: Follower, multi-trip off, or
  // not known yet), and the viewed trip for event handlers.
  const [sharedTrip, setSharedTrip] = useState<{ token: string; tripId: string } | null>(null);
  const sharedTripId = sharedTrip !== null && sharedTrip.token === session?.token ? sharedTrip.tripId : undefined;
  const shellTripRef = useRef<ShellTrip | null>(null);
  const sessionToken = session?.token;
  const reportSharedTrip = useCallback(
    (tripId: string | null) => setSharedTrip(tripId && sessionToken ? { token: sessionToken, tripId } : null),
    [sessionToken],
  );
  // The trip the End Trip sheet ends (the trip on screen when it opened) and the trip the credits are about.
  const endTripTripIdRef = useRef<string | undefined>(undefined);
  const [creditsTripId, setCreditsTripId] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (gpsSuppressedUntil === null) return;
    const timeout = setTimeout(() => {
      debugLog("info", "App", "gps:developer-kill:recovery", "gps", {
        trigger: "timeout",
        suppressedForMs: GPS_KILL_DURATION_MS,
      });
      setGpsSuppressedUntil(null);
    }, Math.max(0, gpsSuppressedUntil - Date.now()));
    return () => clearTimeout(timeout);
  }, [gpsSuppressedUntil]);

  useInteractionLogger();
  useCalmMode(useDisplayLayout().split);

  // Where Follow AI Edits must not open anything (the map reports its own).
  useIsBusy({
    options: isOptionsOpen,
    endTrip: isEndTripOpen,
    credits: isCreditsOpen,
    introReplay: isIntroReplayOpen || isCreateAccountIntroOpen,
    otherScreen: view !== "map",
    signIn: isLoginModalOpen,
  });

  // App initialization (fires on every full page load / refresh).
  useEffect(() => {
    debugLog("info", "App", "app:init", "ui", {
      online: typeof navigator !== "undefined" ? navigator.onLine : undefined,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      hadStoredSession: getStoredSession() !== null,
    });
  }, []);

  // Keep the soundtrack silent while unauthenticated (login / no session) and
  // restore it the instant a session exists. Declarative on `session`, so it
  // can never strand the "auth" suppression reason. Must stay above the early
  // returns below for stable hook order + to re-run on every session change.
  useEffect(() => {
    music.setSuppressed("auth", session === null);
    debugLog("info", "App", "audio:auth-suppress", "audio", { suppressed: session === null });
  }, [session, music]);

  useEffect(() => {
    const onError = (e: ErrorEvent) =>
      debugLog("error", "window", "global:error", "error", { message: e.message, filename: e.filename, line: e.lineno });
    const onUnhandled = (e: PromiseRejectionEvent) =>
      debugLog("error", "window", "global:unhandledrejection", "error", { reason: String(e.reason) });
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandled);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandled);
    };
  }, []);

  const legacySessionCheck = useQuery(
    tripcastApi.auth.currentSession,
    session !== null && session.sessionType !== "follower" ? { token: session.token } : "skip",
  );
  const followerSessionCheck = useQuery(
    tripcastApi.followers.followerCurrentSession,
    session !== null && session.sessionType === "follower" ? { token: session.token } : "skip",
  );

  const activeSessionCheck =
    session?.sessionType === "follower" ? followerSessionCheck : legacySessionCheck;
  const liveSharingEnabled = useLiveSharingEnabled();
  const adaptiveGpsEnabled = useAdaptiveGpsEnabled();
  const nativePublishingState = useNativePublishingState();
  const nativeTrackingState = useNativeTrackingState();
  const nativeVerificationControlAvailable =
    session?.role === "traveler" && isAdaptiveLocationAvailable();
  const sessionVerified = activeSessionCheck !== undefined && activeSessionCheck !== null;
  const shouldHoldVerificationLiveLease = Boolean(
    nativeVerificationControlAvailable &&
    liveSharingEnabled &&
    !pendingInviteToken &&
    !pendingResetToken &&
    activeSessionCheck !== null &&
    (!sessionVerified || !mapGpsWatcherReady),
  );
  const verificationLiveBootstrap = useVerificationLiveBootstrap({
    holdLease: shouldHoldVerificationLiveLease,
    adaptiveEnabled: adaptiveGpsEnabled,
  });
  const verifiedSessionToken =
    session !== null && activeSessionCheck ? session.token : undefined;
  const usageReaderToken =
    verifiedSessionToken && activeSessionCheck?.role === "traveler" && isAdaptiveLocationAvailable()
      ? verifiedSessionToken
      : null;
  const uploadsPaused = nativePublishingState.phase === "paused";

  // Traveler on iOS: read the phone's usage estimate on launch, each time the app returns to
  // the foreground, and when uploads pause or resume. No polling and no Convex call.
  useEffect(() => {
    if (!usageReaderToken) return;
    let cancelled = false;
    const readUsage = () => {
      nativeLocationManager.getUsageLedger()
        .then((ledger) => {
          if (!cancelled) handleUsageLedger(ledger);
        })
        .catch(() => {
          // Keep the last good reading.
          if (!cancelled) setUsage((current) => current ?? { ledger: null, level: null });
        });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") readUsage();
    };
    readUsage();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usageReaderToken, uploadsPaused]);
  // The finale and the daily visit are about the SHARED trip (what Followers see), never a trip viewed privately, so
  // they name it once it is known. Untagged before that, or for a Follower or with multi-trip off, exactly as before
  // (the server resolves an untagged call to the shared trip). The shell has no trip context: nothing else is added.
  const sharedTripArgs = sharedTripId ? { tripId: sharedTripId } : {};
  const finaleStatus = useTripQuery(
    tripcastApi.endTrip.getTripFinaleStatus,
    verifiedSessionToken ? { token: verifiedSessionToken, ...sharedTripArgs } : "skip",
  );

  const signOutMutation = useMutation(tripcastApi.auth.signOut);
  const followerSignOutMutation = useMutation(tripcastApi.followers.followerSignOut);
  const recordDailyVisit = useTripMutation(tripcastApi.scoring.recordDailyVisit);
  const stopTravelerLocationSharing = useMutation(
    tripcastApi.travelerLocations.stopTravelerLocationSharing,
  );
  const dailyVisitTokenRef = useRef<string | null>(null);
  const sessionCheckIsDelayed = useDelayedPending(
    session !== null && activeSessionCheck === undefined,
    5000,
    sessionRetryNonce,
  );
  const isOnline = useOnlineStatus();

  useEffect(() => {
    if (session !== null && activeSessionCheck === null) {
      clearLiveSnooze();
      setLiveSharingEnabled(false);
      // An expired or revoked session keeps queued points for the next Traveler sign-in.
      stopNativeLocationTracking({ clearCredentials: true, pendingSamples: "preserve" });
      void clearLiveTrailCachesForToken(session.token);
      leaveSessionTrips(session.token);
      clearStoredSession();
      setSession(null);
      setIsLoginModalOpen(false);
    }
  }, [session, activeSessionCheck]);

  useEffect(() => {
    setMapGpsWatcherReady(false);
  }, [session?.token]);

  useEffect(() => {
    return () => {
      if (resetToastTimeoutRef.current !== null) {
        clearTimeout(resetToastTimeoutRef.current);
      }
      if (testToastTimeoutRef.current !== null) {
        clearTimeout(testToastTimeoutRef.current);
      }
    };
  }, []);

  // Auto-play credits finale when the trip is already ended on app load: once per device and trip (`CreditsAutoPlay`),
  // and at most once per app load. Respects priority flows (intro sequence).
  const creditsAutoPlayReady = Boolean(
    finaleStatus?.ended &&
      mapLoaded &&
      !hasAutoOpenedCredits &&
      !isIntroReplayOpen &&
      !isCreateAccountIntroOpen,
  );
  const autoPlayCredits = useCallback(() => {
    setCreditsTripId(sharedTripId);
    setIsCreditsOpen(true);
    setHasAutoOpenedCredits(true);
  }, [sharedTripId]);

  // Daily-visit scoring: fire once per session token after the session
  // validates. Idempotent + no-op server-side when there is no scoring
  // identity (e.g. a Traveler with developer scoring disabled).
  useEffect(() => {
    if (
      session !== null &&
      activeSessionCheck &&
      typeof activeSessionCheck === "object" &&
      dailyVisitTokenRef.current !== session.token
    ) {
      dailyVisitTokenRef.current = session.token;
      void Promise.resolve()
        .then(() =>
          recordDailyVisit({
            token: session.token,
            localDateKey: getLocalDateKey(),
            ...(sharedTripId ? { tripId: sharedTripId } : {}),
          }),
        )
        .catch(() => {});
    }
  }, [session, activeSessionCheck, recordDailyVisit, sharedTripId]);

  function handleSignIn(
    newSession: StoredSession,
    options?: { playCreateAccountIntro?: boolean },
  ) {
    // Another account signing in over this one (an invite link) leaves this session's trip state behind.
    if (session && session.token !== newSession.token) leaveSessionTrips(session.token);
    setStoredSession(newSession);
    setSession(newSession);
    setIsLoginModalOpen(false);
    setPendingInviteToken(null);
    setPendingResetToken(null);
    setIsCreateAccountIntroOpen(Boolean(options?.playCreateAccountIntro));
    history.replaceState({}, "", window.location.pathname);
  }

  async function handleSignOut() {
    clearLiveSnooze();
    setLiveSharingEnabled(false);
    stopNativeLocationTracking({ clearCredentials: true, pendingSamples: "discard" });
    if (session) void clearLiveTrailCachesForToken(session.token);
    if (session) {
      try {
        if (session.sessionType === "follower") {
          await followerSignOutMutation({ token: session.token });
        } else {
          await signOutMutation({ token: session.token });
        }
      } catch {
        // best-effort server-side cleanup
      }
      leaveSessionTrips(session.token);
    }
    clearStoredSession();
    setSession(null);
    setIsLoginModalOpen(false);
    setIsCreateAccountIntroOpen(false);
    setIsIntroReplayOpen(false);
  }

  function handleLocalSignOut() {
    clearLiveSnooze();
    setLiveSharingEnabled(false);
    stopNativeLocationTracking({ clearCredentials: true, pendingSamples: "discard" });
    if (session) void clearLiveTrailCachesForToken(session.token);
    if (session) leaveSessionTrips(session.token);
    clearStoredSession();
    setSession(null);
    setIsLoginModalOpen(false);
    setIsOptionsOpen(false);
    setIsCreateAccountIntroOpen(false);
    setIsIntroReplayOpen(false);

    if (!session) return;

    const mutation =
      session.sessionType === "follower" ? followerSignOutMutation : signOutMutation;
    mutation({ token: session.token }).catch(() => {
      // best-effort server-side cleanup when the service is reachable again
    });
  }

  function handleLoggedOut() {
    clearLiveSnooze();
    setLiveSharingEnabled(false);
    stopNativeLocationTracking({ clearCredentials: true, pendingSamples: "discard" });
    if (session) void clearLiveTrailCachesForToken(session.token);
    if (session) leaveSessionTrips(session.token);
    clearStoredSession();
    setSession(null);
    setIsLoginModalOpen(false);
    setIsOptionsOpen(false);
    setIsCreateAccountIntroOpen(false);
    setIsIntroReplayOpen(false);
  }

  function openAgentItem(write: AgentWriteAction) {
    setView("map");
    setIsOptionsOpen(false);
    setOptionsDefaultView("options");
    setPreserveDebugContext(false);
    setIsCreditsOpen(false);
    setAgentItem({ ...write });
  }

  function openAiAgents() {
    music.sfx("open");
    setView("map");
    setPreserveDebugContext(false);
    setOptionsDefaultView("ai-agents");
    setIsOptionsOpen(true);
  }

  /** Opens the End Trip sheet. It ends the trip on screen when it opens, so the shared trip is shown first. */
  function openEndTrip(target: "viewed" | "shared") {
    const shell = shellTripRef.current;
    if (target === "shared" && shell?.viewingMode === "private") shell.returnToCurrent();
    endTripTripIdRef.current = (target === "shared" ? sharedTripId : shell?.viewingTripId) ?? undefined;
    setIsEndTripOpen(true);
  }

  function showResetToast(message: string, durationMs = 3600) {
    if (resetToastTimeoutRef.current !== null) {
      clearTimeout(resetToastTimeoutRef.current);
    }
    setResetToastMessage(message);
    resetToastTimeoutRef.current = setTimeout(() => {
      setResetToastMessage(null);
      resetToastTimeoutRef.current = null;
    }, durationMs);
  }

  /**
   * Records a read of the phone's counters across the five resources, logs level changes and toasts
   * the most severe pending escalation. Other pending escalations wait for a later read.
   */
  function handleUsageLedger(ledger: UsageLedger, options?: { reset?: boolean }) {
    // A reset restarts the estimate of what the phone's counters give: Database I/O and Function Calls.
    // The other resources do not start over, so they keep their keys.
    if (options?.reset) {
      clearUsageToastKey();
      clearUsageResourceToastKey("functionCalls");
    }
    const nowMs = Date.now();
    const { baselines, fileBytesAddedThisMonth } = foldUsageBaselines(ledger, nowMs);
    const rows = assessResources({
      ledger,
      nowMs,
      uploadsPaused: getNativePublishingState().phase === "paused",
      baselines,
      fileBytesAddedThisMonth,
      photoEgressBytes: getEgressEstimateBytes(),
      storageModel: USAGE_STORAGE_MODEL,
    });
    // Without a readable month the phone has no estimate, and a toast has no month to be keyed on.
    const readable = rows.every((row) => row.unavailable !== "unreadable-month");
    const worst = readable ? worstResourceLevel(rows) : null;
    const level = worst?.level ?? null;
    setUsage({ ledger, level, resource: worst?.resource });
    if (level !== lastUsageLevelRef.current) {
      const percent = rows.find((row) => row.resource === worst?.resource)?.percent;
      debugLog("info", "App", "usage:status:changed", "gps", {
        from: lastUsageLevelRef.current,
        to: level,
        metric: usageMetric(worst?.resource),
        percent: percent == null ? null : Math.floor(percent),
      });
      lastUsageLevelRef.current = level;
    }
    const pending = readable ? pendingResourceEscalation(rows, ledger.estimate.monthKey, readUsageToastKeyFor) : null;
    if (!pending) return;
    const key = usageToastKey(ledger.estimate.monthKey, pending.level);
    if (pending.resource === "databaseIo") writeUsageToastKey(key);
    else writeUsageResourceToastKey(pending.resource, key);
    const copy = usageResourceCopy(pending.resource, pending.level);
    showResetToast(`${copy.label}: ${copy.message}`, USAGE_TOAST_MS);
    debugLog("warn", "App", "usage:warning:shown", "gps", { level: pending.level, metric: usageMetric(pending.resource) });
  }

  function handleTriggerTestToast() {
    if (testToastTimeoutRef.current !== null) {
      clearTimeout(testToastTimeoutRef.current);
    }
    const message = "This is a test notification for UI verification.";
    setTestToastMessage(message);
    debugLog("info", "App", "action:trigger-test-toast", "ui", { message });
    testToastTimeoutRef.current = setTimeout(() => {
      setTestToastMessage(null);
      testToastTimeoutRef.current = null;
    }, 3200);
  }

  function handleKillGpsServices() {
    const suppressedUntil = Date.now() + GPS_KILL_DURATION_MS;
    debugLog("warn", "App", "gps:developer-kill:requested", "gps", {
      durationMs: GPS_KILL_DURATION_MS,
      suppressedUntil,
    });
    setGpsSuppressedUntil(suppressedUntil);
  }

  function handleEnableGps() {
    debugLog("info", "App", "gps:developer-kill:recovery", "gps", {
      trigger: "manual",
      remainingMs:
        gpsSuppressedUntil === null ? 0 : Math.max(0, gpsSuppressedUntil - Date.now()),
    });
    setGpsSuppressedUntil(null);
  }

  function stopLiveDuringVerification(pendingSamples: "discard" | "preserve") {
    clearLiveSnooze();
    setLiveSharingEnabled(false);
    void stopNativeLocationTracking({ pendingSamples }).catch(() => {});
    if (session) {
      void stopTravelerLocationSharing({ token: session.token }).catch(() => {});
    }
  }

  function handleVerificationLiveToggle() {
    if (!liveSharingEnabled) {
      clearLiveSnooze();
      setLiveSharingEnabled(true);
      return;
    }
    if (
      nativePublishingState.breadcrumbQueueDepth > 0 &&
      (nativePublishingState.phase === "offline" ||
        nativePublishingState.phase === "retrying" ||
        nativePublishingState.phase === "storage-error" ||
        nativePublishingState.phase === "paused" ||
        nativePublishingState.phase === "sign-in-expired")
    ) {
      setIsVerificationPauseOpen(true);
      return;
    }
    stopLiveDuringVerification(
      nativePublishingState.breadcrumbQueueDepth > 0 ? "preserve" : "discard",
    );
  }

  // URL-param screens (no session required)
  // A stored session still being verified falls through to that screen, unless the page needs no session.
  // A reset or invite link in the same URL keeps its screen; the connect page waits until it is done.
  if (
    connectTarget &&
    !pendingResetToken &&
    !pendingInviteToken &&
    (!session || activeSessionCheck !== undefined || "errorCode" in connectTarget || window.top !== window.self)
  ) {
    return (
      <Suspense fallback={<div className="flex h-dvh items-center justify-center">Loading...</div>}>
        <ConnectAgentPage
          target={connectTarget}
          session={session && activeSessionCheck ? { token: session.token, role: activeSessionCheck.role } : null}
          onSignInClick={() => setIsLoginModalOpen(true)}
          onSignOut={() => void handleSignOut()}
          onClose={() => setConnectTarget(null)}
        />
        <LoginModal
          open={isLoginModalOpen}
          onOpenChange={setIsLoginModalOpen}
          onSignIn={handleSignIn}
          initialView="traveler"
        />
      </Suspense>
    );
  }

  if (pendingResetToken) {
    return (
      <Suspense fallback={<div className="flex h-dvh items-center justify-center">Loading...</div>}>
        <AnimatePresence mode="wait">
          <motion.div key="reset" {...PANEL_MOTION}>
            <PasswordResetScreen
              resetToken={pendingResetToken}
              onDone={() => {
                setPendingResetToken(null);
                history.replaceState({}, "", window.location.pathname);
              }}
            />
          </motion.div>
        </AnimatePresence>
      </Suspense>
    );
  }

  if (pendingInviteToken) {
    return (
      <Suspense fallback={<div className="flex h-dvh items-center justify-center">Loading...</div>}>
        <AnimatePresence mode="wait">
          <motion.div key="invite" {...PANEL_MOTION}>
            <InviteRedemptionScreen
              inviteToken={pendingInviteToken}
              onSignIn={(newSession) => handleSignIn(newSession, { playCreateAccountIntro: true })}
              onBack={() => {
                setPendingInviteToken(null);
                history.replaceState({}, "", window.location.pathname);
              }}
            />
          </motion.div>
        </AnimatePresence>
      </Suspense>
    );
  }

  // No session: show landing page
  if (!session) {
    return (
      <>
        <LandingPage onLoginClick={() => setIsLoginModalOpen(true)} />
        <LoginModal
          open={isLoginModalOpen}
          onOpenChange={setIsLoginModalOpen}
          onSignIn={handleSignIn}
        />
      </>
    );
  }

  // Session check still loading
  if (activeSessionCheck === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-muted/30 px-4">
        <div key={sessionRetryNonce} className="grid max-w-sm gap-4 text-center">
          <PendingNotice
            label="Verifying session..."
            pending={activeSessionCheck === undefined}
            className="text-sm text-muted-foreground"
          />
          {nativeVerificationControlAvailable ? (
            <SessionVerificationLiveControl
              live={liveSharingEnabled}
              phase={verificationLiveBootstrap.phase}
              trackingMode={nativeTrackingState.mode}
              publishingPhase={nativePublishingState.phase}
              pendingBreadcrumbs={nativePublishingState.breadcrumbQueueDepth}
              liveTrailEnabled={verificationLiveBootstrap.liveTrailEnabled}
              onToggle={handleVerificationLiveToggle}
            />
          ) : null}
          {sessionCheckIsDelayed ? (
            <div role="status" className="grid gap-3 rounded-md border bg-background p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">
                {isOnline
                  ? "TripCast is still waiting for the service. Your session is being kept on this device."
                  : "Your browser appears to be offline. Your session is being kept on this device."}
              </p>
              <div className="flex justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSessionRetryNonce((value) => value + 1)}
                >
                  Retry
                </Button>
                <Button type="button" variant="outline" onClick={handleLocalSignOut}>
                  Sign out
                </Button>
              </div>
            </div>
          ) : null}
          <PendingBreadcrumbPauseDialog
            open={isVerificationPauseOpen}
            breadcrumbCount={nativePublishingState.breadcrumbQueueDepth}
            onOpenChange={setIsVerificationPauseOpen}
            onKeep={() => stopLiveDuringVerification("preserve")}
            onDiscard={() => stopLiveDuringVerification("discard")}
            phase={nativePublishingState.phase}
          />
        </div>
      </div>
    );
  }

  // Session invalidated on server
  if (activeSessionCheck === null) {
    return (
      <>
        <LandingPage onLoginClick={() => setIsLoginModalOpen(true)} />
        <LoginModal
          open={isLoginModalOpen}
          onOpenChange={setIsLoginModalOpen}
          onSignIn={handleSignIn}
        />
      </>
    );
  }

  const role = activeSessionCheck.role;
  const followerHandle =
    session.sessionType === "follower" ? session.username : undefined;
  // Every signed-in screen shares one trip context. The bridge is its first child, outside the map ErrorBoundary
  // and at the same position on both screens, so a map crash, reset or view change never reconfigures publishing.
  const signedIn = (screen: React.ReactNode) => (
    <TripContextProvider token={session.token} role={role}>
      <LivePublishingBridge token={session.token} role={role} gpsSuppressedUntil={gpsSuppressedUntil} />
      <ShellTripBridge onSharedTrip={reportSharedTrip} shellTripRef={shellTripRef} />
      <CreditsAutoPlay
        ready={creditsAutoPlayReady}
        endedAt={finaleStatus?.endedAt}
        sharedTripId={sharedTripId}
        onPlay={autoPlayCredits}
      />
      {screen}
      {role === "traveler" ? (
        // A failing agent query only silences the notices (and Follow AI Edits with them).
        <ErrorBoundary key={session.token} fallback={null}>
          <AgentWrites token={session.token} onOpen={openAgentItem} onShowAll={openAiAgents} onFollow={setAgentItem} />
        </ErrorBoundary>
      ) : null}
    </TripContextProvider>
  );

  if (view === "follower-management" && role === "traveler") {
    return signedIn(
      <>
        <TravelerThemeBridge token={session.token} role={role} />
        <FeatureBoundary
          resetKeys={[view, session.token]}
          onClose={() => setView("map")}
          title="Follower management hit a problem."
          message="Try again, or go back to the map."
          fallbackClassName="m-4 grid gap-3 rounded-md border bg-background p-4 text-sm shadow-sm"
        >
          <FollowerManagementPage
            token={session.token}
            onBack={() => setView("map")}
          />
        </FeatureBoundary>
      </>
    );
  }

  return signedIn(
    <BackgroundSaveProvider token={session.token}>
    <div className="relative flex flex-col h-dvh">
      <CalmChip />
      <FoldBand />
      <TravelerThemeBridge token={session.token} role={role} />
      <div
        data-header-stack=""
        className={isPickerActive ? "invisible pointer-events-none h-0 overflow-hidden" : undefined}
      >
        <TopBar
          // One mount per session: the trip chip's switch announcer never carries one account's epoch to the next.
          key={session.token}
          role={role}
          onOpenOptions={() => {
            music.sfx("open");
            setPreserveDebugContext(false);
            setOptionsDefaultView("options");
            setIsOptionsOpen(true);
          }}
          onRequestEndCurrentTrip={role === "traveler" ? () => openEndTrip("shared") : undefined}
        />
        <PrivateTripBanner className="tripcast-frame mx-4 mt-2" />

        <ConnectedTripTicker token={session.token} hidden={isCreditsOpen} />
      </div>

        <OptionsSheet
          open={isOptionsOpen}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              music.sfx("close");
              setOptionsDefaultView("options");
              setPreserveDebugContext(false);
            }
            setIsOptionsOpen(nextOpen);
          }}
          defaultView={optionsDefaultView}
          preserveDebugContext={preserveDebugContext}
          session={session}
          role={role}
          onSignOut={handleSignOut}
          onManageFollowers={() => {
            music.sfx("page");
            setIsOptionsOpen(false);
            setView("follower-management");
          }}
          onReplayFollowerTour={() => {
            music.sfx("page");
            setIsOptionsOpen(false);
            setIsIntroReplayOpen(true);
          }}
          onLoggedOut={handleLoggedOut}
          onLocationDataCleared={() => {
            clearLiveSnooze();
            // Wipes the phone's route record (an older iOS build rejects, ignored).
            void clearNativeRouteRecord({}).catch(() => {});
            setLocationResetNonce((value) => value + 1);
          }}
          onTripDataDeleted={() => {
            clearUsageBaselines();
            void clearLiveTrailCachesForToken(session.token);
            setTripDataResetNonce((value) => value + 1);
          }}
          onResetStarted={showResetToast}
          onOpenAgentItem={openAgentItem}
          onTriggerTestToast={handleTriggerTestToast}
          onKillGpsServices={handleKillGpsServices}
          onEndTrip={role === "traveler" ? () => { setIsOptionsOpen(false); openEndTrip("viewed"); } : undefined}
          onViewCredits={() => { setIsOptionsOpen(false); setCreditsTripId(undefined); setIsCreditsOpen(true); }}
          usage={role === "traveler" ? usage : undefined}
          onUsageLedger={role === "traveler" ? handleUsageLedger : undefined}
        />

      {role === "traveler" && (
        <Suspense fallback={null}>
          <EndTripSheet
            token={session.token}
            open={isEndTripOpen}
            onOpenChange={setIsEndTripOpen}
            onViewCredits={() => {
              setIsEndTripOpen(false);
              // The trip just ended, which may no longer be the trip on screen.
              setCreditsTripId(endTripTripIdRef.current);
              setIsCreditsOpen(true);
            }}
          />
        </Suspense>
      )}

      {isCreditsOpen && (
        <Suspense fallback={null}>
          <CreditsOverlay
            token={session.token}
            role={role}
            tripId={creditsTripId}
            onClose={() => setIsCreditsOpen(false)}
          />
        </Suspense>
      )}

      <ErrorBoundary
        resetKeys={[session.token, role, locationResetNonce, tripDataResetNonce]}
        onReset={disarmCrash}
        onError={(error, info) => {
          // The finale overlay renders above this boundary; if the map fails it
          // would block the fallback's buttons, so dismiss it on any map error.
          setIsCreditsOpen(false);
          const err = error instanceof Error ? error : null;
          debugLog("error", "App", "react:map-boundary-error", "error", {
            message: err?.message ?? String(error),
            name: err?.name ?? typeof error,
            stack: err?.stack?.slice(0, 400),
            componentStack: info.componentStack?.slice(0, 400),
          });
        }}
        fallbackRender={(props) => <MapErrorFallback {...props} />}
      >
        {/* Dev tool: lets the "Crash App" Option (or window.tripcast.crash()) trip
            this boundary's full-screen fallback. Retry recovers via resetKeys. */}
        <CrashOnDemand />
        <TripUnavailableBoundary>
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-full min-h-[200px]">
              Loading map...
            </div>
          }
        >
          <TripMap
            token={session.token}
            role={role}
            agentItem={agentItem}
            onAgentItemTaken={() => setAgentItem(null)}
            locationResetNonce={locationResetNonce}
            tripDataResetNonce={tripDataResetNonce}
            gpsSuppressedUntil={gpsSuppressedUntil}
            onEnableGps={handleEnableGps}
            finaleReplayActive={isCreditsOpen}
            onMapLoaded={() => setMapLoaded(true)}
            onGpsWatcherReady={() => setMapGpsWatcherReady(true)}
            onPickerActiveChange={setIsPickerActive}
            onOpenDebugPanel={() => {
              music.sfx("open");
              setPreserveDebugContext(true);
              setOptionsDefaultView("debug-logs");
              setIsOptionsOpen(true);
            }}
          />
        </Suspense>
        </TripUnavailableBoundary>
      </ErrorBoundary>

      <FollowerTripNotice
        onSwitch={() => {
          // The Follower's trip changed: sheets and the credits replay of the old trip close (the map resets itself).
          setIsOptionsOpen(false);
          setIsCreditsOpen(false);
        }}
      />

      {isCreateAccountIntroOpen ? (
        <CreateAccountIntroFlow
          token={session.token}
          role={role}
          accountLabel={followerHandle}
          userHandle={followerHandle ?? "you"}
          travelerName="the Traveler"
          onDone={() => setIsCreateAccountIntroOpen(false)}
        />
      ) : null}

      {isIntroReplayOpen ? (
        <IntroSequence
          role={role}
          accountLabel={followerHandle}
          userHandle={followerHandle ?? "you"}
          travelerName="the Traveler"
          source="options-replay"
          onDone={() => {
            markLocalIntroSeen(role, followerHandle);
            setIsIntroReplayOpen(false);
          }}
        />
      ) : null}
      <Toasts resetToastMessage={resetToastMessage} testToastMessage={testToastMessage} />
    </div>
    </BackgroundSaveProvider>
  );
}

/**
 * The Traveler's agent notices and Follow AI Edits, on one listener for agent writes (the toasts own it): each new write
 * is shown as a toast, and handed to the follow queue, which opens it on the map in turn while Follow AI Edits is on.
 */
function AgentWrites({ token, onOpen, onShowAll, onFollow }: {
  token: string;
  onOpen: (write: AgentWriteAction) => void;
  onShowAll: () => void;
  onFollow: (request: AgentOpenRequest) => void;
}) {
  const { viewingTripId } = useOptionalTripContext();
  const push = useFollowQueue((write, follow) => {
    const elsewhere = viewingTripId !== null && write.tripId !== null && write.tripId !== viewingTripId;
    // A deleted Story leaves nothing to open: the queue moves straight on to the next write.
    if (NOTHING_TO_OPEN.has(write.tool) || !getFollowEdits() || (elsewhere && !getSwitchTrips())) return false;
    onFollow({ ...write, follow });
    return true;
  });
  return <AgentWriteToasts token={token} onOpen={onOpen} onShowAll={onShowAll} onFollow={push} />;
}

function Toasts({ resetToastMessage, testToastMessage }: { resetToastMessage: string | null, testToastMessage: string | null }) {
  return (
      <AnimatePresence>
        {resetToastMessage ? (
          <motion.div
            key="reset-toast"
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            role="status"
            className="fixed left-1/2 top-[calc(4rem+env(safe-area-inset-top,0px))] z-[60] max-w-[calc(100%-24px)] -translate-x-1/2 rounded-md border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-950 shadow-lg dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100"
          >
            {resetToastMessage}
          </motion.div>
        ) : null}

        {testToastMessage ? (
          <motion.div
            key="test-toast"
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" as const }}
            role="status"
            className="fixed left-1/2 top-[calc(0.5rem+env(safe-area-inset-top,0px))] z-[60] flex max-w-[calc(100%-8rem)] -translate-x-1/2 items-center gap-2.5 rounded-md bg-[var(--ink-1)] px-4 py-2.5 text-[var(--ink-on-dark)] shadow-lg"
          >
            <div className="text-sm font-semibold">{testToastMessage}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
  );
}
