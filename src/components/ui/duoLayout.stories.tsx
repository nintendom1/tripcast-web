import type { Meta, StoryObj } from "@storybook/react-vite";
import { GameToast } from "./GameToast";
import { Sheet, SheetBody, SheetContent, SheetTitle } from "./sheet";
import { FilterButton } from "./FilterButton";
import { SwipeRow } from "./SwipeRow";
import { TopBar } from "../../features/hud/TopBar";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { TripReplayHud } from "../../features/map/TripReplayHud";

/** Duo layout checks: render at the duo* viewports; uneven safe areas simulate the side strip. */
const meta = {
  title: "Layout/Duo",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <TripContextTestProvider>
        <div
          className="relative h-dvh w-full overflow-hidden bg-slate-200"
          style={{ "--safe-left": typeof window !== "undefined" && window.innerWidth > window.innerHeight ? "59px" : "0px", "--safe-right": "0px", "--safe-top": "0px" } as React.CSSProperties}
        >
          <Story />
        </div>
      </TripContextTestProvider>
    ),
  ],
} satisfies Meta;
export default meta;

export const Chrome: StoryObj = {
  render: () => (
    <>
      <TopBar role="traveler" onOpenOptions={() => {}} />
      <div className="absolute left-[var(--safe-left)] top-24">
        <GameToast title="Badge earned!" subtitle="+10 pts" />
      </div>
      <div className="absolute right-3 top-40 w-[calc(100%-1.5rem)]">
        <SwipeRow id="r" openId="r" onOpenChange={() => {}}>
          <div className="bg-white p-3">Row</div>
        </SwipeRow>
      </div>
      <div className="absolute right-3 top-60">
        <FilterButton options={[{ value: "a", label: "A" }]} value="a" defaultValue="a" onChange={() => {}} />
      </div>
    </>
  ),
};

export const BottomSheet: StoryObj = {
  render: () => (
    <>
      <TopBar role="traveler" onOpenOptions={() => {}} />
      <Sheet open modal={false}>
        <SheetContent side="bottom" showBackdrop={false} mapAdjacent>
          <SheetTitle className="p-4">Sheet</SheetTitle>
          <SheetBody>
            {Array.from({ length: 30 }, (_, i) => (
              <p key={i}>Line {i}</p>
            ))}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  ),
};

export const ReplayHud: StoryObj = {
  render: () => (
    <TripReplayHud
      playheadIndex={10}
      endIndex={100}
      currentPinKind="breadcrumb"
      currentPinTime={1718400000000}
      speed={1}
      windowLabel="Full trip"
      isPaused
      onTogglePause={() => {}}
      onRestart={() => {}}
      onNext={() => {}}
      onPrevious={() => {}}
      onScrub={() => {}}
      onOpenDateSheet={() => {}}
      onOpenSettings={() => {}}
      onClose={() => {}}
    />
  ),
};
