/**
 * Frees each save state after its bytes are copied out of the core.
 *
 * The cores we ship from EmulatorJS's July 2026 build, and our 3DS core, allocate a state for every read and give the
 * page its address. Their own `EmulatorJSGetState` then frees the copied array instead of that address, so each read
 * keeps one state in the core's memory for good: about 4 MB for a PlayStation game. EmulatorJS/RetroArch e263662
 * fixes this in the core. It frees the same way, so this script also fits a core with that fix.
 *
 * The GameCube and PlayStation 2 cores have no such function. They own their state and free it at the next read.
 *
 * It MUST run before `loader.js`, and keeps the `EJS_Runtime` hook of earlier scripts.
 */
const FREE_READ_STATES_SCRIPT = `
      (() => {
        const previous = Object.getOwnPropertyDescriptor(window, "EJS_Runtime");
        const freeReadStates = (module) => {
          if (typeof module.EmulatorJSGetState !== "function") return module;
          module.EmulatorJSGetState = () => {
            // The text sits on the core's stack, so it MUST be read before any other call into the core. Reading it
            // also refreshes HEAPU8 after the core's memory grew.
            const [size, address, made] = module.UTF8ToString(module._save_state_info()).split("|");
            if (made !== "1") {
              console.error("Failed to save state!", size);
              throw new Error(size);
            }
            const start = Number(address);
            try {
              return module.HEAPU8.slice(start, start + Number(size));
            } finally {
              module._free(start);
            }
          };
          return module;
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
            if (typeof runtime !== "function") return;
            const start = runtime;
            runtime = (options) => start(options).then(freeReadStates);
          },
        });
      })();`;

export { FREE_READ_STATES_SCRIPT };
