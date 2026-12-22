import React, { Suspense, useEffect, useState } from "react";
import { useConvex, useQuery } from "convex/react";
import {
  tripcastApi,
  type AddCheckpointArgs,
  type BadgeType,
  type Transaction,
} from "../../convex/tripcastApi";
import { useDebugLogger } from "../../debug/useDebugLogger";
import { useBackgroundSave } from "../../providers/BackgroundSaveProvider";
import { useTripContext } from "../../providers/TripContextProvider";
import { uploadStoryImage, type StoryImageDraft } from "../journal/storyImageUpload";
import LinkedTransactionsSection from "../travelfunds/LinkedTransactionsSection";
import {
  MOOD_LABELS,
  MOOD_VALUES,
  ENERGY_LABELS,
  ENERGY_VALUES,
  STOMACH_LABELS,
  STOMACH_VALUES,
  STRESS_LABELS,
  STRESS_VALUES,
  SCHEDULE_LABELS,
  SCHEDULE_VALUES,
} from "../travelstate/travelerStateUtils";
import type { TripTarget } from "../trips/tripTypes";
import type { CheckpointPrefill, SelectedCoordinate } from "./AddCheckpointSheet";
import type { DebugOpenSource } from "./tripMapTypes";

const AddCheckpointSheet = React.lazy(() => import("./AddCheckpointSheet"));

/** A Story form's prefill; a mission completion also carries the trip its mission was shown on (`trip`). */
export type StoryPrefill = CheckpointPrefill & { trip?: TripTarget | null };

