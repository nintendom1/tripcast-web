import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  state,
  START,
  INSIDE,
  browserSend,
  mountWithZones,
  ZONE_OVER_INSIDE,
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

async function tapCheckIn() {
  // The sheet is lazy: let it mount, or "nothing preselected" would pass with no sheet at all.
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /check in/i }));
}

describe("TripMap Check In and cloaking zones", () => {
  it("preselects nothing inside a zone", async () => {
    await mountWithZones([ZONE_OVER_INSIDE]);
    browserSend(INSIDE);
    await tapCheckIn();

    expect(state.lastCheckpointSheetProps.selectedCoordinate).toBeNull();
  });

  it("preselects nothing while the zones are loading", async () => {
    await mountWithZones(undefined);
    browserSend(START);
    await tapCheckIn();

    expect(state.lastCheckpointSheetProps.selectedCoordinate).toBeNull();
  });

  it("preselects the live position outside every zone", async () => {
    await mountWithZones([ZONE_OVER_INSIDE]);
    browserSend(START);
    await tapCheckIn();

    expect(state.lastCheckpointSheetProps.selectedCoordinate).toMatchObject({
      lat: START.lat,
      lon: START.lon,
      source: "fan_menu",
    });
  });
});
