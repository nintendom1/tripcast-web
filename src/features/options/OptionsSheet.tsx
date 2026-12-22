import { useState, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { useTripMutation, useTripQuery } from "../../convex/useTrip";
import { PrivateTripTargetLabel } from "../trips/privateTripView";
import { useOptionalTripContext } from "../../providers/TripContextProvider";
import { pinnedTripArgs, useReportTripGone } from "./pinnedTrip";
import {
  BookOpen,
  Bell,
  Bomb,
  Bot,
  Bug,
  PackageMinus,
  MapPinMinus,
  ChevronRight,
  Database,
  Download,
  Eye,
  EyeOff,
  Flag,
  LogOut,
  MapPin,
  Play,
  RadioTower,
  Route,
  Shield,
  ShieldAlert,
  Trophy,
  Moon,
  Sun,
  SunMoon,
  TriangleAlert,
  User,
  UserRoundPen,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react";
import DebugPanel from "../../debug/DebugPanel";
import type { DebugLogger } from "../../debug/useDebugLogger";
import { useDebugLogger } from "../../debug/useDebugLogger";
import { logMapEvent } from "../../debug/debugLogger";
import { useTheme } from "../../providers/ThemeProvider";
import { useActiveUiContext } from "../../debug/useActiveUiContext";
import { tripcastApi, type AgentWriteAction } from "../../convex/tripcastApi";
import { useEgressEstimateBytes } from "../../lib/egressMeter";
import { foldUsageBaselines, saveUsageBaseline, useUsageBaselines } from "../../lib/usageBaselines";
import type {
  MissionModerationMode,
  MissionRateLimitPreset,
} from "../../convex/tripcastApi";
import type { ReadingSpeed } from "../../providers/ReadingSpeedProvider";
import {
  Sheet,
  SheetBackButton,
  SheetBody,
  SheetCloseButton,
  SheetContent,
  SheetTitle,
} from "../../components/ui/sheet";
import { FeatureBoundary } from "../../components/resilience/FeatureBoundary";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import type { StoredSession } from "../../lib/auth";
import { cn } from "@/lib/utils";
import { useMusicSafe } from "../../providers/MusicProvider";
import { useReadingSpeedSafe } from "../../providers/ReadingSpeedProvider";
import CreateInviteControl from "../followers/CreateInviteControl";
import { EmergencyResetContent } from "../privacy/EmergencyResetSheet";
import { eraseAllApplies } from "../privacy/eraseAllTrips";
import TravelFundsSheet from "../travelfunds/TravelFundsSheet";
import BulkImportSheet from "./BulkImportSheet";
import BulkExportSheet from "./BulkExportSheet";
import MysteryMissionsSheet from "./MysteryMissionsSheet";
import TrailCompressionReview from "./TrailCompressionReview";
import ReplayImagePreparationSheet from "./ReplayImagePreparationSheet";
import DeveloperMysteryPinSheet from "./DeveloperMysteryPinSheet";
import QuickActivitySettingsView from "./QuickActivitySettings";
import { TERMS } from "../../copy/terminology";
import { triggerMapCooldown } from "../map/mapService";
import { triggerCrash } from "../../debug/crashTrigger";
import { IosSideloadProfileCountdown } from "./SideloadProfileCountdownRow";
import { AppVersionSection } from "./AppVersionSection";
import { LiveGpsSettings } from "./LiveGpsSettings";
import { isAdaptiveLocationAvailable } from "../../native/locationWatcher";
import { nativeLocationManager } from "../../native/nativeLocationManager";
import { useNativePublishingState } from "../../native/nativePublishingState";
import { ConvexUsageScreen } from "./ConvexUsageScreen";
import AiAgentsPanel from "../agents/AiAgentsPanel";
import { useLiveConnectionCount } from "../agents/useLiveConnectionCount";
import { ErrorBoundary } from "react-error-boundary";
import { usageResourceCopy, type UsageResource } from "../../lib/usageResources";
import {
  USAGE_LEVEL_COPY,
  USAGE_STORAGE_MODEL,
  type UsageLedger,
  type UsageLevel,
  type UsageReading,
} from "../../lib/usageWarning";
import { OptionsSection, OptionsGroup, OptionsSwitchRow, OptionsSegmentedControl, InfoRow, OptionsRow } from "./OptionsRows";
import { FollowerCutoffSection } from "./FollowerCutoffSection";
import { TravelerTimezoneSection } from "./TravelerTimezoneSection";
import { LiveTrailSettingsSheet } from "./LiveTrailSettingsSheet";
import { CloakingPinsSheet } from "./CloakingPinsSheet";
import { TripTickerSettings } from "./TripTickerSettings";

type OptionsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultView?: OptionsView;
  session: StoredSession;
  role: "traveler" | "follower";
  onSignOut: () => void;
  onManageFollowers: () => void;
  onReplayFollowerTour: () => void;
  onLoggedOut: () => void;
  onLocationDataCleared: () => void;
  onTripDataDeleted: () => void;
  onResetStarted: (message: string) => void;
  onTriggerTestToast?: () => void;
  onKillGpsServices?: () => void;
  /** Traveler-only: open the End Trip flow (handled on the map). */
  onEndTrip?: () => void;
  /** Either role: open the full-screen trip credits. */
  onViewCredits?: () => void;
  /** Traveler-only: show the item of an agent write, after Options closes. */
  onOpenAgentItem?: (action: AgentWriteAction) => void;
  /** Traveler-only: the phone's last usage reading; `undefined` until read, and for Followers. */
  usage?: UsageReading;
  /** Traveler-only: reports a fresh read of the phone's counters from the Convex Usage screen. */
  onUsageLedger?: (ledger: UsageLedger, options?: { reset?: boolean }) => void;
  preserveDebugContext?: boolean;
};

export type OptionsView = "options" | "emergency-reset" | "travel-funds" | "live-trail" | "live-gps" | "bulk-import" | "bulk-export" | "mystery-missions" | "debug-logs" | "cloaking-pins" | "follower-cutoff" | "trip-ticker" | "quick-activities" | "convex-usage" | "ai-agents";
/** The card on an Options page sits below the header with the page's side gutter. */
const PAGE_ERROR_CARD_CLASS = "m-4 grid gap-3 rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] p-3 text-sm shadow-lg";
/** Bulk Import/Export are separate sheets, so their card floats over the screen instead of sitting in a page. */
const BULK_ERROR_CARD_CLASS = "fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 grid gap-3 rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] p-3 text-sm shadow-lg";

/** The page name shown on an Options error card; the same names the page headers use. */
function optionsPageTitle(view: OptionsView): string {
  switch (view) {
    case "travel-funds": return TERMS.travelFunds;
    case "trip-ticker": return "Trip Ticker";
    case "live-trail": return "Live Trail";
    case "live-gps": return "Adaptive Background GPS";
    case "cloaking-pins": return "Cloaking Zones";
    case "follower-cutoff": return "Follower content cutoff";
    case "quick-activities": return "Quick Activities";
    case "debug-logs": return TERMS.debugLog;
    case "convex-usage": return "Convex Usage";
    case "ai-agents": return "AI agents";
    case "emergency-reset": return TERMS.emergencyReset;
    case "bulk-import": return "Bulk Import";
    case "bulk-export": return "Bulk Export";
    default: return TERMS.options;
  }
}

const MODERATION_OPTIONS: { value: MissionModerationMode; label: string; desc: string }[] = [
  { value: "manual_review", label: "Manual review", desc: "You approve each mission before it is visible." },
  { value: "auto_publish", label: "Auto-publish", desc: "Follower proposals appear immediately." },
];

const RATE_LIMIT_OPTIONS: { value: MissionRateLimitPreset; label: string }[] = [
  { value: "off", label: "No per-follower limit" },
  { value: "per_second", label: "1 per second" },
  { value: "per_minute", label: "1 per minute" },
  { value: "per_hour", label: "1 per hour" },
  { value: "per_day", label: "1 per day" },
];

export const SOUNDTRACK_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "song4_day", label: "Day" },
  { value: "song4_night", label: "Night" },
  { value: "song7_story", label: "Story" },
  { value: "song8_trophy", label: "Trophy" },
  { value: "song6_vote", label: "Vote" },
  { value: "song9_intro", label: "Hello" },
  { value: "song10_credits", label: "Finale" },
] as const;

