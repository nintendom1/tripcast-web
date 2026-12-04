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

export function samePublishingTags(a: PublishingTags, b: PublishingTags): boolean {
  return a?.tripId === b?.tripId && a?.publishingEpoch === b?.publishingEpoch;
}
