import { useEffect, useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import dayjs from "dayjs";
import { ErrorBoundary } from "react-error-boundary";

import { tripcastApi, type AgentAction, type AgentList, type AgentWriteAction } from "../../convex/tripcastApi";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { FeatureBoundary } from "../../components/resilience/FeatureBoundary";
import { PendingNotice } from "../../components/resilience/PendingNotice";
import { formatRelativeTime } from "../travelstate/travelerStateUtils";
import {
  setFollowEdits,
  setFollowOverStory,
  setSwitchTrips,
  useFollowEdits,
  useFollowOverStory,
  useSwitchTrips,
} from "./followEditsSetting";
import { NOTHING_TO_OPEN } from "./followQueue";

type Agent = AgentList["agents"][number];
type Pool = AgentList["pool"];

const DAY_MS = 24 * 60 * 60 * 1000;
const TICK_MS = 30_000;
const ACTIVITY_PAGE_SIZE = 10;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The allowance shared by all agents: a fallback for backends whose list does not return `limits` yet.
const POOL_LIMITS = [
  { prefix: "Tool calls: ", monthKey: "toolCalls", dayKey: "dayToolCalls", month: 6000, daily: 200, dayMax: 400 },
  { prefix: "Writes: ", monthKey: "writes", dayKey: "dayWrites", month: 1500, daily: 50, dayMax: 100 },
  { prefix: "Protocol requests: ", monthKey: "protocolRequests", dayKey: "dayProtocolRequests", month: 1500, daily: 50, dayMax: 100 },
] as const;

const TOOL_ACTIONS: Record<string, string> = {
  create_mission: "added a mission",
  add_story: "added a story",
  update_story: "updated a story",
  delete_story: "deleted a story",
  focus_story: "showed a story",
  focus_map: "showed a place on the map",
  set_current_activity: "set the current activity",
};

const PERMISSIONS = [
  {
    key: "biometrics",
    field: "allowBiometrics",
    title: "Share biometrics",
    detail: "Heart rate, sleep, steps and more",
    confirmTitle: (agent: string) => `Share biometrics with ${agent}?`,
    confirmText: "It can read your heart rate, sleep, steps, active minutes and biometrics note, including what you already saved. This is sent to the company that runs the agent.",
  },
  {
    key: "state",
    field: "allowState",
    title: "Share my state",
    detail: "Mood, energy, stress and more",
    confirmTitle: (agent: string) => `Share your state with ${agent}?`,
    confirmText: "It can read your mood, energy, stomach, stress, schedule pressure, status note and emoji, including what you already saved. This is sent to the company that runs the agent.",
  },
] as const;
type Permission = (typeof PERMISSIONS)[number];

const cardClass = "rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] shadow-sm";
const errorClass = "rounded-md border border-[var(--ink-danger)] bg-[var(--bg-danger)] px-3 py-2 text-sm text-[var(--ink-danger)]";
const dangerButtonClass = "border-[var(--ink-danger)] bg-[var(--bg-danger)] text-[var(--ink-danger)] hover:bg-[var(--bg-danger)] hover:text-[var(--ink-danger)] hover:opacity-90";

const count = (value: number) => value.toLocaleString("en-US");
/** UTC "YYYY-MM-DD"; its first seven characters are the month. */
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

type PoolLimits = AgentList["limits"];

/** The server's limits when the list carries them, else the fallback. */
function poolLimitsFrom(limits: PoolLimits) {
  if (!limits) return POOL_LIMITS;
  return POOL_LIMITS.map((limit) => ({ ...limit, ...limits[limit.monthKey] }));
}

/** The reached limits, each with when it frees up. Only the allowance earned so far this month can be spent. */
function reachedLimits(pool: Pool, now: number, limits: ReturnType<typeof poolLimitsFrom>): string[] {
  if (!pool) return [];
  const today = utcDay(now);
  const date = new Date(now);
  const [year, month, dayOfMonth] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return limits.flatMap((limit) => {
    const usedMonth = pool.month === today.slice(0, 7) ? pool[limit.monthKey] : 0;
    const usedDay = pool.day === today ? pool[limit.dayKey] : 0;
    const earned = Math.min(limit.daily * dayOfMonth, limit.month);
    if (usedMonth < earned && usedDay < limit.dayMax) return [];
    const nothingMoreThisMonth = Math.min(limit.daily * daysInMonth, limit.month) <= earned;
    const monthly = usedMonth >= limit.month || (usedMonth >= earned && nothingMoreThisMonth);
    return [
      limit.prefix + (monthly
        ? `Month's limit. Frees up on 1 ${MONTH_NAMES[(month + 1) % 12]}, 00:00 UTC.`
        : "Today's limit. Frees up at 00:00 UTC."),
    ];
  });
}

const withLabel = (name: string, label: string | null) => (label ? `${name} (${label})` : name);

/** The Traveler's warning that something keeps sending requests TripCast refuses. */
export function AgentRefusedWarning({ token }: { token: string }) {
  const refused = useQuery(tripcastApi.agentConnections.travelerGetRefusedAgentRequests, { token });
  const now = useNow();
  if (!refused || refused.day !== utcDay(now) || refused.count < refused.warnPerDay) return null;
  return (
    <div role="alert" className={errorClass}>
      TripCast refused about {count(refused.count)} agent requests today. Something may be stuck in a loop. Check your
      agent apps, or revoke them.
    </div>
  );
}

function ServerAddress({ address }: { address: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  async function copy() {
    if (timer.current !== null) clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(address);
      setStatus("copied");
      timer.current = setTimeout(() => setStatus("idle"), 2000);
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className={`${cardClass} grid gap-2 p-4`}>
      <p className="text-sm font-medium text-[var(--ink-1)]">Server address</p>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-all font-mono text-xs text-[var(--ink-1)]">{address}</span>
        <Button size="sm" variant="outline" type="button" aria-live="polite" onClick={() => void copy()}>
          {status === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-xs text-[var(--ink-3)]">Add this address as a custom MCP server in your agent app.</p>
      {status === "failed" ? (
        <p role="alert" className={errorClass}>Clipboard unavailable. Select and copy the address manually.</p>
      ) : null}
    </div>
  );
}

function PoolLine({ pool, now, limits }: { pool: Pool; now: number; limits: PoolLimits }) {
  const poolLimits = poolLimitsFrom(limits);
  const today = utcDay(now);
  const monthCalls = pool && pool.month === today.slice(0, 7) ? pool.toolCalls : 0;
  const dayCalls = pool && pool.day === today ? pool.dayToolCalls : 0;
  const reached = reachedLimits(pool, now, poolLimits);
  return (
    <div className="grid gap-1 p-4" data-agent-pool="">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-[var(--ink-1)]">
          All agents
          {reached.length > 0 ? <Badge variant="destructive">limit reached</Badge> : null}
        </span>
        <span className="text-sm text-[var(--ink-2)]">
          {count(monthCalls)} / {count(poolLimits[0].month)} this month · {count(dayCalls)} today
        </span>
      </div>
      {reached.map((line) => (
        <p key={line} className="text-xs text-[var(--ink-danger)]">{line}</p>
      ))}
    </div>
  );
}

function AgentRow({ agent, now, disabled, sharingStopped, onShareChange, onRevoke, onRemove }: {
  agent: Agent;
  now: number;
  disabled: boolean;
  sharingStopped: boolean;
  onShareChange: (permission: Permission, allow: boolean) => void;
  onRevoke: () => void;
  onRemove: () => void;
}) {
  const title = agent.label ?? agent.name;
  const ended = agent.endsAt !== null && agent.endsAt <= now;
  const today = utcDay(now);
  const dayCalls = agent.usage?.day === today ? agent.usage.dayToolCalls : 0;
  const monthCalls = agent.usage?.month === today.slice(0, 7) ? agent.usage.monthToolCalls : 0;
  const daysLeft = agent.endsAt === null ? null : Math.ceil((agent.endsAt - now) / DAY_MS);
  const details = [
    ...(agent.label ? [agent.name] : []),
    agent.host,
    ...(ended
      ? [`ended ${dayjs(agent.endsAt).format("D MMM")}`]
      : [
          daysLeft === null ? "until revoked" : `ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`,
          agent.lastUsedAt === null ? "never used" : `last used ${formatRelativeTime(agent.lastUsedAt)}`,
        ]),
  ];
  return (
    <li className="grid gap-1 p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-words text-sm font-medium text-[var(--ink-1)]">{title}</span>
        {ended ? <span className="shrink-0 text-xs text-[var(--ink-danger)]">access ended</span> : null}
      </div>
      <p className="break-words text-xs text-[var(--ink-3)]">{details.join(" · ")}</p>
      {ended ? null : PERMISSIONS.map((permission) => {
        const allowed = agent[permission.field];
        // A backend that predates the permission reports nothing to switch.
        return allowed === undefined ? null : (
          <SwitchRow
            key={permission.key}
            className="min-h-11 py-1"
            title={permission.title}
            ariaLabel={`${permission.title} with ${title}`}
            detail={permission.detail}
            checked={allowed}
            disabled={disabled}
            onChange={(allow) => onShareChange(permission, allow)}
          />
        );
      })}
      {sharingStopped && !ended ? (
        <p role="status" className="text-xs text-[var(--ink-2)]">
          Sharing stopped. This does not remove anything the agent already read.
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[var(--ink-3)]">
          {ended ? null : `${count(dayCalls)} today · ${count(monthCalls)} this month`}
        </span>
        <Button
          size="sm"
          variant="outline"
          type="button"
          className={ended ? undefined : dangerButtonClass}
          disabled={disabled}
          aria-label={`${ended ? "Remove" : "Revoke"} ${title}`}
          onClick={ended ? onRemove : onRevoke}
        >
          {ended ? "Remove" : "Revoke"}
        </Button>
      </div>
    </li>
  );
}

function SwitchRow({ title, ariaLabel = title, className = "min-h-16 p-4", detail, checked, disabled = false, onChange }: {
  title: string;
  ariaLabel?: string;
  className?: string;
  detail: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`flex items-center gap-4 ${className} ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium text-[var(--ink-1)]">{title}</span>
        <span className="block text-sm text-[var(--ink-3)]">{detail}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring ${checked ? "bg-[var(--ink-1)]" : "bg-[var(--meter-track)]"}`}
      >
        <span
          className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-[var(--bg-card)] shadow-sm transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`}
        />
      </span>
    </label>
  );
}

function ActivityRow({ action, now, onOpen }: {
  action: AgentAction;
  now: number;
  onOpen: (action: AgentWriteAction) => void;
}) {
  const at = dayjs(action.createdAt);
  const time = at.format(at.isSame(now, "day") ? "HH:mm" : "D MMM HH:mm");
  const agent = withLabel(action.agentName, action.agentLabel);
  const text = action.kind === "write"
    ? [agent, TOOL_ACTIONS[action.tool] ?? "made a change", ...(action.tripTitle ? [action.tripTitle] : [])].join(" · ")
    : `${agent} was disconnected: its sign-in was reused`;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="shrink-0 text-xs text-[var(--ink-3)]">{time}</span>
      <span className="min-w-0 flex-1 break-words text-sm text-[var(--ink-1)]">{text}</span>
      {action.kind === "write" && !NOTHING_TO_OPEN.has(action.tool) ? (
        <Button size="sm" variant="ghost" type="button" aria-label={`Open: ${text}`} onClick={() => onOpen(action)}>
          Open
        </Button>
      ) : null}
    </li>
  );
}

function ActivityList({ token, now, onOpen }: {
  token: string;
  now: number;
  onOpen: (action: AgentWriteAction) => void;
}) {
  const { results, status, loadMore } = usePaginatedQuery(
    tripcastApi.agentActions.travelerListAgentActions,
    { token },
    { initialNumItems: ACTIVITY_PAGE_SIZE },
  );
  if (status === "LoadingFirstPage") return <PendingNotice label="Loading activity..." />;
  if (results.length === 0 && status === "Exhausted") return null;
  return (
    <section className="grid gap-2">
      <h3 className="font-[var(--font-mono)] text-[11px] font-semibold uppercase text-[var(--ink-3)]">Activity</h3>
      <ul className={`${cardClass} divide-y divide-[var(--line-soft)]`}>
        {results.map((action) => (
          <ActivityRow key={action.actionId} action={action} now={now} onOpen={onOpen} />
        ))}
      </ul>
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <Button
          variant="outline"
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(ACTIVITY_PAGE_SIZE)}
        >
          Load more
        </Button>
      ) : null}
    </section>
  );
}

type Confirm = { type: "one"; credentialId: string; title: string } | { type: "all" };

export default function AiAgentsPanel({ token, onOpenItem }: {
  token: string;
  /** Open on an agent write: the caller closes Options and shows the item. */
  onOpenItem: (action: AgentWriteAction) => void;
}) {
  const list = useQuery(tripcastApi.agentConnections.travelerListAgents, { token });
  const revokeAgent = useMutation(tripcastApi.agentConnections.travelerRevokeAgent);
  const removeAgent = useMutation(tripcastApi.agentConnections.travelerRemoveAgent);
  const revokeAll = useMutation(tripcastApi.agentConnections.travelerRevokeAllAgents);
  const setPermissions = useMutation(tripcastApi.agentConnections.travelerSetAgentPermissions);
  const followEdits = useFollowEdits();
  const switchTrips = useSwitchTrips();
  const followOverStory = useFollowOverStory();
  const now = useNow();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // The target outlives `shareOpen` so the dialog keeps its text while it closes.
  const [shareTarget, setShareTarget] = useState<{ permission: Permission; credentialId: string; title: string } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [stoppedId, setStoppedId] = useState<{ credentialId: string; field: Permission["field"] } | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setIsPending(true);
    try {
      await action();
    } catch {
      setError("Action failed. Please try again.");
    } finally {
      setIsPending(false);
    }
  }

  function changeSharing(permission: Permission, credentialId: string, allow: boolean) {
    setStoppedId(null);
    void run(async () => {
      await setPermissions({ token, credentialId, [permission.key]: allow });
      if (!allow) setStoppedId({ credentialId, field: permission.field });
    });
  }

  if (list === undefined) return <PendingNotice label="Loading agents..." />;

  return (
    <div className="grid gap-4">
      <ErrorBoundary fallback={null}>
        <AgentRefusedWarning token={token} />
      </ErrorBoundary>
      <ServerAddress address={list.serverAddress} />
      {error ? <p role="alert" className={errorClass}>{error}</p> : null}
      {list.agents.length === 0 ? (
        <p className="py-4 text-center text-sm text-[var(--ink-3)]">No AI agents connected.</p>
      ) : (
        <div className={`${cardClass} divide-y divide-[var(--line-soft)]`}>
          <PoolLine pool={list.pool} now={now} limits={list.limits} />
          <ul className="divide-y divide-[var(--line-soft)]">
            {list.agents.map((agent) => (
              <AgentRow
                key={agent.credentialId}
                agent={agent}
                now={now}
                disabled={isPending}
                sharingStopped={stoppedId?.credentialId === agent.credentialId && agent[stoppedId.field] === false}
                onShareChange={(permission, allow) => {
                  // Only turning sharing on asks first.
                  if (!allow) return changeSharing(permission, agent.credentialId, false);
                  setShareTarget({ permission, credentialId: agent.credentialId, title: agent.label ?? agent.name });
                  setShareOpen(true);
                }}
                onRevoke={() => setConfirm({ type: "one", credentialId: agent.credentialId, title: agent.label ?? agent.name })}
                onRemove={() => void run(() => removeAgent({ token, credentialId: agent.credentialId }))}
              />
            ))}
          </ul>
        </div>
      )}
      <div className={`${cardClass} divide-y divide-[var(--line-soft)]`}>
        <SwitchRow
          title="Follow AI Edits"
          detail="Open what an agent writes while TripCast is open. Saved on this device."
          checked={followEdits}
          onChange={setFollowEdits}
        />
        <SwitchRow
          title="Also switch trips"
          detail="Switch to the agent's trip, then open the item. Needs Follow AI Edits. Saved on this device."
          checked={switchTrips}
          disabled={!followEdits}
          onChange={setSwitchTrips}
        />
        <SwitchRow
          title="Allow AI navigation while viewing a story"
          detail="An agent's change can replace a Story you are reading. Needs Follow AI Edits. Saved on this device."
          checked={followOverStory}
          disabled={!followEdits}
          onChange={setFollowOverStory}
        />
      </div>
      {/* Its own boundary: a broken activity list must never take Revoke away. */}
      <FeatureBoundary title="Agent activity hit a problem." resetKeys={[token]}>
        <ActivityList token={token} now={now} onOpen={onOpenItem} />
      </FeatureBoundary>
      {list.agents.length > 0 ? (
        <Button
          variant="outline"
          type="button"
          className={`w-full ${dangerButtonClass}`}
          disabled={isPending}
          onClick={() => setConfirm({ type: "all" })}
        >
          Revoke all agents
        </Button>
      ) : null}
      <ConfirmModal
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={shareTarget ? shareTarget.permission.confirmTitle(shareTarget.title) : ""}
        description={shareTarget?.permission.confirmText}
        confirmLabel="Share"
        onConfirm={() => {
          if (shareTarget) changeSharing(shareTarget.permission, shareTarget.credentialId, true);
        }}
      />
      <ConfirmModal
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={confirm?.type === "one" ? `Revoke ${confirm.title}?` : "Revoke all agents?"}
        description={confirm?.type === "one"
          ? "It stops working at once. You stay signed in."
          : "Every agent stops working at once. You and your Followers stay signed in."}
        confirmLabel={confirm?.type === "one" ? "Revoke" : "Revoke all"}
        variant="danger"
        onConfirm={() => {
          if (!confirm) return;
          void run(() => confirm.type === "one"
            ? revokeAgent({ token, credentialId: confirm.credentialId })
            : revokeAll({ token }));
        }}
      />
    </div>
  );
}
