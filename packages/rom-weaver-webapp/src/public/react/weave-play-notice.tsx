import type { ReactNode } from "react";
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
const WeavePlayNotice = ({ status }: { status: WeavePlayStatus }) => {
  const localizer = useUiLocalizer();
  return <Notice level={status === "waiting" ? "info" : "warn"}>{localizer.message(MESSAGES[status])}</Notice>;
};

/** Step 1 shows the play notice above its drop zone while there is one. Otherwise it shows the given controls. */
const withWeavePlayNotice = (status: WeavePlayStatus | null, controls: ReactNode): ReactNode =>
  status ? <WeavePlayNotice status={status} /> : controls;

export { withWeavePlayNotice };
