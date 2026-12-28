import { EMULATOR_RECENT_SAVE_COUNTS, EMULATOR_SLOT_SIZES } from "./emulator-settings-schema.ts";
import type { EmulatorPlayerPreferences } from "./emulator-settings-schema.ts";
import { readEmulatorSettings, setEmulatorPlayerPreferences } from "./emulator-settings.ts";

/** Slot 1 lives in a save record's `state`; slots 2 and up keep their bytes in the state store. */
const EMULATOR_STATE_SLOTS = 9;

/** How many recent in-game saves a game can keep. The default applies until the player picks another. */
const SLOT_SIZES = EMULATOR_SLOT_SIZES;
type SlotSize = (typeof SLOT_SIZES)[number];
type PlayerPreferences = EmulatorPlayerPreferences;

/** The player's choices as this browser stores them. The limit has a default when none is stored. */
const readPlayerPreferences = (): PlayerPreferences => ({ ...readEmulatorSettings().global.player });

/** Throws when this browser refuses the write. */
const writePlayerPreferences = (preferences: PlayerPreferences) => {
  setEmulatorPlayerPreferences(preferences, { throwOnStorageError: true });
};

/** Dispatched on the window after a player's save state is stored or fails to store. */
const EMULATOR_STATES_CHANGED_EVENT = "rom-weaver-emulator-states-changed";
/** Dispatched on the window after a player's in-game save or recent list changes. */
const EMULATOR_SAVES_CHANGED_EVENT = "rom-weaver-emulator-saves-changed";

export {
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_SAVES_CHANGED_EVENT,
  EMULATOR_STATE_SLOTS,
  EMULATOR_STATES_CHANGED_EVENT,
  readPlayerPreferences,
  SLOT_SIZES,
  writePlayerPreferences,
};
export type { PlayerPreferences, SlotSize };
