import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISPLAY_LAYOUT,
  applyDisplayLayout,
  type DisplayLayout,
  type DisplayPose,
} from "./displayLayout";

describe("DEFAULT_DISPLAY_LAYOUT", () => {
  it("is the inert layout", () => {
    expect(DEFAULT_DISPLAY_LAYOUT).toEqual({
      split: false,
      pose: "unknown",
      hingeStatus: "unknown",
      hingeAngle: null,
      foldRect: null,
      verticalBarEdge: null,
      safeInsets: null,
    });
  });
});

describe("applyDisplayLayout", () => {
  const poses: DisplayPose[] = ["unknown", "closed", "flat", "book", "laptop", "tent"];

  it.each(poses)("sets data-pose for %s", (pose) => {
    const root = document.createElement("div");
    applyDisplayLayout(root, { ...DEFAULT_DISPLAY_LAYOUT, pose });
    expect(root.dataset.pose).toBe(pose);
    expect(root.dataset.split).toBe("false");
    expect(root.hasAttribute("data-vbar-edge")).toBe(false);
  });

  it("sets fold vars, split and bar edge", () => {
    const root = document.createElement("div");
    const layout: DisplayLayout = {
      split: true,
      pose: "book",
      hingeStatus: "partial",
      hingeAngle: 120,
      foldRect: { x: 10, y: 20, width: 30, height: 40 },
      verticalBarEdge: "left",
      safeInsets: null,
    };
    applyDisplayLayout(root, layout);
    expect(root.dataset.split).toBe("true");
    expect(root.dataset.vbarEdge).toBe("left");
    expect(root.style.getPropertyValue("--fold-left")).toBe("10px");
    expect(root.style.getPropertyValue("--fold-top")).toBe("20px");
    expect(root.style.getPropertyValue("--fold-width")).toBe("30px");
    expect(root.style.getPropertyValue("--fold-height")).toBe("40px");
  });

  it("removes fold vars and bar edge when null", () => {
    const root = document.createElement("div");
    applyDisplayLayout(root, {
      ...DEFAULT_DISPLAY_LAYOUT,
      foldRect: { x: 1, y: 2, width: 3, height: 4 },
      verticalBarEdge: "right",
      safeInsets: null,
    });
    applyDisplayLayout(root, DEFAULT_DISPLAY_LAYOUT);
    expect(root.style.getPropertyValue("--fold-left")).toBe("");
    expect(root.style.getPropertyValue("--fold-height")).toBe("");
    expect(root.hasAttribute("data-vbar-edge")).toBe(false);
  });
  it("sets the native safe-area variables when native supplies insets, and clears them when it does not", () => {
    const root = document.createElement("div");
    applyDisplayLayout(root, {
      ...DEFAULT_DISPLAY_LAYOUT,
      safeInsets: { top: 0, right: 84, bottom: 34, left: 0 },
    });
    expect(root.style.getPropertyValue("--native-safe-right")).toBe("84px");
    expect(root.style.getPropertyValue("--native-safe-bottom")).toBe("34px");
    expect(root.style.getPropertyValue("--native-safe-left")).toBe("0px");
    applyDisplayLayout(root, DEFAULT_DISPLAY_LAYOUT);
    expect(root.style.getPropertyValue("--native-safe-right")).toBe("");
    expect(root.style.getPropertyValue("--native-safe-bottom")).toBe("");
  });
});
