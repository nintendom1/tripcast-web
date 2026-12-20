import * as React from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export type DisplayPose = "unknown" | "closed" | "flat" | "book" | "laptop" | "tent";
export type HingeStatus = "unknown" | "closed" | "partial" | "open";

export interface DisplayLayout {
  split: boolean;
  pose: DisplayPose;
  hingeStatus: HingeStatus;
  hingeAngle: number | null;
  /** CSS px, window coordinates. */
  foldRect: { x: number; y: number; width: number; height: number } | null;
  /** Where iOS puts its vertical bars. */
  verticalBarEdge: "left" | "right" | null;
}

/** Native plugin `DisplayLayout` (Swift `DisplayLayoutPlugin`). */
export interface DisplayLayoutPlugin {
  getLayout(): Promise<DisplayLayout>;
  addListener(
    eventName: "layoutChange",
    listener: (layout: DisplayLayout) => void,
  ): Promise<PluginListenerHandle>;
}

export const DEFAULT_DISPLAY_LAYOUT: DisplayLayout = {
  split: false,
  pose: "unknown",
  hingeStatus: "unknown",
  hingeAngle: null,
  foldRect: null,
  verticalBarEdge: null,
};

const NativeDisplayLayout = registerPlugin<DisplayLayoutPlugin>("DisplayLayout");

function pluginAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("DisplayLayout");
}

const FOLD_VARS = [
  ["--fold-left", "x"],
  ["--fold-top", "y"],
  ["--fold-width", "width"],
  ["--fold-height", "height"],
] as const;

export function applyDisplayLayout(root: HTMLElement, layout: DisplayLayout): void {
  root.dataset.pose = layout.pose;
  root.dataset.split = layout.split ? "true" : "false";
  if (layout.verticalBarEdge) root.dataset.vbarEdge = layout.verticalBarEdge;
  else delete root.dataset.vbarEdge;
  for (const [name, key] of FOLD_VARS) {
    if (layout.foldRect) root.style.setProperty(name, `${layout.foldRect[key]}px`);
    else root.style.removeProperty(name);
  }
}

export function useDisplayLayout(): DisplayLayout {
  const [layout, setLayout] = React.useState<DisplayLayout>(DEFAULT_DISPLAY_LAYOUT);

  React.useEffect(() => {
    if (!pluginAvailable()) return;
    let cancelled = false;
    let handle: PluginListenerHandle | null = null;
    const update = (next: DisplayLayout) => {
      if (cancelled) return;
      setLayout(next);
      applyDisplayLayout(document.documentElement, next);
    };
    void (async () => {
      try {
        update(await NativeDisplayLayout.getLayout());
      } catch (error) {
        console.warn("DisplayLayout.getLayout failed", error);
      }
      try {
        const h = await NativeDisplayLayout.addListener("layoutChange", update);
        if (cancelled) void h.remove();
        else handle = h;
      } catch (error) {
        console.warn("DisplayLayout.addListener failed", error);
      }
    })();
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, []);

  return layout;
}
