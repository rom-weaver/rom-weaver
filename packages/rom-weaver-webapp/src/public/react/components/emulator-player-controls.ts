/**
 * The frame half of the app's player controls. The page sends `player-command` messages and the frame answers with
 * `player-state`, so EmulatorJS's own hotkeys, gamepads and menus keep the app's bar correct.
 */

import { PLAYER_MENU_SCRIPT } from "./emulator-player-menu-script.ts";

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
  disc: number;
  discCount: number;
  rewind: boolean;
  /** The "Save State Location" setting asks Save for a file instead of a slot. */
  stateDownload: boolean;
  recording: boolean;
};

type EmulatorPlayerCommand =
  | "pause"
  | "play"
  | "restart"
  | "volume"
  | "mute"
  | "fast-forward"
  | "fast-forward-ratio"
  | "slow-motion"
  | "slow-motion-ratio"
  | "rewind"
  | "rewind-setting"
  | "disc"
  | "shader"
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
  | "bind-clear-all"
  | "autofire"
  | "gamepad"
  | "cheat-add"
  | "cheat-toggle"
  | "cheat-remove";

/**
 * The app draws every menu, so EmulatorJS's own are hidden. The class is set only once a game runs, so a failed start
 * keeps EmulatorJS's recovery menu. On a sideways touch screen the picture stays clear of the on-screen buttons.
 */
const PLAYER_CONTROLS_STYLE = `
      html.rw-native-controls #game .ejs_menu_bar,html.rw-native-controls #game .ejs_context_menu{display:none!important}
      html.rw-native-controls #game .ejs_virtualGamepad_open{display:none!important}
      @media (orientation:landscape) and (pointer:coarse){html.rw-touch-pad #game .ejs_canvas{left:min(160px,20%);width:calc(100% - 2 * min(160px,20%))}}`;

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

/**
 * EmulatorJS turns its on-screen gamepad on only for a phone's user agent, and an iPad sends a computer's. A touch
 * screen gets it by default here. A choice made in the settings still wins.
 */
