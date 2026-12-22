// Shared fixtures, mock modules and render helpers for the split TripMap.location.*, TripMap.publishing.* and
// TripMap.trip.* tests. It must not statically import anything those files mock (or a module that does): their
// `vi.mock` factories import this file, which would then be a cycle. App code is loaded by `loadApp` instead.
import React from "react";
import { act, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, vi, type Mock } from "vitest";
import { tripcastApi, type CheckpointMapPin, type CurrentTrip, type JournalEvent, type LiveTrailSample, type MysteryMissionFeedItem } from "../../convex/tripcastApi";
import { clearLogs, getLogs, setEnabled, setPreset } from "../../debug/debugLogger";
import { type TripContextValue } from "../trips/tripTypes";
import { setNativePublishingTags } from "../../native/nativePublishingSignal";
import { getLiveTrailCache, resetLiveTrailCachesForTests } from "./liveTrailCache";

let TripMap: typeof import("./TripMap").default;
let ThemeProviderModule: typeof import("../../providers/ThemeProvider");
let TripContextTestProvider: typeof import("../../providers/TripContextProvider").TripContextTestProvider;
let LivePublishingBridge: typeof import("../../native/LivePublishingBridge").LivePublishingBridge;
export let useTripPathMocked: typeof import("./useTripPath").useTripPath;
async function loadApp() {
  TripMap = (await import("./TripMap")).default;
  ThemeProviderModule = await import("../../providers/ThemeProvider");
  ({ TripContextTestProvider } = await import("../../providers/TripContextProvider"));
  ({ LivePublishingBridge } = await import("../../native/LivePublishingBridge"));
  ({ useTripPath: useTripPathMocked } = await import("./useTripPath"));
}

// ---- TripMap.location.* and TripMap.publishing.* ----

export const state = {
  mapStyleLoaded: true,
  lastCheckpointSheetProps: null as any,
  tripContextValue: {} as Partial<TripContextValue>,
  watchers: [] as Array<(position: GeolocationPosition) => void>,
};

export const mapEaseTo = vi.fn();
export const mapFitBounds = vi.fn();
export const markerElements: HTMLElement[] = [];
export const geolocationWatchPosition = vi.fn();
export const geolocationClearWatch = vi.fn();
export const geolocationGetCurrentPosition = vi.fn();
export const updateTravelerLocation = vi.fn();
export const stopTravelerLocationSharing = vi.fn();
export const setLiveTrailEnabled = vi.fn();
export const setLiveTrailVisibility = vi.fn();
export const recordLiveTrailSample = vi.fn();
export const deleteRecentLiveTrail = vi.fn();
export const deleteBreadcrumb = vi.fn();
export const setTripLifecycle = vi.fn();
export const fetchMock = vi.fn();

export const convexQuery = vi.fn();

export const nativeLocationMocks = {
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
};

