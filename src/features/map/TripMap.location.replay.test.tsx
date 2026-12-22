import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { tripcastApi } from "../../convex/tripcastApi";
import { getLogs, setEnabled } from "../../debug/debugLogger";
import TripMap from "./TripMap";
import { useTripPath } from "./useTripPath";
import { dropLiveTrailCacheRuntimeForTests, getLiveTrailCache } from "./liveTrailCache";
import {
  mapEaseTo,
  deleteBreadcrumb,
  convexQuery,
  setupQueries,
  makeJournalEvent,
  mockReplayQueries,
  startReplay,
  pauseReplayAtStart,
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

describe("TripMap location marker", () => {
  it("runs Trip Replay with playhead clipping, shuttle logging, and Close", async () => {
    setEnabled(true);
    setupQueries({
      checkpoints: [
        {
          _id: "checkpoint-old",
          _creationTime: 1,
          title: "Old story",
          lat: 47.61,
          lon: -122.31,
          source: "right_click",
          createdAt: 1000,
          updatedAt: 1000,
        },
        {
          _id: "checkpoint-new",
          _creationTime: 2,
          title: "New story",
          lat: 47.63,
          lon: -122.33,
          source: "right_click",
          createdAt: 3000,
          updatedAt: 3000,
        },
      ],
      journalEvents: [
        makeJournalEvent({
          _id: "event-new",
          checkpointId: "checkpoint-new",
          title: "New story",
          occurredAt: 3000,
          lat: 47.63,
          lon: -122.33,
        }),
        makeJournalEvent({
          _id: "event-old",
          checkpointId: "checkpoint-old",
          title: "Old story",
          occurredAt: 1000,
          lat: 47.61,
          lon: -122.31,
        }),
      ],
    });

    render(<TripMap token="test-token" role="traveler" />);
    mockReplayQueries({
      stories: [
        makeJournalEvent({ _id: "event-old", checkpointId: "checkpoint-old", title: "Old story", occurredAt: 1000, lat: 47.61, lon: -122.31 }),
        makeJournalEvent({ _id: "event-new", checkpointId: "checkpoint-new", title: "New story", occurredAt: 3000, lat: 47.63, lon: -122.33 }),
      ],
    });

    const easesBeforeReplay = mapEaseTo.mock.calls.length;
    const replayHud = await startReplay();
    expect(replayHud).toBeInTheDocument();
    expect(replayHud).toHaveClass("bottom-[88px]");
    await waitFor(() => {
      // No more look-ahead: trail reveals point-by-point (1000) as the replay
      // progresses, so the focus marker and the path end stay in sync.
      expect(vi.mocked(useTripPath).mock.calls.some((call) => call[4] === 1000)).toBe(true);
      // The first camera move, not the latest: playback moves on to the next pin by itself.
      expect(mapEaseTo.mock.calls[easesBeforeReplay]?.[0]).toEqual(
        expect.objectContaining({ center: [-122.31, 47.61] }),
      );
    });

    const queryCallsBeforeSettings = convexQuery.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /open replay settings/i }));
    expect(screen.getByRole("button", { name: /play replay/i })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /Speed/ }));
    const speedOption = await screen.findByRole("button", { name: "10x" });
    fireEvent.click(speedOption);

    await waitFor(() => {
      expect(getLogs().some((entry) => entry.action === "replay:speed-shift")).toBe(true);
      expect(getLogs().some((entry) => entry.action === "replay:coordinate-snap")).toBe(true);
      expect(screen.getByRole("button", { name: "Restart Replay" })).toBeInTheDocument();
    });
    expect(convexQuery).toHaveBeenCalledTimes(queryCallsBeforeSettings);
    fireEvent.click(screen.getByRole("button", { name: "Restart Replay" }));
    expect(await screen.findByRole("button", { name: /pause replay/i })).toBeInTheDocument();
    expect(convexQuery).toHaveBeenCalledTimes(queryCallsBeforeSettings);

    const callsBeforeClose = mapEaseTo.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /close trip replay/i }));

    await waitFor(() => {
      expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument();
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
      expect(mapEaseTo).toHaveBeenCalledTimes(callsBeforeClose);
      expect(getLogs().some((entry) => entry.action === "replay:close")).toBe(true);
    });
  });

  it("excludes pre-cutoff pins from Traveler replay so it matches the Follower content cutoff", async () => {
    setEnabled(true);
    setupQueries({
      travelerPreferences: {
        travelerTimeZone: "UTC",
        followerContentCutoffEnabled: true,
        followerContentCutoffAt: 2000,
      },
      journalEvents: [
        makeJournalEvent({
          _id: "event-old",
          checkpointId: "checkpoint-old",
          title: "Hidden story",
          occurredAt: 1000, // before the cutoff — must not be replayed
          lat: 47.5,
          lon: -122.5,
        }),
        makeJournalEvent({
          _id: "event-mid",
          checkpointId: "checkpoint-mid",
          title: "First visible story",
          occurredAt: 3000,
          lat: 47.6,
          lon: -122.6,
        }),
        makeJournalEvent({
          _id: "event-new",
          checkpointId: "checkpoint-new",
          title: "Second visible story",
          occurredAt: 4000,
          lat: 47.7,
          lon: -122.7,
        }),
      ],
    });
    mockReplayQueries({
      stories: [
        makeJournalEvent({ _id: "event-old", occurredAt: 1000, lat: 47.5, lon: -122.5 }),
        makeJournalEvent({ _id: "event-mid", occurredAt: 3000, lat: 47.6, lon: -122.6 }),
        makeJournalEvent({ _id: "event-new", occurredAt: 4000, lat: 47.7, lon: -122.7 }),
      ],
    });

    render(<TripMap token="test-token" role="traveler" />);

    await startReplay();

    // The replay trail fetch carries the Traveler's cutoff so the server filters
    // breadcrumbs the same way the map does.
    await waitFor(() => {
      expect(convexQuery).toHaveBeenCalledWith(
        tripcastApi.liveTrail.listReplayLiveTrailSamples,
        expect.objectContaining({ token: "test-token", startAt: 2000, direction: "asc" }),
      );
    });

    // Replay starts at the first visible pin, never the cutoff-hidden one.
    await waitFor(() => {
      expect(mapEaseTo).toHaveBeenCalledWith(
        expect.objectContaining({ center: [-122.6, 47.6] }),
      );
    });
    expect(mapEaseTo).not.toHaveBeenCalledWith(
      expect.objectContaining({ center: [-122.5, 47.5] }),
    );
  });

  it("starts finale Replay without opening the source menu and stops when the finale ends", async () => {
    const stories = [
      makeJournalEvent({ _id: "finale-1", occurredAt: 1000, lat: 47.61, lon: -122.31 }),
      makeJournalEvent({ _id: "finale-2", occurredAt: 2000, lat: 47.62, lon: -122.32 }),
    ];
    setupQueries({ journalEvents: stories });
    mockReplayQueries({ stories });
    const { rerender } = render(<TripMap token="test-token" role="traveler" finaleReplayActive />);

    expect(await screen.findByRole("group", { name: "Trip Replay" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Start Trip Replay")).not.toBeInTheDocument();

    rerender(<TripMap token="test-token" role="traveler" finaleReplayActive={false} />);
    await waitFor(() => expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument());
  });

  it("keeps recent breadcrumbs on normal map load and switches to replay snapshot after Replay starts", async () => {
    localStorage.setItem("tripcast.showTripPath", "true");
    setupQueries({
      liveTrailStatus: {
        enabled: true,
        visibleToFollowers: true,
      },
      latestLiveTrailSample: { _id: "recent-1", lat: 47.615, lon: -122.335, sampledAt: 500 },
    });
    const replaySamples = [
      { _id: "older-1", lat: 47.601, lon: -122.301, sampledAt: 100 },
      { _id: "older-2", lat: 47.602, lon: -122.302, sampledAt: 60_100 },
      { _id: "recent-1", lat: 47.615, lon: -122.335, sampledAt: 120_100 },
    ];
    mockReplayQueries({ breadcrumbs: replaySamples });

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        true,
        null,
        "#444444",
        [{ _id: "recent-1", lat: 47.615, lon: -122.335, sampledAt: 500 }],
        true,
      );
    });
    expect(convexQuery).not.toHaveBeenCalled();

    await startReplay();

    await waitFor(() => {
      expect(convexQuery).toHaveBeenCalledWith(
        tripcastApi.liveTrail.listReplayLiveTrailSamples,
        expect.objectContaining({
          token: "test-token",
          startAt: undefined,
          direction: "asc",
          paginationOpts: expect.objectContaining({ cursor: null, numItems: 64 }),
        }),
      );
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        null,
        true,
        expect.any(Number),
        "#444444",
        replaySamples,
        true,
      );
    });
  });

  it("updates the rendered path when progressive Replay loads a second breadcrumb page", async () => {
    const replaySamples = Array.from({ length: 70 }, (_, index) => ({
      _id: `page-sample-${index + 1}`,
      lat: 47.6 + index / 10_000,
      lon: -122.3 - index / 10_000,
      sampledAt: 1_000 + index * 5_000,
    }));
    mockReplayQueries({ breadcrumbs: replaySamples, breadcrumbPageSize: 51 });

    render(<TripMap token="test-token" role="traveler" />);
    await startReplay();

    await waitFor(() => {
      expect(convexQuery).toHaveBeenCalledWith(
        tripcastApi.liveTrail.listReplayLiveTrailSamples,
        expect.objectContaining({
          paginationOpts: expect.objectContaining({ cursor: "51" }),
        }),
      );
      expect(vi.mocked(useTripPath).mock.calls.some((call) =>
        Array.isArray(call[6]) && call[6].length === replaySamples.length
      )).toBe(true);
    });
  });

  it("keeps the downloaded Replay trail after manual close and restores it after remount without history traffic", async () => {
    setupQueries();
    const replaySamples = [
      { _id: "persist-1", lat: 47.601, lon: -122.301, sampledAt: 1_000 },
      { _id: "persist-2", lat: 47.602, lon: -122.302, sampledAt: 7_000 },
    ];
    mockReplayQueries({ breadcrumbs: replaySamples });
    const rendered = render(<TripMap token="test-token" role="traveler" />);
    await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /close trip replay/i }));

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(), expect.anything(), null, expect.anything(), null, "#444444", replaySamples, true,
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 180));
    rendered.unmount();
    dropLiveTrailCacheRuntimeForTests("test-token", "traveler");
    convexQuery.mockClear();
    setupQueries({ latestLiveTrailSample: null });
    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(useTripPath).toHaveBeenLastCalledWith(
        expect.anything(), expect.anything(), null, expect.anything(), null, "#444444", replaySamples, true,
      );
    });
    expect(convexQuery).not.toHaveBeenCalledWith(
      tripcastApi.liveTrail.listReplayLiveTrailSamples,
      expect.anything(),
    );
  });

  it("accumulates latest samples in cache without starting Replay history queries", async () => {
    const first = { _id: "latest-1", lat: 47.61, lon: -122.31, sampledAt: 1_000 };
    const second = { _id: "latest-2", lat: 47.62, lon: -122.32, sampledAt: 2_000 };
    setupQueries({ latestLiveTrailSample: first });
    const rendered = render(<TripMap token="test-token" role="traveler" />);
    await waitFor(() => expect(vi.mocked(useTripPath).mock.calls.some((call) =>
      Array.isArray(call[6]) && call[6].some((row) => (row as { _id?: string })._id === first._id)
    )).toBe(true));

    setupQueries({ latestLiveTrailSample: second });
    rendered.rerender(<TripMap token="test-token" role="traveler" />);
    await waitFor(() => expect(useTripPath).toHaveBeenLastCalledWith(
      expect.anything(), expect.anything(), null, expect.anything(), null, "#444444", [first, second], true,
    ));
    expect(convexQuery).not.toHaveBeenCalledWith(
      tripcastApi.liveTrail.listReplayLiveTrailSamples,
      expect.anything(),
    );
  });

  it("removes a successfully deleted Replay breadcrumb from the persistent cache", async () => {
    setupQueries();
    const breadcrumbs = [
      { _id: "delete-1", lat: 47.61, lon: -122.31, sampledAt: 1_000 },
      { _id: "delete-2", lat: 47.62, lon: -122.32, sampledAt: 7_000 },
    ];
    mockReplayQueries({ breadcrumbs });
    render(<TripMap token="test-token" role="traveler" />);
    await startReplay();
    pauseReplayAtStart();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);

    await waitFor(() => expect(deleteBreadcrumb).toHaveBeenCalledWith({
      token: "test-token",
      sampleIds: ["delete-1"],
    }));
    await waitFor(() => expect(
      getLiveTrailCache("test-token", "traveler").snapshot().samples.map((sample) => sample._id),
    ).toEqual(["delete-2"]));
  });

  it("rolls Replay state back and leaves the persistent cache unchanged when deletion throws", async () => {
    setupQueries();
    deleteBreadcrumb.mockRejectedValueOnce(new Error("offline"));
    const breadcrumbs = [
      { _id: "rollback-1", lat: 47.61, lon: -122.31, sampledAt: 1_000 },
      { _id: "rollback-2", lat: 47.62, lon: -122.32, sampledAt: 7_000 },
    ];
    mockReplayQueries({ breadcrumbs });
    render(<TripMap token="test-token" role="traveler" />);
    await startReplay();
    pauseReplayAtStart();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);

    await waitFor(() => expect(deleteBreadcrumb).toHaveBeenCalled());
    await waitFor(() => expect(useTripPath).toHaveBeenLastCalledWith(
      expect.anything(), expect.anything(), null, expect.anything(), expect.any(Number), "#444444", breadcrumbs, true,
    ));
    expect(getLiveTrailCache("test-token", "traveler").snapshot().samples.map((sample) => sample._id)).toEqual([
      "rollback-1", "rollback-2",
    ]);
  });

  it("shows the story card of the checkpoint Replay stands on", async () => {
    setupQueries();
    mockReplayQueries({
      stories: [
        makeJournalEvent({ _id: "event-old", checkpointId: "checkpoint-old", title: "Old story", body: "Old note", occurredAt: 1000, lat: 47.61, lon: -122.31 }),
        makeJournalEvent({ _id: "event-new", checkpointId: "checkpoint-new", title: "New story", body: "New note", occurredAt: 3000, lat: 47.63, lon: -122.33 }),
      ],
    });
    render(<TripMap token="test-token" role="traveler" />);
    await startReplay();
    pauseReplayAtStart();

    await waitFor(() => {
      const card = document.querySelector("[data-replay-poi]");
      expect(card).toHaveTextContent("Old story");
      expect(card).toHaveTextContent("Old note");
    });
  });
});
