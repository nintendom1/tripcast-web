import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platform: { native: true, plugin: true },
  layout: { verticalBarEdge: "right" as "left" | "right" | null, pose: "closed" as string },
  plugin: {
    setModel: vi.fn(),
    getFrame: vi.fn(),
    addListener: vi.fn(),
  },
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mocks.platform.native,
    isPluginAvailable: () => mocks.platform.plugin,
  },
  registerPlugin: () => mocks.plugin,
}));
vi.mock("../display/displayLayout", () => ({ useDisplayLayout: () => mocks.layout }));

import { resetNativeDockFailure, useNativeDock, type UseNativeDockProps } from "./useNativeDock";

const listeners = new Map<string, (e?: unknown) => void>();
const remove = vi.fn();

function props(over: Partial<UseNativeDockProps> = {}): UseNativeDockProps {
  return {
    active: null,
    visible: true,
    showAdd: true,
    showFunds: false,
    showAchievements: true,
    onSelect: vi.fn(),
    onAdd: vi.fn(),
    ...over,
  };
}

async function mount(over: Partial<UseNativeDockProps> = {}) {
  const p = props(over);
  const hook = renderHook((pp: UseNativeDockProps) => useNativeDock(pp), { initialProps: p });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  return { ...hook, p };
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.platform.native = true;
  mocks.platform.plugin = true;
  mocks.layout.verticalBarEdge = "right";
  mocks.layout.pose = "closed";
  window.localStorage.clear();
  Object.defineProperty(window, "innerHeight", { value: 678, configurable: true, writable: true });
  listeners.clear();
  resetNativeDockFailure();
  mocks.plugin.setModel.mockReset().mockResolvedValue(undefined);
  mocks.plugin.getFrame.mockReset().mockResolvedValue({ x: 716, y: 0, width: 84, height: 678, edge: "right" });
  remove.mockReset();
  mocks.plugin.addListener.mockReset().mockImplementation(async (name: string, cb: (e?: unknown) => void) => {
    listeners.set(name, cb);
    return { remove };
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.nativeDock;
});

describe("useNativeDock conditions", () => {
  it("is active on iOS with the plugin, a vertical bar and a tall viewport", async () => {
    const { result } = await mount();
    expect(result.current.active).toBe(true);
    expect(document.documentElement.dataset.nativeDock).toBe("true");
  });

  const cases: Array<[string, () => void]> = [
    ["web platform", () => { mocks.platform.native = false; }],
    ["plugin missing", () => { mocks.platform.plugin = false; }],
    ["localStorage off", () => { window.localStorage.setItem("tripcast.nativeDock", "off"); }],
    ["no vertical bar", () => { mocks.layout.verticalBarEdge = null; }],
    ["book pose", () => { mocks.layout.pose = "book"; }],
    ["laptop pose", () => { mocks.layout.pose = "laptop"; }],
    ["466 tall", () => { (window as { innerHeight: number }).innerHeight = 466; }],
  ];
  it.each(cases)("is inactive when %s", async (_n, apply) => {
    apply();
    const { result } = await mount();
    expect(result.current.active).toBe(false);
    expect(mocks.plugin.setModel).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.nativeDock).toBeUndefined();
  });
});

describe("useNativeDock behaviour", () => {
  it("falls back to the HTML Dock when setModel rejects", async () => {
    mocks.plugin.setModel.mockRejectedValue(new Error("boom"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { result } = await mount();
    expect(result.current.active).toBe(false);
    warn.mockRestore();
  });

  it("falls back to the HTML Dock when the native side answers applied:false", async () => {
    mocks.plugin.setModel.mockResolvedValue({ applied: false });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { result } = await mount();
    expect(result.current.active).toBe(false);
    warn.mockRestore();
  });

  it("retries hiding the native bar when the first hide fails, so it cannot stay up beside the HTML Dock", async () => {
    const { unmount } = await mount();
    mocks.plugin.setModel.mockReset().mockRejectedValueOnce(new Error("busy")).mockResolvedValue({ applied: true });
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    const hides = mocks.plugin.setModel.mock.calls.filter(([m]) => (m as { visible: boolean }).visible === false);
    expect(hides.length).toBe(2);
  });

  it("stops retrying the hide after a few attempts", async () => {
    const { unmount } = await mount();
    mocks.plugin.setModel.mockReset().mockRejectedValue(new Error("down"));
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(mocks.plugin.setModel.mock.calls.length).toBe(4);
  });

  it("routes select and add to the same handlers", async () => {
    const { p } = await mount();
    act(() => listeners.get("select")?.({ id: "journal" }));
    act(() => listeners.get("add")?.());
    expect(p.onSelect).toHaveBeenCalledWith("journal");
    expect(p.onAdd).toHaveBeenCalledTimes(1);
  });

  it("sends visible:false over a full-screen layer, deduping equal models", async () => {
    const { rerender, p } = await mount();
    expect(mocks.plugin.setModel).toHaveBeenCalledTimes(1);
    rerender({ ...p });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(mocks.plugin.setModel).toHaveBeenCalledTimes(1);
    rerender({ ...p, visible: false });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(mocks.plugin.setModel).toHaveBeenCalledTimes(2);
    expect(mocks.plugin.setModel.mock.calls[1][0].visible).toBe(false);
  });

  it("hides the native Dock once on unmount and removes listeners", async () => {
    const { unmount } = await mount();
    unmount();
    expect(remove).toHaveBeenCalledTimes(2);
    const last = mocks.plugin.setModel.mock.calls.at(-1)![0];
    expect(last.visible).toBe(false);
    expect(document.documentElement.dataset.nativeDock).toBeUndefined();
  });

  it("fetches the strip frame while the FanMenu is open", async () => {
    const { result } = await mount({ fanOpen: true });
    expect(result.current.frame?.edge).toBe("right");
  });
});
