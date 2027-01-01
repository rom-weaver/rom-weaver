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

export { createEmulatorHook };
