import { Notice } from "./components/ds/feedback.tsx";
import { useUiLocalizer } from "./settings-context.tsx";
import type { WeavePlayStatus } from "./use-weave-play.ts";

const MESSAGES = {
  bench: "ui.apply.weavePlay.bench",
  cheats: "ui.apply.weavePlay.cheats",
  choose: "ui.apply.weavePlay.choose",
  rom: "ui.apply.weavePlay.rom",
  unsupported: "ui.apply.weavePlay.unsupported",
  waiting: "ui.apply.weavePlay.waiting",
} as const satisfies Record<WeavePlayStatus, string>;

/** Says why a weave that was asked to play has not started yet. */
const WeavePlayNotice = ({ status }: { status: WeavePlayStatus | null }) => {
  const localizer = useUiLocalizer();
  if (!status) return null;
  return <Notice level={status === "waiting" ? "info" : "warn"}>{localizer.message(MESSAGES[status])}</Notice>;
};

export { WeavePlayNotice };
