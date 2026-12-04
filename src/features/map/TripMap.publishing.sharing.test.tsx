import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TripMap from "./TripMap";
import { LivePublishingBridge } from "../../native/LivePublishingBridge";
import {
  geolocationWatchPosition,
  updateTravelerLocation,
  nativeLocationMocks,
  setupQueries,
  getTravelerMarker,
  render,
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

describe("TripMap location marker", () => {
  describe("Movement Detection gating", () => {
    it("keeps the local GPS dot but suppresses location publishing while Live is off", async () => {
      nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(true);
      geolocationWatchPosition.mockImplementation((onSuccess) => {
        onSuccess({
          coords: { latitude: 47.6, longitude: -122.3, accuracy: 5, speed: 2.0 },
        });
        return 7;
      });

      setupQueries({
        travelerPreferences: {
          movementDetectionEnabled: true,
        },
      });

      render(<TripMap token="test-token" role="traveler" />);

      // The local GPS dot still renders while Live is off...
      await waitFor(() => {
        expect(getTravelerMarker()).toBeDefined();
      });
      // ...but nothing is published to Followers...
      expect(updateTravelerLocation).not.toHaveBeenCalled();
    });

    it("passes the movement preference to native publishing (configured by LivePublishingBridge)", async () => {
      vi.stubEnv("VITE_CONVEX_URL", "https://example.invalid");
      nativeLocationMocks.isAdaptiveLocationAvailable.mockReturnValue(true);
      setupQueries({
        travelerPreferences: {
          movementDetectionEnabled: true,
        },
      });

      render(
        <>
          <LivePublishingBridge token="test-token" role="traveler" gpsSuppressedUntil={null} />
          <TripMap token="test-token" role="traveler" />
        </>,
      );

      await waitFor(() => {
        expect(nativeLocationMocks.configureNativeLocationPublishing).toHaveBeenCalledWith(
          expect.objectContaining({
            movementDetectionEnabled: true,
          }),
        );
      });
    });

    it("displays the updated UI copy in TravelerStateSheet", async () => {
      setupQueries({
        travelerPreferences: {
          movementDetectionEnabled: true,
        },
      });
      render(<TripMap token="test-token" role="traveler" />);

      // Open Traveler State sheet
      fireEvent.click(screen.getByRole("button", { name: /Traveler status/i }));

      expect(await screen.findByText("Auto-sets your activity from iOS motion while Live is on.")).toBeInTheDocument();
      expect(screen.getByText("Detect movement while Live is on")).toBeInTheDocument();
      // The sheet fills these from an effect after the hint renders (it passed only when an earlier test had loaded the lazy sheet).
      expect(await screen.findByLabelText("Walking label")).toHaveValue("Walking");
      expect(screen.getByLabelText("Running label")).toHaveValue("Running");
      expect(screen.getByLabelText("Cycling label")).toHaveValue("Cycling");
      expect(screen.getByLabelText("Vehicle label")).toHaveValue("Vehicle");
      expect(screen.queryByText("Stationary")).not.toBeInTheDocument();
    });
  });
});

describe("TripMap live location sharing persistence", () => {
  it("persists live sharing state to localStorage when toggled", () => {
    setupQueries({
      liveTrailStatus: { enabled: false, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);

    // Initially localStorage should have the enabled flag as "false" (due to the mount sync effect)
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");

    // Toggle sharing ON
    const startButton = screen.getByRole("button", { name: /Start sharing live location/i });
    fireEvent.click(startButton);

    // It should now be stored as "true"
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("true");

    // Toggle sharing OFF while native teardown is still unresolved.
    nativeLocationMocks.stopNativeLocationTracking.mockReturnValue(new Promise(() => {}));
    const stopButton = screen.getByRole("button", { name: /Stop sharing live location/i });
    fireEvent.click(stopButton);

    // It should now be stored as "false"
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
  });

  it("reconciles a stored Off preference to the adaptive native service", async () => {
    nativeLocationMocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    setupQueries({
      liveTrailStatus: { enabled: false, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(nativeLocationMocks.stopNativeLocationTracking).toHaveBeenCalledWith({
        pendingSamples: "preserve",
      });
    });
    expect(screen.getByRole("button", { name: /Start sharing live location/i })).toBeInTheDocument();
  });

  it("retries failed native Off reconciliation when the app foregrounds", async () => {
    nativeLocationMocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    nativeLocationMocks.stopNativeLocationTracking.mockRejectedValueOnce(new Error("bridge unavailable"));
    setupQueries({
      liveTrailStatus: { enabled: false, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    await waitFor(() => {
      expect(nativeLocationMocks.stopNativeLocationTracking).toHaveBeenCalledTimes(1);
    });

    document.dispatchEvent(new Event("visibilitychange"));

    await waitFor(() => {
      expect(nativeLocationMocks.stopNativeLocationTracking).toHaveBeenCalledTimes(2);
    });
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
  });

  it("initializes live sharing state from localStorage on mount", () => {
    // Seed localStorage with true
    localStorage.setItem("tripcast.live-sharing.enabled", "true");

    setupQueries({
      liveTrailStatus: { enabled: false, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);

    // Since it was stored as true, it should start in active sharing mode
    // (i.e. the button shown should be "Stop sharing live location")
    expect(screen.getByRole("button", { name: /Stop sharing live location/i })).toBeInTheDocument();
  });
});
