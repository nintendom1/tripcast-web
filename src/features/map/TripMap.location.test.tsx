import React from "react";
import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as convexReact from "convex/react";

import { tripcastApi, type JournalEvent, type MysteryMissionFeedItem } from "../../convex/tripcastApi";
import { clearLogs, getLogs, setEnabled, setPreset } from "../../debug/debugLogger";
import { ThemeProvider, useTheme } from "../../providers/ThemeProvider";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import type { TripContextValue } from "../trips/tripTypes";
import type { CurrentTrip } from "../../convex/tripcastApi";
import { reportLiveSharingStopped, setNativePublishingTags } from "../../native/nativePublishingSignal";
import { writePublishingIdentity } from "../../native/useNativePublishingConfig";
import TripMap from "./TripMap";
import { LivePublishingBridge } from "../../native/LivePublishingBridge";
import { useTripPath } from "./useTripPath";
import { setFixOverlayEnabled } from "../../lib/fixOverlayToggle";
import { dropLiveTrailCacheRuntimeForTests, getLiveTrailCache, resetLiveTrailCachesForTests } from "./liveTrailCache";

const mapEaseTo = vi.fn();
const mapFitBounds = vi.fn();
const markerElements: HTMLElement[] = [];
const geolocationWatchPosition = vi.fn();
const geolocationClearWatch = vi.fn();
const geolocationGetCurrentPosition = vi.fn();
const updateTravelerLocation = vi.fn();
const stopTravelerLocationSharing = vi.fn();
const setLiveTrailEnabled = vi.fn();
const setLiveTrailVisibility = vi.fn();
const recordLiveTrailSample = vi.fn();
const deleteRecentLiveTrail = vi.fn();
const deleteBreadcrumb = vi.fn();
const setTripLifecycle = vi.fn();
const fetchMock = vi.fn();
const convexMocks = vi.hoisted(() => ({
  query: vi.fn(),
}));
const convexQuery = convexMocks.query;
const nativeLocationMocks = vi.hoisted(() => ({
  isNativeLocationAvailable: vi.fn(() => false),
  isAdaptiveLocationAvailable: vi.fn(() => false),
  openNativeLocationSettings: vi.fn(),
  stopNativeLocationTracking: vi.fn(() => Promise.resolve()),
  configureNativeLocationPublishing: vi.fn(() => Promise.resolve()),
  getNativeLocalTrailSnapshot: vi.fn(() => Promise.resolve({ queueRevision: 0, points: [] })),
  foregroundNativeLocationTracking: vi.fn(),
  retryNativeLocationTracking: vi.fn(() => Promise.resolve()),
  startNativeLocationWatch: vi.fn(
    (_onFix: (fix: { lat: number; lon: number; accuracy?: number }) => void, _onError: (error: unknown) => void) =>
      vi.fn(),
  ),
}));
let mapStyleLoaded = true;
const mapConstructorOptions: unknown[] = [];
const mapInstances: Array<{
  handlers: Record<string, (event: any) => void>;
  remove: ReturnType<typeof vi.fn>;
  setStyle: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  dragPan: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  scrollZoom: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  boxZoom: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  dragRotate: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  keyboard: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  doubleClickZoom: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  touchZoomRotate: { enable: ReturnType<typeof vi.fn>; disable: ReturnType<typeof vi.fn> };
  addSource: ReturnType<typeof vi.fn>;
  addLayer: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
}> = [];
const routeVotePanelProps: Array<{
  fallbackOrigin: { lat: number; lon: number } | null;
}> = [];
let lastCheckpointSheetProps: any = null;

vi.mock("convex/react", () => ({
  useConvex: vi.fn(() => ({ query: convexMocks.query })),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
  // Paged pins are only read with a trip id (multi-trip Traveler); these tests check pins through listCheckpointMapPins.
  usePaginatedQuery: vi.fn(() => ({ results: [], status: "Exhausted", isLoading: false, loadMore: vi.fn() })),
}));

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

vi.mock("../../native/locationWatcher", () => ({
  isAdaptiveLocationAvailable: nativeLocationMocks.isAdaptiveLocationAvailable,
  isNativeLocationAvailable: nativeLocationMocks.isNativeLocationAvailable,
  isAdaptiveNativeTrackingActive: () => false,
  openNativeLocationSettings: nativeLocationMocks.openNativeLocationSettings,
  startNativeLocationWatch: nativeLocationMocks.startNativeLocationWatch,
  stopNativeLocationTracking: nativeLocationMocks.stopNativeLocationTracking,
  configureNativeLocationPublishing: nativeLocationMocks.configureNativeLocationPublishing,
  getNativeLocalTrailSnapshot: nativeLocationMocks.getNativeLocalTrailSnapshot,
  getNativeMysteryNarrationPlaybackState: () => Promise.resolve(null),
  foregroundNativeLocationTracking: nativeLocationMocks.foregroundNativeLocationTracking,
  retryNativeLocationTracking: nativeLocationMocks.retryNativeLocationTracking,
}));

vi.mock("maplibre-gl", () => {
  class MockMap {
    handlers: Record<string, (event: any) => void> = {};
    remove = vi.fn();
    dragPan = { enable: vi.fn(), disable: vi.fn() };
    scrollZoom = { enable: vi.fn(), disable: vi.fn() };
    boxZoom = { enable: vi.fn(), disable: vi.fn() };
    dragRotate = { enable: vi.fn(), disable: vi.fn() };
    keyboard = { enable: vi.fn(), disable: vi.fn() };
    doubleClickZoom = { enable: vi.fn(), disable: vi.fn() };
    touchZoomRotate = { enable: vi.fn(), disable: vi.fn() };

    constructor(options?: unknown) {
      mapConstructorOptions.push(options);
      mapInstances.push(this);
    }

    addControl = vi.fn();
    addSource = vi.fn();
    addLayer = vi.fn();
    setStyle = vi.fn(() => this);
    fitBounds = mapFitBounds;
    on = vi.fn((event: string, handler: (event: any) => void) => {
      this.handlers[event] = handler;
      return this;
    });
    off = vi.fn((event: string) => {
      delete this.handlers[event];
      return this;
    });
    once = vi.fn((event: string, handler: (event: any) => void) => {
      this.handlers[event] = handler;
      return this;
    });
    getLayer = vi.fn(() => false);
    removeLayer = vi.fn();
    getSource = vi.fn(() => false);
    removeSource = vi.fn();
    isStyleLoaded = vi.fn(() => mapStyleLoaded);
    getZoom = vi.fn(() => 12);
    project = vi.fn(() => ({ x: 120, y: 160 }));
    queryRenderedFeatures = vi.fn(() => []);
    getContainer = vi.fn(() => ({
      clientWidth: 800,
      clientHeight: 600,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    }));
    easeTo = mapEaseTo;
    jumpTo = vi.fn();
  }

  class MockMarker {
    private element: HTMLElement;

    constructor(options?: { element?: HTMLElement }) {
      this.element = options?.element ?? document.createElement("div");
      markerElements.push(this.element);
    }

    setLngLat = vi.fn(() => this);
    setPopup = vi.fn(() => this);
    addTo = vi.fn(() => this);
    remove = vi.fn();
    getElement = () => this.element;
  }

  class MockPopup {
    setDOMContent = vi.fn(() => this);
  }

  class MockNavigationControl {
    constructor() {}
  }

  return {
    default: {
      Map: MockMap,
      Marker: MockMarker,
      Popup: MockPopup,
      NavigationControl: MockNavigationControl,
    },
    Marker: MockMarker,
  };
});

