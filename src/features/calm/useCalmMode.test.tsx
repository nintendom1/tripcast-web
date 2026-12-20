import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalmChip } from "./CalmChip";
import { CALM_AFTER_MS } from "./calmMode";
import { useCalmBlock, useCalmMode, useHeldWhileCalm } from "./useCalmMode";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const idle = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("useCalmMode", () => {
  it("goes calm after 60s idle in split, wakes on input, sets data-calm", () => {
    const { result } = renderHook(() => useCalmMode(true, true));
    idle(CALM_AFTER_MS - 2000);
    expect(result.current).toBe(false);
    idle(3000);
    expect(result.current).toBe(true);
    expect(document.documentElement.dataset.calm).toBe("true");
    act(() => void window.dispatchEvent(new Event("pointerdown")));
    expect(result.current).toBe(false);
    expect(document.documentElement.dataset.calm).toBeUndefined();
  });
  it("ignores split=false (mutation guard)", () => {
    const { result } = renderHook(() => useCalmMode(false, true));
    idle(CALM_AFTER_MS * 2);
    expect(result.current).toBe(false);
  });
  it("flag off: never calm, no listeners", () => {
    const add = vi.spyOn(window, "addEventListener");
    const { result } = renderHook(() => useCalmMode(true, false));
    idle(CALM_AFTER_MS * 2);
    expect(result.current).toBe(false);
    expect(add).not.toHaveBeenCalledWith("pointerdown", expect.anything(), expect.anything());
    add.mockRestore();
  });
  it("is blocked while typing and while a block is registered", () => {
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    const { result } = renderHook(() => useCalmMode(true, true));
    idle(CALM_AFTER_MS * 2);
    expect(result.current).toBe(false);
    input.remove();
    const blocker = renderHook(() => useCalmBlock("test", true));
    idle(2000);
    expect(result.current).toBe(false);
    blocker.unmount();
    idle(2000);
    expect(result.current).toBe(true);
  });
  it("leaving split ends calm", () => {
    const { result, rerender } = renderHook(({ s }) => useCalmMode(s, true), { initialProps: { s: true } });
    idle(CALM_AFTER_MS + 1000);
    expect(result.current).toBe(true);
    rerender({ s: false });
    expect(result.current).toBe(false);
  });
});

describe("useHeldWhileCalm", () => {
  it("keeps the last value while paused and until fresh data arrives", () => {
    const { result, rerender } = renderHook(({ v, c }) => useHeldWhileCalm<number>(v, c), {
      initialProps: { v: 3 as number | undefined, c: false },
    });
    expect(result.current).toBe(3);
    rerender({ v: undefined, c: true });
    expect(result.current).toBe(3);
    rerender({ v: undefined, c: false });
    expect(result.current).toBe(3);
    rerender({ v: 5, c: false });
    expect(result.current).toBe(5);
  });
});

describe("CalmChip", () => {
  it("renders only when calm, as a status", () => {
    const { rerender } = render(<CalmChip calm={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<CalmChip calm />);
    expect(screen.getByRole("status").textContent).toContain("Calm");
  });
});
