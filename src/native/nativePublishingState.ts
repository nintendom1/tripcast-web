import { useSyncExternalStore } from "react";

export type NativePublishingPhase =
  | "idle"
  | "healthy"
  | "offline"
  | "syncing"
  | "retrying"
  | "storage-error"
  | "paused"
  | "sign-in-expired";

export type NativePublishingState = {
  phase: NativePublishingPhase;
  queueDepth: number;
  breadcrumbQueueDepth: number;
  capacityReached: boolean;
  completedDrainCount: number | null;
  /** Server-confirmed current-location uploads since launch; only ever counts up. */
  confirmedCount: number;
};

const INITIAL_STATE: NativePublishingState = {
  phase: "idle",
  queueDepth: 0,
  breadcrumbQueueDepth: 0,
  capacityReached: false,
  completedDrainCount: null,
  confirmedCount: 0,
};

let state = INITIAL_STATE;
const listeners = new Set<() => void>();

export function getNativePublishingState(): NativePublishingState {
  return state;
}

export function setNativePublishingState(next: Partial<NativePublishingState>): void {
  const updated = { ...state, ...next };
  if (
    updated.phase === state.phase &&
    updated.queueDepth === state.queueDepth &&
    updated.breadcrumbQueueDepth === state.breadcrumbQueueDepth &&
    updated.capacityReached === state.capacityReached &&
    updated.completedDrainCount === state.completedDrainCount &&
    updated.confirmedCount === state.confirmedCount
  ) {
    return;
  }
  state = updated;
  listeners.forEach((listener) => listener());
}

export function clearCompletedNativeDrain(): void {
  setNativePublishingState({ completedDrainCount: null });
}

export function resetNativePublishingState(): void {
  // The confirmation counter survives a reset so a consumer never sees it go backwards.
  state = { ...INITIAL_STATE, confirmedCount: state.confirmedCount };
  listeners.forEach((listener) => listener());
}

export function subscribeNativePublishingState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNativePublishingState(): NativePublishingState {
  return useSyncExternalStore(
    subscribeNativePublishingState,
    getNativePublishingState,
    getNativePublishingState,
  );
}