const optionsContentFrameClass = "mx-auto w-full max-w-[1024px] px-4 sm:px-8 lg:px-10";

function OptionsContentFrame({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(optionsContentFrameClass, className)}>
      {children}
    </div>
  );
}

function AppearanceSection() {
  const theme = useTheme();
  const { mode, setMode, resolvedTheme } = theme;

  return (
    <OptionsSection label="Appearance">
      <OptionsGroup>
        <div className="grid gap-3 p-4 sm:p-5">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setMode("meadow")}
              aria-pressed={mode === "meadow"}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-sm font-semibold transition-all",
                mode === "meadow"
                  ? "bg-[var(--ink-1)] text-[var(--bg-paper)] shadow-sm"
                  : "bg-[var(--meter-track)] text-[var(--ink-2)] hover:bg-[var(--bg-card)]",
              )}
            >
              <Sun className="h-4 w-4" aria-hidden />
              Light
            </button>
            <button
              type="button"
              onClick={() => setMode("constellation")}
              aria-pressed={mode === "constellation"}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-sm font-semibold transition-all",
                mode === "constellation"
                  ? "bg-[var(--ink-1)] text-[var(--bg-paper)] shadow-sm"
                  : "bg-[var(--meter-track)] text-[var(--ink-2)] hover:bg-[var(--bg-card)]",
              )}
            >
              <Moon className="h-4 w-4" aria-hidden />
              Dark
            </button>
            <button
              type="button"
              onClick={() => setMode("auto")}
              aria-pressed={mode === "auto"}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-sm font-semibold transition-all",
                mode === "auto"
                  ? "bg-[var(--ink-1)] text-[var(--bg-paper)] shadow-sm"
                  : "bg-[var(--meter-track)] text-[var(--ink-2)] hover:bg-[var(--bg-card)]",
              )}
            >
              <SunMoon className="h-4 w-4" aria-hidden />
              Auto
            </button>
          </div>
          {mode === "auto" ? (
            <p className="text-center text-xs font-medium text-[var(--ink-3)]">
              Using {resolvedTheme === "meadow" ? "Light" : "Dark"} mode based on the Traveler's local day/night time.
            </p>
          ) : null}
        </div>
      </OptionsGroup>
    </OptionsSection>
  );
}

