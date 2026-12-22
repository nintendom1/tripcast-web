const REPLAY_BASE_BEAT_MS = 200;
// Checkpoint pins dwell longer than the base beat so the POI overlay has room to
// slide in, be read, and slide out. Scales with replaySpeed like the base beat, but
// never below the floor so the card still plays its slide-in/out even at high speed.
export const REPLAY_CHECKPOINT_DWELL_MS = 3000;
const REPLAY_CHECKPOINT_DWELL_FLOOR_MS = 700;
// The finale credits play the map replay at a fixed cinematic 0.5x. Scoped to the
// finale via effectiveReplaySpeed so it never persists to the user's normal replay.
export const FINALE_REPLAY_SPEED = 0.5;
// Cap for the delay before the POI overlay appears on a checkpoint beat (so the card
// animates in after the camera eases onto the pin). The actual delay scales down with
// the checkpoint dwell at higher speeds — see the overlay effect.
export const REPLAY_OVERLAY_SETTLE_MS = 650;
// Single source of truth for a replay pin's beat duration: breadcrumbs tick at the
// base beat (60ms floor), checkpoints dwell longer (REPLAY_CHECKPOINT_DWELL_FLOOR_MS
// floor); both scale by replaySpeed. Used by the beat scheduler, the camera ease, and
// the marker glide so the three can never drift out of sync.
export function replayBeatMs(kind: "checkpoint" | "breadcrumb", replaySpeed: number) {
  const base = kind === "checkpoint" ? REPLAY_CHECKPOINT_DWELL_MS : REPLAY_BASE_BEAT_MS;
  const floor = kind === "checkpoint" ? REPLAY_CHECKPOINT_DWELL_FLOOR_MS : 60;
  return Math.max(floor, Math.round(base / replaySpeed));
}
// Above the ~3.3x beat floor, ticking faster than 60ms just floods the render loop, so
// higher speeds stop covering more ground. Instead, advance multiple breadcrumbs per
// floored beat = how many breadcrumbs *would* have elapsed in one floored beat at this
// speed. So 30x genuinely traverses ~6x faster than 5x without a faster tick rate.
export function replayPinStep(replaySpeed: number) {
  const idealBeatMs = REPLAY_BASE_BEAT_MS / replaySpeed;
  return Math.max(1, Math.round(replayBeatMs("breadcrumb", replaySpeed) / idealBeatMs));
}
// Advance the playhead by up to `step` pins, but never skip past a checkpoint (story) —
// stop on the first one in range so every story still gets its dwell and card.
export function advanceReplayIndex(
  current: number,
  pins: readonly { kind: "checkpoint" | "breadcrumb" }[],
  endIndex: number,
  step: number,
) {
  const target = Math.min(current + Math.max(1, step), endIndex);
  for (let i = current + 1; i <= target && i < endIndex; i += 1) {
    if (pins[i]?.kind === "checkpoint") return i;
  }
  return target;
}

export const FINALE_FIT_MAX_ZOOM = 18;
// Discrete playback speeds offered in the Speed sheet. 20x/30x clamp at the
// 60ms beat floor in the beat-scheduling effect, so they top out near 16x of
// visible cadence — kept for parity with the design's fast-shuttle affordance.
export const REPLAY_SPEED_OPTIONS = [0.5, 1, 2, 5, 10, 20, 30] as const;

export function formatReplayDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
}
