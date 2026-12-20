import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "convex/react";

import {
  tripcastApi,
  type AgentPeriod,
  type AgentRequestView,
  type Role,
} from "../../convex/tripcastApi";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { useActiveUiContext } from "../../debug/useActiveUiContext";
import AuthShell from "../auth/AuthShell";

/** What the connect link carried: a request to decide on, or the reason there is none. */
export type ConnectTarget = { requestId: string } | { errorCode: string };

type ConnectAgentPageProps = {
  target: ConnectTarget;
  session: { token: string; role: Role } | null;
  onSignInClick: () => void;
  onSignOut: () => void;
  onClose: () => void;
};

type PendingRequest = Extract<AgentRequestView, { status: "pending" }>;
type Returning = { approved: boolean; redirectUrl: string };

const TITLE = "Connect an AI agent";
const PERIODS: { value: AgentPeriod; label: string }[] = [
  { value: "30_days", label: "30 days" },
  { value: "90_days", label: "90 days" },
  { value: "until_revoked", label: "until I revoke" },
];
const SHARE_OPTIONS = [
  {
    key: "allowBiometrics",
    title: "Also share my biometrics",
    help: "Heart rate, sleep, steps, active minutes and your biometrics note. You can change this later in Options → AI agents.",
  },
  {
    key: "allowState",
    title: "Also share my current state (mood, energy and similar)",
    help: "Mood, energy, stomach, stress, schedule pressure, and your status note and emoji. You can change this later in Options → AI agents.",
  },
] as const;
const warningClass =
  "rounded-md border border-[var(--ink-danger)] bg-[var(--bg-danger)] px-3 py-2 text-sm text-[var(--ink-danger)]";

const MESSAGES = {
  signed_out: "Sign in as Traveler to connect an AI agent. You will come back to this request.",
  follower: "Only the Traveler can connect an AI agent. You are signed in as a Follower.",
  expired: "This request has expired or was already used. Start again from your agent.",
  unknown_app: "TripCast does not support or could not verify this app, so nothing was shared.",
  busy: "Too many connection attempts. Try again in a few minutes.",
};

function errorState(errorCode: string): "unknown_app" | "busy" | "expired" {
  if (errorCode === "unknown_client") return "unknown_app";
  if (errorCode === "busy") return "busy";
  return "expired";
}

function hostName(host: string): string {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return host.toLowerCase();
  }
}

function isThisComputer(host: string): boolean {
  const name = hostName(host);
  return name === "localhost" || name.endsWith(".localhost") || name === "[::1]" || /^127(\.\d+){3}$/.test(name);
}

/** Without a public suffix list, only one host and its own subdomains count as the same site. */
function isDifferentSite(appHost: string, returnHost: string): boolean {
  const app = hostName(appHost);
  const back = hostName(returnHost);
  return app !== back && !app.endsWith(`.${back}`) && !back.endsWith(`.${app}`);
}

function alreadyConnected(name: string, connections: PendingRequest["existingConnections"]): string {
  const count = connections.length;
  const times = count === 1 ? "once" : count === 2 ? "twice" : `${count} times`;
  const labels = connections.flatMap(({ label }) => (label ? [label] : [])).join(", ");
  return `"${name}" is already connected ${times}${labels ? ` (${labels})` : ""}. Approving adds another connection and leaves the others.`;
}

function Notice({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 text-center">
      <p role="status" className="text-sm text-[var(--ink-2)]">{message}</p>
      {children}
    </div>
  );
}

