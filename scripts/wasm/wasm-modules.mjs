// The WASM files that one build emits. wasm-split cuts them from one Cargo build (split-save-part.mjs).
// The save part holds the code that only save commands use, and it runs on top of the app module.
export const WASM_APP_MODULE = "rom-weaver-app.wasm";
export const WASM_SAVE_PART = "rom-weaver-save.wasm";
export const WASM_MODULES = [WASM_APP_MODULE, WASM_SAVE_PART];

/** `name` plus `suffix` for both files, such as both `.br` sidecars. */
export const wasmModuleFiles = (suffix = "") => WASM_MODULES.map((name) => `${name}${suffix}`);
