import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import * as convexReact from "convex/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import type { AgentRequestView, Role } from "../../convex/tripcastApi";
import { formatActiveUiContextForCopy } from "../../debug/activeUiContext";
import * as authLib from "../../lib/auth";
import ConnectAgentPage, { type ConnectTarget } from "./ConnectAgentPage";

vi.mock("convex/react", () => ({
  useMutation: vi.fn(),
  useQuery: vi.fn(),
  ConvexProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("../../lib/auth", () => ({
  getStoredSession: vi.fn(),
  clearStoredSession: vi.fn(),
  setStoredSession: vi.fn(),
}));

const pending: Extract<AgentRequestView, { status: "pending" }> = {
  status: "pending",
  clientName: "Example Agent",
  clientHost: "agent.example",
  redirectHost: "agent.example",
  existingConnections: [],
  agentLimitReached: false,
};
const redirect = { status: "redirect", redirectUrl: "https://agent.example/done" };

const read = vi.fn();
const approve = vi.fn();
const deny = vi.fn();
const assign = vi.fn();
const onSignInClick = vi.fn();
const onSignOut = vi.fn();
const onClose = vi.fn();

function renderPage(role: Role | null = "traveler", target: ConnectTarget = { requestId: "req-1" }) {
  render(
    <ConnectAgentPage
      target={target}
      session={role ? { token: "test-token", role } : null}
      onSignInClick={onSignInClick}
      onSignOut={onSignOut}
      onClose={onClose}
    />,
  );
}

async function renderCard(view: Partial<typeof pending> = {}) {
  read.mockResolvedValue({ ...pending, ...view });
  renderPage();
  await screen.findByText('"Example Agent" wants to act as you on TripCast.');
}

const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  read.mockResolvedValue(pending);
  approve.mockResolvedValue(redirect);
  deny.mockResolvedValue(redirect);
  vi.mocked(convexReact.useMutation).mockImplementation((reference) => {
    const name = getFunctionName(reference);
    if (name === "agentConnections:travelerReadAgentRequest") return read as never;
    if (name === "agentConnections:travelerApproveAgent") return approve as never;
    if (name === "agentConnections:travelerDenyAgent") return deny as never;
    return vi.fn().mockResolvedValue(null) as never;
  });
  vi.stubGlobal("location", Object.assign(new URL(window.location.href), { assign }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ConnectAgentPage", () => {
  it("shows the connect card with both hosts, no warnings and 90 days selected", async () => {
    await renderCard();

    expect(read).toHaveBeenCalledExactlyOnceWith({ token: "test-token", requestId: "req-1" });
    expect(screen.getByRole("heading", { name: "Connect an AI agent" })).toBeInTheDocument();
    expect(screen.getByText("App").nextSibling).toHaveTextContent("agent.example");
    expect(screen.getByText("Returns to").nextSibling).toHaveTextContent("agent.example");
    expect(screen.getByText("What it reads is sent to the company that runs the agent.")).toBeInTheDocument();
    expect(screen.getByText("Only approve if you just started connecting from this app.")).toBeInTheDocument();
    expect(screen.getByLabelText("Label (optional)")).toHaveAttribute("placeholder", "e.g. Claude Code · laptop");
    expect(screen.getByRole("radiogroup", { name: "Stay connected for" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "90 days" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "30 days" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "until I revoke" })).not.toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/already connected/)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /agent/i })).not.toBeInTheDocument();
  });

  it("warns about a localhost return address on a different site", async () => {
    await renderCard({ redirectHost: "localhost:4000" });

    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      '! This returns to a program on this computer (localhost). Any program here could claim to be "Example Agent".',
      "! The app and the return address are on different sites.",
    ]);
  });

  it("says the agent is already connected", async () => {
    await renderCard({ existingConnections: [{ label: "laptop" }] });

    expect(
      screen.getByText(
        '"Example Agent" is already connected once (laptop). Approving adds another connection and leaves the others.',
      ),
    ).toBeInTheDocument();
  });

  it("offers both sharing choices unticked, apart from the list of what is always read", async () => {
    await renderCard();

    expect(screen.getByText("Reads trips, missions, stories and current location")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Also share my biometrics" })).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Also share my current state (mood, energy and similar)" }),
    ).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Also share my biometrics" })).toHaveAccessibleDescription(
      "Heart rate, sleep, steps, active minutes and your biometrics note. You can change this later in Options → AI agents.",
    );
  });

  it.each([
    ["Also share my biometrics", { allowBiometrics: true }],
    ["Also share my current state (mood, energy and similar)", { allowState: true }],
  ])("sends only the ticked choice: %s", async (name, sent) => {
    await renderCard();
    await userEvent.click(screen.getByRole("checkbox", { name }));
    await click("Approve");

    expect(approve).toHaveBeenCalledExactlyOnceWith({ token: "test-token", requestId: "req-1", period: "90_days", ...sent });
  });

  it("approves with the default period and no label, then returns to the agent", async () => {
    await renderCard();
    await click("Approve");

    expect(approve).toHaveBeenCalledExactlyOnceWith({
      token: "test-token",
      requestId: "req-1",
      period: "90_days",
    });
    expect(screen.getByText("Approved. Returning to agent.example…")).toBeInTheDocument();
    expect(assign).toHaveBeenCalledExactlyOnceWith("https://agent.example/done");
  });

  it("passes the label and chosen period through", async () => {
    await renderCard();
    await userEvent.type(screen.getByLabelText("Label (optional)"), "  laptop ");
    await userEvent.click(screen.getByRole("radio", { name: "until I revoke" }));
    await click("Approve");

    expect(approve).toHaveBeenCalledWith({
      token: "test-token",
      requestId: "req-1",
      period: "until_revoked",
      label: "laptop",
    });
  });

  it("starts the next request unticked", async () => {
    const view = (id: string) => (
      <ConnectAgentPage
        target={{ requestId: id }}
        session={{ token: "test-token", role: "traveler" }}
        onSignInClick={onSignInClick}
        onSignOut={onSignOut}
        onClose={onClose}
      />
    );
    const { rerender } = render(view("req-1"));
    const box = await screen.findByRole("checkbox", { name: "Also share my biometrics" });
    await userEvent.click(box);
    expect(box).toBeChecked();
    rerender(view("req-2"));
    await waitFor(() => expect(read).toHaveBeenCalledWith({ token: "test-token", requestId: "req-2" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Also share my biometrics" })).not.toBeChecked());
    await click("Approve");
    expect(approve).toHaveBeenCalledExactlyOnceWith({ token: "test-token", requestId: "req-2", period: "90_days" });
  });

  it("denies and returns to the agent", async () => {
    await renderCard();
    await click("Deny");

    expect(deny).toHaveBeenCalledExactlyOnceWith({ token: "test-token", requestId: "req-1" });
    expect(approve).not.toHaveBeenCalled();
    expect(screen.getByText("Not connected. Returning to agent.example…")).toBeInTheDocument();
    expect(assign).toHaveBeenCalledExactlyOnceWith("https://agent.example/done");
  });

  it.each(["Approve", "Deny"])("keeps the card and shows an inline error when %s fails", async (name) => {
    approve.mockRejectedValue(new Error("boom"));
    deny.mockRejectedValue(new Error("boom"));
    await renderCard();
    await click(name);

    expect(screen.getByRole("alert")).toHaveTextContent("Action failed. Please try again.");
    expect(screen.getByRole("button", { name })).toBeEnabled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("hides Approve at the agent limit, including from the Enter key", async () => {
    await renderCard({ agentLimitReached: true });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "5 agents are connected. Revoke one first, in Options → AI agents.",
    );
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deny" })).toBeEnabled();
  });

  it("switches to the limit state when approval reports it", async () => {
    approve.mockResolvedValue({ status: "agent_limit" });
    await renderCard();
    await click("Approve");

    expect(screen.getByRole("alert")).toHaveTextContent("5 agents are connected.");
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });

  it("shows the expired state when a decision comes too late", async () => {
    approve.mockResolvedValue({ status: "expired" });
    await renderCard();
    await click("Approve");

    expect(screen.getByText(/This request has expired or was already used/)).toBeInTheDocument();
  });

  it.each([
    ["is expired", () => read.mockResolvedValue({ status: "expired" })],
    ["cannot be read", () => read.mockRejectedValue(new Error("invalid id"))],
  ])("shows the expired state when the request %s", async (_name, arrange) => {
    arrange();
    renderPage();

    expect(
      await screen.findByText("This request has expired or was already used. Start again from your agent."),
    ).toBeInTheDocument();
    await click("Open TripCast");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ["unknown_client", "TripCast does not support or could not verify this app, so nothing was shared."],
    ["busy", "Too many connection attempts. Try again in a few minutes."],
    ["invalid_request", "This request has expired or was already used. Start again from your agent."],
    ["unavailable", "This request has expired or was already used. Start again from your agent."],
  ])("maps the %s error code to its state", (errorCode, copy) => {
    renderPage("traveler", { errorCode });

    expect(screen.getByText(copy)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open TripCast" })).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });

  it("asks a signed-out visitor to sign in without reading the request", async () => {
    renderPage(null);

    expect(
      screen.getByText("Sign in as Traveler to connect an AI agent. You will come back to this request."),
    ).toBeInTheDocument();
    await click("Traveler sign in");
    expect(onSignInClick).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  });

  it("shows a Follower no request details", async () => {
    renderPage("follower");

    expect(
      screen.getByText("Only the Traveler can connect an AI agent. You are signed in as a Follower."),
    ).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    await click("Sign out");
    await click("Open TripCast");
    expect(onSignOut).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows only a notice, with no buttons, inside a frame", () => {
    vi.stubGlobal("top", {});
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent("cannot connect an AI agent from inside another site");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });
});

describe("App connect route", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  function openAt(search: string, storedRole: Role | null) {
    vi.unstubAllGlobals();
    window.history.replaceState({}, "", `/${search}`);
    vi.mocked(authLib.getStoredSession).mockReturnValue(
      storedRole ? { token: "test-token", role: storedRole, sessionType: "legacy" } : null,
    );
    vi.mocked(convexReact.useQuery).mockImplementation((_reference, args?: unknown) =>
      args === "skip" ? undefined : storedRole ? ({ role: storedRole } as never) : undefined,
    );
    render(<App convexReady />);
  }

  it("removes the request from the address bar and still reads it", async () => {
    openAt("?connect=req-1&keep=yes", "traveler");

    expect(await screen.findByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(window.location.search).toBe("?keep=yes");
    expect(read).toHaveBeenCalledWith({ token: "test-token", requestId: "req-1" });
    expect(formatActiveUiContextForCopy()).toContain("Active sheet: ConnectAgentPage");
  });

  it("removes an error code from the address bar", async () => {
    openAt("?connect_error=busy", null);

    expect(await screen.findByText(/Too many connection attempts/)).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("opens Traveler sign in from the signed-out state", async () => {
    openAt("?connect=req-1", null);

    await userEvent.click(await screen.findByRole("button", { name: "Traveler sign in" }));

    expect(await screen.findByRole("dialog", { name: "Traveler sign in" })).toBeInTheDocument();
  });

  it("keeps a request id out of copied debug context", () => {
    window.history.replaceState({}, "", "/?connect=req-1");

    expect(formatActiveUiContextForCopy(null)).not.toContain("req-1");
  });

  it("leaves the page for the app", async () => {
    openAt("?connect_error=busy", null);

    await userEvent.click(await screen.findByRole("button", { name: "Open TripCast" }));

    await waitFor(() => expect(screen.queryByText(/Too many connection attempts/)).not.toBeInTheDocument());
  });
});