export default function ConnectAgentPage({
  target,
  session,
  onSignInClick,
  onSignOut,
  onClose,
}: ConnectAgentPageProps) {
  const readRequest = useMutation(tripcastApi.agentConnections.travelerReadAgentRequest);
  const approveAgent = useMutation(tripcastApi.agentConnections.travelerApproveAgent);
  const denyAgent = useMutation(tripcastApi.agentConnections.travelerDenyAgent);

  const framed = window.top !== window.self;
  const requestId = "requestId" in target ? target.requestId : "";
  const token = session?.role === "traveler" ? session.token : null;
  const readKey = !framed && token && requestId ? `${token} ${requestId}` : null;

  const [read, setRead] = useState<{ key: string; view: AgentRequestView } | null>(null);
  const [returning, setReturning] = useState<Returning | null>(null);
  const [period, setPeriod] = useState<AgentPeriod>("90_days");
  const [label, setLabel] = useState("");
  const [share, setShare] = useState({ allowBiometrics: false, allowState: false });
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const readKeyRef = useRef<string | null>(null);

  // Every approval starts with nothing ticked.
  useEffect(() => {
    setShare({ allowBiometrics: false, allowState: false });
  }, [readKey]);

  useEffect(() => {
    if (!readKey || !token || readKeyRef.current === readKey) return;
    readKeyRef.current = readKey;
    // A request the service cannot read is shown the same way as an expired one.
    readRequest({ token, requestId }).then(
      (view) => setRead({ key: readKey, view }),
      () => setRead({ key: readKey, view: { status: "expired" } }),
    );
  }, [readKey, token, requestId, readRequest]);

  useEffect(() => {
    if (returning) window.location.assign(returning.redirectUrl);
  }, [returning]);

  const view = read && read.key === readKey ? read.view : null;
  const request = view?.status === "pending" ? view : null;

  const state = framed
    ? "framed"
    : returning
      ? "returning"
      : "errorCode" in target
        ? errorState(target.errorCode)
        : !requestId
          ? "expired"
          : !session
            ? "signed_out"
            : session.role !== "traveler"
              ? "follower"
              : !view
                ? "loading"
                : request
                  ? "card"
                  : "expired";

  useActiveUiContext(true, {
    sheetName: "ConnectAgentPage",
    label: TITLE,
    view: state,
    file: "src/features/agents/ConnectAgentPage.tsx",
  });

  async function decide(approved: boolean) {
    if (!token || !request || !readKey || isPending) return;
    setError(null);
    setIsPending(true);
    try {
      const trimmed = label.trim();
      const result = approved
        ? await approveAgent({ token, requestId, period, ...(share.allowBiometrics ? { allowBiometrics: true } : {}), ...(share.allowState ? { allowState: true } : {}), ...(trimmed ? { label: trimmed } : {}) })
        : await denyAgent({ token, requestId });
      if (result.status === "redirect") {
        setReturning({ approved, redirectUrl: result.redirectUrl });
      } else if (result.status === "agent_limit") {
        setRead({ key: readKey, view: { ...request, agentLimitReached: true } });
      } else {
        setRead({ key: readKey, view: { status: "expired" } });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(
        message.toLowerCase().includes("rate")
          ? "Too many actions. Try again later."
          : "Action failed. Please try again.",
      );
    } finally {
      setIsPending(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Enter in the label field submits; it must not approve past the agent limit.
    if (!request?.agentLimitReached) void decide(true);
  }

  function body() {
    if (state === "framed") {
      return <Notice message="TripCast cannot connect an AI agent from inside another site. Open it in its own tab." />;
    }
    if (state === "returning" && returning && request) {
      const outcome = returning.approved ? "Approved" : "Not connected";
      return <Notice message={`${outcome}. Returning to ${request.redirectHost}…`} />;
    }
    if (state === "signed_out") {
      return (
        <Notice message={MESSAGES.signed_out}>
          <Button type="button" onClick={onSignInClick}>Traveler sign in</Button>
        </Notice>
      );
    }
    if (state === "follower") {
      return (
        <Notice message={MESSAGES.follower}>
          <Button type="button" onClick={onSignOut}>Sign out</Button>
          <Button type="button" variant="outline" onClick={onClose}>Open TripCast</Button>
        </Notice>
      );
    }
    if (state === "expired" || state === "unknown_app" || state === "busy") {
      return (
        <Notice message={MESSAGES[state]}>
          <Button type="button" onClick={onClose}>Open TripCast</Button>
        </Notice>
      );
    }
    if (state !== "card" || !request) return <Notice message="Loading..." />;

    const { clientName, clientHost, redirectHost, existingConnections, agentLimitReached } = request;
    return (
      <form className="flex flex-col gap-4 text-sm text-[var(--ink-1)]" onSubmit={handleSubmit}>
        <p className="break-words">{`"${clientName}" wants to act as you on TripCast.`}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-[var(--ink-3)]">App</dt>
          <dd className="min-w-0 break-all font-semibold">{clientHost}</dd>
          <dt className="text-[var(--ink-3)]">Returns to</dt>
          <dd className="min-w-0 break-all font-semibold">{redirectHost}</dd>
        </dl>
        {isThisComputer(redirectHost) ? (
          <p role="alert" className={`${warningClass} break-words`}>
            {`! This returns to a program on this computer (localhost). Any program here could claim to be "${clientName}".`}
          </p>
        ) : null}
        {isDifferentSite(clientHost, redirectHost) ? (
          <p role="alert" className={warningClass}>! The app and the return address are on different sites.</p>
        ) : null}
        <ul className="list-disc pl-5 text-[var(--ink-2)]">
          <li>Reads trips, missions, stories and current location</li>
          <li>Creates missions, adds stories, sets the current activity</li>
        </ul>
        {agentLimitReached ? null : SHARE_OPTIONS.map((option) => (
          <label key={option.key} className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              aria-label={option.title}
              aria-describedby={`connect-agent-${option.key}`}
              checked={share[option.key]}
              disabled={isPending}
              onChange={(event) => setShare({ ...share, [option.key]: event.target.checked })}
            />
            <span className="min-w-0">
              <span className="block font-semibold">{option.title}</span>
              <span id={`connect-agent-${option.key}`} className="block text-[var(--ink-3)]">{option.help}</span>
            </span>
          </label>
        ))}
        <p className="text-[var(--ink-2)]">What it reads is sent to the company that runs the agent.</p>
        <p className="font-semibold">Only approve if you just started connecting from this app.</p>
        {existingConnections.length > 0 ? (
          <p className="break-words text-[var(--ink-2)]">{alreadyConnected(clientName, existingConnections)}</p>
        ) : null}
        {agentLimitReached ? (
          <p role="alert" className={warningClass}>
            5 agents are connected. Revoke one first, in Options → AI agents.
          </p>
        ) : (
          <>
            <label className="flex flex-col gap-1.5 font-semibold">
              Label (optional)
              <Input
                className="truncate"
                placeholder="e.g. Claude Code · laptop"
                value={label}
                disabled={isPending}
                onChange={(event) => setLabel(event.target.value)}
              />
            </label>
            <div role="radiogroup" aria-labelledby="connect-agent-period" className="flex flex-col gap-1">
              <span id="connect-agent-period" className="font-semibold">Stay connected for</span>
              {PERIODS.map((option) => (
                <label key={option.value} className="flex min-h-9 items-center gap-2">
                  <input
                    type="radio"
                    name="connect-agent-period"
                    value={option.value}
                    checked={period === option.value}
                    disabled={isPending}
                    onChange={() => setPeriod(option.value)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </>
        )}
        {error ? <p role="alert" className={warningClass}>{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={isPending} onClick={() => void decide(false)}>
            Deny
          </Button>
          {agentLimitReached ? null : (
            <Button type="submit" disabled={isPending}>Approve</Button>
          )}
        </div>
      </form>
    );
  }

  return <AuthShell title={TITLE}>{body()}</AuthShell>;
}
