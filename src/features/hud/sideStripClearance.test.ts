import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles.css", "utf8");
const tripMap = readFileSync("src/features/map/TripMap.tsx", "utf8");

function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
}

describe("Duo side strip and pane clearance contract", () => {
  it("places the Center button and toasts from CSS variables, not literals", () => {
    expect(tripMap).toContain("right-[calc(var(--safe-right)+0.75rem)]");
    expect(tripMap).not.toContain("bottom-[118px]");
    expect(css).toMatch(/--map-utility-bottom: calc\(var\(--dock-clearance\) \+ 0\.5rem\)/);
    expect(block('html[data-native-dock="true"]')).toContain(
      "--map-utility-bottom: calc(var(--safe-bottom) + 0.75rem)",
    );
  });

  it("caps bottom panes at 70dvh", () => {
    expect(block(".sheet-bottom")).toMatch(/max-height: min\(70dvh,/);
  });

  it("makes panes flush with the screen bottom under the native Dock and pads their inside", () => {
    const native = block('html[data-native-dock="true"]');
    expect(native).toContain("--sheet-bottom-clearance: 0px");
    expect(native).toContain("--sheet-bottom-padding: var(--safe-bottom)");
    expect(block(".sheet-bottom")).toContain("padding-bottom: var(--sheet-bottom-padding)");
  });

  it("keeps panes above the HTML Dock", () => {
    expect(css).toMatch(/--sheet-bottom-clearance: var\(--dock-clearance\)/);
    expect(block(".sheet-bottom")).toContain("bottom: var(--sheet-bottom-clearance)");
  });

  it("keeps MapLibre corner controls out of the side strip", () => {
    expect(block(".maplibregl-ctrl-top-right,\n.maplibregl-ctrl-bottom-right")).toContain(
      "padding-right: var(--safe-right)",
    );
  });
});
