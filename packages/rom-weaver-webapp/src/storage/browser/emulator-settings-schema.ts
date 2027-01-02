import { defaultDirection, type PadDirection, type PadSystem } from "../../public/react/emulator-pad-layouts.ts";

const EMULATOR_SETTINGS_STORAGE_KEY = "rom-weaver-emulator-settings";
const EMULATOR_SETTINGS_STORAGE_VERSION = 1;
const EMULATOR_SETTINGS_EXPORT_FORMAT = "rom-weaver-emulator-settings";
const EMULATOR_SETTINGS_EXPORT_VERSION = 1;
const EMULATOR_SETTINGS_EXPORT_FILE_NAME = "rom-weaver-emulator-settings.json";
const EMULATOR_SETTINGS_STANDALONE_FILE_NAME = "rom-weaver-emulator-settings.rw-emulator-settings.json";
const MAX_EMULATOR_SETTINGS_IMPORT_BYTES = 1024 * 1024;
const EMULATOR_CORE_OPTIONS_CACHE_KEY = "rom-weaver-emulator-core-options";
const EMULATOR_DEFAULT_VOLUME = 0.5;

const EMULATOR_SHADERS = [
  { value: "disabled", label: "Disabled" },
  { value: "2xScaleHQ.glslp", label: "2xScaleHQ" },
  { value: "4xScaleHQ.glslp", label: "4xScaleHQ" },
  { value: "sabr", label: "SABR" },
  { value: "crt-aperture.glslp", label: "CRT aperture" },
  { value: "crt-easymode.glslp", label: "CRT easymode" },
  { value: "crt-geom.glslp", label: "CRT geom" },
  { value: "crt-caligari", label: "CRT caligari" },
  { value: "crt-lottes", label: "CRT lottes" },
  { value: "crt-zfast", label: "CRT zfast" },
  { value: "bicubic", label: "Bicubic" },
  { value: "mix-frames", label: "Mix frames" },
] as const;

const EMULATOR_ASPECT_RATIOS = ["auto", "4:3", "16:9", "1:1", "stretch"] as const;
const EMULATOR_FF_RATIOS = [
  "1.5",
  "2.0",
  "2.5",
  "3.0",
  "3.5",
  "4.0",
  "4.5",
  "5.0",
  "5.5",
  "6.0",
  "6.5",
  "7.0",
  "7.5",
  "8.0",
  "8.5",
  "9.0",
  "9.5",
  "10.0",
  "unlimited",
] as const;
const EMULATOR_SM_RATIOS = [
  "1.5",
  "2.0",
  "2.5",
  "3.0",
  "3.5",
  "4.0",
  "4.5",
  "5.0",
  "5.5",
  "6.0",
  "6.5",
  "7.0",
  "7.5",
  "8.0",
  "8.5",
  "9.0",
  "9.5",
  "10.0",
] as const;
/** EmulatorJS's own input for rewind, which runs only while held. */
export const REWIND_INPUT = 28;
/** The 3DS state grows after launch, so rewind could only return to the launch state. */
export const systemSupportsRewind = (system?: PadSystem | null): boolean => system !== "3ds";
const EMULATOR_REWIND_GRANULARITIES = ["1", "3", "6", "12", "25", "50", "100"] as const;
const EMULATOR_VIDEO_ROTATIONS = ["0", "1", "2", "3"] as const;

const EMULATOR_PAD_MODES = ["auto", "on", "off"] as const;
const EMULATOR_PAD_SIZES = ["small", "medium", "large"] as const;
const EMULATOR_PAD_OPACITIES = ["40", "70", "100"] as const;
const EMULATOR_SLOT_SIZES = ["small", "medium", "large"] as const;
const EMULATOR_RECENT_SAVE_COUNTS = [3, 5, 10, 20] as const;
const EMULATOR_RECENT_SAVE_DEFAULT = 10;
const EMULATOR_AUTO_SAVE_MINUTES = [1, 2, 5, 10, 15, 30] as const;
const EMULATOR_AUTO_SAVE_MINUTES_DEFAULT = 1;
/** Whether Stop auto saves. */
const EMULATOR_STOP_SAVES = ["yes", "no", "ask"] as const;

type EmulatorAspectRatio = (typeof EMULATOR_ASPECT_RATIOS)[number];
type EmulatorPadMode = (typeof EMULATOR_PAD_MODES)[number];
type EmulatorPadSize = (typeof EMULATOR_PAD_SIZES)[number];
type EmulatorPadOpacity = (typeof EMULATOR_PAD_OPACITIES)[number];
type EmulatorSlotSize = (typeof EMULATOR_SLOT_SIZES)[number];
type EmulatorStopSave = (typeof EMULATOR_STOP_SAVES)[number];

type EmulatorSystemInfo = {
  system: Exclude<PadSystem, "generic">;
  core: string;
  label: string;
  controlScheme?: string;
};

const EMULATOR_SYSTEMS: readonly EmulatorSystemInfo[] = [
  { controlScheme: "nes", core: "nes", label: "Nintendo Entertainment System", system: "nes" },
  { controlScheme: "snes", core: "snes", label: "Super Nintendo Entertainment System", system: "snes" },
  { controlScheme: "gb", core: "gb", label: "Game Boy", system: "gb" },
  { controlScheme: "gba", core: "gba", label: "Game Boy Advance", system: "gba" },
  { controlScheme: "n64", core: "n64", label: "Nintendo 64", system: "n64" },
  { controlScheme: "nds", core: "nds", label: "Nintendo DS", system: "nds" },
  { core: "3ds", label: "Nintendo 3DS", system: "3ds" },
  { core: "dolphin", label: "GameCube", system: "gc" },
  { core: "dolphin", label: "Wii", system: "wii" },
  { controlScheme: "psx", core: "psx", label: "PlayStation", system: "psx" },
  { core: "tabstationtoo", label: "PlayStation 2", system: "ps2" },
  { controlScheme: "psp", core: "psp", label: "PlayStation Portable", system: "psp" },
  { controlScheme: "segaMD", core: "segaMD", label: "Sega Mega Drive / Genesis", system: "segaMD" },
  { controlScheme: "segaMS", core: "segaMS", label: "Sega Master System", system: "segaMS" },
  { controlScheme: "segaGG", core: "segaGG", label: "Sega Game Gear", system: "segaGG" },
  { controlScheme: "segaSaturn", core: "segaSaturn", label: "Sega Saturn", system: "segaSaturn" },
  { controlScheme: "atari7800", core: "atari7800", label: "Atari 7800", system: "atari7800" },
  { controlScheme: "lynx", core: "lynx", label: "Atari Lynx", system: "lynx" },
  { controlScheme: "atari2600", core: "atari2600", label: "Atari 2600", system: "atari2600" },
  { controlScheme: "sega32x", core: "sega32x", label: "Sega 32X", system: "sega32x" },
  { controlScheme: "ngp", core: "ngp", label: "Neo Geo Pocket", system: "ngp" },
  { controlScheme: "pce", core: "pce", label: "PC Engine", system: "pce" },
  { controlScheme: "vb", core: "vb", label: "Virtual Boy", system: "vb" },
  { controlScheme: "ws", core: "ws", label: "WonderSwan", system: "ws" },
];

