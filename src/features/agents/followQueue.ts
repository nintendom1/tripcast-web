// Follow AI Edits: agent writes open one after another, in write order, until the Traveler touches anything.
import { useCallback, useEffect, useRef, useState } from "react";

import type { AgentWriteAction } from "../../convex/tripcastApi";
import { getFollowOverStory } from "./followEditsSetting";
import { isBusy, setFollowOwned } from "./useIsBusy";

/** The tools that only ask the app to look somewhere: they change nothing, so they are tied to Follow AI Edits. */
export const NAVIGATION_TOOLS: ReadonlySet<string> = new Set(["focus_story", "focus_map"]);
/** The tools whose write leaves nothing to open: no "Tap to open" on its toast, no Open button in Activity. */
export const NOTHING_TO_OPEN: ReadonlySet<string> = new Set(["delete_story"]);

// Navigation is only worth following while it is fresh. The app hears of a write while it is open, so after a
// reconnect, a phone waking from sleep or a slow network an old request would move the map or replace a Story out of
// the blue. A live write arrives within a second or two, so 60 s never drops one from a healthy connection. `createdAt`
// is server time compared with this device's clock: a clock more than a minute fast drops all navigation, and a slow
// one lets older requests through by that much.
export const NAVIGATION_MAX_AGE_MS = 60_000;

/**
 * Whether a new write is shown at all. Navigation is dropped, with no toast and no movement, while Follow AI Edits is
 * off on this device or once it is stale; every other tool is always shown.
 */
export function isWantedWrite(write: { tool: string; createdAt: number }, now: number, followEdits: boolean): boolean {
  if (!NAVIGATION_TOOLS.has(write.tool)) return true;
  return followEdits && now - write.createdAt <= NAVIGATION_MAX_AGE_MS;
}

/**
 * Whether this write may replace a Story the Traveler is reading: an explicit request to look somewhere always may,
 * anything else only when the Traveler allowed it. Forms, dialogs, Replay and an open editor still stop it.
 */
export const mayReplaceStory = (write: { tool: string }) => NAVIGATION_TOOLS.has(write.tool) || getFollowOverStory();

/** The busy check for this write; the map asks it again before opening what the queue sent. */
export const isBusyFor = (write: { tool: string }) => isBusy({ ignoreStory: mayReplaceStory(write) });

export const FOLLOW_STEP_MS = 5000;
// A tap or drag starts with pointerdown or touchstart; wheel is a scroll without either.
const INPUT_EVENTS = ["pointerdown", "touchstart", "wheel", "keydown"] as const;

export type FollowTicket = {
  /** False once the queue was stopped: an item still being looked up must not open. */
  isCurrent: () => boolean;
  /** Call when opening the item: it is not the Traveler's until they touch it. */
  claim: () => void;
};

/** An item to open: tapped by the Traveler, or sent by the queue with a `follow` ticket. */
export type AgentOpenRequest = AgentWriteAction & { follow?: FollowTicket };

/** Returns false when the write is not one to open; the queue then moves straight to the next. */
export type FollowOpen = (write: AgentWriteAction, ticket: FollowTicket) => boolean;

export function createFollowQueue(open: FollowOpen) {
  let queue: AgentWriteAction[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  // Pointers already down (mid-pan, long-press) send no new event, so they are tracked.
  const pointers = new Set<number>();
  const busy = (write: AgentWriteAction) => pointers.size > 0 || isBusyFor(write);

  function stop() {
    generation += 1;
    queue = [];
    clearTimeout(timer);
    timer = undefined;
  }

  // A new primary press starts a new gesture, so any id still held lost its pointerup: drop it.
  const onPointerDown = (event: Event) => {
    const pointer = event as PointerEvent;
    if (pointer.isPrimary) pointers.clear();
    pointers.add(pointer.pointerId);
  };
  // Leaving the window or hiding the page ends every gesture, even without pointerup.
  const clearPointers = () => pointers.clear();
  const onVisibility = () => {
    if (document.visibilityState === "hidden") pointers.clear();
  };
  const onPointerEnd = (event: Event) => pointers.delete((event as PointerEvent).pointerId);
  const POINTER_LISTENERS = [
    ["pointerdown", onPointerDown],
    ["pointerup", onPointerEnd],
    ["pointercancel", onPointerEnd],
  ] as const;

  function onInput() {
    stop();
    setFollowOwned(false);
  }

  function step() {
    timer = undefined;
    while (queue.length > 0) {
      if (busy(queue[0])) {
        stop();
        return;
      }
      const write = queue.shift()!;
      const current = generation;
      const ticket = { isCurrent: () => current === generation, claim: () => setFollowOwned(true) };
      if (open(write, ticket)) {
        timer = setTimeout(step, FOLLOW_STEP_MS);
        return;
      }
    }
  }

  return {
    push(writes: AgentWriteAction[]) {
      if (writes.length === 0) return;
      if (busy(writes[0])) {
        stop();
        return;
      }
      queue.push(...writes);
      if (timer === undefined) step();
    },
    /** Listens for the Traveler's input until the returned function is called. */
    start() {
      INPUT_EVENTS.forEach((type) => window.addEventListener(type, onInput, { capture: true, passive: true }));
      POINTER_LISTENERS.forEach(([type, on]) => window.addEventListener(type, on, { capture: true, passive: true }));
      window.addEventListener("blur", clearPointers);
      document.addEventListener("visibilitychange", onVisibility);
      return () => {
        POINTER_LISTENERS.forEach(([type, on]) => window.removeEventListener(type, on, { capture: true }));
        window.removeEventListener("blur", clearPointers);
        document.removeEventListener("visibilitychange", onVisibility);
        pointers.clear();
        INPUT_EVENTS.forEach((type) => window.removeEventListener(type, onInput, { capture: true }));
        onInput();
      };
    },
  };
}

/** A queue for as long as the component is mounted. Returns a stable `push`. */
export function useFollowQueue(open: FollowOpen) {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  const [queue] = useState(() => createFollowQueue((write, ticket) => openRef.current(write, ticket)));
  useEffect(() => queue.start(), [queue]);
  return useCallback((writes: AgentWriteAction[]) => queue.push(writes), [queue]);
}
