import { useState } from "react";
import { createPortal } from "react-dom";
import { useUiLocalizer } from "../settings-context.tsx";
import { EmulatorPlayerNotice } from "./emulator-player-notice.tsx";
import { getBetaSystem } from "./emulatorjs.ts";

/**
 * A row over the picture of a beta system's game, like the save offer's. It shows for each game that loads, and closes
 * by itself. A dismissal holds for that game, even across restarts.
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
    <EmulatorPlayerNotice id="emulator-beta-notice" onDismiss={() => setDismissedId(entryId)} subject={entryId}>
      <span className="emulator-save-offer-text">
        <b>{localizer.message("ui.player.betaNotice.summary", { system })}</b>
        <span>{localizer.message("ui.player.betaNotice.detail")}</span>
      </span>
    </EmulatorPlayerNotice>,
    frame,
  );
};

export { EmulatorBetaNotice };
