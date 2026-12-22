import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DebugLogger } from "../../debug/useDebugLogger";
import { CloakingPinsSheet } from "./CloakingPinsSheet";

vi.mock("convex/react", () => ({
  useQuery: () => [{ _id: "pin1", label: "Home", lat: 0, lon: 0, radiusMeters: 200 }],
  useMutation: () => vi.fn(),
}));

describe("CloakingPinsSheet", () => {
  it("lists each cloaking zone with its radius and a delete button", () => {
    const log = { logInteraction: vi.fn(), error: vi.fn() } as unknown as DebugLogger;
    render(<CloakingPinsSheet token="token" log={log} />);

    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("200 m radius")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete cloaking zone" })).toBeInTheDocument();
  });
});
