import { useState } from "react";
import { createPortal } from "react-dom";
import { useUiLocalizer } from "../settings-context.tsx";
import { Notice } from "./ds/feedback.tsx";
import { getBetaSystem } from "./emulatorjs.ts";

/**
 * A row over the picture of a beta system's game, like the save offer's. It returns for each game that loads, and a
 * dismissal holds for that game, restarts included.
 */
const EmulatorBetaNotice = ({
  core,
  entryId,
  frame,
  platform,
}: {
  core: string | null | undefined;
  entryId: string;
  /** The element over the picture. It can go away while this component stays. */
  frame: Element | null;
  platform?: string;
}) => {
  const localizer = useUiLocalizer();
  const [dismissedId, setDismissedId] = useState<string>();
  const system = getBetaSystem(core, platform);
  if (!(frame && system) || dismissedId === entryId) return null;
  return createPortal(
    <Notice
      className="emulator-save-offer"
      id="emulator-beta-notice"
      level="info"
      onDismiss={() => setDismissedId(entryId)}
    >
      <span className="emulator-save-offer-text">
        <b>{localizer.message("ui.player.betaNotice.summary", { system })}</b>
        <span>{localizer.message("ui.player.betaNotice.detail")}</span>
      </span>
    </Notice>,
    frame,
  );
};

export { EmulatorBetaNotice };
