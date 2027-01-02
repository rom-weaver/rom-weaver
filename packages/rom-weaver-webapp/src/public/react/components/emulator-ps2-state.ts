const CORE_RUNNING = 2;
const STATE_POLL_MS = 50;
const STATE_LIMIT_MS = 30_000;
const CARD_STATUS_BUSY = 1;
// Short enough that this wait and the state fit in the time Stop gives a player to answer.
const CARD_LIMIT_MS = 20_000;

/**
 * Declares `window.__romWeaverOwnStates` in a PlayStation 2 player.
 *
 * The PS2 core has no part in EmulatorJS's save states, which are read in one call. Its own thread writes a state to
 * a file and reads one back, while the game goes on. The file is PCSX2's compressed `.p2s`. It holds no memory card.
 * The core takes one request at a time.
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
        // The core refuses a state for some seconds after a card write, and counts them only while the game runs.
        const finishCardWrite = async () => {
          if (!isWritingCard()) return;
          const emulator = window.EJS_emulator;
          const startedAt = performance.now();
          while (isWritingCard()) {
            if (performance.now() - startedAt > ${CARD_LIMIT_MS}) {
              throw new Error("The PS2 game did not finish writing its memory card");
            }
            if (emulator.paused) emulator.play();
            await wait();
          }
          emulator.pause();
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
          take: async () => {
            const { FS } = core();
            try {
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
