import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sheet, SheetBody, SheetContent, SheetTitle } from "../../components/ui/sheet";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { Dock } from "../hud/Dock";
import { TopBar } from "../hud/TopBar";
import { FoldBand } from "./FoldBand";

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

function Scene({ pose, sheet, toast }: { pose: Pose | null; sheet: "none" | "short" | "long"; toast?: boolean }) {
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
              className="absolute bottom-[112px] left-1/2 z-[6] max-w-[calc(100%-24px)] -translate-x-1/2 rounded-md bg-[var(--bg-card)] px-4 py-2 text-sm font-medium shadow-lg"
            >
              Map service resumed.
            </div>
          ) : null}
        </section>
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
