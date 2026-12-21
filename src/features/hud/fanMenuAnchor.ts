import type { DockFrame } from "./dockModel";

export interface FanMenuAnchor {
  className: string;
  style: { left?: number; right?: number };
}

const GAP = 8;

/**
 * Where the FanMenu opens. HTML Dock (frame null) or a bottom native bar: null, keep the default anchoring above
 * the Dock. A native bar on the left/right edge: a column vertically centred, beside the strip, on the screen
 * centre's side of it.
 */
export function fanMenuAnchor(frame: DockFrame | null, viewportWidth: number): FanMenuAnchor | null {
  if (!frame || frame.edge === "bottom") return null;
  const base = "top-1/2 bottom-auto -translate-y-1/2 translate-x-0 max-h-[90dvh] overflow-y-auto";
  if (frame.edge === "right") {
    return {
      className: `${base} left-auto items-end`,
      style: { right: Math.max(0, Math.round(viewportWidth - frame.x + GAP)) },
    };
  }
  return {
    className: `${base} right-auto items-start`,
    style: { left: Math.max(0, Math.round(frame.x + frame.width + GAP)) },
  };
}
