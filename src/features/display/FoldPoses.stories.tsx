import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sheet, SheetBody, SheetContent, SheetTitle } from "../../components/ui/sheet";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { Dock } from "../hud/Dock";
import { FanMenu } from "../hud/FanMenu";
import { TopBar } from "../hud/TopBar";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import ReplayPoiCard from "../map/ReplayPoiCard";
import { TripReplayHud } from "../map/TripReplayHud";
import { FoldBand } from "./FoldBand";

type Overlay =
  | "confirm"
  | "top-sheet"
  | "side-sheet"
  | "poi"
  | "replay-hud"
  | "toast-agent"
  | "error-bottom"
  | "dialog-frame"
  | "fan-menu";

const noop = () => {};

/** Overlays that live in the map section, mirroring the real parents (TripMap). */
function MapOverlay({ overlay }: { overlay: Overlay }) {
  if (overlay === "poi")
    return (
      <div data-replay-poi="" data-fold-segment="poi" className="pointer-events-none absolute inset-x-0 z-[19] flex justify-center px-4 bottom-[52%]">
        <ReplayPoiCard imageUrl={null} photoPending={false} title="Checkpoint" note="A note" tilt={0} onClick={noop} />
      </div>
    );
  if (overlay === "replay-hud")
    return (
      <TripReplayHud
        playheadIndex={1} endIndex={5} currentPinKind="checkpoint" currentPinTime={0} speed={1} windowLabel="Full trip"
        isPaused onTogglePause={noop} onRestart={noop} onNext={noop} onPrevious={noop} onScrub={noop}
        onOpenDateSheet={noop} onOpenSettings={noop} onClose={noop}
      />
    );
  if (overlay === "error-bottom")
    return (
      <div role="alert" className="fold-error-bottom absolute inset-x-0 bottom-0 z-[4] grid gap-3 border-t bg-background p-4 text-sm shadow-lg">
        <button type="button" className="min-h-11">Retry</button>
      </div>
    );
  if (overlay === "fan-menu") return <FanMenu open onClose={noop} onPick={noop} />;
  return null;
}

/**
 * Partly open iPhone Duo. Book = 951x669 with the fold at x 455.5, w 40; laptop = 669x951 with the fold at
 * y 455.5, h 40 (real simulator values). Open the iframe at those viewport sizes; the story only sets the
 * attributes/variables that useDisplayLayout would set on <html>. `&nofold=1` drops the rect to exercise the
 * viewport-middle fallback.
 */
type Pose = "book" | "laptop";

const FOLD: Record<Pose, Record<string, string>> = {
  book: { "--fold-left": "455.5px", "--fold-top": "0px", "--fold-width": "40px", "--fold-height": "669px" },
  laptop: { "--fold-left": "0px", "--fold-top": "455.5px", "--fold-width": "669px", "--fold-height": "40px" },
};

function useFoldPose(pose: Pose | null) {
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    const noFold = new URLSearchParams(window.location.search).get("nofold") === "1";
    if (!pose) return;
    root.dataset.pose = pose;
    root.dataset.split = "false";
    if (!noFold) for (const [k, v] of Object.entries(FOLD[pose])) root.style.setProperty(k, v);
    return () => {
      delete root.dataset.pose;
      delete root.dataset.split;
      for (const k of Object.keys(FOLD[pose])) root.style.removeProperty(k);
    };
  }, [pose]);
}

