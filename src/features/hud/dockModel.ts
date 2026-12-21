import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { LABELS } from "../../copy/terminology";
import type { DockBadges } from "./Dock";

export type DockItemId = "journal" | "missions" | "messaging" | "votes" | "funds" | "achievements";

export interface DockItemModel {
  id: DockItemId;
  label: string;
  /** SF Symbol name. */
  symbol: string;
  badge: number;
  pulsing: boolean;
}

export interface DockModel {
  items: DockItemModel[];
  active: DockItemId | null;
  showAdd: boolean;
  addLabel: string;
  fanOpen: boolean;
  visible: boolean;
}

export interface DockFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  edge: "bottom" | "left" | "right";
}

/** Native plugin `NativeDock` (Swift `NativeDockPlugin`). */
export interface NativeDockPlugin {
  /** Resolves after the bar was updated; `applied` says whether it now matches `model.visible`. Rejects when there is no host. */
  setModel(model: DockModel): Promise<{ applied?: boolean } | void>;
  getFrame(): Promise<DockFrame>;
  addListener(
    eventName: "select",
    listener: (event: { id: DockItemId }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(eventName: "add", listener: () => void): Promise<PluginListenerHandle>;
}

export const DOCK_ADD_SYMBOL = "plus";

export const NativeDock = registerPlugin<NativeDockPlugin>("NativeDock");

export interface BuildDockModelProps {
  active: DockItemId | null;
  fanOpen?: boolean;
  showAdd?: boolean;
  showFunds?: boolean;
  showAchievements?: boolean;
  addLabel?: string;
  badges?: DockBadges;
  visible: boolean;
}

function count(n: number | undefined): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function buildDockModel({
  active,
  fanOpen = false,
  showAdd = true,
  showFunds = true,
  showAchievements = false,
  addLabel = "Add",
  badges = {},
  visible,
}: BuildDockModelProps): DockModel {
  const items: DockItemModel[] = [
    { id: "journal", label: LABELS.dock.journal, symbol: "clock", badge: count(badges.journal), pulsing: false },
    { id: "missions", label: LABELS.dock.missions, symbol: "trophy", badge: count(badges.missions), pulsing: false },
    {
      id: "messaging",
      label: "Chat",
      symbol: "message",
      badge: count(badges.messaging),
      pulsing: badges.messagingPulsing === true,
    },
    {
      id: "votes",
      label: LABELS.dock.votes,
      symbol: "checkmark.seal",
      badge: count(badges.votes),
      pulsing: badges.votesPulsing === true,
    },
  ];
  if (showFunds) {
    items.push({ id: "funds", label: LABELS.dock.funds, symbol: "creditcard", badge: 0, pulsing: false });
  }
  if (showAchievements) {
    items.push({
      id: "achievements",
      label: LABELS.dock.achievements,
      symbol: "rosette",
      badge: count(badges.achievements),
      pulsing: badges.achievementsPulsing === true,
    });
  }
  return { items, active, showAdd, addLabel, fanOpen, visible };
}

export function useNativeDockAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("NativeDock");
}
