import { useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { PLAYER_PREFERENCES_KEY, readStoredPlayerPreferences } from "../../storage/browser/emulator-state-slots.ts";
import { setEmulatorRecentSaveLimit } from "../../storage/browser/emulator-saves.ts";

const logger = createLogger("emulator-player-preferences");

const SLOT_SIZES = ["small", "medium", "large"] as const;

type SlotSize = (typeof SLOT_SIZES)[number];
type PlayerPreferences = { slotSize: SlotSize; savesKept: number };

const readPlayerPreferences = (): PlayerPreferences => {
  const { slotSize, savesKept } = readStoredPlayerPreferences();
  return { savesKept, slotSize: SLOT_SIZES.find((size) => size === slotSize) ?? "small" };
};

/** The player's own choices, kept in this browser. */
const usePlayerPreferences = () => {
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const change = (next: Partial<PlayerPreferences>) => {
    const merged = { ...preferences, ...next };
    setPreferences(merged);
    try {
      globalThis.localStorage?.setItem(PLAYER_PREFERENCES_KEY, JSON.stringify(merged));
      setEmulatorRecentSaveLimit(undefined);
    } catch (error) {
      // The choice still applies to this page.
      setEmulatorRecentSaveLimit(merged.savesKept);
      logger.warn("could not store the player preferences", { message: String(error) });
    }
  };
  return { change, preferences };
};

export type { SlotSize };
export { SLOT_SIZES, usePlayerPreferences };
