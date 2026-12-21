// Calm mode: in Split View, after CALM_AFTER_MS with no input, TripCast quiets itself (see useCalmMode). Everything
// lives in this folder; remove it by deleting the folder plus the call sites listed in its README line in the PR.
/** Master switch. `false` makes the hook return false and attach no listeners. */
export const CALM_MODE_ENABLED = true;
export const CALM_AFTER_MS = 60_000;

export interface CalmInputs {
  split: boolean;
  /** document.visibilityState !== "hidden" */
  visible: boolean;
  /** Replay, typing, placement, a sheet or any other reason calm must not start. */
  blocked: boolean;
  lastInputAt: number;
  now: number;
}

/** Pure state machine: calm iff Split View, visible, nothing blocks it, and no input for CALM_AFTER_MS. */
export function computeCalm(i: CalmInputs, enabled: boolean = CALM_MODE_ENABLED): boolean {
  if (!enabled) return false;
  return i.split && i.visible && !i.blocked && i.now - i.lastInputAt >= CALM_AFTER_MS;
}

// Blocks registered by `useCalmBlock`: reason -> count of active registrations.
const blocks = new Map<string, number>();

export function addCalmBlock(reason: string): () => void {
  blocks.set(reason, (blocks.get(reason) ?? 0) + 1);
  return () => {
    const n = (blocks.get(reason) ?? 1) - 1;
    if (n <= 0) blocks.delete(reason);
    else blocks.set(reason, n);
  };
}

export function hasCalmBlock(): boolean {
  return blocks.size > 0;
}

/** True while the user is in a text field, so calm never interrupts typing. */
export function isTypingFocused(doc: Document = document): boolean {
  const el = doc.activeElement;
  if (!el || el === doc.body) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable === true;
}

// Tiny external store so any component can read `calm` without prop drilling.
let calmState = false;
const listeners = new Set<() => void>();
let wakeHandler: (() => void) | null = null;

export function isCalmNow(): boolean {
  return calmState;
}
export function subscribeCalm(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function publishCalm(next: boolean): void {
  if (next === calmState) return;
  calmState = next;
  if (next) document.documentElement.dataset.calm = "true";
  else delete document.documentElement.dataset.calm;
  listeners.forEach((fn) => fn());
}
export function setWakeHandler(fn: (() => void) | null): void {
  wakeHandler = fn;
}
export function wakeCalm(): void {
  wakeHandler?.();
}

/** The display-only browser GPS watcher may pause while calm, only with LIVE off (LIVE's native path is never touched). */
export function shouldPauseBrowserWatcher(calm: boolean, isLocationSharing: boolean): boolean {
  return calm && !isLocationSharing;
}
