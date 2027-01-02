import zstdWasmUrl from "../rom-weaver-zstd.wasm?url";
import { createZstdCodec } from "../zstd-codec.ts";

type ZstdRequest =
  | { kind: "pack"; bytes: Uint8Array<ArrayBuffer>; level: number }
  | { kind: "unpack"; bytes: Uint8Array<ArrayBuffer> };

/**
 * `ready` or `unavailable` comes first, so the page keeps its bytes when the codec cannot load. `done` gives the
 * request's `bytes` back, so the page needs no copy of its own.
 */
type ZstdResponse =
  | { kind: "ready" }
  | { kind: "unavailable"; error: string }
  | { kind: "done"; bytes: Uint8Array<ArrayBuffer>; result?: Uint8Array<ArrayBuffer>; error?: string };

const post = (response: ZstdResponse, transfer: Transferable[] = []) => self.postMessage(response, { transfer });

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

const loadCodec = async () => {
  const response = await fetch(zstdWasmUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return createZstdCodec(await WebAssembly.compile(await response.arrayBuffer()));
};

const start = async () => {
  const codec = await loadCodec();
  self.onmessage = ({ data: request }: MessageEvent<ZstdRequest>) => {
    const { bytes } = request;
    try {
      const result = request.kind === "pack" ? codec.pack(bytes, request.level) : codec.unpack(bytes);
      post({ bytes, kind: "done", result }, [bytes.buffer, result.buffer]);
    } catch (error) {
      post({ bytes, error: describe(error), kind: "done" }, [bytes.buffer]);
    }
  };
  post({ kind: "ready" });
};

start().catch((error) => post({ error: describe(error), kind: "unavailable" }));

export type { ZstdRequest, ZstdResponse };
