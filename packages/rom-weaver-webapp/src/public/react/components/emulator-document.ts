import { EMULATOR_7Z_WORKER_SOURCE } from "../../../wasm/generated/emulator-7z-worker.ts";
import { PS2_MEMORY_CARD_ID, PSP_SAVEDATA_DIR } from "../../../storage/browser/emulator-saves.ts";
import { PSP_PLAYER_LOCK } from "../../../storage/browser/psp-memory-stick.ts";
import { createStartupWatchScript } from "./emulator-startup-watch.ts";
import { INPUT_REMAPS } from "../emulator-pad-layouts.ts";
import {
  EMULATOR_UI_OPTION_KEYS,
  SHIPPED_CORES,
  isAllowedEmulatorOption,
  systemForCore,
  type EmulatorAspectRatio,
  type EmulatorCheatEntry,
  type EmulatorControlsMap,
} from "../../../storage/browser/emulator-settings-schema.ts";
import { N3DS_BUTTON_NAMES, N3DS_INPUT, N3DS_PICTURE_STYLE } from "./emulator-3ds-controls.ts";
import { COUNTED_LINE, createCoreLogScript } from "./emulator-core-log.ts";
import { LOCATE_CORE_STATE_SCRIPT, TAKE_CORE_STATE_SCRIPT } from "./emulator-core-state.ts";
import { NGP_FLASH_SCRIPT } from "./emulator-ngp-flash.ts";
import { HIDE_PLAYER_BUTTONS, PLAYER_CONTROLS_STYLE, createPlayerControlsScript } from "./emulator-player-controls.ts";
import { TAG_PLAYER_SETTINGS } from "./emulator-player-menu-script.ts";
import { PS2_STATE_SCRIPT } from "./emulator-ps2-state.ts";
import { createEmulatorHook } from "./emulator-hook-script.ts";
import { createPlayerStatusScript } from "./emulator-player-status-script.ts";
import { createRefusedGameScript } from "./emulator-refused-game-script.ts";
import { FREE_READ_STATES_SCRIPT } from "./emulator-state-memory-script.ts";
import { SAVE_CHECK_SCRIPT } from "./emulator-save-check.ts";
import {
  coreKeepsSaveList,
  getEmulatorAspectRatioIndex,
  mapLocaleToEmulatorJsLanguage,
  PS2_CORE,
} from "./emulatorjs.ts";

const toScriptString = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c");
const toScriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

type EmulatorDocumentOptions = {
  /** BIOS the core needs; EmulatorJS saves it under the last path segment, so that must be the file name the core expects. */
  biosUrl?: string;
  gameId?: number;
  gameLabel?: string;
  saveId?: string;
  /** Files loaded into the core's filesystem before the ROM opens. */
  msu1Files?: Readonly<Record<string, string>>;
  /** Zip the dolphin core unpacks into its system folder; it fails to boot without it. */
  systemZipUrl?: string;
  /** The dolphin core runs a Wii disc: Wii Remote controls, and no GameCube card. */
  wii?: boolean;
  /** User options for EmulatorJS's default options; ignored by the headless boot check. */
  defaultOptions?: Readonly<Record<string, string>>;
  /** Resolved keyboard and gamepad bindings for EmulatorJS's `EJS_defaultControls`. */
  defaultControls?: EmulatorControlsMap;
  /** Control scheme rows EmulatorJS should render; left unset for cores with renamed controls. */
  controlScheme?: string;
  /** Starting volume, from 0 to 1. */
  volume?: number;
  /** Start with the core muted. */
  muted?: boolean;
  /** Accent swatch for EmulatorJS's `--ejs-primary-color`. */
  color?: string;
  /** Text color on accent surfaces. */
  colorInk?: string;
  /** Pre-start background color. */
  backgroundColor?: string;
  /** Text color on the pre-start background. */
  backgroundInk?: string;
  /** EmulatorJS language code. */
  language?: string;
  /** Aspect ratio for RetroArch's `EJS_retroarchOpts`. */
  aspectRatio?: EmulatorAspectRatio;
  /** Per-game cheats restored before EmulatorJS draws its first frame. */
  cheats?: readonly EmulatorCheatEntry[];
  /** Controls restored by a scoped reset before the parent provides a scope-specific set. */
  inheritedControls?: EmulatorControlsMap;
  /**
   * Build a silent player for an unattended boot check. It starts at once,
   * never takes focus, and leaves out the save and audio bridges, so it
   * never imports or exports the app saves that the Test player owns, and it
   * leaves the saved settings alone. EmulatorJS still mounts its own IDBFS
   * save folder, but RetroArch autosaves only after 60 s.
   */
  headless?: boolean;
};

type EmulatorGameIdentityInput = {
  checksum: string;
  core?: string;
  fileName?: string;
};

const hashString = (value: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
};

/**
 * Disc image and bundle extensions the vendored disc cores (pcsx_rearmed, yabause,
 * genesis_plus_gx, ppsspp) read or EmulatorJS acts on. EmulatorJS names the
 * file it writes into the core after the game name (`emulatorGameUrl`), picks its loader and
 * invents a `MODE1/2352` cue sheet from that name, so a disc MUST keep its
 * real extension or a 2048-byte-sector ISO is misread.
 */
const DISC_IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  "ccd",
  "chd",
  "cso",
  "cue",
  "gdi",
  "img",
  "iso",
  "m3u",
  "mdf",
  "mds",
  "pbp",
  "toc",
  "zip",
  "zso",
]);

/**
 * `.bin` is a raw CD track on these cores but a cartridge ROM on every other
 * one (Mega Drive, Atari 7800). A cartridge keeps the bare checksum so its
 * saved settings, which EmulatorJS keys on the game name, stay where they were.
 */
const BIN_DISC_CORES: ReadonlySet<string> = new Set(["psx", "segaSaturn", PS2_CORE]);

/**
 * Azahar identifies a plain cartridge image by its contents but picks the loader
 * for a compressed .zcci or .zcxi from the extension alone, so a 3DS game keeps
 * its extension or the core reports that it has no loader and shows a black screen.
 */
const AZAHAR_EXTENSIONS: ReadonlySet<string> = new Set([
  "3ds",
  "3dsx",
  "app",
  "axf",
  "cci",
  "cxi",
  "elf",
  "z3dsx",
  "zcci",
  "zcxi",
]);
/** Dolphin picks DOL and compressed-disc loading from the file name. Keep these extensions on that core. */
const DOLPHIN_EXTENSIONS: ReadonlySet<string> = new Set(["ciso", "dol", "gcm", "gcz", "iso", "rvz", "wia"]);

/** Cores whose loader reads its format from one of these extensions. No other extension is kept. */
const CORE_DIRECT_EXTENSIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  "3ds": AZAHAR_EXTENSIONS,
  dolphin: DOLPHIN_EXTENSIONS,
};

/** Cartridge extensions to keep for the matching core. Other names go through the disc check. */
const CARTRIDGE_EXTENSION_CORES: Readonly<Record<string, string>> = {
  // mednafen_pce switches to SuperGrafx mode for `.sgx`, and picodrive uses `.32x` for headerless 32X ROMs.
  "32x": "sega32x",
  sgx: "pce",
};

/** genesis_plus_gx reads the console from the file name. It runs a Game Gear game with any other name as a Mega Drive game. */
const gameGearSuffix = (extension: string | undefined): string => (extension === "zip" ? ".zip" : ".gg");

const gameFileSuffix = (fileName: string | undefined, core: string | undefined): string => {
  const extension = (fileName || "")
    .trim()
    .match(/\.([a-z0-9]+)$/i)?.[1]
    ?.toLowerCase();
  if (core === "segaGG") return gameGearSuffix(extension);
  if (!extension) return "";
  const direct = core ? CORE_DIRECT_EXTENSIONS[core] : undefined;
  if (direct) return direct.has(extension) ? `.${extension}` : "";
  const cartridgeCore = CARTRIDGE_EXTENSION_CORES[extension];
  if (cartridgeCore && cartridgeCore === core) return `.${extension}`;
  if (extension === "bin") return core && BIN_DISC_CORES.has(core) ? ".bin" : "";
  return DISC_IMAGE_EXTENSIONS.has(extension) ? `.${extension}` : "";
};

/**
 * Disc image filenames MUST retain their extension for core dispatch.
 * App saves use the payload checksum independently of that filename.
 */
const createEmulatorGameIdentity = ({ checksum, core, fileName }: EmulatorGameIdentityInput) => {
  const normalizedChecksum = checksum.replace(/[^a-f0-9]/gi, "").toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(normalizedChecksum)) {
    throw new Error("The emulator game identity requires a SHA-1 checksum.");
  }
  return {
    checksum: normalizedChecksum,
    gameId: hashString(normalizedChecksum),
    // Every PS2 game shares one memory card, as on the console.
    saveId: core === PS2_CORE ? PS2_MEMORY_CARD_ID : normalizedChecksum,
    gameName: `${normalizedChecksum}${gameFileSuffix(fileName, core)}`,
  };
};

type EmulatorJsControlBinding = { value: number; value2: string; autofire?: boolean };
type EmulatorJsControls = Record<string, Record<string, EmulatorJsControlBinding>>;

/** Convert rom-weaver's normalized controls to EmulatorJS's `defaultControllers` shape. */
const toEmulatorJsControls = (controls: EmulatorControlsMap | undefined): EmulatorJsControls | undefined => {
  if (!controls) return undefined;
  const converted: EmulatorJsControls = {};
  for (const [player, buttons] of Object.entries(controls)) {
    if (!buttons) continue;
    const convertedPlayer: Record<string, EmulatorJsControlBinding> = {};
    for (const [button, binding] of Object.entries(buttons)) {
      if (!binding) continue;
      convertedPlayer[button] = {
        value: binding.keyCode,
        value2: binding.gamepad ?? "",
        ...(binding.autofire === true ? { autofire: true } : {}),
      };
    }
    if (Object.keys(convertedPlayer).length) converted[player] = convertedPlayer;
  }
  return converted;
};

const resolveDefaultOptions = (
  core: string,
  threads: boolean,
  userOptions?: Readonly<Record<string, string>>,
): Record<string, string> => {
  const defaults: Record<string, string> = {
    "save-state-location": "browser",
    ...CORE_DEFAULT_OPTIONS[core],
  };
  if (userOptions) {
    const system = systemForCore(core);
    for (const [name, value] of Object.entries(userOptions)) {
      if (name === "__proto__" || typeof value !== "string") continue;
      if (isAllowedEmulatorOption(name, value, system)) defaults[name] = value;
    }
  }
  defaults.webgl2Enabled = "enabled";
  defaults.ejs_threads = threads ? "enabled" : "disabled";
  return defaults;
};

const resolveHeadlessDefaultOptions = (core: string, threads: boolean): Record<string, string> => ({
  ...CORE_DEFAULT_OPTIONS[core],
  ejs_threads: threads ? "enabled" : "disabled",
  webgl2Enabled: "enabled",
});

const cssValue = (value: string) => value.replace(/[<>]/g, (character) => (character === "<" ? "\\3c " : "\\3e "));

