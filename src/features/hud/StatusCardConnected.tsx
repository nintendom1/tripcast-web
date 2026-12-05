import * as React from "react";

import {
  tripcastApi,
  type AutoState,
  type AutoStateForFollower,
  type CurrentActivity,
  type Role,
  type TravelerEnergyLevel,
  type TravelerMoodValue,
  type TravelerSchedulePressureLevel,
  type TravelerStateForFollower,
  type TravelerStomachLevel,
  type TravelerStressLevel,
} from "@/convex/tripcastApi";
import { useTripMutation, useTripQuery } from "../../convex/useTrip";
import { useOptionalTripContext } from "../../providers/TripContextProvider";
import { useIsSharedCurrentTrip } from "../trips/privateTripView";
import {
  ENERGY_SCORE_FOR_LEVEL,
  STOMACH_SCORE_FOR_LEVEL,
  STRESS_SCORE_FOR_LEVEL,
  SCHEDULE_LABELS,
  getStateEmoji,
} from "@/features/travelstate/travelerStateUtils";
import { computeAutoState } from "@/features/travelstate/autoStateCalc";
import { cn } from "@/lib/utils";

import { StatusCard, type StatusCardMeter } from "./StatusCard";

export interface StatusCardConnectedProps {
  token: string;
  role: Role;
  onOpenState: () => void;
  className?: string;
}

type StateFacts = {
  moodValue?: TravelerMoodValue;
  energyLevel?: TravelerEnergyLevel;
  energyScore?: number;
  stomachLevel?: TravelerStomachLevel;
  stomachScore?: number;
  stressLevel?: TravelerStressLevel;
  stressScore?: number;
  schedulePressureLevel?: TravelerSchedulePressureLevel;
  statusNote?: string;
  statusEmoji?: string;
  updatedAt?: number | null;
};

const STATE_STALE_MS = 3 * 60 * 60 * 1000;

