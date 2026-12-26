import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sheet, SheetBody, SheetContent, SheetTitle } from "./sheet";
import { FilterButton } from "./FilterButton";
import { SwipeRow } from "./SwipeRow";
import { TopBar } from "../../features/hud/TopBar";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { TripReplayHud } from "../../features/map/TripReplayHud";
import { TripTicker } from "../../features/hud/TripTicker";
import { PrivateTripBanner } from "../../features/trips/PrivateTripBanner";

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

/** What useDisplayLayout publishes on the unfolded Duo in portrait, plus the header wrapper from App. */
function InlineHeader({ ticker, privateBanner }: { ticker?: boolean; privateBanner?: boolean }) {
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.topbarInline = "true";
    root.style.setProperty("--native-safe-top", "82px");
    root.style.setProperty("--native-topbar-left", "16px");
    root.style.setProperty("--native-topbar-right", "144px");
    return () => {
      delete root.dataset.topbarInline;
      for (const name of ["--native-safe-top", "--native-topbar-left", "--native-topbar-right"]) {
        root.style.removeProperty(name);
      }
    };
  }, []);

  const header = (
    <div className="flex h-dvh flex-col" style={{ "--safe-top": "82px" } as React.CSSProperties}>
      <div data-header-stack="">
        <TopBar role="traveler" onOpenOptions={() => {}} />
        {privateBanner ? <PrivateTripBanner className="tripcast-frame mx-4 mt-2" /> : null}
        <TripTicker
          message={ticker ? { id: "t", kind: "tip", text: "Refill your water bottle before the next leg of the walk." } : null}
          isPriority
        />
      </div>
      <div className="relative flex-1 bg-slate-300">
        {/* Stand-in for the status cluster (x 549-642, y 26-67). */}
        <div className="fixed left-[549px] top-[26px] h-[41px] w-[93px] rounded-full bg-black/40" />
      </div>
    </div>
  );

  if (!privateBanner) return header;
  return (
    <TripContextTestProvider
      value={{
        role: "traveler",
        multiTripEnabled: true,
        viewingMode: "private",
        viewingTrip: { title: "Autumn in the Japanese Alps with the whole extended family" } as never,
        currentTrip: { title: "A very long shared trip title that wraps onto another line" } as never,
      }}
    >
      {header}
    </TripContextTestProvider>
  );
}

const inlineStory = (args: React.ComponentProps<typeof InlineHeader>): StoryObj => ({
  globals: { viewport: { value: "duoInnerTall" } },
  render: () => <InlineHeader {...args} />,
});

export const InlineHeaderWithTicker: StoryObj = inlineStory({ ticker: true });
export const InlineHeaderWithoutTicker: StoryObj = inlineStory({});
export const InlineHeaderPrivateTrip: StoryObj = inlineStory({ ticker: true, privateBanner: true });
