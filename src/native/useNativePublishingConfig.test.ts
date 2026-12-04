import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNativePublishingConfig, type PublishingIdentity } from "./useNativePublishingConfig";

const configure = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const server = vi.hoisted(() => ({ zones: undefined as unknown[] | undefined }));

vi.mock("./locationWatcher", () => ({
  configureNativeLocationPublishing: configure,
  isAdaptiveLocationAvailable: () => true,
  retryNativeLocationTracking: () => Promise.resolve(),
}));
vi.mock("convex/react", () => ({ useQuery: () => server.zones }));
vi.mock("../convex/useTrip", () => ({ useTripQuery: () => undefined }));

const IDENTITY: PublishingIdentity = { pending: false, tags: null };

function renderConfig() {
  return renderHook(() =>
    useNativePublishingConfig({ token: "token-1", role: "traveler", gpsSuppressedUntil: null }, IDENTITY),
  );
}

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.invalid");
  localStorage.clear();
  configure.mockClear();
  server.zones = undefined;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("useNativePublishingConfig cloaking zones", () => {
  it("pushes nothing while the zones are loading, then pushes them once loaded", () => {
    const { rerender } = renderConfig();
    expect(configure).not.toHaveBeenCalled();

    server.zones = [{ _id: "pin-1", lat: 1, lon: 2, radiusMeters: 300 }];
    rerender();
    expect(configure).toHaveBeenCalledTimes(1);
    expect(configure).toHaveBeenCalledWith(
      expect.objectContaining({ cloakZones: [{ lat: 1, lon: 2, radiusMeters: 300 }] }),
    );
  });

  it("pushes an empty zone list once it has loaded", () => {
    const { rerender } = renderConfig();
    server.zones = [];
    rerender();
    expect(configure).toHaveBeenCalledTimes(1);
    expect(configure).toHaveBeenCalledWith(expect.objectContaining({ cloakZones: [] }));
  });
});
