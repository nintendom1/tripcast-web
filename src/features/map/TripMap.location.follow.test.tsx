import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TripMap from "./TripMap";
import { getNativePublishingState, resetNativePublishingState, setNativePublishingState } from "../../native/nativePublishingState";
import {
  state,
  mapEaseTo,
  mapFitBounds,
  markerElements,
  geolocationWatchPosition,
  updateTravelerLocation,
  nativeLocationMocks,
  mapInstances,
  setupQueries,
  getTravelerMarker,
  makeMysteryMission,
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
vi.mock("../routevote/RouteVotePanel", async () => (await import("./tripMapTestHarness")).locationRouteVotePanelModule);
vi.mock("../journal/JournalSheet", () => ({ default: () => <div data-testid="journal-sheet" /> }));
vi.mock("../travelfunds/TravelFundsSheet", () => ({ default: () => <div data-testid="funds-sheet" /> }));

installLocationHooks();

const getConfirmed = () => getNativePublishingState().confirmedCount;

describe("TripMap location marker", () => {
  it("shows the follower marker as live when traveler location is actively shared", async () => {
    setupQueries({
      travelerLocation: { lat: 47.61, lon: -122.33, isSharing: true },
    });

    render(<TripMap token="test-token" role="follower" />);

    await waitFor(() => {
      expect(getTravelerMarker()?.dataset.status).toBe("live");
    });
  });

  it("waits for the map style before adding the traveler accuracy circle", async () => {
    state.mapStyleLoaded = false;
    setupQueries({
      travelerLocation: { lat: 47.61, lon: -122.33, accuracy: 12, isSharing: true },
    });

    render(<TripMap token="test-token" role="follower" />);

    const map = mapInstances.at(-1);
    await waitFor(() => {
      expect(map?.on).toHaveBeenCalledWith("style.load", expect.any(Function));
    });

    expect(map?.addSource).not.toHaveBeenCalled();
    expect(map?.addLayer).not.toHaveBeenCalled();

    state.mapStyleLoaded = true;
    act(() => {
      map?.handlers["style.load"]?.({});
    });

    expect(map?.addSource).toHaveBeenCalledWith(
      "accuracy-circle",
      expect.objectContaining({ type: "geojson" }),
    );
    expect(map?.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({ id: "accuracy-circle-fill" }),
    );
    expect(map?.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({ id: "accuracy-circle-stroke" }),
    );
  });

  it("starts browser location watching immediately for Travelers", async () => {
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({
        coords: {
          latitude: 47.62,
          longitude: -122.34,
          accuracy: 9,
        },
      });
      return 42;
    });
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(geolocationWatchPosition).toHaveBeenCalled();
    });

    // The marker might be added asynchronously via state update after geolocation fix
    await waitFor(() => {
      expect(getTravelerMarker()).toBeDefined();
    });
    // Dot is present but status is off because Live is off by default
    expect(getTravelerMarker()?.dataset.status).toBe("off");

    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

    await waitFor(() => {
      expect(["starting", "live"]).toContain(getTravelerMarker()?.dataset.status);
    });
    expect(updateTravelerLocation).toHaveBeenCalledWith({
      token: "test-token",
      lat: 47.62,
      lon: -122.34,
      accuracy: 9,
      clientSampleId: expect.any(String),
    });
  });

  it("turns the Traveler dot to trouble and plays no ripple for a confirmation then", async () => {
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    setupQueries();
    resetNativePublishingState();
    render(<TripMap token="test-token" role="traveler" />);
    await waitFor(() => expect(getTravelerMarker()).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
    await waitFor(() => expect(["starting", "live"]).toContain(getTravelerMarker()?.dataset.status));

    act(() => setNativePublishingState({ phase: "offline" }));
    await waitFor(() => expect(getTravelerMarker()?.dataset.status).toBe("trouble"));
    act(() => setNativePublishingState({ confirmedCount: getConfirmed() + 1 }));
    expect(getTravelerMarker()?.querySelector(".traveler-location-ripple")).toBeNull();
    resetNativePublishingState();
  });

  it("opens native settings on Live opt-in after a passive foreground GPS denial", async () => {
    nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(true);
    geolocationWatchPosition.mockImplementation((_onSuccess, onError) => {
      onError({ code: 1 });
      return 42;
    });
    nativeLocationMocks.startNativeLocationWatch.mockImplementation((_onFix, onError) => {
      onError({ code: "NOT_AUTHORIZED" });
      return vi.fn();
    });
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(geolocationWatchPosition).toHaveBeenCalled();
      expect(screen.getByText("Location access is off for TripCast. You can enable it in your device settings."))
        .toBeInTheDocument();
    });
    expect(nativeLocationMocks.openNativeLocationSettings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

    await waitFor(() => {
      expect(nativeLocationMocks.startNativeLocationWatch).toHaveBeenCalled();
      expect(nativeLocationMocks.openNativeLocationSettings).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps follow mode active through programmatic zoom and stops it on user zoom", async () => {
    setupQueries({
      travelerLocation: { lat: 47.61, lon: -122.33, isSharing: true },
    });

    render(<TripMap token="test-token" role="follower" />);

    const centerButton = screen.getByRole("button", { name: "Center map on traveler" });
    expect(centerButton).not.toHaveClass("text-[var(--flag)]");

    fireEvent.click(centerButton);

    await waitFor(() => {
      expect(centerButton).toHaveClass("text-[var(--flag)]");
      expect(mapEaseTo).toHaveBeenLastCalledWith(
        expect.objectContaining({ center: [-122.33, 47.61] }),
      );
    });

    act(() => {
      mapInstances.at(-1)?.handlers.zoomstart?.({});
    });

    expect(centerButton).toHaveClass("text-[var(--flag)]");

    act(() => {
      mapInstances.at(-1)?.handlers.zoomstart?.({ originalEvent: new WheelEvent("wheel") });
    });

    await waitFor(() => {
      expect(centerButton).not.toHaveClass("text-[var(--flag)]");
    });
  });

  it("suppresses an equivalent follow ease while the first movement is active", async () => {
    const location = { lat: 47.61, lon: -122.33, isSharing: true as const };
    setupQueries({ travelerLocation: location });
    const { rerender } = render(<TripMap token="test-token" role="follower" />);

    fireEvent.click(screen.getByRole("button", { name: "Center map on traveler" }));
    await waitFor(() => {
      expect(mapEaseTo).toHaveBeenCalledWith(
        expect.objectContaining({ center: [-122.33, 47.61] }),
      );
    });
    const movementCount = mapEaseTo.mock.calls.length;

    setupQueries({ travelerLocation: { ...location } });
    rerender(<TripMap token="test-token" role="follower" />);

    expect(mapEaseTo).toHaveBeenCalledTimes(movementCount);
  });

  it("lets sheet camera fit turn off GPS follow", async () => {
    setupQueries({
      travelerLocation: { lat: 47.61, lon: -122.33, isSharing: true },
    });

    render(<TripMap token="test-token" role="follower" />);

    const centerButton = screen.getByRole("button", { name: "Center map on traveler" });
    fireEvent.click(centerButton);

    await waitFor(() => {
      expect(centerButton).toHaveClass("text-[var(--flag)]");
    });

    fireEvent.click(screen.getByRole("button", { name: "Votes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Fit vote map" }));

    await waitFor(() => {
      expect(centerButton).not.toHaveClass("text-[var(--flag)]");
      expect(mapFitBounds).toHaveBeenLastCalledWith(
        [[-122.36, 47.6], [-122.3, 47.64]],
        expect.objectContaining({ maxZoom: 14 }),
      );
    });
  });

  describe("Mystery Mission signal reveal", () => {
    it("does not center on signals from the first loaded mystery snapshot", async () => {
      const travelerLocation = { lat: 47.61, lon: -122.33, isSharing: true } as const;
      setupQueries({
        travelerLocation,
        mysteryPinsLoading: true,
      });

      const { rerender } = render(<TripMap token="test-token" role="follower" />);

      const centerButton = screen.getByRole("button", { name: "Center map on traveler" });
      fireEvent.click(centerButton);

      await waitFor(() => {
        expect(centerButton).toHaveClass("text-[var(--flag)]");
        expect(mapEaseTo).toHaveBeenLastCalledWith(
          expect.objectContaining({ center: [-122.33, 47.61] }),
        );
      });

      setupQueries({
        travelerLocation,
        mysteryPins: [
          makeMysteryMission({
            _id: "mystery-signal-1",
            mysteryMissionId: "mystery-signal-1",
            lat: 47.655,
            lon: -122.362,
          }),
        ],
      });
      rerender(<TripMap token="test-token" role="follower" />);

      await waitFor(() => {
        expect(markerElements.some((element) => element.classList.contains("mystery-pin--signal"))).toBe(true);
      });
      expect(centerButton).toHaveClass("text-[var(--flag)]");
      expect(mapEaseTo).not.toHaveBeenCalledWith(
        expect.objectContaining({
          center: [-122.362, 47.655],
        }),
      );
      expect(mapEaseTo).toHaveBeenLastCalledWith(
        expect.objectContaining({ center: [-122.33, 47.61] }),
      );
    });

    it("centers on a newly appeared signal and stops follow mode", async () => {
      const travelerLocation = { lat: 47.61, lon: -122.33, isSharing: true } as const;
      const hiddenMystery = makeMysteryMission({
        _id: "mystery-signal-1",
        mysteryMissionId: "mystery-signal-1",
        state: "dismissed",
        lat: 47.655,
        lon: -122.362,
      });
      setupQueries({
        travelerLocation,
        mysteryPins: [hiddenMystery],
      });

      const { rerender } = render(<TripMap token="test-token" role="follower" />);

      await waitFor(() => {
        expect(markerElements.some((element) => element.classList.contains("mystery-pin"))).toBe(true);
      });

      const centerButton = screen.getByRole("button", { name: "Center map on traveler" });
      fireEvent.click(centerButton);

      await waitFor(() => {
        expect(centerButton).toHaveClass("text-[var(--flag)]");
      });

      setupQueries({
        travelerLocation,
        mysteryPins: [
          {
            ...hiddenMystery,
            state: "signal",
          },
        ],
      });
      rerender(<TripMap token="test-token" role="follower" />);

      await waitFor(() => {
        expect(centerButton).not.toHaveClass("text-[var(--flag)]");
        expect(mapEaseTo).toHaveBeenLastCalledWith(
          expect.objectContaining({
            center: [-122.362, 47.655],
            zoom: 14,
          }),
        );
      });
    });

    it("does not center on debug-only dormant pins", async () => {
      const travelerLocation = { lat: 47.61, lon: -122.33, isSharing: true } as const;
      setupQueries({
        travelerLocation,
        mysteryPins: [],
      });

      const { rerender } = render(<TripMap token="test-token" role="traveler" />);

      const centerButton = screen.getByRole("button", { name: "Center map on traveler" });
      fireEvent.click(centerButton);

      await waitFor(() => {
        expect(centerButton).toHaveClass("text-[var(--flag)]");
      });

      setupQueries({
        travelerLocation,
        mysteryPins: [
          makeMysteryMission({
            _id: "mystery-debug-1",
            mysteryMissionId: "mystery-debug-1",
            lat: 47.655,
            lon: -122.362,
            debugOnly: true,
          }),
        ],
      });
      rerender(<TripMap token="test-token" role="traveler" />);

      await waitFor(() => {
        expect(markerElements.some((element) => element.classList.contains("mystery-pin--debug-only"))).toBe(true);
      });
      expect(centerButton).toHaveClass("text-[var(--flag)]");
      expect(mapEaseTo).not.toHaveBeenCalledWith(
        expect.objectContaining({
          center: [-122.362, 47.655],
        }),
      );
    });
  });
});
