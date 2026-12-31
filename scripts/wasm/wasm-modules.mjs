// The WASM modules that one build emits. Each is an example target of rom-weaver-cli.
// The app module runs every command except the save commands, which run in the save module.
export const WASM_APP_MODULE = "rom-weaver-app.wasm";
export const WASM_SAVE_MODULE = "rom-weaver-save.wasm";
export const WASM_MODULES = [WASM_APP_MODULE, WASM_SAVE_MODULE];

/** `name` plus `suffix` for every module, such as every `.br` sidecar. */
export const wasmModuleFiles = (suffix = "") => WASM_MODULES.map((name) => `${name}${suffix}`);

/** Cargo arguments that build every module. */
export const WASM_EXAMPLE_ARGS = WASM_MODULES.flatMap((name) => ["--example", name.replace(/\.wasm$/, "")]);
