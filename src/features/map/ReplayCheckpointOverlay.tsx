import { useEffect, useMemo, useRef } from "react";
import { tripcastApi } from "../../convex/tripcastApi";
import { useTripQuery } from "../../convex/useTrip";
import { useDebugLogger } from "../../debug/useDebugLogger";
import { cn } from "../../lib/utils";
import ReplayPoiCard from "./ReplayPoiCard";
import type { ReplayPin } from "./replaySession";

export function ReplayCheckpointOverlay({
  pin,
  note,
  onClick,
  token,
  finale = false,
  transitionScale = 1,
}: {
  pin: ReplayPin;
  note?: string;
  onClick: () => void;
  token: string;
  finale?: boolean;
  transitionScale?: number;
}) {
  const log = useDebugLogger("ReplayCheckpointOverlay", "src/features/map/ReplayCheckpointOverlay.tsx");
  // Performance instrumentation only — refs so timing capture doesn't trigger renders.
  const metricsRef = useRef<{ startAt: number; urlReadyAt?: number; imageId?: string } | null>(null);

  useEffect(() => {
    metricsRef.current = pin.imageId ? { startAt: performance.now(), imageId: pin.imageId } : null;
  }, [pin.eventId, pin.imageId]);

  const image = useTripQuery(
    tripcastApi.replayImages.resolveUrl,
    pin.imageId ? { token, imageId: pin.imageId, context: "replay" } : "skip",
  );
  const imageUrl = image?.url;

  useEffect(() => {
    const m = metricsRef.current;
    if (imageUrl && m && !m.urlReadyAt) m.urlReadyAt = performance.now();
  }, [imageUrl]);

  // Stable scrapbook tilt in [-2, 2] degrees, seeded by the pin so it doesn't
  // jitter as the card re-renders.
  const tilt = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < pin.eventId.length; i++) {
      hash = (hash * 31 + pin.eventId.charCodeAt(i)) | 0;
    }
    return ((Math.abs(hash) % 41) - 20) / 10;
  }, [pin.eventId]);

  // Fixed band, decoupled from the pin's screen position so it never drifts when
  // the user pans and never collides with the chrome. z below the dock/HUD so
  // they always win if they ever overlap. The card is anchored by its bottom
  // edge so it grows upward (away from the pin) when a photo is present, sitting
  // just above the camera-centered pin:
  // - Normal replay: pin centers ~0.62 of the band above the HUD.
  // - Finale: pin centers in the band between the finale header and the credits
  //   banner, so the card tucks into the open space above it.
  const bandClass = finale ? "bottom-[68%]" : "bottom-[52%]";
  return (
    <div
      data-replay-poi=""
      data-fold-segment="poi"
      className={cn("pointer-events-none absolute inset-x-0 z-[19] flex justify-center px-4", bandClass)}
    >
      <ReplayPoiCard
        imageUrl={imageUrl}
        photoPending={!!pin.imageId && !imageUrl}
        title={pin.title || "Checkpoint"}
        note={note}
        tilt={tilt}
        onClick={onClick}
        transitionScale={transitionScale}
        onImageLoad={(w, h) => {
          const m = metricsRef.current;
          const now = performance.now();
          const totalMs = m ? Math.round(now - m.startAt) : undefined;
          const urlFetchMs = m?.urlReadyAt ? Math.round(m.urlReadyAt - m.startAt) : undefined;
          const downloadMs = m?.urlReadyAt ? Math.round(now - m.urlReadyAt) : undefined;
          log.logPerformance("story-image:render", {
            source: "replay",
            totalMs,
            urlFetchMs,
            downloadMs,
            naturalWidth: w,
            naturalHeight: h,
            eventId: pin.eventId,
          });
        }}
      />
    </div>
  );
}
