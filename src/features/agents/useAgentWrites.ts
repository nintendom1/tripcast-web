import { useCallback, useEffect, useRef, useState } from "react";
import { useConvex, useQuery } from "convex/react";

import { tripcastApi, type AgentSummary, type AgentWriteAction } from "../../convex/tripcastApi";
import { log as debugLog } from "../../debug/debugLogger";

// The newest disconnect notice shown on this device.
const DISCONNECT_SEEN_KEY = "tripcast.agent.disconnectSeenAt";
// Holding this many rows moves the cursor, before the 20-row limit can hide a write.
const MOVE_CURSOR_AT = 15;

export type AgentDisconnect = AgentSummary["disconnects"][number];

function readDisconnectSeenAt(): number {
  try {
    return Number(localStorage.getItem(DISCONNECT_SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * The Traveler's app-level listener for what agents did. `onWrites` gets each new write once, oldest first;
 * `onDisconnects` gets the reuse disconnects this device has not shown yet. Call `markDisconnectShown` when one
 * is on screen. Writes are only listened for while an agent is connected. Both callbacks must be stable.
 */
export function useAgentWrites(
  token: string,
  onWrites: (writes: AgentWriteAction[]) => void,
  onDisconnects: (disconnects: AgentDisconnect[]) => void,
) {
  const [seenAt, setSeenAt] = useState(readDisconnectSeenAt);
  const summary = useQuery(tripcastApi.agentConnections.travelerGetAgentSummary, {
    token,
    ...(seenAt ? { disconnectSeenAt: seenAt } : {}),
  });

  // The summary is briefly unknown while it re-subscribes: keep the last answer so the write listener stays put.
  const [connected, setConnected] = useState(false);
  // Ended connections stay listed until removed, so only live ones count; re-check at the next end
  // (one timer, no polling) so an agent expiring during a session stops the listener.
  const [now, setNow] = useState(() => Date.now());
  const connections = summary?.connections;
  const nextEnd =
    connections?.reduce<number | null>(
      (soonest, c) => (c.endsAt !== null && c.endsAt > now && (soonest === null || c.endsAt < soonest) ? c.endsAt : soonest),
      null,
    ) ?? null;
  useEffect(() => {
    if (nextEnd === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(nextEnd - Date.now(), 0) + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
    // `now` re-arms the timer after a capped wake-up (setTimeout tops out near 24.8 days).
  }, [nextEnd, now]);
  const connectionCount = connections?.filter((c) => c.endsAt === null || c.endsAt > now).length;
  if (connectionCount !== undefined && connected !== connectionCount > 0) setConnected(connectionCount > 0);

  // Listening starts after the last write so far, asked once. The argument then stays fixed until the cursor moves.
  const convex = useConvex();
  const [afterSeq, setAfterSeq] = useState<number | null>(null);
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    convex.query(tripcastApi.agentActions.travelerGetAgentWriteBaseline, { token }).then(
      (baseline) => {
        if (!cancelled) setAfterSeq(baseline);
      },
      (error: unknown) => {
        debugLog("error", "useAgentWrites", "agent:listen:error", "query", {
          message: error instanceof Error ? error.message : String(error),
        });
      },
    );
    return () => {
      cancelled = true;
      setAfterSeq(null);
    };
  }, [connected, convex, token]);
  const writes = useQuery(
    tripcastApi.agentActions.travelerListNewAgentWrites,
    connected && afterSeq !== null ? { token, afterSeq } : "skip",
  );

  // Sequence numbers only grow, so the newest delivered one marks what has been shown.
  const deliveredSeqRef = useRef(0);
  useEffect(() => {
    if (!writes?.length) return;
    const fresh = writes.filter((write) => write.seq > deliveredSeqRef.current);
    const lastSeq = writes[writes.length - 1].seq;
    if (fresh.length > 0) {
      deliveredSeqRef.current = lastSeq;
      onWrites(fresh);
    }
    if (writes.length >= MOVE_CURSOR_AT) setAfterSeq(lastSeq);
  }, [writes, onWrites]);

  const disconnects = summary?.disconnects;
  useEffect(() => {
    const unseen = disconnects?.filter((disconnect) => disconnect.createdAt > seenAt) ?? [];
    if (unseen.length > 0) onDisconnects(unseen);
  }, [disconnects, seenAt, onDisconnects]);

  const markDisconnectShown = useCallback((createdAt: number) => {
    const next = Math.max(createdAt, readDisconnectSeenAt());
    try {
      localStorage.setItem(DISCONNECT_SEEN_KEY, String(next));
    } catch {
      // Storage blocked: the notice can show again after a reload.
    }
    setSeenAt((current) => Math.max(current, next));
  }, []);

  return { markDisconnectShown };
}
