/** Checks of a game that may have been refused, `REFUSED_CHECK_MS` apart. */
const REFUSED_CHECKS = 3;
const REFUSED_CHECK_MS = 100;
/** A game that has not drawn a frame for this many ticks after an error has crashed. */
const CRASH_TICKS = 4;
const CRASH_TICK_MS = 500;

/**
 * Systems whose core refuses a file without telling EmulatorJS. RetroArch then runs an empty core, which has a
 * 320x240 picture and no state. These cores give a state as soon as they run, so the two signs together are certain.
 * The other systems report a refused file, have no sign of it, or can start without a state.
 */
const SYSTEMS_THAT_ALWAYS_GIVE_A_STATE: ReadonlySet<string> = new Set([
  "atari2600",
  "atari7800",
  "gb",
  "gba",
  "lynx",
  "nds",
  "nes",
  "ngp",
  "segaGG",
  "segaMD",
  "segaMS",
  "snes",
  "vb",
  "ws",
]);

/**
 * Tells the page how the player's start goes and when the game dies, so the page shows its own progress, start button
 * and errors in place of EmulatorJS's. It MUST be the last script that hooks the player, and run before `loader.js`.
 * The `gameIdLiteral` MUST already be a quoted script literal.
 */
const createPlayerStatusScript = ({ core, gameIdLiteral }: { core: string; gameIdLiteral: string }) => `
      (() => {
        const report = (kind, details) =>
          window.parent.postMessage({ source: "rom-weaver-emulator", kind, gameId: ${gameIdLiteral}, ...details }, "*");
        let running = false;
        let ended = false;
        const end = (kind, details) => {
          if (ended) return;
          ended = true;
          // Stop MUST NOT ask a dead player for its place.
          window.__romWeaverGameStarted = false;
          report(kind, details);
        };
        let lastProgress = "";
        const progress = (step, percent) => {
          const key = step + " " + percent;
          if (running || ended || key === lastProgress) return;
          lastProgress = key;
          report("player-progress", { step, percent });
        };
        const steps = { "Download Game Core": "download", "Decompress Game Core": "unpack" };
        const readPercent = (text) => {
          const match = /(\\d+)%/.exec(text || "");
          return match ? Math.min(100, Number(match[1])) : undefined;
        };
        const watchLoadingText = (frontend) => {
          const setLoadingText = frontend.setLoadingText;
          frontend.setLoadingText = function (label, suffix) {
            // EmulatorJS only shows this when a file that the core needs did not arrive.
            if (label === "Network Error") end("player-failed", { reason: "download" });
            else if (label) progress(steps[label] || "start", readPercent(suffix));
            return setLoadingText.apply(this, arguments);
          };
        };
        const failureReason = (message, emulator) => {
          if (/^(Error downloading|Network Error)/.test(String(message))) return "download";
          // The core exists by the time it is handed the game. Before that, the game is not the cause.
          return message === "Failed to start game" && emulator.Module ? "game" : "start";
        };
        const watchStartErrors = (emulator) => {
          const startGameError = emulator.startGameError;
          emulator.startGameError = function (message) {
            try {
              return startGameError.apply(this, arguments);
            } finally {
              end("player-failed", { reason: failureReason(message, this) });
            }
          };
          // The player can fail while it is still being made.
          if (emulator.failedToStart) end("player-failed", { reason: "start" });
        };
        const isRefused = (manager) => {
          if (!${SYSTEMS_THAT_ALWAYS_GIVE_A_STATE.has(core)}) return false;
          try {
            if (manager.getVideoDimensions("width") !== 320 || manager.getVideoDimensions("height") !== 240) return false;
          } catch {
            return false;
          }
          try {
            manager.getState();
            return false;
          } catch {
            return true;
          }
        };
        const settleStart = (manager, checksLeft) => {
          if (ended) return;
          if (!isRefused(manager)) {
            running = true;
            report("player-running");
          } else if (checksLeft > 1) {
            setTimeout(() => settleStart(manager, checksLeft - 1), ${REFUSED_CHECK_MS});
          } else {
            // Another try would end the same way.
            end("player-failed", { reason: "game", refused: true });
            manager.toggleMainLoop(0);
          }
        };
        // Not every error ends the game, so it counts as crashed only once its frames have stopped too.
        let crashTimer;
        const checkCrash = () => {
          const emulator = window.EJS_emulator;
          const manager = emulator && emulator.gameManager;
          if (!running || ended || crashTimer || !manager || typeof manager.getFrameNum !== "function") return;
          const readFrame = () => {
            try {
              return manager.getFrameNum();
            } catch {
              return -1;
            }
          };
          const frame = readFrame();
          // A core that does not count its frames always gives 0.
          if (frame === 0) return;
          let ticks = 0;
          crashTimer = setInterval(() => {
            const advances = readFrame() !== frame;
            if (!advances && (emulator.paused || document.hidden)) return;
            ticks += 1;
            if (!advances && ticks < ${CRASH_TICKS}) return;
            clearInterval(crashTimer);
            crashTimer = undefined;
            if (!advances) end("player-crashed");
          }, ${CRASH_TICK_MS});
        };
        window.addEventListener("error", checkCrash);
        window.addEventListener("unhandledrejection", checkCrash);
        // The event does not bubble. The core cannot bring back a lost picture.
        document.addEventListener("webglcontextlost", checkCrash, true);
        const watchAbort = (module) => {
          if (!module) return;
          const onAbort = module.onAbort;
          module.onAbort = function () {
            checkCrash();
            if (typeof onAbort === "function") onAbort.apply(this, arguments);
          };
        };
        let emulator;
        const previous = Object.getOwnPropertyDescriptor(window, "EJS_emulator");
        Object.defineProperty(window, "EJS_emulator", {
          configurable: true,
          get: () => emulator,
          set: (value) => {
            emulator = value;
            if (previous && previous.set) previous.set(value);
            if (!value || typeof value.on !== "function" || !value.frontend) return;
            watchLoadingText(value.frontend);
            watchStartErrors(value);
            // After the bridge has pressed the start button for a game that can start by itself.
            value.on("ready", () =>
              setTimeout(() => {
                if (!ended && document.querySelector(".ejs_start_button")) report("player-waiting");
              }, 0),
            );
            value.on("start", () => {
              watchAbort(value.Module);
              setTimeout(() => settleStart(value.gameManager, ${REFUSED_CHECKS}), 0);
            });
          },
        });
        progress("start");
      })();`;

export { createPlayerStatusScript };
