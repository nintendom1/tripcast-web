import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFreshUntil } from "./useFreshUntil";

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
const GRACE = 2 * 60 * 1000;

type Location = Parameters<typeof useFreshUntil>[0];

function renderFresh(location: Location) {
  return renderHook((next: Location) => useFreshUntil(next), { initialProps: location });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useFreshUntil", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is hidden after freshUntil, and not before", () => {
    const location = { freshUntil: NOW + HOUR };
    const { result, rerender } = renderFresh(location);

    advance(HOUR);
    rerender({ ...location });
    expect(result.current).toBe(false);
    advance(1);
    expect(result.current).toBe(true);
  });

  it("on a fast clock, shows each newly received value for the grace period", () => {
    const { result, rerender } = renderFresh({ freshUntil: NOW - HOUR });

    expect(result.current).toBe(false);
    advance(GRACE);
    rerender({ freshUntil: NOW - HOUR });
    expect(result.current).toBe(false);
    advance(1);
    expect(result.current).toBe(true);

    rerender({ freshUntil: NOW - HOUR + 15_000 });
    expect(result.current).toBe(false);
    advance(GRACE + 1);
    expect(result.current).toBe(true);
  });

  it("does not restart the grace when the same value returns after an absent location", () => {
    const { result, rerender } = renderFresh({ freshUntil: NOW - HOUR });
    advance(GRACE + 1);

    rerender(undefined);
    rerender({ freshUntil: NOW - HOUR });
    expect(result.current).toBe(true);
  });

  it("follows freshUntil rather than parkedAt when both are present", () => {
    const { result } = renderFresh({ freshUntil: NOW + HOUR, parkedAt: NOW - 13 * HOUR });

    expect(result.current).toBe(false);
    advance(HOUR + 1);
    expect(result.current).toBe(true);
  });

  it("without freshUntil, hides a parked position on reaching 12 hours", () => {
    const { result } = renderFresh({ parkedAt: NOW - 11 * HOUR });

    advance(HOUR - 1);
    expect(result.current).toBe(false);
    advance(1);
    expect(result.current).toBe(true);
  });

  it("without freshUntil or parkedAt, never hides", () => {
    const { result } = renderFresh({});

    advance(48 * HOUR);
    expect(result.current).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([null, undefined])("is not expired for a %s location", (location) => {
    const { result } = renderFresh(location);

    expect(result.current).toBe(false);
  });
});
