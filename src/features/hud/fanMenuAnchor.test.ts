import { describe, expect, it } from "vitest";
import { fanMenuAnchor } from "./fanMenuAnchor";

const strip = { x: 0, y: 0, width: 84, height: 700 };

describe("fanMenuAnchor", () => {
  it("keeps the default anchoring for HTML and bottom bars", () => {
    expect(fanMenuAnchor(null, 800)).toBeNull();
    expect(fanMenuAnchor({ ...strip, edge: "bottom" }, 800)).toBeNull();
  });
  it("opens left of a right strip, towards the screen centre", () => {
    const a = fanMenuAnchor({ ...strip, x: 716, edge: "right" }, 800)!;
    expect(a.style).toEqual({ right: 92 });
    expect(a.className).toContain("top-1/2");
  });
  it("opens right of a left strip", () => {
    const a = fanMenuAnchor({ ...strip, edge: "left" }, 800)!;
    expect(a.style).toEqual({ left: 92 });
  });
});
