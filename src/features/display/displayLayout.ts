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
  /**
   * The window's safe-area insets as UIKit reports them, in CSS px. WKWebView reports 0 for
   * `env(safe-area-inset-*)` on the Duo's side strip, so native supplies them; null means "use env()".
   */
  safeInsets: { top: number; right: number; bottom: number; left: number } | null;
  /** UIKit's top-bar region as window insets; null or absent (older native build) when unavailable. */
  topBarInsets?: { top: number; right: number; bottom: number; left: number } | null;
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
  safeInsets: null,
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

/** Smallest top safe area (CSS px) that can hold the brand row and the ticker: the Duo's inner portrait band. */
const INLINE_TOPBAR_MIN_BAND = 82;

type HeaderLayout = Pick<DisplayLayout, "split" | "safeInsets" | "topBarInsets">;

/** The insets to lay the header out inside the status band, or null when the header stays below it. */
function inlineTopBarInsets({ split, safeInsets, topBarInsets }: HeaderLayout) {
  if (split || !safeInsets || !topBarInsets) return null;
  if (safeInsets.top < INLINE_TOPBAR_MIN_BAND || topBarInsets.top >= safeInsets.top) return null;
  return topBarInsets;
}

function applyHeaderLayout(root: HTMLElement, layout: HeaderLayout): void {
  for (const side of ["top", "right", "bottom", "left"] as const) {
    if (layout.safeInsets) root.style.setProperty(`--native-safe-${side}`, `${layout.safeInsets[side]}px`);
    else root.style.removeProperty(`--native-safe-${side}`);
  }
  const topBar = inlineTopBarInsets(layout);
  if (topBar) root.dataset.topbarInline = "true";
  else delete root.dataset.topbarInline;
  for (const side of ["left", "right"] as const) {
    if (topBar) root.style.setProperty(`--native-topbar-${side}`, `${topBar[side]}px`);
    else root.style.removeProperty(`--native-topbar-${side}`);
  }
}

/** The bar extent DisplayLayoutPlugin.swift asks UIKit for. */
const NATIVE_BAR_HEIGHT = 44;
const HEADER_MEMORY_KEY = "tripcast.inlineHeader";

/** Keeps the last settled inline-header insets with the window size they belong to. */
export function rememberInlineHeader(layout: DisplayLayout): void {
  if (!inlineTopBarInsets(layout)) return;
  const { safeInsets, topBarInsets } = layout;
  // A fold or rotation may have changed the window since native read this. Keep only the size styles.css accepts,
  // and only when the bar's insets and height add up to this window's height.
  if (window.innerWidth < 660 || window.innerHeight <= window.innerWidth) return;
  if (!topBarInsets || Math.abs(topBarInsets.top + NATIVE_BAR_HEIGHT + topBarInsets.bottom - window.innerHeight) > 1) return;
  try {
    localStorage.setItem(
      HEADER_MEMORY_KEY,
      JSON.stringify({ width: window.innerWidth, height: window.innerHeight, safeInsets, topBarInsets }),
    );
  } catch {
    // Best effort: without it the header only waits for the native report.
  }
}

function isInsets(value: unknown): value is NonNullable<DisplayLayout["safeInsets"]> {
  if (typeof value !== "object" || value === null) return false;
  const insets = value as Record<string, unknown>;
  return ["top", "right", "bottom", "left"].every((side) => Number.isFinite(insets[side]));
}

/**
 * Applies the remembered insets when the window has exactly the size they were measured at, else `reported` (the
 * last native report): native stays silent when a quick turn there and back ends in the layout it last sent.
 */
export function applyRememberedInlineHeader(root: HTMLElement, reported: DisplayLayout | null = null): void {
  if (!restoreInlineHeader(root) && reported) applyHeaderLayout(root, reported);
}

function restoreInlineHeader(root: HTMLElement): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(HEADER_MEMORY_KEY) ?? "null") as Record<string, unknown> | null;
    if (!saved || saved.width !== window.innerWidth || saved.height !== window.innerHeight) return false;
    const { safeInsets, topBarInsets } = saved;
    if (!isInsets(safeInsets) || !isInsets(topBarInsets)) return false;
    applyHeaderLayout(root, { split: false, safeInsets, topBarInsets });
    return true;
  } catch {
    return false; // Unreadable memory: wait for the native report.
  }
}

let lastReported: DisplayLayout | null = null;

/**
 * Native reports a layout about a second after a fold or rotation settles. Until then, lay the header out from
 * memory: before the first paint, and as soon as the window takes a known size. The next report confirms it.
 */
export function startInlineHeaderMemory(): void {
  if (!pluginAvailable()) return;
  const apply = () => applyRememberedInlineHeader(document.documentElement, lastReported);
  apply();
  window.addEventListener("resize", apply);
}

export function applyDisplayLayout(root: HTMLElement, layout: DisplayLayout): void {
  root.dataset.pose = layout.pose;
  root.dataset.split = layout.split ? "true" : "false";
  if (layout.verticalBarEdge) root.dataset.vbarEdge = layout.verticalBarEdge;
  else delete root.dataset.vbarEdge;
  applyHeaderLayout(root, layout);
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
      lastReported = next;
      setLayout(next);
      applyDisplayLayout(document.documentElement, next);
      rememberInlineHeader(next);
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
