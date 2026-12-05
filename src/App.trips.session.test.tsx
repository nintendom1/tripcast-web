import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { CurrentTrip, EffectiveTrip, TripCard } from "./convex/tripcastApi";
import { getLiveSharingEnabled, setLiveSharingEnabled } from "./lib/liveSharingPreference";
import { getStoredSession, setStoredSession } from "./lib/auth";
import { beginSwitch, getSwitchPending, resetSwitchState } from "./features/trips/tripSwitchState";
import { tokenScope } from "./native/useNativePublishingConfig";
import { createFakeConvexClient, type FakeConvexClient } from "./test/fakeConvexClient";

// W11B: the app shell wires multi-trip. Real providers, the real TripMap (MapLibre mocked), and `convex/react` hook
// semantics over a counting fake client (`src/test/fakeConvexClient.tsx`).

vi.mock("convex/react", async () => (await import("./test/fakeConvexClient")).fakeConvexReact);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("maplibre-gl", () => {
  const control = () => ({ enable: vi.fn(), disable: vi.fn() });
  class MockMap {
    dragPan = control();
    scrollZoom = control();
    boxZoom = control();
    dragRotate = control();
    keyboard = control();
    doubleClickZoom = control();
    touchZoomRotate = control();
    on = vi.fn(() => this);
    off = vi.fn(() => this);
    once = vi.fn(() => this);
    remove = vi.fn();
    addControl = vi.fn();
    addSource = vi.fn();
    addLayer = vi.fn();
    setStyle = vi.fn(() => this);
    fitBounds = vi.fn();
    easeTo = vi.fn();
    jumpTo = vi.fn();
    getLayer = vi.fn(() => false);
    removeLayer = vi.fn();
    getSource = vi.fn(() => false);
    removeSource = vi.fn();
    isStyleLoaded = vi.fn(() => true);
    getZoom = vi.fn(() => 12);
    project = vi.fn(() => ({ x: 0, y: 0 }));
    queryRenderedFeatures = vi.fn(() => []);
    getContainer = vi.fn(() => document.createElement("div"));
  }
  class MockMarker {
    setLngLat = vi.fn(() => this);
    addTo = vi.fn(() => this);
    remove = vi.fn();
    getElement = () => document.createElement("div");
  }
  return { default: { Map: MockMap, Marker: MockMarker, Popup: class {}, NavigationControl: class {} }, Marker: MockMarker };
});

const TOKEN = "token-a";
const AUTUMN = { tripId: "autumn", title: "Autumn 2026" };
const SUMMER = { tripId: "summer", title: "Summer 2026" };

const current = (trip: { tripId: string; title: string }, over: Partial<CurrentTrip> = {}): CurrentTrip => ({
  ...trip,
  lifecycle: "in_progress",
  isLegacy: false,
  revision: 1,
  publishingEpoch: 1,
  epochStartedAt: 0,
  multiTripEnabled: true,
  ...over,
});
const card = (trip: { tripId: string; title: string }, over: Partial<TripCard> = {}): TripCard => ({
  ...trip,
  lifecycle: "in_progress",
  isLegacy: false,
  isCurrent: false,
  revision: 1,
  updatedAt: 0,
  previewStatus: "ready",
  previewVersion: 1,
  storyCount: 0,
  missionCount: 0,
  routeVoteCount: 0,
  ...over,
});

type Server = {
  session: Record<string, unknown> | null | undefined;
  current: CurrentTrip | null | undefined;
  effective: EffectiveTrip | null | undefined;
  cards: TripCard[];
  failing: Record<string, Error>;
};
let server: Server;
let fake: FakeConvexClient;

function startFake() {
  fake = createFakeConvexClient((name) => {
    if (server.failing[name]) return server.failing[name];
    switch (name) {
      case "auth:currentSession":
      case "followers:followerCurrentSession":
        return server.session;
      case "trips:getCurrentTrip":
        return server.current;
      case "followers:getEffectiveTrip":
        return server.effective;
      case "trips:listTravelerTripCards":
        return { page: server.cards, isDone: true, continueCursor: "" };
      default:
        return undefined;
    }
  });
}

async function settle() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
  }
}

async function startApp(role: "traveler" | "follower", token = TOKEN) {
  server.session = { role, sessionId: `session-${token}` };
  setStoredSession({ token, role, sessionType: role === "follower" ? "follower" : "legacy", username: "fan" });
  startFake();
  const view = render(<App convexReady />);
  await settle();
  return view;
}

