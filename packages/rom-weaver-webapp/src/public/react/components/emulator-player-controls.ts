/**
 * The frame half of the app's player controls. The page sends `player-command` messages, and the frame answers with
 * `player-state`. EmulatorJS's own hotkeys, gamepads and menus then keep the app's bar correct.
 */

import { TAKE_CORE_STATE_SCRIPT } from "./emulator-core-state.ts";
import type { EmulatorCheatEntry, EmulatorControlsMap } from "../../../storage/browser/emulator-settings-schema.ts";
import { PLAYER_MENU_SCRIPT } from "./emulator-player-menu-script.ts";

type EmulatorSettingsOptionChange = { kind: "option"; name: string; value: string };
type EmulatorSettingsAudioChange = { kind: "audio"; volume: number; muted: boolean };
type EmulatorSettingsControlsChange = {
  kind: "controls";
  controls: EmulatorControlsMap;
  previousControls?: EmulatorControlsMap;
  reset?: boolean;
};
type EmulatorSettingsCheatsChange = { kind: "cheats"; cheats: EmulatorCheatEntry[] };
type EmulatorSettingsChange =
  | EmulatorSettingsOptionChange
  | EmulatorSettingsAudioChange
  | EmulatorSettingsControlsChange
  | EmulatorSettingsCheatsChange;
type EmulatorSettingsSync = {
  options?: Record<string, string>;
  volume?: number;
  muted?: boolean;
  controls?: EmulatorControlsMap;
};

/** What the frame reports about its running game. */
type EmulatorPlayerState = {
  paused: boolean;
  muted: boolean;
  volume: number;
  fastForward: boolean;
  fastForwardRatio: string;
  slowMotion: boolean;
  slowMotionRatio: string;
  canSaveState: boolean;
  /** The core has fast forward, slow motion and rewind. */
  canChangeSpeed: boolean;
  canRewind: boolean;
  /** The browser has MediaRecorder. */
  canRecord: boolean;
  disc: number;
  discCount: number;
  rewind: boolean;
  /** The "Save State Location" setting asks Save for a file instead of a slot. */
  stateDownload: boolean;
  recording: boolean;
  /** A gamepad is connected. */
  gamepad: boolean;
  /** Port 1 holds a controller with sticks, which a PlayStation game starts without. */
  analogPad: boolean;
};

type EmulatorPlayerCommand =
  | "pause"
  | "play"
  | "restart"
  | "volume"
  | "mute"
  | "fast-forward"
  | "slow-motion"
  | "rewind"
  | "rewind-setting"
  | "disc"
  | "save-state"
  | "download-state"
  | "load-state"
  | "screenshot"
  | "record"
  | "menu-open"
  | "menu-close"
  | "menu-data"
  | "setting"
  | "bind-start"
  | "bind-key"
  | "bind-cancel"
  | "bind-clear"
  | "bind-reset"
  | "bind-reset-to"
  | "bind-clear-all"
  | "autofire"
  | "gamepad"
  | "cheat-add"
  | "cheat-toggle"
  | "cheat-remove"
  | "cheat-update"
  | "pad-input"
  | "pad-watch"
  | "sync-settings";

/**
 * The app draws every menu and the on-screen pad. EmulatorJS's own are therefore hidden. The class is set only once a
 * game runs. A failed start thus keeps EmulatorJS's recovery menu.
 */
const PLAYER_CONTROLS_STYLE = `
      html.rw-native-controls #game .ejs_menu_bar,html.rw-native-controls #game .ejs_context_menu{display:none!important}
      html.rw-native-controls #game .ejs_virtualGamepad_open{display:none!important}
      #game .ejs_virtualGamepad_parent{display:none!important}
      #game .ejs_start_button,#game .ejs_loading_text,html:not(.rw-native-controls) #game .ejs_menu_bar{visibility:hidden!important}`;

/** The EmulatorJS buttons the app's bar and menu replace or have no use for. */
const HIDDEN_PLAYER_BUTTONS = [
  "playPause",
  "restart",
  "mute",
  "volume",
  "saveState",
  "loadState",
  "quickSave",
  "quickLoad",
  "fullscreen",
  "diskButton",
  "gamepad",
  "cheat",
  "cacheManager",
  "saveSavFiles",
  "loadSavFiles",
  "netplay",
  "exitEmulation",
  "contextMenu",
  "settings",
  "screenshot",
  "screenRecord",
] as const;

