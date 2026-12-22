import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PhotoMetadataConfirm, type PendingPhotoMetadata } from "./PhotoMetadataConfirm";

const show = (pending: PendingPhotoMetadata) =>
  render(<PhotoMetadataConfirm pending={pending} onCancel={vi.fn()} onConfirm={vi.fn()} />);

describe("PhotoMetadataConfirm", () => {
  it("shows a text current location as it is", () => {
    show({ type: "gps", newValue: { lat: 1, lon: 2 }, oldValue: "Not set" });

    expect(screen.getByText("Update location?")).toBeInTheDocument();
    expect(screen.getByText("Not set")).toBeInTheDocument();
  });

  it("shows the current and photo dates", () => {
    show({ type: "date", newValue: "2026-02-03T04:05", oldValue: "2026-01-02T03:04" });

    expect(screen.getByText("Update date/time?")).toBeInTheDocument();
    expect(screen.getByText("2026-01-02T03:04")).toBeInTheDocument();
    expect(screen.getByText("2026-02-03T04:05")).toBeInTheDocument();
  });
});