/** The label of `system`, or the core's name for a system that the settings do not list. */
const emulatorSystemLabel = (system: PadSystem, core: string) =>
  EMULATOR_SYSTEMS.find((entry) => entry.system === system)?.label ?? core.toUpperCase();

const EMULATOR_REAL_SYSTEMS: ReadonlySet<PadSystem> = new Set(EMULATOR_SYSTEMS.map((entry) => entry.system));

/** The cores that `vendor/emulatorjs.lock.json` pins. */
export const SHIPPED_CORES: readonly string[] = [
  "azahar",
  "beetle_vb",
  "dolphin",
  "fceumm",
  "gambatte",
  "genesis_plus_gx",
  "handy",
  "mednafen_ngp",
  "mednafen_pce",
  "mednafen_wswan",
  "melonds",
  "mgba",
  "mupen64plus_next",
  "pcsx_rearmed",
  "picodrive",
  "ppsspp",
  "prosystem",
  "smsplus",
  "snes9x",
  "stella2014",
  "tabstationtoo",
  "yabause",
];

const SHIPPED_EMULATOR_CORE_SET: ReadonlySet<string> = new Set(SHIPPED_CORES);

/** `initControlVars().keyMap` from the pinned EmulatorJS build. */
const EMULATOR_KEY_MAP: Readonly<Record<number, string>> = {
  0: "",
  8: "backspace",
  9: "tab",
  13: "enter",
  16: "shift",
  17: "ctrl",
  18: "alt",
  19: "pause/break",
  20: "caps lock",
  27: "escape",
  32: "space",
  33: "page up",
  34: "page down",
  35: "end",
  36: "home",
  37: "left arrow",
  38: "up arrow",
  39: "right arrow",
  40: "down arrow",
  45: "insert",
  46: "delete",
  48: "0",
  49: "1",
  50: "2",
  51: "3",
  52: "4",
  53: "5",
  54: "6",
  55: "7",
  56: "8",
  57: "9",
  65: "a",
  66: "b",
  67: "c",
  68: "d",
  69: "e",
  70: "f",
  71: "g",
  72: "h",
  73: "i",
  74: "j",
  75: "k",
  76: "l",
  77: "m",
  78: "n",
  79: "o",
  80: "p",
  81: "q",
  82: "r",
  83: "s",
  84: "t",
  85: "u",
  86: "v",
  87: "w",
  88: "x",
  89: "y",
  90: "z",
  91: "left window key",
  92: "right window key",
  93: "select key",
  96: "numpad 0",
  97: "numpad 1",
  98: "numpad 2",
  99: "numpad 3",
  100: "numpad 4",
  101: "numpad 5",
  102: "numpad 6",
  103: "numpad 7",
  104: "numpad 8",
  105: "numpad 9",
  106: "multiply",
  107: "add",
  109: "subtract",
  110: "decimal point",
  111: "divide",
  112: "f1",
  113: "f2",
  114: "f3",
  115: "f4",
  116: "f5",
  117: "f6",
  118: "f7",
  119: "f8",
  120: "f9",
  121: "f10",
  122: "f11",
  123: "f12",
  144: "num lock",
  145: "scroll lock",
  186: "semi-colon",
  187: "equal sign",
  188: "comma",
  189: "dash",
  190: "period",
  191: "forward slash",
  192: "grave accent",
  219: "open bracket",
  220: "backslash",
  221: "close bracket",
  222: "single quote",
};

const KEY_NAME_TO_CODE: ReadonlyMap<string, number> = new Map(
  Object.entries(EMULATOR_KEY_MAP).map(([code, name]) => [name, Number(code)]),
);

const lookupEmulatorKeyCode = (value: number | string | undefined): number | undefined => {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return 0;
  const named = KEY_NAME_TO_CODE.get(normalized);
  if (named !== undefined) return named;
  return /^\d+$/.test(normalized) ? Number(normalized) : undefined;
};

type EmulatorControlBinding = {
  keyCode: number;
  gamepad?: string;
  autofire?: boolean;
};

type EmulatorControlsMap = Partial<Record<number, Partial<Record<number, EmulatorControlBinding>>>>;

const binding = (name: string, gamepad?: string): EmulatorControlBinding => {
  const keyCode = lookupEmulatorKeyCode(name) ?? 0;
  return gamepad ? { gamepad, keyCode } : { keyCode };
};

/** `initControlVars().defaultControllers[0]` with key names normalized to numeric key codes. */
const EMULATOR_DEFAULT_CONTROLS: EmulatorControlsMap = {
  0: {
    0: binding("x", "BUTTON_2"),
    1: binding("s", "BUTTON_4"),
    2: binding("v", "SELECT"),
    3: binding("enter", "START"),
    4: binding("up arrow", "DPAD_UP"),
    5: binding("down arrow", "DPAD_DOWN"),
    6: binding("left arrow", "DPAD_LEFT"),
    7: binding("right arrow", "DPAD_RIGHT"),
    8: binding("z", "BUTTON_1"),
    9: binding("a", "BUTTON_3"),
    10: binding("q", "LEFT_TOP_SHOULDER"),
    11: binding("e", "RIGHT_TOP_SHOULDER"),
    12: binding("tab", "LEFT_BOTTOM_SHOULDER"),
    13: binding("r", "RIGHT_BOTTOM_SHOULDER"),
    14: binding("", "LEFT_STICK"),
    15: binding("", "RIGHT_STICK"),
    16: binding("h", "LEFT_STICK_X:+1"),
    17: binding("f", "LEFT_STICK_X:-1"),
    18: binding("g", "LEFT_STICK_Y:+1"),
    19: binding("t", "LEFT_STICK_Y:-1"),
    20: binding("l", "RIGHT_STICK_X:+1"),
    21: binding("j", "RIGHT_STICK_X:-1"),
    22: binding("k", "RIGHT_STICK_Y:+1"),
    23: binding("i", "RIGHT_STICK_Y:-1"),
    24: binding("1"),
    25: binding("2"),
    26: binding("3"),
  },
};

