/**
 * Owner switch for the native (UIKit) Dock. When true the native Dock replaces the HTML Dock wherever iOS draws a
 * vertical system bar (the Duo's outer/inner screens, Split View) and the viewport is tall enough for every item.
 * Everywhere else the HTML Dock is used. Flip to false to ship without it, or set
 * `localStorage["tripcast.nativeDock"] = "off"` on one device.
 */
export const NATIVE_DOCK_ENABLED = true;

/**
 * Minimum viewport height (CSS px) for the native Dock. A vertical system bar fits 7 items on the Duo's outer
 * portrait screen, but at 466 pt tall (outer landscape) only 4 items and a "..." overflow fit, which hides Dock
 * actions behind a menu. Below this height the HTML Dock is used instead.
 */
export const NATIVE_DOCK_MIN_HEIGHT = 600;

export const NATIVE_DOCK_STORAGE_KEY = "tripcast.nativeDock";

export function nativeDockDisabledByOverride(): boolean {
  try {
    return window.localStorage.getItem(NATIVE_DOCK_STORAGE_KEY) === "off";
  } catch {
    return false;
  }
}
