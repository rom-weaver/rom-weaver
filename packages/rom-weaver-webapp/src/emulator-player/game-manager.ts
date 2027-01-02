import type { Player } from "./player.ts";
import { PLAYER_INPUTS } from "./systems.ts";
import type { CoreFileSystem, CoreModule } from "./types.ts";

const SAVE_FOLDER = "/data/saves";
const QUICK_STATE_REMOVAL_MS = 5000;
const FALLBACK_SAMPLE_RATE = 44_100;

/** RetroArch's exports that the player calls, as `cwrap` takes them. */
const createCoreFunctions = ({ cwrap }: CoreModule) => {
  const action = (name: string) => cwrap(name, "null", []) as () => void;
  const withNumber = (name: string) => cwrap(name, "null", ["number"]) as (value: number) => void;
  const readNumber = (name: string) => cwrap(name, "number", []) as () => number;
  const readText = (name: string) => cwrap(name, "string", []) as () => string;
  return {
    getControllerPortInfo: readText("ejs_get_controller_port_info"),
    getCoreOptions: readText("get_core_options"),
    getCoreOptionsJSON: readText("get_core_options_json"),
    getCurrentDisk: readNumber("get_current_disk"),
    getDiskCount: readNumber("get_disk_count"),
    getFrameNum: readNumber("get_current_frame_count"),
    getSaveFilePath: readText("save_file_path"),
    getVideoDimensions: cwrap("get_video_dimensions", "number", ["string"]) as (kind: string) => number,
    loadSaveFiles: action("refresh_save_files"),
    loadState: cwrap("load_state", "number", ["string", "number"]) as (path: string, slot: number) => number,
    resetCheat: action("reset_cheat"),
    restart: action("system_restart"),
    saveSaveFiles: action("cmd_savefiles"),
    screenshot: action("cmd_take_screenshot"),
    setCheat: cwrap("set_cheat", "null", ["number", "number", "string"]) as (
      index: number,
      enabled: number,
      code: string,
    ) => void,
    setControllerPortDevice: cwrap("ejs_set_controller_port_device", "null", ["number", "number"]) as (
      port: number,
      device: number,
    ) => void,
    setCurrentDisk: withNumber("set_current_disk"),
    setFastForwardRatio: withNumber("set_ff_ratio"),
    setKeyboardEnabled: withNumber("ejs_set_keyboard_enabled"),
    setRewindGranularity: withNumber("set_rewind_granularity"),
    setSlowMotionRatio: withNumber("set_sm_ratio"),
    setVariable: cwrap("ejs_set_variable", "null", ["string", "string"]) as (name: string, value: string) => void,
    setVideoRotation: withNumber("set_video_rotation"),
    setVSync: withNumber("set_vsync"),
    simulateInput: cwrap("simulate_input", "null", ["number", "number", "number"]) as (
      port: number,
      input: number,
      value: number,
    ) => void,
    supportsStates: readNumber("supports_states"),
    toggleFastForward: withNumber("toggle_fastforward"),
    toggleMainLoop: withNumber("toggleMainLoop"),
    toggleRewind: withNumber("toggle_rewind"),
    toggleShader: withNumber("shader_enable"),
    toggleSlowMotion: withNumber("toggle_slow_motion"),
  };
};

/** One option of the core, from libretro's "core options v2" interface. */
type CoreOption = {
  current?: string;
  default: string;
  desc?: string;
  info?: string;
  key: string;
  values: { label: string; value: string }[];
  visible?: boolean;
};

const readSampleRate = (): number => {
  try {
    // The page can lend an audio context that a tap unlocked. Closing that one does nothing.
    const context = new AudioContext();
    const { sampleRate } = context;
    void context.close();
    return sampleRate || FALLBACK_SAMPLE_RATE;
  } catch {
    return FALLBACK_SAMPLE_RATE;
  }
};

