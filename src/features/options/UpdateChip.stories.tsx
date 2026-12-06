import type { Meta, StoryObj } from "@storybook/react-vite";
import { UpdateChip } from "./AppVersionSection";

const meta = {
  title: "Options/UpdateChip",
  component: UpdateChip,
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-[var(--bg-paper)] p-4 text-[var(--ink-1)]">
        <div className="mx-auto flex max-w-xl flex-wrap items-center gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] p-4 shadow-sm">
          <p className="text-base font-medium">Latest release: Tripcast v3</p>
          <Story />
        </div>
      </div>
    ),
  ],
  args: { state: "current", stale: false },
} satisfies Meta<typeof UpdateChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Current: Story = {};
export const Outdated: Story = { args: { state: "outdated" } };
export const CurrentStale: Story = { args: { stale: true } };
export const OutdatedStale: Story = { args: { state: "outdated", stale: true } };
export const Dev: Story = { args: { state: "dev" } };
export const DevStale: Story = { args: { state: "dev", stale: true } };
