import React from "react";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  updateTravelerLocation,
  recordLiveTrailSample,
  START,
  INSIDE,
  startLive,
  advance,
  mountBrowserLive,
  browserSend,
  stopLive,
  mountWithZones,
  ZONE_OVER_INSIDE,
  tapStartLive,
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
  describe("cloaking zone suppression while LIVE is on", () => {
    it("publishes nothing, and keeps Live on without a toast, while the zones are loading", async () => {
      await mountWithZones(undefined);
      browserSend(INSIDE);
      tapStartLive();
      browserSend(INSIDE);
      advance(6 * 60_000);
      browserSend(INSIDE);

      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();
      expect(screen.queryByText(/cloaked zone/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /stop sharing live location/i })).toBeInTheDocument();
    });

    it("publishes the next fix once the zones load with the position outside", async () => {
      const zones = await mountWithZones(undefined);
      browserSend(START);
      tapStartLive();
      zones.load([ZONE_OVER_INSIDE]);
      // The held fix was dropped, not queued.
      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();

      browserSend(START);
      expect(updateTravelerLocation).toHaveBeenCalledWith(expect.objectContaining({ lat: START.lat, lon: START.lon }));
      expect(recordLiveTrailSample).toHaveBeenCalledWith(expect.objectContaining({ lat: START.lat, lon: START.lon }));
    });

    it("publishes as before when the zones loaded as an empty list", async () => {
      await mountWithZones([]);
      browserSend(INSIDE);
      tapStartLive();

      expect(updateTravelerLocation).toHaveBeenCalledWith(expect.objectContaining({ lat: INSIDE.lat, lon: INSIDE.lon }));
      expect(recordLiveTrailSample).toHaveBeenCalledWith(expect.objectContaining({ lat: INSIDE.lat, lon: INSIDE.lon }));
    });

    it("Stop while the zones are loading sends no closing trail point", async () => {
      await mountWithZones(undefined);
      browserSend(START);
      tapStartLive();
      recordLiveTrailSample.mockClear();
      stopLive();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();
    });

    it("Stop inside a zone sends no trail point", async () => {
      await mountBrowserLive();
      browserSend(START);
      startLive();
      browserSend(INSIDE);
      stopLive();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();
    });

    it("Stop outside a zone sends the closing trail point", async () => {
      await mountBrowserLive();
      browserSend(START);
      startLive();
      stopLive();
      expect(recordLiveTrailSample).toHaveBeenCalledWith(
        expect.objectContaining({ token: "test-token", lat: START.lat, lon: START.lon }),
      );
    });
  });
});
