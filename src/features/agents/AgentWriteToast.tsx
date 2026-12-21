import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { AgentWriteAction } from "../../convex/tripcastApi";
import { useOptionalTripContext } from "../../providers/TripContextProvider";
import { useAgentWrites, type AgentDisconnect } from "./useAgentWrites";

const TOAST_MS = 8000;
const MAX_STACKED = 3;

const TOOL_TEXT: Record<string, { action: string; onTrip: string }> = {
  create_mission: { action: "created a mission", onTrip: "in" },
  add_story: { action: "added a story", onTrip: "to" },
  set_current_activity: { action: "set your current activity", onTrip: "on" },
};
const UNKNOWN_TOOL_TEXT = { action: "made a change", onTrip: "to" };

type ToastItem =
  | { key: string; kind: "write"; write: AgentWriteAction }
  | { key: string; kind: "disconnect"; disconnect: AgentDisconnect };

const agentTitle = (name: string, label: string | null) => (label ? `${name} (${label})` : name);

const toastClass =
  "pointer-events-auto w-fit max-w-full rounded-md bg-[var(--bg-card)] px-4 py-2 text-center text-sm font-medium text-[var(--ink-1)] shadow-lg";

function Toast({ item, viewingTripId, onDone, onOpen, onShown }: {
  item: ToastItem;
  viewingTripId: string | null;
  onDone: (key: string) => void;
  onOpen: (write: AgentWriteAction) => void;
  onShown: (createdAt: number) => void;
}) {
  // Mounted only once on screen, so the 8 seconds start when it can be read.
  useEffect(() => {
    const timer = setTimeout(() => onDone(item.key), TOAST_MS);
    return () => clearTimeout(timer);
  }, [item.key, onDone]);
  const disconnectedAt = item.kind === "disconnect" ? item.disconnect.createdAt : null;
  useEffect(() => {
    if (disconnectedAt !== null) onShown(disconnectedAt);
  }, [disconnectedAt, onShown]);

  if (item.kind === "disconnect") {
    const { agentName, agentLabel } = item.disconnect;
    return (
      <div role="status" className={toastClass}>
        {agentTitle(agentName, agentLabel)} was disconnected: its sign-in was reused. Connect it again if this was you.
      </div>
    );
  }

  const { write } = item;
  const text = TOOL_TEXT[write.tool] ?? UNKNOWN_TOOL_TEXT;
  const elsewhere = viewingTripId !== null && write.tripId !== null && write.tripId !== viewingTripId;
  const trip = elsewhere && write.tripTitle ? ` ${text.onTrip} ${write.tripTitle}` : "";
  return (
    <div role="status" className="flex max-w-full justify-center">
      <button
        type="button"
        className={`${toastClass} break-words`}
        onClick={() => {
          onDone(item.key);
          onOpen(write);
        }}
      >
        <span className="block">{`${agentTitle(write.agentName, write.agentLabel)} ${text.action}${trip}`}</span>
        <span className="block text-xs text-[var(--ink-3)]">Tap to open</span>
      </button>
    </div>
  );
}

/** The Traveler's notices for what agents did, above any sheet. Mounted at app level; never for a Follower. */
export function AgentWriteToasts({ token, onOpen, onShowAll }: {
  token: string;
  onOpen: (write: AgentWriteAction) => void;
  /** "+N more": show the AI agents sheet. */
  onShowAll: () => void;
}) {
  const { viewingTripId } = useOptionalTripContext();
  const [items, setItems] = useState<ToastItem[]>([]);
  // Disconnects already queued this session (the summary repeats them until they have been shown).
  const queuedRef = useRef(new Set<string>());

  const onWrites = useCallback((writes: AgentWriteAction[]) => {
    setItems((current) => [
      ...current,
      ...writes.map((write): ToastItem => ({ key: write.actionId, kind: "write", write })),
    ]);
  }, []);
  const onDisconnects = useCallback((disconnects: AgentDisconnect[]) => {
    const fresh = disconnects.flatMap((disconnect): ToastItem[] => {
      const key = `disconnect:${disconnect.credentialId}:${disconnect.createdAt}`;
      if (queuedRef.current.has(key)) return [];
      queuedRef.current.add(key);
      return [{ key, kind: "disconnect", disconnect }];
    });
    if (fresh.length > 0) setItems((current) => [...current, ...fresh]);
  }, []);
  const { markDisconnectShown } = useAgentWrites(token, onWrites, onDisconnects);
  const dismiss = useCallback((key: string) => setItems((current) => current.filter((item) => item.key !== key)), []);

  if (items.length === 0) return null;
  const more = items.length - MAX_STACKED;
  return createPortal(
    <div data-fold-segment="toast-agent" className="pointer-events-none fixed inset-x-3 bottom-[calc(112px+env(safe-area-inset-bottom,0px))] z-[70] flex flex-col items-center gap-2">
      {items.slice(0, MAX_STACKED).map((item) => (
        <Toast
          key={item.key}
          item={item}
          viewingTripId={viewingTripId}
          onDone={dismiss}
          onOpen={onOpen}
          onShown={markDisconnectShown}
        />
      ))}
      {more > 0 ? (
        <button
          type="button"
          className={toastClass}
          onClick={() => {
            // The sheet lists the writes. Disconnects not yet read stay queued.
            setItems((current) => current.filter((item) => item.kind === "disconnect"));
            onShowAll();
          }}
        >
          +{more} more
        </button>
      ) : null}
    </div>,
    document.body,
  );
}