export const mapConstructorOptions: unknown[] = [];
export const mapInstances: Array<{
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
export const routeVotePanelProps: Array<{
  fallbackOrigin: { lat: number; lon: number } | null;
}> = [];

export const locationConvexReact = {
  useConvex: vi.fn(() => ({ query: convexQuery })),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
  // Paged pins are only read with a trip id (multi-trip Traveler); these tests check pins through listCheckpointMapPins.
  usePaginatedQuery: vi.fn(() => ({ results: [], status: "Exhausted", isLoading: false, loadMore: vi.fn() })),
};

export const locationWatcherModule = {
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
};

export function createLocationMaplibre() {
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
    isStyleLoaded = vi.fn(() => state.mapStyleLoaded);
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
}
export const locationMaplibreModule = createLocationMaplibre();

export const locationCheckpointSheetModule = {
  default: (props: any) => {
    state.lastCheckpointSheetProps = props;
    return props.selectedCoordinate ? <div data-testid="checkpoint-sheet" /> : null;
  },
};

export const locationRouteVoteButtonModule = {
  default: ({ onClick }: { onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      Votes
    </button>
  ),
};

export const locationRouteVotePanelModule = {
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
};

export function setupQueries({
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
  (locationConvexReact.useQuery as any).mockImplementation((query: unknown, args: unknown) => {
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

export function getTravelerMarker() {
  return markerElements
    .filter((el) => el.className.includes("traveler-location-marker"))
    .at(-1);
}

export function makeJournalEvent(overrides: Partial<JournalEvent> = {}): JournalEvent {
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

export function mockReplayQueries({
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

export async function startReplay(sourceName = "Start from beginning") {
  await userEvent.click(screen.getByRole("button", { name: "Replay" }));
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(sourceName, "i") }));
  return screen.findByRole("group", { name: "Trip Replay" });
}

// Replay keeps advancing on real timers, so a loaded machine can be past the first pin before the next line runs.
// Scrubbing pauses on an exact pin. Two changes, because a range input fires none when its value already matches.
export function pauseReplayAtStart() {
  const timeline = screen.getByRole("slider", { name: "Replay timeline" });
  fireEvent.change(timeline, { target: { value: "1" } });
  fireEvent.change(timeline, { target: { value: "0" } });
}

export function makeMysteryMission(overrides: Partial<MysteryMissionFeedItem> = {}): MysteryMissionFeedItem {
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

export function ThemeToggleTripMap() {
  const { setMode } = ThemeProviderModule.useTheme();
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
export function TripContextWrapper({ children }: { children: React.ReactNode }) {
  return <TripContextTestProvider value={state.tripContextValue}>{children}</TripContextTestProvider>;
}

export function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: TripContextWrapper });
}

export const BASE = { lat: 47.62, lon: -122.34 };
export const METERS_PER_DEG_LAT = 111_195;
export type Fix = { lat: number; lon: number; accuracy: number };
export function fix(f: Fix): GeolocationPosition {
  return { coords: { latitude: f.lat, longitude: f.lon, accuracy: f.accuracy } } as GeolocationPosition;
}
export function deliver(f: Fix) {
  act(() => {
    state.watchers[state.watchers.length - 1]?.(fix(f));
  });
}
export function movedNorth(meters: number, accuracy: number): Fix {
  return { lat: BASE.lat + meters / METERS_PER_DEG_LAT, lon: BASE.lon, accuracy };
}
export const handledCount = () => getLogs().filter((e) => e.action === "gps:browser:callback:received").length;

export async function mountWithWatcher() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  setEnabled(true);
  setPreset("gps-trace");
  state.watchers = [];
  geolocationWatchPosition.mockImplementation((onSuccess) => {
    state.watchers.push(onSuccess);
    return 40 + state.watchers.length;
  });
  setupQueries();
  render(<TripMap token="test-token" role="traveler" />);
  expect(state.watchers.length).toBeGreaterThan(0);
}

export const PIN_NORTH_METERS = 100;
export const RADIUS = 50;
// Distance from the pin centre: 53 m is outside, 49 m is inside; the fixes are 4 m apart.
export const OUTSIDE = movedNorth(PIN_NORTH_METERS - 53, 30);

export const START = movedNorth(PIN_NORTH_METERS - 53, 30); // outside the zone
export const INSIDE = movedNorth(PIN_NORTH_METERS - 49, 30);
// Outside again and 60 m or more from START, so the Live Trail sampler also emits.
export const AFTER = movedNorth(-20, 30);

export function withCloakingPin() {
  const base = (locationConvexReact.useQuery as any).getMockImplementation();
  (locationConvexReact.useQuery as any).mockImplementation((query: unknown, args: unknown) => {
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

export function startLive() {
  fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
  updateTravelerLocation.mockClear();
  recordLiveTrailSample.mockClear();
}

export function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

export async function runScenario(send: (f: Fix) => void) {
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

export async function runResumeScenario(send: (f: Fix) => void) {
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

export const liveTrailOn = { liveTrailStatus: { enabled: true, visibleToFollowers: false } };

export async function mountBrowserLive() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  state.watchers = [];
  geolocationWatchPosition.mockImplementation((onSuccess) => {
    state.watchers.push(onSuccess);
    return 40 + state.watchers.length;
  });
  setupQueries(liveTrailOn);
  withCloakingPin();
  const view = render(<TripMap token="test-token" role="traveler" />);
  expect(state.watchers.length).toBeGreaterThan(0);
  return view;
}

export async function mountNativeLive() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(true);
  state.watchers = [];
  geolocationWatchPosition.mockImplementation((onSuccess) => {
    state.watchers.push(onSuccess);
    return 40 + state.watchers.length;
  });
  setupQueries(liveTrailOn);
  withCloakingPin();
  render(<TripMap token="test-token" role="traveler" />);
}

export const browserSend = (f: Fix) => deliver(f);
export const nativeSend = (f: Fix) => {
  const calls = nativeLocationMocks.startNativeLocationWatch.mock.calls;
  const onFix = calls[calls.length - 1]?.[0];
  // Before Live starts there is no native watcher; the browser watcher supplies the first fix.
  if (!onFix) deliver(f);
  else act(() => onFix({ lat: f.lat, lon: f.lon, accuracy: f.accuracy, at: Date.now() } as never));
};

export function stopLive() {
  fireEvent.click(screen.getByRole("button", { name: /sharing live location/i }));
  expect(screen.getByRole("button", { name: /start sharing live location/i })).toBeInTheDocument();
}

// `undefined` is the zones query still loading; a rerender delivers a later result.
export async function mountWithZones(initial: unknown[] | undefined) {
  const view = await mountBrowserLive();
  const base = (locationConvexReact.useQuery as any).getMockImplementation();
  let zones = initial;
  (locationConvexReact.useQuery as any).mockImplementation((query: unknown, args: unknown) =>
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

export const ZONE_OVER_INSIDE = {
  _id: "pin-1",
  _creationTime: 1,
  lat: BASE.lat + PIN_NORTH_METERS / METERS_PER_DEG_LAT,
  lon: BASE.lon,
  radiusMeters: RADIUS,
  createdAt: 1,
  updatedAt: 1,
};

export function tapStartLive() {
  fireEvent.click(screen.getByRole("button", { name: /start sharing live location/i }));
}

export function installLocationHooks() {
  beforeAll(async () => {
    await loadApp();
  });

beforeEach(async () => {
  state.tripContextValue = {};
  await resetLiveTrailCachesForTests();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  clearLogs();
  markerElements.length = 0;
  mapConstructorOptions.length = 0;
  mapInstances.length = 0;
  routeVotePanelProps.length = 0;
  state.lastCheckpointSheetProps = null;
  state.mapStyleLoaded = true;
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

  (locationConvexReact.useMutation as any).mockImplementation((mutation: unknown) => {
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
}

// ---- TripMap.trip.* ----

export const tripState = {
  nativeMysteryRevision: null as { revision: number } | null,
  followerPreferencesValue: null as unknown,
  /** Rows a page boundary shift repeats at the start of the next page (Convex re-reads a shifted boundary). */
  repeatAtPageBoundary: false,
  manifestFor: (async () => null) as (tripId: string) => Promise<unknown>,
  resumeTargetFor: (async () => null) as (tripId: string) => Promise<unknown>,
  /** Overrides the replay breadcrumb pages (args include `paginationOpts.cursor`). */
  breadcrumbPageFor: null as ((tripId: string, args: PageArgs & { paginationOpts?: { cursor?: string | null } }) => Promise<unknown>) | null,
  storyByCheckpoint: (async () => null) as (checkpointId: string) => Promise<JournalEvent | null>,
};

export const mocks = {
  query: vi.fn(),
  // Like the real client, one stable instance across renders.
  client: {} as { query?: unknown },
  easeTo: vi.fn(),
  fitBounds: vi.fn(),
  jumpTo: vi.fn(),
  isNativeLocationAvailable: vi.fn(() => false),
  isAdaptiveLocationAvailable: vi.fn(() => false),
  configure: vi.fn(() => Promise.resolve()),
  snapshot: vi.fn((_options?: unknown) =>
    Promise.resolve<{ queueRevision: number; points: unknown[]; route?: unknown }>({ queueRevision: 0, points: [] })),
  clearRouteRecord: vi.fn((_options: unknown) => Promise.resolve({ removed: 0 })),
  fundsSheetThrows: false,
};

export const tripMarkerElements: HTMLElement[] = [];
export type MockMapInstance = {
  handlers: Record<string, (event?: unknown) => void>;
  addSource: Mock;
};
export const tripMapInstances: MockMapInstance[] = [];
export const voteOverlayOrigins: unknown[] = [];
export const checkpointSheetCoordinates: unknown[] = [];
export const voteReferenceLocations: unknown[] = [];

export const tripConvexReact = {
  usePaginatedQuery: (ref: unknown, args: unknown, options: { initialNumItems: number }) => useFakePaginatedQuery(ref, args, options),
  useConvex: vi.fn(() => Object.assign(mocks.client, { query: mocks.query })),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
};

export const tripLocationWatcherModule = {
  isAdaptiveLocationAvailable: mocks.isAdaptiveLocationAvailable,
  isNativeLocationAvailable: mocks.isNativeLocationAvailable,
  isAdaptiveNativeTrackingActive: () => false,
  openNativeLocationSettings: vi.fn(),
  startNativeLocationWatch: vi.fn(() => vi.fn()),
  stopNativeLocationTracking: vi.fn(() => Promise.resolve()),
  snoozeNativeLocationTracking: vi.fn(() => Promise.resolve()),
  syncNativeMysteryMissions: vi.fn(() => Promise.resolve()),
  configureNativeLocationPublishing: mocks.configure,
  getNativeLocalTrailSnapshot: mocks.snapshot,
  clearNativeRouteRecord: mocks.clearRouteRecord,
  getNativeMysteryNarrationPlaybackState: () => Promise.resolve(null),
  foregroundNativeLocationTracking: vi.fn(),
  retryNativeLocationTracking: vi.fn(() => Promise.resolve()),
};

export function createTripMaplibre() {
  class MockMap {
    handlers: Record<string, (event?: unknown) => void> = {};
    remove = vi.fn();
    dragPan = { enable: vi.fn(), disable: vi.fn() };
    scrollZoom = { enable: vi.fn(), disable: vi.fn() };
    boxZoom = { enable: vi.fn(), disable: vi.fn() };
    dragRotate = { enable: vi.fn(), disable: vi.fn() };
    keyboard = { enable: vi.fn(), disable: vi.fn() };
    doubleClickZoom = { enable: vi.fn(), disable: vi.fn() };
    touchZoomRotate = { enable: vi.fn(), disable: vi.fn() };
    constructor() {
      tripMapInstances.push(this);
    }
    addControl = vi.fn();
    addSource = vi.fn();
    addLayer = vi.fn();
    setStyle = vi.fn(() => this);
    fitBounds = mocks.fitBounds;
    easeTo = mocks.easeTo;
    jumpTo = mocks.jumpTo;
    on = vi.fn((event: string, handler: (event?: unknown) => void) => {
      this.handlers[event] = handler;
      return this;
    });
    off = vi.fn(() => this);
    once = vi.fn(() => this);
    getLayer = vi.fn(() => false);
    removeLayer = vi.fn();
    getSource = vi.fn(() => false);
    removeSource = vi.fn();
    isStyleLoaded = vi.fn(() => true);
    getZoom = vi.fn(() => 12);
    project = vi.fn(() => ({ x: 120, y: 160 }));
    queryRenderedFeatures = vi.fn(() => []);
    getContainer = vi.fn(() => ({
      clientWidth: 800,
      clientHeight: 600,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    }));
  }
  class MockMarker {
    private element: HTMLElement;
    constructor(options?: { element?: HTMLElement }) {
      this.element = options?.element ?? document.createElement("div");
      tripMarkerElements.push(this.element);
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
  class MockNavigationControl {}
  return {
    default: { Map: MockMap, Marker: MockMarker, Popup: MockPopup, NavigationControl: MockNavigationControl },
    Marker: MockMarker,
  };
}
export const tripMaplibreModule = createTripMaplibre();

export const tripCheckpointSheetModule = {
  default: (props: { selectedCoordinate: unknown }) => {
    checkpointSheetCoordinates.push(props.selectedCoordinate);
    return null;
  },
};

export const tripVoteOverlayModule = {
  default: (props: { fallbackOrigin: unknown }) => {
    voteOverlayOrigins.push(props.fallbackOrigin);
    return null;
  },
};

export const tripVotePanelModule = {
  default: (props: { referenceLocation: unknown }) => {
    voteReferenceLocations.push(props.referenceLocation);
    return null;
  },
};

export const tripFundsSheetModule = {
  default: () => {
    if (mocks.fundsSheetThrows) throw new Error("fundsStartAt must be a non-negative timestamp.");
    return <div data-testid="funds-sheet" />;
  },
};

export const TOKEN = "test-token";
export const AUTUMN: CurrentTrip = {
  tripId: "trip-autumn",
  title: "Autumn 2026",
  lifecycle: "in_progress",
  isLegacy: false,
  revision: 4,
  publishingEpoch: 3,
  epochStartedAt: 1,
  multiTripEnabled: true,
};
export const SUMMER = { tripId: "trip-summer", title: "Summer 2026" };
export const LEGACY: CurrentTrip = { ...AUTUMN, tripId: "trip-legacy", title: "First trip", isLegacy: true };
export const NO_TRIP = "untagged";

export function pin(id: string, lat: number, lon: number): CheckpointMapPin {
  return { _id: id, lat, lon, createdAt: 1_000 };
}
export function sample(id: string, lat: number, lon: number, sampledAt: number): LiveTrailSample {
  return { _id: id, lat, lon, sampledAt };
}
export function story(id: string, checkpointId: string, title: string): JournalEvent {
  return {
    _id: id,
    _creationTime: 1,
    type: "story",
    narrativeLevel: "activity",
    occurredAt: 1_000,
    createdAt: 1,
    title,
    body: `${title} body`,
    checkpointId,
    lat: 47.6,
    lon: -122.3,
  };
}

export const AUTUMN_PIN = pin("pin-autumn", 47.6, -122.3);
export const SUMMER_PIN = pin("pin-summer", 40.7, -74.0);
export const AUTUMN_STORY = story("story-autumn", AUTUMN_PIN._id, "Autumn story");
export const SUMMER_STORY = story("story-summer", SUMMER_PIN._id, "Summer story");
export const LIVE = { lat: 47.62, lon: -122.34 };

export function following(current: CurrentTrip = AUTUMN, extra: Partial<TripContextValue> = {}): Partial<TripContextValue> {
  return {
    role: "traveler",
    currentTrip: current,
    followerTrip: current,
    multiTripEnabled: true,
    viewingMode: "follow_current",
    viewingTripId: current.tripId,
    viewingTrip: { tripId: current.tripId, title: current.title },
    ...extra,
  };
}
export function viewingSummer(extra: Partial<TripContextValue> = {}): Partial<TripContextValue> {
  return { ...following(AUTUMN), viewingMode: "private", viewingTripId: SUMMER.tripId, viewingTrip: SUMMER, ...extra };
}

export let pinsByTrip: Record<string, CheckpointMapPin[] | undefined> = {};
export let latestByTrip: Record<string, LiveTrailSample | null> = {};
// Stable results, as Convex returns them (the sampler effect re-runs when they change identity).
export const LIVE_TRAIL_STATUS = { enabled: true, visibleToFollowers: false };
export const TRAVELER_PREFERENCES = { travelerTimeZone: "UTC" };
export let journalByTrip: Record<string, JournalEvent[] | undefined> = {};
export const useQueryMock = tripConvexReact.useQuery as unknown as Mock<(query: unknown, args: unknown) => unknown>;
export const useMutationMock = tripConvexReact.useMutation as unknown as Mock<(mutation: unknown) => unknown>;
export const tripOf = (args: unknown) => (args as { tripId?: string } | undefined)?.tripId ?? NO_TRIP;

// Paged pins, like Convex's usePaginatedQuery: state is keyed by the request's arguments (a view change starts over and
// drops the old pages), pages are newest-created first, and `results` holds every page that has answered.
export const paginatedRequests: Array<{ ref: unknown; args: unknown; options: unknown }> = [];
export const loadMoreCalls: number[] = [];
/** Pages of a trip that have answered so far (default: every page answers at once). */
export let pinPagesAnswered: Record<string, number> = {};
export function useFakePaginatedQuery(ref: unknown, args: unknown, options: { initialNumItems: number }) {
  const key = args === "skip" ? "skip" : JSON.stringify(args);
  const fresh = { key, sizes: [options.initialNumItems], answered: 0 };
  const [state, setState] = React.useState<{ key: string; sizes: number[]; answered: number }>(fresh);
  const current = state.key === key ? state : fresh;
  React.useEffect(() => {
    paginatedRequests.push({ ref, args, options });
  // One request per argument set, like a new subscription.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Requested pages answer after the render that asked for them, as a subscription does.
  React.useEffect(() => {
    if (current.answered < current.sizes.length) {
      setState({ key, sizes: current.sizes, answered: current.sizes.length });
    }
  }, [current.answered, current.sizes, key]);
  const loadMore = React.useCallback((numItems: number) => {
    loadMoreCalls.push(numItems);
    setState((prev) => {
      const base = prev.key === key ? prev : { key, sizes: [options.initialNumItems], answered: 0 };
      return { ...base, sizes: [...base.sizes, numItems] };
    });
  }, [key, options.initialNumItems]);
  const rows = args === "skip" ? undefined : pinsByTrip[tripOf(args)];
  const answered = Math.min(current.answered, pinPagesAnswered[tripOf(args)] ?? Number.POSITIVE_INFINITY);
  const sizes = current.sizes;
  // Like Convex, `results` keeps its identity until a page changes.
  const paged = React.useMemo(() => {
    if (rows === undefined) return { results: [] as CheckpointMapPin[], offset: 0, total: 0 };
    const ordered = [...rows].sort((a, b) => b.createdAt - a.createdAt);
    const results: CheckpointMapPin[] = [];
    let offset = 0;
    for (let index = 0; index < answered; index += 1) {
      const start = tripState.repeatAtPageBoundary && index > 0 ? offset - 1 : offset;
      results.push(...ordered.slice(start, offset + sizes[index]));
      offset += sizes[index];
    }
    return { results, offset, total: ordered.length };
  }, [rows, answered, sizes]);
  if (rows === undefined || answered === 0) {
    return { results: paged.results, status: "LoadingFirstPage" as const, isLoading: true, loadMore };
  }
  const status = answered < sizes.length
    ? ("LoadingMore" as const)
    : paged.offset >= paged.total ? ("Exhausted" as const) : ("CanLoadMore" as const);
  return { results: paged.results, status, isLoading: status === "LoadingMore", loadMore };
}

export function setupTripQueries() {
  useQueryMock.mockImplementation((query, args) => {
    if (args === "skip") return undefined;
    if (query === tripcastApi.checkpoints.listCheckpointMapPins) return pinsByTrip[tripOf(args)];
    if (query === tripcastApi.journalEvents.listJournalEvents) {
      return tripOf(args) in journalByTrip ? journalByTrip[tripOf(args)] : [];
    }
    if (query === tripcastApi.journalEvents.getJournalUnreadCount) return 0;
    if (query === tripcastApi.liveTrail.travelerGetLiveTrailStatus) return LIVE_TRAIL_STATUS;
    if (query === tripcastApi.liveTrail.getLatestLiveTrailSample) return latestByTrip[tripOf(args)] ?? null;
    if (query === tripcastApi.travelerPreferences.travelerGetPreferences) return TRAVELER_PREFERENCES;
    if (query === tripcastApi.travelerPreferences.followerGetPreferences) return tripState.followerPreferencesValue;
    if (query === tripcastApi.travelerState.travelerGetState) return { state: null, visibility: null };
    if (query === tripcastApi.mysteryMissions.listMysteryMissionMapPins) return { rows: [] };
    if (query === tripcastApi.mysteryMissions.travelerGetNativeMysteryMissionRevision) return tripState.nativeMysteryRevision;
    if (query === tripcastApi.routeVotes.travelerListRouteVotes) return [];
    if (query === tripcastApi.travelFunds.travelerGetConfig) {
      return { enabled: true, featureEnabled: true, startingBudgetUsd: 100, remainingUsd: 75, spentUsd: 25 };
    }
    return null;
  });
}

export const MANIFEST = { revision: 0, ready: false, enabled: false, visible: true, cutoff: null, authorization: "test", ended: false };
export let breadcrumbsByTrip: Record<string, LiveTrailSample[]> = {};

export type PageArgs = { checkpointId?: string; startAt?: number; endAt?: number; direction?: "asc" | "desc" };
export function page(rows: LiveTrailSample[], args: PageArgs) {
  const startAt = args.startAt ?? Number.NEGATIVE_INFINITY;
  const endAt = args.endAt ?? Number.POSITIVE_INFINITY;
  const direction = args.direction ?? "asc";
  const matching = rows
    .filter((row) => row.sampledAt >= startAt && row.sampledAt <= endAt)
    .sort((a, b) => (direction === "asc" ? a.sampledAt - b.sampledAt : b.sampledAt - a.sampledAt));
  return {
    page: matching,
    hasMore: false,
    reachedTrueEnd: true,
    continueCursor: "done",
    effectiveStartAt: Number.isFinite(startAt) ? startAt : null,
    effectiveEndAt: Number.isFinite(endAt) ? endAt : null,
    scanBoundaryAt: matching.at(-1)?.sampledAt ?? (direction === "asc" ? endAt : startAt),
  };
}
export function setupImperativeQueries() {
  mocks.query.mockImplementation(async (query: unknown, args: PageArgs) => {
    if (query === tripcastApi.replayRoutes.manifest) return tripState.manifestFor(tripOf(args));
    if (query === tripcastApi.liveTrail.listReplayLiveTrailSamples) {
      return tripState.breadcrumbPageFor ? tripState.breadcrumbPageFor(tripOf(args), args) : page(breadcrumbsByTrip[tripOf(args)] ?? [], args);
    }
    if (query === tripcastApi.journalEvents.listReplayStoryEvents) return page([], args);
    if (query === tripcastApi.journalEvents.getStoryEventByCheckpoint) return tripState.storyByCheckpoint(args.checkpointId ?? "");
    if (query === tripcastApi.journalEvents.resolveReplayResumeTarget) return tripState.resumeTargetFor(tripOf(args));
    if (query === tripcastApi.mysteryMissions.travelerGetNativeMysteryMissionSync) return { revision: 7, debugIncluded: false };
    return null;
  });
}

export const tripUpdateTravelerLocation = vi.fn();
export const tripRecordLiveTrailSample = vi.fn();
export const tripDeleteBreadcrumb = vi.fn();
export const reopenTrip = vi.fn();
export let emitFix: (lat: number, lon: number) => void = () => {};

export let tripContext: Partial<TripContextValue> = {};
export function Wrapper({ children }: { children: React.ReactNode }) {
  return <TripContextTestProvider value={tripContext}>{children}</TripContextTestProvider>;
}
export function renderMap(
  trip: Partial<TripContextValue>,
  {
    withBridge = false,
    role = "traveler",
    finale = false,
  }: { withBridge?: boolean; role?: "traveler" | "follower"; finale?: boolean } = {},
) {
  tripContext = trip;
  const ui = (
    <>
      {withBridge ? <LivePublishingBridge token={TOKEN} role="traveler" gpsSuppressedUntil={null} /> : null}
      <TripMap token={TOKEN} role={role} finaleReplayActive={finale} />
    </>
  );
  const result = rtlRender(ui, { wrapper: Wrapper });
  return {
    ...result,
    view(next: Partial<TripContextValue>) {
      tripContext = next;
      result.rerender(ui);
    },
  };
}

/** Args of every call of `mock` with `ref` first (compared by identity: the refs are proxies the printer cannot show). */
export const argsOf = (mock: Mock, ref: unknown) => mock.mock.calls.filter(([first]) => first === ref).map(([, args]) => args);
export const tripIdsOf = (mock: Mock, ref: unknown) => argsOf(mock, ref).map(tripOf);
export const pathCalls = () => vi.mocked(useTripPathMocked).mock.calls;
export const lastPath = () => pathCalls().at(-1)!;
export const ids = (rows: unknown) => (rows as Array<{ _id: string }>).map((row) => row._id);
export const travelerMarkers = () => tripMarkerElements.filter((el) => el.className.includes("traveler-location-marker"));
export const accuracySources = () => tripMapInstances.flatMap((map) => map.addSource.mock.calls).filter(([id]) => id === "accuracy-circle");
export const cache = (tripKey: string | null) => getLiveTrailCache(TOKEN, "traveler", tripKey);

export async function startTripReplay() {
  await userEvent.click(screen.getByRole("button", { name: "Replay" }));
  await userEvent.click(await screen.findByRole("button", { name: /Start from beginning/i }));
  return screen.findByRole("group", { name: "Trip Replay" });
}

export function installTripHooks() {
  beforeAll(async () => {
    await loadApp();
  });

beforeEach(async () => {
  await resetLiveTrailCachesForTests();
  vi.clearAllMocks();
  localStorage.clear();
  tripMarkerElements.length = 0;
  tripMapInstances.length = 0;
  voteOverlayOrigins.length = 0;
  checkpointSheetCoordinates.length = 0;
  voteReferenceLocations.length = 0;
  pinsByTrip = { [AUTUMN.tripId]: [AUTUMN_PIN], [SUMMER.tripId]: [SUMMER_PIN], [NO_TRIP]: [], [LEGACY.tripId]: [] };
  latestByTrip = {};
  paginatedRequests.length = 0;
  loadMoreCalls.length = 0;
  pinPagesAnswered = {};
  tripState.repeatAtPageBoundary = false;
  journalByTrip = { [AUTUMN.tripId]: [AUTUMN_STORY], [SUMMER.tripId]: [SUMMER_STORY] };
  breadcrumbsByTrip = {
    [AUTUMN.tripId]: [sample("autumn-crumb-1", 47.61, -122.31, 1_000), sample("autumn-crumb-2", 47.62, -122.32, 9_000)],
    [SUMMER.tripId]: [sample("summer-crumb-1", 40.71, -74.01, 2_000), sample("summer-crumb-2", 40.72, -74.02, 9_500)],
  };
  tripState.manifestFor = async () => MANIFEST;
  tripState.resumeTargetFor = async () => null;
  tripState.storyByCheckpoint = async (checkpointId) =>
    [AUTUMN_STORY, SUMMER_STORY].find((event) => event.checkpointId === checkpointId) ?? null;
  tripState.nativeMysteryRevision = null;
  tripState.followerPreferencesValue = null;
  tripState.breadcrumbPageFor = null;
  mocks.fundsSheetThrows = false;
  mocks.isNativeLocationAvailable.mockReturnValue(false);
  mocks.isAdaptiveLocationAvailable.mockReturnValue(false);
  mocks.configure.mockResolvedValue(undefined);
  mocks.snapshot.mockResolvedValue({ queueRevision: 0, points: [] });
  tripUpdateTravelerLocation.mockResolvedValue(null);
  tripRecordLiveTrailSample.mockResolvedValue(null);
  tripDeleteBreadcrumb.mockResolvedValue({ deleted: 1 });
  reopenTrip.mockResolvedValue(null);
  setupTripQueries();
  setupImperativeQueries();
  useMutationMock.mockImplementation((mutation) => {
    if (mutation === tripcastApi.travelerLocations.updateTravelerLocation) return tripUpdateTravelerLocation;
    if (mutation === tripcastApi.liveTrail.travelerRecordLiveTrailSample) return tripRecordLiveTrailSample;
    if (mutation === tripcastApi.liveTrail.travelerDeleteLiveTrailSamples) return tripDeleteBreadcrumb;
    if (mutation === tripcastApi.endTrip.travelerReopenTrip) return reopenTrip;
    return vi.fn().mockResolvedValue(null);
  });
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      watchPosition: vi.fn((onSuccess: (position: unknown) => void) => {
        emitFix = (lat, lon) => onSuccess({ coords: { latitude: lat, longitude: lon, accuracy: 9 } });
        emitFix(LIVE.lat, LIVE.lon);
        return 42;
      }),
      clearWatch: vi.fn(),
      getCurrentPosition: vi.fn(),
    },
  });
});

afterEach(() => {
  setNativePublishingTags(null);
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
}