const createPlayerThemeStyle = (options: EmulatorDocumentOptions): string => {
  if (options.headless) return "";
  const rules: string[] = [];
  if (options.colorInk) rules.push(`#game .ejs_start_button{color:${cssValue(options.colorInk)}!important}`);
  if (options.backgroundInk) {
    rules.push(`#game,#game .ejs_loading_text{color:${cssValue(options.backgroundInk)}}`);
  }
  return rules.join("");
};

const createInteractiveSettingsGlobals = (core: string, options: EmulatorDocumentOptions): string => {
  const lines: string[] = [];
  const controls = toEmulatorJsControls(options.defaultControls);
  if (controls) lines.push(`      EJS_defaultControls = ${toScriptJson(controls)};`);
  if (options.controlScheme) lines.push(`      EJS_controlScheme = ${toScriptString(options.controlScheme)};`);
  if (typeof options.volume === "number" && Number.isFinite(options.volume)) {
    lines.push(`      EJS_volume = ${options.volume};`);
  }
  if (options.color) lines.push(`      EJS_color = ${toScriptString(options.color)};`);
  if (options.backgroundColor) lines.push(`      EJS_backgroundColor = ${toScriptString(options.backgroundColor)};`);
  const language = options.language ? mapLocaleToEmulatorJsLanguage(options.language) : undefined;
  if (language) lines.push(`      EJS_language = ${toScriptString(language)};`);
  const aspectIndex = options.aspectRatio ? getEmulatorAspectRatioIndex(options.aspectRatio) : undefined;
  if (aspectIndex !== undefined && core !== PS2_CORE) {
    lines.push(`      EJS_retroarchOpts = { aspect_ratio_index: ${aspectIndex} };`);
  }
  const inherited = toEmulatorJsControls(options.inheritedControls);
  if (inherited) lines.push(`      window.__romWeaverInheritedControls = ${toScriptJson(inherited)};`);
  return lines.length ? `${lines.join("\n")}\n` : "";
};

const DOLPHIN_SYSTEM_DIR = "/home/web_user/retroarch/system/";

/**
 * Systems whose single-threaded core is vendored instead of the threaded one.
 * The threaded yabause build starts 13 pthreads from a 4-worker pool, then its
 * renderer spins on the main thread for layer threads whose workers can only
 * start once that thread yields, so the page hangs.
 */
const SINGLE_THREADED_CORES: ReadonlySet<string> = new Set(["segaSaturn"]);

/**
 * Core options applied by default for one core only. The yabause core emulates
 * a RAM expansion cartridge that some Saturn games need to boot and that a few
 * others run faster with, and it ships with none. The ppsspp core holds a PSP-1000's 32 MB of memory and no more.
 * As a PSP-2000, it gives a homebrew program 64 MB, overwrites its own memory and can crash. A value the user saved
 * in the EmulatorJS settings menu still wins over these defaults.
 */
const CORE_DEFAULT_OPTIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  psp: { ppsspp_psp_model: "psp_1000" },
  segaSaturn: { yabause_addon_cartridge: "4M_ram" },
};

/**
 * EmulatorJS requests a screen wake lock without handling a refusal, which
 * surfaces as an unhandled rejection whenever the browser denies it (headless
 * browsers, battery saver, an unfocused tab). The lock is best-effort, so a
 * denied request resolves to an already-released sentinel instead. The script
 * MUST run before `loader.js`.
 */
const TOLERATE_WAKE_LOCK_DENIAL = `{const w=navigator.wakeLock,r=w?.request?.bind(w);if(r)w.request=t=>Promise.resolve().then(()=>r(t)).catch(()=>({released:!0,type:t,addEventListener(){},removeEventListener(){},release:()=>Promise.resolve()}))}`;

/**
 * Fix three EmulatorJS behaviors before `loader.js` runs. The nightly loads as
 * a module and never sets `window.EmulatorJS`. These hook the finished player
 * on `window.EJS_emulator` instead.
 *
 * Its constructor asks `cdn.emulatorjs.org` for the latest version on `localhost` or `127.0.0.1`.
 * This app promises never to make a third-party request.
 * No config flag stops it, and it runs before the player exists. So `fetch` answers that address itself.
 *
 * Building the disc menu selects the disc that is already in the drive.
 *
 * Default core options reach the core's option file only once a game has saved settings.
 * Yabause reads its add-on cartridge from that file on load.
 * So a first launch MUST get the defaults before the core starts.
 */
const createPrepareEmulatorJs = (colorInk: string) => `
      (() => {
        const nativeFetch = window.fetch;
        window.fetch = function (input) {
          const url = String((input && input.url) || input);
          return /^https:\\/\\/cdn\\.emulatorjs\\.org\\/.*version\\.json/.test(url)
            ? Promise.resolve({ ok: false })
            : nativeFetch.apply(window, arguments);
        };
        const skippedCoreSettings = new Set(${toScriptJson([...EMULATOR_UI_OPTION_KEYS])});
        const isCoreSetting = (line) => {
          const separator = line.indexOf(' = ');
          if (separator < 0) return false;
          const name = line.slice(0, separator);
          const value = line.slice(separator + 3).trim();
          if (skippedCoreSettings.has(name) || name.startsWith('controller-port-device-p')) return false;
          return value !== '' && value !== '""';
        };
        let emulator;
        Object.defineProperty(window, 'EJS_emulator', {
          configurable: true,
          get: () => emulator,
          set: (value) => {
            emulator = value;
            if (value && typeof value.menuOptionChanged === 'function') {
              const changeOption = value.menuOptionChanged;
              value.menuOptionChanged = function (option, selected) {
                if (option === 'disk' && this.gameManager && Number(selected) === this.gameManager.getCurrentDisk()) return;
                return changeOption.apply(this, arguments);
              };
            }
            if (value && typeof value.getCoreSettings === 'function') {
              const readCoreSettings = value.getCoreSettings;
              value.getCoreSettings = function () {
                const settings = readCoreSettings.apply(this, arguments);
                const defaults = this.config && this.config.defaultOptions;
                const text = settings || (defaults
                  ? Object.keys(defaults)
                    .map((key) => key + ' = ' + (isNaN(defaults[key]) ? '"' + defaults[key] + '"' : defaults[key]) + '\\n')
                    .join('')
                  : '');
                const kept = [];
                for (const line of text.split('\\n')) {
                  if (isCoreSetting(line)) kept.push(line);
                }
                return kept.length ? kept.join('\\n') + '\\n' : '';
              };
            }
            // EmulatorJS asks for a tap until it sees a running OpenAL source. Its prompt can stay over a game that already
            // plays, and its button does nothing. This one shows only while the audio context is suspended.
            if (value && typeof value.checkStarted === 'function') value.checkStarted = askForAudioTap;
          },
        });
        function askForAudioTap() {
          const tapColor = ${toScriptString(colorInk)};
          const audio = () => {
            const al = this.Module && this.Module.AL;
            return al && al.currentCtx && al.currentCtx.audioCtx;
          };
          const suspended = () => {
            const context = audio();
            return !!context && context.state === 'suspended';
          };
          if (!suspended()) return;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = (this.frontend || this).localization('Click to resume Emulator');
          button.style.cssText = 'position:absolute;inset:0;margin:auto;width:70%;height:64px;z-index:10000;' +
            'border:0;border-radius:8px;background:rgba(var(--ejs-primary-color), 1);color:' + tapColor + ';font:600 18px sans-serif';
          button.addEventListener('click', () => {
            const context = audio();
            if (context) context.resume().catch((error) => console.warn('Could not resume the emulator audio', error));
          });
          document.body.appendChild(button);
          const timer = setInterval(() => {
            if (suspended()) return;
            clearInterval(timer);
            button.remove();
          }, 100);
        }
      })();`;

/** Like [createEmulatorHook], but `body` runs only for a player with `downloadFile`, which it gets as `download`. */
const createDownloadFileHook = (body: string) =>
  createEmulatorHook(`            const download = value && value.downloadFile;
            if (typeof download !== 'function') return;
${body}`);

/** The game URL ends in a `#` part that carries the file name; the Blob is stored under the URL without it. */
const FIND_GAME_BLOB =
  "(window.parent !== window ? window.parent.__romWeaverEmulatorGames : null)?.get(String(window.EJS_gameUrl).split('#')[0])";

/** Answer EmulatorJS's request for the game with `bufferExpression`, a promise of an ArrayBuffer. */
const createGameFetchScript = (bufferExpression: string) => `const nativeFetch = window.fetch;
        window.fetch = function (input) {
          if (input !== window.EJS_gameUrl) return nativeFetch.apply(this, arguments);
          return Promise.resolve({ arrayBuffer: () => ${bufferExpression} });
        };`;

/**
 * `hookGameFile` replaces EmulatorJS's read of the game URL and its write of that game to its file system.
 * A script that uses it MUST run after `EJS_gameUrl` is set and before `loader.js`.
 */
const HOOK_GAME_FILE = `
        const games = window.parent !== window ? window.parent.__romWeaverEmulatorGames : null;
        const game = games ? games.get(String(window.EJS_gameUrl).split('#')[0]) : null;
        const hookGameFile = (fetchBuffer, writeGame) => {
          const fetched = new WeakSet();
          ${createGameFetchScript(`fetchBuffer().then((buffer) => {
            fetched.add(buffer);
            return buffer;
          })`)}
          ${createEmulatorHook(`
              if (!value || typeof value.on !== 'function') return;
              value.on('saveDatabaseLoaded', (FS) => {
                const writeFile = FS.writeFile;
                FS.writeFile = (path, data, options) =>
                  data && fetched.has(data.buffer)
                    ? writeGame(FS, writeFile, path, data, options)
                    : writeFile.call(FS, path, data, options);
              });
          `)}
        };`;

/**
 * Hand EmulatorJS the game from the app's Blob in one read and let its file
 * system keep that buffer. Left alone, EmulatorJS reads the `blob:` game URL
 * with `fetch().arrayBuffer()`, which WebKit holds twice while reading, and
 * then copies the bytes into MEMFS. For a 464 MB disc that is about 1.4 GB at
 * once, past what iOS lets one tab use, so the tab crashes.
 */
const OWN_GAME_BUFFER = `
      (() => {${HOOK_GAME_FILE}
        if (!game) return;
        hookGameFile(
          () => game.arrayBuffer(),
          (FS, writeFile, path, data, options) => writeFile.call(FS, path, data, { ...options, canOwn: true }),
        );
      })();`;

/**
 * The core's reads pull 1 MiB pieces from the app's Blob, so no disc is held in memory whole.
 * The file system reads on the main thread, where only a synchronous `blob:` request can read a Blob.
 */