vi.mock("./AddCheckpointSheet", () => ({
  default: (props: any) => {
    lastCheckpointSheetProps = props;
    return props.selectedCoordinate ? <div data-testid="checkpoint-sheet" /> : null;
  },
}));

vi.mock("./RouteVoteMapOverlay", () => ({
  default: () => null,
}));

vi.mock("./MissionMarkers", () => ({
  default: () => null,
}));

vi.mock("../routevote/RouteVoteButton", () => ({
  default: ({ onClick }: { onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      Votes
    </button>
  ),
}));

vi.mock("../routevote/RouteVotePanel", () => ({
  default: (props: {
    fallbackOrigin: { lat: number; lon: number } | null;
    onRequestFitMap: (bounds: [[number, number], [number, number]] | null) => void;
  }) => {
    routeVotePanelProps.push({ fallbackOrigin: props.fallbackOrigin });
    return (
      <div data-role="route-votes-sheet" data-testid="route-vote-panel">
        <button
          type="button"
          onClick={() => props.onRequestFitMap([[-122.36, 47.6], [-122.3, 47.64]])}
        >
          Fit vote map
        </button>
      </div>
    );
  },
}));

vi.mock("../journal/JournalSheet", () => ({
  default: () => <div data-testid="journal-sheet" />,
}));

vi.mock("../travelfunds/TravelFundsSheet", () => ({
  default: () => <div data-testid="funds-sheet" />,
}));

function setupQueries({
  checkpoints = [],
  journalEvents = [],
  travelerLocation = null,
  mysteryPins = [],
  mysteryPinsLoading = false,
  allowFollowersTripPath = false,
  followerPreferences,
  travelerPreferences = { travelerTimeZone: "UTC" },
  liveTrailStatus = {
    enabled: false,
    visibleToFollowers: false,
  },
  latestLiveTrailSample = null,
}: {
  checkpoints?: Array<{
    _id: string;
    _creationTime: number;
    title: string;
    lat: number;
    lon: number;
    source: "right_click";
    createdAt: number;
    updatedAt: number;
  }>;
  journalEvents?: JournalEvent[];
  travelerLocation?: { lat: number; lon: number; accuracy?: number; isSharing: true } | null;
  mysteryPins?: MysteryMissionFeedItem[];
  mysteryPinsLoading?: boolean;
  allowFollowersTripPath?: boolean;
  followerPreferences?: {
    visible: boolean;
    allowFollowersTripPath?: boolean;
    liveTrailVisibleToFollowers: boolean;
    followerContentCutoffAt?: number;
  } | null;
  travelerPreferences?: {
    travelerTimeZone?: string;
    followerContentCutoffEnabled?: boolean;
    followerContentCutoffAt?: number;
    movementDetectionEnabled?: boolean;
    movementWalkingLabel?: string;
    movementWalkingEmoji?: string;
    movementRunningLabel?: string;
    movementRunningEmoji?: string;
    movementCyclingLabel?: string;
    movementCyclingEmoji?: string;
    movementVehicleLabel?: string;
    movementVehicleEmoji?: string;
  };
  liveTrailStatus?: {
    enabled: boolean;
    visibleToFollowers: boolean;
  };
  latestLiveTrailSample?: {
    _id: string;
    lat: number;
    lon: number;
    sampledAt: number;
    accuracy?: number;
  } | null;
} = {}) {
  (vi.mocked(convexReact.useQuery) as any).mockImplementation((query: unknown, args: unknown) => {
    if (query === tripcastApi.checkpoints.listCheckpointMapPins) return checkpoints;
    if (query === tripcastApi.travelerLocations.getTravelerLocation) {
      return travelerLocation;
    }
    if (query === tripcastApi.liveTrail.travelerGetLiveTrailStatus) {
      return liveTrailStatus;
    }
    if (query === tripcastApi.liveTrail.getLatestLiveTrailSample) {
      return latestLiveTrailSample;
    }
    if (query === tripcastApi.travelerPreferences.followerGetPreferences) {
      return followerPreferences === null
        ? undefined
        : (followerPreferences ?? { visible: true, allowFollowersTripPath, liveTrailVisibleToFollowers: true });
    }
    if (query === tripcastApi.travelerState.travelerGetState) {
      return { state: null, visibility: null };
    }
    if (query === tripcastApi.travelerAutoState.travelerGetAutoState) return null;
    if (query === tripcastApi.travelerPreferences.travelerGetPreferences) {
      return travelerPreferences;
    }
    if (query === tripcastApi.journalEvents.listJournalEvents) {
      return args === "skip" ? undefined : journalEvents;
    }
    if (query === tripcastApi.journalEvents.getJournalUnreadCount) {
      return journalEvents.filter((event) => event.narrativeLevel === "narrative").length;
    }
    if (query === tripcastApi.mysteryMissions.listMysteryMissionMapPins) {
      if (mysteryPinsLoading) return undefined;
      return { rows: mysteryPins };
    }
    if (query === tripcastApi.routeVotes.travelerListRouteVotes) return [];
    if (query === tripcastApi.travelFunds.travelerGetConfig) {
      return {
        enabled: true,
        featureEnabled: true,
        startingBudgetUsd: 100,
        remainingUsd: 75,
        spentUsd: 25,
        budgetLabel: undefined,
      };
    }
    if (query === tripcastApi.travelFunds.followerGetFundsSummary) {
      return {
        enabled: true,
        featureEnabled: true,
        remainingUsd: 75,
        spentUsd: 25,
        budgetLabel: undefined,
      };
    }
    return null;
  });
  const previousQueryImplementation = convexQuery.getMockImplementation();
  convexQuery.mockImplementation(async (query: unknown, args: { checkpointId?: string }) => {
    if (query === tripcastApi.journalEvents.getStoryEventByCheckpoint) {
      return journalEvents.find((event) => event.checkpointId === args.checkpointId) ?? null;
    }
    return previousQueryImplementation
      ? previousQueryImplementation(query, args)
      : null;
  });
}

function getTravelerMarker() {
  return markerElements
    .filter((el) => el.className.includes("traveler-location-marker"))
    .at(-1);
}

function makeJournalEvent(overrides: Partial<JournalEvent> = {}): JournalEvent {
  return {
    _id: "event-1",
    _creationTime: 1,
    type: "story",
    narrativeLevel: "activity",
    occurredAt: Date.UTC(2026, 4, 16, 14, 32),
    createdAt: 1,
    title: "Original check in",
    body: "Original body",
    checkpointId: "checkpoint-1",
    lat: 47.61,
    lon: -122.33,
    ...overrides,
  };
}

function mockReplayQueries({
  breadcrumbs = [],
  stories = [],
  breadcrumbPageSize,
}: {
  breadcrumbs?: Array<{ _id: string; lat: number; lon: number; sampledAt: number; accuracy?: number }>;
  stories?: JournalEvent[];
  breadcrumbPageSize?: number;
}) {
  convexQuery.mockImplementation((query: unknown, args: {
    startAt?: number;
    endAt?: number;
    direction?: "asc" | "desc";
    paginationOpts?: { cursor?: string | null };
  }) => {
    if (query === tripcastApi.replayRoutes.manifest) return Promise.resolve({ revision: 0, ready: false, enabled: false, visible: true, cutoff: null, authorization: "test", ended: false });
    const startAt = args?.startAt ?? Number.NEGATIVE_INFINITY;
    const endAt = args?.endAt ?? Number.POSITIVE_INFINITY;
    const direction = args?.direction ?? "asc";
    if (query === tripcastApi.liveTrail.listReplayLiveTrailSamples) {
      const matching = breadcrumbs
        .filter((sample) => sample.sampledAt >= startAt && sample.sampledAt <= endAt)
        .sort((a, b) => direction === "asc" ? a.sampledAt - b.sampledAt : b.sampledAt - a.sampledAt);
      const offset = breadcrumbPageSize === undefined ? 0 : Number(args.paginationOpts?.cursor ?? 0);
      const page = breadcrumbPageSize === undefined ? matching : matching.slice(offset, offset + breadcrumbPageSize);
      const nextOffset = offset + page.length;
      const hasMore = nextOffset < matching.length;
      return Promise.resolve({
        page,
        hasMore,
        reachedTrueEnd: !hasMore,
        continueCursor: hasMore ? String(nextOffset) : "done",
        effectiveStartAt: Number.isFinite(startAt) ? startAt : null,
        effectiveEndAt: Number.isFinite(endAt) ? endAt : null,
        scanBoundaryAt: page.at(-1)?.sampledAt ?? (direction === "asc" ? endAt : startAt),
      });
    }
    if (query === tripcastApi.journalEvents.listReplayStoryEvents) {
      const page = stories
        .filter((event) => event.occurredAt >= startAt && event.occurredAt <= endAt)
        .sort((a, b) => direction === "asc" ? a.occurredAt - b.occurredAt : b.occurredAt - a.occurredAt);
      return Promise.resolve({
        page,
        hasMore: false,
        reachedTrueEnd: true,
        continueCursor: "done",
        effectiveStartAt: Number.isFinite(startAt) ? startAt : null,
        effectiveEndAt: Number.isFinite(endAt) ? endAt : null,
        scanBoundaryAt: page.at(-1)?.occurredAt ?? (direction === "asc" ? endAt : startAt),
      });
    }
    if (query === tripcastApi.journalEvents.resolveReplayResumeTarget) return Promise.resolve(null);
    return Promise.resolve(null);
  });
}

async function startReplay(sourceName = "Start from beginning") {
  await userEvent.click(screen.getByRole("button", { name: "Replay" }));
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(sourceName, "i") }));
  return screen.findByRole("group", { name: "Trip Replay" });
}

