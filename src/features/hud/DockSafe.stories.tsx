import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sheet, SheetBody, SheetContent, SheetTitle } from "../../components/ui/sheet";
import { Dock } from "./Dock";

/**
 * Dock and bottom sheet against uneven safe areas. Open the iframe with `&safe=<left>:<right>:<top>:<bottom>`
 * (px) to simulate the iPhone Duo side strip, e.g. `&safe=84:0:0:0` at 466x678.
 */
function applySafeFromUrl() {
  const raw = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("safe");
  const [l = "0", r = "0", t = "0", b = "0"] = (raw ?? "").split(":");
  // On the root: sheets render in a portal outside any story wrapper.
  const root = document.documentElement.style;
  root.setProperty("--safe-left", `${l}px`);
  root.setProperty("--safe-right", `${r}px`);
  root.setProperty("--safe-top", `${t}px`);
  root.setProperty("--safe-bottom", `${b}px`);
}

const meta = {
  title: "Layout/DockSafe",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => {
      applySafeFromUrl();
      return (
        <div className="fixed inset-0 overflow-hidden bg-slate-200">
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta;
export default meta;

function DockFrame() {
  return (
    <div className="pointer-events-none dock-frame z-[20] tripcast-frame" data-testid="dock-frame">
      <Dock active={null} onSelect={() => {}} onAdd={() => {}} showFunds={false} showAchievements />
    </div>
  );
}

export const DockOnly: StoryObj = { render: () => <DockFrame /> };

export const DockWithSheet: StoryObj = {
  render: () => (
    <>
      <DockFrame />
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

export const DockWithModalSheet: StoryObj = {
  render: () => (
    <>
      <DockFrame />
      <Sheet open>
        <SheetContent side="bottom">
          <SheetTitle className="p-4">Modal sheet</SheetTitle>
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
