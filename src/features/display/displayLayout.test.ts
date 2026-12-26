import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DISPLAY_LAYOUT,
  applyDisplayLayout,
  applyRememberedInlineHeader,
  rememberInlineHeader,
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

describe("inline top bar (Duo unfolded portrait)", () => {
  const inline: DisplayLayout = {
    ...DEFAULT_DISPLAY_LAYOUT,
    pose: "flat",
    hingeStatus: "open",
    safeInsets: { top: 82, right: 0, bottom: 34, left: 0 },
    topBarInsets: { top: 26, right: 144, bottom: 881, left: 16 },
  };

  function expectOff(root: HTMLElement) {
    expect(root.hasAttribute("data-topbar-inline")).toBe(false);
    expect(root.style.getPropertyValue("--native-topbar-left")).toBe("");
    expect(root.style.getPropertyValue("--native-topbar-right")).toBe("");
  }

  it("publishes the attribute and side insets", () => {
    const root = document.createElement("div");
    applyDisplayLayout(root, inline);
    expect(root.dataset.topbarInline).toBe("true");
    expect(root.style.getPropertyValue("--native-topbar-left")).toBe("16px");
    expect(root.style.getPropertyValue("--native-topbar-right")).toBe("144px");
  });

  it.each<[string, Partial<DisplayLayout>]>([
    ["the app is in Split View", { split: true }],
    ["there are no safe-area insets", { safeInsets: null }],
    ["the band is under 82", { safeInsets: { top: 81, right: 0, bottom: 34, left: 0 } }],
    ["the bar region does not reach into the band", { topBarInsets: { top: 82, right: 144, bottom: 0, left: 16 } }],
    ["the bar insets are null", { topBarInsets: null }],
    ["an older native build omits the bar insets", { topBarInsets: undefined }],
  ])("is off, and clears a previous value, when %s", (_name, override) => {
    const root = document.createElement("div");
    applyDisplayLayout(root, inline);
    applyDisplayLayout(root, { ...inline, ...override });
    expectOff(root);
  });

  it("is on at launch, before the hinge reports", () => {
    const root = document.createElement("div");
    applyDisplayLayout(root, { ...inline, hingeStatus: "unknown", pose: "unknown" });
    expect(root.dataset.topbarInline).toBe("true");
  });

  describe("memory", () => {
    const resize = (width: number, height: number) => {
      vi.stubGlobal("innerWidth", width);
      vi.stubGlobal("innerHeight", height);
    };
    afterEach(() => {
      vi.unstubAllGlobals();
      localStorage.clear();
    });

    it("restores the header at the remembered size, replacing the outer screen's stale insets", () => {
      resize(669, 951);
      rememberInlineHeader(inline);
      const root = document.createElement("div");
      applyDisplayLayout(root, { ...DEFAULT_DISPLAY_LAYOUT, safeInsets: { top: 0, right: 84, bottom: 34, left: 0 } });
      applyRememberedInlineHeader(root);
      expect(root.dataset.topbarInline).toBe("true");
      expect(root.style.getPropertyValue("--native-topbar-right")).toBe("144px");
      expect(root.style.getPropertyValue("--native-safe-right")).toBe("0px");
      expect(root.style.getPropertyValue("--native-safe-top")).toBe("82px");
    });

    it("returns to the last native report after a quick turn there and back", () => {
      resize(669, 951);
      rememberInlineHeader(inline);
      const landscape: DisplayLayout = {
        ...DEFAULT_DISPLAY_LAYOUT,
        safeInsets: { top: 0, right: 84, bottom: 34, left: 0 },
      };
      const root = document.createElement("div");
      applyDisplayLayout(root, landscape);
      applyRememberedInlineHeader(root, landscape);
      expect(root.dataset.topbarInline).toBe("true");
      resize(951, 669);
      applyRememberedInlineHeader(root, landscape);
      expectOff(root);
      expect(root.style.getPropertyValue("--native-safe-top")).toBe("0px");
      expect(root.style.getPropertyValue("--native-safe-right")).toBe("84px");
    });

    it("does nothing at any other size", () => {
      resize(669, 951);
      rememberInlineHeader(inline);
      for (const [w, h] of [[951, 669], [466, 678], [475, 669], [669, 900]]) {
        resize(w, h);
        const root = document.createElement("div");
        applyRememberedInlineHeader(root);
        expectOff(root);
      }
    });

    it("never remembers a layout without the inline header", () => {
      resize(669, 951);
      rememberInlineHeader({ ...inline, split: true });
      rememberInlineHeader(DEFAULT_DISPLAY_LAYOUT);
      expect(localStorage.length).toBe(0);
    });

    it.each([[466, 678], [951, 669], [669, 900]])("does not file a late report under the new window size %ix%i", (w, h) => {
      resize(w, h);
      rememberInlineHeader(inline);
      expect(localStorage.length).toBe(0);
    });

    it.each(["{", "7", '{"width":669,"height":951,"safeInsets":{"top":82},"topBarInsets":null}'])(
      "ignores unreadable memory %s",
      (raw) => {
        resize(669, 951);
        localStorage.setItem("tripcast.inlineHeader", raw);
        const root = document.createElement("div");
        applyRememberedInlineHeader(root);
        expectOff(root);
      },
    );
  });
});
