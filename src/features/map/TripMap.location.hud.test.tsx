import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getLogs, setEnabled } from "../../debug/debugLogger";
import TripMap from "./TripMap";
import {
  mapEaseTo,
  markerElements,
  routeVotePanelProps,
  setupQueries,
  makeJournalEvent,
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
  it("lets map drags pass through empty top HUD space", () => {
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    const statusCard = screen.getByRole("button", { name: /Traveler status/i });
    const statusHitbox = statusCard.parentElement;
    const topHud = statusHitbox?.closest(".tripcast-frame");

    expect(topHud).toHaveClass("pointer-events-none");
    expect(statusHitbox).toHaveClass("pointer-events-auto", "w-fit", "self-start");
    expect(screen.getByRole("button", { name: /Start sharing live location/i })).toHaveClass(
      "pointer-events-auto",
    );
    expect(screen.getByRole("button", { name: /Replay/i })).toHaveClass("pointer-events-auto");
  });

  it("refreshes an open story detail when journal query data changes", async () => {
    const checkpoint = {
      _id: "checkpoint-1",
      _creationTime: 1,
      title: "Original check in",
      lat: 47.61,
      lon: -122.33,
      source: "right_click" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const originalEvent = makeJournalEvent();
    setupQueries({
      checkpoints: [checkpoint],
      journalEvents: [originalEvent],
    });

    const { rerender } = render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(markerElements.find((el) => el.style.cursor === "pointer")).toBeTruthy();
    });
    const checkpointMarker = markerElements.find((el) => el.style.cursor === "pointer");
    fireEvent.click(checkpointMarker!);

    expect(await screen.findByText("Original check in")).toBeInTheDocument();
    expect(screen.getByLabelText("Original body")).toBeInTheDocument();

    setupQueries({
      checkpoints: [{ ...checkpoint, title: "Updated check in", updatedAt: 2 }],
      journalEvents: [
        makeJournalEvent({
          title: "Updated check in",
          body: "Updated body",
        }),
      ],
    });
    rerender(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(screen.getByText("Updated check in")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Updated body")).toBeInTheDocument();
  });

  it("navigates Story detail chronologically and refocuses the map", async () => {
    setEnabled(true);
    const checkpoints = [
      {
        _id: "checkpoint-old",
        _creationTime: 1,
        title: "Old story",
        lat: 47.61,
        lon: -122.31,
        source: "right_click" as const,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        _id: "checkpoint-middle",
        _creationTime: 2,
        title: "Middle story",
        lat: 47.62,
        lon: -122.32,
        source: "right_click" as const,
        createdAt: 2,
        updatedAt: 2,
      },
      {
        _id: "checkpoint-new",
        _creationTime: 3,
        title: "New story",
        lat: 47.63,
        lon: -122.33,
        source: "right_click" as const,
        createdAt: 3,
        updatedAt: 3,
      },
    ];
    setupQueries({
      checkpoints,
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
          _id: "event-middle",
          checkpointId: "checkpoint-middle",
          title: "Middle story",
          occurredAt: 2000,
          lat: 47.62,
          lon: -122.32,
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

    await waitFor(() => {
      expect(markerElements.filter((el) => el.style.cursor === "pointer")).toHaveLength(3);
    });
    fireEvent.click(markerElements.filter((el) => el.style.cursor === "pointer")[1]);

    expect(await screen.findByText("Middle story")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous story" })).toHaveAttribute("aria-disabled", "false");
    expect(screen.getByRole("button", { name: "Next story" })).toHaveAttribute("aria-disabled", "false");

    fireEvent.click(screen.getByRole("button", { name: "Next story" }));

    await waitFor(() => {
      expect(screen.getByText("New story")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(mapEaseTo).toHaveBeenLastCalledWith(
        expect.objectContaining({ center: [-122.33, 47.63] }),
      );
    });
    expect(screen.getByRole("button", { name: "Next story" })).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(screen.getByRole("button", { name: "Next story" }));

    await waitFor(() => {
      expect(getLogs().some((entry) => entry.action === "story:navigate:index-shift")).toBe(true);
      expect(getLogs().some((entry) => entry.action === "story:navigate:boundary")).toBe(true);
    });
  });

  it("keeps Funds off the Dock but closes its sheet when another Dock sheet opens", async () => {
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    expect(screen.queryByRole("button", { name: "Funds" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Funds\./ }));
    expect(await screen.findByTestId("funds-sheet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Journal" }));

    await waitFor(() => {
      expect(screen.queryByTestId("funds-sheet")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("journal-sheet")).toBeInTheDocument();
  });

  it("anchors map HUD controls away from MapLibre's stack", () => {
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    expect(screen.getByRole("button", { name: "Center map on traveler" })).toHaveClass("bottom-[var(--map-utility-bottom)]", "right-[calc(var(--safe-right)+0.75rem)]");
    expect(screen.getByRole("navigation", { name: "Map sections" }).parentElement).toHaveClass("dock-frame");
  });

  it("nests the mute pin in the cardsWrapper row alongside the Replay pill", () => {
    // Regression guard. The mute pin used to be an absolute overlay anchored to the viewport's
    // top-right corner, which collided with whatever sat there at narrow widths. The fix nests it
    // as a sibling of the Replay pill so the cardsWrapper's layout positions both at every width.
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    const muteBtn = screen.getByRole("button", { name: /mute soundtrack/i });
    const replayBtn = screen.getByRole("button", { name: "Replay" });
    expect(muteBtn.parentElement).toBe(replayBtn.parentElement);
    expect(muteBtn.closest(".tripcast-frame")).not.toBeNull();
    expect(muteBtn.closest(".tripcast-frame")).toBe(replayBtn.closest(".tripcast-frame"));
  });

  it("uses the same top HUD row structure for Followers", () => {
    setupQueries();

    render(<TripMap token="test-token" role="follower" />);

    expect(screen.getByRole("group", { name: "Traveler status" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replay" }).closest(".grid")).toHaveClass("grid-cols-[minmax(0,1fr)_auto]");
  });

  it("closes Traveler State when a Dock sheet opens", async () => {
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    fireEvent.click(screen.getByRole("button", { name: /Traveler status/ }));
    expect(await screen.findByRole("heading", { name: "Update Status" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Journal" }));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Update Status" })).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("journal-sheet")).toBeInTheDocument();
  });

  it("removes the follower add button and keeps Awards in the Dock", () => {
    setupQueries();

    render(<TripMap token="test-token" role="follower" />);

    expect(screen.getByRole("button", { name: "Journal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Missions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Votes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Awards" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
  });

  it("keeps the route vote fallback origin stable across follower rerenders", async () => {
    setupQueries({
      checkpoints: [
        {
          _id: "checkpoint-1",
          _creationTime: 1,
          title: "Last stop",
          lat: 47.61,
          lon: -122.33,
          source: "right_click",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });

    const { rerender } = render(<TripMap token="test-token" role="follower" />);

    fireEvent.click(screen.getByRole("button", { name: "Votes" }));

    await waitFor(() => {
      expect(routeVotePanelProps.length).toBeGreaterThan(0);
    });
    const firstFallbackOrigin = routeVotePanelProps.at(-1)?.fallbackOrigin;

    rerender(<TripMap token="test-token" role="follower" />);

    await waitFor(() => {
      expect(routeVotePanelProps.at(-1)?.fallbackOrigin).toBe(firstFallbackOrigin);
    });
  });
});
