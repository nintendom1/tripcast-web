import * as React from "react";
import { Award, Clock, MessageSquare, Plus, Trophy, Vote as VoteIcon, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDebugLogger } from "../../debug/useDebugLogger";
import { LABELS } from "../../copy/terminology";

export type DockTab = "journal" | "missions" | "messaging" | "votes" | "funds" | "achievements";

export interface DockBadges {
  journal?: number;
  missions?: number;
  votes?: number;
  votesPulsing?: boolean;
  achievements?: number;
  achievementsPulsing?: boolean;
  messaging?: number;
  messagingPulsing?: boolean;
}

export interface DockProps {
  active: DockTab | null;
  onSelect: (tab: DockTab) => void;
  onAdd: () => void;
  fanOpen?: boolean;
  showAdd?: boolean;
  showFunds?: boolean;
  showAchievements?: boolean;
  addLabel?: string;
  badges?: DockBadges;
  className?: string;
}

/**
 * Bottom Dock replaces the legacy bottom-left + bottom-right FAB clusters with
 * a single nav strip. Traveler: Journal · Missions · [+] · Votes · Awards.
 * Follower: Journal · Missions · Votes · Awards.
 *
 * Label rule (container query on the Dock CONTENT width = pill width - 16px padding): a label needs ~52px per
 * button (10px mono word + px-1). Follower (5 buttons): labels from 300px content (pill >=316px: 358/362/369px all
 * fit, 67-69px buttons). Traveler (6 buttons + [+]): labels from 390px content (pill >=406px; at 369px buttons are
 * 47-49px and "Missions" would overflow). Below that: icon-only, every button still 44x44. The Dock is
 * --dock-height tall.
 *
 * The center FAB is the Traveler entry point for adding. Pulsing vote badge
 * signals an active vote that the follower has not yet seen.
 */
export function Dock({
  active,
  onSelect,
  onAdd,
  fanOpen = false,
  showAdd = true,
  showFunds = true,
  showAchievements = false,
  addLabel = "Add",
  badges = {},
  className,
}: DockProps) {
  const log = useDebugLogger("Dock", "src/features/hud/Dock.tsx");

  function handleSelect(tab: DockTab) {
    log.logInteraction("tab:select", { tab, previously: active });
    onSelect(tab);
  }

  const labelClass = showAdd ? "@[435px]:inline" : "@[300px]:inline";

  return (
    <nav
      aria-label="Map sections"
      className={cn(
        "@container pointer-events-auto flex h-[var(--dock-height)] items-center justify-between gap-0.5 rounded-full bg-[var(--bg-card)] px-2 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <DockButton
        labelClass={labelClass}
        active={active === "journal"}
        label={LABELS.dock.journal}
        icon={<Clock className="h-5 w-5" aria-hidden="true" />}
        badge={badges.journal}
        onClick={() => handleSelect("journal")}
      />
      <DockButton
        labelClass={labelClass}
        active={active === "missions"}
        label={LABELS.dock.missions}
        icon={<Trophy className="h-5 w-5" aria-hidden="true" />}
        badge={badges.missions}
        onClick={() => handleSelect("missions")}
      />
      <DockButton
        labelClass={labelClass}
        active={active === "messaging"}
        label="Chat"
        icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}
        badge={badges.messaging}
        badgePulsing={badges.messagingPulsing}
        onClick={() => handleSelect("messaging")}
      />

      {showAdd ? (
        <button
          type="button"
          onClick={onAdd}
          aria-label={fanOpen ? "Close actions" : addLabel}
          aria-expanded={fanOpen}
          className={cn(
            "relative -my-3 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow-[var(--shadow-fab)] transition-transform",
            fanOpen ? "rotate-45" : "rotate-0",
          )}
          style={{ background: "var(--flag)" }}
        >
          <Plus className="h-6 w-6" strokeWidth={2.6} aria-hidden="true" />
        </button>
      ) : null}

      <DockButton
        labelClass={labelClass}
        active={active === "votes"}
        label={LABELS.dock.votes}
        icon={<VoteIcon className="h-5 w-5" aria-hidden="true" />}
        badge={badges.votes}
        badgePulsing={badges.votesPulsing}
        onClick={() => handleSelect("votes")}
      />

      {showFunds ? (
        <DockButton
        labelClass={labelClass}
          active={active === "funds"}
          label={LABELS.dock.funds}
          icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
          onClick={() => handleSelect("funds")}
        />
      ) : null}
      {showAchievements ? (
        <DockButton
        labelClass={labelClass}
          active={active === "achievements"}
          label={LABELS.dock.achievements}
          icon={<Award className="h-5 w-5" aria-hidden="true" />}
          badge={badges.achievements}
          badgePulsing={badges.achievementsPulsing}
          onClick={() => handleSelect("achievements")}
        />
      ) : null}
    </nav>
  );
}

// ── Pill button ──────────────────────────────────────────────────────────────

interface DockButtonProps {
  labelClass: string;
  active: boolean;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  badgePulsing?: boolean;
  onClick: () => void;
}

function DockButton({ labelClass, active, label, icon, badge, badgePulsing, onClick }: DockButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={cn(
        "relative flex h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 text-[10px] font-semibold transition-colors",
        active
          ? "bg-[var(--ink-1)] text-[var(--ink-on-dark)]"
          : "text-[var(--ink-2)] hover:bg-[var(--meter-track)]",
      )}
    >
      {icon}
      <span className={cn("hidden font-[var(--font-mono)]", labelClass)}>{label}</span>
      {badge && badge > 0 ? (
        <span
          className={cn(
            "absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-[var(--font-mono)] text-[9px] font-bold text-white",
            badgePulsing ? "animate-pulse" : "",
          )}
          style={{ background: "var(--flag)" }}
        >
          {badge > 9 ? "9+" : badge}
        </span>
      ) : null}
    </button>
  );
}