const EMULATOR_EXCLUDED_OPTION_KEYS: ReadonlySet<string> = new Set([
  "ejs_threads",
  "webgl2Enabled",
  "disk",
  "virtual-gamepad",
  "virtual-gamepad-left-handed-mode",
  "menu-bar-button",
  "save-state-slot",
  "fastForward",
  "slowMotion",
]);

const EMULATOR_UI_OPTION_KEYS: ReadonlySet<string> = new Set([
  "shader",
  "ff-ratio",
  "sm-ratio",
  "fps",
  "vsync",
  "videoRotation",
  "screenshotSource",
  "screenshotFormat",
  "screenshotUpscale",
  "screenRecordFPS",
  "screenRecordFormat",
  "screenRecordUpscale",
  "screenRecordVideoBitrate",
  "screenRecordAudioBitrate",
  "menubarBehavior",
  "keyboardInput",
  "altKeyboardInput",
  "lockMouse",
  "autofireInterval",
  "save-state-location",
  "save-save-interval",
  "rewindEnabled",
  "rewind-granularity",
  "retroarch_core",
  ...EMULATOR_EXCLUDED_OPTION_KEYS,
]);

const isEmulatorUiOptionKey = (name: string): boolean =>
  EMULATOR_UI_OPTION_KEYS.has(name) || name.startsWith("controller-port-device-p");

const isAllowedEmulatorOption = (name: string, value: string, system?: PadSystem): boolean => {
  if (!name.trim() || EMULATOR_EXCLUDED_OPTION_KEYS.has(name)) return false;
  if (name === "retroarch_core" && !SHIPPED_EMULATOR_CORE_SET.has(value)) return false;
  if (name === "save-save-interval" && system !== "ps2") return false;
  return true;
};

type EmulatorSettingsScope =
  | { kind: "global" }
  | { kind: "system"; system: PadSystem }
  | { kind: "game"; sha1: string };

const emulatorSettingsScopeFor = (
  kind: "global" | "system" | "game",
  system: PadSystem,
  sha1: string,
): EmulatorSettingsScope => {
  if (kind === "global") return { kind: "global" };
  if (kind === "system") return { kind: "system", system };
  return { kind: "game", sha1 };
};

type EmulatorOptionMap = Record<string, string>;
type EmulatorCheatEntry = { desc: string; code: string; checked: boolean };

type EmulatorPadGlobalPreferences = {
  mode: EmulatorPadMode;
  size: EmulatorPadSize;
  opacity: EmulatorPadOpacity;
  keyLabels: boolean;
  leftHanded: boolean;
  doubleTapClick: boolean;
};

type EmulatorPlayerPreferences = {
  slotSize: EmulatorSlotSize;
  savesKept: number;
  /** Set only when the visitor turned this off. */
  autoSave?: false;
  /** The time between two auto saves of a running game. Unset for the default. */
  autoSaveMinutes?: number;
  /** Unset for a Stop that auto saves. */
  stopSave?: Exclude<EmulatorStopSave, "yes">;
};

type EmulatorGlobalSettings = {
  options: EmulatorOptionMap;
  aspectRatio: EmulatorAspectRatio;
  volume: number;
  muted: boolean;
  controls: EmulatorControlsMap;
  pad: EmulatorPadGlobalPreferences;
  player: EmulatorPlayerPreferences;
};

type EmulatorSystemOverride = {
  options?: EmulatorOptionMap;
  aspectRatio?: EmulatorAspectRatio;
  controls?: EmulatorControlsMap;
  padDirection?: PadDirection;
};

type EmulatorGameOverride = {
  label?: string;
  system?: PadSystem;
  core?: string;
  options?: EmulatorOptionMap;
  aspectRatio?: EmulatorAspectRatio;
  controls?: EmulatorControlsMap;
  cheats?: EmulatorCheatEntry[];
  updatedAt: number;
};

type EmulatorSettingsStore = {
  version: typeof EMULATOR_SETTINGS_STORAGE_VERSION;
  global: EmulatorGlobalSettings;
  systems: Partial<Record<PadSystem, EmulatorSystemOverride>>;
  games: Record<string, EmulatorGameOverride>;
  migratedLegacyKeys: Record<string, string>;
};

type ResolvedEmulatorSettings = {
  options: EmulatorOptionMap;
  aspectRatio: EmulatorAspectRatio;
  volume: number;
  muted: boolean;
  controls: EmulatorControlsMap;
  pad: EmulatorPadGlobalPreferences;
  player: EmulatorPlayerPreferences;
  padDirection?: PadDirection;
  cheats: EmulatorCheatEntry[];
};

type CachedCoreOptionChoice = { value: string; label: string };
type CachedCoreOption = {
  key: string;
  label: string;
  choices: CachedCoreOptionChoice[];
  defaultValue: string;
  restart: boolean;
};
type CachedCoreOptionsEntry = { locale: string; options: CachedCoreOption[] };
type EmulatorCoreOptionsCatalog = Record<string, CachedCoreOptionsEntry>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const pickOneOf = <Value>(choices: readonly Value[], value: unknown, fallback: Value): Value =>
  choices.find((choice) => choice === value) ?? fallback;

const parseNumericKey = (key: string): number | undefined => {
  if (!/^\d+$/.test(key)) return undefined;
  const value = Number(key);
  return Number.isSafeInteger(value) ? value : undefined;
};

const normalizeControlBinding = (raw: unknown): EmulatorControlBinding | undefined => {
  if (!isRecord(raw)) return undefined;
  const hasKey = "keyCode" in raw || "value" in raw;
  const hasGamepad = "gamepad" in raw || "value2" in raw;
  const hasAutofire = "autofire" in raw;
  if (!(hasKey || hasGamepad || hasAutofire)) return undefined;
  const rawKey = "keyCode" in raw ? raw.keyCode : raw.value;
  const keyCode = typeof rawKey === "number" || typeof rawKey === "string" ? lookupEmulatorKeyCode(rawKey) : 0;
  if (keyCode === undefined) return undefined;
  const rawGamepad = "gamepad" in raw ? raw.gamepad : raw.value2;
  const gamepad = typeof rawGamepad === "string" && rawGamepad.length ? rawGamepad : undefined;
  const autofire = raw.autofire === true;
  const next: EmulatorControlBinding = { keyCode };
  if (gamepad) next.gamepad = gamepad;
  if (autofire) next.autofire = true;
  return next;
};

