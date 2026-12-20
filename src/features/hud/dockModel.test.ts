import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { createElement } from "react";
import { Dock } from "./Dock";
import { buildDockModel, type BuildDockModelProps } from "./dockModel";

const ids = (p: Partial<BuildDockModelProps>) =>
  buildDockModel({ active: null, visible: true, ...p }).items.map((i) => i.id);

describe("buildDockModel", () => {
  it("traveler: add shown, funds on, achievements off by default", () => {
    const m = buildDockModel({ active: "journal", visible: true });
    expect(m.showAdd).toBe(true);
    expect(m.addLabel).toBe("Add");
    expect(m.active).toBe("journal");
    expect(m.items.map((i) => i.id)).toEqual(["journal", "missions", "messaging", "votes", "funds"]);
    expect(m.items.map((i) => i.symbol)).toEqual(["clock", "trophy", "message", "checkmark.seal", "creditcard"]);
  });

  it("follower: no add", () => {
    const m = buildDockModel({ active: null, showAdd: false, showFunds: false, visible: false });
    expect(m.showAdd).toBe(false);
    expect(m.visible).toBe(false);
    expect(m.items.map((i) => i.id)).toEqual(["journal", "missions", "messaging", "votes"]);
  });

  it("toggles funds and achievements", () => {
    expect(ids({ showFunds: false, showAchievements: true })).toEqual([
      "journal", "missions", "messaging", "votes", "achievements",
    ]);
    const a = buildDockModel({ active: null, visible: true, showAchievements: true }).items.at(-1);
    expect(a?.symbol).toBe("rosette");
  });

  it("clamps badges and carries pulsing", () => {
    const m = buildDockModel({
      active: null,
      visible: true,
      showAchievements: true,
      badges: { journal: -3, missions: 4, votes: 2, votesPulsing: true, messaging: 12, achievements: 1, achievementsPulsing: true },
    });
    const by = Object.fromEntries(m.items.map((i) => [i.id, i]));
    expect(by.journal.badge).toBe(0);
    expect(by.missions.badge).toBe(4);
    expect(by.messaging.badge).toBe(12);
    expect(by.votes).toMatchObject({ badge: 2, pulsing: true });
    expect(by.achievements).toMatchObject({ badge: 1, pulsing: true });
    expect(by.funds.badge).toBe(0);
  });

  it.each([
    { showAdd: true, showFunds: true, showAchievements: true },
    { showAdd: false, showFunds: false, showAchievements: false },
    { showAdd: true, showFunds: false, showAchievements: true },
  ])("item order and labels match Dock.tsx %j", (flags) => {
    const { container } = render(
      createElement(Dock, { active: null, onSelect: () => {}, onAdd: () => {}, ...flags }),
    );
    const rendered = Array.from(container.querySelectorAll("button"))
      .map((b) => b.getAttribute("aria-label"))
      .filter((l) => l !== "Add");
    const model = buildDockModel({ active: null, visible: true, ...flags });
    expect(model.items.map((i) => i.label)).toEqual(rendered);
  });
});
