import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIsCompactWidth } from "./useIsCompactWidth";

function mockMatchMedia(initial: boolean) {
  let listener: ((e: MediaQueryListEvent) => void) | null = null;
  const mq = {
    matches: initial,
    addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => { listener = l; },
    removeEventListener: () => { listener = null; },
  };
  vi.stubGlobal("matchMedia", () => mq);
  return (matches: boolean) => listener?.({ matches } as MediaQueryListEvent);
}

describe("useIsCompactWidth", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the initial media query", () => {
    mockMatchMedia(true);
    expect(renderHook(() => useIsCompactWidth()).result.current).toBe(true);
  });

  it("re-evaluates when the viewport crosses 640px (fold/resize)", () => {
    const fire = mockMatchMedia(true);
    const { result } = renderHook(() => useIsCompactWidth());
    act(() => fire(false));
    expect(result.current).toBe(false);
  });
});
