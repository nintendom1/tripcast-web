import { useEffect, useMemo, useRef, useState } from "react";
import type { PluginListenerHandle } from "@capacitor/core";
import { useDisplayLayout } from "../display/displayLayout";
import {
  buildDockModel,
  NativeDock,
  useNativeDockAvailable,
  type BuildDockModelProps,
  type DockFrame,
  type DockItemId,
  type DockModel,
} from "./dockModel";
import {
  NATIVE_DOCK_ENABLED,
  NATIVE_DOCK_MIN_HEIGHT,
  nativeDockDisabledByOverride,
} from "./nativeDockFlag";

const DEBOUNCE_MS = 40;
const HIDE_ATTEMPTS = 4;
const HIDE_RETRY_MS = 250;

/**
 * Hide the native bar, retrying when the call fails or says it is still showing, so a bar that stays up beside the
 * HTML Dock (dead actions) cannot outlive a transient bridge failure. Never throws, never loops forever.
 */
function hideNativeDock(model: DockModel, attempt = 1): void {
  const retry = () => {
    if (attempt < HIDE_ATTEMPTS) setTimeout(() => hideNativeDock(model, attempt + 1), HIDE_RETRY_MS * attempt);
  };
  NativeDock.setModel({ ...model, visible: false }).then(
    (res) => (res && res.applied === false ? retry() : undefined),
    retry,
  );
}

// A plugin call failed: the HTML Dock is used for the rest of the session.
let nativeDockFailed = false;

/** Test hook: forget a failure. */
export function resetNativeDockFailure(): void {
  nativeDockFailed = false;
}

export interface NativeDockEligibility {
  pluginAvailable: boolean;
  enabled: boolean;
  overridden: boolean;
  verticalBarEdge: "left" | "right" | null;
  viewportHeight: number;
  failed: boolean;
  /** Book and laptop poses use the HTML Dock: the fold layouts place it and its add menu; the native bar is not pose-aware. */
  pose?: string;
}

export function isNativeDockEligible(c: NativeDockEligibility): boolean {
  return (
    c.pluginAvailable &&
    c.enabled &&
    !c.overridden &&
    c.verticalBarEdge !== null &&
    c.viewportHeight >= NATIVE_DOCK_MIN_HEIGHT &&
    c.pose !== "book" &&
    c.pose !== "laptop" &&
    !c.failed
  );
}

function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable === true;
}

/** The on-screen keyboard is up while a text field has focus. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(() => isEditable(document.activeElement));
  useEffect(() => {
    const update = () => setOpen(isEditable(document.activeElement));
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  return open;
}

/** Window height; frozen while the keyboard is open so it cannot flip the Dock choice. */
function useViewportHeight(frozen: boolean): number {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    if (frozen) return;
    const update = () => setHeight(window.innerHeight);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [frozen]);
  return height;
}

export interface UseNativeDockProps extends Omit<BuildDockModelProps, "visible"> {
  /** False while a full-screen layer (Story viewer, Replay, credits, placement, Photo Roulette...) is up. */
  visible: boolean;
  onSelect: (id: DockItemId) => void;
  onAdd: () => void;
}

export interface UseNativeDockResult {
  /** True once the native Dock is confirmed showing; the HTML Dock must not render. */
  active: boolean;
  /** The native bar's strip, fetched while the FanMenu is open. */
  frame: DockFrame | null;
}

export function useNativeDock({ visible, onSelect, onAdd, ...modelProps }: UseNativeDockProps): UseNativeDockResult {
  const layout = useDisplayLayout();
  const pluginAvailable = useNativeDockAvailable();
  const keyboardOpen = useKeyboardOpen();
  const viewportHeight = useViewportHeight(keyboardOpen);
  const [failed, setFailed] = useState(nativeDockFailed);
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<DockFrame | null>(null);

  const eligible = isNativeDockEligible({
    pluginAvailable,
    enabled: NATIVE_DOCK_ENABLED,
    overridden: nativeDockDisabledByOverride(),
    verticalBarEdge: layout.verticalBarEdge,
    viewportHeight,
    failed,
    pose: layout.pose,
  });

  const model = buildDockModel({ ...modelProps, visible: visible && !keyboardOpen });
  const modelKey = JSON.stringify(model);
  const modelRef = useRef<DockModel>(model);
  modelRef.current = model;
  const handlers = useRef({ onSelect, onAdd });
  handlers.current = { onSelect, onAdd };
  const sentKey = useRef<string | null>(null);

  const fail = (error: unknown) => {
    console.warn("NativeDock failed, using the HTML Dock", error);
    nativeDockFailed = true;
    setFailed(true);
  };

  // Lifecycle: listeners while eligible; one visible:false when eligibility ends or on unmount.
  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;
    const handles: PluginListenerHandle[] = [];
    const track = (p: Promise<PluginListenerHandle>) =>
      p.then(
        (h) => {
          if (cancelled) void h.remove();
          else handles.push(h);
        },
        (e) => {
          if (!cancelled) fail(e);
        },
      );
    void track(NativeDock.addListener("select", ({ id }) => handlers.current.onSelect(id)));
    void track(NativeDock.addListener("add", () => handlers.current.onAdd()));
    return () => {
      cancelled = true;
      for (const h of handles) void h.remove();
      setReady(false);
      if (sentKey.current !== null) {
        sentKey.current = null;
        hideNativeDock(modelRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible]);

  // Model: debounced, deduped.
  useEffect(() => {
    if (!eligible || sentKey.current === modelKey) return;
    const timer = setTimeout(() => {
      sentKey.current = modelKey;
      NativeDock.setModel(modelRef.current).then(
        (res) => (res && res.applied === false ? fail(new Error("native dock not applied")) : setReady(true)),
        fail,
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, modelKey]);

  // The strip for the FanMenu anchor.
  const fanOpen = modelProps.fanOpen === true;
  useEffect(() => {
    if (!eligible || !ready || !fanOpen) return;
    let cancelled = false;
    NativeDock.getFrame().then(
      (f) => {
        if (!cancelled) setFrame(f);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [eligible, ready, fanOpen]);

  const active = eligible && ready;

  // data-native-dock on <html>: CSS drops the Dock term of the clearance variables.
  useEffect(() => {
    if (!active) return;
    document.documentElement.dataset.nativeDock = "true";
    return () => {
      delete document.documentElement.dataset.nativeDock;
    };
  }, [active]);

  return useMemo(() => ({ active, frame: active && fanOpen ? frame : null }), [active, fanOpen, frame]);
}
