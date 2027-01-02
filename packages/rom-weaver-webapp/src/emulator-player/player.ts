/**
 * The emulator player that runs inside the game's frame. It began as EmulatorJS's (GPL-3.0), and keeps the names that
 * the cores and the page's frame scripts use on `window.EJS_emulator`. The page draws every control around the game.
 */

import {
  EMULATOR_DEFAULT_CONTROLS,
  EMULATOR_KEY_MAP,
  lookupEmulatorKeyCode,
} from "../storage/browser/emulator-settings-schema.ts";
import { type Picture, recordGame, takeCorePicture } from "./capture.ts";
import {
  archiveKind,
  type Download,
  type DownloadedFile,
  fetchFile,
  type FileListener,
  hasArchiveExtension,
  NOT_AN_ARCHIVE,
  type ProgressListener,
  unpackInWorker,
} from "./download.ts";
import { Frontend, leftToPage, PLAYERS } from "./frontend.ts";
import { pickGameFile } from "./game-file.ts";
import { GameManager } from "./game-manager.ts";
import { gamepadName, Gamepads } from "./gamepads.ts";
import { PlayerInput, STICK_INPUTS } from "./input.ts";
import { SHADERS, writeShader } from "./shaders.ts";
import { controlRows, CORES_THAT_NEED_THREADS, SYSTEM_CORES } from "./systems.ts";
import type {
  Cheat,
  CoreInfo,
  CoreModule,
  CoreStartOptions,
  PlayerConfig,
  PlayerControls,
  PlayerEvent,
  RetroArchOption,
} from "./types.ts";

type PlayerListener = (data: never) => void;
/** By position, because the page's scripts read some of these. */
type DownloadRequest = [
  path: string,
  type: string,
  onProgress?: ProgressListener | null,
  isWholeUrl?: boolean,
  options?: { responseType: "arraybuffer" | "text" },
  isAlwaysArchive?: boolean,
  isNeverCached?: boolean,
  staysPacked?: boolean,
];
type CoreFiles = { info: CoreInfo; script: Uint8Array<ArrayBuffer>; wasm: Uint8Array<ArrayBuffer> };
type StartedRuntime = Promise<CoreModule>;

declare global {
  interface Window {
    /** The core's own script sets this. */
    EJS_Runtime?: (options: CoreStartOptions) => StartedRuntime;
  }
}

const HOUR_MS = 60 * 60 * 1000;
const SPEED_CHANGE_MS = 10;
const GAMEPAD_LABEL_UPDATE_MS = 10;
const LIGHT_GUN = 4;
const PORT_DEVICE = "controller-port-device-p";

const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

/** libretro keeps the kind of device in the low byte of its number. */
const isLightGun = (device: string | undefined): boolean => (Number.parseInt(device ?? "", 10) & 0xff) === LIGHT_GUN;

const copyOf = <Value>(value: Value): Value => JSON.parse(JSON.stringify(value)) as Value;

const supportedVideoFormats = (): string[] =>
  ["mp4", "webm"].filter((format) => MediaRecorder.isTypeSupported(`video/${format}`));

const createCaptureDefaults = () => {
  const videoFormats = supportedVideoFormats();
  return {
    photo: {
      format: "png",
      formats: isSafari ? ["png", "jpeg"] : ["png", "jpeg", "webp"],
      source: "canvas",
      upscale: 1,
    },
    video: {
      audioBitrate: 192 * 1024,
      format: videoFormats[0] ?? "",
      formats: videoFormats,
      fps: 30,
      upscale: 1,
      videoBitrate: 2.5 * 1024 * 1024,
    },
  };
};

