import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followerDotStatus, travelerDotStatus, useRippleCount } from "./travelerDotStatus";

describe("travelerDotStatus", () => {
  it("is off when not sharing, whatever the phase", () => {
    expect(travelerDotStatus({ isSharing: false, phase: "offline", captureReadiness: "starting" })).toBe("off");
  });

  it.each(["offline", "retrying", "paused", "storage-error", "sign-in-expired"] as const)("is trouble for %s", (phase) => {
    expect(travelerDotStatus({ isSharing: true, phase, captureReadiness: "ready" })).toBe("trouble");
  });

  it("lets trouble win over starting", () => {
    expect(travelerDotStatus({ isSharing: true, phase: "offline", captureReadiness: "starting" })).toBe("trouble");
  });

  it("is starting while capture is starting", () => {
    expect(travelerDotStatus({ isSharing: true, phase: "idle", captureReadiness: "starting" })).toBe("starting");
  });

  it.each(["idle", "healthy", "syncing"] as const)("is live for phase %s", (phase) => {
    expect(travelerDotStatus({ isSharing: true, phase, captureReadiness: "ready" })).toBe("live");
    expect(travelerDotStatus({ isSharing: true, phase, captureReadiness: "degraded" })).toBe("live");
  });

  it("follower is live with a location and off without", () => {
    expect(followerDotStatus(true)).toBe("live");
    expect(followerDotStatus(false)).toBe("off");
  });
});

describe("useRippleCount", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
  });
  afterEach(() => vi.useRealTimers());

  const setup = (signal: number | null, active = true) =>
    renderHook((p: { signal: number | null; active: boolean }) => useRippleCount(p.signal, p.active), {
      initialProps: { signal, active },
    });

  it("does not ripple for the value present at mount", () => {
    const { result } = setup(5);
    expect(result.current).toBe(0);
  });

  it("does not ripple for the first value after a null (first load)", () => {
    const { result, rerender } = setup(null);
    rerender({ signal: 1000, active: true });
    expect(result.current).toBe(0);
  });

  it("ripples once per advance", () => {
    const { result, rerender } = setup(0);
    rerender({ signal: 1, active: true });
    expect(result.current).toBe(1);
    vi.setSystemTime(104_000);
    rerender({ signal: 2, active: true });
    expect(result.current).toBe(2);
  });

  it("makes a burst one ripple", () => {
    const { result, rerender } = setup(0);
    rerender({ signal: 7, active: true });
    expect(result.current).toBe(1);
  });

  it("allows at most one ripple per 3 s", () => {
    const { result, rerender } = setup(0);
    rerender({ signal: 1, active: true });
    vi.setSystemTime(101_000);
    rerender({ signal: 2, active: true });
    expect(result.current).toBe(1);
    vi.setSystemTime(103_001);
    rerender({ signal: 3, active: true });
    expect(result.current).toBe(2);
  });

  it("ignores an unchanged signal", () => {
    const { result, rerender } = setup(3);
    rerender({ signal: 3, active: true });
    expect(result.current).toBe(0);
  });

  it("ripples when a parked Traveler moves again, though freshUntil drops from 12 h to 2 min", () => {
    const { result, rerender } = setup(43_300_000, false);
    rerender({ signal: 220_000, active: true });
    expect(result.current).toBe(1);
  });

  it("does not ripple while inactive, and does not replay the missed advance", () => {
    const { result, rerender } = setup(0, false);
    rerender({ signal: 1, active: false });
    expect(result.current).toBe(0);
    rerender({ signal: 1, active: true });
    expect(result.current).toBe(0);
    act(() => undefined);
  });
});
