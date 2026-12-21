import { fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { TripsPaneToggle } from "../trips/TripsPaneToggle";
import { following } from "../map/tripMapTestHarness";
import { isBusy, setFollowOwned, useIsBusy, type BusyCondition } from "./useIsBusy";

vi.mock("convex/react", async () => (await import("../map/tripMapTestHarness")).tripConvexReact);
vi.mock("../trips/TripSwitcherSheet", () => ({ TripSwitcherSheet: () => null }));

afterEach(() => {
  setFollowOwned(false);
  document.body.innerHTML = "";
});

function addDialog(role: string, dataRole?: string) {
  const dialog = document.body.appendChild(document.createElement("div"));
  dialog.setAttribute("role", role);
  if (dataRole) dialog.dataset.role = dataRole;
  return dialog;
}

describe("useIsBusy", () => {
  it.each<BusyCondition>(["options", "endTrip", "credits", "introReplay", "otherScreen", "signIn", "replay", "placement"])(
    "is busy while %s is reported, until it clears or unmounts",
    (condition) => {
      const hook = renderHook(({ on }) => useIsBusy({ [condition]: on }), { initialProps: { on: true } });
      expect(isBusy()).toBe(true);
      hook.rerender({ on: false });
      expect(isBusy()).toBe(false);
      hook.rerender({ on: true });
      hook.unmount();
      expect(isBusy()).toBe(false);
    },
  );

  it.each(["dialog", "alertdialog", "menu"])("is busy while any %s is on the page", (role) => {
    addDialog(role);
    expect(isBusy()).toBe(true);
  });

  it("does not count a followed item until it is the Traveler's", () => {
    renderHook(() => useIsBusy({}, { storyDetail: true }));
    addDialog("dialog", "story-detail");
    expect(isBusy()).toBe(true);
    setFollowOwned(true);
    expect(isBusy()).toBe(false);
    addDialog("dialog");
    expect(isBusy()).toBe(true);
  });

  it("counts the Trips pane from opening it until closing it", () => {
    const view = render(
      <TripContextTestProvider value={following()}>
        <TripsPaneToggle logo="TripCast" logoClassName="logo" />
      </TripContextTestProvider>,
    );
    expect(isBusy()).toBe(false);
    const toggle = view.getByRole("button", { name: /^TripCast: Trips/ });
    fireEvent.click(toggle);
    expect(isBusy()).toBe(true);
    fireEvent.click(toggle);
    expect(isBusy()).toBe(false);
  });

  describe("a Story being read", () => {
    it("is busy unless a followed write may replace it, and its sheet is skipped with it", () => {
      renderHook(() => useIsBusy({}, { storyDetail: true }));
      addDialog("dialog", "story-detail");
      expect(isBusy()).toBe(true);
      expect(isBusy({ ignoreStory: false })).toBe(true);
      expect(isBusy({ ignoreStory: true })).toBe(false);
    });

    it("counts a Story sheet found on the page unless the write may replace a Story", () => {
      addDialog("dialog", "story-detail");
      expect(isBusy()).toBe(true);
      expect(isBusy({ ignoreStory: false })).toBe(true);
      expect(isBusy({ ignoreStory: true })).toBe(false);
    });

    it("never skips an editor, another dialog or menu, or anything else that is reported", () => {
      const editing = renderHook(({ on }) => useIsBusy({ storyEditing: on }, { storyDetail: true }), { initialProps: { on: true } });
      addDialog("dialog", "story-detail");
      expect(isBusy({ ignoreStory: true })).toBe(true);
      editing.rerender({ on: false });
      expect(isBusy({ ignoreStory: true })).toBe(false);

      addDialog("dialog", "other");
      expect(isBusy({ ignoreStory: true })).toBe(true);
    });

    it.each<BusyCondition>(["checkIn", "replay", "coordinatePick", "travelerState", "mapDialog"])(
      "still stops a write that may replace the Story while %s is reported",
      (condition) => {
        renderHook(() => useIsBusy({ [condition]: true }, { storyDetail: true }));
        expect(isBusy({ ignoreStory: true })).toBe(true);
      },
    );

    it("does not hide the Missions pane of a Traveler who is using it", () => {
      renderHook(() => useIsBusy({}, { dockPane: true }));
      expect(isBusy({ ignoreStory: true })).toBe(true);
    });
  });
});