const READ_GAME_ON_DEMAND = `
      (() => {${HOOK_GAME_FILE}
        if (!game) return;
        const PIECE_BYTES = 1048576;
        const MAX_KEPT_PIECES = 16;
        const pieces = new Map();
        const readPiece = (index) => {
          const size = Math.min(PIECE_BYTES, game.size - index * PIECE_BYTES);
          // The leading space keeps the browser from stripping a byte order mark.
          const url = URL.createObjectURL(new Blob([' ', game.slice(index * PIECE_BYTES, index * PIECE_BYTES + size)]));
          try {
            const request = new XMLHttpRequest();
            request.open('GET', url, false);
            // A synchronous request returns only text; this charset keeps each byte in a character's low 8 bits.
            request.overrideMimeType('text/plain; charset=x-user-defined');
            request.send();
            const text = request.responseText;
            if (text.length !== size + 1) {
              throw new Error('Read ' + (text.length - 1) + ' of ' + size + ' bytes of game piece ' + index + '.');
            }
            const piece = new Uint8Array(size);
            for (let offset = 0; offset < size; offset += 1) piece[offset] = text.charCodeAt(offset + 1) & 0xff;
            return piece;
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        const keptPiece = (index) => {
          const piece = pieces.get(index) || readPiece(index);
          pieces.delete(index);
          pieces.set(index, piece);
          if (pieces.size > MAX_KEPT_PIECES) pieces.delete(pieces.keys().next().value);
          return piece;
        };
        const copyGameBytes = (target, targetOffset, length, position) => {
          const end = Math.min(position + length, game.size);
          for (let cursor = position; cursor < end; ) {
            const index = Math.floor(cursor / PIECE_BYTES);
            const start = cursor - index * PIECE_BYTES;
            const bytes = keptPiece(index).subarray(start, start + end - cursor);
            target.set(bytes, targetOffset + cursor - position);
            cursor += bytes.length;
          }
          return Math.max(0, end - position);
        };
        const EIO = 29;
        hookGameFile(
          () => Promise.resolve(new ArrayBuffer(1)),
          (FS, writeFile, path) => {
            writeFile.call(FS, path, new Uint8Array(0));
            const node = FS.lookupPath(path).node;
            node.usedBytes = game.size;
            // The file system reports only an ErrnoError as a failed read. Any other error can leave a core thread waiting.
            const read = (stream, target, targetOffset, length, position) => {
              try {
                return copyGameBytes(target, targetOffset, length, position);
              } catch (error) {
                console.error('Could not read the game file.', error);
                throw new FS.ErrnoError(EIO);
              }
            };
            node.stream_ops = { ...node.stream_ops, read };
          },
        );
      })();`;

/**
 * These cores open the disc by path and read only the sectors they need. Dolphin reads
 * GameCube discs and RVZ/WIA/GCZ/CISO containers the same way; a 1.4 GB disc held whole crashes iOS.
 * PPSSPP, the PSP core, is left out because it reads the whole image anyway.
 */
const ON_DEMAND_CORES: ReadonlySet<string> = new Set(["dolphin", "psx", "segaSaturn"]);

/** A 3DS game has no disc extension. A `.zip` keeps the single buffer because it is unpacked from it whole. */
const gameFileScript = (gameName: string, core: string) =>
  core === "3ds" || (ON_DEMAND_CORES.has(core) && /\.(?!zip$)[a-z0-9]+$/.test(gameName))
    ? READ_GAME_ON_DEMAND
    : OWN_GAME_BUFFER;

/**
 * Azahar keeps drawing black frames after a failed load.
 * It says why only in RetroArch's log, which EmulatorJS prints only in debug mode.
 * Debug goes on as the core starts: EmulatorJS reads it live and adds RetroArch's `-v` in `startGame`.
 * RetroArch's per-frame screen-size line is dropped.
 * The core's first load error is kept on `window.__romWeaverCoreError` and sent to the page.
 * The loader imports EmulatorJS as a module, so the player on `window.EJS_emulator` is the only hook.
 * The script MUST run before `loader.js` and the game file script, which chains to this setter.
 *
 * The core's "[azahar-perf]" speed lines repeat on the parent page's console. The app log records that console.
 */
const createReportCoreErrors = (gameId: string) => `
      (() => {
        const failure = /(Failed to obtain loader.*|Failed to load ROM.*|The game that you are trying to load must be decrypted.*|Error while loading ROM.*|The ROM format is not supported.*|GBA Virtual Console titles are not supported.*|CPUCore not initialized.*|Failed to determine system mode.*|Failed to set HW renderer.*)/;
        // The core goes on after these, unless the game's frames stop too.
        const survivable = /Azahar was unable to locate a 3DS system archive|Fatal Error encountered/;
        const noise = /Could not get screen dimensions/;
        const log = console.log;
        console.log = function () {
          const line = Array.prototype.map.call(arguments, String).join(' ');
          if (noise.test(line)) return;
          if (line.startsWith('[azahar-perf]')) {
            try {
              window.parent.console.debug(line);
            } catch {}
          }
          if (survivable.test(line) && window.__romWeaverCheckCrash) window.__romWeaverCheckCrash();
          const found = !window.__romWeaverCoreError && line.match(failure);
          if (found) {
            window.__romWeaverCoreError = found[1].trim();
            window.parent.postMessage({ source: 'rom-weaver-emulator', kind: 'core-error', gameId: ${toScriptString(gameId)}, message: window.__romWeaverCoreError }, '*');
            // The core's log keeps this line only after this call.
            setTimeout(() => {
              if (window.__romWeaverReportCoreProblems) window.__romWeaverReportCoreProblems();
            }, 0);
          }
          return log.apply(this, arguments);
        };
        ${createEmulatorHook(`
            if (!value || typeof value.startGame !== 'function') return;
            const startGame = value.startGame;
            value.startGame = function () {
              this.debug = true;
              return startGame.apply(this, arguments);
            };
        `)}
      })();`;

const coreErrorsScript = (gameName: string, options: EmulatorDocumentOptions) => `
    <script>${createReportCoreErrors(options.saveId || gameName)}</script>`;

/** Caps the lines one player adds to the app log, by count and length. */
const FORWARDED_LINES = 200;
const FORWARDED_LINE_CHARS = 4000;

/**
 * Copies the frame's problems to the page's console, which the app log reads.
 * It MUST run first, before other scripts throw or wrap the console.
 */
const FORWARD_PLAYER_ERRORS = `
      (() => {
        const counts = new Map();
        const countedLine = ${COUNTED_LINE};
        let full = false;
        const withoutBytes = (_key, value) =>
          value && typeof value.byteLength === 'number' ? '[' + value.byteLength + ' bytes]' : value;
        const describe = (value) => {
          if (typeof value === 'string') return value;
          if (!value || typeof value.message !== 'string') return String(JSON.stringify(value, withoutBytes));
          // Chrome's stack starts with the message. Safari and Firefox leave it out.
          const stack = value.stack || '';
          if (stack && stack.includes(value.message)) return stack;
          // Not String(value): an ErrorEvent or a plain object gives "[object ...]".
          const heading = [value.name, value.message].filter(Boolean).join(': ');
          return (heading + '\\n' + stack).trim();
        };
        const describeReadable = (value) => {
          try {
            return describe(value);
          } catch {
            return '[unreadable]';
          }
        };
        const send = (level, values) => {
          // A failure to report MUST NOT stop the player.
          try {
            const page = window.parent;
            const line = values.map(describeReadable).join(' ').split(page.location.origin).join('').slice(0, ${FORWARDED_LINE_CHARS});
            const count = (counts.get(line) || 0) + 1;
            if (count === 1 && counts.size >= ${FORWARDED_LINES}) {
              if (!full) page.console.warn('[emulator] The player reported more problems. The log leaves them out.');
              full = true;
              return;
            }
            counts.set(line, count);
            const counted = countedLine(line, count);
            if (counted) page.console[level]('[emulator] ' + counted);
          } catch {}
        };
        for (const level of ['warn', 'error']) {
          const print = console[level];
          console[level] = function (...values) {
            print.apply(console, values);
            send(level, values);
          };
        }
        window.addEventListener('error', (event) => send('error', ['Uncaught', event.error || event.message]));
        window.addEventListener('unhandledrejection', (event) => send('error', ['Unhandled rejection:', event.reason]));
      })();`;

/** A slow connection MUST NOT end a load. Past this limit, the page only says that it takes long. */
const PLAYER_LOAD_SLOW_SECONDS = 120;

/**
 * Until `loader.js` has put a player on `window.EJS_emulator`, the frame is black. EmulatorJS reports a file it
 * could not load only on the console. This tells the page about that. It also reports a load in which no file has
 * arrived for a long time. The player status script reports later failures. This script MUST run before `loader.js`.
 */
const createReportPlayerLoad = (gameId: string) => `
      (() => {
        const report = (kind) =>
          window.parent.postMessage({ source: 'rom-weaver-emulator', kind, gameId: ${toScriptString(gameId)} }, '*');
        let failed = false;
        const fail = () => {
          if (failed || window.EJS_emulator) return;
          failed = true;
          report('player-load-failed');
        };
        const logError = console.error;
        console.error = function () {
          if (/^EmulatorJS failed to load/.test(arguments[0])) fail();
          return logError.apply(this, arguments);
        };
        // A script that did not arrive is the event's target. One that could not run is its file name.
        window.addEventListener('error', (event) => {
          if (/\\/loader\\.js$/.test((event.target && event.target.src) || event.filename || '')) fail();
        }, true);
        // An error after the first download, or while building EmulatorJS, is a rejection.
        // A loader kept from an older version of the app ends that way.
        window.addEventListener('unhandledrejection', ({ reason }) => {
          if (/\\/(loader|emulator(\\.min)?)\\.js/.test((reason && reason.stack) || '')) fail();
        });
        let files = 0;
        let idleSeconds = 0;
        let slow = false;
        // Counted in ticks, so time that the device slept does not count.
        const timer = setInterval(() => {
          if (failed || window.EJS_emulator) {
            clearInterval(timer);
            if (slow && !failed) report('player-loaded');
            return;
          }
          const arrived = performance.getEntriesByType('resource').length;
          idleSeconds = arrived === files ? idleSeconds + 1 : 0;
          files = arrived;
          if (slow || idleSeconds < ${PLAYER_LOAD_SLOW_SECONDS}) return;
          slow = true;
          report('player-load-slow');
        }, 1000);
      })();`;

/**
 * EmulatorJS builds its bar buttons from an icon plus a text span that its
 * stylesheet hides for some of them (mute/unmute), which leaves a button with
 * no accessible name. The bar is the core's own markup, so the wrapper names
 * each button from its own text as the bar is built.
 */
const LABEL_MENU_BUTTONS = `
      (() => {
        const label = () => {
          for (const button of document.querySelectorAll('.ejs_menu_button')) {
            if (button.hasAttribute('aria-label')) continue;
            const text = (button.textContent || '').trim() || button.getAttribute('title');
            if (text) button.setAttribute('aria-label', text);
          }
        };
        new MutationObserver(label).observe(document.documentElement, { childList: true, subtree: true });
        label();
      })();`;

/**
 * Name the controls menu's rows from the enclosing script's `buttonNames`, keyed by RetroArch button number. Also let
 * a core built for EmulatorJS 4.2.3 save states. EmulatorJS builds the menu in its constructor. So the rows are
 * renamed once the loader sets `window.EJS_emulator`.
 */