function formatElapsed(startedAt: number, now: number): string {
  const ms = Math.max(0, now - startedAt);
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function resolveScore<TLevel extends string>(
  score: number | undefined,
  level: TLevel | undefined,
  table: Record<TLevel, number>,
  fallback: number,
): number {
  if (typeof score === "number" && Number.isFinite(score)) return score;
  if (level !== undefined && table[level] !== undefined) return table[level];
  return fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Normalizes the role-specific auto-state shape into a uniform record the calc
 * helper can consume. Returns null when Auto is off / not visible.
 */
type NormalizedAuto = {
  autoStateEnabled: true;
  autoEnabledAt: number;
  autoTimeZone: string;
  autoBaseEnergyScore?: number;
  autoBaseStomachScore?: number;
  autoBedtimeMinutes: number;
  autoWakeTimeMinutes: number;
  autoEnergyMin: number;
  autoEnergyMax: number;
  autoStomachMin: number;
  autoStomachMax: number;
  autoEnergySleepDeltaPerTick: number;
  autoEnergyAwakeDeltaPerTick: number;
  autoStomachAwakeDeltaPerTick: number;
  autoStomachNightAboveHungryEveryTicks: number;
  autoStomachNightAtOrBelowHungryEveryTicks: number;
};

function normalizeTraveler(auto: AutoState | undefined | null): NormalizedAuto | null {
  if (!auto || !auto.autoStateEnabled || auto.autoEnabledAt == null) return null;
  return {
    autoStateEnabled: true,
    autoEnabledAt: auto.autoEnabledAt,
    autoTimeZone: auto.autoTimeZone,
    autoBaseEnergyScore: auto.autoBaseEnergyScore,
    autoBaseStomachScore: auto.autoBaseStomachScore,
    autoBedtimeMinutes: auto.autoBedtimeMinutes,
    autoWakeTimeMinutes: auto.autoWakeTimeMinutes,
    autoEnergyMin: auto.autoEnergyMin,
    autoEnergyMax: auto.autoEnergyMax,
    autoStomachMin: auto.autoStomachMin,
    autoStomachMax: auto.autoStomachMax,
    autoEnergySleepDeltaPerTick: auto.autoEnergySleepDeltaPerTick,
    autoEnergyAwakeDeltaPerTick: auto.autoEnergyAwakeDeltaPerTick,
    autoStomachAwakeDeltaPerTick: auto.autoStomachAwakeDeltaPerTick,
    autoStomachNightAboveHungryEveryTicks: auto.autoStomachNightAboveHungryEveryTicks,
    autoStomachNightAtOrBelowHungryEveryTicks: auto.autoStomachNightAtOrBelowHungryEveryTicks,
  };
}

function normalizeFollower(auto: AutoStateForFollower | undefined | null): NormalizedAuto | null {
  if (!auto || !("visible" in auto) || !auto.visible) return null;
  if (!auto.autoStateEnabled) return null;
  if (auto.autoEnabledAt == null) return null;
  if (typeof auto.autoTimeZone !== "string") return null;
  return {
    autoStateEnabled: true,
    autoEnabledAt: auto.autoEnabledAt,
    autoTimeZone: auto.autoTimeZone,
    autoBaseEnergyScore: auto.autoBaseEnergyScore,
    autoBaseStomachScore: auto.autoBaseStomachScore,
    autoBedtimeMinutes: auto.autoBedtimeMinutes,
    autoWakeTimeMinutes: auto.autoWakeTimeMinutes,
    autoEnergyMin: auto.autoEnergyMin,
    autoEnergyMax: auto.autoEnergyMax,
    autoStomachMin: auto.autoStomachMin,
    autoStomachMax: auto.autoStomachMax,
    autoEnergySleepDeltaPerTick: auto.autoEnergySleepDeltaPerTick,
    autoEnergyAwakeDeltaPerTick: auto.autoEnergyAwakeDeltaPerTick,
    autoStomachAwakeDeltaPerTick: auto.autoStomachAwakeDeltaPerTick,
    autoStomachNightAboveHungryEveryTicks: auto.autoStomachNightAboveHungryEveryTicks,
    autoStomachNightAtOrBelowHungryEveryTicks: auto.autoStomachNightAtOrBelowHungryEveryTicks,
  };
}

function formatTravelerClock(now: number, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(new Date(now));
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    const dayPeriod = parts.find((part) => part.type === "dayPeriod")?.value;
    if (!hour || !minute || !dayPeriod) return null;
    return `${hour}:${minute} ${dayPeriod.toUpperCase()}`;
  } catch {
    return null;
  }
}

function detectBrowserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function formatBaseSavedAgo(ts: number, now: number): string {
  const mins = Math.floor(Math.max(0, now - ts) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h ago` : `${h}h ${m}m ago`;
}

function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

function formatActivitySince(startedAt: number, now: number): string {
  const elapsed = formatElapsed(startedAt, now);
  return elapsed === "just now" ? elapsed : `for ${elapsed}`;
}

/**
 * StatusCard wired to live Convex data — replaces the legacy stacked
 * TravelerStateCard + CurrentActivityCard pair.
 *
 * Reuses the same queries the legacy cards used; Convex deduplicates so this
 * does not add network traffic during the transition window.
 */
export function StatusCardConnected({
  token,
  role,
  onOpenState,
  className,
}: StatusCardConnectedProps) {
  const travelerState = useTripQuery(
    tripcastApi.travelerState.travelerGetState,
    role === "traveler" ? { token } : "skip",
  );
  const followerState = useTripQuery(
    tripcastApi.travelerState.followerGetTravelerState,
    role === "follower" ? { token } : "skip",
  );

  const travelerActivity = useTripQuery(
    tripcastApi.currentActivity.travelerGetCurrentActivity,
    role === "traveler" ? { token } : "skip",
  );
  const followerActivity = useTripQuery(
    tripcastApi.currentActivity.followerGetCurrentActivity,
    role === "follower" ? { token } : "skip",
  );

  const travelerAutoState = useTripQuery(
    tripcastApi.travelerAutoState.travelerGetAutoState,
    role === "traveler" ? { token } : "skip",
  );
  const followerAutoState = useTripQuery(
    tripcastApi.travelerAutoState.followerGetAutoState,
    role === "follower" ? { token } : "skip",
  );
  const travelerPreferences = useTripQuery(
    tripcastApi.travelerPreferences.travelerGetPreferences,
    role === "traveler" ? { token } : "skip",
  );
  const followerPreferences = useTripQuery(
    tripcastApi.travelerPreferences.followerGetPreferences,
    role === "follower" ? { token } : "skip",
  );
  const ensureTimeZone = useTripMutation(tripcastApi.travelerPreferences.travelerEnsureTimeZone);
  // The device time zone belongs to the shared current trip (what Followers read), not the viewed one: the gate below
  // reads that trip's preferences and the write names it, so both are about the same trip. No shared trip (multi-trip
  // disabled, no provider) keeps today's arguments.
  const { currentTrip, multiTripEnabled, viewingTripId } = useOptionalTripContext();
  const sharedTripId = multiTripEnabled ? currentTrip?.tripId : undefined;
  const sharedIsOther = Boolean(sharedTripId && viewingTripId && sharedTripId !== viewingTripId);
  const sharedPreferences = useTripQuery(
    tripcastApi.travelerPreferences.travelerGetPreferences,
    role === "traveler" && sharedIsOther ? { token, tripId: sharedTripId } : "skip",
  );
  const timeZoneGatePreferences = sharedIsOther ? sharedPreferences : travelerPreferences;
  // Only the shared current trip's own state is live: a privately viewed other trip shows stored values, never ones
  // extrapolated to now (estimated meters, the Traveler's clock, "for X" / "saved X ago").
  const isLive = useIsSharedCurrentTrip(viewingTripId);
  const ensureAttemptedRef = React.useRef<string | null>(null);

  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const detectedTimeZone = React.useMemo(() => detectBrowserTimeZone(), []);

  React.useEffect(() => {
    if (role !== "traveler") return;
    if (!detectedTimeZone || timeZoneGatePreferences === undefined) return;
    if (timeZoneGatePreferences.travelerTimeZone) return;

    // The trip is part of the key: a later shared trip is tried once as well.
    const attemptKey = `${token}:${sharedTripId ?? ""}:${detectedTimeZone}`;
    if (ensureAttemptedRef.current === attemptKey) return;
    ensureAttemptedRef.current = attemptKey;
    ensureTimeZone({
      token,
      timeZone: detectedTimeZone,
      source: "device",
      ...(sharedTripId ? { tripId: sharedTripId } : {}),
    }).catch(() => {
      ensureAttemptedRef.current = null;
    });
  }, [detectedTimeZone, ensureTimeZone, role, sharedTripId, timeZoneGatePreferences, token]);

  const auto = React.useMemo<NormalizedAuto | null>(() => {
    if (role === "traveler") return normalizeTraveler(travelerAutoState);
    return normalizeFollower(followerAutoState);
  }, [role, travelerAutoState, followerAutoState]);

  const clockTimeZone =
    role === "traveler"
      ? travelerPreferences && travelerPreferences.travelerTimeZone
        ? travelerPreferences.travelerTimeZone
        : null
      : followerPreferences &&
          "visible" in followerPreferences &&
          followerPreferences.visible &&
          typeof followerPreferences.travelerTimeZone === "string"
        ? followerPreferences.travelerTimeZone
        : null;
  const clockLabel = React.useMemo(
    () => (isLive && clockTimeZone ? formatTravelerClock(now, clockTimeZone) : null),
    [isLive, clockTimeZone, now],
  );

  const stateFacts: StateFacts | null = React.useMemo(() => {
    if (role === "traveler") {
      if (!travelerState || !travelerState.state) return null;
      const s = travelerState.state;
      return {
        moodValue: s.moodValue,
        energyLevel: s.energyLevel,
        energyScore: s.energyScore,
        stomachLevel: s.stomachLevel,
        stomachScore: s.stomachScore,
        stressLevel: s.stressLevel,
        stressScore: s.stressScore,
        schedulePressureLevel: s.schedulePressureLevel,
        statusNote: s.statusNote,
        statusEmoji: s.statusEmoji,
        updatedAt: s.updatedAt,
      };
    }
    const follower = followerState as TravelerStateForFollower | null | undefined;
    if (!follower || !follower.visible) return null;
    return {
      moodValue: follower.moodValue,
      energyLevel: follower.energyLevel,
      energyScore: follower.energyScore,
      stomachLevel: follower.stomachLevel,
      stomachScore: follower.stomachScore,
      stressLevel: follower.stressLevel,
      stressScore: follower.stressScore,
      schedulePressureLevel: follower.schedulePressureLevel,
      statusNote: follower.statusNote,
      statusEmoji: follower.statusEmoji,
      updatedAt: follower.updatedAt,
    };
  }, [role, travelerState, followerState]);

  const activity: (CurrentActivity & { viaAgent?: boolean }) | null = role === "traveler"
    ? (travelerActivity ?? null)
    : (followerActivity ?? null);

  const isAutoEnergyOn = Boolean(auto && typeof auto.autoBaseEnergyScore === "number");
  const isAutoStomachOn = Boolean(auto && typeof auto.autoBaseStomachScore === "number");

  // The estimate walks every tick since Auto State was enabled, and TripMap
  // re-renders this card on each GPS fix, so only recompute when its inputs change.
  const autoEnergyResult = React.useMemo(() => isLive && isAutoEnergyOn && auto
    ? computeAutoState({
        autoTimeZone: auto.autoTimeZone,
        autoBedtimeMinutes: auto.autoBedtimeMinutes,
        autoWakeTimeMinutes: auto.autoWakeTimeMinutes,
        autoEnergyMin: auto.autoEnergyMin,
        autoEnergyMax: auto.autoEnergyMax,
        autoStomachMin: auto.autoStomachMin,
        autoStomachMax: auto.autoStomachMax,
        autoEnergySleepDeltaPerTick: auto.autoEnergySleepDeltaPerTick,
        autoEnergyAwakeDeltaPerTick: auto.autoEnergyAwakeDeltaPerTick,
        autoStomachAwakeDeltaPerTick: auto.autoStomachAwakeDeltaPerTick,
        autoStomachNightAboveHungryEveryTicks: auto.autoStomachNightAboveHungryEveryTicks,
        autoStomachNightAtOrBelowHungryEveryTicks: auto.autoStomachNightAtOrBelowHungryEveryTicks,
        baseEnergy: auto.autoBaseEnergyScore ?? 50,
        baseStomach: auto.autoBaseStomachScore ?? 50,
        autoEnabledAt: auto.autoEnabledAt,
        targetTime: now,
      })
    : null, [auto, isAutoEnergyOn, isLive, now]);

  if (
    (role === "traveler" && travelerState === undefined && travelerActivity === undefined) ||
    (role === "follower" && followerState === undefined && followerActivity === undefined)
  ) {
    return null;
  }

  const meters: StatusCardMeter[] = stateFacts
    ? (() => {
        const energyValue = isAutoEnergyOn && autoEnergyResult
          ? autoEnergyResult.estimatedEnergy
          : resolveScore(
              stateFacts.energyScore,
              stateFacts.energyLevel,
              ENERGY_SCORE_FOR_LEVEL,
              50,
            );
        const stomachValue = isAutoStomachOn && autoEnergyResult
          ? autoEnergyResult.estimatedStomach
          : (() => {
              const raw = stateFacts.stomachScore;
              if (typeof raw === "number") return clamp(raw, 0, 150);
              return resolveScore(undefined, stateFacts.stomachLevel, STOMACH_SCORE_FOR_LEVEL, 50);
            })();
        const stressValue = resolveScore(
          stateFacts.stressScore,
          stateFacts.stressLevel,
          STRESS_SCORE_FOR_LEVEL,
          50,
        );
        return [
          {
            label: "Energy",
            value: energyValue,
            max: 100,
            valueLabel: formatPercent(energyValue),
            color: "var(--amber)",
          },
          {
            label: "Fullness",
            value: stomachValue,
            max: 100,
            valueLabel: formatPercent(stomachValue),
            color: "var(--green)",
            overfillColor: "var(--destructive)",
          },
          {
            label: "Calm",
            value: Math.max(0, Math.min(100, 100 - stressValue)),
            max: 100,
            valueLabel: formatPercent(Math.max(0, Math.min(100, 100 - stressValue))),
            color: "var(--teal)",
          },
        ];
      })()
    : [];

  const scheduleLabel = stateFacts?.schedulePressureLevel
    ? SCHEDULE_LABELS[stateFacts.schedulePressureLevel]
    : null;
  const stateUpdatedAgo = isLive && stateFacts?.updatedAt
    ? formatBaseSavedAgo(stateFacts.updatedAt, now)
    : null;
  const staleInfo =
    role === "follower" &&
    stateFacts?.updatedAt &&
    now - stateFacts.updatedAt > STATE_STALE_MS
      ? auto
        ? `Status was last saved ${stateUpdatedAgo}; these values may be estimated from that saved status.`
        : `Status was last saved ${stateUpdatedAgo}.`
      : null;
  const activityLabel = activity
    ? activity.title
    : stateFacts
      ? "Status update"
      : "Waiting for status";
  const activityEmoji = activity?.emoji ?? stateFacts?.statusEmoji ?? getStateEmoji(stateFacts);
  const activitySince = isLive && activity ? formatActivitySince(activity.startedAt, now) : null;
  const statusMeta = [
    scheduleLabel ? `Schedule: ${scheduleLabel}` : null,
    !activity && stateUpdatedAgo ? `Updated ${stateUpdatedAgo}` : null,
    !isLive && stateFacts ? "Saved status, not live" : null,
  ].filter(Boolean).join(" · ") || null;

  return (
    <div className={cn("pointer-events-auto w-fit max-w-full self-start", className)}>
      <StatusCard
        activityLabel={activityLabel}
        activityEmoji={activityEmoji}
        activitySince={activitySince}
        viaAgent={role === "traveler" && Boolean(activity?.viaAgent)}
        statusMeta={statusMeta}
        clockLabel={clockLabel}
        meters={meters}
        staleInfo={staleInfo}
        interactive={role === "traveler"}
        onActivate={role === "traveler" ? onOpenState : undefined}
      />
    </div>
  );
}
