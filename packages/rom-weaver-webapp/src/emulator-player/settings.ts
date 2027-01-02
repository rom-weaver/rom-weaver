/** What the player's settings menu holds. The page reads it from the frame and draws it. */

import type { CoreOption } from "./game-manager.ts";
import type { Player } from "./player.ts";
import { SHADERS } from "./shaders.ts";

type Setting = {
  choices: Readonly<Record<string, string>>;
  id: string;
  info?: string;
  label: string;
  value: string;
};
/** A section without a title is the menu's first page. */
type SettingSection = { settings: Setting[]; title: string };
type Translate = (text: string) => string;

const sameLabels = (values: readonly string[]): Record<string, string> =>
  Object.fromEntries(values.map((value) => [value, value]));

const SPEEDS = Array.from({ length: 18 }, (_, step) => (1.5 + step * 0.5).toFixed(1));

const onOff = (t: Translate, id: string, label: string, isOn: boolean): Setting => ({
  choices: { enabled: t("Enabled"), disabled: t("Disabled") },
  id,
  label: t(label),
  value: isOn ? "enabled" : "disabled",
});

const graphicsSettings = (player: Player, t: Translate): Setting[] => [
  {
    choices: {
      disabled: t("Disabled"),
      ...Object.fromEntries(Object.entries(SHADERS).map(([id, { label }]) => [id, t(label)])),
    },
    id: "shader",
    label: t("Shaders"),
    value: "disabled",
  },
  { choices: { show: t("show"), hide: t("hide") }, id: "fps", label: t("FPS"), value: "hide" },
  onOff(t, "vsync", "VSync", true),
  {
    choices: { 0: "0 deg", 1: "90 deg", 2: "180 deg", 3: "270 deg" },
    id: "videoRotation",
    label: t("Video Rotation"),
    value: player.preGetSetting("videoRotation") ?? "0",
  },
];

const captureSettings = ({ capture }: Player, t: Translate): Setting[] => {
  const { photo, video } = capture;
  return [
    {
      choices: sameLabels(["canvas", "retroarch"]),
      id: "screenshotSource",
      label: t("Screenshot Source"),
      value: photo.source,
    },
    {
      choices: sameLabels(photo.formats),
      id: "screenshotFormat",
      label: t("Screenshot Format"),
      value: photo.format,
    },
    {
      choices: { 0: "native", 1: "1x", 2: "2x", 3: "3x" },
      id: "screenshotUpscale",
      label: t("Screenshot Upscale"),
      value: String(photo.upscale),
    },
    {
      choices: sameLabels(["30", "60"]),
      id: "screenRecordFPS",
      label: t("Screen Recording FPS"),
      value: String(video.fps),
    },
    {
      choices: sameLabels(video.formats),
      id: "screenRecordFormat",
      label: t("Screen Recording Format"),
      value: video.format,
    },
    {
      choices: { 1: "1x", 2: "2x", 3: "3x", 4: "4x" },
      id: "screenRecordUpscale",
      label: t("Screen Recording Upscale"),
      value: String(video.upscale),
    },
    {
      choices: {
        1_048_576: "1 Mbit/sec",
        2_097_152: "2 Mbit/sec",
        2_621_440: "2.5 Mbit/sec",
        3_145_728: "3 Mbit/sec",
        4_194_304: "4 Mbit/sec",
      },
      id: "screenRecordVideoBitrate",
      label: t("Screen Recording Video Bitrate"),
      value: String(video.videoBitrate),
    },
    {
      choices: {
        65_536: "64 Kbit/sec",
        131_072: "128 Kbit/sec",
        196_608: "192 Kbit/sec",
        262_144: "256 Kbit/sec",
        327_680: "320 Kbit/sec",
      },
      id: "screenRecordAudioBitrate",
      label: t("Screen Recording Audio Bitrate"),
      value: String(video.audioBitrate),
    },
  ];
};

const speedSettings = ({ rewindEnabled }: Player, t: Translate): Setting[] => [
  onOff(t, "fastForward", "Fast Forward", false),
  {
    choices: sameLabels([...SPEEDS, "unlimited"]),
    id: "ff-ratio",
    label: t("Fast Forward Ratio"),
    value: "3.0",
  },
  onOff(t, "slowMotion", "Slow Motion", false),
  { choices: sameLabels(SPEEDS), id: "sm-ratio", label: t("Slow Motion Ratio"), value: "3.0" },
  onOff(t, "rewindEnabled", `Rewind Enabled (${t("Requires restart")})`, false),
  ...(rewindEnabled
    ? [
        {
          choices: sameLabels(["1", "3", "6", "12", "25", "50", "100"]),
          id: "rewind-granularity",
          label: t("Rewind Granularity"),
          value: "6",
        },
      ]
    : []),
];