/** The server changed: every open subscription reads its answer again. */
async function serverChanged() {
  await act(async () => fake.update());
  await settle();
}

const watched = (name: string) => fake.active().filter((s) => s.name === name).map((s) => s.args);
const sent = (name: string) => fake.log.filter((r) => r.name === name).map((r) => r.args);
const identityKey = (token: string) => `tripcast.live-publishing.identity.${tokenScope(token)}`;
const epochKey = (token: string) => `tripcast.live-sharing.last-epoch.${tokenScope(token)}`;

async function openPrivatelyFromPane(trip: { title: string }) {
  await userEvent.click(await screen.findByRole("button", { name: /^TripCast: Trips/ }));
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(`^${trip.title}`) }));
  await userEvent.click(await screen.findByRole("button", { name: "Open privately" }));
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setLiveSharingEnabled(false);
  resetSwitchState();
  server = { session: undefined, current: undefined, effective: undefined, cards: [], failing: {} };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("while the trip subscription fails (pinned as it behaves today)", { timeout: 20_000 }, () => {
  it("a private view drops to the current trip, the Trips button and banner hide, and Stop stays reachable in the map's Live control", async () => {
    server.current = current(AUTUMN);
    server.cards = [card(AUTUMN, { isCurrent: true }), card(SUMMER)];
    await startApp("traveler");
    await openPrivatelyFromPane(SUMMER);
    act(() => setLiveSharingEnabled(true));
    vi.spyOn(console, "error").mockImplementation(() => {});

    server.failing["trips:getCurrentTrip"] = new Error("trip state unavailable");
    await serverChanged();
    // The context goes inert: no private view, no Trips button or banner, and nothing names a trip any more.
    expect(screen.queryByRole("button", { name: /^TripCast: Trips/ })).toBeNull();
    expect(screen.queryByText(/privately/)).toBeNull();
    expect(fake.active().filter((s) => s.args.tripId === "summer")).toEqual([]);
    expect(watched("ticker:getTickerSettings")).toEqual([{ token: TOKEN }]);
    // The map stays up and its own Live control still stops sharing.
    expect(screen.queryByText("The map could not load.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Stop sharing live location", pressed: true }));
    expect(getLiveSharingEnabled()).toBe(false);

    // Back online: the retry subscribes again (the query's own hooks ran on every failing render, so the hook order
    // never changed) and the Trips button returns on the current trip.
    delete server.failing["trips:getCurrentTrip"];
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await settle();
    expect(screen.getByRole("button", { name: "TripCast: Trips" })).toBeInTheDocument();
    expect(watched("trips:getCurrentTrip")).toEqual([{ token: TOKEN }]);
  });
});

