/** The parts of an Emscripten module that the player uses. The core's own exports are reached through `cwrap`. */

type AnalyzedPath = { exists: boolean };

type CoreFileSystem = {
  analyzePath: (path: string) => AnalyzedPath;
  filesystems: { IDBFS: unknown };
  mkdir: (path: string) => void;
  mount: (type: unknown, options: object, path: string) => void;
  readFile: (path: string) => Uint8Array<ArrayBuffer>;
  stat: (path: string) => unknown;
  syncfs: (populate: boolean, done: (error?: unknown) => void) => void;
  unlink: (path: string) => void;
  unmount: (path: string) => void;
  writeFile: (path: string, data: string | Uint8Array) => void;
};

type AudioSource = { gain: GainNode };

type CoreModule = {
  AL?: { currentCtx?: { audioCtx?: AudioContext; sources?: AudioSource[] } };
  EmulatorJSGetState: () => Uint8Array<ArrayBuffer>;
  FS: CoreFileSystem;
  _get_core_options_json?: unknown;
  abort: () => void;
  callMain: (args: string[]) => void;
  callbacks: Record<string, (path: string) => void>;
  cwrap: (name: string, result: string, args: string[]) => (...args: (string | number)[]) => unknown;
  resumeMainLoop: () => void;
};

type TextPrompt = { hint?: string; maxLength?: number; password?: boolean };

/** What the core's script gets when it starts. */
type CoreStartOptions = {
  arguments: string[];
  callbacks: Record<string, (path: string) => void>;
  canvas: HTMLCanvasElement;
  getInputText: (prompt?: TextPrompt) => Promise<string>;
  getSavExt: () => string;
  locateFile: (name: string) => string | undefined;
  noInitialRun: boolean;
  onRuntimeInitialized: null;
  parent: HTMLElement;
  postRun: [];
  preRun: [];
  print: (line: string) => void;
  printErr: (line: string) => void;
  totalDependencies: number;
};

/** A RetroArch setting. One with a `title` and `options` gets a row in the settings. */
type RetroArchOption = {
  default?: string;
  isString?: boolean;
  name: string;
  options?: Readonly<Record<string, string>> | readonly string[];
  title?: string;
  value?: string | number;
};

/** The core file's `core.json`. */
type CoreInfo = {
  extensions: string[];
  name: string;
  options?: { supportsMouse?: boolean; useKeyboard?: boolean };
  retroarchOpts?: RetroArchOption[];
  save: string | false;
};

type ControlBinding = { autofire?: boolean; value?: number | string; value2?: number | string };
type PlayerControls = Record<number, Record<number, ControlBinding>>;

type Cheat = { checked?: boolean; code: string; desc: string; is_permanent?: boolean };

/** The page sets these before the player's script runs. */
type PlayerConfig = {
  backgroundColor: string;
  biosUrl?: string;
  color?: string;
  controlScheme?: string;
  dataPath: string;
  defaultControls?: PlayerControls;
  defaultOptions: Record<string, string>;
  externalFiles?: Record<string, string>;
  gameName: string;
  gameUrl: string;
  hideSettings: string[];
  language: string;
  noAutoFocus: boolean;
  retroarchOpts?: Record<string, string | number>;
  startOnLoad: boolean;
  system: string;
  threads: boolean;
  /** Prints what the core logs. */
  logsCore: boolean;
  /** Translations of the player's English words. */
  translations?: Record<string, string>;
  volume?: number;
};

type PlayerEvent = "exit" | "ready" | "saveDatabaseLoaded" | "saveSaveFiles" | "start";

export type {
  Cheat,
  ControlBinding,
  CoreFileSystem,
  CoreInfo,
  CoreModule,
  CoreStartOptions,
  PlayerConfig,
  PlayerControls,
  PlayerEvent,
  RetroArchOption,
  TextPrompt,
};