function MissionSettingsSection({ token }: { token: string }) {
  // Per-trip: written to the trip captured when this section mounted (per open); the read is pinned to it.
  const updateSettings = useTripMutation(tripcastApi.missionSettings.travelerUpdateMissionSettings);
  const reportSettingsGone = useReportTripGone(updateSettings.target);
  const settings = useTripQuery(tripcastApi.missionSettings.travelerGetMissionSettings, {
    token,
    ...pinnedTripArgs(updateSettings.target),
  });
  const [error, setError] = useState<string | null>(null);

  async function handleModerationChange(mode: MissionModerationMode) {
    setError(null);
    try {
      await updateSettings({ token, moderationMode: mode });
    } catch (e) {
      reportSettingsGone(e);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleRateLimitChange(preset: MissionRateLimitPreset) {
    setError(null);
    try {
      await updateSettings({ token, rateLimitPreset: preset });
    } catch (e) {
      reportSettingsGone(e);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const currentMode = settings?.moderationMode ?? "manual_review";
  const currentPreset = settings?.rateLimitPreset ?? "per_second";

  return (
    <OptionsSection label={TERMS.missions}>
      <OptionsGroup>
        <div className="grid gap-3 p-4 sm:p-5">
          <PrivateTripTargetLabel target={updateSettings.target} />
          <p className="text-base font-semibold text-[var(--ink-1)]">Proposal moderation</p>
          {MODERATION_OPTIONS.map((opt) => (
            <label key={opt.value} className="flex cursor-pointer items-start gap-3 text-sm text-[var(--ink-2)]">
              <input
                type="radio"
                name="moderation-mode"
                value={opt.value}
                checked={currentMode === opt.value}
                onChange={() => handleModerationChange(opt.value)}
                className="mt-1"
                style={{ accentColor: "var(--flag)" }}
              />
              <span>
                <span className="block font-semibold text-[var(--ink-1)]">{opt.label}</span>
                <span className="text-xs">{opt.desc}</span>
              </span>
            </label>
          ))}
        </div>

        <label className="grid gap-2 p-4 text-sm font-semibold text-[var(--ink-1)] sm:p-5">
          Per-follower proposal rate limit
          <select
            value={currentPreset}
            onChange={(e) => handleRateLimitChange(e.target.value as MissionRateLimitPreset)}
            className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
          >
            {RATE_LIMIT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <span className="text-xs font-normal text-[var(--ink-3)]">Hard cap: 300 proposals per trip per day.</span>
        </label>
      </OptionsGroup>

      {error ? <p className="text-xs text-[var(--ink-danger)]" role="alert">{error}</p> : null}
    </OptionsSection>
  );
}

const USAGE_LEVEL_TONE: Record<UsageLevel, string> = {
  ok: "text-[var(--ink-3)]",
  warn: "text-[var(--amber-2)]",
  critical: "text-[var(--danger)]",
  paused: "text-[var(--danger)]",
};

/** The Developer row; for a Traveler its detail is the estimate level. */
export function ConvexUsageOptionsRow({
  role,
  usage,
  countersAvailable,
  onClick,
}: {
  role: "traveler" | "follower";
  usage: UsageReading | undefined;
  /** This device can read the phone's counters (iOS app). */
  countersAvailable: boolean;
  onClick: () => void;
}) {
  const detail = role === "follower"
    ? "Photo download estimate"
    : !countersAvailable
      ? "No estimate on this device"
      : !usage
        ? "Loading"
        : usage.level === null
          ? "No estimate on this device"
          : USAGE_LEVEL_COPY[usage.level].label;
  return <OptionsRow icon={Database} title="Convex Usage" detail={detail} onClick={onClick} />;
}

/**
 * Traveler-only line at the top of Options while the worst estimate is at warn, critical or
 * paused; its message names `resource` (unset means Database I/O).
 */
export function ConvexUsageStatusLine({
  level,
  resource,
  onOpen,
}: {
  level: UsageLevel | null;
  resource?: UsageResource;
  onOpen: () => void;
}) {
  if (level === null || level === "ok") return null;
  const tone = USAGE_LEVEL_TONE[level];
  const copy = usageResourceCopy(resource, level);
  return (
    <button
      type="button"
      data-convex-usage-status-line=""
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] px-4 py-3 text-left shadow-sm transition-colors hover:bg-[var(--meter-track)]/40"
    >
      <TriangleAlert className={cn("h-5 w-5 shrink-0", tone)} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-semibold", tone)}>Convex Usage: {copy.label}</span>
        <span className="block text-sm text-[var(--ink-3)]">{copy.message}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ink-3)]" aria-hidden />
    </button>
  );
}

/** Traveler only; the second line counts the connections that have not ended. */
function AiAgentsOptionsRow({ token, onClick }: { token: string; onClick: () => void }) {
  const summary = useQuery(tripcastApi.agentConnections.travelerGetAgentSummary, { token });
  // Counted at the clock and again at the next end time, so a connection that ends while Options is open drops out.
  const connected = useLiveConnectionCount(summary?.connections);
  const detail = connected === undefined ? "Loading…" : connected === 0 ? "None connected" : `${connected} connected`;
  return <OptionsRow icon={Bot} title="AI agents" detail={detail} onClick={onClick} />;
}

function ConvexUsageView({
  token,
  role,
  usage,
  onUsageLedger,
  log,
}: {
  token: string;
  role: "traveler" | "follower";
  usage: UsageReading | undefined;
  onUsageLedger?: (ledger: UsageLedger, options?: { reset?: boolean }) => void;
  log: DebugLogger;
}) {
  const photoEgressBytes = useEgressEstimateBytes();
  const { baselines, fileBytesAddedThisMonth } = useUsageBaselines();
  const uploadsPaused = useNativePublishingState().phase === "paused";
  const countersAvailable = role === "traveler" && isAdaptiveLocationAvailable();
  const [ledger, setLedger] = useState<UsageLedger | null | undefined>(countersAvailable ? usage?.ledger : null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  function applyLedger(next: UsageLedger, options?: { reset?: boolean }) {
    setLedger(next);
    setNowMs(Date.now());
    onUsageLedger?.(next, options);
  }

  // Counters and the estimate are read when the screen opens and after a reset; never polled.
  useEffect(() => {
    if (!countersAvailable) return;
    let cancelled = false;
    nativeLocationManager.getUsageLedger()
      .then((next) => {
        if (!cancelled) applyLedger(next);
      })
      .catch(() => {
        // Keep the last good reading.
        if (!cancelled) setLedger((current) => current ?? null);
      });
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countersAvailable]);

  return (
    <>
      <ConvexUsageScreen
        role={role}
        agentWarningToken={token}
        ledger={ledger}
        storageModel={USAGE_STORAGE_MODEL}
        photoEgressBytes={photoEgressBytes}
        nowMs={nowMs}
        uploadsPaused={uploadsPaused}
        onResetCounters={() => setIsResetConfirmOpen(true)}
        baselines={role === "traveler" ? baselines : undefined}
        fileBytesAddedThisMonth={role === "traveler" ? fileBytesAddedThisMonth : undefined}
        onSaveBaseline={role === "traveler" ? (kind, bytes) => saveUsageBaseline(kind, bytes) : undefined}
      />
      <ConfirmModal
        open={isResetConfirmOpen}
        onOpenChange={setIsResetConfirmOpen}
        title="Reset usage counters?"
        description="This clears the hourly upload counters and this month's usage estimate on this phone, and lifts an upload pause. Saved GPS points are not affected."
        confirmLabel="Reset counters"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          log.logUi("action:convex-usage:reset-counters");
          const previous = ledger;
          setLedger(undefined);
          // The reset wipes the hourly counters, so first keep the hours counted since the last read in
          // the baseline: from a fresh read, or from the last ledger if that read fails.
          nativeLocationManager.getUsageLedger()
            .then(
              (fresh) => { foldUsageBaselines(fresh, Date.now(), { closeOpenHour: true }); },
              () => { if (previous) foldUsageBaselines(previous, nowMs, { closeOpenHour: true }); },
            )
            .then(() => nativeLocationManager.resetUsageLedger())
            .then((next) => applyLedger(next, { reset: true }))
            .catch(() => setLedger(previous ?? null));
        }}
      />
    </>
  );
}

function DeveloperScoringToggle({ token }: { token: string }) {
  const settings = useQuery(tripcastApi.scoring.travelerGetScoringSettings, { token });
  const setDeveloperScoring = useMutation(tripcastApi.scoring.travelerSetDeveloperScoring);
  const [error, setError] = useState<string | null>(null);
  const enabled = settings?.developerScoringEnabled ?? false;

  async function handleToggle() {
    setError(null);
    try {
      await setDeveloperScoring({ token, enabled: !enabled });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div>
      <OptionsSwitchRow
        icon={Trophy}
        title="Earn Follower points as Traveler"
        detail="Developer testing only. Lets the Traveler test achievement toasts and score UI."
        checked={enabled}
        onChange={handleToggle}
      />
      {error ? <p className="text-xs text-[var(--ink-danger)]" role="alert">{error}</p> : null}
    </div>
  );
}

function FollowerAttributionToggle({ token }: { token: string }) {
  const settings = useQuery(tripcastApi.attributions.getMyAttributionSettings, { token });
  const setShowAttribution = useMutation(tripcastApi.attributions.setShowAttribution);
  const [error, setError] = useState<string | null>(null);
  const enabled = settings?.showAttribution ?? true;

  async function handleToggle() {
    setError(null);
    try {
      await setShowAttribution({ token, showAttribution: !enabled });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div>
      <OptionsSwitchRow
        icon={Eye}
        title="Show my attribution"
        detail="When off, your name is hidden from public Mission and Story credit, but you can still earn points."
        checked={enabled}
        onChange={handleToggle}
      />
      {error ? <p className="text-xs text-[var(--ink-danger)]" role="alert">{error}</p> : null}
    </div>
  );
}

export default function OptionsSheet({
  open,
  onOpenChange,
  defaultView,
  session,
  role,
  onSignOut,
  onManageFollowers,
  onReplayFollowerTour,
  onLoggedOut,
  onLocationDataCleared,
  onTripDataDeleted,
  onResetStarted,
  onTriggerTestToast,
  onKillGpsServices,
  onEndTrip,
  onViewCredits,
  onOpenAgentItem,
  usage,
  onUsageLedger,
  preserveDebugContext = false,
}: OptionsSheetProps) {
  const [view, setView] = useState<OptionsView>("options");
  const [isEmergencyResetPending, setIsEmergencyResetPending] = useState(false);
  const [isKillGpsConfirmOpen, setIsKillGpsConfirmOpen] = useState(false);
  const music = useMusicSafe();
  const log = useDebugLogger("OptionsSheet", "src/features/options/OptionsSheet.tsx");
  useActiveUiContext(open, {
    sheetName: "OptionsSheet",
    label: "Options",
    view,
    source: "topbar:options",
    sourceLabel: "Options button",
    file: "src/features/options/OptionsSheet.tsx",
  }, {
    enabled: !preserveDebugContext,
    boundsSelector: "[data-role='options-sheet']",
  });

  useEffect(() => {
    log.logInteraction(open ? "sheet:open" : "sheet:close");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open && defaultView && defaultView !== "options") {
      setView(defaultView);
    }
  }, [open, defaultView]);

  function navigateTo(next: OptionsView) {
    log.logInteraction("view:change", { from: view, to: next });
    setView(next);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && view === "emergency-reset" && isEmergencyResetPending) return;
    if (!nextOpen) log.logInteraction("sheet:close", { trigger: "backdrop" });
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setView("options");
      setIsEmergencyResetPending(false);
    }
  }

  function handleSignOut() {
    log.logUi("action:sign-out", { role });
    handleOpenChange(false);
    onSignOut();
  }

  function handleEmergencyResetClose() {
    onOpenChange(false);
    navigateTo("options");
    setIsEmergencyResetPending(false);
  }

  return (
    <>
      <Sheet open={open && view !== "bulk-import" && view !== "bulk-export"} onOpenChange={handleOpenChange}>
        <SheetContent
          side="bottom"
          data-role="options-sheet"
          className={cn(
            // Set to fixed height to prevent layout shifts when logs populate (Issue 3)
            "h-[88dvh] rounded-t-[var(--radius-sheet)] border-0 bg-[var(--bg-paper)] shadow-[var(--shadow-sheet)]",
            view === "debug-logs" && "overflow-hidden",
          )}
        >
          {view === "travel-funds" ? (
            <SubViewHeader
              title={TERMS.travelFunds}
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "trip-ticker" ? (
            <SubViewHeader
              title="Trip Ticker"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "live-trail" ? (
            <SubViewHeader
              title="Live Trail"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "live-gps" ? (
            <SubViewHeader
              title="Adaptive Background GPS"
              onBack={() => { music.sfx("page"); navigateTo("live-trail"); }}
            />
          ) : view === "cloaking-pins" ? (
            <SubViewHeader
              title="Cloaking Zones"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "follower-cutoff" ? (
            <SubViewHeader
              title="Follower content cutoff"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "quick-activities" ? (
            <SubViewHeader
              title="Quick Activities"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "emergency-reset" ? (
            <FeatureBoundary
              title={`${optionsPageTitle(view)} hit a problem.`}
              resetKeys={[view, session.token]}
              fallbackClassName={PAGE_ERROR_CARD_CLASS}
              onClose={handleEmergencyResetClose}
            >
              <EmergencyResetContent
                token={session.token}
                onClose={handleEmergencyResetClose}
                onLoggedOut={onLoggedOut}
                onLocationDataCleared={onLocationDataCleared}
                onTripDataDeleted={onTripDataDeleted}
                onResetStarted={onResetStarted}
                onPendingChange={setIsEmergencyResetPending}
              />
            </FeatureBoundary>
          ) : view === "debug-logs" ? (
            <SubViewHeader
              title={TERMS.debugLog}
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "convex-usage" ? (
            <SubViewHeader
              title="Convex Usage"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : view === "ai-agents" ? (
            <SubViewHeader
              title="AI agents"
              onBack={() => { music.sfx("page"); navigateTo("options"); }}
            />
          ) : (
            <div className="relative">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-[var(--header-gradient)]" />
              <OptionsHomeHeader role={role} />
            </div>
          )}

          {/* One card per page: the header above and Back keep working. On the home page Close closes Options (going back would loop). */}
          <FeatureBoundary
            title={`${optionsPageTitle(view)} hit a problem.`}
            resetKeys={[view, session.token]}
            fallbackClassName={PAGE_ERROR_CARD_CLASS}
            onClose={() => {
              music.sfx("page");
              if (view === "options") handleOpenChange(false);
              else navigateTo("options");
            }}
          >
            {view === "travel-funds" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <TravelFundsSheet
                    token={session.token}
                    onClose={() => { music.sfx("page"); navigateTo("options"); }}
                    debugSource={{ source: "options:travel-funds", sourceLabel: "Options -> Travel Funds" }}
                  />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "trip-ticker" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <TripTickerSettings token={session.token} />
                </OptionsContentFrame>
              </SheetBody>

            ) : view === "live-trail" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <LiveTrailSettingsSheet
                    token={session.token}
                    log={log}
                    onLiveGps={() => { music.sfx("page"); navigateTo("live-gps"); }}
                  />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "live-gps" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <LiveGpsSettings />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "cloaking-pins" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <CloakingPinsSheet token={session.token} log={log} />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "follower-cutoff" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <FollowerCutoffSection token={session.token} log={log} />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "quick-activities" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <QuickActivitySettingsView token={session.token} />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "convex-usage" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <ConvexUsageView token={session.token} role={role} usage={usage} onUsageLedger={onUsageLedger} log={log} />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "ai-agents" && role === "traveler" ? (
              <SheetBody className="p-0">
                <OptionsContentFrame className="py-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                  <AiAgentsPanel
                    token={session.token}
                    onOpenItem={(action) => {
                      log.logUi("action:ai-agents:open-item", { tool: action.tool });
                      handleOpenChange(false);
                      onOpenAgentItem?.(action);
                    }}
                  />
                </OptionsContentFrame>
              </SheetBody>
            ) : view === "options" ? (
              <OptionsHome
                role={role}
                log={log}
                session={session}
                onSignOut={handleSignOut}
                onManageFollowers={onManageFollowers}
                onReplayFollowerTour={onReplayFollowerTour}
                onTravelFunds={() => { music.sfx("page"); navigateTo("travel-funds"); }}
                onLiveTrail={() => { music.sfx("page"); navigateTo("live-trail"); }}
                onTripTicker={() => { music.sfx("page"); navigateTo("trip-ticker"); }}
                onCloakingPins={() => { music.sfx("page"); navigateTo("cloaking-pins"); }}
                onBulkImport={() => { music.sfx("page"); navigateTo("bulk-import"); }}
                onBulkExport={() => { music.sfx("page"); navigateTo("bulk-export"); }}
                onEmergencyReset={() => { music.sfx("page"); navigateTo("emergency-reset"); }}
                onFollowerCutoff={() => { music.sfx("page"); navigateTo("follower-cutoff"); }}
                onQuickActivities={() => { music.sfx("page"); navigateTo("quick-activities"); }}
                onDebugLogs={() => { music.sfx("page"); navigateTo("debug-logs"); }}
                usage={usage}
                onConvexUsage={() => { music.sfx("page"); navigateTo("convex-usage"); }}
                onAiAgents={() => { music.sfx("page"); navigateTo("ai-agents"); }}
                onTriggerTestToast={onTriggerTestToast}
                onKillGpsServices={onKillGpsServices ? () => {
                  log.logUi("action:developer-kill-gps:open-confirmation");
                  setIsKillGpsConfirmOpen(true);
                } : undefined}
                onEndTrip={onEndTrip ? () => { music.sfx("page"); handleOpenChange(false); onEndTrip(); } : undefined}
                onViewCredits={onViewCredits ? () => { music.sfx("page"); handleOpenChange(false); onViewCredits(); } : undefined}
              />
            ) : view === "debug-logs" ? (
              <SheetBody className="min-h-0 overflow-hidden p-0">
                <DebugPanel token={session?.token} role={role} />
              </SheetBody>
            ) : null}
          </FeatureBoundary>
        </SheetContent>
      </Sheet>

      <ConfirmModal
        open={isKillGpsConfirmOpen}
        onOpenChange={setIsKillGpsConfirmOpen}
        title="Kill GPS services for 30 seconds?"
        description="TripCast will stop GPS now but keep LIVE selected. GPS restarts automatically after 30 seconds unless you force-close the app, and you can restart it sooner from the map banner."
        confirmLabel="Kill GPS"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          log.logUi("action:developer-kill-gps:confirm", { durationMs: 30_000 });
          handleOpenChange(false);
          onKillGpsServices?.();
        }}
      />

      {role === "traveler" && open && view === "bulk-import" ? (
        <FeatureBoundary
          title={`${optionsPageTitle(view)} hit a problem.`}
          resetKeys={[view, session.token]}
          fallbackClassName={BULK_ERROR_CARD_CLASS}
          onClose={() => {
            music.sfx("page");
            navigateTo("options");
            onOpenChange(true);
          }}
        >
          <BulkImportSheet
            open={true}
            token={session.token}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) {
                music.sfx("page");
                navigateTo("options");
                onOpenChange(true);
              }
            }}
          />
        </FeatureBoundary>
      ) : null}

      {role === "traveler" && open && view === "bulk-export" ? (
        <FeatureBoundary
          title={`${optionsPageTitle(view)} hit a problem.`}
          resetKeys={[view, session.token]}
          fallbackClassName={BULK_ERROR_CARD_CLASS}
          onClose={() => {
            music.sfx("page");
            navigateTo("options");
            onOpenChange(true);
          }}
        >
          <BulkExportSheet
            open={true}
            token={session.token}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) {
                music.sfx("page");
                navigateTo("options");
                onOpenChange(true);
              }
            }}
          />
        </FeatureBoundary>
      ) : null}
    </>
  );
}

