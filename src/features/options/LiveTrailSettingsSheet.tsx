import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useState, useEffect, useMemo, useRef } from "react";
import { useTripMutation, useTripQuery } from "../../convex/useTrip";
import { PrivateTripTargetLabel, useIsSharedCurrentTrip, usePrivateTripTitle } from "../trips/privateTripView";
import { pinnedTripArgs, useReportTripGone } from "./pinnedTrip";
import {
  Bug,
  Compass,
  Eye,
  Route,
  Trash2,
  Zap,
} from "lucide-react";
import type { DebugLogger } from "../../debug/useDebugLogger";
import { useTheme } from "../../providers/ThemeProvider";
import { tripcastApi } from "../../convex/tripcastApi";
import { useSamplerMode, setSamplerMode, SAMPLER_MODE_INFO, type SamplerMode } from "../../lib/samplerMode";
import { useFixOverlayEnabled, setFixOverlayEnabled } from "../../lib/fixOverlayToggle";
import { BreadcrumbDeleteRow } from "./BreadcrumbDeleteRow";
import { getLiveTrailCache } from "../map/liveTrailCache";
import type {
  LiveTrailDeletePreview,
} from "../../convex/tripcastApi";
import { Button } from "../../components/ui/button";
import { getMapStyleResolution } from "../map/mapService";
import { clearNativeRouteRecord, isAdaptiveLocationAvailable } from "../../native/locationWatcher";
import { detectBrowserTimeZone, formatDateInputValue, formatTimeInputValue, combineDateTime } from "./dateTimeInputs";
import { OptionsSection, OptionsGroup, OptionsIcon, OptionsSwitchRow, OptionsSegmentedControl, OptionsRow } from "./OptionsRows";

type LiveTrailDeleteMode = "range" | "every_other" | "individual";

type LiveTrailPreviewSample = LiveTrailDeletePreview["samples"][number];

