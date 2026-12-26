import { Moon, Settings, Sun, SunMoon } from "lucide-react";
import { cn } from "@/lib/utils";

import type { Role } from "@/convex/tripcastApi";
import { TERMS } from "../../copy/terminology";
import { useThemeMode } from "../../providers/ThemeProvider";
import type { TripPaneActions } from "../trips/TripSwitcherSheet";
import { TripsPaneToggle } from "../trips/TripsPaneToggle";

// The logo, shared by the inert `<div>` (a Follower, or multi-trip off) and the Traveler's Trips pane toggle.
const LOGO_CLASS =
  "flex items-center gap-2 font-[var(--font-display)] text-base font-extrabold tracking-tight text-[var(--ink-1)]";
const LOGO = (
  <>
    <span
      className="flex h-6 w-6 items-center justify-center rounded-md text-white"
      style={{ background: "var(--flag)" }}
      aria-hidden="true"
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 22V4 M4 4l9 4-3 4 7 3-9 3" />
      </svg>
    </span>
    TripCast
  </>
);

export interface TopBarProps {
  role: Role;
  onOpenOptions: () => void;
  /** Optional trip pane actions (shared switch, create, card menu); each renders only when supplied. */
  tripPane?: TripPaneActions;
  /** Opens the End Trip sheet for the shared current trip (the trip card menu's Complete trip). */
  onRequestEndCurrentTrip?: () => void;
  className?: string;
}

/**
 * Map-first top bar: brand wordmark left, role badge + Options icon right.
 *
 * Replaces the previous full-width header with a low-profile chrome strip that
 * sits above the map without dominating it. The role badge is informational
 * only — mode is determined by the session that signed in.
 */
export function TopBar({ role, onOpenOptions, tripPane, onRequestEndCurrentTrip, className }: TopBarProps) {
  const isTraveler = role === "traveler";
  const roleLabel = isTraveler ? TERMS.traveler : TERMS.follower;
  const { mode, setMode } = useThemeMode();

  const cycleTheme = () => {
    if (mode === "meadow") setMode("constellation");
    else if (mode === "constellation") setMode("auto");
    else setMode("meadow");
  };

  const ThemeIcon = mode === "meadow" ? Sun : mode === "constellation" ? Moon : SunMoon;
  const themeLabel = mode === "meadow" ? "Light" : mode === "constellation" ? "Dark" : "Auto";

  return (
    <header
      data-topbar=""
      className={cn(
        // pt inset lets the paper bg fill the iOS status-bar/notch area while
        // the brand row sits below it. Collapses to 0 on web/desktop.
        "relative z-[2] bg-[var(--bg-paper)] pt-[env(safe-area-inset-top)]",
        className,
      )}
    >
      <div data-topbar-row="" className="tripcast-frame flex items-center justify-between pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] pt-2 pb-0">
      {isTraveler ? (
        <TripsPaneToggle
          logoClassName={LOGO_CLASS}
          logo={LOGO}
          {...tripPane}
          onRequestEndCurrentTrip={onRequestEndCurrentTrip}
        />
      ) : (
        <div className={LOGO_CLASS}>{LOGO}</div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={cycleTheme}
          aria-label={`Current theme: ${themeLabel}. Tap to cycle.`}
          className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-1)] transition-colors hover:bg-[var(--bg-paper-2)]"
        >
          <ThemeIcon className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.12em]",
            isTraveler
              ? "bg-[var(--flag)] text-white"
              : "bg-[var(--teal)] text-white",
          )}
          aria-label={`Signed in as ${roleLabel}`}
        >
          <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-white/90" />
          {roleLabel}
        </span>
        <button
          type="button"
          onClick={onOpenOptions}
          aria-label="Options"
          className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-1)] transition-colors hover:bg-[var(--bg-paper-2)]"
        >
          <Settings className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
      </div>
    </header>
  );
}