const HIDE_PLAYER_BUTTONS = `
      EJS_Buttons = { ...(typeof EJS_Buttons === "object" ? EJS_Buttons : {}), ${HIDDEN_PLAYER_BUTTONS.map((name) => `${name}: false`).join(", ")} };`;

/** At most four activity messages a second. */
const ACTIVITY_INTERVAL_MS = 250;

/**
 * The bridge script calls `__romWeaverStartControls` when the game starts. `toScriptString` values MUST already be
 * quoted script literals.
 */
const createPlayerControlsScript = ({
  gameIdLiteral,
  gameLabelLiteral,
  showSaveInterval,
  packsStopState = false,
  inputRemap,
}: {
  gameIdLiteral: string;
  gameLabelLiteral: string;
  showSaveInterval: boolean;
  /** The state is too large to keep as it is, so only Stop takes one, compressed. */
  packsStopState?: boolean;
  /** RetroPad inputs translated before reaching the core and pad-lights, for cores whose scheme differs. */
  inputRemap?: Readonly<Record<number, number>>;
}) => `
      (() => {
        const channel = "rom-weaver-emulator";
        const gameId = ${gameIdLiteral};
        const gameLabel = ${gameLabelLiteral};
        const inputRemap = ${inputRemap ? JSON.stringify(inputRemap) : "null"};
        const post = (kind, extra, transfer = []) =>
          window.parent.postMessage({ source: channel, kind, gameId, ...extra }, "*", transfer);
        let emulator = null;
        let lastState = "";
        let lastMenu = "";
        let lastControls = {};
        let lastAudio = "";
        let suppressSettings = false;
        const lastOptions = {};
        let quickLoadFromMemory = null;
        // The slot that the load hotkey asked for, until its answer arrives.
        let hotkeyLoadSlot = null;
        let recorder = null;
        // Whether the pad hears keyboard and gamepad presses, and what they hold.
        let watchPad = false;
        const lit = new Set();
        // The core's own input function. Presses sent through it are not reported back.
        let simulate = null;
        // Set while the app's menu is open: whether the game ran, and its picture.
        let menuSession = null;
        const serializeControls = () => {
          const controls = {};
          const source = (emulator && emulator.controls) || {};
          for (const player of Object.keys(source)) {
            const buttons = source[player] || {};
            const nextPlayer = {};
            for (const id of Object.keys(buttons)) {
              const binding = buttons[id] || {};
              let keyCode = typeof binding.value === "number" ? binding.value : Number(binding.value);
              if (!Number.isFinite(keyCode) && typeof binding.value === "string" && emulator &&
                  typeof emulator.keyLookup === "function") {
                keyCode = Number(emulator.keyLookup(binding.value));
              }
              if (!Number.isFinite(keyCode)) keyCode = 0;
              const next = { keyCode };
              if (binding.value2 !== undefined && binding.value2 !== null && binding.value2 !== "") {
                next.gamepad = String(binding.value2);
              }
              if (binding.autofire === true) next.autofire = true;
              nextPlayer[id] = next;
            }
            if (Object.keys(nextPlayer).length) controls[player] = nextPlayer;
          }
          return controls;
        };
        const serializeCheats = () => {
          const cheats = [];
          const source = (emulator && emulator.cheats) || [];
          for (const cheat of source) {
            if (!cheat || cheat.is_permanent) continue;
            cheats.push({ desc: String(cheat.desc), code: String(cheat.code), checked: cheat.checked === true });
          }
          return cheats;
        };
        const postSettings = (change) => {
          if (!emulator || emulator.started !== true) return;
          post("settings-changed", { change });
        };
        const postOption = (name, value) => {
          if (lastOptions[name] === value) return;
          lastOptions[name] = value;
          postSettings({ kind: "option", name, value });
        };
        const audioChange = () => ({
          kind: "audio",
          muted: !!emulator.muted,
          volume: typeof emulator.volume === "number" ? emulator.volume : 0,
        });
        const postAudio = () => {
          if (!emulator || emulator.started !== true) return;
          const change = audioChange();
          const serialized = JSON.stringify(change);
          if (serialized === lastAudio) return;
          lastAudio = serialized;
          postSettings(change);
        };
        const postControls = (action) => {
          if (!emulator || emulator.started !== true) return;
          const controls = serializeControls();
          const previousControls = lastControls;
          if (!action && JSON.stringify(controls) === JSON.stringify(previousControls)) return;
          lastControls = controls;
          if (action === "reset") postSettings({ kind: "controls", controls, reset: true });
          else if (action === "clear-all") postSettings({ kind: "controls", controls });
          else postSettings({ kind: "controls", controls, previousControls });
        };
        const postCheats = () => postSettings({ kind: "cheats", cheats: serializeCheats() });
        const keepMuted = () => {
          if (!emulator || !emulator.muted) return;
          const al = emulator.Module && emulator.Module.AL;
          const sources = al && al.currentCtx && al.currentCtx.sources;
          if (!sources) return;
          for (const key in sources) {
            const source = sources[key];
            if (source && source.gain && source.gain.gain) source.gain.gain.value = 0;
          }
        };
${PLAYER_MENU_SCRIPT}
        const menu = createPlayerMenu(() => emulator, {
          showSaveInterval: ${showSaveInterval},
          onControlsChanged: postControls,
          onCheatsChanged: () => postCheats(),
        });
        const reportMenu = (force) => {
          try {
            const data = menu.read();
            const next = JSON.stringify(data);
            if (!force && next === lastMenu) return;
            lastMenu = next;
            post("menu-data", { menu: data });
          } catch (error) {
            console.warn("Could not read the EmulatorJS menus", error);
          }
        };
        // The app page puts a stand-in object in place of a missing MediaRecorder.
        const canRecord = () => typeof window.MediaRecorder === "function";
        // A core without a feature hides EmulatorJS's setting for it. Use hidesSetting: the tagging script wraps the list's includes().
        const readState = () => {
          const manager = emulator.gameManager;
          const discCount = manager.getDiskCount();
          return {
            paused: !!emulator.paused,
            muted: !!emulator.muted || emulator.volume === 0,
            volume: emulator.muted ? 0 : emulator.volume,
            fastForward: !!emulator.isFastForward,
            fastForwardRatio: String(emulator.getSettingValue("ff-ratio") || "3.0"),
            slowMotion: !!emulator.isSlowMotion,
            slowMotionRatio: String(emulator.getSettingValue("sm-ratio") || "3.0"),
            canSaveState: manager.supportsStates(),
            canChangeSpeed: !hidesSetting(emulator, "fastForward"),
            canRewind: !hidesSetting(emulator, "rewindEnabled"),
            canRecord: canRecord(),
            disc: discCount > 1 ? manager.getCurrentDisk() : 0,
            discCount: discCount > 1 ? discCount : 1,
            rewind: !!emulator.rewindEnabled,
            stateDownload: emulator.getSettingValue("save-state-location") === "download",
            recording: !!recorder,
            gamepad: ((emulator.gamepad && emulator.gamepad.gamepads) || []).filter(Boolean).length > 0,
            // libretro's analog device type is 5, in the low byte of each controller's number.
            analogPad: (parseInt(emulator.getSettingValue("controller-port-device-p1") || 1, 10) & 255) === 5,
          };
        };
        const report = (force) => {
          try {
            const state = readState();
            const next = JSON.stringify(state);
            if (!force && next === lastState) return;
            lastState = next;
            post("player-state", { state });
          } catch (error) {
            console.warn("Could not read the EmulatorJS player state", error);
          }
        };
        // The game alone. On a portrait canvas, RetroArch draws it at the top (video_top_portrait_viewport).
        // EmulatorJS's own screenshot is a centred crop. It cuts the picture in half and adds the black below it.
        const copyGame = () =>
          new Promise((resolve, reject) => {
            requestAnimationFrame(() => {
              try {
                const canvas = emulator.frontend.canvas;
                const rotated = parseInt(emulator.getSettingValue("videoRotation") || 0, 10) % 2 === 1;
                const coreAspect = emulator.gameManager.getVideoDimensions("aspect") || 4 / 3;
                const aspect = rotated ? 1 / coreAspect : coreAspect;
                const width = Math.min(canvas.width, canvas.height * aspect);
                const height = width / aspect;
                const top = canvas.height > canvas.width ? 0 : (canvas.height - height) / 2;
                resolve(drawScaled(canvas, [(canvas.width - width) / 2, top, width, height], 1));
              } catch (error) {
                reject(error);
              }
            });
          });
        const drawScaled = (source, [left, top, width, height], scale) => {
          const copy = document.createElement("canvas");
          copy.width = Math.round(width * scale);
          copy.height = Math.round(height * scale);
          const context = copy.getContext("2d", { alpha: false });
          context.imageSmoothingEnabled = false;
          context.drawImage(source, left, top, width, height, 0, 0, copy.width, copy.height);
          return copy;
        };
        // As in EmulatorJS, an upscale of 0 is the core's own height. An upscale of 1 is the size on screen.
        const encodeGame = (game, { format = "png", upscale = 1 } = {}) =>
          new Promise((resolve, reject) => {
            const nativeScale = () => (emulator.gameManager.getVideoDimensions("height") || 224) / game.height;
            const scale = upscale === 0 ? nativeScale() : Math.max(upscale, 1);
            const copy = scale === 1 ? game : drawScaled(game, [0, 0, game.width, game.height], scale);
            copy.toBlob(
              (blob) => {
                if (!blob) return reject(new Error("The game's picture could not be encoded"));
                blob.arrayBuffer().then((bytes) => resolve(new Uint8Array(bytes)), reject);
              },
              "image/" + format,
              1,
            );
          });
        const takeGamePicture = async () => encodeGame(await copyGame());
        // At the core's own size, which is quicker while the game runs on.
        const takeSmallPicture = async () => encodeGame(await copyGame(), { upscale: 0 });
        // The core writes its own picture only while it runs. A paused game runs until the picture is there.
        const takeCorePicture = async () => {
          const wasPaused = emulator.paused;
          if (wasPaused) emulator.gameManager.toggleMainLoop(1);
          try {
            const shot = await tryWithin(() => emulator.takeScreenshot());
            if (!shot) throw new Error("The core did not take its picture");
            return shot;
          } finally {
            // The game can have been resumed while the picture was taken.
            if (wasPaused && emulator.paused) emulator.gameManager.toggleMainLoop(0);
          }
        };
        // What the visitor set under Capture, else what EmulatorJS is configured with. The open menu holds the game's
        // picture from before the pause.
        const takeScreenshot = async (held) => {
          const photo = emulator.capture.photo;
          const chosen = (id, fallback) => emulator.getSettingValue(id) || fallback;
          if (chosen("screenshotSource", photo.source) !== "canvas") return takeCorePicture();
          const format = chosen("screenshotFormat", photo.format);
          const upscale = parseInt(chosen("screenshotUpscale", photo.upscale), 10);
          return { screenshot: await encodeGame(held || (await copyGame()), { format, upscale }), format };
        };
        // A picture that is slow or fails MUST NOT hold up what waits for it.
        const tryWithin = (take) =>
          Promise.race([
            Promise.resolve().then(take),
            new Promise((resolve) => setTimeout(resolve, 2000)),
          ]).catch(() => undefined);
        const saveState = async (slot) => {
          let data;
          try {
            // A copy, because the core may reuse the memory while the screenshot is taken.
            data = new Uint8Array(emulator.gameManager.getState());
          } catch (error) {
            console.warn("Could not save the state", error);
            post("state-failed", { slot });
            return;
          }
          // A state without its picture is still a state. A paused game may draw nothing, so the menu's picture stands.
          const thumbnail = (menuSession && menuSession.picture) || (await tryWithin(takeGamePicture));
          // The page takes the state's memory. A copy of a GameCube or Wii state would be another 150 MB.
          post("save-state", { data, slot, thumbnail, gameName: gameId, gameLabel }, [data.buffer]);
        };
        const hasStopState = () => emulator && window.__romWeaverCanStop() && emulator.gameManager.supportsStates();
        const stopPlace = (data, takePicture = takeGamePicture) => {
          const thumbnail = Promise.resolve((menuSession && menuSession.picture) || tryWithin(takePicture));
          return { data, gameName: gameId, gameLabel, thumbnail };
        };
        // The page calls this as it removes the player. It MUST wait for the picture first.
        window.__romWeaverTakeStopState = (hasSmallPicture) => {
          if (${packsStopState} || !hasStopState()) return null;
          const data = new Uint8Array(emulator.gameManager.getState());
          return stopPlace(data, hasSmallPicture ? takeSmallPicture : takeGamePicture);
        };
${TAKE_CORE_STATE_SCRIPT}
        // A GameCube or Wii state is about 150 MB. Chromium refuses to store a value over 127 MB, and the copies made
        // on the way can crash a phone's tab. This compresses it a part at a time, straight out of the core's memory.
        // The core frees that memory at its next state, so a newer call ends this one before it reads on.
        let packTurn = 0;
        let packs = 0;
        let ownState = Promise.resolve();
        const packState = async (isWanted) => {
          packTurn += 1;
          const turn = packTurn;
          const core = emulator.gameManager.Module;
          const state = takeCoreState(core);
          if (!state) throw new Error("The core gave no state");
          const { address, size } = state;
          const gzip = new CompressionStream("gzip");
          const packed = new Response(gzip.readable).arrayBuffer();
          // A call that ends early never waits for this.
          packed.catch(() => {});
          const writer = gzip.writable.getWriter();
          const part = 4 * 1024 * 1024;
          // Each slice is a copy, because a stream takes no view of a threaded core's shared memory.
          for (let at = address; at < address + size; at += part) {
            if (turn !== packTurn || !isWanted()) {
              void writer.abort().catch(() => {});
              throw new Error("The state is no longer wanted");
            }
            await writer.write(core.HEAPU8.slice(at, Math.min(at + part, address + size)));
          }
          await writer.close();
          return new Uint8Array(await packed);
        };
        // The same call on a core whose state takes a while. Its data is a promise. Stop takes over from a call under way.
        // A call with isWanted, which the page makes by itself, gives way instead and ends once that is false.
        window.__romWeaverPackStopState = (isWanted) => {
          const ownStates = window.__romWeaverOwnStates;
          if (ownStates) {
            if (!emulator || !window.__romWeaverCanStop() || !ownStates.isRunning() || (isWanted && packs)) return null;
            packs += 1;
            // Such a core takes one request at a time.
            ownState = ownState.then(() => ownStates.take(isWanted));
            const data = ownState.finally(() => {
              packs -= 1;
            });
            ownState = ownState.catch(() => undefined);
            return stopPlace(data);
          }
          if (!${packsStopState} || typeof CompressionStream !== "function" || !hasStopState()) return null;
          if (isWanted && packs) return null;
          packs += 1;
          const data = packState(isWanted || (() => true)).finally(() => {
            packs -= 1;
          });
          return stopPlace(data);
        };
        let activityPostedAt = -Infinity;
        // A mouse over the frame sends the app no events of its own. The app's fullscreen bar hides without them.
        const reportActivity = (event) => {
          if (event.pointerType !== "mouse" || performance.now() - activityPostedAt < ${ACTIVITY_INTERVAL_MS}) return;
          activityPostedAt = performance.now();
          const anywhere = emulator.getSettingValue("menubarBehavior") === "anywhere";
          post("player-activity", { reveals: anywhere || event.movementY > 0 });
        };
        const commands = {
          pause: () => emulator.pause(),
          play: () => emulator.play(),
          restart: () => emulator.gameManager.restart(),
          volume: (value) => {
            emulator.volume = value;
            emulator.muted = value === 0;
            emulator.setVolume(value);
          },
          mute: (value) => {
            emulator.muted = !!value;
            if (!value && !emulator.volume) emulator.volume = 0.5;
            emulator.setVolume(value ? 0 : emulator.volume);
          },
          "fast-forward": (value) => {
            emulator.isFastForward = !!value;
            emulator.gameManager.toggleFastForward(value ? 1 : 0);
          },
          "slow-motion": (value) => {
            emulator.isSlowMotion = !!value;
            emulator.gameManager.toggleSlowMotion(value ? 1 : 0);
          },
          // Button 28 is EmulatorJS's rewind input, which runs only while held.
          rewind: (value) => emulator.gameManager.simulateInput(0, 28, value ? 1 : 0),
          "rewind-setting": (value) => {
            emulator.frontend.changeSettingOption("rewindEnabled", value ? "enabled" : "disabled");
            emulator.saveSettings();
          },
          disc: (value) => {
            if (value !== emulator.gameManager.getCurrentDisk()) emulator.gameManager.setCurrentDisk(value);
          },
          "save-state": (slot) => saveState(slot),
          // A copy, because the message outlives the core's memory.
          "download-state": () => post("state-download", { data: new Uint8Array(emulator.gameManager.getState()) }),
          "load-state": (slot) => post("request-load-state", { slot }),
          screenshot: async () => {
            const shot = await takeScreenshot(menuSession && menuSession.game);
            post("screenshot", { data: shot.screenshot, format: shot.format });
          },
          record: (value) => {
            if (!value && recorder) {
              recorder.stop();
              recorder = null;
            // Without MediaRecorder, screenRecord() throws after it starts a draw loop that never stops.
            } else if (value && !recorder && canRecord()) {
              recorder = emulator.screenRecord();
              // A paused game records a still picture, so recording starts the game.
              if (recorder && menuSession) menuSession.resume = true;
            }
          },
          "menu-open": async () => {
            if (menuSession) return;
            const session = { resume: !emulator.paused, game: undefined, picture: undefined };
            menuSession = session;
            // Taken before the pause, because a paused game may draw nothing.
            session.game = await tryWithin(copyGame);
            session.picture = session.game && (await tryWithin(() => encodeGame(session.game)));
            // The menu can close again while the picture is taken.
            if (menuSession === session && session.resume) emulator.pause();
            reportMenu(true);
          },
          "menu-close": () => {
            menu.cancelBinding();
            if (menuSession && menuSession.resume) emulator.play();
            menuSession = null;
          },
          "menu-data": () => reportMenu(true),
          "pad-input": ([index, value]) => {
            if (!simulate) return;
            const autofire = index < 16 && emulator.isAutofireEnabled && emulator.isAutofireEnabled(0, index);
            if (!value && emulator.stopAutofire) emulator.stopAutofire(0, index);
            simulate(0, index, value);
            if (value && autofire) emulator.startAutofire(0, index, value);
          },
          "pad-watch": (value) => {
            watchPad = !!value;
            lit.clear();
          },
          "sync-settings": (patch) => {
            if (!patch || typeof patch !== "object") return;
            if (patch.options) {
              for (const name of Object.keys(patch.options)) {
                const value = patch.options[name];
                if (typeof value === "string" && emulator.frontend &&
                    typeof emulator.frontend.changeSettingOption === "function") {
                  emulator.frontend.changeSettingOption(name, value, true);
                  lastOptions[name] = value;
                }
              }
            }
            if (typeof patch.volume === "number" || typeof patch.muted === "boolean") {
              if (typeof patch.volume === "number") emulator.volume = patch.volume;
              const muted = typeof patch.muted === "boolean" ? patch.muted : !!emulator.muted;
              emulator.muted = muted;
              if (typeof emulator.setVolume === "function") emulator.setVolume(muted ? 0 : emulator.volume);
              window.__romWeaverMuted = !!emulator.muted;
              lastAudio = JSON.stringify(audioChange());
            }
            if (patch.controls && menu.commands["bind-reset-to"]) {
              menu.commands["bind-reset-to"](patch.controls);
              lastControls = serializeControls();
            }
          },
          ...menu.commands,
        };
        window.addEventListener("message", async (event) => {
          if (!emulator || event.source !== window.parent) return;
          const message = event.data;
          if (!message || message.source !== channel || message.gameId !== gameId) return;
          try {
            if (message.kind === "load-failed") {
              if (message.slot === hotkeyLoadSlot) hotkeyLoadSlot = null;
              post("slot-load-failed", { slot: message.slot });
              return;
            }
            if (message.kind === "load-state") {
              const { data, slot } = message;
              // The bridge script loads stored bytes. A slot the app does not hold may still be held by the core.
              const isHeld = !data && !!slot && !!quickLoadFromMemory &&
                emulator.gameManager.FS.analyzePath("/" + slot + "-quick.state").exists;
              if (isHeld) quickLoadFromMemory(slot);
              if (slot && slot === hotkeyLoadSlot) {
                hotkeyLoadSlot = null;
                post(data || isHeld ? "slot-loaded" : "slot-empty", { slot });
              }
              return;
            }
            if (message.kind !== "player-command" || !Object.hasOwn(commands, message.command)) return;
            const silent = message.command === "sync-settings" || message.command === "bind-reset-to";
            if (silent) suppressSettings = true;
            try {
              await commands[message.command](message.value);
            } finally {
              if (silent) suppressSettings = false;
            }
            if (message.command === "bind-reset-to") lastControls = serializeControls();
            // A moving stick sends many of these, and they change nothing that is reported.
            if (message.command === "pad-input") return;
            // EmulatorJS hears keys only on its own element. A press on the app's bar hands focus back.
            if (message.focus) emulator.frontend.elements.parent.focus({ preventScroll: true });
          } catch (error) {
            console.warn("EmulatorJS player command failed: " + message.command, error);
          }
          report();
          if (menuSession) reportMenu();
        });
        window.__romWeaverStartControls = (player) => {
          const manager = player && player.gameManager;
          if (!manager || typeof manager.getDiskCount !== "function") return;
          emulator = player;
          lastControls = serializeControls();
          // EmulatorJS has just drawn its cheat list, which gives the core the disabled cheats too.
          menu.applyCheats();
          const frontend = player.frontend;
          if (frontend && typeof frontend.changeSettingOption === "function") {
            const changeSettingOption = frontend.changeSettingOption;
            frontend.changeSettingOption = function (name, value, isDefault) {
              const result = changeSettingOption.apply(this, arguments);
              if (isDefault !== true && !suppressSettings) postOption(name, String(value));
              return result;
            };
          }
          if (frontend && typeof frontend.clearRemapTarget === "function") {
            const clearRemapTarget = frontend.clearRemapTarget;
            frontend.clearRemapTarget = function () {
              const wasRemapping = typeof frontend.isRemapping === "function" && frontend.isRemapping();
              const result = clearRemapTarget.apply(this, arguments);
              if (wasRemapping && !suppressSettings) postControls();
              return result;
            };
          }
          if (typeof player.setVolume === "function") {
            const setVolume = player.setVolume;
            player.setVolume = function () {
              const result = setVolume.apply(this, arguments);
              window.__romWeaverMuted = !!player.muted;
              if (!suppressSettings) postAudio();
              return result;
            };
          }
          document.documentElement.classList.add("rw-native-controls");
          window.addEventListener("pointermove", reportActivity, true);
          // EmulatorJS has no option to turn its right-click menu off. The press stops before reaching it.
          window.addEventListener(
            "contextmenu",
            (event) => {
              event.preventDefault();
              event.stopImmediatePropagation();
              // A touch screen sends this for a long press. Such a press holds a direction on its pad.
              if (!navigator.maxTouchPoints) post("menu-request");
            },
            true,
          );
          // The state hotkeys keep their state in memory, which a reload loses. Store it in the app's slot too.
          const quickSave = manager.quickSave;
          const quickLoad = manager.quickLoad;
          if (quickSave && quickLoad) {
            quickLoadFromMemory = (slot) => quickLoad.call(manager, slot);
            manager.quickSave = function (slot) {
              const saved = quickSave.apply(this, arguments);
              if (saved) saveState(Number(slot) || 1);
              else post("state-failed", { slot: Number(slot) || 1 });
              return saved;
            };
            manager.quickLoad = (slot) => {
              hotkeyLoadSlot = Number(slot) || 1;
              post("request-load-state", { slot: hotkeyLoadSlot });
            };
          }
          if (frontend) {
            // EmulatorJS's own messages say that an empty slot loaded.
            frontend.displayMessage = (text, _time, suffix) => {
              if (text === "SET SAVE STATE SLOT TO") post("slot-chosen", { slot: Number(suffix) });
            };
            // EmulatorJS writes the missing title of its drop panel as "undefined".
            const dropPanel = frontend.elements && frontend.elements.statePopupPanel;
            const dropTitle = dropPanel && dropPanel.parentElement && dropPanel.parentElement.querySelector("h4");
            if (dropTitle) dropTitle.remove();
          }
          const simulateInput = manager.simulateInput;
          if (simulateInput) {
            simulate = simulateInput.bind(manager);
            manager.simulateInput = function (port, index, value) {
              const remapped = inputRemap && Object.hasOwn(inputRemap, index) ? inputRemap[index] : index;
              const sentValue = remapped !== index ? (value ? 1 : 0) : value;
              // Inputs from 24 up are EmulatorJS's own, such as rewind.
              if (watchPad && port === 0 && remapped < 24 && lit.has(remapped) !== !!sentValue) {
                if (sentValue) lit.add(remapped);
                else lit.delete(remapped);
                post("pad-lights", { inputs: [...lit] });
              }
              return simulateInput.call(this, port, remapped, sentValue);
            };
          }
          setInterval(() => {
            keepMuted();
            report();
            // A gamepad press ends a binding in the frame, with no command from the app.
            if (menuSession) reportMenu();
          }, 500);
          keepMuted();
          report(true);
        };
      })();`;

export type { EmulatorPlayerCommand, EmulatorPlayerState, EmulatorSettingsChange, EmulatorSettingsSync };
export { HIDE_PLAYER_BUTTONS, PLAYER_CONTROLS_STYLE, createPlayerControlsScript };
