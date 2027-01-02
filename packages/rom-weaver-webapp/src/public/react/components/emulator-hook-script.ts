/**
 * Run `body` each time the player is set on `window.EJS_emulator`, with the player in `value`. Hooks that earlier
 * scripts installed run first.
 */
const createEmulatorHook = (body: string) => `let emulator;
        const previous = Object.getOwnPropertyDescriptor(window, 'EJS_emulator');
        Object.defineProperty(window, 'EJS_emulator', {
          configurable: true,
          get: () => emulator,
          set: (value) => {
            emulator = value;
            if (previous && previous.set) previous.set(value);
${body}          },
        });`;

/**
 * Pass each `window.EJS_Runtime` set from now on through `wrapName`, a function in the enclosing script that takes the
 * core's start function and returns its replacement. Hooks that earlier scripts installed apply first.
 */
const createRuntimeHook = (wrapName: string) => `let runtime;
        const previous = Object.getOwnPropertyDescriptor(window, "EJS_Runtime");
        Object.defineProperty(window, "EJS_Runtime", {
          configurable: true,
          get: () => runtime,
          set: (value) => {
            runtime = value;
            if (previous && previous.set) {
              previous.set(value);
              runtime = previous.get();
            }
            if (typeof runtime === "function") runtime = ${wrapName}(runtime);
          },
        });`;

export { createEmulatorHook, createRuntimeHook };
