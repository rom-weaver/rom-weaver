/** The player's choices for the on-screen pad, kept in this browser and shared by the bar, the menu and the pad. */

import { useSyncExternalStore } from "react";
import {
  createDefaultEmulatorSettingsStore,
  EMULATOR_PAD_MODES,
  EMULATOR_PAD_OPACITIES,
  EMULATOR_PAD_SIZES,
} from "../../storage/browser/emulator-settings-schema.ts";
import type {
  EmulatorPadGlobalPreferences,
  EmulatorSettingsStore,
} from "../../storage/browser/emulator-settings-schema.ts";
import {
  readEmulatorSettings,
  setEmulatorPadDirection,
  setEmulatorPadGlobal,
  subscribeEmulatorSettings,
} from "../../storage/browser/emulator-settings.ts";
import type { PadDirection, PadSystem } from "./emulator-pad-layouts.ts";

const PAD_PREFERENCES_KEY = "rom-weaver.emulator-pad";

/** `auto` shows the pad on a touch screen with no gamepad in use. */
const PAD_MODES = EMULATOR_PAD_MODES;
const PAD_SIZES = EMULATOR_PAD_SIZES;
const PAD_OPACITIES = EMULATOR_PAD_OPACITIES;

type PadMode = (typeof PAD_MODES)[number];
type PadSize = (typeof PAD_SIZES)[number];

type PadPreferences = EmulatorPadGlobalPreferences & {
  /** The direction control picked for a system. A system without an entry has its own controller's. */
  directions: Partial<Record<PadSystem, PadDirection>>;
};

const PAD_SIZE_FACTORS: Record<PadSize, number> = { large: 1.15, medium: 1, small: 0.85 };

const DEFAULT_PAD = createDefaultEmulatorSettingsStore().global.pad;
const DEFAULTS: PadPreferences = { ...DEFAULT_PAD, directions: {} };

const directionsFromStore = (store: EmulatorSettingsStore): Partial<Record<PadSystem, PadDirection>> => {
  const directions: Partial<Record<PadSystem, PadDirection>> = {};
  for (const system of Object.keys(store.systems) as PadSystem[]) {
    const direction = store.systems[system]?.padDirection;
    if (direction) directions[system] = direction;
  }
  return directions;
};

let cachedStore: EmulatorSettingsStore | undefined;
let cachedPreferences: PadPreferences | undefined;

const readPadPreferences = (): PadPreferences => {
  const store = readEmulatorSettings();
  if (store === cachedStore && cachedPreferences) return cachedPreferences;
  cachedStore = store;
  cachedPreferences = { ...store.global.pad, directions: directionsFromStore(store) };
  return cachedPreferences;
};

const replacePadDirections = (directions: Partial<Record<PadSystem, PadDirection>>) => {
  const current = readPadPreferences().directions;
  for (const system of Object.keys(current) as PadSystem[]) {
    if (!directions[system]) setEmulatorPadDirection(system, undefined);
  }
  for (const system of Object.keys(directions) as PadSystem[]) {
    const direction = directions[system];
    if (direction) setEmulatorPadDirection(system, direction);
  }
};

const changePadPreferences = (next: Partial<PadPreferences>) => {
  const { directions, ...globalPatch } = next;
  if (Object.keys(globalPatch).length) setEmulatorPadGlobal(globalPatch);
  if (directions !== undefined) replacePadDirections(directions ?? {});
};

const usePadPreferences = () => useSyncExternalStore(subscribeEmulatorSettings, readPadPreferences, () => DEFAULTS);

/** Whether the pad is on screen. */
const padShown = (mode: PadMode, { touch, gamepad }: { touch: boolean; gamepad: boolean }) =>
  mode === "on" || (mode === "auto" && touch && !gamepad);

export type { PadMode, PadPreferences, PadSize };
export {
  changePadPreferences,
  PAD_MODES,
  PAD_OPACITIES,
  PAD_PREFERENCES_KEY,
  PAD_SIZE_FACTORS,
  PAD_SIZES,
  padShown,
  readPadPreferences,
  usePadPreferences,
};