class Player {
  readonly config: PlayerConfig;
  readonly frontend: Frontend;
  readonly gamepad: Gamepads;
  readonly input = new PlayerInput(this);
  readonly capture = createCaptureDefaults();
  /** The page's script turns the `blob:` downloads' hashing off through this. Nothing is kept here. */
  readonly storageCache = { enabled: false, generateCacheKey: () => "" };
  readonly compression = { decompress: this.#decompress.bind(this) };
  readonly downloadType = { bios: { name: "BIOS" }, core: { name: "Core" }, rom: { name: "ROM" } };
  /** The page asks for a tap when Safari holds the sound back. */
  checkStarted = leftToPage;
  /** The page keeps the settings, and restores the cheats and the sound from its hook on this. */
  loadSettings = leftToPage;
  saveSettings = leftToPage;
  readonly #listeners = new Map<string, PlayerListener[]>();

  allSettings: Record<string, string> = {};
  analogAxes = STICK_INPUTS;
  cheats: Cheat[] = [];
  controls: PlayerControls = {};
  core: CoreInfo | undefined;
  /** Prints what the core logs. The page's script turns it on for a core that reports its errors only there. */
  debug: boolean;
  defaultAutoFireInterval = 100;
  defaultControllers: PlayerControls = {};
  enableMouseLock = false;
  failedToStart = false;
  fileName = "";
  gameManager: GameManager | undefined;
  isFastForward = false;
  isSlowMotion = false;
  keyMap: Readonly<Record<number, string>> = {};
  lightgunActive = false;
  Module: CoreModule | undefined;
  muted = false;
  paused = true;
  retroarchOpts: RetroArchOption[] = [];
  rewindEnabled: boolean;
  settingsLoaded = false;
  started = false;
  volume: number;
  #isTouched = false;
  #isTurned = false;
  #saveTimer: ReturnType<typeof setInterval> | undefined;

  constructor(selector: string, config: PlayerConfig) {
    this.config = config;
    this.debug = config.logsCore;
    this.volume = config.volume ?? 0.5;
    this.initControlVars();
    this.rewindEnabled = this.preGetSetting("rewindEnabled") === "enabled";
    this.#applyConfiguredControls();
    this.frontend = new Frontend(this, selector);
    this.gamepad = new Gamepads({
      onConnect: (pad) => {
        const { gamepadSelection } = this.frontend;
        const free = gamepadSelection.indexOf("");
        if (free >= 0) gamepadSelection[free] = gamepadName(pad);
        this.frontend.updateGamepadLabels();
      },
      onDisconnect: (pad) => {
        const { gamepadSelection } = this.frontend;
        const used = gamepadSelection.indexOf(gamepadName(pad));
        if (used >= 0) gamepadSelection[used] = "";
        setTimeout(() => {
          this.frontend.updateGamepadLabels();
        }, GAMEPAD_LABEL_UPDATE_MS);
      },
      onPress: (press) => {
        this.input.pressGamepad(press);
      },
    });
    this.frontend.build();
  }

  /** Loads the game now, or once its start button is pressed. The page's scripts have hooked the player by then. */
  begin() {
    const start = (isTouch = false) => {
      this.#isTouched = isTouch;
      this.frontend.showLoadingText();
      void this.#load();
    };
    if (this.config.startOnLoad) start();
    else this.frontend.showStartButton(start);
    setTimeout(() => {
      this.callEvent("ready");
    }, 20);
  }

  createElement(tag: "div"): HTMLDivElement {
    return document.createElement(tag);
  }

  // Cores and controls

  getCores(): Readonly<Record<string, readonly string[]>> {
    return SYSTEM_CORES;
  }

  /** The core that runs the game, or its system with `isSystem`. */
  getCore(isSystem = false): string {
    const { system } = this.config;
    const cores = this.getCores();
    const name = cores[system] ? system : (Object.keys(cores).find((key) => cores[key]?.includes(system)) ?? system);
    if (isSystem) return name;
    const chosen = this.preGetSetting("retroarch_core");
    if (chosen && cores[name]?.includes(chosen)) return chosen;
    return cores[system]?.[0] ?? system;
  }

  getControlScheme(): string {
    return this.config.controlScheme || this.getCore(true);
  }

  initControlVars() {
    this.keyMap = EMULATOR_KEY_MAP;
    this.defaultControllers = { 0: {}, 1: {}, 2: {}, 3: {} };
    for (const [input, binding] of Object.entries(EMULATOR_DEFAULT_CONTROLS[0] ?? {})) {
      if (!binding) continue;
      this.defaultControllers[0] = {
        ...this.defaultControllers[0],
        [Number(input)]: { value: binding.keyCode, ...(binding.gamepad ? { value2: binding.gamepad } : {}) },
      };
    }
  }

  /** The page's bindings replace single keys. Inputs that the system does not have are left out. */
  #applyConfiguredControls() {
    const inputs = new Set(controlRows(this.getControlScheme()).map(([input]) => input));
    for (let port = 0; port < PLAYERS; port += 1) {
      const configured = this.config.defaultControls?.[port] ?? {};
      const bindings = { ...this.defaultControllers[port] };
      for (const [input, binding] of Object.entries(configured)) {
        bindings[Number(input)] = { ...bindings[Number(input)], ...binding };
      }
      this.defaultControllers[port] = Object.fromEntries(
        Object.entries(bindings).filter(([input]) => inputs.has(Number(input))),
      );
    }
    this.controls = copyOf(this.defaultControllers);
    this.setupKeys();
  }