const SHOW_TOUCH_GAMEPAD = `
      if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) EJS_defaultOptions = { ...(typeof EJS_defaultOptions === "object" ? EJS_defaultOptions : {}), "virtual-gamepad": "enabled" };`;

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
  takesStopState = true,
}: {
  gameIdLiteral: string;
  gameLabelLiteral: string;
  showSaveInterval: boolean;
  /** Stop, Restart and Load keep the place they leave, unless the core's state is too large for that. */
  takesStopState?: boolean;
}) => `
      (() => {
        const channel = "rom-weaver-emulator";
        const gameId = ${gameIdLiteral};
        const gameLabel = ${gameLabelLiteral};
        const post = (kind, extra) => window.parent.postMessage({ source: channel, kind, gameId, ...extra }, "*");
        let emulator = null;
        let lastState = "";
        let quickLoadFromMemory = null;
        let recorder = null;
        // Set while the app's menu is open: whether the game was running, and the picture it showed.
        let menuSession = null;
        let lastMenu = "";
${PLAYER_MENU_SCRIPT}
        const menu = createPlayerMenu(() => emulator, { showSaveInterval: ${showSaveInterval} });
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
            // A core without these features hides EmulatorJS's settings for them. The list's own includes() names rows.
            canChangeSpeed: !Array.prototype.includes.call(
              (emulator.config && emulator.config.hideSettings) || [],
              "fastForward",
            ),
            disc: discCount > 1 ? manager.getCurrentDisk() : 0,
            discCount: discCount > 1 ? discCount : 1,
            rewind: !!emulator.rewindEnabled,
            stateDownload: emulator.getSettingValue("save-state-location") === "download",
            recording: !!recorder,
          };
        };
        const report = (force) => {
          try {
            const state = readState();
            const touchPad = !!(emulator.touch || emulator.hasTouchScreen) && emulator.getSettingValue("virtual-gamepad") !== "disabled";
            document.documentElement.classList.toggle("rw-touch-pad", touchPad);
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
        // The N64, PlayStation and PSP cores of the EmulatorJS 2026-07-25 build tell where a state is from a dead
        // stack buffer, so their getState throws. The state is still written, as a RASTATE block in their memory.
        const statesAt = (heap) => {
          const words = new Uint32Array(heap.buffer, 0, heap.length >>> 2);
          const found = [];
          // "RAST", then "ATE" and a version byte. Allocations start on multiples of eight bytes.
          for (let word = 0; word < words.length; word += 2) {
            if (words[word] === 0x54534152 && (words[word + 1] & 0xffffff) === 0x455441) found.push(word * 4);
          }
          return found;
        };
        const readWrittenState = (core) => {
          const before = new Set(statesAt(core.HEAPU8));
          // Reading the string also brings a threaded core's view of its memory up to date.
          core.UTF8ToString(core._save_state_info());
          const heap = core.HEAPU8;
          const at = statesAt(heap).find((address) => !before.has(address));
          if (at === undefined) throw new Error("The core wrote no state");
          const view = new DataView(heap.buffer);
          // Blocks of a four letter name, a length and that many bytes padded to eight, up to "END ".
          let end = at + 8;
          let name = 0;
          while (name !== 0x20444e45 && end + 8 <= heap.length) {
            name = view.getUint32(end, true);
            end += 8 + Math.ceil(view.getUint32(end + 4, true) / 8) * 8;
          }
          if (name !== 0x20444e45 || end > heap.length) throw new Error("The core's state has no end");
          const data = heap.slice(at, end);
          core._free(at);
          return data;
        };
        let readsWrittenState = false;
        const takeState = () => {
          const manager = emulator.gameManager;
          if (!readsWrittenState) {
            try {
              // A copy, because the core may reuse the memory.
              return new Uint8Array(manager.getState());
            } catch (error) {
              if (!manager.Module || !manager.Module._save_state_info) throw error;
              console.warn("Reading the state from the core's memory", error);
              readsWrittenState = true;
            }
          }
          return readWrittenState(manager.Module);
        };
        const saveState = async (slot) => {
          let data;
          try {
            data = takeState();
          } catch (error) {
            console.warn("Could not save the state", error);
            post("state-failed", { slot });
            return;
          }
          // A state without its picture is still a state. A paused game may draw nothing, so the menu's picture stands.
          const thumbnail = (menuSession && menuSession.picture) || (await tryWithin(takeGamePicture));
          post("save-state", { data, slot, thumbnail, gameName: gameId, gameLabel });
        };
        // The page calls this as it removes the player. It MUST wait for the picture first.
        window.__romWeaverTakeStopState = () => {
          if (!${takesStopState} || !emulator || !window.__romWeaverCanStop() || !emulator.gameManager.supportsStates())
            return null;
          const data = takeState();
          const thumbnail = Promise.resolve((menuSession && menuSession.picture) || tryWithin(takeGamePicture));
          return { data, gameName: gameId, gameLabel, thumbnail };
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
          "fast-forward-ratio": (value) => emulator.frontend.changeSettingOption("ff-ratio", value),
          "slow-motion": (value) => {
            emulator.isSlowMotion = !!value;
            emulator.gameManager.toggleSlowMotion(value ? 1 : 0);
          },
          "slow-motion-ratio": (value) => emulator.frontend.changeSettingOption("sm-ratio", value),
          // Button 28 is EmulatorJS's rewind input, which runs only while held.
          rewind: (value) => emulator.gameManager.simulateInput(0, 28, value ? 1 : 0),
          "rewind-setting": (value) => {
            emulator.frontend.changeSettingOption("rewindEnabled", value ? "enabled" : "disabled");
            emulator.saveSettings();
          },
          disc: (value) => {
            if (value !== emulator.gameManager.getCurrentDisk()) emulator.gameManager.setCurrentDisk(value);
          },
          shader: (value) => emulator.frontend.changeSettingOption("shader", value),
          "save-state": (slot) => saveState(slot),
          "download-state": () => post("state-download", { data: takeState() }),
          "load-state": (slot) => post("request-load-state", { slot }),
          screenshot: async () => {
            const shot = await takeScreenshot(menuSession && menuSession.game);
            post("screenshot", { data: shot.screenshot, format: shot.format });
          },
          record: (value) => {
            if (!value && recorder) {
              recorder.stop();
              recorder = null;
            } else if (value && !recorder) {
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
          ...menu.commands,
        };
        window.addEventListener("message", async (event) => {
          if (!emulator || event.source !== window.parent) return;
          const message = event.data;
          if (!message || message.source !== channel || message.gameId !== gameId) return;
          try {
            // The bridge script loads stored bytes. A slot the app does not hold may still be held by the core.
            if (message.kind === "load-state" && !message.data && message.slot) {
              const path = "/" + message.slot + "-quick.state";
              if (quickLoadFromMemory && emulator.gameManager.FS.analyzePath(path).exists) quickLoadFromMemory(message.slot);
              return;
            }
            if (message.kind !== "player-command" || !Object.hasOwn(commands, message.command)) return;
            await commands[message.command](message.value);
            // EmulatorJS hears keys only on its own element, so a press on the app's bar hands focus back.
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
          document.documentElement.classList.add("rw-native-controls");
          window.addEventListener("pointermove", reportActivity, true);
          // EmulatorJS has no option that turns its right-click menu off, so the press stops before it gets there.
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
              return saved;
            };
            manager.quickLoad = (slot) => post("request-load-state", { slot: Number(slot) || 1 });
          }
          // EmulatorJS hides the gamepad on a timer after a resize, which can land after the gamepad was shown.
          setTimeout(() => {
            const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
            const frontend = player.frontend;
            if (touch && frontend.toggleVirtualGamepad && player.getSettingValue("virtual-gamepad") !== "disabled") {
              frontend.toggleVirtualGamepad(true);
            }
          }, 400);
          setInterval(() => {
            report();
            // A gamepad press ends a binding in the frame, with no command from the app.
            if (menuSession) reportMenu();
          }, 500);
          report(true);
        };
      })();`;

export type { EmulatorPlayerCommand, EmulatorPlayerState };
export { HIDE_PLAYER_BUTTONS, PLAYER_CONTROLS_STYLE, SHOW_TOUCH_GAMEPAD, createPlayerControlsScript };
