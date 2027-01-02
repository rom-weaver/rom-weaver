/**
 * Declares `takeCoreState(core)` inside a frame script, for states too large to copy whole.
 * It returns the state's address and size in the core's memory, or null while the core gives none.
 * The core owns that memory and frees it at the next call. The caller MUST NOT free it.
 */
const TAKE_CORE_STATE_SCRIPT = `
        const takeCoreState = (core) => {
          const [size, address, made] = core.UTF8ToString(core._save_state_info()).split("|").map(Number);
          return made === 1 ? { address, size } : null;
        };`;

/**
 * Declares `locateCoreState(info)` inside a frame script. `info` is the text of the core's `save_state_info`:
 * "size|address|1", or an error message first. It returns the state's place in the core's memory, and throws that
 * message when the core made no state.
 */
const LOCATE_CORE_STATE_SCRIPT = `
        const locateCoreState = (info) => {
          const [size, address, made] = info.split("|");
          if (made !== "1") throw new Error(size);
          const start = Number(address);
          return { start, end: start + Number(size) };
        };`;

export { LOCATE_CORE_STATE_SCRIPT, TAKE_CORE_STATE_SCRIPT };
