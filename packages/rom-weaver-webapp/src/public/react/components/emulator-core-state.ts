/**
 * Declares `takeCoreState(core)` inside a frame script, for states too large to copy whole.
 * It returns the state's address and size in the core's memory, or null while the core gives none.
 * The core owns that memory and frees it at the next call, so the caller MUST NOT free it.
 */
const TAKE_CORE_STATE_SCRIPT = `
        const takeCoreState = (core) => {
          const [size, address, made] = core.UTF8ToString(core._save_state_info()).split("|").map(Number);
          return made === 1 ? { address, size } : null;
        };`;

export { TAKE_CORE_STATE_SCRIPT };
