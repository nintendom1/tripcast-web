import { useState, useEffect, useMemo } from "react";
import { useTripMutation, useTripQuery } from "../../convex/useTrip";
import { PrivateTripTargetLabel, useIsSharedCurrentTrip } from "../trips/privateTripView";
import { useOptionalTripContext } from "../../providers/TripContextProvider";
import { pinnedTripArgs, useReportTripGone } from "./pinnedTrip";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import {
  Eye,
  EyeOff,
  Shield,
} from "lucide-react";
import type { DebugLogger } from "../../debug/useDebugLogger";
import { tripcastApi } from "../../convex/tripcastApi";
import { Button } from "../../components/ui/button";
import { useFollowerCutoffPreview } from "./followerCutoffPreview";
import { detectBrowserTimeZone, formatDateInputValue, formatTimeInputValue } from "./dateTimeInputs";
import { OptionsSection, OptionsGroup, OptionsIcon, OptionsSwitchRow } from "./OptionsRows";

dayjs.extend(utc);
dayjs.extend(timezone);

export function FollowerCutoffSection({ token, log }: { token: string; log: DebugLogger }) {
  // Per-trip: the cutoff belongs to a trip. This section mounts per open, so the write is pinned to the trip shown when
  // it opened and every read here is pinned to that same trip.
  const updatePreferences = useTripMutation(tripcastApi.travelerPreferences.travelerUpdatePreferences);
  const pin = pinnedTripArgs(updatePreferences.target);
  const reportCutoffGone = useReportTripGone(updatePreferences.target);
  const preferences = useTripQuery(tripcastApi.travelerPreferences.travelerGetPreferences, { token, ...pin });
  const oldestContent = useTripQuery(tripcastApi.travelerPreferences.travelerGetOldestContent, { token, ...pin });
  // "Use now as cutoff" only makes sense for the trip Followers see right now: decided from the trip the write goes to,
  // compared by id with the shared current trip (any lifecycle), never from the current view.
  const onSharedTrip = useIsSharedCurrentTrip(updatePreferences.target?.tripId ?? null);
  const sharedTripTitle = useOptionalTripContext().currentTrip?.title ?? "the current trip";
  const nowGate = onSharedTrip
    ? { allowed: true, reason: null }
    : { allowed: false, reason: `Return to ${sharedTripTitle} to use now as the cutoff` };
  const preview = useFollowerCutoffPreview("traveler", token, updatePreferences.target?.tripId);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cutoffAt = preferences?.followerContentCutoffAt;
  const enabled = preferences?.followerContentCutoffEnabled ?? false;
  const timeZone = preferences?.travelerTimeZone ?? detectBrowserTimeZone() ?? "UTC";

  const [date, setDate] = useState("");
  const [time, setTime] = useState("");

  // Sync pickers from server. Run when the saved value or timezone changes so
  // mutations from other clients reflect immediately.
  useEffect(() => {
    if (cutoffAt) {
      setDate(formatDateInputValue(cutoffAt, timeZone));
      setTime(formatTimeInputValue(cutoffAt, timeZone));
    } else {
      setDate("");
      setTime("");
    }
  }, [cutoffAt, timeZone]);

  const previewCutoffMs = useMemo(() => {
    if (!date || !time) return null;
    const dt = dayjs.tz(`${date}T${time}`, timeZone);
    const ms = dt.valueOf();
    return Number.isFinite(ms) ? ms : null;
  }, [date, time, timeZone]);

  const countsSkip = !enabled || previewCutoffMs === null;
  const counts = useTripQuery(
    tripcastApi.travelerPreferences.travelerCountContentBeforeCutoff,
    countsSkip ? "skip" : { token, cutoffAt: previewCutoffMs as number, ...pin },
  );

  useEffect(() => {
    log.logInteraction("follower-cutoff:open");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleToggle(nextEnabled: boolean) {
    setError(null);
    setSaving(true);
    log.logInteraction("follower-cutoff:toggle", { enabled: nextEnabled });
    try {
      await updatePreferences({ token, followerContentCutoffEnabled: nextEnabled, ...pin });
    } catch (e) {
      reportCutoffGone(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    setError(null);
    setSaving(true);
    log.logInteraction("follower-cutoff:save", { date, time, timeZone });
    try {
      let nextCutoffAt: number | null = null;
      if (date && time) {
        const dt = dayjs.tz(`${date}T${time}`, timeZone);
        nextCutoffAt = dt.valueOf();
      }
      await updatePreferences({ token, followerContentCutoffAt: nextCutoffAt, ...pin });
    } catch (e) {
      reportCutoffGone(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function handleUseOldest() {
    if (!oldestContent) return;
    setDate(formatDateInputValue(oldestContent.timestamp, timeZone));
    setTime(formatTimeInputValue(oldestContent.timestamp, timeZone));
    log.logInteraction("follower-cutoff:use-oldest", {
      sourceType: oldestContent.sourceType,
      timestamp: oldestContent.timestamp,
    });
  }

  function handleUseNow() {
    if (!nowGate.allowed) return;
    const now = Date.now();
    setDate(formatDateInputValue(now, timeZone));
    setTime(formatTimeInputValue(now, timeZone));
    log.logInteraction("follower-cutoff:use-now", { timestamp: now });
  }

  const savedFormatted = cutoffAt ? dayjs.tz(cutoffAt, timeZone).format("MMM D, YYYY h:mm A z") : null;
  const previewFormatted = previewCutoffMs ? dayjs.tz(previewCutoffMs, timeZone).format("MMM D, YYYY h:mm A z") : null;
  const oldestFormatted = oldestContent
    ? dayjs.tz(oldestContent.timestamp, timeZone).format("MMM D, YYYY h:mm A z")
    : null;
  const pickerEditedSinceSave = previewCutoffMs !== null && previewCutoffMs !== cutoffAt;

  return (
    <div className="grid gap-6">
      <PrivateTripTargetLabel target={updatePreferences.target} />
      <OptionsSection label="About">
        <OptionsGroup>
          <div className="grid gap-3 p-4 sm:p-5">
            <div className="flex items-start gap-4">
              <OptionsIcon icon={Shield} />
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-[var(--ink-1)]">Follower content cutoff</p>
                <p className="text-sm text-[var(--ink-3)]">
                  Hide trip content from before a chosen date/time from Followers. Hidden
                  content is not deleted &mdash; you can change or remove the cutoff at any time
                  and Followers will see it again instantly. Achievement points already
                  earned are never removed.
                </p>
              </div>
            </div>
          </div>
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Enable">
        <OptionsGroup>
          <OptionsSwitchRow
            icon={enabled ? EyeOff : Eye}
            title={enabled ? "Cutoff enabled" : "Cutoff disabled"}
            detail={
              enabled
                ? "Followers see only content at or after the cutoff."
                : "All trip content is visible to Followers."
            }
            checked={enabled}
            onChange={(checked) => { void handleToggle(checked); }}
          />
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Cutoff date and time">
        <OptionsGroup>
          <div className="grid gap-4 p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <label
                  htmlFor="cutoff-date"
                  className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-3)]"
                >
                  Date
                </label>
                <input
                  id="cutoff-date"
                  type="date"
                  value={date}
                  disabled={!enabled || saving}
                  onChange={(e) => setDate(e.target.value)}
                  className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)] disabled:opacity-60"
                />
              </div>
              <div className="grid gap-2">
                <label
                  htmlFor="cutoff-time"
                  className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-3)]"
                >
                  Time
                </label>
                <input
                  id="cutoff-time"
                  type="time"
                  value={time}
                  disabled={!enabled || saving}
                  onChange={(e) => setTime(e.target.value)}
                  className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)] disabled:opacity-60"
                />
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={!enabled || saving || !date || !time || !pickerEditedSinceSave}
              onClick={() => { void handleSave(); }}
              className="w-full sm:w-fit"
            >
              {saving ? "Saving..." : "Save cutoff"}
            </Button>

            {error ? (
              <p className="text-xs text-[var(--ink-danger)]" role="alert">{error}</p>
            ) : null}
          </div>
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Status">
        <OptionsGroup>
          <div className="grid gap-2 p-4 text-sm text-[var(--ink-3)] sm:p-5">
            <p>
              <span className="font-semibold text-[var(--ink-1)]">Current cutoff: </span>
              {enabled && savedFormatted
                ? savedFormatted
                : !enabled && savedFormatted
                  ? `Disabled (saved: ${savedFormatted})`
                  : "None"}
            </p>
            {enabled && previewCutoffMs !== null ? (
              <p>
                <span className="font-semibold text-[var(--ink-1)]">Hiding from Followers: </span>
                {counts === undefined
                  ? "Counting..."
                  : `${counts.stories} Stories · ${counts.missions} Missions · ${counts.routeVotes} Route Votes · ${counts.trailSamples} Trail samples`}
                {pickerEditedSinceSave ? ` (preview at ${previewFormatted})` : null}
              </p>
            ) : null}
            <p>
              <span className="font-semibold text-[var(--ink-1)]">Oldest item: </span>
              {oldestContent === undefined
                ? "Loading..."
                : oldestContent === null
                  ? "No trip content yet."
                  : `${oldestFormatted} (${oldestContent.sourceType === "story" ? "Story" : "Mission"})`}
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              {oldestContent ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!enabled || saving}
                  onClick={handleUseOldest}
                  className="text-xs"
                >
                  Use oldest as cutoff
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                disabled={!enabled || saving || !nowGate.allowed}
                onClick={handleUseNow}
                className="text-xs"
              >
                Use now as cutoff
              </Button>
            </div>
            {nowGate.reason ? <p className="text-xs text-[var(--ink-3)]">{nowGate.reason}</p> : null}
          </div>
        </OptionsGroup>
      </OptionsSection>

      {preview.available ? (
        <OptionsSection label="Your view">
          <OptionsGroup>
            <OptionsSwitchRow
              icon={Eye}
              title="Show all"
              detail="By default your own view is filtered to match what Followers see. Turn this on to bypass the cutoff and reach pre-cutoff content for admin, export, or debug. Per-tab only — closing the tab or starting a new session restores the filtered view."
              checked={preview.showAll}
              onChange={(next) => {
                log.logInteraction("follower-cutoff:show-all-toggle", { showAll: next });
                preview.setShowAll(next);
              }}
            />
          </OptionsGroup>
        </OptionsSection>
      ) : null}
    </div>
  );
}
