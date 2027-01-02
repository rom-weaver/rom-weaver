import { LOCATE_CORE_STATE_SCRIPT } from "./emulator-core-state.ts";
import { createRuntimeHook } from "./emulator-hook-script.ts";

/**
 * Frees each save state once its bytes are copied out of the core.
 *
 * The July 2026 EmulatorJS cores and our 3DS (Nintendo 3DS) core free the copied array, not the state.
 * [EmulatorJS/RetroArch e263662](https://github.com/EmulatorJS/RetroArch/commit/e263662) fixes this in the core.
 *
 * It MUST run before `loader.js`, and keeps the `EJS_Runtime` hook of earlier scripts.
 */
const FREE_READ_STATES_SCRIPT = `
      (() => {${LOCATE_CORE_STATE_SCRIPT}
        const freeReadStates = (module) => {
          if (typeof module.EmulatorJSGetState !== "function") return module;
          module.EmulatorJSGetState = () => {
            // The text sits on the core's stack. It MUST be read before any other call into the core. Reading it
            // also refreshes HEAPU8 after the core's memory grew.
            let state;
            try {
              state = locateCoreState(module.UTF8ToString(module._save_state_info()));
            } catch (error) {
              console.error("Failed to save state!", error.message);
              throw error;
            }
            const { start, end } = state;
            try {
              return module.HEAPU8.slice(start, end);
            } finally {
              module._free(start);
            }
          };
          return module;
        };
        const freeStatesAfterStart = (start) => (options) => start(options).then(freeReadStates);
        ${createRuntimeHook("freeStatesAfterStart")}
      })();`;

export { FREE_READ_STATES_SCRIPT };
