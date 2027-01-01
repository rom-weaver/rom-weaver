import { PS2_CORE } from "./emulatorjs.ts";

/** These cores say in their own way that they refused a game. */
const CORES_WITH_OWN_REPORT: ReadonlySet<string> = new Set(["3ds", "dolphin", PS2_CORE]);

/**
 * Fails the start of a game that the core refuses. RetroArch goes on with an empty core and a black picture. With
 * FCEUmm and Mupen64Plus, the page also crashes when EmulatorJS asks that core for its options or resets its cheats.
 *
 * It MUST run after the core log script, whose `EJS_Runtime` hook it keeps, and before `loader.js`.
 */
const createRefusedGameScript = (core: string) =>
  CORES_WITH_OWN_REPORT.has(core)
    ? ""
    : `
      (() => {
        const refusal = /\\[ERROR\\] \\[Content\\]:? Failed to load content/;
        const previous = Object.getOwnPropertyDescriptor(window, "EJS_Runtime");
        // RetroArch prints nothing without \`-v\`. Without the core log, only its errors are needed.
        const printErrors = (FS) => {
          const path = "/home/web_user/.config/retroarch/retroarch.cfg";
          FS.writeFile(path, FS.readFile(path, { encoding: "utf8" }) + "frontend_log_level = 3\\nlibretro_log_level = 3\\n");
        };
        const startCore = (start) => (options) => {
          let refused = false;
          const watch = (print) => (text) => {
            if (typeof text === "string" && refusal.test(text)) refused = true;
            if (typeof print === "function") print(text);
          };
          options.print = watch(options.print);
          options.printErr = watch(options.printErr);
          return start(options).then((module) => {
            const callMain = module.callMain;
            module.callMain = (args) => {
              if (!window.__romWeaverLogsCore) {
                try {
                  printErrors(module.FS);
                } catch (error) {
                  console.warn("Could not set the core's log level", error);
                }
              }
              const result = callMain.call(module, args.includes("-v") ? args : ["-v", ...args]);
              if (!refused) return result;
              window.__romWeaverGameRefused = true;
              if (typeof module.pauseMainLoop === "function") module.pauseMainLoop();
              // EmulatorJS builds its settings menu for a failed start too, and would ask the empty core for its options.
              const manager = window.EJS_emulator && window.EJS_emulator.gameManager;
              if (manager) manager.getCoreOptions = () => "";
              // EmulatorJS catches this and reports a failed start.
              throw new Error("The core refused the game");
            };
            return module;
          });
        };
        let runtime;
        Object.defineProperty(window, "EJS_Runtime", {
          configurable: true,
          get: () => runtime,
          set: (value) => {
            runtime = value;
            if (previous && previous.set) {
              previous.set(value);
              runtime = previous.get();
            }
            if (typeof runtime === "function") runtime = startCore(runtime);
          },
        });
      })();`;

export { createRefusedGameScript };
