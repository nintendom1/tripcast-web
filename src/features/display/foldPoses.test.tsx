import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FoldBand, isFoldBandEnabled } from "./FoldBand";

const css = readFileSync("src/features/display/foldPoses.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1].split(",").map((s) => s.trim()),
  body: m[2],
}));
const rule = (selector: string) => rules.find((r) => r.selectors.length === 1 && r.selectors[0] === selector)?.body ?? "";

describe("fold pose CSS", () => {
  it("scopes every selector under a book/laptop pose (the only exception is the hidden-by-default band)", () => {
    expect(rules.length).toBeGreaterThan(10);
    const unscoped = rules.flatMap((r) => r.selectors).filter((s) => !/^html\[data-pose="(book|laptop)"\]/.test(s));
    expect(unscoped).toEqual([".fold-band"]);
    expect(rule(".fold-band")).toBe("\n  display: none;\n");
  });

  it("never mentions flat, closed, tent or unknown poses", () => {
    expect(css).not.toMatch(/data-pose="(flat|closed|tent|unknown)"/);
  });

  it("laptop: map stops at the fold top, bottom sheets and side sheets start below the fold band", () => {
    const map = rule('html[data-pose="laptop"] section[aria-label="Checkpoint map"] > .maplibregl-map');
    expect(map).toContain("inset: 0 0 calc(100dvh - var(--fp-top)) 0");
    expect(rule('html[data-pose="laptop"] [data-fold-segment="sheet-bottom"]')).toContain("var(--fp-bottom)");
    expect(rule('html[data-pose="laptop"] [data-fold-segment="sheet-bottom"]')).toContain("var(--dock-clearance)");
    expect(rule('html[data-pose="laptop"] .sheet-backdrop-bottom')).toContain("top: var(--fp-bottom)");
    expect(rule('html[data-pose="laptop"] [data-fold-segment="sheet-side"]')).toContain("top: var(--fp-bottom)");
  });

  it("selects only data-fold-segment hooks, never Tailwind class substrings", () => {
    expect(css).not.toMatch(/\[class[*^$~|]?=/);
  });

  it("centred dialogs sit in the HUD half (book) or the bottom segment (laptop), never over the band", () => {
    expect(rule('html[data-pose="book"] [data-fold-segment="dialog"]')).toContain("var(--fp-hud-left)");
    expect(rule('html[data-pose="laptop"] [data-fold-segment="dialog"]')).toContain("var(--fp-bottom)");
    expect(rule('html[data-pose="book"] [data-fold-segment="dialog-frame"]')).toContain("padding-left");
    expect(rule('html[data-pose="laptop"] [data-fold-segment="dialog-frame"]')).toContain("var(--fp-bottom)");
  });

  it("map cards (POI, replay HUD, error card) are segmented like the Dock", () => {
    expect(rule('html[data-pose="book"] [data-fold-segment="replay-hud"]')).toContain("var(--fp-hud-left)");
    expect(rule('html[data-pose="laptop"] [data-fold-segment="poi"]')).toContain("var(--fp-top)");
  });

  it("book: the HUD frame, bottom sheets and toasts start right of the fold, via one variable pair", () => {
    expect(rule('html[data-pose="book"]')).toContain("--fp-hud-left: calc(var(--fp-fold-left) + var(--fp-fold-width))");
    expect(rule('html[data-pose="book"] .tripcast-frame')).toContain("margin-left: var(--fp-hud-left)");
    expect(rule('html[data-pose="book"] [data-fold-segment="sheet-bottom"]')).toContain("var(--fp-hud-left)");
    expect(rule('html[data-pose="book"] [data-fold-segment="toast-map"]')).toContain("var(--fp-hud-left)");
  });

  it("fan menu: centred on the HUD half in book, bounded to the bottom segment in laptop", () => {
    expect(rule('html[data-pose="book"] [data-fold-segment="fan-menu"]')).toContain("var(--fp-hud-left)");
    const laptop = rule('html[data-pose="laptop"] [data-fold-segment="fan-menu"]');
    expect(laptop).toContain("var(--fp-bottom)");
    expect(laptop).toContain("overflow-y: auto");
  });

  it("falls back to a 40px band at the viewport middle when the fold rect is missing", () => {
    const vars = rules.find((r) => r.selectors.length === 2 && r.body.includes("--fp-fold-left"))?.body ?? "";
    expect(vars).toContain("var(--fold-left, calc(50vw - 20px))");
    expect(vars).toContain("var(--fold-width, 40px)");
    expect(vars).toContain("var(--fold-top, calc(50dvh - 20px))");
    expect(vars).toContain("var(--fold-height, 40px)");
  });
});

describe("FoldBand", () => {
  it("ignores ?foldBand=1 and data-fold-band outside development", () => {
    document.documentElement.setAttribute("data-fold-band", "");
    expect(isFoldBandEnabled("?foldBand=1", document.documentElement, false)).toBe(false);
    expect(isFoldBandEnabled("", document.documentElement, false)).toBe(false);
    document.documentElement.removeAttribute("data-fold-band");
  });

  it("is hidden by default and enabled by ?foldBand=1, data-fold-band or force", () => {
    expect(isFoldBandEnabled("", document.documentElement, true)).toBe(false);
    expect(isFoldBandEnabled("?foldBand=1", document.documentElement, true)).toBe(true);
    expect(isFoldBandEnabled("?foldBand=0", document.documentElement, true)).toBe(false);
    const { container, rerender } = render(<FoldBand />);
    expect(container).toBeEmptyDOMElement();
    rerender(<FoldBand force />);
    expect(screen.getByTestId("fold-band")).toHaveClass("fold-band");
  });
});
