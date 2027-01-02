/**
 * Which section of the player menu holds what. EmulatorJS's settings are placed by their own names. One that is not
 * named here goes to Core options, so none can disappear.
 */
import type { autoSaveChoices } from "./emulator-player-preferences.ts";
import { padRows, type PadMenu } from "./emulator-pad-menu.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import {
  EMULATOR_ASPECT_RATIOS,
  EMULATOR_AUTO_SAVE_MINUTES,
  EMULATOR_STOP_SAVES,
  type EmulatorAspectRatio,
  type EmulatorStopSave,
} from "../../storage/browser/emulator-settings-schema.ts";
import { EMULATOR_RECENT_SAVE_COUNTS } from "../../storage/browser/emulator-state-slots.ts";
import type { EmulatorPlayerCommand, EmulatorPlayerState } from "./components/emulator-player-controls.ts";
import type { PlayerMenuData, PlayerSetting } from "./components/emulator-player-menu-script.ts";
import { SLOT_SIZES, type SlotSize } from "../../storage/browser/emulator-state-slots.ts";

const MENU_TABS = ["play", "states", "save", "picture", "capture", "controls", "cheats", "core"] as const;

type MenuTab = (typeof MENU_TABS)[number];
type MenuScope = "global" | "system" | "game";
type MessageId = Parameters<Localizer["message"]>[0];

const EMULATOR_ASPECT_RATIO_MESSAGES: Readonly<Record<EmulatorAspectRatio, MessageId>> = {
  "1:1": "ui.player.aspect.1x1",
  "16:9": "ui.player.aspect.16x9",
  "4:3": "ui.player.aspect.4x3",
  auto: "ui.player.aspect.auto",
  stretch: "ui.player.aspect.stretch",
};

const TAB_MESSAGES = {
  capture: "ui.player.tab.capture",
  cheats: "ui.player.cheats",
  controls: "ui.player.controls",
  core: "ui.player.tab.core",
  picture: "ui.player.tab.picture",
  play: "ui.player.tab.play",
  save: "ui.player.tab.save",
  states: "ui.player.tab.states",
} as const satisfies Record<MenuTab, MessageId>;

type MenuRowControl =
  | { kind: "action"; text: string; onClick: (fromPointer: boolean) => void }
  | { kind: "toggle"; checked: boolean; onChange: (checked: boolean) => void }
  | { kind: "select"; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }
  | { kind: "range"; value: number; onChange: (value: number) => void }
  | { kind: "hold"; text: string; onHold: (held: boolean) => void }
  | { kind: "file"; text: string; onFile: (file: File) => void }
  | { kind: "open"; tab: MenuTab };

type MenuRow = {
  key: string;
  tab: MenuTab;
  /** The heading the row is under; empty for none. */
  group?: string;
  label: string;
  /** EmulatorJS's own name for it, which the search also matches. */
  ejsName: string;
  note?: string;
  info?: string;
  control: MenuRowControl;
  /** It does nothing without a running game. */
  needsGame?: boolean;
  /** The section draws this itself, so the row shows only in a search. */
  searchOnly?: boolean;
};

type MenuContext = {
  localizer: Localizer;
  data: PlayerMenuData | undefined;
  player: EmulatorPlayerState | undefined;
  fullscreen: boolean;
  send: (command: EmulatorPlayerCommand, value?: unknown) => void;
  changeSetting: (setting: PlayerSetting, value: string) => void;
  /** What the rewind switch shows. The running core picks it up only when it starts again. */
  rewind: boolean;
  setRewind: (on: boolean) => void;
  holdRewind: (held: boolean) => void;
  playPause: (fromPointer: boolean) => void;
  stop: () => void;
  stopped: boolean;
  restart: (fromPointer: boolean) => void;
  toggleFullscreen: () => void;
  slotSize: SlotSize;
  setSlotSize: (size: SlotSize) => void;
  aspectRatio: EmulatorAspectRatio;
  setAspectRatio: (aspectRatio: EmulatorAspectRatio) => void;
  /** Undefined while save storage is off, when stored saves stay as they are. */
  savesKept: number | undefined;
  setSavesKept: (count: number) => void;
  autoSaves: ReturnType<typeof autoSaveChoices>;
  changeAutoSaves: (change: Partial<ReturnType<typeof autoSaveChoices>>) => void;
  /** Unset while there is no save to export. */
  exportSave: (() => void) | undefined;
  importSave: (file: File) => void;
  loadStateFile: (file: File) => void;
  /** The on-screen pad of the running game's system. */
  pad?: PadMenu;
};

