/** The exports of rom-weaver-zstd.wasm (scripts/wasm/zstd-stream.c). */
type ZstdExports = {
  memory: WebAssembly.Memory;
  _initialize: () => void;
  part_bytes: () => number;
  input_address: () => number;
  output_address: () => number;
  start_packing: (level: number, size: number) => number;
  start_unpacking: () => number;
  unpacked_size: (length: number) => number;
  feed: (length: number) => void;
  input_left: () => number;
  output_bytes: () => number;
  pack_step: (isLast: number) => number;
  unpack_step: () => number;
};

type ZstdCodec = {
  pack: (bytes: Uint8Array, level: number) => Uint8Array<ArrayBuffer>;
  unpack: (bytes: Uint8Array) => Uint8Array<ArrayBuffer>;
};

const FAILED = -1;

const joinParts = (parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const joined = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
};

const createZstdCodec = (module: WebAssembly.Module): ZstdCodec => {
  // Only the C library asks for random bytes, to seed a check of its own.
  const imports = { wasi_snapshot_preview1: { random_get: () => 0 } };
  const zstd = new WebAssembly.Instance(module, imports).exports as unknown as ZstdExports;
  zstd._initialize();
  const partBytes = zstd.part_bytes();

  /** The codec can hold more output after it took the whole part. */
  const hasMore = (written: number) => zstd.input_left() > 0 || written === partBytes;

  /**
   * Gives `bytes` to the codec a part at a time, and each piece of output to `take`. `step` tells whether the part needs
   * another step. Returns whether the frame is complete.
   */
  const run = (
    bytes: Uint8Array,
    step: (isLast: boolean) => { result: number; isPartDone: (written: number) => boolean },
    take: (piece: Uint8Array) => void,
  ): boolean => {
    let result = 0;
    for (let at = 0; at < bytes.length; at += partBytes) {
      const part = bytes.subarray(at, at + partBytes);
      // A new view each time, because the memory can have grown.
      new Uint8Array(zstd.memory.buffer, zstd.input_address(), part.length).set(part);
      zstd.feed(part.length);
      const isLast = at + partBytes >= bytes.length;
      for (let isDone = false; !isDone;) {
        const taken = step(isLast);
        result = taken.result;
        if (result === FAILED) throw new Error("The Zstandard data is damaged or needs too much memory.");
        const written = zstd.output_bytes();
        if (written) take(new Uint8Array(zstd.memory.buffer, zstd.output_address(), written));
        isDone = taken.isPartDone(written);
      }
    }
    return result === 0;
  };

  return {
    pack: (bytes, level) => {
      if (zstd.start_packing(level, bytes.length)) throw new Error("Zstandard could not start.");
      const parts: Uint8Array[] = [];
      run(
        bytes,
        (isLast) => {
          const result = zstd.pack_step(isLast ? 1 : 0);
          return { isPartDone: (written) => (isLast ? result === 0 : !hasMore(written)), result };
        },
        (piece) => parts.push(piece.slice()),
      );
      return joinParts(parts);
    },
    unpack: (bytes) => {
      if (zstd.start_unpacking()) throw new Error("Zstandard could not start.");
      const head = bytes.subarray(0, 32);
      new Uint8Array(zstd.memory.buffer, zstd.input_address(), head.length).set(head);
      const size = zstd.unpacked_size(head.length);
      if (size < 0) throw new Error("The Zstandard data does not state its size.");
      const unpacked = new Uint8Array(size);
      let at = 0;
      const isComplete = run(
        bytes,
        () => {
          const result = zstd.unpack_step();
          // A step after the end of the frame would wait for another frame.
          return { isPartDone: (written) => result === 0 || !hasMore(written), result };
        },
        (piece) => {
          unpacked.set(piece, at);
          at += piece.length;
        },
      );
      if (!isComplete || at !== size) throw new Error("The Zstandard data is cut short.");
      return unpacked;
    },
  };
};

export { createZstdCodec };
