/**
 * Declares `takeCoreState(core)` inside a frame script, for a core whose state is too large to copy whole. It gives the
 * state's place in the core's memory, which the caller MUST free, or null while the core gives none.
 */
const TAKE_CORE_STATE_SCRIPT = `
        const takeCoreState = (core) => {
          const [size, address, made] = core.UTF8ToString(core._save_state_info()).split("|").map(Number);
          return made === 1 ? { address, size } : null;
        };`;

export { TAKE_CORE_STATE_SCRIPT };
