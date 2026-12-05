import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getLogs, setEnabled, setPreset } from "../../debug/debugLogger";
import TripMap from "./TripMap";
import {
  geolocationWatchPosition,
  updateTravelerLocation,
  stopTravelerLocationSharing,
  setLiveTrailEnabled,
  setLiveTrailVisibility,
  recordLiveTrailSample,
  deleteRecentLiveTrail,
  setupQueries,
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
  it("throttles repeated traveler location publishes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    let onGeolocationSuccess: ((position: GeolocationPosition) => void) = () => {};
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onGeolocationSuccess = onSuccess;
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
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

    expect(updateTravelerLocation).toHaveBeenCalledTimes(1);

    onGeolocationSuccess?.({
      coords: {
        latitude: 47.63,
        longitude: -122.35,
        accuracy: 8,
      },
    } as GeolocationPosition);
    expect(updateTravelerLocation).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(15_000);
    onGeolocationSuccess?.({
      coords: {
        latitude: 47.63,
        longitude: -122.35,
        accuracy: 8,
      },
    } as GeolocationPosition);
    expect(updateTravelerLocation).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("stops location sharing on page hide when the traveler is sharing", async () => {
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

    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
    window.dispatchEvent(new Event("pagehide"));

    await waitFor(() => {
      expect(stopTravelerLocationSharing).toHaveBeenCalledWith({
        token: "test-token",
      });
    });
  });

  it("keeps Live Trail settings out of the map HUD while indicating enabled state on Live GPS", () => {
    setupQueries({
      travelerPreferences: {
        travelerTimeZone: "UTC",
        followerContentCutoffEnabled: true,
        followerContentCutoffAt: 60_000,
      },
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: true,
      },
    });

    render(<TripMap token="test-token" role="traveler" />);

    expect(screen.getByRole("button", { name: /Live Trail is enabled/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start Live Trail/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete recent Live Trail trace/i })).not.toBeInTheDocument();
    expect(setLiveTrailEnabled).not.toHaveBeenCalled();
    expect(setLiveTrailVisibility).not.toHaveBeenCalled();
    expect(deleteRecentLiveTrail).not.toHaveBeenCalled();
  });

  it("does not emit Live Trail breadcrumbs while Live GPS is off", async () => {
    setupQueries({
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: true,
      },
    });

    render(<TripMap token="test-token" role="traveler" />);

    // Geolocation IS called now for always-on GPS
    await waitFor(() => {
      expect(geolocationWatchPosition).toHaveBeenCalled();
    });
    // But no breadcrumbs should be recorded
    expect(recordLiveTrailSample).not.toHaveBeenCalled();
  });

  it("keeps Live GPS publishes separate from Live Trail when breadcrumbs are disabled", async () => {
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
    setupQueries({
      liveTrailStatus: {
        enabled: false,
        visibleToFollowers: false,
      },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: "Start sharing live location" }));

    await waitFor(() => {
      expect(updateTravelerLocation).toHaveBeenCalledWith({
        token: "test-token",
        lat: 47.62,
        lon: -122.34,
        accuracy: 9,
        clientSampleId: expect.any(String),
      });
    });
    expect(recordLiveTrailSample).not.toHaveBeenCalled();
  });

  it("logs Live Trail permission without precise raw location payloads", async () => {
    setEnabled(true);
    setPreset("gps-trace");
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({
        coords: {
          latitude: 47.621234,
          longitude: -122.345678,
          accuracy: 9,
        },
      });
      return 42;
    });
    setupQueries({
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: false,
      },
    });

    render(<TripMap token="test-token" role="traveler" />);

    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location.*Live Trail is enabled/i }));

    await waitFor(() => {
      expect(recordLiveTrailSample).toHaveBeenCalledWith(
        expect.objectContaining({
          token: "test-token",
          lat: 47.621234,
          lon: -122.345678,
        }),
      );
    });

    const actions = getLogs().map((entry) => entry.action);
    expect(actions).toContain("gps:permission:request");
    expect(actions).toContain("gps:permission:result");
    const serializedLogs = JSON.stringify(getLogs());
    expect(serializedLogs).not.toContain("47.621234");
    expect(serializedLogs).not.toContain("-122.345678");
    expect(serializedLogs).not.toContain("accuracy");
  });

  it("records Live Trail samples based on distance, time, and relevant turns", async () => {
    let nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const dateNow = vi.spyOn(Date, "now").mockImplementation(() => nowMs);
    let onGeolocationSuccess: ((position: GeolocationPosition) => void) = () => {};
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onGeolocationSuccess = onSuccess;
      onSuccess({
        coords: {
          latitude: 47.62,
          longitude: -122.34,
          accuracy: 9,
        },
      });
      return 42;
    });
    setupQueries({
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: false,
      },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location.*Live Trail is enabled/i }));

    await waitFor(() => {
      expect(recordLiveTrailSample).toHaveBeenCalledTimes(1);
    });

    // 1. Distance-based (50m)
    // 0.0005 deg lat is ~55m
    nowMs += 10_000;
    act(() => {
      onGeolocationSuccess({
        coords: { latitude: 47.6205, longitude: -122.34, accuracy: 8 },
      } as GeolocationPosition);
    });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(2);

    // 2. Time-based (2 minutes / 120s)
    nowMs += 121_000;
    act(() => {
      onGeolocationSuccess({
        coords: { latitude: 47.6205, longitude: -122.34, accuracy: 8 },
      } as GeolocationPosition);
    });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(3);

    // 3. Turn-based (22.5 deg)
    // First, move in a straight line to establish bearing (North: 0 deg)
    nowMs += 10_000;
    act(() => {
      onGeolocationSuccess({
        coords: { latitude: 47.6210, longitude: -122.34, accuracy: 8 },
      } as GeolocationPosition);
    });
    // This was only 55m since last emission (47.6205 -> 47.6210), so it emits via distance.
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(4);

    // Now turn slightly (less than 22.5) - East-ish
    // Moving 15m East (0.0002 deg lon) from 47.6210, -122.34
    nowMs += 10_000;
    act(() => {
      onGeolocationSuccess({
        coords: { latitude: 47.6210, longitude: -122.3401, accuracy: 8 },
      } as GeolocationPosition);
    });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(4); // No emission yet

    // Now turn sharply (more than 22.5)
    // Move more East
    nowMs += 10_000;
    act(() => {
      onGeolocationSuccess({
        coords: { latitude: 47.6210, longitude: -122.3403, accuracy: 8 },
      } as GeolocationPosition);
    });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(5); // Emission via turn!

    dateNow.mockRestore();
  });

  it("forces an immediate breadcrumb emission when Live GPS is toggled ON", async () => {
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
    setupQueries({
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: true,
      },
    });

    render(<TripMap token="test-token" role="traveler" />);

    // Toggle ON
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    await waitFor(() => {
      expect(recordLiveTrailSample).toHaveBeenCalledWith(
        expect.objectContaining({
          token: "test-token",
          lat: 47.62,
          lon: -122.34,
        }),
      );
    });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(1);

    // Toggle OFF — symmetric to start, this emits a final closing breadcrumb
    // at the current position so the trail tail reflects where sharing stopped.
    fireEvent.click(screen.getByRole("button", { name: /Stop sharing live location/i }));
    expect(stopTravelerLocationSharing).toHaveBeenCalled();
    await waitFor(() => {
      expect(recordLiveTrailSample).toHaveBeenCalledTimes(2);
    });

    // Toggle ON again - should emit again immediately
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    await waitFor(() => {
      expect(recordLiveTrailSample).toHaveBeenCalledTimes(3);
    });
  });
});
