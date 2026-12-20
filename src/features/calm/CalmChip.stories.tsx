import type { Meta, StoryObj } from "@storybook/react-vite";
import { CalmChip } from "./CalmChip";

const meta = { title: "Calm/CalmChip", component: CalmChip } satisfies Meta<typeof CalmChip>;
export default meta;

export const Calm: StoryObj<typeof meta> = { args: { calm: true } };
export const Awake: StoryObj<typeof meta> = { args: { calm: false } };