describe("leaving a session clears its publishing identity and switch state (item 2)", { timeout: 20_000 }, () => {
  beforeEach(() => {
    server.current = current(AUTUMN, { publishingEpoch: 3 });
  });

  async function signedInWithIdentity() {
    await startApp("traveler");
    await waitFor(() => expect(localStorage.getItem(identityKey(TOKEN))).toContain("autumn"));
    expect(localStorage.getItem(epochKey(TOKEN))).toBe("3");
    act(() => {
      beginSwitch("summer");
    });
  }

  function expectLeft() {
    expect(localStorage.getItem(identityKey(TOKEN))).toBeNull();
    expect(localStorage.getItem(epochKey(TOKEN))).toBeNull();
    expect(getSwitchPending()).toBe(false);
    expect(getStoredSession()).toBeNull();
  }

  it("Sign out in Options", async () => {
    await signedInWithIdentity();
    await userEvent.click(screen.getByRole("button", { name: "Options" }));
    await userEvent.click(await screen.findByRole("button", { name: /sign out/i }));
    await settle();
    expectLeft();
    expect(sent("auth:signOut")).toEqual([{ token: TOKEN }]);
  });

  it("a token the server no longer accepts", async () => {
    await signedInWithIdentity();
    server.session = null;
    await serverChanged();
    expectLeft();
  });

  it("Emergency Reset that logs everyone off", async () => {
    await signedInWithIdentity();
    await userEvent.click(screen.getByRole("button", { name: "Options" }));
    await userEvent.click(await screen.findByRole("button", { name: /emergency reset/i }));
    await userEvent.click(await screen.findByRole("checkbox", { name: /log everyone off/i }));
    await userEvent.click(screen.getByRole("button", { name: "Erase ALL trips" }));
    await userEvent.type(screen.getByRole("textbox"), "ERASE ALL TRIPS");
    await userEvent.click(screen.getByRole("button", { name: "Erase ALL trips" }));
    await settle();
    expectLeft();
  });

  it("Sign out from a session check that hangs", async () => {
    await signedInWithIdentity();
    const view = screen.getByRole("button", { name: "Options" });
    expect(view).toBeInTheDocument();
    // Relaunch: the identity is still on the device, and this time the session check never answers.
    server.session = undefined;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const relaunched = render(<App convexReady />);
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    fireEvent.click(within(relaunched.container).getByRole("button", { name: /sign out/i }));
    vi.useRealTimers();
    await settle();
    expectLeft();
  });

  it("the next account starts on its own current trip and never hears about the previous account's switch", async () => {
    server.cards = [card(AUTUMN, { isCurrent: true }), card(SUMMER)];
    const first = await startApp("traveler");
    await openPrivatelyFromPane(SUMMER);
    await userEvent.click(screen.getByRole("button", { name: "Options" }));
    await userEvent.click(await screen.findByRole("button", { name: /sign out/i }));
    await settle();
    first.unmount();

    // Account B on the same device: its own trip, at another epoch.
    server.current = current({ tripId: "winter", title: "Winter 2027" }, { publishingEpoch: 9 });
    await startApp("traveler", "token-b");
    // Not private, not switching: the bare name. The pane names the trip.
    expect(await screen.findByRole("button", { name: "TripCast: Trips" })).not.toHaveAttribute("aria-busy");
    expect(screen.queryByText(/changed on another device|privately|Switching…/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "TripCast: Trips" }));
    expect(await screen.findByText(/You are viewing:/)).toHaveTextContent("You are viewing: Winter 2027");
  });
});

/**
 * A finger tap whose compatibility mouse events never come (pointer and click only). A non-modal pane takes the
 * mousedown of a full tap as an outside press and closes itself; without it, only the one-pane rule
 * (`paneExclusion.ts`) can close the other pane, so these tests see that rule alone.
 */
function tapWithoutMouseEvents(element: Element) {
  fireEvent.pointerDown(element, { pointerType: "touch", button: 0, isPrimary: true });
  fireEvent.pointerUp(element, { pointerType: "touch", button: 0, isPrimary: true });
  fireEvent.click(element, { button: 0 });
}

const dockButton = (name: string) =>
  within(screen.getByRole("navigation", { name: "Map sections" })).getByRole("button", { name });

describe("one bottom pane at a time: the Trips pane and the Dock panes (real TripMap)", { timeout: 20_000 }, () => {
  beforeEach(() => {
    server.current = current(AUTUMN);
    server.cards = [card(AUTUMN, { isCurrent: true }), card(SUMMER)];
  });

  it("opening Journal closes the Trips pane", async () => {
    await startApp("traveler");
    await userEvent.click(screen.getByRole("button", { name: "TripCast: Trips" }));
    await screen.findByRole("dialog", { name: "Trips" });

    tapWithoutMouseEvents(dockButton("Journal"));
    await settle();
    expect(await screen.findByRole("dialog", { name: "Journal" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Trips" })).toBeNull());
    expect(screen.getByRole("button", { name: "TripCast: Trips" })).toHaveAttribute("aria-expanded", "false");
  });

  it("opening the Trips pane closes Journal", async () => {
    await startApp("traveler");
    await userEvent.click(dockButton("Journal"));
    await screen.findByRole("dialog", { name: "Journal" });

    tapWithoutMouseEvents(screen.getByRole("button", { name: "TripCast: Trips" }));
    await settle();
    expect(await screen.findByRole("dialog", { name: "Trips" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull());
    expect(dockButton("Journal")).toHaveAttribute("aria-pressed", "false");
  });

  it("with ordinary clicks the same holds both ways", async () => {
    await startApp("traveler");
    await userEvent.click(screen.getByRole("button", { name: "TripCast: Trips" }));
    await screen.findByRole("dialog", { name: "Trips" });
    await userEvent.click(dockButton("Journal"));
    await settle();
    expect(await screen.findByRole("dialog", { name: "Journal" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Trips" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "TripCast: Trips" }));
    await settle();
    expect(await screen.findByRole("dialog", { name: "Trips" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull());
  });
});
