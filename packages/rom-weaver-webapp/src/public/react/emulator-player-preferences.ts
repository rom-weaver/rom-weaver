import { useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { setEmulatorRecentSaveLimit } from "../../storage/browser/emulator-saves.ts";
import {
  readPlayerPreferences,
  writePlayerPreferences,
  type PlayerPreferences,
} from "../../storage/browser/emulator-state-slots.ts";

const logger = createLogger("emulator-player-preferences");

/** The player's own choices, kept in this browser. */
const usePlayerPreferences = () => {
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const change = (next: Partial<PlayerPreferences>) => {
    const merged = { ...preferences, ...next };
    setPreferences(merged);
    try {
      writePlayerPreferences(merged);
      setEmulatorRecentSaveLimit(undefined);
    } catch (error) {
      // The choice still applies to this page.
      setEmulatorRecentSaveLimit(merged.savesKept);
      logger.warn("could not store the player preferences", { message: String(error) });
    }
  };
  return { change, preferences };
};

export { usePlayerPreferences };