const normalizePlayerControls = (raw: unknown): Partial<Record<number, EmulatorControlBinding>> => {
  const controls: Partial<Record<number, EmulatorControlBinding>> = {};
  if (!isRecord(raw)) return controls;
  for (const [buttonKey, rawBinding] of Object.entries(raw)) {
    const button = parseNumericKey(buttonKey);
    const next = button === undefined ? undefined : normalizeControlBinding(rawBinding);
    if (button !== undefined && next) controls[button] = next;
  }
  return controls;
};

const normalizeEmulatorControlsMap = (raw: unknown): EmulatorControlsMap => {
  const map: EmulatorControlsMap = {};
  if (!isRecord(raw)) return map;
  for (const [playerKey, rawPlayer] of Object.entries(raw)) {
    const player = parseNumericKey(playerKey);
    const controls = player === undefined ? {} : normalizePlayerControls(rawPlayer);
    if (player !== undefined && Object.keys(controls).length) map[player] = controls;
  }
  return map;
};

const bindingsEqual = (first: EmulatorControlBinding | undefined, second: EmulatorControlBinding | undefined) =>
  (first?.keyCode ?? 0) === (second?.keyCode ?? 0) &&
  (first?.gamepad ?? "") === (second?.gamepad ?? "") &&
  (first?.autofire === true) === (second?.autofire === true);

const diffPlayerControls = (
  controls: Partial<Record<number, EmulatorControlBinding>>,
  base: Partial<Record<number, EmulatorControlBinding>>,
): Partial<Record<number, EmulatorControlBinding>> => {
  const difference: Partial<Record<number, EmulatorControlBinding>> = {};
  for (const [buttonKey, control] of Object.entries(controls)) {
    const button = Number(buttonKey);
    if (control && !bindingsEqual(control, base[button])) difference[button] = { ...control };
  }
  return difference;
};

const diffControlsFromBase = (controls: EmulatorControlsMap, base: EmulatorControlsMap): EmulatorControlsMap => {
  const current = normalizeEmulatorControlsMap(controls);
  const reference = normalizeEmulatorControlsMap(base);
  const difference: EmulatorControlsMap = {};
  for (const [playerKey, playerControls] of Object.entries(current)) {
    const player = Number(playerKey);
    const changed = playerControls ? diffPlayerControls(playerControls, reference[player] ?? {}) : {};
    if (Object.keys(changed).length) difference[player] = changed;
  }
  return difference;
};

const mergeControlsInto = (target: EmulatorControlsMap, source: EmulatorControlsMap | undefined) => {
  if (!source) return;
  const normalized = normalizeEmulatorControlsMap(source);
  for (const [playerKey, playerControls] of Object.entries(normalized)) {
    if (!playerControls) continue;
    const player = Number(playerKey);
    let targetPlayer = target[player];
    if (!targetPlayer) {
      targetPlayer = {};
      target[player] = targetPlayer;
    }
    for (const [buttonKey, control] of Object.entries(playerControls)) {
      if (control) targetPlayer[Number(buttonKey)] = { ...control };
    }
  }
};

const mergeControlsMaps = (...maps: readonly (EmulatorControlsMap | undefined)[]): EmulatorControlsMap => {
  const merged: EmulatorControlsMap = {};
  for (const map of maps) mergeControlsInto(merged, map);
  return merged;
};

const clonePadPreferences = (pad: EmulatorPadGlobalPreferences): EmulatorPadGlobalPreferences => ({ ...pad });
const clonePlayerPreferences = (player: EmulatorPlayerPreferences): EmulatorPlayerPreferences => ({ ...player });

const normalizeAspectRatio = (value: unknown): EmulatorAspectRatio | undefined =>
  EMULATOR_ASPECT_RATIOS.find((ratio) => ratio === value);

const EMULATOR_SHADER_VALUES: ReadonlySet<string> = new Set(EMULATOR_SHADERS.map((shader) => shader.value));

const normalizeOptionMap = (raw: unknown, system?: PadSystem): EmulatorOptionMap => {
  const options: EmulatorOptionMap = {};
  if (!isRecord(raw)) return options;
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== "string" || !isAllowedEmulatorOption(name, value, system)) continue;
    // A saved filter that no longer ships turns filtering off; dropping it would inherit a wider scope's filter.
    options[name] = name === "shader" && !EMULATOR_SHADER_VALUES.has(value) ? "disabled" : value;
  }
  return options;
};

const normalizeCheats = (raw: unknown): EmulatorCheatEntry[] => {
  if (!Array.isArray(raw)) return [];
  const cheats: EmulatorCheatEntry[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.desc !== "string" || typeof entry.code !== "string") continue;
    cheats.push({ checked: entry.checked === true, code: entry.code, desc: entry.desc });
  }
  return cheats;
};

const normalizePadPreferences = (raw: unknown): EmulatorPadGlobalPreferences => {
  const source = isRecord(raw) ? raw : {};
  return {
    doubleTapClick: typeof source.doubleTapClick === "boolean" ? source.doubleTapClick : true,
    keyLabels: typeof source.keyLabels === "boolean" ? source.keyLabels : true,
    leftHanded: typeof source.leftHanded === "boolean" ? source.leftHanded : false,
    mode: pickOneOf(EMULATOR_PAD_MODES, source.mode, "auto"),
    opacity: pickOneOf(EMULATOR_PAD_OPACITIES, source.opacity, "100"),
    size: pickOneOf(EMULATOR_PAD_SIZES, source.size, "medium"),
  };
};

const normalizePlayerPreferences = (raw: unknown): EmulatorPlayerPreferences => {
  const source = isRecord(raw) ? raw : {};
  const savesKept = EMULATOR_RECENT_SAVE_COUNTS.find((count) => count === source.savesKept);
  const autoSaveMinutes = EMULATOR_AUTO_SAVE_MINUTES.find((minutes) => minutes === source.autoSaveMinutes);
  const stopSave = pickOneOf(EMULATOR_STOP_SAVES, source.stopSave, "yes");
  return {
    savesKept: savesKept ?? EMULATOR_RECENT_SAVE_DEFAULT,
    slotSize: pickOneOf(EMULATOR_SLOT_SIZES, source.slotSize, "small"),
    ...(source.autoSave === false ? { autoSave: false } : {}),
    ...(autoSaveMinutes && autoSaveMinutes !== EMULATOR_AUTO_SAVE_MINUTES_DEFAULT ? { autoSaveMinutes } : {}),
    ...(stopSave === "yes" ? {} : { stopSave }),
  };
};

const normalizeVolume = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return EMULATOR_DEFAULT_VOLUME;
  return Math.min(1, Math.max(0, value));
};

