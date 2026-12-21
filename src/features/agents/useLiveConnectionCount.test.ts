import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLiveConnectionCount } from "./useLiveConnectionCount";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useLiveConnectionCount", () => {
  it("is unknown while the list is, and counts connections with no end or an end ahead", () => {
    const hook = renderHook(({ list }) => useLiveConnectionCount(list), {
      initialProps: { list: undefined as { endsAt: number | null }[] | undefined },
    });
    expect(hook.result.current).toBeUndefined();
    hook.rerender({ list: [{ endsAt: null }, { endsAt: Date.now() + 5000 }, { endsAt: Date.now() - 1 }] });
    expect(hook.result.current).toBe(2);
  });

  it("re-counts at each end time with no new data, one timer at a time", () => {
    const list = [{ endsAt: Date.now() + 1000 }, { endsAt: Date.now() + 3000 }, { endsAt: null }];
    const hook = renderHook(() => useLiveConnectionCount(list));
    expect(hook.result.current).toBe(3);
    act(() => void vi.advanceTimersByTime(999));
    expect(hook.result.current).toBe(3);
    act(() => void vi.advanceTimersByTime(100));
    expect(hook.result.current).toBe(2);
    expect(vi.getTimerCount()).toBe(1);
    act(() => void vi.advanceTimersByTime(2000));
    expect(hook.result.current).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sets no timer when nothing ends, and clears it on unmount", () => {
    const forever = renderHook(() => useLiveConnectionCount([{ endsAt: null }]));
    expect(vi.getTimerCount()).toBe(0);
    forever.unmount();
    const ending = renderHook(() => useLiveConnectionCount([{ endsAt: Date.now() + 1000 }]));
    expect(vi.getTimerCount()).toBe(1);
    ending.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