const pause = (milliseconds: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/** Runs a loaded core: its files, saves, states, speed and input. */
class GameManager {
  readonly FS: CoreFileSystem;
  readonly Module: CoreModule;
  readonly functions: ReturnType<typeof createCoreFunctions>;
  readonly #player: Player;

  constructor(module: CoreModule, player: Player) {
    this.#player = player;
    this.Module = module;
    this.FS = module.FS;
    this.functions = createCoreFunctions(module);
    this.writeFile("/home/web_user/.config/retroarch/retroarch.cfg", this.getRetroArchCfg());
    module.callbacks.setupCoreSettingFile = (path) => {
      this.writeFile(path, player.getCoreSettings());
    };
    player.on("exit", () => {
      this.#close();
    });
  }

  #close() {
    if (!this.#player.failedToStart) {
      this.saveSaveFiles();
      this.functions.restart();
      this.saveSaveFiles();
    }
    this.toggleMainLoop(0);
    this.FS.syncfs(false, () => {
      this.FS.unmount(SAVE_FOLDER);
    });
    setTimeout(() => {
      try {
        this.Module.abort();
      } catch (error) {
        console.warn(error);
      }
    }, 1000);
  }

  getRetroArchCfg(): string {
    const { rewindEnabled } = this.#player;
    const lines = [
      "autosave_interval = 60",
      'screenshot_directory = "/"',
      "block_sram_overwrite = false",
      "video_gpu_screenshot = false",
      "audio_latency = 64",
      `audio_out_rate = ${readSampleRate()}`,
      "video_top_portrait_viewport = true",
      "video_vsync = true",
      "video_smooth = false",
      "fastforward_ratio = 3.0",
      "slowmotion_ratio = 3.0",
      ...(rewindEnabled ? ["rewind_enable = true", "rewind_granularity = 6"] : []),
      `savefile_directory = "${SAVE_FOLDER}"`,
    ];
    for (const option of this.#player.retroarchOpts) {
      const value = this.#player.preGetSetting(option.name) ?? option.value ?? option.default;
      if (value === undefined) continue;
      lines.push(`${option.name} = ${option.isString === false ? value : `"${value}"`}`);
    }
    return `${lines.join("\n")}\n`;
  }

  /** Keeps the save folder in the browser's storage. */
  async mountFileSystems(): Promise<void> {
    this.makeFolder(SAVE_FOLDER);
    this.FS.mount(this.FS.filesystems.IDBFS, { autoPersist: true }, SAVE_FOLDER);
    await new Promise<void>((resolve) => {
      this.FS.syncfs(true, () => {
        resolve();
      });
    });
  }

  makeFolder(path: string) {
    let current = "";
    for (const part of path.split("/")) {
      if (!part) continue;
      current += `/${part}`;
      if (!this.FS.analyzePath(current).exists) this.FS.mkdir(current);
    }
  }

  writeFile(path: string, data: string | Uint8Array) {
    this.makeFolder(path.slice(0, path.lastIndexOf("/")));
    if (!path.endsWith("/")) this.FS.writeFile(path, data);
  }

  #removeFile(path: string) {
    if (this.FS.analyzePath(path).exists) this.FS.unlink(path);
  }

  clearEJSResetTimer() {
    // A core still waits for no reset of ours. The name stays, because the page calls it before a state loads.
  }

  restart() {
    this.functions.restart();
  }

  getState(): Uint8Array<ArrayBuffer> {
    return this.Module.EmulatorJSGetState();
  }

  loadState(state: Uint8Array) {
    const path = "/game.state";
    this.#removeFile(path);
    this.FS.writeFile(path, state);
    this.functions.loadState("game.state", 0);
    // The core reads the file at its next frame.
    setTimeout(() => {
      this.#removeFile(path);
    }, QUICK_STATE_REMOVAL_MS);
  }

  async screenshot(): Promise<Uint8Array<ArrayBuffer>> {
    const path = "/screenshot.png";
    this.#removeFile(path);
    this.functions.screenshot();
    while (!this.FS.analyzePath(path).exists) await pause(50);
    return this.FS.readFile(path);
  }

  quickSave(slot: number | string = 1): boolean {
    const path = `/${slot}-quick.state`;
    try {
      const state = this.getState();
      this.#removeFile(path);
      this.FS.writeFile(path, state);
      return true;
    } catch {
      return false;
    }
  }

  quickLoad(slot: number | string = 1) {
    this.functions.loadState(`${slot}-quick.state`, 0);
  }

  simulateInput(port: number, input: number, value: number) {
    if (input < PLAYER_INPUTS.quickSave) this.functions.simulateInput(port, input, value);
    else this.#answerPlayerInput(input, value);
  }

  #answerPlayerInput(input: number, value: number) {
    const player = this.#player;
    if (input === PLAYER_INPUTS.fastForward) this.toggleFastForward(player.isFastForward ? Number(!value) : value);
    else if (input === PLAYER_INPUTS.slowMotion) this.toggleSlowMotion(player.isSlowMotion ? Number(!value) : value);
    else if (input === PLAYER_INPUTS.rewind) {
      if (player.rewindEnabled) this.functions.toggleRewind(value);
    } else if (value === 1) this.#changeStateSlot(input);
  }

  #changeStateSlot(input: number) {
    const { frontend } = this.#player;
    const slot = frontend.settings["save-state-slot"] || "1";
    if (input === PLAYER_INPUTS.quickSave) this.quickSave(slot);
    else if (input === PLAYER_INPUTS.quickLoad) this.quickLoad(slot);
    else if (input === PLAYER_INPUTS.nextSlot) {
      const next = (Number.parseInt(slot, 10) % 9) + 1 || 1;
      frontend.displayMessage("SET SAVE STATE SLOT TO", undefined, ` ${next}`);
      frontend.changeSettingOption("save-state-slot", String(next));
    }
  }

  setVSync(isOn: boolean) {
    this.functions.setVSync(Number(isOn));
  }

  toggleMainLoop(runs: number) {
    this.functions.toggleMainLoop(runs);
  }

  getCoreOptions(): string {
    return this.functions.getCoreOptions();
  }

  /** The core's options with their descriptions, or null for a core that only has the older list. */
  getCoreOptionsJSON(): { options: CoreOption[] } | null {
    if (!this.Module._get_core_options_json) return null;
    try {
      const data = JSON.parse(this.functions.getCoreOptionsJSON()) as { options?: CoreOption[] } | null;
      return data && Array.isArray(data.options) && data.options.length > 0 ? { options: data.options } : null;
    } catch {
      return null;
    }
  }

  setVariable(name: string, value: string) {
    this.functions.setVariable(name, value);
  }

  setCheat(index: number, isEnabled: boolean, code: string) {
    this.functions.setCheat(index, Number(isEnabled), code);
  }

  resetCheat() {
    this.functions.resetCheat();
  }

  toggleShader(isOn: number) {
    this.functions.toggleShader(isOn);
  }

  getDiskCount(): number {
    return this.functions.getDiskCount();
  }

  getCurrentDisk(): number {
    return this.functions.getCurrentDisk();
  }

  setCurrentDisk(disk: number) {
    this.functions.setCurrentDisk(disk);
  }

  getSaveFilePath(): string {
    return this.functions.getSaveFilePath();
  }

  saveSaveFiles() {
    this.functions.saveSaveFiles();
    this.#player.callEvent("saveSaveFiles", this.getSaveFile(false));
  }

  supportsStates(): boolean {
    return Boolean(this.functions.supportsStates());
  }

  setControllerPortDevice(port: number, device: number) {
    this.functions.setControllerPortDevice(port, device);
  }

  getControllerPortInfo(): string {
    return this.functions.getControllerPortInfo();
  }

  getSaveFile(writeFirst = true): Uint8Array<ArrayBuffer> | null {
    if (writeFirst) this.saveSaveFiles();
    const path = this.getSaveFilePath();
    return this.FS.analyzePath(path).exists ? this.FS.readFile(path) : null;
  }

  loadSaveFiles() {
    this.functions.loadSaveFiles();
  }

  setFastForwardRatio(ratio: number) {
    this.functions.setFastForwardRatio(ratio);
  }

  toggleFastForward(isOn: number) {
    this.functions.toggleFastForward(isOn);
  }

  setSlowMotionRatio(ratio: number) {
    this.functions.setSlowMotionRatio(ratio);
  }

  toggleSlowMotion(isOn: number) {
    this.functions.toggleSlowMotion(isOn);
  }

  setRewindGranularity(frames: number) {
    this.functions.setRewindGranularity(frames);
  }

  getFrameNum(): number {
    return this.functions.getFrameNum();
  }

  setVideoRotation(quarterTurns: number) {
    this.functions.setVideoRotation(quarterTurns);
  }

  getVideoDimensions(kind: "aspect" | "height" | "width"): number | undefined {
    try {
      return this.functions.getVideoDimensions(kind);
    } catch (error) {
      console.warn(error);
      return undefined;
    }
  }

  setKeyboardEnabled(isOn: boolean) {
    this.functions.setKeyboardEnabled(Number(isOn));
  }

  setAltKeyEnabled(isOn: boolean) {
    this.functions.setKeyboardEnabled(isOn ? 3 : 2);
  }
}

export type { CoreOption };
export { GameManager };
