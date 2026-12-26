import { render } from "@testing-library/react";
import type maplibregl from "maplibre-gl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const created: { el: HTMLElement; setLngLat: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }[] = [];

vi.mock("maplibre-gl", () => {
  class MockMarker {
    el: HTMLElement;
    setLngLat = vi.fn(() => this);
    remove = vi.fn();
    constructor(options: { element: HTMLElement }) {
      this.el = options.element;
      created.push({ el: this.el, setLngLat: this.setLngLat, remove: this.remove });
    }
    addTo() {
      return this;
    }
    getElement() {
      return this.el;
    }
  }
  return { default: { Marker: MockMarker }, Marker: MockMarker };
});

import { TravelerLocationMarker } from "./TripMapMarkers";

const map = {} as maplibregl.Map;

describe("TravelerLocationMarker persistence", () => {
  beforeEach(() => {
    created.length = 0;
  });

  it("keeps the same element when the position moves", () => {
    const { rerender } = render(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} />);
    rerender(<TravelerLocationMarker map={map} status="live" position={{ lat: 3, lon: 4 }} />);
    expect(created).toHaveLength(1);
    expect(created[0].remove).not.toHaveBeenCalled();
    expect(created[0].setLngLat).toHaveBeenLastCalledWith([4, 3]);
  });

  it("updates the caption on the same element", () => {
    const { rerender } = render(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} />);
    rerender(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} caption="Parked since 9:00 AM" />);
    expect(created[0].el.querySelector("[data-traveler-parked-caption]")?.textContent).toBe("Parked since 9:00 AM");
    rerender(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} caption="Parked since 9:30 AM" />);
    expect(created).toHaveLength(1);
    expect(created[0].el.querySelector("[data-traveler-parked-caption]")?.textContent).toBe("Parked since 9:30 AM");
    rerender(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} caption={null} />);
    expect(created[0].el.querySelector("[data-traveler-parked-caption]")).toBeNull();
    expect(created[0].remove).not.toHaveBeenCalled();
  });

  it("removes the marker only when the position goes away or on unmount", () => {
    const { rerender, unmount } = render(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} />);
    rerender(<TravelerLocationMarker map={map} status="live" position={null} />);
    expect(created[0].remove).toHaveBeenCalledTimes(1);
    rerender(<TravelerLocationMarker map={map} status="live" position={{ lat: 1, lon: 2 }} />);
    expect(created).toHaveLength(2);
    unmount();
    expect(created[1].remove).toHaveBeenCalledTimes(1);
  });

  it.each(["off", "starting", "live", "trouble"] as const)("shows the %s status on the element", (status) => {
    render(<TravelerLocationMarker map={map} status={status} position={{ lat: 1, lon: 2 }} />);
    expect(created[0].el.dataset.status).toBe(status);
  });

  it("changes status on the same element", () => {
    const { rerender } = render(<TravelerLocationMarker map={map} status="starting" position={{ lat: 1, lon: 2 }} />);
    rerender(<TravelerLocationMarker map={map} status="trouble" position={{ lat: 1, lon: 2 }} />);
    expect(created).toHaveLength(1);
    expect(created[0].el.dataset.status).toBe("trouble");
  });

  it("plays one ripple per ripple count increase and none for the count at mount", () => {
    const pos = { lat: 1, lon: 2 };
    const { rerender } = render(<TravelerLocationMarker map={map} status="live" position={pos} rippleCount={4} />);
    const ripples = () => created[0].el.querySelectorAll(".traveler-location-ripple").length;
    expect(ripples()).toBe(0);
    rerender(<TravelerLocationMarker map={map} status="live" position={pos} rippleCount={5} />);
    expect(ripples()).toBe(1);
    rerender(<TravelerLocationMarker map={map} status="live" position={{ lat: 2, lon: 3 }} rippleCount={5} />);
    expect(ripples()).toBe(1);
    created[0].el.querySelector(".traveler-location-ripple")?.dispatchEvent(new Event("animationend"));
    expect(ripples()).toBe(0);
    expect(created).toHaveLength(1);
  });
});
