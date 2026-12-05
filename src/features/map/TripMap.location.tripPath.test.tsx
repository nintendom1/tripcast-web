import React from "react";
import { waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TripMap from "./TripMap";
import { useTripPath } from "./useTripPath";
import { getLiveTrailCache } from "./liveTrailCache";
import {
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
  it("renders only the latest permitted follower Live Trail sample", async () => {
    setupQueries({ latestLiveTrailSample: null, allowFollowersTripPath: true });

    const { rerender } = render(<TripMap token="test-token" role="follower" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        [],
        null,
        true,
        null,
        "#444444",
        [],
        false,
      );
    });

    setupQueries({
      latestLiveTrailSample: { _id: "sample-2", lat: 47.62, lon: -122.34, sampledAt: 2 },
      allowFollowersTripPath: true,
    });
    rerender(<TripMap token="test-token" role="follower" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        [],
        null,
        true,
        null,
        "#444444",
        [{ _id: "sample-2", lat: 47.62, lon: -122.34, sampledAt: 2 }],
        true,
      );
    });
  });

  it("shows the trip path for traveler based on local storage", async () => {
    localStorage.setItem("tripcast.showTripPath", "true");
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        true,
        null,
        "#444444",
        [],
        false,
      );
    });

    localStorage.setItem("tripcast.showTripPath", "false");
    // Dispatch event to trigger update in TripMap
    window.dispatchEvent(new Event("tripcast.preferencesUpdated"));

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        false,
        null,
        "#444444",
        [],
        false,
      );
    });
  });

  it("shows the follower trip path only when the traveler allows it AND the follower's toggle is on", async () => {
    localStorage.setItem("tripcast.showTripPath", "true");
    setupQueries({ allowFollowersTripPath: true });

    render(<TripMap token="test-token" role="follower" />);

    // Traveler allows + follower toggle on → visible.
    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        true,
        null,
        "#444444",
        [],
        false,
      );
    });

    // Follower turns their own toggle off → hidden, even though the traveler allows it.
    localStorage.setItem("tripcast.showTripPath", "false");
    window.dispatchEvent(new Event("tripcast.preferencesUpdated"));

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        false,
        null,
        "#444444",
        [],
        false,
      );
    });
  });

  it("hides the follower trip path when the traveler disallows it, regardless of the follower toggle", async () => {
    localStorage.setItem("tripcast.showTripPath", "true");
    setupQueries({ allowFollowersTripPath: false });

    render(<TripMap token="test-token" role="follower" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        false,
        null,
        "#444444",
        [],
        false,
      );
    });
  });

  it("includes a single breadcrumb in the unified path (liveTrailSamples.length >= 1)", async () => {
    setupQueries({
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: true,
      },
      latestLiveTrailSample: { _id: "bc-1", lat: 47.615, lon: -122.335, sampledAt: 500 },
    });

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        expect.anything(),
        null,
        "#444444",
        [{ _id: "bc-1", lat: 47.615, lon: -122.335, sampledAt: 500 }],
        true,
      );
    });
  });

  it("hides follower cache while permission is unresolved and clears it after revocation", async () => {
    const cache = getLiveTrailCache("test-token", "follower");
    cache.addRecent({ _id: "private-follower", lat: 47.6, lon: -122.3, sampledAt: 500 });
    setupQueries({
      latestLiveTrailSample: null,
      followerPreferences: null,
    });
    const rendered = render(<TripMap token="test-token" role="follower" />);
    await waitFor(() => expect(useTripPath).toHaveBeenLastCalledWith(
      expect.anything(), expect.anything(), null, expect.anything(), null, "#444444", [], false,
    ));
    expect(cache.snapshot().samples).toHaveLength(1);

    setupQueries({
      followerPreferences: {
        visible: true,
        allowFollowersTripPath: false,
        liveTrailVisibleToFollowers: true,
      },
    });
    rendered.rerender(<TripMap token="test-token" role="follower" />);
    await waitFor(() => expect(cache.snapshot().samples).toEqual([]));
  });

  it("permanently prunes follower cache below a newly restrictive cutoff", async () => {
    const cache = getLiveTrailCache("test-token", "follower");
    cache.replaceReplay([
      { _id: "old", lat: 47.6, lon: -122.3, sampledAt: 500 },
      { _id: "allowed", lat: 47.7, lon: -122.4, sampledAt: 1_500 },
    ]);
    setupQueries({
      followerPreferences: {
        visible: true,
        allowFollowersTripPath: true,
        liveTrailVisibleToFollowers: true,
        followerContentCutoffAt: 1_000,
      },
    });
    render(<TripMap token="test-token" role="follower" />);
    await waitFor(() => expect(cache.snapshot().samples.map((sample) => sample._id)).toEqual(["allowed"]));
  });

  it("does not connect path to livePosition when GPS sharing is off", async () => {
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        expect.anything(),
        null,
        "#444444",
        [],
        false,
      );
    });
  });
});