function makeMysteryMission(overrides: Partial<MysteryMissionFeedItem> = {}): MysteryMissionFeedItem {
  return {
    kind: "mystery_mission",
    _id: "mystery-1",
    mysteryMissionId: "mystery-1",
    state: "signal",
    lat: 47.65,
    lon: -122.35,
    mysteryText: "Follow the signal",
    spawnRadiusMiles: 0.5,
    resolveRadiusMeters: 75,
    priority: 1,
    ...overrides,
  };
}

function ThemeToggleTripMap() {
  const { setMode } = useTheme();
  return (
    <>
      <button type="button" onClick={() => setMode("constellation")}>
        Constellation theme
      </button>
      <TripMap token="test-token" role="traveler" />
    </>
  );
}

// TripMap reads the trip context; tests seed it here (inert multi-trip-disabled defaults unless a test sets fields).
let tripContextValue: Partial<TripContextValue> = {};
function TripContextWrapper({ children }: { children: React.ReactNode }) {
  return <TripContextTestProvider value={tripContextValue}>{children}</TripContextTestProvider>;
}
function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: TripContextWrapper });
}

beforeEach(async () => {
  tripContextValue = {};
  await resetLiveTrailCachesForTests();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  clearLogs();
  markerElements.length = 0;
  mapConstructorOptions.length = 0;
  mapInstances.length = 0;
  routeVotePanelProps.length = 0;
  lastCheckpointSheetProps = null;
  mapStyleLoaded = true;
  mapFitBounds.mockClear();
  updateTravelerLocation.mockResolvedValue(null);
  stopTravelerLocationSharing.mockResolvedValue(null);
  setLiveTrailEnabled.mockResolvedValue(null);
  setLiveTrailVisibility.mockResolvedValue(null);
  recordLiveTrailSample.mockResolvedValue(null);
  deleteRecentLiveTrail.mockResolvedValue({ deleted: 0 });
  deleteBreadcrumb.mockResolvedValue({ deleted: 1 });
  setTripLifecycle.mockResolvedValue({ lifecycle: "in_progress", revision: 2 });
  mockReplayQueries({});
  nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(false);
  nativeLocationMocks.isAdaptiveLocationAvailable.mockReturnValue(false);
  nativeLocationMocks.openNativeLocationSettings.mockClear();
  nativeLocationMocks.stopNativeLocationTracking.mockReset();
  nativeLocationMocks.stopNativeLocationTracking.mockResolvedValue(undefined);
  nativeLocationMocks.configureNativeLocationPublishing.mockReset();
  nativeLocationMocks.configureNativeLocationPublishing.mockResolvedValue(undefined);
  nativeLocationMocks.getNativeLocalTrailSnapshot.mockReset();
  nativeLocationMocks.getNativeLocalTrailSnapshot.mockResolvedValue({ queueRevision: 0, points: [] });
  nativeLocationMocks.foregroundNativeLocationTracking.mockClear();
  nativeLocationMocks.retryNativeLocationTracking.mockReset();
  nativeLocationMocks.retryNativeLocationTracking.mockResolvedValue(undefined);
  nativeLocationMocks.startNativeLocationWatch.mockReset();
  nativeLocationMocks.startNativeLocationWatch.mockReturnValue(vi.fn());
  fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);

  (vi.mocked(convexReact.useMutation) as any).mockImplementation((mutation: unknown) => {
    if (mutation === tripcastApi.travelerLocations.updateTravelerLocation) {
      return updateTravelerLocation;
    }
    if (mutation === tripcastApi.travelerLocations.stopTravelerLocationSharing) {
      return stopTravelerLocationSharing;
    }
    if (mutation === tripcastApi.liveTrail.travelerSetLiveTrailEnabled) {
      return setLiveTrailEnabled;
    }
    if (mutation === tripcastApi.liveTrail.travelerSetLiveTrailVisibility) {
      return setLiveTrailVisibility;
    }
    if (mutation === tripcastApi.liveTrail.travelerRecordLiveTrailSample) {
      return recordLiveTrailSample;
    }
    if (mutation === tripcastApi.liveTrail.travelerDeleteRecentLiveTrail) {
      return deleteRecentLiveTrail;
    }
    if (mutation === tripcastApi.liveTrail.travelerDeleteLiveTrailSamples) {
      return deleteBreadcrumb;
    }
    if (mutation === tripcastApi.trips.setLifecycle) {
      return setTripLifecycle;
    }
    return vi.fn().mockResolvedValue(null);
  });

  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      watchPosition: geolocationWatchPosition,
      clearWatch: geolocationClearWatch,
      getCurrentPosition: geolocationGetCurrentPosition,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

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

    const replayHud = await startReplay();
    expect(replayHud).toBeInTheDocument();
    expect(replayHud).toHaveClass("bottom-[88px]");
    await waitFor(() => {
      // No more look-ahead: trail reveals point-by-point (1000) as the replay
      // progresses, so the focus marker and the path end stay in sync.
      expect(vi.mocked(useTripPath).mock.calls.some((call) => call[4] === 1000)).toBe(true);
      expect(mapEaseTo).toHaveBeenLastCalledWith(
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

    expect(screen.getByRole("button", { name: "Center map on traveler" })).toHaveClass("bottom-[118px]");
    expect(screen.getByRole("navigation", { name: "Map sections" }).parentElement).toHaveClass(
      "bottom-[calc(env(safe-area-inset-bottom)+0.75rem)]",
    );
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

  it("pulses the follower marker when traveler location is actively shared", async () => {
    setupQueries({
      travelerLocation: { lat: 47.61, lon: -122.33, isSharing: true },
    });

    render(<TripMap token="test-token" role="follower" />);

    await waitFor(() => {
      expect(getTravelerMarker()).toHaveClass("traveler-location-marker--pulsing");
    });
  });

  it("waits for the map style before adding the traveler accuracy circle", async () => {
    mapStyleLoaded = false;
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

    mapStyleLoaded = true;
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
    // Dot is present but NOT pulsing yet because Live is off by default
    expect(getTravelerMarker()).not.toHaveClass("traveler-location-marker--pulsing");

    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

    await waitFor(() => {
      expect(getTravelerMarker()).toHaveClass("traveler-location-marker--pulsing");
    });
    expect(updateTravelerLocation).toHaveBeenCalledWith({
      token: "test-token",
      lat: 47.62,
      lon: -122.34,
      accuracy: 9,
    });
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
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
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
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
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

  it("turns a breadcrumb into a story during paused replay", async () => {
    setEnabled(true);
    const breadcrumbs = [
      { _id: "bc-1", lat: 47.61, lon: -122.31, sampledAt: 1000 },
      { _id: "bc-2", lat: 47.62, lon: -122.32, sampledAt: 10000 },
    ];
    mockReplayQueries({ breadcrumbs });
    setupQueries({
      journalEvents: [], // No stories, only breadcrumbs
    });

    render(<TripMap token="test-token" role="traveler" />);

    // Start Replay
    const replayHud = await startReplay();
    expect(replayHud).toBeInTheDocument();

    // Pause replay to show Check In button
    const pauseBtn = screen.getByRole("button", { name: /pause replay/i });
    fireEvent.click(pauseBtn);

    // Verify Check In button appears near the breadcrumb
    const checkInBtn = await screen.findByRole("button", { name: "Check In" });
    expect(checkInBtn).toBeInTheDocument();

    // Fine-tune with "Next pin" button
    const nextBtn = screen.getByRole("button", { name: "Next pin" });
    fireEvent.click(nextBtn);

    // Click Check In
    fireEvent.click(checkInBtn);

    // Checkpoint sheet should open (mocked to data-testid="checkpoint-sheet")
    expect(await screen.findByTestId("checkpoint-sheet")).toBeInTheDocument();

    expect(lastCheckpointSheetProps.selectedCoordinate).toMatchObject({
      lat: 47.62,
      lon: -122.32,
      source: "replay_breadcrumb",
    });

    expect(lastCheckpointSheetProps.prefill).toMatchObject({
      happenedAt: 10000,
    });
  });

  it("hides Check In while replay is playing", async () => {
    setEnabled(true);
    const breadcrumbs = [
      { _id: "bc-1", lat: 47.61, lon: -122.31, sampledAt: 1000 },
      { _id: "bc-2", lat: 47.62, lon: -122.32, sampledAt: 10000 },
    ];
    mockReplayQueries({ breadcrumbs });
    setupQueries({ journalEvents: [] });

    render(<TripMap token="test-token" role="traveler" />);

    await startReplay();

    // Replay starts playing — Check In should NOT be visible.
    expect(screen.queryByRole("button", { name: "Check In" })).toBeNull();
  });

  it("hides Check In for Follower role even when paused on a breadcrumb", async () => {
    setEnabled(true);
    // Two breadcrumbs so canReplayTrip (pins.length > 1) lets the HUD activate.
    const breadcrumbs = [
      { _id: "bc-1", lat: 47.61, lon: -122.31, sampledAt: 1000 },
      { _id: "bc-2", lat: 47.62, lon: -122.32, sampledAt: 10000 },
    ];
    mockReplayQueries({ breadcrumbs });
    setupQueries({
      journalEvents: [],
      latestLiveTrailSample: breadcrumbs.at(-1),
      allowFollowersTripPath: true,
    });

    render(<TripMap token="test-token" role="follower" />);

    await startReplay();
    const pauseBtn = screen.getByRole("button", { name: /pause replay/i });
    fireEvent.click(pauseBtn);

    // Follower is paused on a breadcrumb — the role gate must still hide Check In.
    expect(screen.queryByRole("button", { name: "Check In" })).toBeNull();
  });

  it("hides Check In when paused on a story (checkpoint) pin", async () => {
    setEnabled(true);
    // Two story pins so canReplayTrip (pins.length > 1) lets the Replay HUD open;
    // the playhead starts on a checkpoint, which is exactly what we want to assert against.
    const storyEvents = [
      makeJournalEvent({ _id: "story-1", occurredAt: 1000, lat: 47.61, lon: -122.31, title: "Pike Place" }),
      makeJournalEvent({ _id: "story-2", occurredAt: 2000, lat: 47.62, lon: -122.32, title: "Pioneer Square" }),
    ];
    setupQueries({ journalEvents: storyEvents });
    mockReplayQueries({ stories: storyEvents });

    render(<TripMap token="test-token" role="traveler" />);

    await startReplay();
    const pauseBtn = screen.getByRole("button", { name: /pause replay/i });
    fireEvent.click(pauseBtn);

    // The only pin in the replay is a story (checkpoint kind) — no Check In should appear.
    expect(screen.queryByRole("button", { name: "Check In" })).toBeNull();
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
      expect(screen.getByLabelText("Walking label")).toHaveValue("Walking");
      expect(screen.getByLabelText("Running label")).toHaveValue("Running");
      expect(screen.getByLabelText("Cycling label")).toHaveValue("Cycling");
      expect(screen.getByLabelText("Vehicle label")).toHaveValue("Vehicle");
      expect(screen.queryByText("Stationary")).not.toBeInTheDocument();
    });
  });
});

describe("TripMap fix overlay debug densifier", () => {
  // The densifier is a 4s getCurrentPosition poll that runs only while the GPS Fix
  // Overlay debug toggle is on. It feeds the real sampler a dense stream so the
  // overlay finally shows the close-spaced fixes the native 50m distanceFilter would
  // otherwise eat — rejected (red) while stationary, emitted (green) on movement.
  afterEach(() => {
    // Reset module-level cached flag so it can't leak into other suites.
    setFixOverlayEnabled(false);
  });

  function overlayFeatureOutcomes(): string[] {
    const map = mapInstances.at(-1);
    const calls = (map?.addSource as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c: unknown[]) => c[0] === "live-trail-fix-overlay",
    );
    const last = calls.at(-1);
    const data = last?.[1] as { data?: { features?: Array<{ properties?: { outcome?: string } }> } } | undefined;
    return (data?.data?.features ?? []).map((f) => f.properties?.outcome ?? "");
  }

  it("polls getCurrentPosition on a 4s cadence only while the overlay is enabled", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setFixOverlayEnabled(true);
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    geolocationGetCurrentPosition.mockImplementation((onSuccess: (p: unknown) => void) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
    });
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    // Sharing emits via the watch, not getCurrentPosition — the poll starts at 0.
    const before = geolocationGetCurrentPosition.mock.calls.length;
    act(() => { vi.advanceTimersByTime(4000); });
    expect(geolocationGetCurrentPosition.mock.calls.length).toBe(before + 1);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(geolocationGetCurrentPosition.mock.calls.length).toBe(before + 2);

    vi.useRealTimers();
  });

  it("never polls getCurrentPosition while the overlay is off", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setFixOverlayEnabled(false);
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    // Baseline ignores the one-shot launch fix; the densifier must add nothing.
    const before = geolocationGetCurrentPosition.mock.calls.length;
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(geolocationGetCurrentPosition.mock.calls.length).toBe(before);

    vi.useRealTimers();
  });

  it("rejects stationary polled fixes (red dots) and emits after moving >50m (green dot)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setFixOverlayEnabled(true);
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    // Stationary: every poll returns the same coordinates as the opening breadcrumb.
    geolocationGetCurrentPosition.mockImplementation((onSuccess: (p: unknown) => void) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
    });
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    // Opening force-emit on share: one recorded breadcrumb (green).
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(1);

    // Three stationary polls within the 120s heartbeat: all rejected, no new emits.
    act(() => { vi.advanceTimersByTime(4000); });
    act(() => { vi.advanceTimersByTime(4000); });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(1);
    // The overlay buffer holds the rejected (red) fixes the user was missing.
    expect(overlayFeatureOutcomes()).toContain("rejected");

    // Move >50m (0.001 deg lat ≈ 111m): the next poll emits (green).
    geolocationGetCurrentPosition.mockImplementation((onSuccess: (p: unknown) => void) => {
      onSuccess({ coords: { latitude: 47.621, longitude: -122.34, accuracy: 9 } });
    });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(2);
    expect(overlayFeatureOutcomes()).toContain("emitted");

    vi.useRealTimers();
  });
});

