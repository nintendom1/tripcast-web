import { useState, useEffect, useRef } from "react";
import { useTripMutation, type CapturedTripMutation } from "../../convex/useTrip";
import { PrivateTripTargetLabel, usePrivateTripTitle } from "../trips/privateTripView";
import { pinnedTripArgs } from "./pinnedTrip";
import {
  Trash2,
} from "lucide-react";
import { tripcastApi } from "../../convex/tripcastApi";
import {
  Sheet,
  SheetBody,
  SheetCloseButton,
  SheetContent,
  SheetTitle,
} from "../../components/ui/sheet";
import { Button } from "../../components/ui/button";
import { useMusicSafe } from "../../providers/MusicProvider";
import { useTicker, TripTicker } from "../hud";
import { OptionsSection, OptionsGroup, OptionsSwitchRow } from "./OptionsRows";

const TICKER_PREVIEW_MESSAGE = {
  id: "preview-demo",
  text: "Sample fact — this is what your ticker will look like.",
  kind: "fact" as const,
};

function TickerBulkImportSheet({
  open,
  onOpenChange,
  token,
  kind,
  commitBulkImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  kind: "fact" | "tip";
  /** Owned by `TripTickerSettings` (mounted per open), so this always-mounted sheet imports into the ticker's trip. */
  commitBulkImport: CapturedTripMutation<typeof tripcastApi.bulkImport.travelerBulkImport>;
}) {
  const [text, setText] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const music = useMusicSafe();
  const labels = kind === "tip"
    ? { title: "Bulk Import Tips", noun: "tips", singular: "Tip", entryKind: "ticker_tip" as const, placeholder: "Tip 1\nTip 2\nTip 3..." }
    : { title: "Bulk Import Fun Facts", noun: "fun facts", singular: "Fact", entryKind: "ticker_fact" as const, placeholder: "Fact 1\nFact 2\nFact 3..." };

  const handleImport = async () => {
    const lines = text.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length === 0) return;

    setIsImporting(true);
    setErrorMessage(null);
    try {
      const entries = lines.map(line => ({
        kind: labels.entryKind,
        text: line
      }));
      await commitBulkImport({ token, entries, ...pinnedTripArgs(commitBulkImport.target) });
      music.sfx("success");
      onOpenChange(false);
      setText("");
    } catch (e) {
      console.error("Bulk import failed", e);
      const detail = e instanceof Error && e.message ? e.message : "Check console for details.";
      setErrorMessage(`Import failed. ${detail}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setErrorMessage(null);
        onOpenChange(next);
      }}
    >
      <SheetContent side="bottom" className="h-[80dvh]">
        <SheetTitle>{labels.title}</SheetTitle>
        <SheetCloseButton />
        <SheetBody className="flex flex-col gap-4 p-4">
          <PrivateTripTargetLabel target={commitBulkImport.target} />
          <p className="text-sm text-[var(--ink-2)]">
            Paste a list of {labels.noun}, one per line. They will be added to your trip ticker.
          </p>
          <textarea
            className="flex-1 w-full p-3 text-sm rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] text-[var(--ink-1)] font-mono resize-none focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
            placeholder={labels.placeholder}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            disabled={isImporting}
          />
          {errorMessage ? (
            <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
              {errorMessage}
            </p>
          ) : null}
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => onOpenChange(false)}
              disabled={isImporting}
            >
              Cancel
            </Button>
            <Button
              className="flex-1"
              onClick={handleImport}
              disabled={isImporting || !text.trim()}
            >
              {isImporting ? "Importing..." : `Import ${text.split("\n").filter(l => l.trim()).length} ${labels.singular}s`}
            </Button>
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function TickerWeightRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const inputId = `ticker-weight-${label.toLowerCase().replaceAll(" ", "-")}`;
  const displayValue = Number.isFinite(value) ? value : 1;
  return (
    <div className="grid gap-3 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-4">
        <label className="text-sm font-semibold text-[var(--ink-1)]" htmlFor={inputId}>
          {label}
        </label>
        <span className="rounded-md border border-[var(--line-soft)] bg-[var(--bg-paper-2)] px-2 py-1 font-[var(--font-mono)] text-xs font-bold text-[var(--ink-2)]">
          {displayValue === 0 ? "Off" : displayValue}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={0}
        max={5}
        step={1}
        value={displayValue}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-[var(--brand)]"
      />
      <p className="text-xs text-[var(--ink-3)]">0 = Off</p>
    </div>
  );
}

export function TripTickerSettings({ token }: { token: string }) {
  // Per-trip: captured when this view mounts (per open). The ticker read and every ticker write are pinned to that same
  // trip, so the list, add, remove and clear never split across two trips if the view moves while this is open.
  const commitBulkImport = useTripMutation(tripcastApi.bulkImport.travelerBulkImport);
  const clearFromTrip = usePrivateTripTitle(commitBulkImport.target);
  const {
    settings,
    updateSettings,
    addPriorityMessage,
    removePriorityMessage,
    addFunFact,
    removeFunFact,
    addTip,
    removeTip,
    clearAll,
  } = useTicker(token, commitBulkImport.target?.tripId);
  const [priorityInput, setPriorityInput] = useState("");
  const [funFactInput, setFunFactInput] = useState("");
  const [tipInput, setTipInput] = useState("");
  const [bulkImportKind, setBulkImportKind] = useState<"fact" | "tip" | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const confirmingClearTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmingClearTimeoutRef.current !== null) {
        clearTimeout(confirmingClearTimeoutRef.current);
      }
    };
  }, []);

  return (
    <div className="grid gap-8">
      <PrivateTripTargetLabel target={commitBulkImport.target} />
      <OptionsSection label="Preview">
        <OptionsGroup>
          <div className="p-4 bg-[var(--bg-paper-2)]/30 rounded-lg overflow-hidden">
            <TripTicker
              message={TICKER_PREVIEW_MESSAGE}
              isPriority={false}
              className="border rounded shadow-inner"
            />
          </div>
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="General">
        <OptionsGroup>
          <OptionsSwitchRow
            title="Enable Ticker"
            detail="Show the scrolling banner below the top bar."
            checked={settings.enabled}
            onChange={(checked) => updateSettings({ enabled: checked })}
          />
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Alerts">
        <p className="text-xs text-[var(--ink-3)] mb-2">
          Alerts loop continuously and take precedence over fun facts and tips.
        </p>
        <OptionsGroup>
          <div className="p-4 sm:p-5 flex gap-2">
            <input
              type="text"
              value={priorityInput}
              onChange={(e) => setPriorityInput(e.target.value)}
              placeholder="Alert text (e.g. Low reception ahead)"
              className="flex-1 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
              onKeyDown={(e) => {
                if (e.key === "Enter" && priorityInput.trim()) {
                  addPriorityMessage(priorityInput.trim());
                  setPriorityInput("");
                }
              }}
            />
            <Button
              size="sm"
              onClick={() => {
                if (priorityInput.trim()) {
                  addPriorityMessage(priorityInput.trim());
                  setPriorityInput("");
                }
              }}
            >
              Add
            </Button>
          </div>
          {settings.priorityMessages.map((msg) => (
            <div key={msg.id} className="flex items-center gap-4 px-4 py-3 sm:px-5">
              <span className="flex-1 text-sm text-[var(--ink-1)]">{msg.text}</span>
              <button
                type="button"
                onClick={() => removePriorityMessage(msg.id)}
                className="text-[var(--ink-3)] hover:text-[var(--ink-danger)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Ticker Timing">
        <OptionsGroup>
          <div className="p-4 sm:p-5">
            <label className="grid gap-2 text-sm font-semibold text-[var(--ink-1)]">
              Minutes between ticker items
              <select
                value={settings.funFactIntervalMinutes}
                onChange={(e) => updateSettings({ funFactIntervalMinutes: Number(e.target.value) })}
                className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
              >
                {[0, 1, 2, 5, 10, 20, 30, 60].map(m => (
                  <option key={m} value={m}>{m} minutes</option>
                ))}
              </select>
            </label>
          </div>
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Ticker Mix">
        <OptionsGroup>
          <TickerWeightRow
            label="Fun Facts rate"
            value={settings.funFactWeight}
            onChange={(value) => updateSettings({ funFactWeight: value })}
          />
          <TickerWeightRow
            label="Tips rate"
            value={settings.tipWeight}
            onChange={(value) => updateSettings({ tipWeight: value })}
          />
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Fun Facts">
        <OptionsGroup>
          <OptionsSwitchRow
            title="Enable Fun Facts"
            detail="Show random trivia when no alerts exist."
            checked={settings.funFactsEnabled}
            onChange={(checked) => updateSettings({ funFactsEnabled: checked })}
          />
          <OptionsSwitchRow
            title="Show Fun Facts to Followers"
            detail="Allow Followers to see fun facts in the ticker."
            checked={settings.showFunFactsToFollowers}
            onChange={(checked) => updateSettings({ showFunFactsToFollowers: checked })}
          />
          <div className="p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={funFactInput}
                onChange={(e) => setFunFactInput(e.target.value)}
                placeholder="Fun fact text..."
                className="flex-1 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && funFactInput.trim()) {
                    addFunFact(funFactInput.trim());
                    setFunFactInput("");
                  }
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  if (funFactInput.trim()) {
                    addFunFact(funFactInput.trim());
                    setFunFactInput("");
                  }
                }}
              >
                Add
              </Button>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setBulkImportKind("fact")}
            >
              Bulk Import Fun Facts
            </Button>
          </div>
          {settings.funFacts.map((msg) => (
            <div key={msg.id} className="flex items-center gap-4 px-4 py-3 sm:px-5">
              <span className="flex-1 text-sm text-[var(--ink-1)]">{msg.text}</span>
              <button
                type="button"
                onClick={() => removeFunFact(msg.id)}
                className="text-[var(--ink-3)] hover:text-[var(--ink-danger)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Tips">
        <OptionsGroup>
          <OptionsSwitchRow
            title="Enable Tips"
            detail="Show trip tips when no alerts exist."
            checked={settings.tipsEnabled}
            onChange={(checked) => updateSettings({ tipsEnabled: checked })}
          />
          <OptionsSwitchRow
            title="Show Tips to Followers"
            detail="Allow Followers to see tips in the ticker."
            checked={settings.showTipsToFollowers}
            onChange={(checked) => updateSettings({ showTipsToFollowers: checked })}
          />
          <div className="p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={tipInput}
                onChange={(e) => setTipInput(e.target.value)}
                placeholder="Tip text..."
                className="flex-1 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-1)]"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tipInput.trim()) {
                    addTip(tipInput.trim());
                    setTipInput("");
                  }
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  if (tipInput.trim()) {
                    addTip(tipInput.trim());
                    setTipInput("");
                  }
                }}
              >
                Add
              </Button>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setBulkImportKind("tip")}
            >
              Bulk Import Tips
            </Button>
          </div>
          {settings.tips.map((msg) => (
            <div key={msg.id} className="flex items-center gap-4 px-4 py-3 sm:px-5">
              <span className="flex-1 text-sm text-[var(--ink-1)]">{msg.text}</span>
              <button
                type="button"
                onClick={() => removeTip(msg.id)}
                className="text-[var(--ink-3)] hover:text-[var(--ink-danger)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </OptionsGroup>
      </OptionsSection>

      <TickerBulkImportSheet
        open={bulkImportKind !== null}
        onOpenChange={(open) => {
          if (!open) setBulkImportKind(null);
        }}
        token={token}
        kind={bulkImportKind ?? "fact"}
        commitBulkImport={commitBulkImport}
      />

      <OptionsSection label="Danger Zone">
        <OptionsGroup>
          <div className="p-4 sm:p-5 grid gap-2">
            <Button
              variant="destructive"
              className="w-full"
              onClick={() => {
                if (!confirmingClear) {
                  setConfirmingClear(true);
                  if (confirmingClearTimeoutRef.current !== null) {
                    clearTimeout(confirmingClearTimeoutRef.current);
                  }
                  confirmingClearTimeoutRef.current = setTimeout(() => {
                    setConfirmingClear(false);
                    confirmingClearTimeoutRef.current = null;
                  }, 4000);
                  return;
                }
                if (confirmingClearTimeoutRef.current !== null) {
                  clearTimeout(confirmingClearTimeoutRef.current);
                  confirmingClearTimeoutRef.current = null;
                }
                setConfirmingClear(false);
                void clearAll();
              }}
            >
              {confirmingClear ? "Tap again to confirm clear" : "Clear all messages"}
            </Button>
            {confirmingClear ? (
              <p className="text-xs text-[var(--ink-3)] text-center">
                This removes every alert, fun fact, and tip{clearFromTrip ? ` from ${clearFromTrip}` : ""}.
              </p>
            ) : null}
          </div>
        </OptionsGroup>
      </OptionsSection>
    </div>
  );
}