function MapSettingsSection({ token, role }: { token: string; role: "traveler" | "follower" }) {
  // Per-trip (Follower path visibility): written to the trip captured when this section mounted (per open); the Traveler
  // read is pinned to it. A Follower's read is untouched: the server resolves it to the shared trip.
  const updatePreferences = useTripMutation(tripcastApi.travelerPreferences.travelerUpdatePreferences);
  const preferences = useTripQuery(
    tripcastApi.travelerPreferences.travelerGetPreferences,
    role === "traveler" ? { token, ...pinnedTripArgs(updatePreferences.target) } : "skip",
  );
  const followerPreferences = useTripQuery(tripcastApi.travelerPreferences.followerGetPreferences, role === "follower" ? { token } : "skip");

  const [showTripPath, setShowTripPath] = useState(() => {
    const val = localStorage.getItem("tripcast.showTripPath");
    return val === null ? true : val === "true";
  });

  const toggleShowPath = (checked: boolean) => {
    setShowTripPath(checked);
    localStorage.setItem("tripcast.showTripPath", String(checked));
    window.dispatchEvent(new Event("tripcast.preferencesUpdated"));
  };

  const allowFollowers = role === "traveler"
    ? (preferences?.allowFollowersTripPath ?? false)
    : (followerPreferences?.visible ? followerPreferences.allowFollowersTripPath : false);

  const toggleAllowFollowers = async (checked: boolean) => {
    await updatePreferences({ token, allowFollowersTripPath: checked, ...pinnedTripArgs(updatePreferences.target) });
  };

  return (
    <>
      <OptionsSwitchRow
        title="Show Trip Path"
        detail={
          role === "follower"
            ? "Show the traveler's pin path. May not appear if the traveler has disabled it."
            : "Draw a dashed line connecting your pins."
        }
        checked={showTripPath}
        onChange={toggleShowPath}
      />

      {role === "traveler" ? <PrivateTripTargetLabel target={updatePreferences.target} className="px-4" /> : null}
      {role === "traveler" ? (
        <OptionsSwitchRow
          title="Followers can see Trip Path"
          detail="Allow Followers to see your chronological path."
          checked={allowFollowers}
          onChange={toggleAllowFollowers}
        />
      ) : null}
    </>
  );
}