describe("TripMap developer GPS kill", () => {
  it("stops native tracking, preserves samples, and exposes manual recovery", async () => {
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    setEnabled(true);
    setPreset("gps-trace");
    nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(true);
    nativeLocationMocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });
    const onEnableGps = vi.fn();

    render(
      <TripMap
        token="test-token"
        role="traveler"
        gpsSuppressedUntil={Date.now() + 30_000}
        onEnableGps={onEnableGps}
      />,
    );

    await waitFor(() => {
      expect(nativeLocationMocks.stopNativeLocationTracking).toHaveBeenCalledWith({
        pendingSamples: "preserve",
      });
    });
    expect(nativeLocationMocks.startNativeLocationWatch).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/GPS disabled for/i);
    expect(getLogs().some((entry) =>
      entry.action === "gps:developer-kill:teardown-acknowledged"
    )).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: /enable gps/i }));
    expect(onEnableGps).toHaveBeenCalledTimes(1);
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

describe("TripMap multi-trip live publishing", () => {
  const AUTUMN: CurrentTrip = {
    tripId: "trip-autumn",
    title: "Autumn 2026",
    lifecycle: "in_progress",
    isLegacy: false,
    revision: 4,
    publishingEpoch: 3,
    epochStartedAt: 1,
    multiTripEnabled: true,
  };
  const SUMMER: CurrentTrip = { ...AUTUMN, tripId: "trip-summer", title: "Summer 2026", publishingEpoch: 4 };

  function enabledContext(current: CurrentTrip, overrides: Partial<TripContextValue> = {}): Partial<TripContextValue> {
    return {
      currentTrip: current,
      followerTrip: current,
      multiTripEnabled: true,
      viewingMode: "follow_current",
      viewingTripId: current.tripId,
      viewingTrip: { tripId: current.tripId, title: current.title },
      ...overrides,
    };
  }
  const viewingSummerPrivately: Partial<TripContextValue> = {
    viewingMode: "private",
    viewingTripId: SUMMER.tripId,
    viewingTrip: { tripId: SUMMER.tripId, title: SUMMER.title },
  };

  const AUTUMN_TAGS = { tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch, tripTitle: AUTUMN.title };

  let emitFix: (latitude: number, longitude: number) => void = () => {};
  beforeEach(() => {
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      emitFix = (latitude, longitude) => onSuccess({ coords: { latitude, longitude, accuracy: 9 } });
      emitFix(47.62, -122.34);
      return 42;
    });
  });
  afterEach(() => {
    setNativePublishingTags(null);
  });

  function renderWithBridge() {
    return render(
      <>
        <LivePublishingBridge token="test-token" role="traveler" gpsSuppressedUntil={null} />
        <TripMap token="test-token" role="traveler" />
      </>,
    );
  }

  it("publishes with the current trip's tags while another trip is viewed privately", async () => {
    tripContextValue = enabledContext(AUTUMN, viewingSummerPrivately);
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    setupQueries({ liveTrailStatus: { enabled: true, visibleToFollowers: false } });

    renderWithBridge();

    await waitFor(() => {
      expect(updateTravelerLocation).toHaveBeenCalledWith({
        token: "test-token",
        lat: 47.62,
        lon: -122.34,
        accuracy: 9,
        tripId: AUTUMN.tripId,
        publishingEpoch: AUTUMN.publishingEpoch,
      });
    });
    expect(recordLiveTrailSample).toHaveBeenCalledWith(
      expect.objectContaining({ tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch }),
    );
  });

  it("keeps sending the remembered tags while the trip state loads after a cold launch (never untagged)", async () => {
    writePublishingIdentity("test-token", AUTUMN_TAGS);
    tripContextValue = { serverTripStatus: "loading" };
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    setupQueries();

    renderWithBridge();

    await waitFor(() => {
      expect(updateTravelerLocation).toHaveBeenCalledWith(
        expect.objectContaining({ tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch }),
      );
    });
    for (const [args] of updateTravelerLocation.mock.calls) expect(args).toHaveProperty("tripId", AUTUMN.tripId);
  });

  it("treats a null publish result as not published: no retry and no error", async () => {
    setEnabled(true);
    setPreset("gps-trace");
    tripContextValue = enabledContext(AUTUMN);
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    updateTravelerLocation.mockResolvedValue(null);
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);

    await waitFor(() => {
      expect(getLogs().some((entry) => entry.action === "gps:current-location:publish:ack")).toBe(true);
    });
    expect(updateTravelerLocation).toHaveBeenCalledTimes(1);
    expect(getLogs().some((entry) => entry.action === "gps:current-location:publish:failure")).toBe(false);
  });

  it("stops the JS publisher when the current trip's epoch changes, before any fix goes out under it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    tripContextValue = enabledContext(AUTUMN);
    setNativePublishingTags(AUTUMN_TAGS);
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    await waitFor(() => {
      expect(updateTravelerLocation).toHaveBeenCalledWith(expect.objectContaining({ publishingEpoch: 3 }));
    });

    tripContextValue = enabledContext(SUMMER);
    act(() =>
      setNativePublishingTags({ tripId: SUMMER.tripId, publishingEpoch: SUMMER.publishingEpoch, tripTitle: SUMMER.title }),
    );
    vi.setSystemTime(Date.now() + 5 * 60_000);
    act(() => emitFix(47.7, -122.4));

    expect(updateTravelerLocation).toHaveBeenCalledTimes(1);
    expect(updateTravelerLocation).not.toHaveBeenCalledWith(expect.objectContaining({ publishingEpoch: 4 }));
  });

  it("shows the bridge's stop notice once and drops a snooze so it cannot resume", async () => {
    localStorage.setItem("tripcast.live-sharing.snoozed-until", String(Date.now() + 60 * 60_000));
    tripContextValue = enabledContext(SUMMER);
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    expect(screen.getByRole("button", { name: /snoozed until/i })).toBeInTheDocument();

    act(() => reportLiveSharingStopped("Live sharing stopped: Followers now see Summer 2026."));

    expect(await screen.findByText("Live sharing stopped: Followers now see Summer 2026.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /snoozed until/i })).not.toBeInTheDocument();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
  });

  it("multi-trip off: a snooze resumes at expiry even if the stored snooze was cleared (as before)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    localStorage.setItem("tripcast.live-sharing.snoozed-until", String(Date.now() + 60_000));
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    expect(screen.getByRole("button", { name: /snoozed until/i })).toBeInTheDocument();
    localStorage.removeItem("tripcast.live-sharing.snoozed-until");
    act(() => void vi.advanceTimersByTime(61_000));

    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("true");
  });

  it("multi-trip on: a snooze whose stored value a trip change cleared does not resume at expiry", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    tripContextValue = enabledContext(AUTUMN);
    setNativePublishingTags(AUTUMN_TAGS);
    localStorage.setItem("tripcast.live-sharing.snoozed-until", String(Date.now() + 60_000));
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    expect(screen.getByRole("button", { name: /snoozed until/i })).toBeInTheDocument();
    localStorage.removeItem("tripcast.live-sharing.snoozed-until");
    act(() => void vi.advanceTimersByTime(61_000));

    expect(screen.queryByRole("button", { name: /snoozed until/i })).not.toBeInTheDocument();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
  });

  it("does not start Live in private view; it offers Return to the current trip", async () => {
    const returnToCurrent = vi.fn();
    tripContextValue = enabledContext(AUTUMN, { ...viewingSummerPrivately, returnToCurrent });
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    expect(screen.getByText("Return to Autumn 2026 to go live")).toBeInTheDocument();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
    expect(updateTravelerLocation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Return" }));
    expect(returnToCurrent).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Return to Autumn 2026 to go live")).not.toBeInTheDocument();
  });

  it("stops Live from private view", () => {
    tripContextValue = enabledContext(AUTUMN, viewingSummerPrivately);
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Stop sharing live location/i }));

    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
    expect(screen.queryByText(/to go live/)).not.toBeInTheDocument();
  });

  it("asks once to start a planned trip, starts it, then goes live", async () => {
    tripContextValue = enabledContext({ ...AUTUMN, lifecycle: "planned" });
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    expect(await screen.findByText("Start Autumn 2026 and go live?")).toBeInTheDocument();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Start trip and go live" }));

    await waitFor(() => {
      expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("true");
    });
    expect(setTripLifecycle).toHaveBeenCalledTimes(1);
    expect(setTripLifecycle).toHaveBeenCalledWith({
      token: "test-token",
      tripId: AUTUMN.tripId,
      lifecycle: "in_progress",
    });
  });

  it("stays off when starting the planned trip fails", async () => {
    tripContextValue = enabledContext({ ...AUTUMN, lifecycle: "planned" });
    setTripLifecycle.mockRejectedValue(new Error("offline"));
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Start trip and go live" }));

    expect(await screen.findByText("Couldn't start Autumn 2026. Try again.")).toBeInTheDocument();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
  });

  it("keeps Live off on a completed trip and explains it must be reopened", () => {
    tripContextValue = enabledContext({ ...AUTUMN, lifecycle: "completed" });
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    expect(screen.getByText("Reopen Autumn 2026 to go live")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeEnabled();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("false");
    expect(setTripLifecycle).not.toHaveBeenCalled();
  });

  it("starts Live directly and sends no trip tags while multi-trip is disabled", async () => {
    setupQueries();

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    expect(localStorage.getItem("tripcast.live-sharing.enabled")).toBe("true");
    expect(screen.queryByText(/to go live/)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(updateTravelerLocation).toHaveBeenCalledWith({
        token: "test-token",
        lat: 47.62,
        lon: -122.34,
        accuracy: 9,
      });
    });
  });
});

