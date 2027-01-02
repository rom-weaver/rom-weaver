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
 * Declares `locateCoreState(info)` in a frame script, which returns the state's `{ start, end }` range.
 * `info` is the core's `save_state_info` text: "size|address|1", or an error message that it throws.
 */
const LOCATE_CORE_STATE_SCRIPT = `
        const locateCoreState = (info) => {
          const [size, address, made] = info.split("|");
          if (made !== "1") throw new Error(size);
          const start = Number(address);
          return { start, end: start + Number(size) };
        };`;

export { LOCATE_CORE_STATE_SCRIPT, TAKE_CORE_STATE_SCRIPT };