export function ConvexCheckpointSheet({
  selectedCoordinate,
  token,
  onClose,
  prefill,
  prefillImage,
  onCheckpointCreated,
  onBack,
  setSelectedCoordinate,
  centerMapOnCoordinate,
  debugSource,
  onSaveQueued,
}: {
  selectedCoordinate: SelectedCoordinate | null;
  token: string;
  onClose: () => void;
  prefill?: StoryPrefill;
  prefillImage?: StoryImageDraft;
  onCheckpointCreated?: (id: string, prefill?: CheckpointPrefill) => void;
  onBack?: () => void;
  setSelectedCoordinate: (coord: SelectedCoordinate | null) => void;
  centerMapOnCoordinate: (coord: { lat: number; lon: number }) => void;
  debugSource?: DebugOpenSource;
  onSaveQueued?: () => void;
}) {
  const log = useDebugLogger("ConvexCheckpointSheet", "src/features/map/ConvexCheckpointSheet.tsx");
  const bgSave = useBackgroundSave();
  const convex = useConvex();
  // The trip this Story writes to (rule 3), captured when the form OPENS: a mission completion brings the trip its
  // mission was shown on, any other Story takes the trip on screen at that moment. It is kept until the form closes,
  // whatever the view does meanwhile (Return to current, a switch from another device), and stamped on the queued save.
  // Multi-trip off: `null`, so the save is untagged as today.
  const { viewingTrip } = useTripContext();
  const formOpen = selectedCoordinate !== null;
  const [openedOn, setOpenedOn] = useState<{ open: boolean; trip: TripTarget | null }>({ open: false, trip: null });
  if (openedOn.open !== formOpen) {
    setOpenedOn({ open: formOpen, trip: formOpen ? (prefill?.trip ?? viewingTrip) : null });
  }
  const isFromMission = Boolean(prefill?.missionId);
  const badgeDefinitions = useQuery(
    tripcastApi.badges.listBadgeDefinitions,
    isFromMission ? { token } : "skip",
  );

  const [stateOpen, setStateOpen] = useState(false);
  const [awardBadgeType, setAwardBadgeType] = useState<BadgeType | null>(null);
  // Pre-creation staging: transactions picked or newly-created via the
  // TransactionPickerSheet, linked to the new checkpoint after save. Cleared
  // when the sheet closes.
  const [stagedTransactions, setStagedTransactions] = useState<Transaction[]>([]);
  const [moodValue, setMoodValue] = useState<import("../../convex/tripcastApi").TravelerMoodValue | undefined>();
  const [energyLevel, setEnergyLevel] = useState<import("../../convex/tripcastApi").TravelerEnergyLevel | undefined>();
  const [stomachLevel, setStomachLevel] = useState<import("../../convex/tripcastApi").TravelerStomachLevel | undefined>();
  const [stressLevel, setStressLevel] = useState<import("../../convex/tripcastApi").TravelerStressLevel | undefined>();
  const [scheduleLevel, setScheduleLevel] = useState<import("../../convex/tripcastApi").TravelerSchedulePressureLevel | undefined>();
  const [quickNote, setQuickNote] = useState("");

  // Reset state fields when the sheet closes
  useEffect(() => {
    if (!selectedCoordinate) {
      setStateOpen(false);
      setMoodValue(undefined);
      setEnergyLevel(undefined);
      setStomachLevel(undefined);
      setStressLevel(undefined);
      setScheduleLevel(undefined);
      setQuickNote("");
      setAwardBadgeType(null);
      setStagedTransactions([]);
    }
  }, [selectedCoordinate]);

  function handleSave(args: Omit<AddCheckpointArgs, "token">, image?: StoryImageDraft) {
    void bgSave.startSave({
      ...args,
      showInStory: args.showInStory ?? true,
      moodValue,
      energyLevel,
      stomachLevel,
      stressLevel,
      schedulePressureLevel: scheduleLevel,
      statusNote: quickNote.trim() || undefined,
      stagedTransactionIds: stagedTransactions.map(tx => tx._id),
      awardBadgeType: awardBadgeType ?? undefined,
      prefill: prefill ? {
        completeMission: prefill.completeMission,
        mysteryReveal: prefill.mysteryReveal,
      } : undefined,
    } as any, image, onCheckpointCreated, openedOn.trip);
    onSaveQueued?.();
  }

  function Chips<T extends string>({ values, labels, selected, onSelect }: { values: T[]; labels: Record<T, string>; selected: T | undefined; onSelect: (v: T) => void }) {
    return (
      <div className="flex flex-wrap gap-1">
        {values.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onSelect(v)}
            className={`rounded-full px-2 py-0.5 text-xs font-medium transition-colors ${selected === v ? "bg-[var(--flag)] text-[var(--ink-on-brand)]" : "bg-[var(--bg-card)] text-[var(--ink-3)] hover:bg-[var(--meter-track)]"}`}
          >
            {labels[v]}
          </button>
        ))}
      </div>
    );
  }

  const stateSection = (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => setStateOpen((p) => !p)}
        className="flex items-center gap-1 text-xs font-semibold text-[var(--ink-3)] hover:text-[var(--ink-1)]"
      >
        <span>{stateOpen ? "▾" : "▸"}</span> Also update Traveler State
      </button>
      {stateOpen && (
        <div className="grid gap-3 rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] p-3 text-sm">
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Mood</span>
            <Chips values={MOOD_VALUES} labels={MOOD_LABELS} selected={moodValue} onSelect={setMoodValue} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Energy</span>
            <Chips values={ENERGY_VALUES} labels={ENERGY_LABELS} selected={energyLevel} onSelect={setEnergyLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Stomach</span>
            <Chips values={STOMACH_VALUES} labels={STOMACH_LABELS} selected={stomachLevel} onSelect={setStomachLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Stress</span>
            <Chips values={STRESS_VALUES} labels={STRESS_LABELS} selected={stressLevel} onSelect={setStressLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Schedule</span>
            <Chips values={SCHEDULE_VALUES} labels={SCHEDULE_LABELS} selected={scheduleLevel} onSelect={setScheduleLevel} />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--ink-3)]">Note</span>
            <textarea
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value.slice(0, 240))}
              rows={2}
              placeholder="How are you doing?"
              className="resize-none rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] px-2 py-1.5 text-sm text-[var(--ink-1)] outline-none placeholder:text-[var(--ink-3)] focus:border-[var(--flag)] focus:ring-1 focus:ring-[var(--flag)]"
            />
            <span className="text-right text-xs text-[var(--ink-3)]">{quickNote.length}/240</span>
          </div>
        </div>
      )}
      {isFromMission && (
        <div className="grid gap-2 rounded-md border border-[var(--line-soft)] bg-[var(--bg-card)] p-3 text-sm">
          <span className="text-xs font-semibold text-[var(--ink-3)]">
            Award a badge to the creator?{" "}
            <span className="font-normal">(optional)</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setAwardBadgeType(null)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                awardBadgeType === null
                  ? "bg-[var(--flag)] text-[var(--ink-on-brand)]"
                  : "bg-[var(--bg-card)] text-[var(--ink-3)] hover:bg-[var(--meter-track)]"
              }`}
            >
              None
            </button>
            {(badgeDefinitions ?? []).map((b) => (
              <button
                key={b.badgeType}
                type="button"
                onClick={() => {
                  setAwardBadgeType(b.badgeType);
                  log.logInteraction("badge:complete-as-story:select", {
                    badgeType: b.badgeType,
                  });
                }}
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  awardBadgeType === b.badgeType
                    ? "bg-[var(--flag)] text-[var(--ink-on-brand)]"
                    : "bg-[var(--bg-card)] text-[var(--ink-3)] hover:bg-[var(--meter-track)]"
                }`}
              >
                <span aria-hidden>{b.emoji}</span> {b.name}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[var(--ink-3)]">
            The badge is awarded to the Follower(s) credited on this Mission.
          </p>
        </div>
      )}
      <LinkedTransactionsSection
        token={token}
        mode="staging"
        staged={stagedTransactions}
        onStagedChange={setStagedTransactions}
      />
    </div>
  );

  return (
    <Suspense fallback={null}>
      <AddCheckpointSheet
        selectedCoordinate={selectedCoordinate}
        onClose={onClose}
        onSave={handleSave}
        tripTarget={openedOn.trip}
        stateSection={stateSection}
        prefill={prefill}
        prefillImage={prefillImage}
        onBack={onBack}
        onUploadImage={(file) => uploadStoryImage(file, () => convex.mutation(tripcastApi.checkpoints.generateStoryImageUploadUrl, { token }))}
        onCoordinateChange={(lat, lon) => {
          if (selectedCoordinate) {
            const next = { ...selectedCoordinate, lat, lon };
            setSelectedCoordinate(next);
            centerMapOnCoordinate(next);
          }
        }}
        debugSource={debugSource}
      />
    </Suspense>
  );
}