function OptionsHome({
  role,
  log,
  session,
  onSignOut,
  onManageFollowers,
  onReplayFollowerTour,
  onTravelFunds,
  onLiveTrail,
  onTripTicker,
  onCloakingPins,
  onBulkImport,
  onBulkExport,
  onEmergencyReset,
  onFollowerCutoff,
  onQuickActivities,
  onDebugLogs,
  usage,
  onConvexUsage,
  onAiAgents,
  onTriggerTestToast,
  onKillGpsServices,
  onEndTrip,
  onViewCredits,
}: {
  role: "traveler" | "follower";
  log: DebugLogger;
  session: StoredSession;
  onSignOut: () => void;
  onManageFollowers: () => void;
  onReplayFollowerTour: () => void;
  onTravelFunds: () => void;
  onLiveTrail: () => void;
  onTripTicker: () => void;
  onCloakingPins: () => void;
  onDebugLogs: () => void;
  onBulkImport: () => void;
  onBulkExport: () => void;
  onEmergencyReset: () => void;
  onFollowerCutoff: () => void;
  onQuickActivities: () => void;
  usage?: UsageReading;
  onConvexUsage: () => void;
  onAiAgents: () => void;
  onTriggerTestToast?: () => void;
  onKillGpsServices?: () => void;
  onEndTrip?: () => void;
  onViewCredits?: () => void;
}) {
  const tripContext = useOptionalTripContext();
  const eraseAllRow = eraseAllApplies(tripContext.multiTripEnabled, tripContext.role, tripContext.serverTripStatus ?? "known");
  const developerSection = (
    <OptionsSection label="Developer">
      <OptionsGroup>
        <ConvexUsageOptionsRow
          role={role}
          usage={usage}
          countersAvailable={isAdaptiveLocationAvailable()}
          onClick={() => {
            log.logUi("action:convex-usage");
            onConvexUsage();
          }}
        />
        {role === "traveler" ? <ReplayImagePreparationRow token={session.token} /> : null}
        <IosSideloadProfileCountdown role={role} />
        <OptionsRow icon={Bug} title={TERMS.debugLog} detail="Debug logging and session log export" onClick={onDebugLogs} />
        {role === "traveler" ? <DeveloperMysteryPinOptionsRow token={session.token} /> : null}
        {role === "traveler" ? <DeveloperScoringToggle token={session.token} /> : null}
        {role === "traveler" && onKillGpsServices ? (
          <OptionsRow
            icon={RadioTower}
            title="Kill GPS Services"
            detail="Stop all TripCast GPS for 30 seconds"
            danger
            onClick={onKillGpsServices}
          />
        ) : null}
        <OptionsRow
          icon={ShieldAlert}
          title="Trigger Map Cooldown"
          detail="Simulate map service outage"
          danger
          onClick={() => {
            log.logUi("action:trigger-map-cooldown");
            const cooldown = triggerMapCooldown();
            logMapEvent("map:cooldown:manual-trigger", {
              cooldownUntil: cooldown.until,
              remainingMs: cooldown.until ? Math.max(0, cooldown.until - Date.now()) : 0,
              strikes: cooldown.strikes,
              backoffMs: cooldown.backoffMs,
              source: "options",
            });
          }}
        />
        {role === "traveler" ? (
          <OptionsRow
            icon={Bomb}
            title="Crash App (test error boundary)"
            detail="Throws a render error to show the full-screen fallback — plays the bubble pop and stops music. Retry recovers."
            danger
            onClick={() => {
              log.logUi("action:crash-app");
              triggerCrash();
            }}
          />
        ) : null}
        {role === "traveler" && onTriggerTestToast ? (
          <OptionsRow
            icon={Bell}
            title="Trigger Test Toast"
            detail="Show a generic notification to verify UI positioning"
            onClick={() => {
              log.logUi("action:options:trigger-test-toast");
              onTriggerTestToast();
            }}
          />
        ) : null}
      </OptionsGroup>
    </OptionsSection>
  );

  return (
    <SheetBody className="p-0">
      <OptionsContentFrame className="grid gap-10 py-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        {role === "traveler" ? (
          <ConvexUsageStatusLine
            level={usage?.level ?? null}
            resource={usage?.resource}
            onOpen={() => {
              log.logUi("action:convex-usage", { source: "status-line" });
              onConvexUsage();
            }}
          />
        ) : null}
        {role === "traveler" ? developerSection : null}

        <AppearanceSection />
        <SoundSection />
        <ReadingSection />

        <OptionsSection label="Account">
          <OptionsGroup>
            <MapSettingsSection token={session.token} role={role} />
            {role === "traveler" ? (
              <OptionsRow
                icon={Route}
                title="Live Trail"
                detail="GPS breadcrumbs, follower visibility, and cleanup"
                onClick={() => {
                  log.logUi("action:live-trail-settings");
                  onLiveTrail();
                }}
              />
            ) : null}
            {role === "traveler" ? (
              <OptionsRow
                icon={UserRoundPen}
                title="Quick Activities"
                detail="Customize the activity buttons in the status panel"
                onClick={() => {
                  log.logUi("action:quick-activities-settings");
                  onQuickActivities();
                }}
              />
            ) : null}
            {role === "traveler" ? (
              <OptionsRow
                icon={Bell}
                title="Trip Ticker"
                detail="Persistent scrolling notices, fun facts, and tips"
                onClick={() => {
                  log.logUi("action:trip-ticker-settings");
                  onTripTicker();
                }}
              />
            ) : null}
            {role === "traveler" ? (
              <OptionsRow
                icon={EyeOff}
                title="Cloaking Zones"
                detail="GPS exclusion zones and auto-pause settings"
                onClick={() => {
                  log.logUi("action:cloaking-pins-settings");
                  onCloakingPins();
                }}
              />
            ) : null}

            <InfoRow
              icon={User}
              title={session.displayName ?? (session.username ? `@${session.username}` : "Signed in")}
              detail="Display name"
            />
            {role === "follower" ? <FollowerAttributionToggle token={session.token} /> : null}
            <OptionsRow
              icon={LogOut}
              title="Sign out"
              danger
              onClick={() => {
                log.logUi("action:sign-out");
                onSignOut();
              }}
            />
          </OptionsGroup>
        </OptionsSection>

      {role === "traveler" ? (
        <>
          <OptionsSection label="Followers">
            <OptionsGroup>
              <div className="p-4 sm:p-5">
                <p className="mb-3 flex items-center gap-2 text-base font-semibold text-[var(--ink-1)]">
                  <UserPlus className="h-5 w-5" aria-hidden />
                  Create Invite
                </p>
                <CreateInviteControl token={session.token} />
              </div>
              <OptionsRow
                icon={Users}
                title={TERMS.manageFollowers}
                detail="Active and pending followers"
                onClick={() => {
                  log.logUi("action:manage-followers");
                  onManageFollowers();
                }}
              />
              {/* A failed count must not hide the way to revoke an agent. */}
              <ErrorBoundary
                resetKeys={[session.token]}
                fallback={<OptionsRow icon={Bot} title="AI agents" detail="Couldn't load" onClick={onAiAgents} />}
              >
                <AiAgentsOptionsRow
                  token={session.token}
                  onClick={() => {
                    log.logUi("action:ai-agents");
                    onAiAgents();
                  }}
                />
              </ErrorBoundary>
            </OptionsGroup>
          </OptionsSection>

          <TravelerTimezoneSection token={session.token} />

          <OptionsSection label={TERMS.travelFunds}>
            <OptionsGroup>
              <OptionsRow
                icon={Wallet}
                title={`Manage ${TERMS.travelFunds}`}
                detail="Budget, pace, and transactions"
                onClick={() => {
                  log.logUi("action:manage-travel-funds");
                  onTravelFunds();
                }}
              />
            </OptionsGroup>
          </OptionsSection>

          <MissionSettingsSection token={session.token} />

          <OptionsSection label="Data / Dev">
            <OptionsGroup>
              <OptionsRow
                icon={Database}
                title="Bulk Import"
                detail="Paste JSON to batch-add pins, funds, missions, and votes"
                onClick={() => {
                  log.logUi("action:bulk-import");
                  onBulkImport();
                }}
              />
              <OptionsRow
                icon={Download}
                title="Bulk Export"
                detail="Export trip history as JSON compatible with Bulk Import"
                onClick={() => {
                  log.logUi("action:bulk-export");
                  onBulkExport();
                }}
              />
              <MysteryMissionsOptionsRow token={session.token} />
            </OptionsGroup>
          </OptionsSection>

          <OptionsSection label="Tour">
            <OptionsGroup>
              <OptionsRow
                icon={Play}
                title="Replay welcome tour"
                detail="Preview the onboarding intro"
                onClick={() => {
                  log.logUi("action:replay-tour");
                  onReplayFollowerTour();
                }}
              />
            </OptionsGroup>
          </OptionsSection>

          {onEndTrip || onViewCredits ? (
            <OptionsSection label="Finale">
              <OptionsGroup>
                {onEndTrip ? (
                  <OptionsRow
                    icon={Flag}
                    title="End Trip"
                    detail="Roll the credits and leave a thank-you note"
                    onClick={() => {
                      log.logUi("action:end-trip");
                      onEndTrip();
                    }}
                  />
                ) : null}
                {onViewCredits ? (
                  <OptionsRow
                    icon={Trophy}
                    title="View trip credits"
                    detail="Roll the finale reel"
                    onClick={() => {
                      log.logUi("action:view-credits");
                      onViewCredits();
                    }}
                  />
                ) : null}
              </OptionsGroup>
            </OptionsSection>
          ) : null}
        </>
      ) : (
        <OptionsSection label="Trip">
          <OptionsGroup>
            <OptionsRow
              icon={Play}
              title="Replay welcome tour"
              detail="See the onboarding intro again"
              onClick={() => {
                log.logUi("action:replay-tour");
                onReplayFollowerTour();
              }}
            />
            {onViewCredits ? (
              <OptionsRow
                icon={Trophy}
                title="View trip credits"
                detail="Roll the finale reel"
                onClick={() => {
                  log.logUi("action:view-credits");
                  onViewCredits();
                }}
              />
            ) : null}
          </OptionsGroup>
        </OptionsSection>
      )}

      <AppVersionSection />

      {role === "traveler" ? (
        <>
          <OptionsSection label="Privacy">
            <OptionsGroup>
              <OptionsRow
                icon={Shield}
                title="Follower content cutoff"
                detail="Hide older trip content from Followers"
                onClick={() => {
                  log.logUi("action:follower-cutoff");
                  onFollowerCutoff();
                }}
              />
            </OptionsGroup>
          </OptionsSection>

          <OptionsSection label={TERMS.dangerZone}>
            <OptionsGroup>
              {eraseAllRow ? (
                <OptionsRow icon={ShieldAlert} title="Erase ALL trips" detail={`${TERMS.emergencyReset}: removes every trip and starts over with one new empty trip`} danger onClick={onEmergencyReset} />
              ) : (
                <OptionsRow icon={ShieldAlert} title={TERMS.emergencyReset} detail="Wipe shared trip data" danger onClick={onEmergencyReset} />
              )}
            </OptionsGroup>
          </OptionsSection>
        </>
      ) : null}

      {role === "follower" ? developerSection : null}
      </OptionsContentFrame>
    </SheetBody>
  );
}

