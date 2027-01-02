// The WASM files that one build emits. The zstd module stands alone (build-zstd.mjs). wasm-split cuts the other two from one Cargo build (split-save-part.mjs).
// The save part holds save-only code and runs on top of the app module.
export const WASM_APP_MODULE = "rom-weaver-app.wasm";
export const WASM_SAVE_PART = "rom-weaver-save.wasm";
export const WASM_ZSTD_MODULE = "rom-weaver-zstd.wasm";
/** The two parts of the program, which share one memory. */
export const WASM_PROGRAM_MODULES = [WASM_APP_MODULE, WASM_SAVE_PART];
export const WASM_MODULES = [...WASM_PROGRAM_MODULES, WASM_ZSTD_MODULE];

/** `name` plus `suffix` for every file, such as the `.br` sidecars. */
export const wasmModuleFiles = (suffix = "") => WASM_MODULES.map((name) => `${name}${suffix}`);