const HOOK_PLAYER = `${LOCATE_CORE_STATE_SCRIPT}
        // The core is built for EmulatorJS 4.2.3, which read a state through save_state_info. Newer versions call this
        // function on the core instead.
        const addStateSaving = (module) => {
          if (typeof module.EmulatorJSGetState === "function") return;
          const saveStateInfo = module.cwrap("save_state_info", "string", []);
          module.EmulatorJSGetState = () => {
            const { start, end } = locateCoreState(saveStateInfo());
            return module.HEAPU8.slice(start, end);
          };
        };
        const nameControls = (frontend) => {
          for (const row of frontend.controlMenu.querySelectorAll(".ejs_control_bar[data-id]")) {
            const name = buttonNames[row.getAttribute("data-id")];
            if (!name) continue;
            const previousLabel = row.getAttribute("data-label");
            const label = frontend.localization(name);
            row.setAttribute("data-label", label);
            row.querySelector("label").innerText = label + ":";
            // EmulatorJS's own listener fills the "press a key" popup with the old label first.
            row.addEventListener("mousedown", () => {
              const popup = frontend.controlPopup;
              popup.innerText = popup.innerText.replace("[ " + previousLabel + " ]", "[ " + label + " ]");
            });
          }
        };
        ${createEmulatorHook(`
            // The PS2 core reads the player's parts from where EmulatorJS 4.2.3 kept them.
            if (value && value.frontend && !value.elements) value.elements = value.frontend.elements;
            if (value && value.frontend && value.frontend.controlMenu) nameControls(value.frontend);
            if (value && typeof value.on === "function") value.on("saveDatabaseLoaded", () => addStateSaving(value.gameManager.Module));
        `)}`;

/** Names each controls-menu row after the button the PlayStation 2 core reads it as. */
const PS2_CONTROLS = `
      (() => {
        // Keyed by RetroArch button number, since the row labels may be translated.
        const buttonNames = { 0: "CROSS", 1: "SQUARE", 8: "CIRCLE", 9: "TRIANGLE", 10: "L1", 11: "R1" };
${HOOK_PLAYER}
      })();`;

/**
 * The PS2 core reads the disc from the app's Blob in pieces, so EmulatorJS gets a small placeholder instead of the
 * whole game. A DVD held in memory would crash the tab.
 *
 * The core's "[tabstationtoo-perf]" speed lines repeat on the parent page's console. The app log records that console.
 */
const createPs2DiscScript = (waitForCard: boolean) => `
      (() => {
        const log = console.log;
        console.log = function (...args) {
          log.apply(console, args);
          if (typeof args[0] !== "string" || !args[0].startsWith("[tabstationtoo-perf]")) return;
          try {
            window.parent.console.debug(args[0]);
          } catch {}
        };
        const disc = ${FIND_GAME_BLOB};
        window.EJS_tabStationToo = { logLevel: window.__romWeaverPs2LogLevel, waitForCard: ${waitForCard} };
        if (!disc) return;
        window.EJS_tabStationToo.disc = disc;
        ${createGameFetchScript("Promise.resolve(new ArrayBuffer(4))")}
      })();`;

const createEmulatorAudioContextBridgeScript = (gameName: string) => `
      (() => {
        const bridge = window.parent !== window ? window.parent.__romWeaverEmulatorAudio : null;
        const NativeAudioContext = window.AudioContext || window.webkitAudioContext;
        if (!bridge || !NativeAudioContext) return;
${KEEP_LENT_CONTEXT_OPEN}
        // The player suspends these while the game is hidden. Not every core exposes its context.
        const contexts = new Set();
        window.__romWeaverAudioContexts = contexts;
        const remember = (context) => {
          contexts.add(context);
          return context;
        };
        function RomWeaverAudioContext(options) {
          const prepared = bridge.takePrepared(${toScriptString(gameName)}, options);
          if (prepared) return remember(keepOpen(prepared));
          return remember(arguments.length ? new NativeAudioContext(options) : new NativeAudioContext());
        }
        RomWeaverAudioContext.prototype = NativeAudioContext.prototype;
        Object.setPrototypeOf(RomWeaverAudioContext, NativeAudioContext);
        window.AudioContext = RomWeaverAudioContext;
        window.webkitAudioContext = RomWeaverAudioContext;
        // The core creates its audio only after it downloads, which can be long after the start-button tap.
        // So the page creates the context during the tap, and the core takes it later.
        document.addEventListener("click", (event) => {
          const target = event.target;
          if (target && typeof target.closest === "function" && target.closest(".ejs_start_button")) {
            bridge.prepare(${toScriptString(gameName)});
          }
        }, true);
      })();`;

/** A resumed state is on screen after the core's frame number rises this many times. */
const RESUMED_FRAME_ADVANCES = 2;
/** How often a Resume loads a state that the core drops. */
const MAX_RESUME_LOADS = 4;
const MAX_CHECKED_STATE_BYTES = 32 * 1024 * 1024;
/** Counters and timers match a state by chance. Fewer bytes than this do not show whether the game loaded it. */
const MIN_TELLING_BYTES = 32;
const CORE_POLL_MS = 100;
const SAVE_PATH_WAIT_MS = 10_000;
const CORE_START_WAIT_MS = 60_000;

type BridgeScriptOptions = {
  cheats?: readonly EmulatorCheatEntry[];
  core: string;
  gameLabel: string;
  muted?: boolean;
  saveId: string;
  wii?: boolean;
};

/** EmulatorJS cores that need their save in the save folder before `retro_load_game`, by core id. */
const PRE_BOOT_SAVES: Readonly<Record<string, { folder: string; extension: string }>> = {
  mednafen_ngp: { extension: ".flash", folder: "Beetle NeoPop" },
  picodrive: { extension: ".srm", folder: "PicoDrive" },
};

/** The smsplus core ignores every state until it has given one. It reports no error. */
const beforeStateLoad = (core: string) =>
  core === "segaMS"
    ? `
          manager.getState();`
    : "";

/** Systems whose EmulatorJS core list can select a core in `PRE_BOOT_SAVES`. */
const PRE_BOOT_SAVE_SYSTEMS: ReadonlySet<string> = new Set(["ngp", "sega32x", "segaMD", "segaMS"]);

const createPreBootSaveScript = (gameName: string, isNgp: boolean) => `
        const stagePreBootSave = (FS, self, bytes, preBoot) => {
          try {
            const fileBase = String(self.fileName || ${toScriptString(gameName)}).split("/").pop().replace(/\\.[^.]+$/, "");
            const preBootPath = "/data/saves/" + preBoot.folder + "/" + fileBase + preBoot.extension;
            const parts = preBootPath.split("/");
            let directory = "";
            for (let index = 0; index < parts.length - 1; index += 1) {
              if (!parts[index]) continue;
              directory += "/" + parts[index];
              if (!FS.analyzePath(directory).exists) FS.mkdir(directory);
            }
            if (FS.analyzePath(preBootPath).exists) FS.unlink(preBootPath);
            if (bytes) FS.writeFile(preBootPath, bytes);
            return true;
          } catch (error) {
            console.error("Could not stage the save before starting", error);
            return false;
          }
        };
        if (window.parent !== window) {
          ${createEmulatorHook(`
              if (!value || typeof value.startGame !== "function") return;
              const startGame = value.startGame;
              value.startGame = function () {
                const self = this;
                const args = arguments;
                const selectedCore = self && typeof self.getCore === "function" ? self.getCore() : null;
                const preBoot = preBootSaves[selectedCore];
                if (!preBoot) {
                  startGame.apply(self, args);
                  return;
                }
                let started = false;
                const launch = (bytes, preview, failed) => {
                  if (started) return;
                  started = true;
                  const FS = self.gameManager && self.gameManager.FS;
                  const staged = FS ? stagePreBootSave(FS, self, bytes, preBoot) : !bytes;
                  preBootSave = {
                    bytes: staged ? bytes : null,
                    failed: failed || (Boolean(bytes) && !staged),
                    preview,
                  };
                  startGame.apply(self, args);
                };
                onPreBootSram = (bytes, preview) => {
                  onPreBootSram = null;
                  const valid = bytes && (${isNgp ? "isNgpFlashSave(bytes)" : "true"});
                  launch(valid ? bytes : null, preview, Boolean(bytes && !valid));
                };
                request("request-load-sram");
              };
          `)}
        }`;