const normalizeSystemOverride = (raw: unknown, system: PadSystem): EmulatorSystemOverride => {
  if (!isRecord(raw)) return {};
  const override: EmulatorSystemOverride = {};
  const options = normalizeOptionMap(raw.options, system);
  if (Object.keys(options).length) override.options = options;
  const aspectRatio = normalizeAspectRatio(raw.aspectRatio);
  if (aspectRatio) override.aspectRatio = aspectRatio;
  const controls = normalizeEmulatorControlsMap(raw.controls);
  if (Object.keys(controls).length) override.controls = controls;
  if (raw.padDirection === "dpad" || raw.padDirection === "stick") override.padDirection = raw.padDirection;
  return override;
};

const isPadSystem = (value: string): value is PadSystem =>
  value === "generic" || EMULATOR_REAL_SYSTEMS.has(value as PadSystem);

const systemForCore = (core: string | undefined): Exclude<PadSystem, "generic"> | undefined => {
  if (!core) return undefined;
  return EMULATOR_SYSTEMS.find((entry) => entry.core === core)?.system;
};

const gameHasStoredFields = (game: EmulatorGameOverride): boolean =>
  game.options !== undefined ||
  game.aspectRatio !== undefined ||
  game.controls !== undefined ||
  game.cheats !== undefined;

const normalizeGameMeta = (raw: Record<string, unknown>): Pick<EmulatorGameOverride, "label" | "system" | "core"> => {
  const meta: Pick<EmulatorGameOverride, "label" | "system" | "core"> = {};
  if (typeof raw.label === "string" && raw.label.trim()) meta.label = raw.label;
  if (typeof raw.system === "string" && isPadSystem(raw.system)) meta.system = raw.system;
  if (typeof raw.core === "string" && raw.core.trim()) meta.core = raw.core;
  return meta;
};

const normalizeGameOverride = (raw: unknown): EmulatorGameOverride | undefined => {
  if (!isRecord(raw)) return undefined;
  const meta = normalizeGameMeta(raw);
  const game: EmulatorGameOverride = { ...meta, updatedAt: 0 };
  const options = normalizeOptionMap(raw.options, game.system ?? systemForCore(game.core));
  if (Object.keys(options).length) game.options = options;
  const aspectRatio = normalizeAspectRatio(raw.aspectRatio);
  if (aspectRatio) game.aspectRatio = aspectRatio;
  const controls = normalizeEmulatorControlsMap(raw.controls);
  if (Object.keys(controls).length) game.controls = controls;
  const cheats = normalizeCheats(raw.cheats);
  if (cheats.length) game.cheats = cheats;
  game.updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  return Object.keys(meta).length > 0 || gameHasStoredFields(game) ? game : undefined;
};

const normalizeMigratedKeys = (raw: unknown): Record<string, string> => {
  const keys: Record<string, string> = {};
  if (!isRecord(raw)) return keys;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && value) keys[key] = value;
  }
  return keys;
};

const normalizeSystems = (raw: unknown): Partial<Record<PadSystem, EmulatorSystemOverride>> => {
  const systems: Partial<Record<PadSystem, EmulatorSystemOverride>> = {};
  if (!isRecord(raw)) return systems;
  for (const [system, value] of Object.entries(raw)) {
    if (!isPadSystem(system)) continue;
    const override = normalizeSystemOverride(value, system);
    if (Object.keys(override).length) systems[system] = override;
  }
  return systems;
};

const normalizeGames = (raw: unknown): Record<string, EmulatorGameOverride> => {
  const games: Record<string, EmulatorGameOverride> = {};
  if (!isRecord(raw)) return games;
  for (const [key, value] of Object.entries(raw)) {
    const sha1 = key.toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(sha1)) continue;
    const game = normalizeGameOverride(value);
    if (game) games[sha1] = game;
  }
  return games;
};

const normalizeGlobalSettings = (raw: unknown): EmulatorGlobalSettings => {
  const source = isRecord(raw) ? raw : {};
  return {
    aspectRatio: normalizeAspectRatio(source.aspectRatio) ?? "auto",
    controls: normalizeEmulatorControlsMap(source.controls),
    muted: source.muted === true,
    options: normalizeOptionMap(source.options),
    pad: normalizePadPreferences(source.pad),
    player: normalizePlayerPreferences(source.player),
    volume: normalizeVolume(source.volume),
  };
};

const createDefaultEmulatorSettingsStore = (): EmulatorSettingsStore => ({
  games: {},
  global: {
    aspectRatio: "auto",
    controls: {},
    muted: false,
    options: {},
    pad: {
      doubleTapClick: true,
      keyLabels: true,
      leftHanded: false,
      mode: "auto",
      opacity: "100",
      size: "medium",
    },
    player: { savesKept: EMULATOR_RECENT_SAVE_DEFAULT, slotSize: "small" },
    volume: EMULATOR_DEFAULT_VOLUME,
  },
  migratedLegacyKeys: {},
  systems: {},
  version: EMULATOR_SETTINGS_STORAGE_VERSION,
});

const normalizeEmulatorSettingsStore = (raw: unknown): EmulatorSettingsStore => {
  if (!isRecord(raw)) return createDefaultEmulatorSettingsStore();
  return {
    games: normalizeGames(raw.games),
    global: normalizeGlobalSettings(raw.global),
    migratedLegacyKeys: normalizeMigratedKeys(raw.migratedLegacyKeys),
    systems: normalizeSystems(raw.systems),
    version: EMULATOR_SETTINGS_STORAGE_VERSION,
  };
};

const resolveControlsFor = (
  store: EmulatorSettingsStore,
  system: PadSystem | undefined,
  game: EmulatorGameOverride | undefined,
): EmulatorControlsMap =>
  mergeControlsMaps(
    EMULATOR_DEFAULT_CONTROLS,
    store.global.controls,
    system ? store.systems[system]?.controls : undefined,
    game?.controls,
  );

const resolveInheritedControls = (
  store: EmulatorSettingsStore,
  scope: EmulatorSettingsScope,
  systemHint?: PadSystem,
): EmulatorControlsMap => {
  if (scope.kind === "global") return mergeControlsMaps(EMULATOR_DEFAULT_CONTROLS);
  if (scope.kind === "system") return mergeControlsMaps(EMULATOR_DEFAULT_CONTROLS, store.global.controls);
  const system = systemHint ?? store.games[scope.sha1.trim().toLowerCase()]?.system;
  return resolveControlsFor(store, system, undefined);
};

