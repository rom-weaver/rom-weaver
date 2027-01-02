const CORE_RUNNING = 2;
const STATE_POLL_MS = 50;
const STATE_LIMIT_MS = 30_000;
const CARD_STATUS_BUSY = 1;
// The card and state waits MUST total less than Stop's answer limit.
const CARD_LIMIT_MS = 20_000;
const PAD_PORTS = 2;
/** RetroPad buttons and both sticks. */
const PAD_INPUTS = 24;

/**
 * Declares `window.__romWeaverOwnStates`, because EmulatorJS cannot read a PS2 state in one call.
 * The core's thread writes `.p2s` files without memory cards, one at a time.
 */
const PS2_STATE_SCRIPT = `
      (() => {
        const path = "/states/rom-weaver.p2s";
        const core = () => window.EJS_emulator.gameManager.Module;
        const isRunning = () => core()._pcsx2web_state() === ${CORE_RUNNING};
        const remove = (FS) => {
          if (FS.analyzePath(path).exists) FS.unlink(path);
        };
        const wait = () => new Promise((resolve) => setTimeout(resolve, ${STATE_POLL_MS}));
        const isWritingCard = () => core().HEAPU8[core()._pcsx2web_memcard_status()] & ${CARD_STATUS_BUSY};
        // Returns a function that restores sound and input.
        const hush = () => {
          const { functions, Module } = window.EJS_emulator.gameManager;
          const { simulateInput } = functions;
          for (let port = 0; port < ${PAD_PORTS}; port += 1) {
            for (let input = 0; input < ${PAD_INPUTS}; input += 1) simulateInput(port, input, 0);
          }
          functions.simulateInput = () => {};
          const gains = (Module.AL?.currentCtx?.sources ?? []).map(({ gain }) => gain.gain);
          const volumes = gains.map((gain) => gain.value);
          for (const gain of gains) gain.value = 0;
          return () => {
            functions.simulateInput = simulateInput;
            gains.forEach((gain, index) => {
              gain.value = volumes[index];
            });
          };
        };
        // After a card write, the core refuses states until the game runs some seconds.
        // So this wait runs the game behind a still picture.
        const finishCardWrite = async () => {
          if (!isWritingCard()) return;
          const emulator = window.EJS_emulator;
          const startedAt = performance.now();
          const endHush = hush();
          try {
            while (isWritingCard()) {
              if (performance.now() - startedAt > ${CARD_LIMIT_MS}) {
                throw new Error("The PS2 game did not finish writing its memory card");
              }
              if (emulator.paused) emulator.play();
              await wait();
            }
          } finally {
            emulator.pause();
            endHush();
          }
        };
        // Each finished request changes the result. Its lowest bit says whether the request worked.
        const run = async (name) => {
          const module = core();
          const before = module._pcsx2web_state_result();
          if (module.ccall(name, "number", ["string"], [path]) !== 0) throw new Error("The PS2 core is not running");
          const startedAt = performance.now();
          while (module._pcsx2web_state_result() === before) {
            if (performance.now() - startedAt > ${STATE_LIMIT_MS}) throw new Error("The PS2 core did not answer");
            await wait();
          }
          if (!(module._pcsx2web_state_result() & 1)) throw new Error("The PS2 core refused the state");
        };
        window.__romWeaverOwnStates = {
          isRunning,
          // With isWanted, the page takes it by itself. That call MUST NOT make the game look paused.
          take: async (isWanted) => {
            const { FS } = core();
            try {
              if (isWanted && isWritingCard()) throw new Error("The PS2 game still writes its memory card");
              await finishCardWrite();
              await run("pcsx2web_save_state");
              return FS.readFile(path);
            } finally {
              remove(FS);
            }
          },
          load: async (bytes) => {
            const { FS } = core();
            if (!FS.analyzePath("/states").exists) FS.mkdir("/states");
            FS.writeFile(path, bytes);
            try {
              await run("pcsx2web_load_state");
            } finally {
              remove(FS);
            }
          },
        };
      })();`;

export { PS2_STATE_SCRIPT };