const createEmulatorBridgeScript = (
  gameName: string,
  { cheats, core, gameLabel, muted, saveId, wii }: BridgeScriptOptions,
) => {
  const isNgp = core === "ngp";
  const preBootScript = PRE_BOOT_SAVE_SYSTEMS.has(core) ? createPreBootSaveScript(gameName, isNgp) : "";
  return `
      (() => {
        const source = "rom-weaver-emulator";
        const gameId = ${toScriptString(saveId)};
        const gameName = gameId;
        const gameLabel = ${toScriptString(gameLabel)};
        const toBytes = (value) => {
          if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
          if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
          return null;
        };
        const saveMessage = (kind, data) => {
          const bytes = toBytes(data);
          return bytes && { source, kind, gameId, gameName, gameLabel, data: bytes };
        };
        const send = (kind, data) => {
          const message = saveMessage(kind, data);
          if (message) window.parent.postMessage(message, "*");
        };
        const keepsSaveList = ${coreKeepsSaveList(core)};
        const historyField = keepsSaveList ? { history: true } : {};
        const request = (kind) => {
          const extra = kind === "request-load-sram" ? historyField : {};
          window.parent.postMessage({ source, kind, gameId, gameName, ...extra }, "*");
        };${isNgp ? NGP_FLASH_SCRIPT : ""}
        const readLiveFlash = ${isNgp ? `(manager) => { try { return extractNgpFlash(manager.getState()); } catch { return null; } }` : "null"};
${SAVE_CHECK_SCRIPT}
        // A GameCube game saves to a memory card in save memory, which lists no recent saves to settle one into.
        const saveCheck = keepsSaveList || ${core === "dolphin" && !wii}
          ? createSaveCheck(
              () => window.EJS_emulator.gameManager,
              keepsSaveList ? (bytes) => send("settle-sram", bytes) : () => {},
              readLiveFlash ? { read: readLiveFlash, post: (bytes) => onSram(bytes) } : null,
              "rom-weaver-untouched-save:" + gameId,
            )
          : null;
        const preBootSaves = ${JSON.stringify(PRE_BOOT_SAVES)};
        let preBootSave = null;
        let onPreBootSram = null;${preBootScript}
        EJS_onSaveState = (payload) => send("save-state", payload && payload.state);
        EJS_onLoadState = () => request("request-load-state");
        EJS_onSaveSave = (payload) => {
          if (saveLoaded) send("save-sram", payload && payload.save);
        };
        EJS_onLoadSave = () => request("request-load-sram");
        // Only the player that a file load opens is timed, so this takes the start time away from later players.
        let startupT0;
        try {
          startupT0 = window.parent.__romWeaverStartupT0;
          delete window.parent.__romWeaverStartupT0;
        } catch {}
        const startupMark = (phase) => {
          try {
            const elapsed = typeof startupT0 === "number" ? Math.round(window.parent.performance.now() - startupT0) : null;
            if (elapsed !== null) window.parent.console.debug("[emulator-startup] core=" + ${toScriptString(core)} + " phase=" + phase + " elapsedMs=" + elapsed);
          } catch {}
        };
        startupMark("iframe-init");
        EJS_ready = () => {
          startupMark("ejs-ready");
          const bridge = window.parent !== window ? window.parent.__romWeaverEmulatorAudio : null;
          if (!bridge || !bridge.hasPrepared(${toScriptString(gameName)})) return;
          const button = document.querySelector('.ejs_start_button');
          if (button && typeof button.click === "function") button.click();
        };
${TAKE_CORE_STATE_SCRIPT}
        // Asks until the core is ready, or until the game has run for limitMs. Paused time does not count.
        const waitForCore = async (isReady, limitMs) => {
          let ranMs = 0;
          while (!isReady()) {
            if (ranMs >= limitMs) return false;
            await new Promise((resolve) => setTimeout(resolve, ${CORE_POLL_MS}));
            if (!window.EJS_emulator.paused) ranMs += ${CORE_POLL_MS};
          }
          return true;
        };
        window.__romWeaverGameStarted = false;
        EJS_onGameStart = () => {
          window.__romWeaverGameStarted = true;
          startupMark("game-start");
          request("game-started");
          const emulator = window.EJS_emulator;
          if (emulator && saveCheck) saveCheck.started();
          if (emulator && typeof emulator.on === "function") emulator.on("saveSaveFiles", (data) => onSram(data));
          // The core opens its menu bar as part of starting and leaves it up for
          // three seconds. Closing it here means the game is the first thing on
          // screen; the menu button still opens it on demand.
          if (emulator && emulator.frontend) emulator.frontend.menu.close();
          if (emulator && window.__romWeaverStartControls) window.__romWeaverStartControls(emulator);
          // The dolphin core names its save file only once it has run a little. A save sent sooner cannot be written.
          const requestSave = async () => {
            const manager = emulator && emulator.gameManager;
            if (${core === "dolphin"} && manager) await waitForCore(() => manager.getSaveFilePath(), ${SAVE_PATH_WAIT_MS});
            request("request-load-sram");
          };
          if (preBootSave) {
            isPreview = preBootSave.preview;
            if (preBootSave.failed) {
              request("sram-load-failed");
            } else {
              saveLoaded = true;
              if (saveCheck) saveCheck.loaded(preBootSave.bytes);
              if (preBootSave.bytes) request("sram-loaded");
            }
          } else {
            requestSave();
          }
          if (emulator && emulator.gameManager && typeof emulator.gameManager.getFrameNum === "function") {
            const waitFrame = setInterval(() => {
              if (emulator.gameManager.getFrameNum() <= 0) return;
              clearInterval(waitFrame);
              startupMark("first-frame");
            }, 50);
          }
          if (window.__romWeaverViewHidden) pauseWhileHidden(emulator);
        };
        // Until the core holds the stored save, its blank memory MUST NOT replace that save.
        let saveLoaded = false;
        // Set while a write MUST reach the page even with unchanged bytes.
        let writingAlways = false;
        const postSram = (data) => {
          const message = saveLoaded && saveMessage("save-sram", data);
          if (!message) return;
          const extra = saveCheck ? saveCheck.accept(message.data, writingAlways) : {};
          if (extra) window.parent.postMessage({ ...message, ...historyField, ...extra }, "*");
        };
        let onSram = postSram;
        const finalMessage = (data) => {
          const message = saveMessage("save-sram", data);
          const extra = message && (saveCheck ? saveCheck.acceptFinal(message.data) : {});
          return extra ? { ...message, ...historyField, ...extra } : null;
        };
        const flushSram = (manager) => {
          if (readLiveFlash) {
            const flash = readLiveFlash(manager);
            if (flash) onSram(flash);
            return;
          }
          manager.saveSaveFiles();
        };
        // A direct call, because a message sent during player removal would never arrive.
        window.__romWeaverTakeSave = () => {
          if (!saveLoaded) return null;
          let message = null;
          onSram = (data) => {
            message = finalMessage(data);
          };
          try {
            flushSram(window.EJS_emulator.gameManager);
          } finally {
            onSram = postSram;
          }
          return message;
        };
        let isPreview = false;
        let resuming = false;
        // The page said that a place to return to follows the save.
        let awaitsPlace = false;
        let unpacking = 0;
        // A state taken now would hold a preview or a blank game. During a Resume or a load, it would hold the wrong place.
        window.__romWeaverCanStop = () =>
          saveLoaded && !awaitsPlace && !resuming && !unpacking && !isPreview && !window.__romWeaverSavePreview;
        // Stop keeps a GameCube or Wii state compressed with gzip, which ends with the unpacked length.
        const isPacked = (bytes) =>
          ${core === "dolphin"} && bytes.length > 4 && bytes[0] === 0x1f && bytes[1] === 0x8b;
        const unpack = async (bytes) => {
          const length = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4).getUint32(0, true);
          const data = new Uint8Array(length);
          const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
          let at = 0;
          for (let part = await reader.read(); !part.done; part = await reader.read()) {
            data.set(part.value, at);
            at += part.value.length;
          }
          return data;
        };
        // The dolphin core refuses a load while it is still starting, and says nothing the page can hear. It gives a
        // state from the moment it takes one, so ask until it does.
        const loadDolphinState = async (bytes) => {
          const data = isPacked(bytes) ? await unpack(bytes) : bytes;
          const manager = window.EJS_emulator.gameManager;
          if (!(await waitForCore(() => takeCoreState(manager.Module), ${CORE_START_WAIT_MS}))) {
            throw new Error("The core did not start");
          }
          const remove = () => {
            if (manager.FS.analyzePath("/game.state").exists) manager.FS.unlink("/game.state");
          };
          // What gameManager.loadState does, but the file takes these bytes, not a second copy of 150 MB.
          remove();
          manager.FS.writeFile("/game.state", data, { canOwn: true });
          manager.clearEJSResetTimer();
          manager.functions.loadState("game.state", 0);
          setTimeout(remove, 5000);
          if (saveCheck) saveCheck.stateLoaded();
        };
        const loadOwnState = async (bytes) => {
          const ownStates = window.__romWeaverOwnStates;
          if (!(await waitForCore(ownStates.isRunning, ${CORE_START_WAIT_MS}))) throw new Error("The core did not start");
          await ownStates.load(bytes);
        };
        const loadLater = async (load, bytes) => {
          unpacking += 1;
          try {
            await load(bytes);
          } finally {
            unpacking -= 1;
          }
        };
        const loadState = (bytes) => {
          if (window.__romWeaverOwnStates) return loadLater(loadOwnState, bytes);
          if (${core === "dolphin"}) return loadLater(loadDolphinState, bytes);
          const manager = window.EJS_emulator.gameManager;${beforeStateLoad(core)}
          manager.loadState(bytes);
          if (saveCheck) saveCheck.stateLoaded();
          return undefined;
        };
        // The state on screen now, to compare with \`place\`. Some cores give none, and a large one is not worth a copy.
        const copyState = (manager, place) => {
          if (isPacked(place) || place.length > ${MAX_CHECKED_STATE_BYTES}) return undefined;
          try {
            const state = new Uint8Array(manager.getState());
            return state.length === place.length ? state : undefined;
          } catch {
            return undefined;
          }
        };
        // Whether the game left \`before\` for \`place\`. The bytes that both share tell nothing. It gives undefined when the
        // others are too few to tell, as in a game that does almost nothing.
        const hasGoneTo = (place, before, now) => {
          let gone = 0;
          let telling = 0;
          for (let index = 0; index < place.length; index += 1) {
            if (place[index] === before[index]) continue;
            if (now[index] !== place[index] && now[index] !== before[index]) continue;
            telling += 1;
            gone += now[index] === place[index] ? 1 : -1;
          }
          return telling < ${MIN_TELLING_BYTES} ? undefined : gone >= 0;
        };
        const whenFramesAdvance = (manager, run) => {
          let frame = manager.getFrameNum();
          let advances = 0;
          const timer = setInterval(() => {
            const next = manager.getFrameNum();
            if (next > frame) advances += 1;
            frame = next;
            if (advances < ${RESUMED_FRAME_ADVANCES}) return;
            clearInterval(timer);
            run();
          }, 100);
        };
        // A core can ignore a state and say nothing about it, as smsplus does until it has given one. So this compares
        // the game with the place once frames advance, and loads the place again when the game did not go there.
        const resume = (bytes) => {
          awaitsPlace = false;
          const failed = (error) => {
            console.error("Could not resume the game", error);
            resuming = false;
            request("resume-failed");
          };
          if (!bytes) {
            failed("The stored place could not be read");
            return;
          }
          if (!saveLoaded) {
            failed("The save did not load");
            return;
          }
          const manager = window.EJS_emulator.gameManager;
          let loads = 0;
          const check = (before) => {
            const now = copyState(manager, bytes);
            // A core that gave no state before its first frame gives one for the next load.
            const isThere = now && (before ? hasGoneTo(bytes, before, now) : false);
            // The place can also be still on its way. Loading it again only takes the game back a few frames.
            if (now && !isThere && loads < ${MAX_RESUME_LOADS}) {
              load();
              return;
            }
            if (isThere === false) {
              failed("The core did not load the state");
              return;
            }
            resuming = false;
            // The dolphin core has started before it gets a state. Any other core that gives none to compare can have ignored it.
            window.parent.postMessage({ source, kind: "resumed", gameId, gameName, isSure: isThere === true || isPacked(bytes) }, "*");
          };
          const load = () => {
            loads += 1;
            const before = copyState(manager, bytes);
            const wait = () => whenFramesAdvance(manager, () => check(before));
            let loading;
            try {
              loading = loadState(bytes);
            } catch (error) {
              failed(error);
              return;
            }
            if (loading) loading.then(wait, failed);
            else wait();
          };
          resuming = true;
          load();
        };
        window.__romWeaverVisibilityPaused = false;
        window.__romWeaverHiddenSaveWritten = false;
        window.__romWeaverViewHidden = false;
        const warnAudio = (error) => console.warn("Could not change the emulator audio", error);
        // Pausing stops only the core's main loop, so its audio MUST stop too.
        // The "playback" session keeps sound on in silent mode.
        // It makes running audio a media session, which WebKit drops once a script suspends it.
        const suspendAudio = () => {
          for (const context of window.__romWeaverAudioContexts || []) {
            if (context.state !== "closed" && context.state !== "suspended") context.suspend().catch(warnAudio);
          }
        };
        const resumeAudio = () => {
          if (window.__romWeaverViewHidden) return;
          const bridge = window.parent !== window ? window.parent.__romWeaverEmulatorAudio : null;
          if (!bridge) return;
          for (const context of window.__romWeaverAudioContexts || []) {
            if (context.state === "closed" || context.state === "running") continue;
            bridge.resume(context);
            // WebKit can refuse a resume no tap asked for, so the next tap asks again.
            window.addEventListener("pointerup", resumeAudio, { capture: true, once: true });
          }
        };
        const pauseWhileHidden = (emulator) => {
          suspendAudio();
          if (emulator.paused || typeof emulator.pause !== "function") return;
          emulator.pause();
          window.__romWeaverVisibilityPaused = true;
        };
        // EmulatorJS resets the core before its page goes away. The page's own auto save comes after that, and would hold
        // a game that starts over. The reset would also hit a visitor who chooses to stay.
        window.addEventListener(
          "beforeunload",
          (event) => {
            event.stopImmediatePropagation();
            const emulator = window.EJS_emulator;
            if (emulator && emulator.started && saveLoaded) emulator.gameManager.saveSaveFiles();
          },
          true,
        );
        window.addEventListener("message", (event) => {
          if (event.source !== window.parent || !event.data || event.data.source !== source || event.data.gameId !== gameId) return;
          if (event.data.kind === "load-sram") awaitsPlace = !!event.data.returnsToPlace;
          if (event.data.kind === "load-sram" && onPreBootSram) {
            onPreBootSram(toBytes(event.data.data), !!event.data.preview);
            return;
          }
          if (event.data.kind === "visibility-pause") {
            window.__romWeaverViewHidden = true;
            // Before the emulator exists too, because a game can be hidden while it loads.
            suspendAudio();
          }
          if (event.data.kind === "visibility-resume") {
            window.__romWeaverViewHidden = false;
            resumeAudio();
          }
          const emulator = window.EJS_emulator;
          if (!emulator) return;
          if (event.data.kind === "visibility-pause") {
            // A hidden disc-sized game can be unloaded before it returns, and EmulatorJS writes the in-game
            // save only every few minutes, so write it now. Only once per hide: every browser-tab switch while
            // the view stays hidden repeats the pause, and a later write would overwrite a save changed meanwhile.
            const manager = emulator.gameManager;
            if (!window.__romWeaverHiddenSaveWritten && emulator.started && manager && (readLiveFlash || typeof manager.saveSaveFiles === "function")) {
              writingAlways = true;
              try {
                flushSram(manager);
              } finally {
                writingAlways = false;
              }
              window.__romWeaverHiddenSaveWritten = true;
            }
            pauseWhileHidden(emulator);
            return;
          }
          if (event.data.kind === "visibility-resume") {
            window.__romWeaverHiddenSaveWritten = false;
            if (window.__romWeaverVisibilityPaused && typeof emulator.play === "function") emulator.play();
            window.__romWeaverVisibilityPaused = false;
            return;
          }
          if (event.data.kind === "save-failed" && saveCheck) saveCheck.failed();
          const bytes = toBytes(event.data.data);
          if (event.data.kind === "load-sram") {
            saveLoaded = !bytes;
            isPreview = !!event.data.preview;
            if (!bytes && saveCheck && emulator.gameManager) saveCheck.loaded(null);
          }
          // A resume without bytes is one whose stored place could not be read. It still has to end.
          const isResume = event.data.kind === "load-state" && event.data.resume;
          if (!(bytes || isResume) || !emulator.gameManager) return;
          if (event.data.kind === "load-state") {
            if (isResume) resume(bytes);
            else loadState(bytes)?.catch((error) => console.error("Could not load the state", error));
          } else if (event.data.kind === "load-sram") {
            try {
              const path = emulator.gameManager.getSaveFilePath();
              if (!path) throw new Error("EmulatorJS did not provide a save file path.");
              const parts = path.split("/");
              let current = "";
              for (let index = 0; index < parts.length - 1; index += 1) {
                if (!parts[index]) continue;
                current += "/" + parts[index];
                if (!emulator.gameManager.FS.analyzePath(current).exists) emulator.gameManager.FS.mkdir(current);
              }
              if (emulator.gameManager.FS.analyzePath(path).exists) emulator.gameManager.FS.unlink(path);
              emulator.gameManager.FS.writeFile(path, bytes);
              emulator.gameManager.loadSaveFiles();
              // EmulatorJS starts the core before it asks us for SRAM. The game MUST reset so its boot menu reads the imported save.
              emulator.gameManager.restart();
              saveLoaded = true;
              if (saveCheck) saveCheck.loaded(bytes);
              request("sram-loaded");
            } catch (error) {
              console.error("Could not load SRAM into EmulatorJS", error);
              request("sram-load-failed");
            }
          }
        });
        const savedCheats = ${toScriptJson(cheats ?? [])};
        const startMuted = ${muted === true ? "true" : "false"};
        window.__romWeaverMuted = startMuted;
        const NativeAudioContext = window.AudioContext || window.webkitAudioContext;
        if (NativeAudioContext && typeof NativeAudioContext.prototype.createGain === "function" &&
            !NativeAudioContext.prototype.__romWeaverMuteHooked) {
          const createGain = NativeAudioContext.prototype.createGain;
          NativeAudioContext.prototype.createGain = function () {
            const gain = createGain.apply(this, arguments);
            if (window.__romWeaverMuted && gain && gain.gain) gain.gain.value = 0;
            return gain;
          };
          NativeAudioContext.prototype.__romWeaverMuteHooked = true;
        }
        let hookedEmulator = window.EJS_emulator;
        const previousEmulator = Object.getOwnPropertyDescriptor(window, "EJS_emulator");
        Object.defineProperty(window, "EJS_emulator", {
          configurable: true,
          get: () => hookedEmulator,
          set: (value) => {
            hookedEmulator = value;
            if (previousEmulator && previousEmulator.set) previousEmulator.set(value);
            if (!value || typeof value.loadSettings !== "function" || value.__romWeaverSettingsHooked) return;
            value.__romWeaverSettingsHooked = true;
            const loadSettings = value.loadSettings;
            value.loadSettings = function () {
              loadSettings.apply(this, arguments);
              this.settingsLoaded = true;
              if (!Array.isArray(this.cheats)) this.cheats = [];
              const cheatKey = (cheat) => JSON.stringify([cheat.desc, cheat.code]);
              const existingIndices = new Map();
              // Match each saved occurrence once, in the order the cheats appear in the player.
              for (let index = this.cheats.length - 1; index >= 0; index--) {
                const cheat = this.cheats[index];
                if (cheat.is_permanent) continue;
                const key = cheatKey(cheat);
                const indices = existingIndices.get(key) ?? [];
                indices.push(index);
                existingIndices.set(key, indices);
              }
              const checkedIndices = [];
              for (const saved of savedCheats) {
                const index = existingIndices.get(cheatKey(saved))?.pop() ?? this.cheats.length;
                const checked = saved.checked === true;
                const existing = this.cheats[index];
                if (existing) existing.checked = checked;
                else this.cheats.push({ desc: saved.desc, code: saved.code, checked });
                if (checked) checkedIndices.push(index);
              }
              if (typeof this.cheatChanged === "function") {
                for (const index of checkedIndices) this.cheatChanged(true, this.cheats[index].code, index);
              }
              if (startMuted) {
                this.muted = true;
                window.__romWeaverMuted = true;
                if (typeof this.setVolume === "function") this.setVolume(0);
              } else {
                window.__romWeaverMuted = false;
              }
            };
          },
        });
      })();`;
};