function OptionsHomeHeader({ role }: { role: "traveler" | "follower" }) {
  return (
    <div className="relative border-b border-[var(--line-soft)]" data-options-role={role}>
      <OptionsContentFrame className="grid h-14 grid-cols-[2rem_1fr_2rem] items-center gap-4 py-0">
        <span aria-hidden />
        <SheetTitle className="justify-self-center font-[var(--font-display)] text-2xl font-bold text-[var(--ink-1)]">
          {TERMS.options}
        </SheetTitle>
        <SheetCloseButton aria-label="Close options" className="justify-self-end" />
      </OptionsContentFrame>
    </div>
  );
}

function SubViewHeader({
  title,
  onBack,
}: {
  title: string;
  onBack: () => void;
}) {
  return (
    <div className="relative border-b border-[var(--line-soft)]">
      <OptionsContentFrame className="grid h-14 grid-cols-[2rem_1fr_2rem] items-center gap-4 py-0">
        <SheetBackButton onClick={onBack} className="justify-self-start" />
        <SheetTitle className="min-w-0 justify-self-center truncate font-[var(--font-display)] text-2xl font-bold text-[var(--ink-1)]">
          {title}
        </SheetTitle>
        <SheetCloseButton aria-label={`Close ${title}`} className="justify-self-end" />
      </OptionsContentFrame>
    </div>
  );
}