/** The values EmulatorJS and its cores give to on and to off. Their labels are translated, so those cannot tell. */
const ON_OFF_VALUES = [
  ["enabled", "disabled"],
  ["on", "off"],
  ["true", "false"],
  ["yes", "no"],
  ["show", "hide"],
  ["visible", "hidden"],
] as const;

/** The two values of an on/off setting, which the app shows as a switch. */
const toggleValues = ({ choices, value }: PlayerSetting) => {
  if (choices.length !== 2 || !choices.some((choice) => choice.value === value)) return undefined;
  const named = (name: string) => choices.find((choice) => choice.value.toLowerCase() === name)?.value;
  for (const [onName, offName] of ON_OFF_VALUES) {
    const on = named(onName);
    const off = named(offName);
    if (on !== undefined && off !== undefined) return { off, on };
  }
  return undefined;
};

type Placement = { tab: MenuTab; group?: string; label: string; note?: string };

const settingRow = (context: MenuContext, setting: PlayerSetting, placement: Placement): MenuRow => {
  const toggle = toggleValues(setting);
  const control: MenuRowControl = toggle
    ? {
        checked: setting.value === toggle.on,
        kind: "toggle",
        onChange: (checked) => context.changeSetting(setting, checked ? toggle.on : toggle.off),
      }
    : {
        kind: "select",
        onChange: (value) => context.changeSetting(setting, value),
        options: setting.choices,
        value: setting.value,
      };
  return {
    ...placement,
    control,
    ejsName: `${setting.label} ${setting.name}`,
    info: setting.info,
    key: `setting:${setting.id}`,
    needsGame: true,
  };
};

/** Settings the app draws in another way. The slot tiles choose the slot. The Play section has its own switch. */
// The app's own pad replaces EmulatorJS's, so EmulatorJS's two settings for it do nothing.
const DRAWN_ELSEWHERE = new Set([
  "save-state-slot",
  "rewindEnabled",
  "virtual-gamepad",
  "virtual-gamepad-left-handed-mode",
]);

/** Hands out EmulatorJS's settings by name; `rest` is what no section asked for. */
const createSettingPicker = (context: MenuContext) => {
  const all = (context.data?.sections ?? []).flatMap((section) =>
    section.settings.map((setting) => ({ section: section.title, setting })),
  );
  const taken = new Set<PlayerSetting>();
  return {
    pick: (name: string, placement: Placement): MenuRow[] =>
      all
        .filter(({ setting }) => setting.name === name)
        .map(({ setting }) => {
          taken.add(setting);
          return settingRow(context, setting, placement);
        }),
    /** Rows that keep EmulatorJS's own heading and name, for the settings no `pick` has taken. */
    underOwnHeading: (tab: MenuTab, wanted: (name: string) => boolean): MenuRow[] =>
      all
        .filter(({ setting }) => wanted(setting.name) && !(taken.has(setting) || DRAWN_ELSEWHERE.has(setting.name)))
        .map(({ section, setting }) => {
          taken.add(setting);
          return settingRow(context, setting, { group: section, label: setting.label, tab });
        }),
  };
};

type SettingPicker = ReturnType<typeof createSettingPicker>;

const action = (
  { key, tab, group, label, ejsName }: Pick<MenuRow, "key" | "tab" | "group" | "label" | "ejsName">,
  text: string,
  onClick: (fromPointer: boolean) => void,
): MenuRow => ({ control: { kind: "action", onClick, text }, ejsName, group, key, label, needsGame: true, tab });

/** A row that stands for a part of a section, for the search. */
const sectionRow = (context: MenuContext, tab: MenuTab, label: MessageId, ejsName = ""): MenuRow => ({
  control: { kind: "open", tab },
  ejsName,
  key: label,
  label: context.localizer.message(label),
  searchOnly: true,
  tab,
});

const speedRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const { localizer, player } = context;
  const text = localizer.message.bind(localizer);
  const group = text("ui.player.group.speed");
  const at = (label: MessageId, note?: MessageId): Placement => ({
    group,
    label: text(label),
    note: note && text(note),
    tab: "play",
  });
  const rows: MenuRow[] = [
    ...settings.pick("fastForward", at("ui.player.fastForward")),
    ...settings.pick("ff-ratio", at("ui.player.setting.fastRatio")),
    ...settings.pick("slowMotion", at("ui.player.slowMotion")),
    ...settings.pick("sm-ratio", at("ui.player.setting.slowRatio", "ui.player.setting.timesSlower")),
  ];
  // The other speed rows are EmulatorJS's own, which such a core hides. This one is the app's.
  if (player?.canChangeSpeed !== false && player?.canRewind !== false) {
    rows.push({
      ...at("ui.player.bar.rewind", "ui.player.setting.rewindNote"),
      control: { checked: context.rewind, kind: "toggle", onChange: context.setRewind },
      ejsName: "Rewind Enabled",
      key: "rewind",
      needsGame: true,
    });
  }
  if (player?.rewind) {
    rows.push({
      ...at("ui.player.rewind"),
      control: { kind: "hold", onHold: context.holdRewind, text: text("ui.player.bar.rewind") },
      ejsName: "Rewind",
      key: "hold-rewind",
      needsGame: true,
    });
  }
  rows.push(
    ...settings.pick("rewind-granularity", at("ui.player.setting.rewindStep", "ui.player.setting.rewindStepNote")),
  );
  return rows;
};

const playRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const { localizer, player, fullscreen } = context;
  const text = localizer.message.bind(localizer);
  const row = (key: string, label: MessageId, ejsName: string) => ({
    ejsName,
    key,
    label: text(label),
    tab: "play" as const,
  });
  const sound = text("ui.player.sound");
  return [
    action(
      row("pause", "ui.player.setting.playPause", "Play/Pause"),
      text(player?.paused ? "ui.player.play" : "ui.player.pause"),
      context.playPause,
    ),
    {
      ...action(row("stop", "ui.player.bar.stop", "Exit Emulation"), text("ui.player.bar.stop"), context.stop),
      // Stop also closes a stopped game.
      needsGame: false,
      note: context.stopped ? undefined : text("ui.player.setting.stopNote"),
    },
    action(row("restart", "ui.player.restart", "Restart"), text("ui.player.restart"), context.restart),
    ...settings.pick("disk", { label: text("ui.player.setting.disc"), tab: "play" }),
    {
      ...action(
        row("fullscreen", "ui.player.fullscreen", "Fullscreen"),
        text(fullscreen ? "ui.player.bar.exit" : "ui.player.setting.enter"),
        context.toggleFullscreen,
      ),
      needsGame: false,
    },
    ...speedRows(context, settings),
    {
      control: { checked: player?.muted === true, kind: "toggle", onChange: (on) => context.send("mute", on) },
      ejsName: "Mute",
      group: sound,
      key: "mute",
      label: text("ui.player.mute"),
      needsGame: true,
      tab: "play",
    },
    {
      control: {
        kind: "range",
        onChange: (value) => context.send("volume", value / 100),
        value: Math.round((player?.volume ?? 0) * 100),
      },
      ejsName: "Volume",
      group: sound,
      key: "volume",
      label: text("ui.player.volume"),
      needsGame: true,
      tab: "play",
    },
  ];
};

const autoSaveRows = ({ localizer, autoSaves, changeAutoSaves }: MenuContext): MenuRow[] => {
  const text = localizer.message.bind(localizer);
  const shared = { ejsName: "", group: text("ui.player.autoSave"), tab: "states" as const };
  const interval: MenuRow = {
    ...shared,
    control: {
      kind: "select",
      onChange: (value) => changeAutoSaves({ autoSaveMinutes: Number(value) }),
      options: EMULATOR_AUTO_SAVE_MINUTES.map((count) => ({
        label: text("ui.player.setting.minutes", { count }),
        value: String(count),
      })),
      value: String(autoSaves.autoSaveMinutes),
    },
    key: "autoSaveMinutes",
    label: text("ui.player.setting.autoSaveMinutes"),
    note: text("ui.player.setting.autoSaveMinutesNote"),
  };
  return [
    {
      ...shared,
      control: {
        checked: autoSaves.autoSave,
        kind: "toggle",
        onChange: (autoSave) => changeAutoSaves({ autoSave }),
      },
      key: "autoSave",
      label: text("ui.player.setting.autoSave"),
      note: text("ui.player.setting.autoSaveNote"),
    },
    ...(autoSaves.autoSave ? [interval] : []),
    {
      ...shared,
      control: {
        kind: "select",
        onChange: (value) => changeAutoSaves({ stopSave: value as EmulatorStopSave }),
        options: EMULATOR_STOP_SAVES.map((value) => ({ label: text(`ui.player.setting.stopSave.${value}`), value })),
        value: autoSaves.stopSave,
      },
      key: "stopSave",
      label: text("ui.player.setting.stopSave"),
      note: text("ui.player.setting.stopSaveNote"),
    },
  ];
};

const stateRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const { localizer, slotSize } = context;
  const text = localizer.message.bind(localizer);
  const group = text("ui.player.group.options");
  return [
    sectionRow(context, "states", "ui.player.setting.saveSlot", "Save State"),
    sectionRow(context, "states", "ui.player.setting.loadSlot", "Load State"),
    sectionRow(context, "states", "ui.player.setting.chooseSlot", "Save State Slot"),
    {
      control: {
        kind: "select",
        onChange: (value) => context.setSlotSize(value as SlotSize),
        options: SLOT_SIZES.map((size) => ({ label: text(`ui.player.size.${size}`), value: size })),
        value: slotSize,
      },
      ejsName: "",
      key: "slotSize",
      label: text("ui.player.setting.pictureSize"),
      searchOnly: true,
      tab: "states",
    },
    ...autoSaveRows(context),
    ...settings.pick("save-state-location", { group, label: text("ui.player.setting.stateLocation"), tab: "states" }),
    {
      control: { kind: "file", onFile: context.loadStateFile, text: text("ui.player.setting.choose") },
      ejsName: "Drop save state here to load",
      group,
      key: "stateFile",
      label: text("ui.player.setting.stateFile"),
      tab: "states",
    },
  ];
};

const saveRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const { localizer, exportSave } = context;
  const text = localizer.message.bind(localizer);
  const rows: MenuRow[] = [
    sectionRow(context, "save", "ui.player.setting.instantSave", "System Save interval"),
    sectionRow(context, "save", "ui.player.setting.recentSaves"),
    sectionRow(context, "save", "ui.player.setting.copySaves"),
    ...settings.pick("save-save-interval", { label: text("ui.player.setting.saveInterval"), tab: "save" }),
  ];
  const { savesKept } = context;
  if (savesKept !== undefined) {
    rows.push({
      control: {
        kind: "select",
        onChange: (value) => context.setSavesKept(Number(value)),
        options: EMULATOR_RECENT_SAVE_COUNTS.map((count) => ({ label: String(count), value: String(count) })),
        value: String(savesKept),
      },
      ejsName: "",
      key: "savesKept",
      label: text("ui.player.setting.savesKept"),
      note: text("ui.player.setting.savesKeptNote"),
      tab: "save",
    });
  }
  if (exportSave) {
    const row = {
      ejsName: "Export Save File",
      key: "exportSave",
      label: text("ui.player.setting.exportSave"),
      tab: "save" as const,
    };
    rows.push({ ...action(row, text("ui.player.export"), exportSave), needsGame: false });
  }
  rows.push({
    control: { kind: "file", onFile: context.importSave, text: text("ui.player.import") },
    ejsName: "Import Save File",
    key: "importSave",
    label: text("ui.player.setting.importSave"),
    tab: "save",
  });
  return rows;
};

const pictureRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const text = context.localizer.message.bind(context.localizer);
  const at = (label: MessageId): Placement => ({ label: text(label), tab: "picture" });
  return [
    {
      control: {
        kind: "select",
        onChange: (value) => context.setAspectRatio(value as EmulatorAspectRatio),
        options: EMULATOR_ASPECT_RATIOS.map((ratio) => ({
          label: text(EMULATOR_ASPECT_RATIO_MESSAGES[ratio]),
          value: ratio,
        })),
        value: context.aspectRatio,
      },
      ejsName: "Aspect ratio",
      key: "aspectRatio",
      label: text("ui.player.setting.aspectRatio"),
      tab: "picture",
    },
    ...settings.pick("shader", at("ui.player.setting.shader")),
    ...settings.pick("videoRotation", at("ui.player.setting.rotation")),
    ...settings.pick("fps", at("ui.player.setting.fps")),
    ...settings.pick("vsync", at("ui.player.setting.vsync")),
  ];
};

const captureRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const { localizer, player, send } = context;
  const text = localizer.message.bind(localizer);
  const shot = text("ui.player.group.screenshot");
  const recording = text("ui.player.group.recording");
  const at = (group: string, label: MessageId): Placement => ({ group, label: text(label), tab: "capture" });
  // Build the rows even when left out, or their settings land in the core section.
  const recordingRows: MenuRow[] = [
    {
      control: { checked: player?.recording === true, kind: "toggle", onChange: (on) => send("record", on) },
      ejsName: "Start Screen Recording, Stop Screen Recording",
      group: recording,
      key: "record",
      label: text("ui.player.record"),
      needsGame: true,
      tab: "capture",
    },
    ...settings.pick("screenRecordFPS", at(recording, "ui.player.setting.frameRate")),
    ...settings.pick("screenRecordFormat", at(recording, "ui.player.setting.format")),
    ...settings.pick("screenRecordUpscale", at(recording, "ui.player.setting.size")),
    ...settings.pick("screenRecordVideoBitrate", at(recording, "ui.player.setting.videoQuality")),
    ...settings.pick("screenRecordAudioBitrate", at(recording, "ui.player.setting.audioQuality")),
  ];
  return [
    action(
      {
        ejsName: "Take Screenshot",
        group: shot,
        key: "screenshot",
        label: text("ui.player.setting.screenshot"),
        tab: "capture",
      },
      text("ui.player.setting.take"),
      () => send("screenshot"),
    ),
    ...settings.pick("screenshotSource", at(shot, "ui.player.setting.source")),
    ...settings.pick("screenshotFormat", at(shot, "ui.player.setting.format")),
    ...settings.pick("screenshotUpscale", at(shot, "ui.player.setting.size")),
    ...(player?.canRecord === false ? [] : recordingRows),
  ];
};

const controlRows = (context: MenuContext, settings: SettingPicker): MenuRow[] => {
  const text = context.localizer.message.bind(context.localizer);
  const touch = text("ui.player.group.touch");
  const keyboard = text("ui.player.group.keyboard");
  const at = (group: string, label: MessageId): Placement => ({ group, label: text(label), tab: "controls" });
  return [
    sectionRow(context, "controls", "ui.player.setting.bindings", "Control Settings"),
    sectionRow(context, "controls", "ui.player.setting.gamepad", "Connected Gamepad"),
    sectionRow(context, "controls", "ui.player.setting.resetBindings", "Reset, Clear"),
    sectionRow(
      context,
      "controls",
      "ui.player.setting.hotkeys",
      "Quick Save State, Quick Load State, Change State Slot, Fast Forward, Slow Motion, Rewind",
    ),
    ...(context.pad ? padRows(context.pad, context.localizer) : []),
    ...settings.pick("menu-bar-button", at(touch, "ui.player.setting.touchMenuButton")),
    ...settings.pick("menubarBehavior", at(keyboard, "ui.player.setting.barTrigger")),
    ...settings.pick("keyboardInput", at(keyboard, "ui.player.setting.directKeyboard")),
    ...settings.pick("altKeyboardInput", at(keyboard, "ui.player.setting.altKey")),
    ...settings.pick("lockMouse", at(keyboard, "ui.player.setting.lockMouse")),
    sectionRow(context, "controls", "ui.player.setting.contextMenu", "Context Menu"),
    ...settings.underOwnHeading(
      "controls",
      (name) => name === "autofireInterval" || name.startsWith("controller-port-device-p"),
    ),
  ];
};

/** Every row of the menu, in the order the sections show them. */
const menuRows = (context: MenuContext): MenuRow[] => {
  const settings = createSettingPicker(context);
  const rows = [
    ...playRows(context, settings),
    ...stateRows(context, settings),
    ...saveRows(context, settings),
    ...pictureRows(context, settings),
    ...captureRows(context, settings),
    ...controlRows(context, settings),
    sectionRow(context, "cheats", "ui.player.setting.toggleCheat", "Cheats"),
    sectionRow(context, "cheats", "ui.player.setting.addCheat", "Add Cheat Code"),
    sectionRow(context, "core", "ui.player.setting.coreOptions", "Backend Core Options"),
  ];
  // Last, because it takes every setting that no section above asked for.
  return [...rows, ...settings.underOwnHeading("core", () => true)];
};

/** The rows whose name, or EmulatorJS's name, holds the words typed. */
const searchMenuRows = (rows: readonly MenuRow[], query: string) => {
  const wanted = query.trim().toLocaleLowerCase();
  return rows.filter((row) => `${row.label} ${row.ejsName}`.toLocaleLowerCase().includes(wanted));
};

export type { MenuContext, MenuRow, MenuScope, MenuTab };
export { EMULATOR_ASPECT_RATIO_MESSAGES, MENU_TABS, menuRows, searchMenuRows, TAB_MESSAGES };