function Scene({ pose, sheet, toast, overlay }: { pose: Pose | null; sheet: "none" | "short" | "long"; toast?: boolean; overlay?: Overlay }) {
  useFoldPose(pose);
  return (
    <TripContextTestProvider>
      <div className="fixed inset-0 flex flex-col overflow-hidden bg-slate-200">
        <TopBar role="traveler" onOpenOptions={() => {}} />
        <section className="relative min-h-0 flex-1 overflow-hidden" aria-label="Checkpoint map">
          <div
            className="maplibregl-map h-full min-h-[420px] w-full"
            data-testid="fake-map"
            style={{ background: "repeating-linear-gradient(90deg,#bcd 0 40px,#cde 40px 80px)" }}
          />
          <div className="pointer-events-none dock-frame z-[20] tripcast-frame" data-testid="dock-frame">
            <Dock active={null} onSelect={() => {}} onAdd={() => {}} showFunds={false} showAchievements />
          </div>
          {toast ? (
            <div
              role="status"
              data-fold-segment="toast-map"
              className="absolute bottom-[112px] left-1/2 z-[6] max-w-[calc(100%-24px)] -translate-x-1/2 rounded-md bg-[var(--bg-card)] px-4 py-2 text-sm font-medium shadow-lg"
            >
              Map service resumed.
            </div>
          ) : null}
          {overlay ? <MapOverlay overlay={overlay} /> : null}
        </section>
        {overlay === "confirm" ? (
          <ConfirmModal open onOpenChange={noop} title="Delete?" description="Sure?" onConfirm={noop} />
        ) : null}
        {overlay === "top-sheet" || overlay === "side-sheet" ? (
          <Sheet open modal={false}>
            <SheetContent side={overlay === "top-sheet" ? "top" : "right"} showBackdrop={false}>
              <SheetTitle className="p-4">Sheet</SheetTitle>
              <SheetBody>
                {Array.from({ length: 40 }, (_, i) => (
                  <p key={i}><button type="button" className="min-h-11 rounded border px-3">Line {i}</button></p>
                ))}
              </SheetBody>
            </SheetContent>
          </Sheet>
        ) : null}
        {overlay === "toast-agent" ? (
          <div data-fold-segment="toast-agent" className="pointer-events-none fixed inset-x-3 bottom-[calc(112px+env(safe-area-inset-bottom,0px))] z-[70] flex flex-col items-center gap-2">
            <div role="status" className="pointer-events-auto rounded-md border bg-background px-4 py-2"><button type="button">Undo</button></div>
          </div>
        ) : null}
        {overlay === "dialog-frame" ? (
          <div data-fold-segment="dialog-frame" className="fixed inset-0 z-50 grid place-items-center bg-black/50 px-4 py-6">
            <section role="dialog" aria-modal="true" className="flex max-h-[82dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border bg-background">
              <button type="button" className="min-h-11">Close</button>
              <div className="h-[900px]" />
            </section>
          </div>
        ) : null}
        {sheet !== "none" ? (
          <Sheet open modal={false}>
            <SheetContent side="bottom" showBackdrop={false} mapAdjacent>
              <SheetTitle className="p-4">{sheet === "long" ? "Long sheet" : "Short sheet"}</SheetTitle>
              <SheetBody>
                {Array.from({ length: sheet === "long" ? 40 : 2 }, (_, i) => (
                  <p key={i}>
                    <button type="button" className="min-h-11 rounded border px-3">Line {i}</button>
                  </p>
                ))}
              </SheetBody>
            </SheetContent>
          </Sheet>
        ) : null}
        <FoldBand force />
      </div>
    </TripContextTestProvider>
  );
}

const meta = { title: "Layout/FoldPoses", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;

export const BookDock: StoryObj = { render: () => <Scene pose="book" sheet="none" toast /> };
export const BookLongSheet: StoryObj = { render: () => <Scene pose="book" sheet="long" /> };
export const BookShortSheet: StoryObj = { render: () => <Scene pose="book" sheet="short" /> };
export const LaptopDock: StoryObj = { render: () => <Scene pose="laptop" sheet="none" toast /> };
export const LaptopLongSheet: StoryObj = { render: () => <Scene pose="laptop" sheet="long" /> };
export const LaptopShortSheet: StoryObj = { render: () => <Scene pose="laptop" sheet="short" /> };
/** Regular state: no pose attribute. Must look identical with and without the fold CSS. */
export const NoPoseDock: StoryObj = { render: () => <Scene pose={null} sheet="short" toast /> };

/** One story per pose x overlay (ids: layout-foldposes--overlay-book-confirm etc.), used by the fold-band measure. */
export const OverlayBookConfirm: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="confirm" /> };
export const OverlayBookTopSheet: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="top-sheet" /> };
export const OverlayBookSideSheet: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="side-sheet" /> };
export const OverlayBookPoi: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="poi" /> };
export const OverlayBookReplayHud: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="replay-hud" /> };
export const OverlayBookToastAgent: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="toast-agent" /> };
export const OverlayBookErrorBottom: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="error-bottom" /> };
export const OverlayBookDialogFrame: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="dialog-frame" /> };
export const OverlayLaptopConfirm: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="confirm" /> };
export const OverlayLaptopTopSheet: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="top-sheet" /> };
export const OverlayLaptopSideSheet: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="side-sheet" /> };
export const OverlayLaptopPoi: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="poi" /> };
export const OverlayLaptopReplayHud: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="replay-hud" /> };
export const OverlayLaptopToastAgent: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="toast-agent" /> };
export const OverlayLaptopErrorBottom: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="error-bottom" /> };
export const OverlayLaptopDialogFrame: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="dialog-frame" /> };
export const OverlayBookFanMenu: StoryObj = { render: () => <Scene pose="book" sheet="none" overlay="fan-menu" /> };
export const OverlayLaptopFanMenu: StoryObj = { render: () => <Scene pose="laptop" sheet="none" overlay="fan-menu" /> };