  setupKeys() {
    this.input.setupKeys();
  }

  keyLookup(key: number | string | undefined): number {
    if (typeof key === "number") return key;
    return key === undefined ? 0 : (lookupEmulatorKeyCode(key) ?? -1);
  }

  isAutofireEnabled(port: number, input: number): boolean {
    return this.controls[port]?.[input]?.autofire === true;
  }

  startAutofire(port: number, input: number, value: number) {
    this.input.startAutofire(port, input, value);
  }

  stopAutofire(port: number, input: number) {
    this.input.stopAutofire(port, input);
  }

  stopAllAutofire() {
    this.input.stopAllAutofire();
  }

  // Events

  on(event: PlayerEvent | string, listener: PlayerListener) {
    this.#listeners.set(event, [...(this.#listeners.get(event) ?? []), listener]);
  }

  callEvent(event: PlayerEvent, data?: unknown): number {
    const listeners = this.#listeners.get(event) ?? [];
    for (const listener of listeners) listener(data as never);
    return listeners.length;
  }

  // Loading

  startGameError(message: string) {
    console.error(message);
    this.frontend.setLoadingText(message);
    this.failedToStart = true;
  }

  /**
   * Gives a file as `{ data: { files } }`, or -1 for one that did not arrive. The page's scripts replace this to answer
   * for the game and for the archive decoder, and read the arguments by position.
   */
  async downloadFile(...request: DownloadRequest): Promise<Download | -1> {
    const [path, , onProgress, isWholeUrl = false, , isAlwaysArchive = false, , staysPacked = false] = request;
    const url = isWholeUrl ? path : this.config.dataPath + path;
    const listener = onProgress ?? undefined;
    try {
      const file = await fetchFile(url, listener);
      const isArchive =
        isAlwaysArchive || (!(staysPacked || url.startsWith("blob:")) && hasArchiveExtension(file.filename));
      const files = isArchive ? await this.#unpack(file, listener) : [file];
      return { data: { files }, headers: {} };
    } catch (error) {
      console.error(`Could not download ${path}`, error);
      return -1;
    }
  }