/** The EmulatorJS globals that differ between the Test player and a boot check. */
const playerConfigScript = (gameName: string) => `
      EJS_disableLocalStorage = true;
      // WebKit MUST receive the context created by the parent user action.
      // EmulatorJS creates its own context after the activation has expired.
      const romWeaverAudioBridge = window.parent !== window ? window.parent.__romWeaverEmulatorAudio : null;
      const romWeaverHasPreparedAudio = !!romWeaverAudioBridge && romWeaverAudioBridge.hasPrepared(${toScriptString(gameName)});
      const romWeaverStartsUntapped = !!romWeaverAudioBridge && romWeaverAudioBridge.startsUntapped();
      EJS_startOnLoaded = !(navigator.maxTouchPoints > 0) || romWeaverHasPreparedAudio || romWeaverStartsUntapped;${HIDE_PLAYER_BUTTONS}`;

const HEADLESS_CONFIG = `
      // A boot check MUST NOT touch the saved EmulatorJS settings, take focus
      // from the page, or make a sound.
      EJS_disableLocalStorage = true;
      EJS_noAutoFocus = true;
      EJS_volume = 0;
      EJS_startOnLoaded = true;`;

/**
 * The page owns a context that it lends to a player. EmulatorJS makes a context only to read its sample rate,
 * then closes it. That close MUST NOT close the context that a tap unlocked.
 */
const KEEP_LENT_CONTEXT_OPEN = `        const keepOpen = (context) => {
          if (!context.romWeaverClose) {
            context.romWeaverClose = context.close;
            context.close = () => Promise.resolve();
          }
          return context;
        };`;

/**
 * Hand the boot check's player the AudioContext that its host frame element
 * carries. The core stops after a few frames while its context is suspended,
 * and WebKit resumes only a context that was created during a user action, so
 * the page creates one when Apply is clicked and passes it in here.
 */
const HEADLESS_AUDIO_CONTEXT_SCRIPT = `
      (() => {
        const host = window.frameElement;
        const NativeAudioContext = window.AudioContext || window.webkitAudioContext;
        if (!host || !NativeAudioContext) return;
${KEEP_LENT_CONTEXT_OPEN}
        function RomWeaverBootCheckAudioContext(options) {
          const prepared = host.romWeaverAudioContext;
          if (prepared && prepared.state !== 'closed') return keepOpen(prepared);
          return arguments.length ? new NativeAudioContext(options) : new NativeAudioContext();
        }
        RomWeaverBootCheckAudioContext.prototype = NativeAudioContext.prototype;
        Object.setPrototypeOf(RomWeaverBootCheckAudioContext, NativeAudioContext);
        window.AudioContext = RomWeaverBootCheckAudioContext;
        window.webkitAudioContext = RomWeaverBootCheckAudioContext;
      })();`;

/**
 * Copy the dolphin core's "[dolphin-perf]" speed lines into the page's console,
 * which the app log records. The core prints them from its worker threads, and a
 * worker's console never reaches the page. So each core worker starts through a
 * small script that also posts those lines to a BroadcastChannel, and this frame
 * repeats them on the parent page's console.
 */
const FORWARD_DOLPHIN_PERF_LINES = `
      (() => {
        const NativeWorker = window.Worker;
        if (!NativeWorker || typeof BroadcastChannel !== "function") return;
        const channelName = "rom-weaver-dolphin-perf-" + Math.random().toString(36).slice(2);
        const workerHook = (name) => {
          const channel = new BroadcastChannel(name);
          const info = console.info;
          console.info = function (...args) {
            info.apply(console, args);
            if (typeof args[0] === "string" && args[0].startsWith("[dolphin-perf]")) channel.postMessage(args[0]);
          };
        };
        new BroadcastChannel(channelName).onmessage = (event) => {
          try {
            window.parent.console.debug(event.data);
          } catch {}
        };
        function RomWeaverWorker(url, options) {
          const isCoreThread = options && typeof options.name === "string" && options.name.startsWith("em-pthread") && options.type !== "module";
          if (!isCoreThread) return new NativeWorker(url, options);
          const boot = "(" + workerHook + ")(" + JSON.stringify(channelName) + ");importScripts(" + JSON.stringify(String(url)) + ");";
          return new NativeWorker(URL.createObjectURL(new Blob([boot], { type: "text/javascript" })), options);
        }
        RomWeaverWorker.prototype = NativeWorker.prototype;
        Object.setPrototypeOf(RomWeaverWorker, NativeWorker);
        window.Worker = RomWeaverWorker;
      })();`;

/**
 * EmulatorJS has no GameCube, Wii or 3DS control scheme. Its menu would therefore use generic names. This script
 * names each row after the button the core reads it as. It also lets the core save states.
 */