export function SoundSection() {
  const music = useMusicSafe();
  const volumePercent = Math.round(music.volume * 100);

  return (
    <OptionsSection label="Sound">
      <OptionsGroup>
        <div className="grid gap-6 p-4 sm:p-5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                music.sfx("tap");
                music.setMute(!music.mute);
              }}
              className={cn(
                "grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-colors",
                music.mute
                  ? "bg-[var(--meter-track)] text-[var(--ink-2)]"
                  : "bg-[var(--flag)] text-[var(--ink-on-brand)]",
              )}
              aria-label={music.mute ? "Unmute sound" : "Mute sound"}
            >
              {music.mute ? <VolumeX className="h-5 w-5" aria-hidden /> : <Volume2 className="h-5 w-5" aria-hidden />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold text-[var(--ink-1)]">{music.mute ? "Muted" : "Playing"}</p>
              <p className="text-sm text-[var(--ink-3)]">
                {music.mute
                  ? "Audio disabled"
                  : `Now Playing: ${
                      music.nowPlaying
                        ? SOUNDTRACK_OPTIONS.find((option) => option.value === music.nowPlaying)?.label ?? "—"
                        : "—"
                    }`}
              </p>
            </div>
          </div>

          <label className="grid gap-3 text-xs font-semibold uppercase text-[var(--ink-3)]">
            <span className="flex items-center justify-between">
              <span>Volume</span>
              <span>{volumePercent}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={volumePercent}
              onChange={(event) => music.setVolume(Number(event.target.value) / 100)}
              style={{ accentColor: "var(--flag)" }}
              aria-label="Sound volume"
              className="w-full"
            />
          </label>

          <div>
            <p className="mb-3 text-xs font-semibold uppercase text-[var(--ink-3)]">Soundtrack</p>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {SOUNDTRACK_OPTIONS.map((option) => {
              const isSelected = music.soundtrack === option.value;
              const isAutoRouting =
                music.soundtrack === "auto" && music.nowPlaying === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    music.sfx("tap");
                    music.setSoundtrack(option.value);
                  }}
                  className={cn(
                    "min-h-11 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors",
                    isSelected
                      ? "border-[var(--ink-1)] bg-[var(--ink-1)] text-[var(--bg-paper)]"
                      : "border-[var(--line-soft)] bg-[var(--bg-paper)] text-[var(--ink-2)] hover:bg-[var(--meter-track)]",
                    isAutoRouting && "ring-2 ring-[var(--flag)]/40",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
            </div>
          </div>
        </div>
      </OptionsGroup>
    </OptionsSection>
  );
}

function ReadingSection() {
  const reading = useReadingSpeedSafe();
  return (
    <OptionsSection label="Story / Reading">
      <OptionsGroup>
        <div className="grid gap-4 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-[var(--ink-1)]">
            <BookOpen className="h-5 w-5" aria-hidden />
            Story text reveal speed
          </div>
          <OptionsSegmentedControl
            value={reading.speed}
            options={(["slow", "normal", "fast", "instant"] as ReadingSpeed[]).map((speed) => ({
              value: speed,
              label: speed,
            }))}
            onChange={(speed) => reading.setSpeed(speed as ReadingSpeed)}
          />
        </div>
      </OptionsGroup>
    </OptionsSection>
  );
}

function DeveloperMysteryPinOptionsRow({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const log = useDebugLogger("DeveloperMysteryPinOptionsRow", "src/features/options/OptionsSheet.tsx");

  return (
    <>
      <OptionsRow
        icon={MapPin}
        title="Create Test Mystery Pin"
        detail="Place a Traveler-only audio test at this device's current location"
        onClick={() => {
          log.logUi("action:developer-mystery-pin");
          setOpen(true);
        }}
      />
      <DeveloperMysteryPinSheet open={open} token={token} onOpenChange={setOpen} />
    </>
  );
}

function MysteryMissionsOptionsRow({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const log = useDebugLogger("MysteryMissionsOptionsRow", "src/features/options/OptionsSheet.tsx");

  return (
    <>
      <OptionsRow
        icon={RadioTower}
        title="Mystery Missions"
        detail="Import, export, and review proximity signals"
        onClick={() => {
          log.logUi("action:mystery-missions");
          setOpen(true);
        }}
      />
      {/* Mounted per open (rule 3): the sheet's writes are captured when it opens, so they name the trip then shown. */}
      {open ? (
        <MysteryMissionsSheet
          open
          token={token}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

function ReplayImagePreparationRow({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [trailOpen, setTrailOpen] = useState(false);
  return <>
    <OptionsRow icon={PackageMinus} title="Prepare images" detail="Smaller previews for automatic replay" onClick={() => setOpen(true)} />
    <OptionsRow icon={MapPinMinus} title="Compress trail" detail="Compare original and compact replay routes" onClick={() => setTrailOpen(true)} />
    <ReplayImagePreparationSheet token={token} open={open} onOpenChange={setOpen} />
    <TrailCompressionReview token={token} open={trailOpen} onOpenChange={setTrailOpen} />
  </>;
}
