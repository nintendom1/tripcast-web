import { describe, expect, it } from "vitest";
import { addCalmBlock, CALM_AFTER_MS, computeCalm, hasCalmBlock, shouldPauseBrowserWatcher } from "./calmMode";

const base = { split: true, visible: true, blocked: false, lastInputAt: 0, now: CALM_AFTER_MS };

describe("computeCalm", () => {
  it("enters after the idle threshold in Split View", () => {
    expect(computeCalm(base)).toBe(true);
    expect(computeCalm({ ...base, now: CALM_AFTER_MS - 1 })).toBe(false);
  });
  it("never calms outside Split View", () => expect(computeCalm({ ...base, split: false })).toBe(false));
  it("never calms while hidden or blocked", () => {
    expect(computeCalm({ ...base, visible: false })).toBe(false);
    expect(computeCalm({ ...base, blocked: true })).toBe(false);
  });
  it("is always false with the flag off", () => expect(computeCalm(base, false)).toBe(false));
});

describe("registry and watcher gate", () => {
  it("counts blocks per reason", () => {
    const a = addCalmBlock("x");
    const b = addCalmBlock("x");
    a();
    expect(hasCalmBlock()).toBe(true);
    b();
    expect(hasCalmBlock()).toBe(false);
  });
  it("pauses the browser watcher only while calm and LIVE is off", () => {
    expect(shouldPauseBrowserWatcher(true, false)).toBe(true);
    expect(shouldPauseBrowserWatcher(true, true)).toBe(false);
    expect(shouldPauseBrowserWatcher(false, false)).toBe(false);
  });
});
