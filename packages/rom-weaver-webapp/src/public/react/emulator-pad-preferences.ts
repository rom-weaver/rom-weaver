/** The player's choices for the on-screen pad, kept in this browser and shared by the bar, the menu and the pad. */

import { useSyncExternalStore } from "react";
import { createLogger } from "../../lib/logging.ts";
import type { PadDirection, PadSystem } from "./emulator-pad-layouts.ts";

const logger = createLogger("emulator-pad-preferences");

const PAD_PREFERENCES_KEY = "rom-weaver.emulator-pad";

/** `auto` shows the pad on a touch screen with no gamepad in use. */
const PAD_MODES = ["auto", "on", "off"] as const;
const PAD_SIZES = ["small", "medium", "large"] as const;
const PAD_OPACITIES = ["40", "70", "100"] as const;

type PadMode = (typeof PAD_MODES)[number];
type PadSize = (typeof PAD_SIZES)[number];
type PadOpacity = (typeof PAD_OPACITIES)[number];

type PadPreferences = {
  mode: PadMode;
  size: PadSize;
  opacity: PadOpacity;
  keyLabels: boolean;
  leftHanded: boolean;
  doubleTapClick: boolean;
  /** The direction control picked for a system. A system without an entry has its own controller's. */
  directions: Partial<Record<PadSystem, PadDirection>>;
};

const PAD_SIZE_FACTORS: Record<PadSize, number> = { large: 1.15, medium: 1, small: 0.85 };

const DEFAULTS: PadPreferences = {
  directions: {},
  doubleTapClick: true,
  keyLabels: true,
  leftHanded: false,
  mode: "auto",
  opacity: "100",
  size: "medium",
};

const oneOf = <Value>(choices: readonly Value[], value: unknown, fallback: Value) =>
  choices.find((choice) => choice === value) ?? fallback;

const parse = (stored: string | null | undefined): PadPreferences => {
  let value: Partial<Record<keyof PadPreferences, unknown>> = {};
  try {
    value = (JSON.parse(stored ?? "null") as typeof value) ?? {};
  } catch (error) {
    logger.warn("could not read the on-screen pad choices", { message: String(error) });
  }
  const flag = (entry: unknown, fallback: boolean) => (typeof entry === "boolean" ? entry : fallback);
  const directions = typeof value.directions === "object" && value.directions ? value.directions : {};
  return {
    directions: directions as PadPreferences["directions"],
    doubleTapClick: flag(value.doubleTapClick, DEFAULTS.doubleTapClick),
    keyLabels: flag(value.keyLabels, DEFAULTS.keyLabels),
    leftHanded: flag(value.leftHanded, DEFAULTS.leftHanded),
    mode: oneOf(PAD_MODES, value.mode, DEFAULTS.mode),
    opacity: oneOf(PAD_OPACITIES, value.opacity, DEFAULTS.opacity),
    size: oneOf(PAD_SIZES, value.size, DEFAULTS.size),
  };
};

const listeners = new Set<() => void>();
/** The stored text last read, so an unchanged store gives the same object. */
let cache: { stored: string | null | undefined; preferences: PadPreferences } | undefined;
/** Choices the browser would not store. They still apply to this page. */
let unstored: PadPreferences | undefined;

const readStored = () => {
  try {
    return globalThis.localStorage?.getItem(PAD_PREFERENCES_KEY);
  } catch (error) {
    logger.warn("could not read the on-screen pad choices", { message: String(error) });
    return undefined;
  }
};

const readPadPreferences = (): PadPreferences => {
  if (unstored) return unstored;
  const stored = readStored();
  if (!cache || cache.stored !== stored) cache = { preferences: parse(stored), stored };
  return cache.preferences;
};

const changePadPreferences = (next: Partial<PadPreferences>) => {
  const merged = { ...readPadPreferences(), ...next };
  try {
    globalThis.localStorage?.setItem(PAD_PREFERENCES_KEY, JSON.stringify(merged));
    unstored = undefined;
  } catch (error) {
    logger.warn("could not store the on-screen pad choices", { message: String(error) });
    unstored = merged;
  }
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const usePadPreferences = () => useSyncExternalStore(subscribe, readPadPreferences, () => DEFAULTS);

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
