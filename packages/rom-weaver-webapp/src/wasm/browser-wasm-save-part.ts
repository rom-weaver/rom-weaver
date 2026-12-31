// The production build cuts the code that only save commands use out of rom-weaver-app.wasm, into
// rom-weaver-save.wasm (scripts/wasm/split-save-part.mjs). Both parts run as one program: the save part
// uses the memory, tables, and functions of the app module's instance.

import { DEFAULT_BROWSER_SAVE_WASM_URL } from "./browser-opfs-runtime-env.ts";

export type SavePartSource = {
  /** Compiled save part. Without it, the first call into the part loads `saveWasmUrl`. */
  saveModule?: WebAssembly.Module;
  saveWasmUrl?: string;
};

const PLACEHOLDER_NAMESPACE = /^placeholder\./;

/**
 * Loads the save part in the middle of a call. WASM code cannot wait for a promise, so this blocks the worker.
 * Save commands bring their part, so this is for other code that shares a function with a save type.
 */
const loadSavePartNow = (url: string): WebAssembly.Module => {
  const request = new XMLHttpRequest();
  request.open("GET", url, false);
  request.responseType = "arraybuffer";
  request.send();
  if (request.status !== 200) throw new Error(`failed to load ${url}: HTTP ${request.status}`);
  return new WebAssembly.Module(request.response as ArrayBuffer);
};

/**
 * Connects the save part to an instance of the app module. The app module calls the part through a table
 * that starts with one imported placeholder in each slot. The part's own functions replace them all.
 */
export const createSavePartLink = (
  moduleImports: WebAssembly.ModuleImportDescriptor[],
  { saveModule, saveWasmUrl = DEFAULT_BROWSER_SAVE_WASM_URL }: SavePartSource,
  trace: (line: string) => void,
) => {
  const placeholders = moduleImports.filter(({ module }) => PLACEHOLDER_NAMESPACE.test(module));
  let appExports: WebAssembly.Exports | undefined;

  const link = (module: WebAssembly.Module): WebAssembly.Table => {
    if (!appExports) throw new Error("the save part was called before the app module started");
    new WebAssembly.Instance(module, { app: appExports as WebAssembly.ModuleImports });
    const table = Object.values(appExports).find(
      (entry): entry is WebAssembly.Table => entry instanceof WebAssembly.Table && entry.length === placeholders.length,
    );
    if (!table) throw new Error("the app module does not export the save part's table");
    trace("[browser-opfs] save part connected");
    return table;
  };

  const imports: WebAssembly.Imports = {};
  for (const { module, name } of placeholders) {
    imports[module] ??= {};
    imports[module][name] = (...args: unknown[]) => {
      const linked = link(saveModule ?? loadSavePartNow(saveWasmUrl)).get(Number(name));
      return linked(...args);
    };
  }

  return {
    /** MUST run before the instance starts. */
    attach: (instance: WebAssembly.Instance) => {
      appExports = instance.exports;
      if (saveModule && placeholders.length > 0) link(saveModule);
    },
    /** Placeholder imports for the app module. Empty for a development build, which stays in one piece. */
    imports,
  };
};
