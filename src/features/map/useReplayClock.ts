import { useCallback, useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { useDebugLogger } from "../../debug/useDebugLogger";
import {
  estimateReplayBufferMs,
  REPLAY_PREFETCH_SECONDS,
  REPLAY_TARGET_BUFFER_SECONDS,
  replayTransitionMs,
  type ProgressiveReplaySession,
  type ReplayPin,
  type ReplaySessionSnapshot,
} from "./replaySession";
import { advanceReplayIndex, replayBeatMs, replayPinStep } from "./replayTiming";

/**
 * Replay's clock: moves the playhead one beat at a time, pauses at the last loaded pin and loads the next pages before
 * playback reaches it. All state lives in TripMap. `requestReplayMore` changes with every beat on purpose: that re-runs
 * the refill effect.
 */
export function useReplayClock({
  log,
  replayPins,
  replayEndIndex,
  replayActive,
  replayPlayheadIndex,
  setReplayPlayheadIndex,
  replayPaused,
  setReplayPaused,
  replayBuffering,
  setReplayBuffering,
  effectiveReplaySpeed,
  replaySessionState,
  setReplaySessionState,
  replaySessionRef,
  replayBufferStartedAtRef,
  replayIntendedToPlayRef,
  snappedReplayEventRef,
}: {
  log: ReturnType<typeof useDebugLogger>;
  replayPins: ReplayPin[];
  replayEndIndex: number;
  replayActive: boolean;
  replayPlayheadIndex: number | null;
  setReplayPlayheadIndex: Dispatch<SetStateAction<number | null>>;
  replayPaused: boolean;
  setReplayPaused: Dispatch<SetStateAction<boolean>>;
  replayBuffering: boolean;
  setReplayBuffering: Dispatch<SetStateAction<boolean>>;
  effectiveReplaySpeed: number;
  replaySessionState: ReplaySessionSnapshot;
  setReplaySessionState: Dispatch<SetStateAction<ReplaySessionSnapshot>>;
  replaySessionRef: RefObject<ProgressiveReplaySession | null>;
  replayBufferStartedAtRef: RefObject<number | null>;
  replayIntendedToPlayRef: RefObject<boolean>;
  snappedReplayEventRef: RefObject<string | null>;
}) {
  useEffect(() => {
    if (!replayActive || replayPlayheadIndex === null || replayPaused) return;

    if (replaySessionState.hasMore && replayPlayheadIndex >= replayPins.length - 1) {
      replayIntendedToPlayRef.current = true;
      if (replayBufferStartedAtRef.current === null) {
        replayBufferStartedAtRef.current = performance.now();
        log.logMap("replay:buffer:start", {
          reason: "loaded-edge",
          playhead: replayPlayheadIndex,
          pins: replayPins.length,
        });
      }
      setReplayBuffering(true);
      setReplayPaused(true);
      return;
    }

    // Variable beat: breadcrumb beats tick at REPLAY_BASE_BEAT_MS; checkpoint
    // beats dwell longer so the POI overlay can breathe. Both scale by replaySpeed.
    const pin = replayPlayheadIndex < replayPins.length ? replayPins[replayPlayheadIndex] : null;
    const isAtEnd = replayPlayheadIndex >= replayEndIndex;
    const beatMs = isAtEnd
      ? 5000 // Pause for 5 seconds at the end before looping
      : replayTransitionMs(pin ?? undefined, replayPins[(replayPlayheadIndex ?? 0) + 1], effectiveReplaySpeed, replayBeatMs);

    // At high speed the beat floors at 60ms, so advance several breadcrumbs per beat
    // (without skipping stories) to make higher multipliers genuinely traverse faster.
    const step = pin?.compact ? 1 : replayPinStep(effectiveReplaySpeed);
    const timeout = window.setTimeout(() => {
      setReplayPlayheadIndex((current) => {
        if (current === null) return current;
        if (current >= replayEndIndex) {
          // Loop back to start
          snappedReplayEventRef.current = null;
          return 0;
        }
        return advanceReplayIndex(current, replayPins, replayEndIndex, step);
      });
    }, beatMs);
    return () => window.clearTimeout(timeout);
    // The refs and setters on the last two lines never change identity, so they never re-run this.
  }, [
    replayActive, replayPlayheadIndex, replayEndIndex, replayPins, replaySessionState.hasMore, effectiveReplaySpeed, replayPaused, log,
    replayIntendedToPlayRef, replayBufferStartedAtRef, snappedReplayEventRef,
    setReplayBuffering, setReplayPaused, setReplayPlayheadIndex,
  ]);

  const requestReplayMore = useCallback(async (reason: "low-buffer" | "loaded-edge" | "next" | "retry") => {
    const session = replaySessionRef.current;
    if (!session || !session.snapshot().hasMore) return;
    const bufferBeforeMs = estimateReplayBufferMs(
      session.snapshot().pins,
      replayPlayheadIndex ?? 0,
      effectiveReplaySpeed,
      replayBeatMs,
      replayPinStep,
    );
    log.logMap("replay:load:trigger", {
      reason,
      playhead: replayPlayheadIndex,
      pins: session.snapshot().pins.length,
      bufferBeforeMs,
    });
    let next = session.snapshot();
    do {
      next = await session.loadMore(reason);
      // The session ended while this page loaded (a view change, a new replay): drop the page.
      if (replaySessionRef.current !== session) return;
      setReplaySessionState({ ...next });
      if (next.error) break;
    } while (
      next.hasMore &&
      estimateReplayBufferMs(
        next.pins,
        replayPlayheadIndex ?? 0,
        effectiveReplaySpeed,
        replayBeatMs,
        replayPinStep,
      ) < REPLAY_TARGET_BUFFER_SECONDS * 1_000
    );
    if (replayBufferStartedAtRef.current !== null) {
      log.logMap("replay:buffer:end", {
        reason,
        durationMs: Math.round(performance.now() - replayBufferStartedAtRef.current),
        playhead: replayPlayheadIndex,
        pins: next.pins.length,
        bufferAfterMs: estimateReplayBufferMs(next.pins, replayPlayheadIndex ?? 0, effectiveReplaySpeed, replayBeatMs, replayPinStep),
        error: next.error !== null,
      });
      replayBufferStartedAtRef.current = null;
    }
    setReplayBuffering(false);
    if (next.error) {
      setReplayPaused(true);
      return;
    }
    if (replayIntendedToPlayRef.current) {
      replayIntendedToPlayRef.current = false;
      setReplayPaused(false);
    }
    // The refs and setters on the last two lines never change identity.
  }, [
    effectiveReplaySpeed, log, replayPlayheadIndex,
    replaySessionRef, replayBufferStartedAtRef, replayIntendedToPlayRef,
    setReplaySessionState, setReplayBuffering, setReplayPaused,
  ]);

  useEffect(() => {
    if (!replayActive || replayPlayheadIndex === null || !replaySessionState.hasMore || replaySessionState.loading) return;
    const bufferedMs = estimateReplayBufferMs(
      replayPins,
      replayPlayheadIndex,
      effectiveReplaySpeed,
      replayBeatMs,
      replayPinStep,
    );
    if (replayBuffering || bufferedMs < REPLAY_PREFETCH_SECONDS * 1_000) {
      void requestReplayMore(replayBuffering ? "loaded-edge" : "low-buffer");
    }
  }, [replayActive, replayPlayheadIndex, replayPins, replaySessionState.hasMore, replaySessionState.loading, replayBuffering, effectiveReplaySpeed, requestReplayMore]);

  return requestReplayMore;
}
