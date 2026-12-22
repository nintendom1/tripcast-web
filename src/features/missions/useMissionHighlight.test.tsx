import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMissionHighlight } from "./useMissionHighlight";

describe("useMissionHighlight", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("highlights after 100 ms and clears 2000 ms later", () => {
    const { result } = renderHook(() => useMissionHighlight());

    act(() => result.current.queueMissionHighlight("Mission-1"));
    act(() => vi.advanceTimersByTime(99));
    expect(result.current.highlightedMissionId).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.highlightedMissionId).toBe("Mission-1");
    act(() => vi.advanceTimersByTime(1999));
    expect(result.current.highlightedMissionId).toBe("Mission-1");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.highlightedMissionId).toBeNull();
  });

  it("leaves no timer behind on unmount", () => {
    const { result, unmount } = renderHook(() => useMissionHighlight());

    act(() => result.current.queueMissionHighlight("Mission-1"));
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