describe("TripMap browser fix gate (LIVE off)", () => {
  const BASE = { lat: 47.62, lon: -122.34 };
  const METERS_PER_DEG_LAT = 111_195;
  type Fix = { lat: number; lon: number; accuracy: number };
  let watchers: Array<(position: GeolocationPosition) => void> = [];

  function fix(f: Fix): GeolocationPosition {
    return { coords: { latitude: f.lat, longitude: f.lon, accuracy: f.accuracy } } as GeolocationPosition;
  }
  function deliver(f: Fix) {
    act(() => {
      watchers[watchers.length - 1]?.(fix(f));
    });
  }
  function movedNorth(meters: number, accuracy: number): Fix {
    return { lat: BASE.lat + meters / METERS_PER_DEG_LAT, lon: BASE.lon, accuracy };
  }
  const handledCount = () => getLogs().filter((e) => e.action === "gps:browser:callback:received").length;

  async function mountWithWatcher() {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setEnabled(true);
    setPreset("gps-trace");
    watchers = [];
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      watchers.push(onSuccess);
      return 40 + watchers.length;
    });
    setupQueries();
    render(<TripMap token="test-token" role="traveler" />);
    expect(watchers.length).toBeGreaterThan(0);
  }

  it("handles one of 20 identical fixes in 20 s and starts at most one ease", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    const easeBefore = mapEaseTo.mock.calls.length;
    for (let i = 0; i < 20; i += 1) {
      deliver(still);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(handledCount()).toBe(1);
    expect(mapEaseTo.mock.calls.length - easeBefore).toBeLessThanOrEqual(1);
  });

  it("accepts a 4 m move at 5 m accuracy but rejects it at 30 m accuracy", async () => {
    await mountWithWatcher();
    deliver({ ...BASE, accuracy: 5 });
    expect(handledCount()).toBe(1);
    deliver(movedNorth(4, 5));
    expect(handledCount()).toBe(2);

    // Accuracy fell from 5 to 30 m: the circle must grow, so this is accepted.
    deliver(movedNorth(4, 30));
    expect(handledCount()).toBe(3);
    // The same accuracy and a 4 m move are under the threshold.
    deliver({ ...BASE, accuracy: 30 });
    expect(handledCount()).toBe(3);
  });

  it("accepts an accuracy improvement of 10 m or more", async () => {
    await mountWithWatcher();
    deliver({ ...BASE, accuracy: 40 });
    deliver({ ...BASE, accuracy: 35 });
    expect(handledCount()).toBe(1);
    deliver({ ...BASE, accuracy: 25 });
    expect(handledCount()).toBe(2);
  });

  it("accepts an unchanged fix once 30 s have passed since the last accepted one", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    deliver(still);
    act(() => {
      vi.advanceTimersByTime(29_000);
    });
    deliver(still);
    expect(handledCount()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    deliver(still);
    expect(handledCount()).toBe(2);
  });

  it("handles every fix as before while LIVE is on with the browser watcher", async () => {
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    for (let i = 0; i < 5; i += 1) deliver(still);
    expect(handledCount()).toBe(5);
    expect(getLogs().some((e) => e.action === "gps:browser:callback:coalesced")).toBe(false);
  });

  it("resets the gate when the watcher restarts", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    deliver(still);
    deliver(still);
    expect(handledCount()).toBe(1);

    // LIVE on then off restarts the browser watcher.
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
    expect(watchers.length).toBeGreaterThan(1);
    const before = handledCount();
    deliver(still);
    expect(handledCount()).toBe(before + 1);
    deliver(still);
    expect(handledCount()).toBe(before + 1);
  });

  it("logs one coalesced line per 30 s with the received and rejected counts, and none when nothing was rejected", async () => {
    await mountWithWatcher();
    const still = { ...BASE, accuracy: 9 };
    for (let i = 0; i < 30; i += 1) {
      deliver(still);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
    }
    deliver(still);
    const lines = getLogs().filter((e) => e.action === "gps:browser:callback:coalesced");
    expect(lines).toHaveLength(1);
    expect(lines[0].details).toMatchObject({ received: 31, rejected: 29 });

    // A period with no rejections writes nothing.
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    deliver(movedNorth(50, 9));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    deliver(movedNorth(100, 9));
    expect(getLogs().filter((e) => e.action === "gps:browser:callback:coalesced")).toHaveLength(1);
  });

  describe("cloaking zone crossings by a fix the gate would reject", () => {
    const PIN_NORTH_METERS = 100;
    const RADIUS = 50;
    // Distance from the pin centre: 53 m is outside, 49 m is inside; the fixes are 4 m apart.
    const OUTSIDE = movedNorth(PIN_NORTH_METERS - 53, 30);
    const INSIDE = movedNorth(PIN_NORTH_METERS - 49, 30);

    function withCloakingPin() {
      const base = (vi.mocked(convexReact.useQuery) as any).getMockImplementation();
      (vi.mocked(convexReact.useQuery) as any).mockImplementation((query: unknown, args: unknown) => {
        if (query === tripcastApi.cloakingPins.travelerListCloakingPins) {
          return [{
            _id: "pin-1",
            _creationTime: 1,
            lat: BASE.lat + PIN_NORTH_METERS / METERS_PER_DEG_LAT,
            lon: BASE.lon,
            radiusMeters: RADIUS,
            createdAt: 1,
            updatedAt: 1,
          }];
        }
        return base(query, args);
      });
    }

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
    const PIN_NORTH_METERS = 100;
    const RADIUS = 50;
    const START = movedNorth(PIN_NORTH_METERS - 53, 30); // outside the zone
    const INSIDE = movedNorth(PIN_NORTH_METERS - 49, 30);
    // Outside again and 60 m or more from START, so the Live Trail sampler also emits.
    const AFTER = movedNorth(-20, 30);

    function withCloakingPin() {
      const base = (vi.mocked(convexReact.useQuery) as any).getMockImplementation();
      (vi.mocked(convexReact.useQuery) as any).mockImplementation((query: unknown, args: unknown) => {
        if (query === tripcastApi.cloakingPins.travelerListCloakingPins) {
          return [{
            _id: "pin-1",
            _creationTime: 1,
            lat: BASE.lat + PIN_NORTH_METERS / METERS_PER_DEG_LAT,
            lon: BASE.lon,
            radiusMeters: RADIUS,
            createdAt: 1,
            updatedAt: 1,
          }];
        }
        return base(query, args);
      });
    }

    function startLive() {
      fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
      updateTravelerLocation.mockClear();
      recordLiveTrailSample.mockClear();
    }

    function advance(ms: number) {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    }

    async function runScenario(send: (f: Fix) => void) {
      // The first fix renders the component so the pin query result reaches the fix handler.
      send(START);
      startLive();

      send(INSIDE);
      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();

      advance(31_000);
      send(INSIDE);
      expect(screen.getByText("You have entered a cloaked zone.")).toBeInTheDocument();
      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();

      // Past the default 5 minute auto-shut-off: Live turns itself off and still publishes no location.
      advance(5 * 60_000);
      send(INSIDE);
      expect(screen.getByRole("button", { name: /start sharing live location/i })).toBeInTheDocument();
      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();
    }

    async function runResumeScenario(send: (f: Fix) => void) {
      send(START);
      startLive();

      send(INSIDE);
      expect(updateTravelerLocation).not.toHaveBeenCalled();
      expect(recordLiveTrailSample).not.toHaveBeenCalled();

      advance(16_000);
      send(AFTER);
      expect(updateTravelerLocation).toHaveBeenCalledWith(
        expect.objectContaining({ token: "test-token", lat: AFTER.lat, lon: AFTER.lon }),
      );
      expect(recordLiveTrailSample).toHaveBeenCalledWith(
        expect.objectContaining({ token: "test-token", lat: AFTER.lat, lon: AFTER.lon }),
      );
    }

    const liveTrailOn = { liveTrailStatus: { enabled: true, visibleToFollowers: false } };

    async function mountBrowserLive() {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      watchers = [];
      geolocationWatchPosition.mockImplementation((onSuccess) => {
        watchers.push(onSuccess);
        return 40 + watchers.length;
      });
      setupQueries(liveTrailOn);
      withCloakingPin();
      const view = render(<TripMap token="test-token" role="traveler" />);
      expect(watchers.length).toBeGreaterThan(0);
      return view;
    }

    async function mountNativeLive() {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(true);
      watchers = [];
      geolocationWatchPosition.mockImplementation((onSuccess) => {
        watchers.push(onSuccess);
        return 40 + watchers.length;
      });
      setupQueries(liveTrailOn);
      withCloakingPin();
      render(<TripMap token="test-token" role="traveler" />);
    }

    const browserSend = (f: Fix) => deliver(f);
    const nativeSend = (f: Fix) => {
      const calls = nativeLocationMocks.startNativeLocationWatch.mock.calls;
      const onFix = calls[calls.length - 1]?.[0];
      // Before Live starts there is no native watcher; the browser watcher supplies the first fix.
      if (!onFix) deliver(f);
      else act(() => onFix({ lat: f.lat, lon: f.lon, accuracy: f.accuracy, at: Date.now() } as never));
    };

    function stopLive() {
      fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
      expect(screen.getByRole("button", { name: /start sharing live location/i })).toBeInTheDocument();
    }

    // `undefined` is the zones query still loading; a rerender delivers a later result.
    async function mountWithZones(initial: unknown[] | undefined) {
      const view = await mountBrowserLive();
      const base = (vi.mocked(convexReact.useQuery) as any).getMockImplementation();
      let zones = initial;
      (vi.mocked(convexReact.useQuery) as any).mockImplementation((query: unknown, args: unknown) =>
        query === tripcastApi.cloakingPins.travelerListCloakingPins ? zones : base(query, args),
      );
      const rerender = () => view.rerender(<TripMap token="test-token" role="traveler" />);
      rerender();
      return {
        load(next: unknown[]) {
          zones = next;
          rerender();
        },
      };
    }

    const ZONE_OVER_INSIDE = {
      _id: "pin-1",
      _creationTime: 1,
      lat: BASE.lat + PIN_NORTH_METERS / METERS_PER_DEG_LAT,
      lon: BASE.lon,
      radiusMeters: RADIUS,
      createdAt: 1,
      updatedAt: 1,
    };

    function tapStartLive() {
      fireEvent.click(screen.getByRole("button", { name: /start sharing live location/i }));
    }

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

  it("starts LIVE from the raw latest fix, not the displayed one", async () => {
    await mountWithWatcher();
    deliver({ ...BASE, accuracy: 9 });
    const rejected = movedNorth(2, 9);
    deliver(rejected);
    expect(handledCount()).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));

    expect(updateTravelerLocation).toHaveBeenCalledWith(
      expect.objectContaining({ token: "test-token", lat: rejected.lat, lon: rejected.lon }),
    );
  });
});