const mergeOptionMaps = (maps: readonly (EmulatorOptionMap | undefined)[], system?: PadSystem): EmulatorOptionMap => {
  const options: EmulatorOptionMap = {};
  for (const map of maps) {
    if (!map) continue;
    for (const [name, value] of Object.entries(map)) {
      if (isAllowedEmulatorOption(name, value, system)) options[name] = value;
    }
  }
  return options;
};

type EmulatorResolveTarget = { core?: string; sha1?: string; system?: PadSystem };

const targetSystem = (target: EmulatorResolveTarget, game: EmulatorGameOverride | undefined): PadSystem | undefined =>
  target.system ?? game?.system ?? systemForCore(target.core);

const resolveEmulatorSettings = (
  store: EmulatorSettingsStore,
  target: EmulatorResolveTarget = {},
): ResolvedEmulatorSettings => {
  const sha1 = target.sha1?.toLowerCase();
  const game = sha1 && /^[a-f0-9]{40}$/.test(sha1) ? store.games[sha1] : undefined;
  const system = targetSystem(target, game);
  const systemOverride = system ? store.systems[system] : undefined;
  return {
    aspectRatio: game?.aspectRatio ?? systemOverride?.aspectRatio ?? store.global.aspectRatio,
    cheats: game?.cheats?.map((cheat) => ({ ...cheat })) ?? [],
    controls: resolveControlsFor(store, system, game),
    muted: store.global.muted,
    options: mergeOptionMaps([store.global.options, systemOverride?.options, game?.options], system),
    pad: clonePadPreferences(store.global.pad),
    padDirection: system ? (systemOverride?.padDirection ?? defaultDirection(system)) : undefined,
    player: clonePlayerPreferences(store.global.player),
    volume: store.global.volume,
  };
};

const padHasDefaultChoices = (pad: EmulatorPadGlobalPreferences): boolean =>
  pad.mode === "auto" && pad.size === "medium" && pad.opacity === "100";

const padHasDefaultToggles = (pad: EmulatorPadGlobalPreferences): boolean =>
  pad.keyLabels && !pad.leftHanded && pad.doubleTapClick;

const padMatchesDefault = (pad: EmulatorPadGlobalPreferences): boolean =>
  padHasDefaultChoices(pad) && padHasDefaultToggles(pad);

const autoSaveMatchesDefault = ({ autoSave, autoSaveMinutes, stopSave }: EmulatorPlayerPreferences): boolean =>
  autoSave === undefined && autoSaveMinutes === undefined && stopSave === undefined;

const playerMatchesDefault = (player: EmulatorPlayerPreferences): boolean =>
  player.savesKept === EMULATOR_RECENT_SAVE_DEFAULT && player.slotSize === "small" && autoSaveMatchesDefault(player);

const hasSystemOverride = (override: EmulatorSystemOverride): boolean =>
  Object.keys(override.options ?? {}).length > 0 ||
  override.aspectRatio !== undefined ||
  Object.keys(override.controls ?? {}).length > 0 ||
  override.padDirection !== undefined;

const hasGlobalVideoOverride = (global: EmulatorGlobalSettings): boolean =>
  Object.keys(global.options).length > 0 || global.aspectRatio !== "auto";

const hasGlobalAudioOverride = (global: EmulatorGlobalSettings): boolean =>
  global.volume !== EMULATOR_DEFAULT_VOLUME || global.muted || Object.keys(global.controls).length > 0;

const hasGlobalCustomSettings = (global: EmulatorGlobalSettings): boolean =>
  hasGlobalVideoOverride(global) ||
  hasGlobalAudioOverride(global) ||
  !padMatchesDefault(global.pad) ||
  !playerMatchesDefault(global.player);

const hasCustomEmulatorSettings = (store: EmulatorSettingsStore): boolean => {
  if (Object.keys(store.games).length > 0) return true;
  if (Object.values(store.systems).some((override) => override && hasSystemOverride(override))) return true;
  return hasGlobalCustomSettings(store.global);
};

const mergeImportedEmulatorSettings = (
  current: EmulatorSettingsStore,
  incoming: EmulatorSettingsStore,
): EmulatorSettingsStore => {
  const base = normalizeEmulatorSettingsStore(current);
  const imported = normalizeEmulatorSettingsStore(incoming);
  const systems: Partial<Record<PadSystem, EmulatorSystemOverride>> = { ...base.systems };
  const games: Record<string, EmulatorGameOverride> = { ...base.games };
  for (const [system, override] of Object.entries(imported.systems)) {
    if (!override) continue;
    const key = system as PadSystem;
    systems[key] = { ...base.systems[key], ...override };
  }
  for (const [sha1, game] of Object.entries(imported.games)) games[sha1] = game;
  return {
    games,
    global: imported.global,
    migratedLegacyKeys: { ...base.migratedLegacyKeys },
    systems,
    version: EMULATOR_SETTINGS_STORAGE_VERSION,
  };
};

const serializeEmulatorSettingsExport = (store: EmulatorSettingsStore): string => {
  const normalized = normalizeEmulatorSettingsStore(store);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      format: EMULATOR_SETTINGS_EXPORT_FORMAT,
      settings: {
        games: normalized.games,
        global: normalized.global,
        systems: normalized.systems,
        version: EMULATOR_SETTINGS_STORAGE_VERSION,
      },
      version: EMULATOR_SETTINGS_EXPORT_VERSION,
    },
    null,
    2,
  );
};

const expectRecord = (value: unknown, field: string): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error(`Invalid emulator settings: ${field} must be an object.`);
  return value;
};

const expectString = (value: unknown, field: string): string => {
  if (typeof value !== "string") throw new Error(`Invalid emulator settings: ${field} must be a string.`);
  return value;
};

const expectBoolean = (value: unknown, field: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`Invalid emulator settings: ${field} must be a boolean.`);
  return value;
};

