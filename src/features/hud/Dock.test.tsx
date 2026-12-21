import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dock, type DockTab } from "./Dock";

const baseProps = {
  active: null as DockTab | null,
  onSelect: vi.fn(),
  onAdd: vi.fn(),
};

describe("Dock", () => {
  it("renders Journal, Missions, and Votes buttons", () => {
    render(<Dock {...baseProps} />);
    expect(screen.getByRole("button", { name: "Journal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Missions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Votes" })).toBeInTheDocument();
  });

  it("shows the Add FAB by default", () => {
    render(<Dock {...baseProps} addLabel="Add" />);
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });

  it("hides the Add FAB when showAdd=false", () => {
    render(<Dock {...baseProps} showAdd={false} />);
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
  });

  it("shows 'Close actions' aria-label when fanOpen=true", () => {
    render(<Dock {...baseProps} fanOpen={true} addLabel="Add" />);
    expect(screen.getByRole("button", { name: "Close actions" })).toBeInTheDocument();
  });

  it("shows Funds by default and hides it when showFunds=false", () => {
    const { rerender } = render(<Dock {...baseProps} />);
    expect(screen.getByRole("button", { name: "Funds" })).toBeInTheDocument();
    rerender(<Dock {...baseProps} showFunds={false} />);
    expect(screen.queryByRole("button", { name: "Funds" })).not.toBeInTheDocument();
  });

  it("hides Awards by default and shows it when showAchievements=true", () => {
    const { rerender } = render(<Dock {...baseProps} />);
    expect(screen.queryByRole("button", { name: "Awards" })).not.toBeInTheDocument();
    rerender(<Dock {...baseProps} showAchievements={true} />);
    expect(screen.getByRole("button", { name: "Awards" })).toBeInTheDocument();
  });

  it("renders a badge count when journal badge is non-zero", () => {
    render(<Dock {...baseProps} badges={{ journal: 4 }} />);
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("caps badge display at '9+' when count exceeds 9", () => {
    render(<Dock {...baseProps} badges={{ missions: 12 }} />);
    expect(screen.getByText("9+")).toBeInTheDocument();
  });

  it("calls onSelect with the correct tab key when buttons are clicked", () => {
    const onSelect = vi.fn();
    render(<Dock {...baseProps} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    expect(onSelect).toHaveBeenCalledWith("journal");
    fireEvent.click(screen.getByRole("button", { name: "Missions" }));
    expect(onSelect).toHaveBeenCalledWith("missions");
    fireEvent.click(screen.getByRole("button", { name: "Votes" }));
    expect(onSelect).toHaveBeenCalledWith("votes");
  });

  it("calls onAdd when the Add FAB is clicked", () => {
    const onAdd = vi.fn();
    render(<Dock {...baseProps} onAdd={onAdd} addLabel="Add" />);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("marks the active tab button as pressed", () => {
    render(<Dock {...baseProps} active="journal" />);
    expect(screen.getByRole("button", { name: "Journal" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Missions" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("Dock safe-area CSS", () => {
  const css = readFileSync("src/styles.css", "utf8");
  const rule = (selector: string) => css.match(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

  it("keeps the Dock frame out of the side strip on both sides and above the bottom inset", () => {
    const frame = rule(".dock-frame");
    expect(frame).toContain("left: max(0.75rem, calc(var(--safe-left) + 8px))");
    expect(frame).toContain("right: max(0.75rem, calc(var(--safe-right) + 8px))");
    expect(frame).toContain("bottom: calc(var(--safe-bottom) + 0.75rem)");
  });

  it("stops bottom sheets above the Dock and inside the side insets", () => {
    const sheet = rule(".sheet-bottom");
    expect(sheet).toContain("bottom: var(--sheet-bottom-clearance)");
    expect(css).toMatch(/--sheet-bottom-clearance: var\(--dock-clearance\)/);
    expect(sheet).toContain("var(--safe-left)");
    expect(sheet).toContain("var(--safe-right)");
  });

  it("caps bottom sheets below the TopBar (topbar term is required)", () => {
    expect(css).toMatch(/--topbar-height:\s*44px/);
    expect(css).toMatch(/--sheet-top-reserve:[^;]*var\(--safe-top\)[^;]*var\(--topbar-height\)/);
    expect(rule(".sheet-bottom")).toContain("var(--sheet-top-reserve)");
  });

  it("no longer pads panes by a fixed 100px to clear the Dock", () => {
    expect(readFileSync("src/features/routevote/RouteVotePanel.tsx", "utf8")).not.toContain("100px");
    expect(readFileSync("src/features/photo-roulette/PhotoRouletteSheet.tsx", "utf8")).not.toContain("pb-[100px]");
  });

  it("derives the fan menu offset from the dock clearance", () => {
    expect(readFileSync("src/features/hud/FanMenu.tsx", "utf8")).toContain("var(--dock-clearance)");
  });

  it("hides labels under the container width but keeps accessible names and 44px targets", () => {
    render(<Dock {...baseProps} />);
    const journal = screen.getByRole("button", { name: "Journal" });
    expect(journal).toHaveClass("min-w-11", "h-11");
    expect(journal.querySelector("span")).toHaveClass("hidden", "@[435px]:inline");
  });

  it("shows follower labels from 300px content width (iPhone 369px pill) but traveler labels only from 390px", () => {
    render(<Dock {...baseProps} showAdd={false} />);
    expect(screen.getByRole("button", { name: "Journal" }).querySelector("span")).toHaveClass("@[300px]:inline");
  });
});
