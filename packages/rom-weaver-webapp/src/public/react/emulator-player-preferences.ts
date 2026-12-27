import { useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import {
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_RECENT_SAVE_DEFAULT,
} from "../../storage/browser/emulator-state-slots.ts";

const logger = createLogger("emulator-player-preferences");

const STORAGE_KEY = "rom-weaver-emulator-player";
const SLOT_SIZES = ["small", "medium", "large"] as const;

type SlotSize = (typeof SLOT_SIZES)[number];
type PlayerPreferences = { slotSize: SlotSize; savesKept: number };

const readPlayerPreferences = (): PlayerPreferences => {
  let stored: Partial<PlayerPreferences> = {};
  try {
    stored = (JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "null") as typeof stored | null) ?? {};
  } catch (error) {
    logger.warn("could not read the player preferences", { message: String(error) });
  }
  const { slotSize, savesKept } = stored;
  return {
    savesKept: EMULATOR_RECENT_SAVE_COUNTS.find((count) => count === savesKept) ?? EMULATOR_RECENT_SAVE_DEFAULT,
    slotSize: SLOT_SIZES.find((size) => size === slotSize) ?? "small",
  };
};

/** The player's own choices, kept in this browser. */
const usePlayerPreferences = () => {
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const change = (next: Partial<PlayerPreferences>) => {
    const merged = { ...preferences, ...next };
    setPreferences(merged);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch (error) {
      // The choice still applies to this page.
      logger.warn("could not store the player preferences", { message: String(error) });
    }
  };
  return { change, preferences };
};

export type { SlotSize };
export { readPlayerPreferences, SLOT_SIZES, usePlayerPreferences };