const expectFiniteNumber = (value: unknown, field: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid emulator settings: ${field} must be a number.`);
  }
  return value;
};

const validateOptionMap = (raw: unknown, field: string): EmulatorOptionMap => {
  if (raw === undefined) return {};
  const source = expectRecord(raw, field);
  for (const [name, value] of Object.entries(source)) {
    if (typeof value !== "string") {
      throw new Error(`Invalid emulator settings: ${field}.${name} must be a string.`);
    }
  }
  return source as EmulatorOptionMap;
};

const validateControlsMap = (raw: unknown, field: string): EmulatorControlsMap => {
  if (raw === undefined) return {};
  const source = expectRecord(raw, field);
  for (const [playerKey, playerValue] of Object.entries(source)) {
    if (parseNumericKey(playerKey) === undefined) {
      throw new Error(`Invalid emulator settings: ${field} player key must be numeric.`);
    }
    const player = expectRecord(playerValue, `${field}.${playerKey}`);
    for (const [buttonKey, bindingValue] of Object.entries(player)) {
      validateControlBinding(bindingValue, `${field}.${playerKey}.${buttonKey}`, buttonKey);
    }
  }
  return source as EmulatorControlsMap;
};

const validateControlBinding = (raw: unknown, field: string, buttonKey: string) => {
  if (parseNumericKey(buttonKey) === undefined) {
    throw new Error(`Invalid emulator settings: ${field} must have a numeric button key.`);
  }
  const binding = expectRecord(raw, field);
  const keyCode = expectFiniteNumber(binding.keyCode, `${field}.keyCode`);
  if (!Number.isInteger(keyCode) || keyCode < 0) {
    throw new Error(`Invalid emulator settings: ${field}.keyCode must be a non-negative integer.`);
  }
  if (binding.gamepad !== undefined) expectString(binding.gamepad, `${field}.gamepad`);
  if (binding.autofire !== undefined) expectBoolean(binding.autofire, `${field}.autofire`);
};

const validateAspectRatio = (raw: unknown, field: string): EmulatorAspectRatio => {
  const ratio = normalizeAspectRatio(raw);
  if (!ratio) throw new Error(`Invalid emulator settings: ${field} is not a valid aspect ratio.`);
  return ratio;
};

const isOneOf = (choices: readonly unknown[], value: unknown): boolean => choices.some((choice) => choice === value);

const validatePadPreferences = (raw: unknown): EmulatorPadGlobalPreferences => {
  const source = expectRecord(raw, "global.pad");
  if (source.mode !== undefined && !isOneOf(EMULATOR_PAD_MODES, source.mode)) {
    throw new Error("Invalid emulator settings: global.pad.mode is not valid.");
  }
  if (source.size !== undefined && !isOneOf(EMULATOR_PAD_SIZES, source.size)) {
    throw new Error("Invalid emulator settings: global.pad.size is not valid.");
  }
  if (source.opacity !== undefined && !isOneOf(EMULATOR_PAD_OPACITIES, source.opacity)) {
    throw new Error("Invalid emulator settings: global.pad.opacity is not valid.");
  }
  for (const key of ["keyLabels", "leftHanded", "doubleTapClick"] as const) {
    if (source[key] !== undefined) expectBoolean(source[key], `global.pad.${key}`);
  }
  return normalizePadPreferences(source);
};

const validatePlayerPreferences = (raw: unknown): EmulatorPlayerPreferences => {
  const source = expectRecord(raw, "global.player");
  if (source.slotSize !== undefined && !isOneOf(EMULATOR_SLOT_SIZES, source.slotSize)) {
    throw new Error("Invalid emulator settings: global.player.slotSize is not valid.");
  }
  if (source.savesKept !== undefined) {
    const count = expectFiniteNumber(source.savesKept, "global.player.savesKept");
    if (!EMULATOR_RECENT_SAVE_COUNTS.some((candidate) => candidate === count)) {
      throw new Error("Invalid emulator settings: global.player.savesKept is not valid.");
    }
  }
  if (source.autoSave !== undefined) expectBoolean(source.autoSave, "global.player.autoSave");
  if (source.autoSaveMinutes !== undefined) {
    const minutes = expectFiniteNumber(source.autoSaveMinutes, "global.player.autoSaveMinutes");
    if (!EMULATOR_AUTO_SAVE_MINUTES.some((candidate) => candidate === minutes)) {
      throw new Error("Invalid emulator settings: global.player.autoSaveMinutes is not valid.");
    }
  }
  if (source.stopSave !== undefined && !isOneOf(EMULATOR_STOP_SAVES, source.stopSave)) {
    throw new Error("Invalid emulator settings: global.player.stopSave is not valid.");
  }
  return normalizePlayerPreferences(source);
};

const validateGlobalSettings = (raw: unknown): EmulatorGlobalSettings => {
  const source = expectRecord(raw, "global");
  const volume =
    source.volume === undefined ? EMULATOR_DEFAULT_VOLUME : expectFiniteNumber(source.volume, "global.volume");
  if (volume < 0 || volume > 1) throw new Error("Invalid emulator settings: global.volume must be between 0 and 1.");
  return {
    aspectRatio:
      source.aspectRatio === undefined ? "auto" : validateAspectRatio(source.aspectRatio, "global.aspectRatio"),
    controls: validateControlsMap(source.controls, "global.controls"),
    muted: source.muted === undefined ? false : expectBoolean(source.muted, "global.muted"),
    options: validateOptionMap(source.options, "global.options"),
    pad: validatePadPreferences(source.pad ?? {}),
    player: validatePlayerPreferences(source.player ?? {}),
    volume,
  };
};

const validateSystemOverride = (raw: unknown, system: PadSystem): EmulatorSystemOverride => {
  const source = expectRecord(raw, `systems.${system}`);
  const override: EmulatorSystemOverride = {};
  if (source.options !== undefined) {
    const options = validateOptionMap(source.options, `systems.${system}.options`);
    if (Object.keys(options).length) override.options = options;
  }
  if (source.aspectRatio !== undefined) {
    override.aspectRatio = validateAspectRatio(source.aspectRatio, `systems.${system}.aspectRatio`);
  }
  if (source.controls !== undefined) {
    const controls = validateControlsMap(source.controls, `systems.${system}.controls`);
    if (Object.keys(controls).length) override.controls = controls;
  }
  if (source.padDirection !== undefined) {
    if (source.padDirection !== "dpad" && source.padDirection !== "stick") {
      throw new Error(`Invalid emulator settings: systems.${system}.padDirection is not valid.`);
    }
    override.padDirection = source.padDirection;
  }
  return override;
};

const validateSystems = (raw: unknown): Partial<Record<PadSystem, EmulatorSystemOverride>> => {
  if (raw === undefined) return {};
  const source = expectRecord(raw, "systems");
  const systems: Partial<Record<PadSystem, EmulatorSystemOverride>> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!isPadSystem(key)) throw new Error(`Invalid emulator settings: unknown system ${key}.`);
    const override = validateSystemOverride(value, key);
    if (Object.keys(override).length) systems[key] = override;
  }
  return systems;
};

const validateGameOverride = (raw: unknown, sha1: string): EmulatorGameOverride => {
  const source = expectRecord(raw, `games.${sha1}`);
  const game: EmulatorGameOverride = { updatedAt: 0 };
  if (source.label !== undefined) game.label = expectString(source.label, `games.${sha1}.label`);
  if (source.system !== undefined) {
    const system = expectString(source.system, `games.${sha1}.system`);
    if (!isPadSystem(system)) throw new Error(`Invalid emulator settings: games.${sha1}.system is not valid.`);
    game.system = system;
  }
  if (source.core !== undefined) game.core = expectString(source.core, `games.${sha1}.core`);
  if (source.options !== undefined) game.options = validateOptionMap(source.options, `games.${sha1}.options`);
  if (source.aspectRatio !== undefined) {
    game.aspectRatio = validateAspectRatio(source.aspectRatio, `games.${sha1}.aspectRatio`);
  }
  if (source.controls !== undefined) game.controls = validateControlsMap(source.controls, `games.${sha1}.controls`);
  if (source.cheats !== undefined) game.cheats = validateCheats(source.cheats, `games.${sha1}.cheats`);
  if (source.updatedAt !== undefined) game.updatedAt = expectFiniteNumber(source.updatedAt, `games.${sha1}.updatedAt`);
  return game;
};

const validateCheats = (raw: unknown, field: string): EmulatorCheatEntry[] => {
  if (!Array.isArray(raw)) throw new Error(`Invalid emulator settings: ${field} must be an array.`);
  return raw.map((entry, index) => {
    const source = expectRecord(entry, `${field}[${index}]`);
    return {
      checked: expectBoolean(source.checked, `${field}[${index}].checked`),
      code: expectString(source.code, `${field}[${index}].code`),
      desc: expectString(source.desc, `${field}[${index}].desc`),
    };
  });
};

const validateGames = (raw: unknown): Record<string, EmulatorGameOverride> => {
  if (raw === undefined) return {};
  const source = expectRecord(raw, "games");
  const games: Record<string, EmulatorGameOverride> = {};
  for (const [key, value] of Object.entries(source)) {
    const sha1 = key.toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(sha1)) throw new Error(`Invalid emulator settings: invalid game checksum ${key}.`);
    games[sha1] = validateGameOverride(value, sha1);
  }
  return games;
};

const validateStoreShape = (raw: unknown): EmulatorSettingsStore => {
  const source = expectRecord(raw, "settings");
  if (source.version !== undefined && source.version !== EMULATOR_SETTINGS_STORAGE_VERSION) {
    throw new Error(`Unsupported emulator settings version: ${String(source.version)}`);
  }
  return normalizeEmulatorSettingsStore({
    games: validateGames(source.games),
    global: validateGlobalSettings(source.global),
    systems: validateSystems(source.systems),
    version: EMULATOR_SETTINGS_STORAGE_VERSION,
  });
};

const parseEmulatorSettingsExport = (serialized: string): EmulatorSettingsStore => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch (error) {
    throw new Error(`Invalid emulator settings JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return validateEmulatorSettingsExport(parsed);
};

