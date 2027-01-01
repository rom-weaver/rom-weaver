import { afterEach, describe, expect, it, vi } from "vitest";
import { createSavePartLink } from "../../src/wasm/browser-wasm-save-part.ts";

const decode = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

// A module that wasm-split cut in two with the namespaces of scripts/wasm/split-save-part.mjs.
// `total(n)` is (n + 1) * 10. The save part multiplies, and it calls the app module to add.
const APP_BYTES = decode(
  "AGFzbQEAAAABBgFgAX8BfwIaARRwbGFjZWhvbGRlci5kZWZlcnJlZAEwAAADBAMAAAAECAJwAQEBcAABBQMBAAEHIwUGbWVtb3J5AgAGc2hhcmVkAAIFdG90YWwAAwFhAAEBYgEBCQkBAgFBAAsAAQAKGgMHACAAQQFqCwYAIAAQAQsJACAAQQARAAEL",
);
const SAVE_PART_BYTES = decode("AGFzbQEAAAABBgFgAX8BfwITAgNhcHABYQAAA2FwcAFiAXAAAQMCAQAJBwEAQQALAQEKCwEJACAAEABBCmwL");
const trace = vi.fn();
const EMPTY_BYTES = Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0);

type AppExports = { shared: (value: number) => number; total: (value: number) => number };

const startApp = (source: Parameters<typeof createSavePartLink>[1]) => {
  const module = new WebAssembly.Module(APP_BYTES);
  const link = createSavePartLink(WebAssembly.Module.imports(module), source, trace);
  const instance = new WebAssembly.Instance(module, link.imports);
  link.attach(instance);
  return instance.exports as AppExports;
};

/** Answers the synchronous request that a worker makes in the middle of a call. */
const stubRequest = (status: number) => {
  const open = vi.fn();
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      open = open;
      response = SAVE_PART_BYTES.buffer;
      responseType = "";
      send = vi.fn();
      status = status;
    },
  );
  return open;
};

afterEach(() => {
  trace.mockClear();
  vi.unstubAllGlobals();
});

describe("createSavePartLink", () => {
  it("connects a compiled save part before the run starts", () => {
    const open = stubRequest(200);
    const app = startApp({ saveModule: new WebAssembly.Module(SAVE_PART_BYTES) });
    expect(app.total(4)).toBe(50);
    expect(open).not.toHaveBeenCalled();
  });

  it("loads the part once when code calls into it without one", () => {
    const open = stubRequest(200);
    const app = startApp({ saveWasmUrl: "/save.wasm" });
    expect(app.shared(4)).toBe(5);
    expect(open).not.toHaveBeenCalled();
    expect([app.total(4), app.total(9)]).toEqual([50, 100]);
    expect(trace).toHaveBeenCalledExactlyOnceWith("[browser-opfs] save part connected");
    expect(open).toHaveBeenCalledExactlyOnceWith("GET", "/save.wasm", false);
  });

  it("fails the call when the part does not load", () => {
    stubRequest(404);
    expect(() => startApp({ saveWasmUrl: "/save.wasm" }).total(4)).toThrow("failed to load /save.wasm: HTTP 404");
  });

  it("does nothing for a development build, which stays in one piece", () => {
    const module = new WebAssembly.Module(EMPTY_BYTES);
    const link = createSavePartLink([], { saveModule: module }, trace);
    expect(link.imports).toEqual({});
    expect(() => link.attach(new WebAssembly.Instance(module))).not.toThrow();
  });
});
