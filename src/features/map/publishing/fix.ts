export type PublishingTags = { tripId: string; publishingEpoch: number } | null;

export type FixSource = "native-watch" | "browser-watch" | "stale-probe" | "overlay-probe" | "launch-probe";

export type Fix = {
  lat: number;
  lon: number;
  accuracy?: number;
  speed?: number;
  /** When the position was captured (epoch ms), not when it was delivered or sent. */
  capturedAt: number;
  source: FixSource;
  /** The publishing trip and epoch when the fix was handled; a fix is only ever sent under these. */
  tags: PublishingTags;
};

export function fixFromBrowserPosition(pos: GeolocationPosition, source: FixSource, tags: PublishingTags): Fix {
  const { latitude, longitude, accuracy, speed } = pos.coords;
  return {
    lat: latitude,
    lon: longitude,
    accuracy: accuracy ?? undefined,
    speed: typeof speed === "number" && speed >= 0 ? speed : undefined,
    capturedAt: Number.isFinite(pos.timestamp) ? pos.timestamp : Date.now(),
    source,
    tags,
  };
}

export function fixFromNative(
  native: { lat: number; lon: number; accuracy?: number; speed?: number; at: number },
  tags: PublishingTags,
): Fix {
  const { lat, lon, accuracy, speed, at } = native;
  return { lat, lon, accuracy, speed, capturedAt: at, source: "native-watch", tags };
}

/**
 * The retry id (`clientSampleId`) of one emitted send. It is made once, into the mutation's arguments, so Convex's
 * own replay after a reconnect carries the same one; anything else that re-sends those arguments must keep it.
 */
export function newClientSampleId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function samePublishingTags(a: PublishingTags, b: PublishingTags): boolean {
  return a?.tripId === b?.tripId && a?.publishingEpoch === b?.publishingEpoch;
}