  async #unpack({ bytes, filename }: DownloadedFile, onProgress?: ProgressListener): Promise<DownloadedFile[]> {
    const files: DownloadedFile[] = [];
    onProgress?.("", "decompressing");
    await this.compression.decompress(
      bytes,
      (suffix) => onProgress?.(suffix, "decompressing"),
      (name, data) => files.push({ bytes: data, filename: name === NOT_AN_ARCHIVE ? filename : name }),
    );
    return files;
  }

  /** Gives each file of an archive to `onFile`. Bytes that are no archive come back under `NOT_AN_ARCHIVE`. */
  async #decompress(
    bytes: Uint8Array<ArrayBuffer>,
    onProgress: (suffix: string, isProgress: boolean) => void,
    onFile: FileListener,
  ): Promise<void> {
    const kind = archiveKind(bytes);
    if (!kind) {
      onFile(NOT_AN_ARCHIVE, bytes);
      return;
    }
    const script = await this.downloadFile(`compression/extract${kind}.js`, "Support");
    const source = script === -1 ? undefined : script.data.files[0];
    if (!source) {
      this.startGameError("Network Error");
      throw new Error(`The ${kind} decoder did not arrive`);
    }
    const url = URL.createObjectURL(new Blob([source.bytes], { type: "application/javascript" }));
    const worker = new Worker(url);
    try {
      await unpackInWorker(worker, bytes, {
        onFile,
        onProgress: (suffix) => {
          onProgress(suffix, true);
        },
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  }

  #progressLabel(subject: string): ProgressListener {
    return (suffix, step) => {
      this.frontend.setLoadingText(`${step === "decompressing" ? "Decompress" : "Download"} ${subject}`, suffix);
    };
  }

  async #load() {
    try {
      const core = await this.#loadCore();
      if (core) await this.#startCore(core);
    } catch (error) {
      if (this.failedToStart) return;
      console.warn("Failed to start game", error);
      this.startGameError("Failed to start game");
    }
  }

  async #loadCore(): Promise<CoreFiles | undefined> {
    const core = this.getCore();
    this.frontend.setLoadingText("Download Game Core");
    if (this.config.threads && typeof SharedArrayBuffer !== "function") {
      console.warn("The page is not cross-origin isolated, so the core cannot start its threads.");
      this.startGameError("Error for site owner");
      return undefined;
    }
    if (!this.config.threads && CORES_THAT_NEED_THREADS.has(core)) {
      console.warn(`The ${core} core needs threads.`);
      this.startGameError("Error for site owner");
      return undefined;
    }
    if (!document.createElement("canvas").getContext("webgl2")) {
      this.startGameError("Outdated graphics driver");
      return undefined;
    }
    const version = await this.#coreVersion(core);
    const name = `${core}${this.config.threads ? "-thread" : ""}-wasm.data`;
    const path = `cores/${name}?v=${encodeURIComponent(version)}`;
    const answer = await this.downloadFile(path, "Core", this.#progressLabel("Game Core"), false, undefined, true);
    if (answer === -1) {
      if (!this.failedToStart) this.startGameError("Error downloading core");
      return undefined;
    }
    return this.#readCore(answer.data.files);
  }

  /** The core's build date goes in its URL, so that a cached older core is not used. */
  async #coreVersion(core: string): Promise<string> {
    const hour = Math.floor(Date.now() / HOUR_MS);
    const answer = await this.downloadFile(`cores/reports/${core}.json?v=${hour}`, "Reports");
    const report = answer === -1 ? undefined : answer.data.files[0];
    try {
      const { buildStart } = JSON.parse(new TextDecoder().decode(report?.bytes)) as { buildStart?: string };
      if (buildStart) return buildStart;
    } catch {
      // The report is missing or broken. The core may still be there.
    }
    console.warn(`Could not read the build report of ${core}.`);
    return String(Math.random());
  }

  #readCore(files: readonly DownloadedFile[]): CoreFiles {
    const find = (extension: string) => files.find(({ filename }) => filename.endsWith(extension))?.bytes;
    const script = find(".js");
    const wasm = find(".wasm");
    const info = find("core.json");
    if (!(script && wasm && info)) throw new Error("The core file is not complete");
    return { info: JSON.parse(new TextDecoder().decode(info)) as CoreInfo, script, wasm };
  }

  #applyCoreInfo(info: CoreInfo) {
    this.core = info;
    this.enableMouseLock = info.options?.supportsMouse === true;
    const configured = Object.entries(this.config.retroarchOpts ?? {});
    this.retroarchOpts = [
      ...(info.retroarchOpts ?? []),
      ...configured.map(([name, value]) => ({ isString: typeof value === "string", name, value })),
    ];
  }

  async #startCore({ info, script, wasm }: CoreFiles) {
    this.#applyCoreInfo(info);
    await this.#runScript(script);
    if (!window.EJS_Runtime) throw new Error("The core's script set no EJS_Runtime");
    const save = info.save ? `.${info.save}` : ".srm";
    const module = await window.EJS_Runtime({
      arguments: [],
      callbacks: {},
      canvas: this.frontend.canvas,
      getInputText: (prompt) => this.frontend.showInputPrompt(prompt),
      getSavExt: () => save,
      locateFile: (name) =>
        name.endsWith(".wasm") ? URL.createObjectURL(new Blob([wasm], { type: "application/wasm" })) : undefined,
      noInitialRun: true,
      onRuntimeInitialized: null,
      parent: this.frontend.elements.parent,
      postRun: [],
      preRun: [],
      print: (line) => {
        if (this.debug) console.log(line);
      },
      printErr: (line) => {
        if (this.debug) console.log(line);
      },
      totalDependencies: 0,
    });
    this.Module = module;
    await this.#loadGame(new GameManager(module, this));
  }

  #runScript(source: Uint8Array<ArrayBuffer>): Promise<void> {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
      script.addEventListener("load", () => {
        resolve();
      });
      script.addEventListener("error", () => {
        reject(new Error("The core's script did not run"));
      });
      document.body.append(script);
    });
  }

  async #loadGame(manager: GameManager) {
    this.gameManager = manager;
    for (const [path, url] of Object.entries(this.config.externalFiles ?? {})) {
      await this.#loadExternalFile(manager, path, url);
    }
    await manager.mountFileSystems();
    this.callEvent("saveDatabaseLoaded", manager.FS);
    if (this.getCore() === "ppsspp") {
      const assets = await this.#need(
        this.downloadFile("cores/ppsspp-assets.zip", "Core", null, false, undefined, true),
      );
      for (const { bytes, filename } of assets) manager.writeFile(`/PPSSPP/${filename}`, bytes);
    }
    const game = await this.#downloadGameFile(manager, this.config.gameUrl, "ROM");
    if (this.config.biosUrl) await this.#downloadGameFile(manager, this.config.biosUrl, "BIOS");
    this.selectRomFile(
      game.map(({ filename }) => filename),
      this.getCore(),
    );
    this.startGame();
  }

  async #need(download: Promise<Download | -1>): Promise<DownloadedFile[]> {
    const answer = await download;
    if (answer !== -1) return answer.data.files;
    this.frontend.setLoadingText("Network Error");
    this.startGameError("Network Error");
    throw new Error("A file that the game needs did not arrive");
  }

  /** A path that ends in a slash takes every file of an archive. A file that does not arrive is left out. */
  async #loadExternalFile(manager: GameManager, path: string, url: string) {
    const answer = await this.downloadFile(url, "Support", null, true);
    if (answer === -1) return;
    const { files } = answer.data;
    if (path.endsWith("/")) for (const { bytes, filename } of files) manager.writeFile(path + filename, bytes);
    else if (files[0]) manager.writeFile(path, files[0].bytes);
  }

  async #downloadGameFile(manager: GameManager, url: string, type: "BIOS" | "ROM"): Promise<DownloadedFile[]> {
    const files = await this.#need(
      this.downloadFile(url, type, this.#progressLabel("Game Data"), true, { responseType: "arraybuffer" }),
    );
    // The page's scripts replace writeFile, and know the game by its buffer.
    for (const { bytes, filename } of files) manager.writeFile(`/${filename}`, bytes);
    return files.filter(({ filename }) => !filename.endsWith("/"));
  }

  selectRomFile(names: readonly string[], core: string) {
    this.fileName = pickGameFile(names, core, this.core?.extensions ?? []);
  }

  startGame() {
    const { gameManager, Module } = this;
    if (!(gameManager && Module)) return;
    try {
      Module.callMain([...(this.debug ? ["-v"] : []), `/${this.fileName}`]);
      Module.resumeMainLoop();
      this.frontend.setupSettingsMenu();
      this.loadSettings();
      this.frontend.updateGamepadLabels();
      if (!this.muted) this.setVolume(this.volume);
      this.frontend.showGame();
      if (this.core?.options?.supportsMouse && !this.#isTouched) this.frontend.takePointer();
      this.started = true;
      this.paused = false;
      if (isSafari && navigator.maxTouchPoints > 0) this.checkStarted();
    } catch (error) {
      console.warn("Failed to start game", error);
      this.startGameError("Failed to start game");
      this.callEvent("exit");
      return;
    }
    this.callEvent("start");
  }

  // The running game

  #togglePlaying() {
    this.paused = !this.paused;
    this.gameManager?.toggleMainLoop(Number(!this.paused));
    if (this.paused && document.pointerLockElement) document.exitPointerLock();
  }

  play() {
    if (this.paused) this.#togglePlaying();
  }

  pause() {
    if (!this.paused) this.#togglePlaying();
  }

  setVolume(volume: number) {
    this.muted = volume === 0;
    for (const { gain } of Object.values(this.Module?.AL?.currentCtx?.sources ?? {})) gain.gain.value = volume;
  }

  cheatChanged(isEnabled: boolean, code: string, index: number) {
    this.gameManager?.setCheat(index, isEnabled, code);
  }

  takeScreenshot(): Promise<Picture> {
    return takeCorePicture(this);
  }

  screenRecord(): MediaRecorder {
    return recordGame(this, this.config.gameName);
  }

  // Settings

  /** A setting's stored value, before the core runs. */
  preGetSetting(name: string): string | null {
    return this.config.defaultOptions[name] || null;
  }

  getSettingValue(name: string): string | null {
    return this.allSettings[name] || this.frontend.settings[name] || null;
  }

  /** The core's option file, which it reads as it starts. */
  getCoreSettings(): string {
    return Object.entries(this.config.defaultOptions)
      .map(([name, value]) => `${name} = ${Number.isNaN(Number(value)) ? `"${value}"` : value}\n`)
      .join("");
  }

  menuOptionChanged(name: string, value: string) {
    this.allSettings[name] = value;
    if (!this.gameManager) return;
    this.#applySetting(this.gameManager, name, value);
    this.gameManager.setVariable(name, value);
  }

  #applySetting(manager: GameManager, name: string, value: string) {
    const isEnabled = value === "enabled";
    const actions: Record<string, () => void> = {
      altKeyboardInput: () => {
        manager.setAltKeyEnabled(isEnabled);
      },
      autofireInterval: () => {
        this.defaultAutoFireInterval = Number(value);
      },
      fastForward: () => {
        this.isFastForward = isEnabled;
        manager.toggleFastForward(Number(isEnabled));
      },
      "ff-ratio": () => {
        // RetroArch takes 0 for no limit, and reads the ratio as the speed changes.
        if (this.isFastForward) manager.toggleFastForward(0);
        manager.setFastForwardRatio(value === "unlimited" ? 0 : Number(value));
        setTimeout(() => {
          if (this.isFastForward) manager.toggleFastForward(1);
        }, SPEED_CHANGE_MS);
      },
      keyboardInput: () => {
        manager.setKeyboardEnabled(isEnabled);
      },
      lockMouse: () => {
        this.enableMouseLock = isEnabled;
      },
      "rewind-granularity": () => {
        if (this.rewindEnabled) manager.setRewindGranularity(Number(value));
      },
      "save-save-interval": () => {
        this.#saveEvery(Number(value) * 1000);
      },
      shader: () => {
        void this.#turnOnShader(manager, value);
      },
      slowMotion: () => {
        this.isSlowMotion = isEnabled;
        manager.toggleSlowMotion(Number(isEnabled));
      },
      "sm-ratio": () => {
        if (this.isSlowMotion) manager.toggleSlowMotion(0);
        manager.setSlowMotionRatio(Number(value));
        setTimeout(() => {
          if (this.isSlowMotion) manager.toggleSlowMotion(1);
        }, SPEED_CHANGE_MS);
      },
      videoRotation: () => {
        // The core turns some games itself. Only a player's own choice replaces that.
        this.#isTurned ||= value !== "0";
        if (this.#isTurned) manager.setVideoRotation(Number(value));
      },
      vsync: () => {
        manager.setVSync(isEnabled);
      },
    };
    if (name.startsWith(PORT_DEVICE)) this.#connectPortDevice(manager, name, value);
    else if (Object.hasOwn(actions, name)) actions[name]?.();
  }

  #connectPortDevice(manager: GameManager, name: string, value: string) {
    manager.setControllerPortDevice(Number(name.slice(PORT_DEVICE.length)) - 1, Number(value));
    this.lightgunActive = Object.entries(this.allSettings).some(
      ([setting, device]) => setting.startsWith(PORT_DEVICE) && isLightGun(device),
    );
    this.frontend.setLightgunCursor(this.lightgunActive);
  }

  #saveEvery(milliseconds: number) {
    clearInterval(this.#saveTimer);
    if (!milliseconds) return;
    if (this.started) this.gameManager?.saveSaveFiles();
    this.#saveTimer = setInterval(() => {
      if (this.started) this.gameManager?.saveSaveFiles();
    }, milliseconds);
  }

  async #turnOnShader(manager: GameManager, name: string) {
    const shader = SHADERS[name];
    if (!shader) {
      manager.toggleShader(0);
      return;
    }
    try {
      await writeShader(manager.FS, shader, this.config.dataPath);
      // Another one can have been picked while this one was on its way.
      if (this.getSettingValue("shader") === name) manager.toggleShader(1);
    } catch (error) {
      console.error(`Could not turn on the shader ${name}`, error);
    }
  }
}

export { Player };
