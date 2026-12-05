import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getLogs, setEnabled } from "../../debug/debugLogger";
import { ThemeProvider } from "../../providers/ThemeProvider";
import TripMap from "./TripMap";
import {
  mapEaseTo,
  geolocationWatchPosition,
  fetchMock,
  mapConstructorOptions,
  mapInstances,
  setupQueries,
  getTravelerMarker,
  ThemeToggleTripMap,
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
  it("does not initialize MapLibre while map cooldown is active", () => {
    sessionStorage.setItem("tripcast.map_cooldown", String(Date.now() + 15 * 60 * 1000));
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    expect(mapConstructorOptions).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent("Map Service Unavailable");
  });

  it("switches map styles on theme change without recreating MapLibre", async () => {
    setEnabled(true);
    localStorage.setItem("tripcast.theme_mode", "meadow");
    setupQueries();

    render(
      <ThemeProvider>
        <ThemeToggleTripMap />
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(mapInstances).toHaveLength(1);
    });
    const map = mapInstances[0];

    fireEvent.click(screen.getByRole("button", { name: "Constellation theme" }));

    await waitFor(() => {
      expect(map.setStyle).toHaveBeenCalledWith(expect.stringContaining("styles/fiord"));
    });
    expect(mapConstructorOptions).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();
    expect(getLogs().some((entry) => entry.action === "map:style-switch:start")).toBe(true);
    expect(getLogs().some((entry) => entry.action === "map:style-switch:success")).toBe(true);
  });

  it("logs failed map style switches without showing the full-screen map fallback", async () => {
    setEnabled(true);
    localStorage.setItem("tripcast.theme_mode", "meadow");
    setupQueries();

    render(
      <ThemeProvider>
        <ThemeToggleTripMap />
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(mapInstances).toHaveLength(1);
    });
    const map = mapInstances[0];
    map.setStyle.mockImplementationOnce(() => {
      throw new Error("style failed");
    });

    fireEvent.click(screen.getByRole("button", { name: "Constellation theme" }));

    await waitFor(() => {
      expect(getLogs().some((entry) => entry.action === "map:style-switch:error")).toBe(true);
    });
    expect(mapConstructorOptions).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();
    expect(screen.queryByText("The map could not load.")).not.toBeInTheDocument();
  });

  it("trips the circuit breaker on 403 or 429 map errors", async () => {
    localStorage.setItem("tripcast.debug.enabled", "true");
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    const map = mapInstances[0];

    act(() => {
      map.handlers.error?.({
        error: {
          status: 429,
          url: "https://tripcast-site.example.test/map/tile/planet/20260520_001001_pt/9/276/167.pbf",
          message: "Too many requests",
        },
      });
    });

    await waitFor(() => {
      expect(sessionStorage.getItem("tripcast.map_cooldown")).not.toBeNull();
      expect(screen.getByRole("alert")).toHaveTextContent("Map Service Unavailable");
    });
    await waitFor(() => {
      expect(map.dragPan.disable).toHaveBeenCalled();
      expect(map.scrollZoom.disable).toHaveBeenCalled();
      expect(map.doubleClickZoom.disable).toHaveBeenCalled();
    });
    expect(map.remove).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:cooldown:triggered");
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:degraded-mode:enter");
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:resource-failure:sample");
  });

  it("lets travelers place a pin on the visible cached map during cooldown", async () => {
    setupQueries();
    render(<TripMap token="test-token" role="traveler" />);
    const map = mapInstances[0];

    act(() => {
      map.handlers.error?.({
        error: {
          status: 429,
          url: "https://tripcast-site.example.test/map/tile/planet/20260520_001001_pt/9/276/167.pbf",
        },
      });
    });

    await waitFor(() => {
      expect(map.dragPan.disable).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /check in/i }));

    act(() => {
      map.handlers.click?.({
        point: { x: 10, y: 20 },
        lngLat: { lat: 47.62, lng: -122.34 },
        originalEvent: {},
      });
    });

    expect(await screen.findByTestId("checkpoint-sheet")).toBeInTheDocument();
  });

  it("automatically fills out the story form with current GPS location if available", async () => {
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

    // Wait for GPS fix
    await waitFor(() => {
      expect(getTravelerMarker()).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /check in/i }));

    // Should immediately show the sheet without needing a map click
    expect(await screen.findByTestId("checkpoint-sheet")).toBeInTheDocument();

    // Verify map centered on the location
    // Note: focusCoordinate uses querySelector("[data-role='add-checkpoint-sheet']")
    // and falls back to measuring the band if it's missing or hasn't updated its visibility.
    // In this test, we need to provide a mock element for the sheet since the mock component
    // won't be easily measurable by focusCoordinate's logic.
    const mockSheet = document.createElement("div");
    mockSheet.setAttribute("data-role", "add-checkpoint-sheet");
    // Mock getBoundingClientRect for the sheet so focusCoordinate can measure it
    mockSheet.getBoundingClientRect = () => ({
      top: 500,
      left: 0,
      width: 800,
      height: 300,
      bottom: 800,
      right: 800,
      x: 0,
      y: 500,
      toJSON: () => {},
    });
    document.body.appendChild(mockSheet);

    try {
      await waitFor(() => {
        expect(mapEaseTo).toHaveBeenCalledWith(
          expect.objectContaining({ center: [-122.34, 47.62] }),
        );
      });
    } finally {
      document.body.removeChild(mockSheet);
    }
  });

  it("does not show a map retry button to followers", async () => {
    setupQueries();
    render(<TripMap token="test-token" role="follower" />);
    const map = mapInstances[0];

    act(() => {
      map.handlers.error?.({
        error: {
          status: 429,
          url: "https://tripcast-site.example.test/map/tile/planet/20260520_001001_pt/9/276/167.pbf",
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText("Map Service Unavailable")).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("resets map cooldown strikes after a successful traveler retry", async () => {
    localStorage.setItem("tripcast.debug.enabled", "true");
    setupQueries();
    render(<TripMap token="test-token" role="traveler" />);
    const map = mapInstances[0];

    act(() => {
      map.handlers.error?.({
        error: {
          status: 429,
          url: "https://tripcast-site.example.test/map/tile/planet/20260520_001001_pt/9/276/167.pbf",
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(screen.queryByText("Map Service Unavailable")).not.toBeInTheDocument();
      expect(sessionStorage.getItem("tripcast.map_cooldown")).toBeNull();
    });
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:cooldown:retry-start");
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:cooldown:retry-success");

    act(() => {
      map.handlers.error?.({
        error: {
          status: 429,
          url: "https://tripcast-site.example.test/map/tile/planet/20260520_001001_pt/9/276/167.pbf",
        },
      });
    });

    await waitFor(() => {
      const cooldown = JSON.parse(sessionStorage.getItem("tripcast.map_cooldown") ?? "{}");
      expect(cooldown.strikes).toBe(1);
      expect(cooldown.backoffMs).toBe(60_000);
    });
  });

  it("keeps map cooldown protective after a failed traveler retry", async () => {
    localStorage.setItem("tripcast.debug.enabled", "true");
    fetchMock.mockResolvedValue(new Response("still down", { status: 503 }));
    setupQueries();
    render(<TripMap token="test-token" role="traveler" />);
    const map = mapInstances[0];

    act(() => {
      map.handlers.error?.({
        error: {
          status: 429,
          url: "https://tripcast-site.example.test/map/tile/planet/20260520_001001_pt/9/276/167.pbf",
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      const cooldown = JSON.parse(sessionStorage.getItem("tripcast.map_cooldown") ?? "{}");
      expect(cooldown.strikes).toBe(2);
      expect(cooldown.backoffMs).toBe(5 * 60_000);
      expect(screen.getByText("Map Service Unavailable")).toBeInTheDocument();
    });
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:cooldown:retry-start");
    expect(localStorage.getItem("tripcast.debug.logs")).toContain("map:cooldown:retry-failed");
  });
});