const inputSettings = (player: Player, t: Translate): Setting[] => [
  {
    choices: { downward: t("Downward Movement"), anywhere: t("Movement Anywhere") },
    id: "menubarBehavior",
    label: t("Menubar Mouse Trigger"),
    value: "downward",
  },
  onOff(t, "keyboardInput", "Direct Keyboard Input", player.core?.options?.useKeyboard === true),
  onOff(t, "altKeyboardInput", "Forward Alt key", false),
  onOff(t, "lockMouse", "Lock Mouse", player.enableMouseLock),
  {
    choices: { 20: "20ms", 50: "50ms", 100: "100ms", 200: "200ms", 500: "500ms" },
    id: "autofireInterval",
    label: t("Autofire Interval"),
    value: "100",
  },
];

/** The core lists its ports as `port:device:name` lines. */
const portSettings = (player: Player, t: Translate): Setting[] => {
  let lines: string[];
  try {
    lines = player.gameManager?.getControllerPortInfo().split("\n") ?? [];
  } catch {
    // The GameCube and PlayStation 2 cores have no such list.
    return [];
  }
  const ports = new Map<number, Record<string, string>>();
  for (const line of lines) {
    const [port, device, ...name] = line.split(":");
    if (!(port && device) || name.length === 0) continue;
    const number = Number.parseInt(port, 10) + 1;
    ports.set(number, { ...ports.get(number), [device]: t(name.join(":")) });
  }
  return [...ports]
    .filter(([, devices]) => Object.keys(devices).length > 1)
    .map(([number, choices]) => ({
      choices,
      id: `controller-port-device-p${number}`,
      label: `${t("Port")} ${number}`,
      value: "1",
    }));
};

const saveSettings = (t: Translate): Setting[] => [
  {
    choices: sameLabels(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
    id: "save-state-slot",
    label: t("Save State Slot"),
    value: "1",
  },
  {
    choices: { download: t("Download"), browser: t("Keep in Browser") },
    id: "save-state-location",
    label: t("Save State Location"),
    value: "download",
  },
  {
    choices: {
      0: "Disabled",
      30: "30 seconds",
      60: "1 minute",
      300: "5 minutes",
      600: "10 minutes",
      900: "15 minutes",
      1800: "30 minutes",
    },
    id: "save-save-interval",
    label: t("System Save interval"),
    value: "300",
  },
];

const describedCoreSetting = (option: CoreOption, t: Translate): Setting => ({
  choices: Object.fromEntries(option.values.map(({ label, value }) => [value, t(label)])),
  id: option.key,
  info: option.info ? t(option.info) : undefined,
  label: t(option.desc || option.key),
  value: option.current || option.default,
});

/** A line such as `core-option_name|current; (Default) a|b|c`, from a core without the described list. */
const plainCoreSetting = (line: string, t: Translate): Setting | undefined => {
  const [name = "", values] = line.split("; ");
  const [id = "", current] = name.split("|");
  const choices = values?.split("|") ?? [];
  if (choices.length < 2) return undefined;
  return {
    choices: Object.fromEntries(choices.map((choice) => [choice, t(choice)])),
    id,
    label: t(id.replaceAll("_", " ").replace(/.+-(.+)/, "$1")),
    value: current ?? choices[0]?.replace("(Default) ", "") ?? "",
  };
};

const coreSettings = ({ gameManager }: Player, t: Translate): Setting[] => {
  try {
    const described = gameManager?.getCoreOptionsJSON();
    if (described) {
      return described.options
        .filter(({ values, visible }) => visible !== false && values.length > 1)
        .map((option) => describedCoreSetting(option, t));
    }
    const lines = gameManager?.getCoreOptions().split("\n") ?? [];
    return lines.map((line) => plainCoreSetting(line, t)).filter((setting) => setting !== undefined);
  } catch (error) {
    console.warn("Could not read the core's options", error);
    return [];
  }
};

const retroArchSettings = ({ retroarchOpts }: Player, t: Translate): Setting[] =>
  retroarchOpts.flatMap(({ default: value = "", name, options, title }) => {
    if (!(title && options)) return [];
    const choices = Array.isArray(options) ? sameLabels(options) : (options as Readonly<Record<string, string>>);
    return [{ choices, id: name, label: t(title), value }];
  });

const coreChoice = (player: Player, t: Translate): Setting[] => {
  const cores = player.getCores()[player.getCore(true)] ?? [];
  if (cores.length < 2) return [];
  const label = t(`Core (${t("Requires restart")})`);
  return [{ choices: sameLabels(cores), id: "retroarch_core", label, value: player.getCore() }];
};

const readSettings = (player: Player): SettingSection[] => {
  const t: Translate = (text) => player.frontend.localization(text);
  return [
    { settings: coreChoice(player, t), title: "" },
    { settings: graphicsSettings(player, t), title: "Graphics Settings" },
    { settings: captureSettings(player, t), title: "Screen Capture" },
    { settings: speedSettings(player, t), title: "Speed Options" },
    { settings: inputSettings(player, t), title: "Input Options" },
    { settings: portSettings(player, t), title: "Controller Port Devices" },
    { settings: saveSettings(t), title: "Save States" },
    { settings: coreSettings(player, t), title: "Core Options" },
    { settings: retroArchSettings(player, t), title: `RetroArch Options (${t("Requires restart")})` },
  ];
};

export type { Setting };
export { readSettings };
