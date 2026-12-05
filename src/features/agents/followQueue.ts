// Follow AI Edits: agent writes open one after another, in write order, until the Traveler touches anything.
import { useCallback, useEffect, useRef, useState } from "react";

import type { AgentWriteAction } from "../../convex/tripcastApi";
import { isBusy, setFollowOwned } from "./useIsBusy";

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
  const busy = () => pointers.size > 0 || isBusy();

  function stop() {
    generation += 1;
    queue = [];
    clearTimeout(timer);
    timer = undefined;
  }

  const onPointerDown = (event: Event) => pointers.add((event as PointerEvent).pointerId);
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
      if (busy()) {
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
      if (busy()) {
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
      return () => {
        POINTER_LISTENERS.forEach(([type, on]) => window.removeEventListener(type, on, { capture: true }));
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
