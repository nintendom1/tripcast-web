import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as convexReact from "convex/react";
import { tripcastApi } from "../../convex/tripcastApi";
import TripMap from "./TripMap";
import {
  geolocationGetCurrentPosition,
  updateTravelerLocation,
  recordLiveTrailSample,
  BASE,
  deliver,
  mountWithWatcher,
  RADIUS,
  OUTSIDE,
  START,
  INSIDE,
  withCloakingPin,
  startLive,
  runScenario,
  runResumeScenario,
  mountBrowserLive,
  mountNativeLive,
  browserSend,
  nativeSend,
  stopLive,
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
  describe("cloaking zone crossings by a fix the gate would reject", () => {
    it("blocks LIVE after a 4 m walk into a zone and publishes nothing from outside", async () => {
      await mountWithWatcher();
      withCloakingPin();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      // Re-render so the pin query result reaches the component.
      deliver(OUTSIDE);
      deliver(INSIDE);
      fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(screen.getByText("Live remains paused because you are currently in a cloaked zone.")).toBeInTheDocument();
    });

    it("lets LIVE start at once after a 4 m walk out of a zone", async () => {
      await mountWithWatcher();
      withCloakingPin();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      // The first fix renders the component, so the pin reaches the fix handler before INSIDE.
      deliver({ ...BASE, accuracy: 9 });
      deliver(INSIDE);
      deliver(OUTSIDE);
      fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

      expect(updateTravelerLocation).toHaveBeenCalledWith(
        expect.objectContaining({ token: "test-token", lat: OUTSIDE.lat, lon: OUTSIDE.lon }),
      );
      expect(screen.queryByText(/currently in a cloaked zone/)).not.toBeInTheDocument();
    });
  });

  describe("cloaking zone suppression while LIVE is on", () => {
    it("Live turned on with an in-zone position from the launch probe sends nothing", async () => {
      geolocationGetCurrentPosition.mockImplementationOnce((onSuccess) => {
        onSuccess({ coords: { latitude: INSIDE.lat, longitude: INSIDE.lon, accuracy: INSIDE.accuracy } });
      });
      await mountBrowserLive();
      fireEvent.click(screen.getByRole("button", { name: /start sharing live location/i }));

      expect(screen.getByRole("button", { name: /stop sharing live location/i })).toBeInTheDocument();
      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();
    });

    it("Stop sends no trail point after a pin is added over the last fix", async () => {
      const { rerender } = await mountBrowserLive();
      browserSend(START);
      startLive();
      const base = (vi.mocked(convexReact.useQuery) as any).getMockImplementation();
      (vi.mocked(convexReact.useQuery) as any).mockImplementation((query: unknown, args: unknown) =>
        query === tripcastApi.cloakingPins.travelerListCloakingPins
          ? [{ _id: "pin-2", _creationTime: 2, lat: START.lat, lon: START.lon, radiusMeters: RADIUS, createdAt: 2, updatedAt: 2 }]
          : base(query, args),
      );
      rerender(<TripMap token="test-token" role="traveler" />);
      stopLive();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();
    });

    it("browser fix inside a zone publishes no location or trail sample and shuts Live off", async () => {
      await mountBrowserLive();
      await runScenario(browserSend);
    });

    it("browser fix outside again publishes location and trail sample after a fix inside", async () => {
      await mountBrowserLive();
      await runResumeScenario(browserSend);
    });

    it("native fix inside a zone publishes no location or trail sample and shuts Live off", async () => {
      await mountNativeLive();
      await runScenario(nativeSend);
    });

    it("native fix outside again publishes location and trail sample after a fix inside", async () => {
      await mountNativeLive();
      await runResumeScenario(nativeSend);
    });
  });
});
