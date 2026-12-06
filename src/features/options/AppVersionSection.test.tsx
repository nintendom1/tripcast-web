import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as convexReact from "convex/react";
import { getFunctionName } from "convex/server";

import App from "../../App";
import type { AppVersionStatus } from "../../convex/tripcastApi";
import { AppVersionSection } from "./AppVersionSection";

const client = vi.hoisted(() => ({ query: vi.fn(), mutation: vi.fn(), action: vi.fn() }));
const platform = vi.hoisted(() => ({ native: false }));

vi.mock("convex/react", () => ({
  useConvex: () => client,
  useMutation: vi.fn(),
  useQuery: vi.fn(),
  ConvexProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@capacitor/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@capacitor/core")>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => platform.native } };
});
vi.mock("../../lib/auth", () => ({
  getStoredSession: () => ({ token: "test-token", role: "follower", sessionType: "legacy" }),
  clearStoredSession: vi.fn(),
  setStoredSession: vi.fn(),
}));
vi.mock("../map/TripMap", () => ({ default: () => <div /> }));

const BUILD = "a".repeat(40);
const OTHER = "b".repeat(40);
const BACKEND = "c".repeat(40);
const HOUR = 60 * 60 * 1000;

function status(frontendCommit: string | null = BUILD, version = 4): AppVersionStatus {
  return {
    registered: frontendCommit === null ? null : { version, frontendCommit, backendCommit: BACKEND, registeredAt: 1 },
    runningBackendCommit: BACKEND,
  };
}

const versionCalls = () =>
  client.query.mock.calls.filter(([ref]) => getFunctionName(ref) === "appVersion:getAppVersion").length;
const checkButton = () => screen.getByRole("button", { name: "Check for updates" });
const settled = () => waitFor(() => expect(checkButton()).toBeEnabled());

async function show() {
  const view = render(<AppVersionSection />);
  await settled();
  return view;
}

beforeEach(() => {
  localStorage.clear();
  platform.native = false;
  client.query.mockReset().mockResolvedValue(status());
  vi.stubGlobal("__APP_COMMIT__", BUILD);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AppVersionSection states", () => {
  it("shows the version, short revisions and up to date", async () => {
    await show();
    expect(screen.getByText("Latest release: Tripcast v4")).toBeInTheDocument();
    expect(screen.getByText("Up to date")).toBeInTheDocument();
    expect(screen.getAllByText("aaaaaaa")).toHaveLength(2);
    expect(screen.getByText("ccccccc")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });

  it("offers a confirmed Reload when the web frontend differs", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    client.query.mockResolvedValue(status(OTHER));
    await show();
    expect(screen.getByText("Update available")).toBeInTheDocument();
    expect(screen.getByText("bbbbbbb")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Reload now" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not prompt for a backend-only change", async () => {
    client.query.mockResolvedValue({ ...status(), runningBackendCommit: OTHER });
    await show();
    expect(screen.getByText("Up to date")).toBeInTheDocument();
    expect(screen.queryByText("Update available")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });

  it("sends native builds to TestFlight/Xcode without a reload", async () => {
    platform.native = true;
    client.query.mockResolvedValue(status(OTHER));
    vi.stubGlobal("__APP_TREE__", "mine");
    const history = ["newer", "mine"].map((sha) => ({ commit: { tree: { sha } } }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => history }));
    await show();
    expect(screen.getByText("Update the app from TestFlight/Xcode")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });

  it("labels a dev build and never prompts", async () => {
    vi.stubGlobal("__APP_COMMIT__", "dev");
    client.query.mockResolvedValue(status(OTHER));
    await show();
    expect(screen.getByText("Development build")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });

  it.each([
    ["nothing registered", status(null), "Not yet versioned"],
    ["a frontend from before versioning", status("unknown-pre-v1"), "Latest release: Tripcast v4"],
  ])("cannot verify with %s", async (_name, answer, heading) => {
    client.query.mockResolvedValue(answer);
    await show();
    expect(screen.getByText(heading)).toBeInTheDocument();
    expect(screen.getByText("Unable to verify")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });

  it("reports a failed first check without claiming to be current", async () => {
    client.query.mockRejectedValue(new Error("offline"));
    await show();
    expect(screen.getByText("Version unknown")).toBeInTheDocument();
    expect(screen.getByText(/the update check failed/)).toBeInTheDocument();
    expect(screen.queryByText(/Up to date/)).not.toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it("gives up on a query that never answers", async () => {
    vi.useFakeTimers();
    client.query.mockReturnValue(new Promise(() => {}));
    render(<AppVersionSection />);
    expect(checkButton()).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(checkButton()).toBeEnabled();
    expect(screen.getByText(/the update check failed/)).toBeInTheDocument();
  });

  it("copies the full revisions", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await show();
    await user.click(screen.getByRole("button", { name: "Copy version info" }));
    expect(writeText.mock.calls[0][0]).toContain(`This build: ${BUILD}`);
    expect(writeText.mock.calls[0][0]).toContain(`Backend: ${BACKEND}`);
  });
});

describe("AppVersionSection cooldown", () => {
  it("reuses a check for one hour, across mounts, then checks again", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    (await show()).unmount();
    now.mockReturnValue(1_000_000 + HOUR - 1);
    (await show()).unmount();
    expect(versionCalls()).toBe(1);
    now.mockReturnValue(1_000_000 + HOUR);
    await show();
    expect(versionCalls()).toBe(2);
  });

  it("lets the button bypass the cooldown and restart it", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const view = await show();
    now.mockReturnValue(1_000_000 + HOUR / 2);
    client.query.mockResolvedValue(status(BUILD, 5));
    await userEvent.click(checkButton());
    await screen.findByText("Latest release: Tripcast v5");
    expect(versionCalls()).toBe(2);
    view.unmount();
    now.mockReturnValue(1_000_000 + HOUR + 1);
    await show();
    expect(versionCalls()).toBe(2);
  });

  it("keeps the last good answer when a check fails", async () => {
    await show();
    const saved = JSON.stringify(localStorage);
    client.query.mockRejectedValue(new Error("offline"));
    await userEvent.click(checkButton());
    await screen.findByText(/the update check failed/);
    expect(screen.getByText("Latest release: Tripcast v4")).toBeInTheDocument();
    expect(screen.getByText("Up to date")).toBeInTheDocument();
    expect(JSON.stringify(localStorage)).toBe(saved);
  });

  it("checks again after the build changed instead of trusting the old answer", async () => {
    (await show()).unmount();
    vi.stubGlobal("__APP_COMMIT__", OTHER);
    client.query.mockResolvedValue(status(OTHER, 5));
    await show();
    expect(versionCalls()).toBe(2);
    expect(screen.getByText("Up to date")).toBeInTheDocument();
  });

  it("shares one request between simultaneous mounts", async () => {
    render(<><AppVersionSection /><AppVersionSection /></>);
    await waitFor(() => expect(screen.getAllByText("Latest release: Tripcast v4")).toHaveLength(2));
    expect(versionCalls()).toBe(1);
  });
});

describe("app shell", () => {
  it("asks for the version only once Options opens, with no subscription", async () => {
    vi.mocked(convexReact.useQuery).mockReturnValue({ role: "follower" });
    vi.mocked(convexReact.useMutation).mockReturnValue(vi.fn() as never);
    render(<App convexReady />);
    await act(async () => {});
    document.dispatchEvent(new Event("visibilitychange"));
    expect(versionCalls()).toBe(0);

    await userEvent.click(screen.getByRole("button", { name: /options/i }));
    await settled();
    expect(versionCalls()).toBe(1);
    const subscribed = vi.mocked(convexReact.useQuery).mock.calls.map(([ref]) => getFunctionName(ref));
    expect(subscribed).not.toContain("appVersion:getAppVersion");
  });
});