const createNamedPlayer = (buttonNames: string) => `
      (() => {
        // Keyed by RetroArch button number, since the row labels may be translated.
        const buttonNames = {
${buttonNames}
        };
${HOOK_PLAYER}
      })();`;

const GAMECUBE_PLAYER = createNamedPlayer(
  `          2: "TRIFORCE COIN", 10: "TRIFORCE TEST", 11: "Z", 12: "L", 13: "R", 14: "L ANALOG", 15: "R ANALOG",
          16: "STICK RIGHT", 17: "STICK LEFT", 18: "STICK DOWN", 19: "STICK UP",
          20: "C-STICK RIGHT", 21: "C-STICK LEFT", 22: "C-STICK DOWN", 23: "C-STICK UP",`,
);

const N3DS_PLAYER = createNamedPlayer(N3DS_BUTTON_NAMES);

/** An upright Wii Remote, which is how the core reads a RetroPad on a Wii disc. */
const WII_PLAYER = createNamedPlayer(
  `          0: "B", 1: "2", 2: "-", 3: "+", 8: "A", 9: "1", 13: "SHAKE", 15: "HOME",
          16: "TILT RIGHT", 17: "TILT LEFT", 18: "TILT DOWN", 19: "TILT UP",`,
);

/** Player script source that creates a folder and its parents. */
const MAKE_DIR_SOURCE = `const makeDir = (FS, path) => {
          let current = '';
          for (const part of path.split('/').filter(Boolean)) {
            current += '/' + part;
            if (!FS.analyzePath(current).exists) FS.mkdir(current);
          }
        };`;

/**
 * Dolphin keeps its card as one `.gci` file per save, and reads them only as the core starts. RetroArch gives each
 * core its own folder under EmulatorJS's save folder (`sort_savefiles_enable`), named after the core's library.
 */
const DOLPHIN_CARD_DIR = "/data/saves/dolphin-emu/User/GC/";

/**
 * Put the page's staged saves on the GameCube card. EmulatorJS has restored its save folder from the browser's
 * storage by `saveDatabaseLoaded`, and the core has not started. A card that already has one of the saves MUST keep
 * it, so the staged saves then play from a folder that nothing stores.
 */
const createGameCubeCardScript = (saveId: string) => `
      (() => {
        const gameId = ${toScriptString(saveId)};
        const host = window.parent !== window ? window.parent.__romWeaverEmulatorCardFiles : null;
        const card = host ? host.get(gameId) : null;
        if (!card) return;
        const saveDir = '/data/saves';
        ${MAKE_DIR_SOURCE}
        const report = (kind, preview) =>
          window.parent.postMessage({ source: 'rom-weaver-emulator', kind, gameId, preview }, '*');
        // The game code, the maker code, and the file name together name a save on a card.
        const identity = (bytes) => [...bytes.subarray(0, 6), ...bytes.subarray(8, 40)].join();
        const placeSaves = (FS) => {
          const placed = card.files.map(({ bytes, path }) => ({ bytes, path: ${toScriptString(DOLPHIN_CARD_DIR)} + path }));
          const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));
          const stored = new Set();
          for (const folder of new Set(placed.map(({ path }) => folderOf(path)))) {
            if (!FS.analyzePath(folder).exists) continue;
            for (const name of FS.readdir(folder)) {
              if (/\\.gci$/i.test(name)) stored.add(identity(FS.readFile(folder + '/' + name)));
            }
          }
          const preview = !card.keep || placed.some(({ bytes }) => stored.has(identity(bytes)));
          window.__romWeaverSavePreview = preview;
          if (preview) {
            // The restore queued a write to the browser's storage, which reads the files by path. It MUST NOT run on
            // the folder below, because it would replace every stored save with the preview.
            const { IDBFS } = FS.filesystems;
            if (IDBFS) IDBFS.syncfs = IDBFS.reconcile = (...args) => args[args.length - 1](null);
            FS.unmount(saveDir);
            FS.mount(FS.filesystems.MEMFS, {}, saveDir);
          }
          for (const { bytes, path } of placed) {
            makeDir(FS, folderOf(path));
            // Another save can have the same file name, which leaves out characters that a card allows.
            let freePath = path;
            for (let copy = 2; FS.analyzePath(freePath).exists; copy += 1)
              freePath = path.replace(/\\.gci$/, '-' + copy + '.gci');
            FS.writeFile(freePath, bytes);
          }
          if (!preview) host.stored(gameId);
          return preview;
        };
        ${createEmulatorHook(`
            if (!value || typeof value.on !== 'function') return;
            value.on('saveDatabaseLoaded', (FS) => {
              try {
                report('sram-loaded', placeSaves(FS));
              } catch (error) {
                console.error('Could not put the save on the GameCube card', error);
                report('sram-load-failed', false);
              }
            });
        `)}
      })();`;

/**
 * Puts the page's PSP memory stick in the player's file system before the game starts, and passes on every change the
 * game makes there.
 */
const createPspMemoryStickScript = () => `
      (() => {
        const host = window.parent !== window ? window.parent.__romWeaverPspMemoryStick?.open() : null;
        if (!host) return;
        const root = ${toScriptString(PSP_SAVEDATA_DIR)};
        ${MAKE_DIR_SOURCE}
        const readFiles = (FS) => {
          const files = [];
          const walk = (folder) => {
            for (const name of FS.readdir(folder)) {
              if (name === '.' || name === '..') continue;
              const path = folder + name;
              if (FS.isDir(FS.stat(path).mode)) walk(path + '/');
              else files.push({ path: path.slice(root.length), bytes: FS.readFile(path) });
            }
          };
          if (FS.analyzePath(root).exists) walk(root);
          return files;
        };
        const applyPlan = async (FS, { hash, write, remove }) => {
          for (const path of remove) {
            FS.unlink(root + path);
            // A game would take an emptied save folder for a damaged save.
            const folders = path.split('/').slice(0, -1);
            while (folders.length && FS.readdir(root + folders.join('/')).length === 2) {
              FS.rmdir(root + folders.join('/'));
              folders.pop();
            }
          }
          for (const { path, bytes } of write) {
            makeDir(FS, (root + path).slice(0, (root + path).lastIndexOf('/')));
            FS.writeFile(root + path, bytes);
          }
          // A player closed before this write would leave the old files to pass as a change of the player's.
          await new Promise((resolve, reject) => FS.syncfs(false, (error) => (error ? reject(error) : resolve())));
          host.applied(hash);
        };
        // A game writes a save as several files, so wait for them all.
        const watch = (FS) => {
          const { IDBFS } = FS.filesystems;
          const queuePersist = IDBFS.queuePersist;
          let timer;
          IDBFS.queuePersist = function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => {
              Promise.resolve()
                .then(() => host.changed(readFiles(FS)))
                .catch((error) => console.error('Could not keep the PSP saves', error));
            }, 1000);
            return queuePersist.apply(this, args);
          };
        };
        navigator.locks?.request(${toScriptString(PSP_PLAYER_LOCK)}, { mode: 'shared' }, () => new Promise(() => {}));
        ${createEmulatorHook(`            if (!value || typeof value.startGame !== 'function') return;
            const startGame = value.startGame;
            value.startGame = function (...args) {
              const FS = this.gameManager.FS;
              const start = async () => {
                try {
                  const plan = await host.load(readFiles(FS));
                  if (plan) await applyPlan(FS, plan);
                } catch (error) {
                  console.error('Could not put the PSP saves in the player', error);
                }
                watch(FS);
                startGame.apply(this, args);
              };
              void start();
            };
`)}
      })();`;

/**
 * Limit EmulatorJS to shipped cores, because saving another core stops the game from starting. Its constructor can
 * already download a core, so the loader imports a wrapper that patches the class first.
 *
 * Saved settings never hold `webgl2Enabled`. Without a value, EmulatorJS asks for a `-legacy` core.
 */
const createShippedCoresScript = (dataUrl: string) => `
      (() => {
        const player = new URL(${toScriptString(dataUrl)} + 'emulator.min.js', document.baseURI).href;
        const wrapper = \`
          import EmulatorJS from \${JSON.stringify(player)};
          const shipped = new Set(${JSON.stringify(SHIPPED_CORES)});
          const getCores = EmulatorJS.prototype.getCores;
          EmulatorJS.prototype.getCores = function () {
            const systems = Object.entries(getCores.call(this));
            return Object.fromEntries(systems.map(([system, cores]) => [system, cores.filter((core) => shipped.has(core))]));
          };
          const preGetSetting = EmulatorJS.prototype.preGetSetting;
          EmulatorJS.prototype.preGetSetting = function (name) {
            return name === 'webgl2Enabled' ? 'enabled' : preGetSetting.call(this, name);
          };
          const initControlVars = EmulatorJS.prototype.initControlVars;
          if (typeof initControlVars === 'function') {
            EmulatorJS.prototype.initControlVars = function () {
              const result = initControlVars.apply(this, arguments);
              this.__romWeaverBuiltinControls = JSON.parse(JSON.stringify(this.defaultControllers));
              return result;
            };
          }
          export default EmulatorJS;\`;
        window.EJS_paths = { 'emulator.min.js': URL.createObjectURL(new Blob([wrapper], { type: 'text/javascript' })) };
      })();`;

const playerControlsScript = (gameName: string, core: string, options: EmulatorDocumentOptions) =>
  createPlayerControlsScript({
    gameIdLiteral: toScriptString(options.saveId || gameName),
    gameLabelLiteral: toScriptString(options.gameLabel || gameName),
    // Only the PS2 core depends on EmulatorJS's own save interval.
    showSaveInterval: core === PS2_CORE,
    packsStopState: core === "dolphin",
    inputRemap: INPUT_REMAPS[core],
  });

const playerStatusScript = (gameName: string, core: string, { saveId }: EmulatorDocumentOptions) =>
  createPlayerStatusScript({ core, gameIdLiteral: toScriptString(saveId || gameName) });

/** A Wii disc keeps its saves in the console's own storage. So only a GameCube game gets the memory card. */
const dolphinPlayerScripts = (gameName: string, { headless, saveId, wii }: EmulatorDocumentOptions) => `
    <script>${FORWARD_DOLPHIN_PERF_LINES}</script>
    <script>${wii ? WII_PLAYER : GAMECUBE_PLAYER}</script>${
      headless || wii
        ? ""
        : `
    <script>${createGameCubeCardScript(saveId || gameName)}</script>`
    }`;

const n3dsPlayerScripts = ({ headless }: EmulatorDocumentOptions) =>
  headless
    ? ""
    : `
    <script>${N3DS_PLAYER}</script>
    <script>${N3DS_INPUT}</script>`;

const ps2PlayerScripts = ({ headless }: EmulatorDocumentOptions) => `
    <script>${PS2_CONTROLS}</script>${
      headless
        ? ""
        : `
    <script>${PS2_STATE_SCRIPT}</script>`
    }`;

