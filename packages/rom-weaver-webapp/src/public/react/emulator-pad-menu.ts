/** The on-screen pad's rows in the menu's controls section. */

import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { defaultDirection, hasStickClicks, type PadSystem } from "./emulator-pad-layouts.ts";
import {
  PAD_MODES,
  PAD_OPACITIES,
  PAD_SIZES,
  type PadMode,
  type PadPreferences,
  type PadSize,
} from "./emulator-pad-preferences.ts";
import type { MenuRow } from "./emulator-menu-features.ts";

type PadMenu = {
  system: PadSystem;
  /** Port 1 holds a controller with sticks. */
  analog: boolean;
  preferences: PadPreferences;
  change: (next: Partial<PadPreferences>) => void;
};

const MODE_MESSAGES: Record<PadMode, MessageId> = {
  auto: "ui.player.pad.auto",
  off: "ui.player.pad.off",
  on: "ui.player.pad.on",
};

const SIZE_MESSAGES: Record<PadSize, MessageId> = {
  large: "ui.player.size.large",
  medium: "ui.player.size.medium",
  small: "ui.player.size.small",
};

const padRows = ({ system, analog, preferences, change }: PadMenu, localizer: Localizer): MenuRow[] => {
  const text = (id: MessageId, values?: Record<string, number>) => localizer.message(id, values);
  const row = (key: string, label: MessageId, control: MenuRow["control"]): MenuRow => ({
    control,
    ejsName: "On-screen gamepad",
    group: text("ui.player.pad"),
    key,
    label: text(label),
    tab: "controls",
  });
  const select = <Value extends string>({
    key,
    label,
    value,
    choices,
    name,
    onChange,
  }: {
    key: string;
    label: MessageId;
    value: Value;
    choices: readonly Value[];
    name: (choice: Value) => string;
    onChange: (choice: Value) => void;
  }) =>
    row(key, label, {
      kind: "select",
      onChange: (next) => onChange(next as Value),
      options: choices.map((choice) => ({ label: name(choice), value: choice })),
      value,
    });
  const toggle = (key: string, label: MessageId, checked: boolean, onChange: (on: boolean) => void) =>
    row(key, label, { checked, kind: "toggle", onChange });
  return [
    select({
      choices: PAD_MODES,
      key: "padMode",
      label: "ui.player.setting.padMode",
      name: (mode) => text(MODE_MESSAGES[mode]),
      onChange: (mode) => change({ mode }),
      value: preferences.mode,
    }),
    select({
      choices: ["dpad", "stick"] as const,
      key: "padDirection",
      label: "ui.player.setting.padDirection",
      name: (direction) => text(direction === "dpad" ? "ui.player.pad.dpad" : "ui.player.pad.stick"),
      onChange: (direction) => change({ directions: { ...preferences.directions, [system]: direction } }),
      value: preferences.directions[system] ?? defaultDirection(system),
    }),
    ...(hasStickClicks(system, analog)
      ? [
          toggle("padDoubleTap", "ui.player.setting.padDoubleTap", preferences.doubleTapClick, (doubleTapClick) =>
            change({ doubleTapClick }),
          ),
        ]
      : []),
    select({
      choices: PAD_SIZES,
      key: "padSize",
      label: "ui.player.setting.padSize",
      name: (size) => text(SIZE_MESSAGES[size]),
      onChange: (size) => change({ size }),
      value: preferences.size,
    }),
    select({
      choices: PAD_OPACITIES,
      key: "padOpacity",
      label: "ui.player.setting.padOpacity",
      name: (opacity) => `${opacity}%`,
      onChange: (opacity) => change({ opacity }),
      value: preferences.opacity,
    }),
    toggle("padKeys", "ui.player.setting.padKeys", preferences.keyLabels, (keyLabels) => change({ keyLabels })),
    toggle("padLeftHanded", "ui.player.setting.leftHanded", preferences.leftHanded, (leftHanded) =>
      change({ leftHanded }),
    ),
  ];
};

export type { PadMenu };
export { padRows };