export function LiveTrailSettingsSheet({
  token,
  log,
  onLiveGps,
}: {
  token: string;
  log: DebugLogger;
  onLiveGps: () => void;
}) {
  const liveTrailCache = useMemo(() => getLiveTrailCache(token, "traveler"), [token]);
  const samplerMode = useSamplerMode();
  const fixOverlayEnabled = useFixOverlayEnabled();
  const fallbackTimeZone = detectBrowserTimeZone() ?? "UTC";
  // Per-trip: the Live Trail settings and samples belong to a trip. Writes go to the trip captured when this sheet
  // mounted (per open) and the reads are pinned to it. The on-device cache holds the shared current trip's trail only,
  // so it is touched only when a delete went to that trip.
  const setEnabled = useTripMutation(tripcastApi.liveTrail.travelerSetLiveTrailEnabled);
  const setVisibility = useTripMutation(tripcastApi.liveTrail.travelerSetLiveTrailVisibility);
  const deleteRange = useTripMutation(tripcastApi.liveTrail.travelerDeleteLiveTrailRange);
  const deleteSamples = useTripMutation(tripcastApi.liveTrail.travelerDeleteLiveTrailSamples);
  const pin = pinnedTripArgs(setEnabled.target);
  const deleteIsOnSharedTrip = useIsSharedCurrentTrip(deleteRange.target?.tripId ?? null);
  const privateTripTitle = usePrivateTripTitle(deleteRange.target);
  const reportTripGone = useReportTripGone(deleteRange.target);
  const preferences = useTripQuery(tripcastApi.travelerPreferences.travelerGetPreferences, { token, ...pin });
  const status = useTripQuery(tripcastApi.liveTrail.travelerGetLiveTrailStatus, { token, ...pin });

  const timeZone = preferences?.travelerTimeZone ?? fallbackTimeZone;
  const [startDate, setStartDate] = useState(() => formatDateInputValue(Date.now(), fallbackTimeZone));
  const [startTime, setStartTime] = useState(() => "00:00");
  const [endDate, setEndDate] = useState(() => formatDateInputValue(Date.now(), fallbackTimeZone));
  const [endTime, setEndTime] = useState(() => "23:59");
  const [savingField, setSavingField] = useState<"enabled" | "visibility" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteMode, setDeleteMode] = useState<LiveTrailDeleteMode>("range");
  const [individualSelection, setIndividualSelection] = useState<Record<string, boolean>>({});

  const combinedStart = combineDateTime(startDate, startTime);
  const combinedEnd = combineDateTime(endDate, endTime);
  const rangeIsValid = Boolean(startDate && endDate && combinedStart <= combinedEnd);

  const preview = useTripQuery(
    tripcastApi.liveTrail.travelerPreviewLiveTrailDeleteRange,
    rangeIsValid ? { token, startDate: combinedStart, endDate: combinedEnd, timeZone, ...pin } : "skip",
  );

  const enabled = status?.enabled ?? false;
  const visibleToFollowers = status?.visibleToFollowers ?? false;
  const previewCount = preview?.count ?? 0;
  const previewSamples = useMemo(
    () => [...(preview?.samples ?? [])].sort((a, b) => a.sampledAt - b.sampledAt),
    [preview?.samples],
  );
  const selectedSampleIds = useMemo(() => {
    if (deleteMode === "range") return previewSamples.map((sample) => sample._id);
    if (deleteMode === "every_other") {
      if (previewSamples.length <= 2) return [];
      return previewSamples
        .filter((_, index) => index > 0 && index < previewSamples.length - 1 && index % 2 === 1)
        .map((sample) => sample._id);
    }
    return previewSamples
      .filter((sample) => individualSelection[sample._id] === true)
      .map((sample) => sample._id);
  }, [deleteMode, individualSelection, previewSamples]);
  const selectedSampleIdSet = useMemo(() => new Set(selectedSampleIds), [selectedSampleIds]);
  const selectedCount = deleteMode === "range" ? previewCount : selectedSampleIds.length;

  useEffect(() => {
    setIndividualSelection({});
  }, [combinedStart, combinedEnd, deleteMode]);

  useEffect(() => {
    log.logInteraction("live-trail:settings:open");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!rangeIsValid) return;
    log.logInteraction("live-trail:preview:request", {
      startDate: combinedStart,
      endDate: combinedEnd,
      timeZone,
    });
  }, [combinedEnd, combinedStart, log, rangeIsValid, timeZone]);

  function setQuickRange(minutes: number) {
    const now = Date.now();
    const startMs = now - minutes * 60 * 1000;
    setStartDate(formatDateInputValue(startMs, timeZone));
    setStartTime(formatTimeInputValue(startMs, timeZone));
    setEndDate(formatDateInputValue(now, timeZone));
    setEndTime(formatTimeInputValue(now, timeZone));
    log.logInteraction("live-trail:quick-range", { minutes });
  }

  async function handleEnabledChange(nextEnabled: boolean) {
    if (savingField) return;
    setSavingField("enabled");
    setError(null);
    log.logInteraction("live-trail:enabled:change", { enabled: nextEnabled });
    try {
      await setEnabled({ token, enabled: nextEnabled, ...pin });
      log.logInteraction("live-trail:enabled:result", { enabled: nextEnabled, ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      log.error("live-trail:enabled:error", "mutation", { message });
    } finally {
      setSavingField(null);
    }
  }

  async function handleVisibilityChange(nextVisible: boolean) {
    if (savingField) return;
    setSavingField("visibility");
    setError(null);
    log.logInteraction("live-trail:visibility:change", { visible: nextVisible });
    try {
      await setVisibility({ token, visibleToFollowers: nextVisible, ...pin });
      log.logInteraction("live-trail:visibility:result", { visible: nextVisible, ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      log.error("live-trail:visibility:error", "mutation", { message });
    } finally {
      setSavingField(null);
    }
  }

  async function handleDeleteRange() {
    if (savingField || !rangeIsValid || selectedCount === 0) return;
    setSavingField("delete");
    setError(null);
    log.logInteraction("live-trail:delete-range:confirm", {
      startDate: combinedStart,
      endDate: combinedEnd,
      timeZone,
      previewCount,
      selectedCount,
      deleteMode,
    });
    try {
      const result = deleteMode === "range"
        ? await deleteRange({
          token,
          startDate: combinedStart,
          endDate: combinedEnd,
          timeZone,
          ...pin,
        })
        : await deleteSamples({ token, sampleIds: selectedSampleIds, ...pin });
      log.logInteraction("live-trail:delete-range:result", {
        deleted: result.deleted,
        ok: true,
        deleteMode,
      });
      if (!deleteIsOnSharedTrip) {
        // Deleted from another trip than the one Followers see: the cached live trail is untouched.
      } else if (deleteMode === "range" && preview) {
        liveTrailCache.removeRange(preview.startMs, preview.endExclusiveMs);
      } else {
        liveTrailCache.removeIds(selectedSampleIds);
      }
      // The phone's own route record keeps every trip's points (untagged ones under `null`). An older iOS build rejects.
      const recordTripId = deleteRange.target?.tripId ?? null;
      void clearNativeRouteRecord(deleteMode === "range" && preview
        ? { tripId: recordTripId, startMs: preview.startMs, endExclusiveMs: preview.endExclusiveMs }
        : {
          tripId: recordTripId,
          sampledAt: previewSamples.filter((sample) => selectedSampleIdSet.has(sample._id)).map((sample) => sample.sampledAt),
        }).catch(() => {});
      setIndividualSelection({});
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      reportTripGone(e);
      setError(message);
      log.error("live-trail:delete-range:error", "mutation", { message });
    } finally {
      setSavingField(null);
    }
  }

  return (
    <div className="grid gap-8">
      <PrivateTripTargetLabel target={setEnabled.target} />
      <OptionsSection label="Recording">
        <OptionsGroup>
          {isAdaptiveLocationAvailable() ? (
            <OptionsRow
              icon={Compass}
              title="Adaptive Background GPS"
              detail="Adaptive battery use and current tracking mode"
              onClick={() => {
                log.logUi("action:live-gps-settings");
                onLiveGps();
              }}
            />
          ) : null}
          <OptionsSwitchRow
            icon={Route}
            title="Live Trail"
            detail="Records GPS breadcrumbs only while Live is on."
            checked={enabled}
            onChange={handleEnabledChange}
          />
          <OptionsSwitchRow
            icon={Eye}
            title="Show to Followers"
            detail="Followers see an approximate recent route, not precise breadcrumb data."
            checked={visibleToFollowers}
            onChange={handleVisibilityChange}
          />
          <div className="flex flex-col gap-3 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-4">
              <OptionsIcon icon={Zap} />
              <div className="min-w-0 flex-1">
                <div className="text-base font-medium text-[var(--ink-1)]">Sampler</div>
                <div className="text-sm text-[var(--ink-3)]">Controls how often breadcrumbs are saved.</div>
              </div>
            </div>
            <OptionsSegmentedControl
              value={samplerMode}
              options={[
                { value: "relevant", label: "Relevant" },
                { value: "precise", label: "Precise" },
              ]}
              onChange={(value) => setSamplerMode(value as SamplerMode)}
            />
            <div className="rounded-lg bg-[var(--meter-track)]/60 px-3 py-2 text-xs text-[var(--ink-3)]">
              {SAMPLER_MODE_INFO[samplerMode]}
            </div>
          </div>
          <OptionsSwitchRow
            icon={Bug}
            title="Show GPS Fix Overlay"
            detail="Green = emitted breadcrumb. Red = rejected by sampler. Clears after 30 minutes."
            checked={fixOverlayEnabled}
            onChange={setFixOverlayEnabled}
          />
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Delete Trail">
        <OptionsGroup>
          <div className="grid gap-5 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2">
              {[
                { label: "30 min", min: 30 },
                { label: "1 hour", min: 60 },
                { label: "8 hours", min: 480 },
                { label: "24 hours", min: 1440 },
              ].map((range) => (
                <button
                  key={range.label}
                  type="button"
                  onClick={() => setQuickRange(range.min)}
                  className="rounded-full bg-[var(--meter-track)] px-3 py-1 text-xs font-semibold text-[var(--ink-2)] transition-colors hover:bg-[var(--line-soft)]"
                >
                  {range.label}
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <span className="text-sm font-semibold text-[var(--ink-1)]">Start</span>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    className="flex-1 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
                  />
                  <input
                    type="time"
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value)}
                    className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <span className="text-sm font-semibold text-[var(--ink-1)]">End</span>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={endDate}
                    onChange={(event) => setEndDate(event.target.value)}
                    className="flex-1 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
                  />
                  <input
                    type="time"
                    value={endTime}
                    onChange={(event) => setEndTime(event.target.value)}
                    className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-2">
              <label
                htmlFor="live-trail-delete-mode"
                className="text-sm font-semibold text-[var(--ink-1)]"
              >
                Delete mode
              </label>
              <select
                id="live-trail-delete-mode"
                value={deleteMode}
                onChange={(event) => setDeleteMode(event.target.value as LiveTrailDeleteMode)}
                className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
              >
                <option value="range">Delete all breadcrumbs in Range</option>
                <option value="every_other">Delete every other breadcrumb in range</option>
                <option value="individual">Delete individual breadcrumbs</option>
              </select>
            </div>

            <div className="grid gap-2">
              <LiveTrailPreviewMap samples={previewSamples} deletingIds={selectedSampleIdSet} log={log} />
              <p className="text-sm text-[var(--ink-3)]" aria-live="polite">
                {!rangeIsValid
                  ? "Choose an end time after the start time."
                  : preview
                    ? `${selectedCount} of ${previewCount} breadcrumb${previewCount === 1 ? "" : "s"} selected in ${timeZone}.`
                    : `Loading preview in ${timeZone}...`}
              </p>
            </div>

            {deleteMode === "individual" && previewSamples.length > 0 ? (
              <div className="max-h-52 overflow-auto rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)]">
                {previewSamples.map((sample, index) => (
                  <BreadcrumbDeleteRow
                    key={sample._id}
                    index={index}
                    sample={sample}
                    prevSample={index > 0 ? previewSamples[index - 1] : null}
                    timeZone={timeZone}
                    checked={individualSelection[sample._id] === true}
                    onToggle={(checked) =>
                      setIndividualSelection((current) => ({
                        ...current,
                        [sample._id]: checked,
                      }))
                    }
                  />
                ))}
              </div>
            ) : null}

            <Button
              type="button"
              variant="destructive"
              disabled={!rangeIsValid || selectedCount === 0 || savingField === "delete"}
              onClick={() => void handleDeleteRange()}
              className="w-full sm:w-fit"
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden />
              {savingField === "delete" ? "Deleting..." : `Delete ${selectedCount} breadcrumb${selectedCount === 1 ? "" : "s"}${privateTripTitle ? ` from ${privateTripTitle}` : ""}`}
            </Button>

            {error ? <p className="text-xs text-[var(--ink-danger)]" role="alert">{error}</p> : null}
          </div>
        </OptionsGroup>
      </OptionsSection>
    </div>
  );
}

function LiveTrailPreviewMap({
  samples,
  deletingIds,
  log,
}: {
  samples: LiveTrailPreviewSample[];
  deletingIds: Set<string>;
  log: DebugLogger;
}) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const { resolvedMapBase, resolvedTheme } = useTheme();
  const lineColor = resolvedTheme === "constellation" ? "#ffd86a" : "#d92332";
  const retainedColor = "#8a8f98";

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const styleUrl = getMapStyleResolution(resolvedMapBase).styleUrl;
    if (!styleUrl) {
      log.error("minimap:init:missing-style", "map", { resolvedMapBase });
      return;
    }

    log.logMap("minimap:init:start", { styleUrl, resolvedMapBase });
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: styleUrl,
      attributionControl: false,
      interactive: false,
      center: [0, 0],
      zoom: 1,
    });

    map.on("load", () => {
      log.logMap("minimap:load:success");
      setMapLoaded(true);
    });

    map.on("error", (e) => {
      log.error("minimap:error", "map", { error: e.error?.message ?? String(e) });
    });

    mapRef.current = map;

    return () => {
      log.logMap("minimap:remove");
      map.remove();
      mapRef.current = null;
      setMapLoaded(false);
    };
  }, [resolvedMapBase, log]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const sourceId = "trail-preview";
    const lineLayerId = "trail-line";
    const pointLayerId = "trail-points";

    const sorted = [...samples].sort((a, b) => a.sampledAt - b.sampledAt);
    const features: GeoJSON.Feature[] = [];

    if (sorted.length > 1) {
      features.push({
        type: "Feature",
        properties: { kind: "line", selected: sorted.every((s) => deletingIds.has(s._id)) },
        geometry: {
          type: "LineString",
          coordinates: sorted.map((s) => [s.lon, s.lat]),
        },
      });
    }

    sorted.forEach((s) => {
      features.push({
        type: "Feature",
        properties: { kind: "point", selected: deletingIds.has(s._id) },
        geometry: {
          type: "Point",
          coordinates: [s.lon, s.lat],
        },
      });
    });

    const geojson: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features,
    };

    log.logMap("minimap:sync:data", {
      sampleCount: sorted.length,
      hasLine: sorted.length > 1,
      firstCoord: sorted[0] ? [sorted[0].lon, sorted[0].lat] : null,
    });

    const sync = () => {
      if (!map.isStyleLoaded()) {
        log.warn("minimap:sync:skipped-style-not-ready");
        return;
      }

      try {
        const rect = mapContainerRef.current?.getBoundingClientRect();
        log.logMap("minimap:sync:start", { 
          sampleCount: sorted.length,
          width: rect?.width,
          height: rect?.height,
          visible: rect && rect.width > 0 && rect.height > 0
        });

        // Ensure map matches container size
        map.resize();

        if (!map.getSource(sourceId)) {
          log.logMap("minimap:layers:add");
          map.addSource(sourceId, { type: "geojson", data: geojson });
          map.addLayer({
            id: lineLayerId,
            type: "line",
            source: sourceId,
            filter: ["==", ["get", "kind"], "line"],
            layout: { "line-join": "round", "line-cap": "round" },
            paint: {
              "line-color": ["case", ["==", ["get", "selected"], true], lineColor, retainedColor],
              "line-width": 4,
              "line-dasharray": [2, 1],
            },
          });
          map.addLayer({
            id: pointLayerId,
            type: "circle",
            source: sourceId,
            filter: ["==", ["get", "kind"], "point"],
            paint: {
              "circle-radius": 5,
              "circle-color": ["case", ["==", ["get", "selected"], true], "#ffffff", retainedColor],
              "circle-stroke-color": ["case", ["==", ["get", "selected"], true], lineColor, retainedColor],
              "circle-stroke-width": 2,
            },
          });
        } else {
          log.logMap("minimap:layers:update");
          (map.getSource(sourceId) as maplibregl.GeoJSONSource).setData(geojson);
          map.setPaintProperty(lineLayerId, "line-color", ["case", ["==", ["get", "selected"], true], lineColor, retainedColor]);
          map.setPaintProperty(pointLayerId, "circle-color", ["case", ["==", ["get", "selected"], true], "#ffffff", retainedColor]);
          map.setPaintProperty(pointLayerId, "circle-stroke-color", ["case", ["==", ["get", "selected"], true], lineColor, retainedColor]);
        }

        if (sorted.length > 0) {
          if (sorted.length === 1) {
            log.logMap("minimap:jump-to", { lon: sorted[0].lon, lat: sorted[0].lat });
            map.jumpTo({
              center: [sorted[0].lon, sorted[0].lat],
              zoom: 14,
            });
          } else {
            const bounds = new maplibregl.LngLatBounds();
            sorted.forEach((s) => bounds.extend([s.lon, s.lat]));
            log.logMap("minimap:fit-bounds", { bounds: bounds.toArray() });
            map.fitBounds(bounds, { padding: 40, animate: false, maxZoom: 15 });
          }
        }
      } catch (e) {
        log.error("minimap:sync:error", "map", { message: e instanceof Error ? e.message : String(e) });
      }
    };

    let resizeObserver: ResizeObserver | null = null;
    let rafHandle: number | null = null;

    const runOrScheduleSync = () => {
      const container = mapContainerRef.current;
      if (!container) {
        sync();
        return;
      }
      const height = container.getBoundingClientRect().height;
      if (height > 0) {
        sync();
      } else {
        // Container height is 0 (shouldn't normally happen with the wrapper div fix, but guard anyway).
        resizeObserver = new ResizeObserver((entries) => {
          const bcrH = entries[0]?.contentRect.height ?? 0;
          if (bcrH > 0 || container.offsetHeight > 0) {
            resizeObserver?.disconnect();
            resizeObserver = null;
            if (rafHandle !== null) { cancelAnimationFrame(rafHandle); rafHandle = null; }
            sync();
          }
        });
        resizeObserver.observe(container);

        // rAF polling as fallback if ResizeObserver doesn't fire
        const poll = () => {
          if ((mapContainerRef.current?.getBoundingClientRect().height ?? 0) > 0 ||
              (mapContainerRef.current as HTMLElement | null)?.offsetHeight) {
            resizeObserver?.disconnect();
            resizeObserver = null;
            rafHandle = null;
            sync();
          } else {
            rafHandle = requestAnimationFrame(poll);
          }
        };
        rafHandle = requestAnimationFrame(poll);
      }
    };

    if (map.isStyleLoaded()) {
      runOrScheduleSync();
    } else {
      log.logMap("minimap:wait-style-load");
      map.once("load", runOrScheduleSync);
    }

    return () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (rafHandle !== null) { cancelAnimationFrame(rafHandle); rafHandle = null; }
    };
  }, [samples, deletingIds, lineColor, retainedColor, log, mapLoaded]);

  return (
    <div
      role="img"
      aria-label="Live Trail deletion preview map"
      className="relative h-40 w-full overflow-hidden rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)]"
    >
      {/* Wrapper owns the absolute positioning so MapLibre's .maplibregl-map CSS (position:relative) can't collapse it */}
      <div className="absolute inset-0">
        <div ref={mapContainerRef} className="h-full w-full" />
      </div>
      {samples.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-paper)]/50 backdrop-blur-[2px]">
          <p className="font-[var(--font-mono)] text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            No breadcrumbs in range
          </p>
        </div>
      )}
    </div>
  );
}
