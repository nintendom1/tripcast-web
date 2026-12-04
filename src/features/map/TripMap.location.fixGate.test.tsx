import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getLogs } from "../../debug/debugLogger";
import {
  state,
  mapEaseTo,
  updateTravelerLocation,
  BASE,
  deliver,
  movedNorth,
  handledCount,
  mountWithWatcher,
  installLocationHooks,
} from "./tripMapTestHarness";

vi.mock("convex/react", async () => (await import("./tripMapTestHarness")).locationConvexReact);
vi.mock("../../providers/BackgroundSaveProvider", () => ({
  useBackgroundSave: () => ({ saves: [], startSave: vi.fn().mockResolvedValue("mock-id"), retrySave: vi.fn(), dismissSave: vi.fn() }),
  BackgroundSaveProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./useTripPath", () => ({
  useTripPath: vi.fn(),
}));
vi.mock("./useLiveTrailPath", () => ({
  useLiveTrailPath: vi.fn(),
}));
vi.mock("./useCloakingZones", () => ({
  useCloakingZones: vi.fn(),
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("../../native/locationWatcher", async () => (await import("./tripMapTestHarness")).locationWatcherModule);
vi.mock("maplibre-gl", async () => (await import("./tripMapTestHarness")).locationMaplibreModule);
vi.mock("./AddCheckpointSheet", async () => (await import("./tripMapTestHarness")).locationCheckpointSheetModule);
vi.mock("./RouteVoteMapOverlay", () => ({ default: () => null }));
vi.mock("./MissionMarkers", () => ({ default: () => null }));
vi.mock("../routevote/RouteVoteButton", async () => (await import("./tripMapTestHarness")).locationRouteVoteButtonModule);
vi.mock("../routevote/RouteVotePanel", async () => (await import("./tripMapTestHarness")).locationRouteVotePanelModule);
vi.mock("../journal/JournalSheet", () => ({ default: () => <div data-testid="journal-sheet" /> }));
vi.mock("../travelfunds/TravelFundsSheet", () => ({ default: () => <div data-testid="funds-sheet" /> }));

installLocationHooks();

describe("TripMap browser fix gate (LIVE off)", () => {
  it("handles one of 20 identical fixes in 20 s and starts at most one ease", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    const easeBefore = mapEaseTo.mock.calls.length;
    for (let i = 0; i < 20; i += 1) {
      deliver(still);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(handledCount()).toBe(1);
    expect(mapEaseTo.mock.calls.length - easeBefore).toBeLessThanOrEqual(1);
  });

  it("accepts a 4 m move at 5 m accuracy but rejects it at 30 m accuracy", async () => {
    await mountWithWatcher();
    deliver({ ...BASE, accuracy: 5 });
    expect(handledCount()).toBe(1);
    deliver(movedNorth(4, 5));
    expect(handledCount()).toBe(2);

    // Accuracy fell from 5 to 30 m: the circle must grow, so this is accepted.
    deliver(movedNorth(4, 30));
    expect(handledCount()).toBe(3);
    // The same accuracy and a 4 m move are under the threshold.
    deliver({ ...BASE, accuracy: 30 });
    expect(handledCount()).toBe(3);
  });

  it("accepts an accuracy improvement of 10 m or more", async () => {
    await mountWithWatcher();
    deliver({ ...BASE, accuracy: 40 });
    deliver({ ...BASE, accuracy: 35 });
    expect(handledCount()).toBe(1);
    deliver({ ...BASE, accuracy: 25 });
    expect(handledCount()).toBe(2);
  });

  it("accepts an unchanged fix once 30 s have passed since the last accepted one", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    deliver(still);
    act(() => {
      vi.advanceTimersByTime(29_000);
    });
    deliver(still);
    expect(handledCount()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    deliver(still);
    expect(handledCount()).toBe(2);
  });

  it("handles every fix as before while LIVE is on with the browser watcher", async () => {
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    for (let i = 0; i < 5; i += 1) deliver(still);
    expect(handledCount()).toBe(5);
    expect(getLogs().some((e) => e.action === "gps:browser:callback:coalesced")).toBe(false);
  });

  it("resets the gate when the watcher restarts", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    deliver(still);
    deliver(still);
    expect(handledCount()).toBe(1);

    // LIVE on then off restarts the browser watcher.
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
    expect(state.watchers.length).toBeGreaterThan(1);
    const before = handledCount();
    deliver(still);
    expect(handledCount()).toBe(before + 1);
    deliver(still);
    expect(handledCount()).toBe(before + 1);
  });

  it("logs one coalesced line per 30 s with the received and rejected counts, and none when nothing was rejected", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    for (let i = 0; i < 30; i += 1) {
      deliver(still);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
    }
    deliver(still);
    const lines = getLogs().filter((e) => e.action === "gps:browser:callback:coalesced");
    expect(lines).toHaveLength(1);
    expect(lines[0].details).toMatchObject({ received: 31, rejected: 29 });

    // A period with no rejections writes nothing.
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    deliver(movedNorth(50, 9));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    deliver(movedNorth(100, 9));
    expect(getLogs().filter((e) => e.action === "gps:browser:callback:coalesced")).toHaveLength(1);
  });

  it("starts LIVE from the raw latest fix, not the displayed one", async () => {
    await mountWithWatcher();
    deliver({ ...BASE, accuracy: 9 });
    const rejected = movedNorth(2, 9);
    deliver(rejected);
    expect(handledCount()).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

    expect(updateTravelerLocation).toHaveBeenCalledWith(
      expect.objectContaining({ token: "test-token", lat: rejected.lat, lon: rejected.lon }),
    );
  });
});