const playerBridgeScripts = (dataUrl: string, gameName: string, core: string, options: EmulatorDocumentOptions) => {
  const saveId = options.saveId || gameName;
  return `
    <script>${createCoreLogScript({ core, headless: options.headless })}</script>
    <script>${createRefusedGameScript(core)}</script>
    <script>${FREE_READ_STATES_SCRIPT}</script>
    <script>${options.headless ? HEADLESS_AUDIO_CONTEXT_SCRIPT : createEmulatorAudioContextBridgeScript(gameName)}</script>
    <script>${createPrepareEmulatorJs(options.headless ? "#000" : (options.colorInk ?? "#000"))}</script>
    <script>${createShippedCoresScript(dataUrl)}</script>${core === "3ds" ? coreErrorsScript(gameName, options) : ""}
    <script>${createFast7zScript()}</script>
    <script>${FIX_GAME_LOAD}</script>
    <script>${core === PS2_CORE ? createPs2DiscScript(!options.headless) : gameFileScript(gameName, core)}</script>${
      core === PS2_CORE ? ps2PlayerScripts(options) : ""
    }${
      options.headless
        ? ""
        : `
    <script>${createStartupWatchScript(saveId)}</script>
    <script>${createReportPlayerLoad(saveId)}</script>
    <script>${LABEL_MENU_BUTTONS}</script>`
    }
    <script>${TOLERATE_WAKE_LOCK_DENIAL}</script>${core === "dolphin" ? dolphinPlayerScripts(gameName, options) : ""}${
      core === "3ds" ? n3dsPlayerScripts(options) : ""
    }${
      core === "psp" && !options.headless
        ? `
    <script>${createPspMemoryStickScript()}</script>`
        : ""
    }${
      options.headless
        ? ""
        : `
    <script>${createEmulatorBridgeScript(gameName, {
      cheats: options.cheats,
      core,
      gameLabel: options.gameLabel || gameName,
      muted: options.muted,
      saveId,
      wii: options.wii,
    })}</script>
    <script>${TAG_PLAYER_SETTINGS}</script>
    <script>${playerControlsScript(gameName, core, options)}</script>
    <script>${playerStatusScript(gameName, core, options)}</script>`
    }`;
};

/**
 * Unpack 7z cores with the WebAssembly decoder; EmulatorJS's asm.js one is several times slower.
 * The nightly loads as a module, so its extractor cannot be patched.
 * It fetches `compression/extract7z.js` through the player's `downloadFile`.
 * It starts that file as a worker with no error handling. The player answers the fetch with the decoder.
 * The next worker it starts is wrapped, so a failed decoder hands the archive to the stock extractor.
 * The script MUST run after `PREPARE_EMULATORJS` and before `loader.js`.
 */
const createFast7zScript = () => `
      (() => {
        const source = ${toScriptString(EMULATOR_7Z_WORKER_SOURCE)};
        const NativeWorker = window.Worker;
        if (typeof NativeWorker !== 'function') return;
        let downloadStock = null;
        let fastNext = false;
        class FastWorker {
          constructor(url, options) {
            this.onmessage = null;
            this.failed = false;
            this.worker = new NativeWorker(url, options);
            this.worker.onmessage = (event) => {
              if (event.data && event.data.t === 0) this.fallBack(event.data.error);
              else this.deliver(event);
            };
            this.worker.onerror = (event) => {
              event.preventDefault();
              this.fallBack(event.message);
            };
          }
          deliver(event) {
            if (typeof this.onmessage === 'function') this.onmessage(event);
          }
          postMessage(data) {
            this.data = data;
            this.worker.postMessage(data);
          }
          terminate() {
            this.worker.terminate();
            if (this.stock) this.stock.terminate();
          }
          fallBack(reason) {
            if (this.failed) return;
            this.failed = true;
            this.worker.terminate();
            console.warn('Fast 7z decoder failed, using the EmulatorJS extractor: ' + reason);
            const giveUp = (error) => {
              console.error('Could not start the EmulatorJS 7z extractor', error);
              emulator.startGameError('Network Error');
            };
            Promise.resolve(downloadStock()).then((response) => {
              const file = response && response.data && response.data.files && response.data.files[0];
              if (!file) return giveUp(response);
              this.stock = new NativeWorker(URL.createObjectURL(new Blob([file.bytes], { type: 'application/javascript' })));
              this.stock.onmessage = (event) => this.deliver(event);
              this.stock.postMessage(this.data);
            }).catch(giveUp);
          }
        }
        window.Worker = function (url, options) {
          if (!fastNext) return new NativeWorker(url, options);
          fastNext = false;
          return new FastWorker(url, options);
        };
        window.Worker.prototype = NativeWorker.prototype;
        ${createDownloadFileHook(`
            value.downloadFile = function (path) {
              if (path !== 'compression/extract7z.js') return download.apply(this, arguments);
              const self = this;
              const args = arguments;
              downloadStock = () => download.apply(self, args);
              fastNext = true;
              const bytes = new Blob([source], { type: 'application/javascript' });
              return Promise.resolve({ headers: {}, data: { files: [{ filename: 'extract7z.js', bytes }] } });
            };
        `)}
      })();`;

/**
 * EmulatorJS unpacks a game it gets over HTTP or as a File, but not one behind a `blob:` URL. The core takes one
 * file from a ZIP it gets whole, so a disc bundle loses its cue sheets and tracks. This unpacks it as the player
 * would, unless the player asks to keep it packed for this core. The player also picks a cue sheet over the
 * playlist of a PlayStation game, because it tests for `psx` and passes the core's name, so only disc 1 would load.
 * With its cache off, the player still hashes every byte of a `blob:` download on the main thread for a cache key
 * it never reads (about 0.7 s per GiB on a desktop), so that key is replaced. It MUST run before `loader.js`.
 */
const FIX_GAME_LOAD = `
      (() => {
        ${createDownloadFileHook(`
            const cache = value.storageCache;
            if (cache && !cache.enabled) cache.generateCacheKey = () => 'temp-' + Date.now();
            const select = value.selectRomFile;
            value.selectRomFile = function (names, core) {
              return select.call(this, names, core === 'pcsx_rearmed' ? 'psx' : core);
            };
            value.downloadFile = async function (url, ...rest) {
              const response = await download.call(this, url, ...rest);
              const keepPacked = rest[6];
              if (url !== window.EJS_gameUrl || !/^blob:.*[.]zip$/i.test(url) || keepPacked || response === -1) {
                return response;
              }
              const files = [];
              await this.compression.decompress(
                response.data.files[0].bytes,
                (message, isProgress) =>
                  this.frontend.setLoadingText(isProgress ? 'Decompress Game Data' : null, message),
                (filename, bytes) => files.push({ filename, bytes }),
              );
              response.data.files = files;
              return response;
            };
        `)}
      })();`;

const createEmulatorDocument = (
  dataUrl: string,
  gameUrl: string,
  gameName: string,
  core: string,
  options: EmulatorDocumentOptions = {},
) => {
  const threads = !SINGLE_THREADED_CORES.has(core);
  // The EmulatorJS nightly names the game file after the last `/` of a non-http URL.
  // For a bare `blob:` URL, that is a random id.
  // Snes9x looks for MSU-1 files next to that file, and a disc core reads its type from the extension.
  // So the fragment carries the game name. Fetching a blob URL ignores the fragment.
  const emulatorGameUrl = gameUrl.startsWith("blob:") ? `${gameUrl.split("#")[0]}#/${gameName}` : gameUrl;
  const interactive = !options.headless;
  const defaultOptions = interactive
    ? resolveDefaultOptions(core, threads, options.defaultOptions)
    : resolveHeadlessDefaultOptions(core, threads);
  const language = interactive && options.language ? mapLocaleToEmulatorJsLanguage(options.language) : undefined;
  const settingsGlobals = interactive ? createInteractiveSettingsGlobals(core, options) : "";
  const themeStyle = createPlayerThemeStyle(options);
  // The EmulatorJS nightly loader writes `data.files[0].bytes` of each external file, which its
  // downloader only builds for URLs. A Blob value takes another path and leaves nothing to write.
  const externalFiles =
    core === "snes" && options.msu1Files
      ? `      EJS_externalFiles = Object.fromEntries(Object.entries(JSON.parse(${toScriptString(JSON.stringify(options.msu1Files))})).map(([path, url]) => {
        const source = window.parent.__romWeaverEmulatorGames.get(url);
        if (!source) throw new Error('Missing MSU-1 file: ' + path);
        return [path, URL.createObjectURL(new Blob([source]))];
      }));\n`
      : "";
  const systemFiles = options.systemZipUrl
    ? `      EJS_externalFiles = { ${toScriptString(DOLPHIN_SYSTEM_DIR)}: ${toScriptString(options.systemZipUrl)} };\n`
    : "";
  // EmulatorJS hides its menu bar below the player. `overflow: clip` keeps that overflow from scrolling the
  // player up, which pushed the top touch buttons off screen.
  return `<!doctype html>
<html lang="${language ?? "en"}">
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>html,body,#game{width:100%;height:100%;margin:0;background:#000;overflow:hidden}#game{display:block;overflow:clip}${themeStyle}${core === "3ds" && !options.headless ? N3DS_PICTURE_STYLE : ""}${options.headless ? "" : PLAYER_CONTROLS_STYLE}</style>
  </head>
  <body>
    <div id="game"></div>
    <script>${FORWARD_PLAYER_ERRORS}</script>
    <script>
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
      } catch (error) {
        console.warn('Could not configure the EmulatorJS audio session', error);
      }
      // EmulatorJS calls MediaRecorder.isTypeSupported while it starts a game, and fails when MediaRecorder is missing.
      if (!window.MediaRecorder) window.MediaRecorder = { isTypeSupported: () => false };
      EJS_DEBUG_XX = false;
      EJS_threads = ${threads};
      EJS_defaultOptions = ${toScriptJson(defaultOptions)};
      // Only one WebGL 2 build of each core is vendored, so both in-emulator
      // toggles that rename the core have to go: flipping either asks for a
      // <core>-wasm.data, <core>-thread-wasm.data, or <core>-legacy-wasm.data
      // that does not exist and the game dies on a 404.
      EJS_hideSettings = ['ejs_threads', 'webgl2Enabled'];
      // The core's context menu opens on the contextmenu event, which a touch
      // long-press fires. Holding the d-pad therefore covers the game with the
      // Restart/Save State panel, so touch keeps the menu button as its only
      // route in.
      if (navigator.maxTouchPoints > 0) EJS_Buttons = { rightClick: false };${options.headless ? HEADLESS_CONFIG : playerConfigScript(gameName)}
      // The service worker caches cores and BIOS files. This setting leaves save states on.
      // The nightly's loader ignores EJS_disableDatabases.
      EJS_cacheConfig = { enabled: false };
      EJS_gameID = ${options.gameId ?? hashString(gameName)};
      EJS_player = '#game';
      EJS_core = ${toScriptString(core)};
      EJS_gameName = ${toScriptString(gameName)};
      EJS_gameUrl = ${toScriptString(emulatorGameUrl)};
      EJS_pathtodata = ${toScriptString(dataUrl)};
${settingsGlobals}${options.biosUrl ? `      EJS_biosUrl = ${toScriptString(options.biosUrl)};\n` : ""}${externalFiles}${systemFiles}    </script>${playerBridgeScripts(dataUrl, gameName, core, options)}
    <script src="${dataUrl}loader.js"></script>
  </body>
</html>`;
};

export type { EmulatorDocumentOptions };
export { createEmulatorDocument, createEmulatorGameIdentity, hashString, SHIPPED_CORES };