const validateEmulatorSettingsExport = (parsed: unknown): EmulatorSettingsStore => {
  if (!isRecord(parsed)) throw new Error("The emulator settings file is not a JSON object.");
  if (parsed.format !== EMULATOR_SETTINGS_EXPORT_FORMAT) {
    throw new Error("The file is not a ROM Weaver emulator settings export.");
  }
  if (parsed.version !== EMULATOR_SETTINGS_EXPORT_VERSION) {
    throw new Error(`Unsupported emulator settings version: ${String(parsed.version)}`);
  }
  if (!isRecord(parsed.settings)) throw new Error("The emulator settings file has no settings object.");
  return validateStoreShape(parsed.settings);
};

export type {
  CachedCoreOption,
  CachedCoreOptionChoice,
  CachedCoreOptionsEntry,
  EmulatorAspectRatio,
  EmulatorCheatEntry,
  EmulatorControlBinding,
  EmulatorControlsMap,
  EmulatorCoreOptionsCatalog,
  EmulatorGameOverride,
  EmulatorOptionMap,
  EmulatorPadGlobalPreferences,
  EmulatorPlayerPreferences,
  EmulatorSettingsScope,
  EmulatorSettingsStore,
  EmulatorStopSave,
  EmulatorSystemOverride,
  ResolvedEmulatorSettings,
};
export {
  createDefaultEmulatorSettingsStore,
  diffControlsFromBase,
  EMULATOR_ASPECT_RATIOS,
  EMULATOR_AUTO_SAVE_MINUTES,
  EMULATOR_AUTO_SAVE_MINUTES_DEFAULT,
  EMULATOR_CORE_OPTIONS_CACHE_KEY,
  EMULATOR_DEFAULT_CONTROLS,
  EMULATOR_DEFAULT_VOLUME,
  EMULATOR_FF_RATIOS,
  EMULATOR_KEY_MAP,
  EMULATOR_PAD_MODES,
  EMULATOR_PAD_OPACITIES,
  EMULATOR_PAD_SIZES,
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_REWIND_GRANULARITIES,
  EMULATOR_SETTINGS_EXPORT_FILE_NAME,
  EMULATOR_SETTINGS_EXPORT_FORMAT,
  EMULATOR_SETTINGS_STANDALONE_FILE_NAME,
  EMULATOR_SETTINGS_STORAGE_KEY,
  EMULATOR_SHADERS,
  EMULATOR_SLOT_SIZES,
  EMULATOR_SM_RATIOS,
  EMULATOR_STOP_SAVES,
  EMULATOR_SYSTEMS,
  emulatorSystemLabel,
  EMULATOR_UI_OPTION_KEYS,
  EMULATOR_VIDEO_ROTATIONS,
  emulatorSettingsScopeFor,
  hasCustomEmulatorSettings,
  isAllowedEmulatorOption,
  isEmulatorUiOptionKey,
  isPadSystem as isEmulatorPadSystem,
  isRecord,
  lookupEmulatorKeyCode,
  MAX_EMULATOR_SETTINGS_IMPORT_BYTES,
  mergeControlsMaps,
  mergeImportedEmulatorSettings,
  normalizeAspectRatio as normalizeEmulatorAspectRatio,
  normalizeCheats as normalizeEmulatorCheats,
  normalizeControlBinding as normalizeEmulatorControlBinding,
  normalizeEmulatorControlsMap,
  normalizeEmulatorSettingsStore,
  normalizeOptionMap as normalizeEmulatorOptionMap,
  normalizePadPreferences as normalizeEmulatorPadPreferences,
  normalizePlayerPreferences as normalizeEmulatorPlayerPreferences,
  parseEmulatorSettingsExport,
  resolveEmulatorSettings,
  resolveInheritedControls,
  serializeEmulatorSettingsExport,
  systemForCore,
  validateEmulatorSettingsExport,
};
