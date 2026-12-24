/**
 * Drop-in replacement for EmulatorJS's `extract7z.js`.
 * It reads Copy, LZMA, and LZMA2 archives with one coder per folder.
 */

// Property IDs from https://py7zr.readthedocs.io/en/latest/archive_format.html
const ID = {
  end: 0,
  header: 1,
  mainStreams: 4,
  files: 5,
  packInfo: 6,
  unpackInfo: 7,
  subStreams: 8,
  size: 9,
  crc: 10,
  folder: 11,
  unpackSize: 12,
  unpackStreamCount: 13,
  emptyStream: 14,
  emptyFile: 15,
  names: 17,
  encodedHeader: 23,
};
const COPY_METHOD = "00";
const DECODER_METHODS = { "030101": 1, 21: 2 };
const SIGNATURE_HEADER_BYTES = 32;
const MAX_HEAP_BYTES = 0xffff0000;
const MESSAGE = { failed: 0, done: 1, file: 2, progress: 4 };

const fail = (reason) => {
  throw new Error(`7z: ${reason}`);
};

const wasmBytes = Uint8Array.from(atob("@@WASM@@"), (character) => character.charCodeAt(0));
const decoder = new WebAssembly.Instance(new WebAssembly.Module(wasmBytes), {
  env: {
    progress: (current, total) => postMessage({ current: current >>> 0, t: MESSAGE.progress, total: total >>> 0 }),
  },
}).exports;

/** Read decoder memory through a new view, because growing it detaches earlier views. */
const heap = () => new Uint8Array(decoder.memory.buffer);

const allocate = (byteLength) => {
  // A larger number would wrap to a small one at the 32-bit WebAssembly boundary.
  if (byteLength > MAX_HEAP_BYTES) fail("too large");
  return decoder.alloc(byteLength || 1) >>> 0 || fail("out of memory");
};

const copyToHeap = (bytes) => {
  const pointer = allocate(bytes.length);
  heap().set(bytes, pointer);
  return pointer;
};

const checkCrc = (pointer, byteLength, expected) => {
  if (expected !== null && decoder.crc(pointer, byteLength) >>> 0 !== expected) fail("checksum mismatch");
};

class HeaderReader {
  #bytes;
  #offset = 0;

  constructor(bytes) {
    this.#bytes = bytes;
  }

  bytes(length) {
    const end = this.#offset + length;
    if (end > this.#bytes.length) fail("truncated header");
    const taken = this.#bytes.subarray(this.#offset, end);
    this.#offset = end;
    return taken;
  }

  byte() {
    return this.bytes(1)[0];
  }

  uint32() {
    const [a, b, c, d] = this.bytes(4);
    return (a | (b << 8) | (c << 16) | (d << 24)) >>> 0;
  }

  /** The count of leading one bits in the first byte is the count of little-endian bytes that follow. */
  number() {
    const first = this.byte();
    const extraBytes = Math.clz32(~(first << 24));
    let value = 0;
    for (let index = 0; index < extraBytes; index += 1) value += this.byte() * 2 ** (8 * index);
    const highBits = extraBytes < 8 ? first & (0x7f >> extraBytes) : 0;
    return value + highBits * 2 ** (8 * extraBytes);
  }

  /** Every counted item takes at least one header bit, so a larger count is damage. */
  count() {
    const count = this.number();
    if (count > this.#bytes.length * 8) fail("bad count");
    return count;
  }

  bits(length) {
    const packed = this.bytes(Math.ceil(length / 8));
    return Array.from({ length }, (_, index) => (packed[index >> 3] & (0x80 >> (index & 7))) !== 0);
  }

  crcs(length) {
    const allDefined = this.byte() !== 0;
    const defined = allDefined ? Array(length).fill(true) : this.bits(length);
    return defined.map((isDefined) => (isDefined ? this.uint32() : null));
  }

  expect(id) {
    if (this.number() !== id) fail(`expected property ${id}`);
  }
}

const readPackInfo = (reader) => {
  const position = reader.number();
  const count = reader.count();
  let sizes = [];
  for (let id = reader.number(); id !== ID.end; id = reader.number()) {
    if (id === ID.size) sizes = Array.from({ length: count }, () => reader.number());
    else if (id === ID.crc) reader.crcs(count);
    else fail("bad pack info");
  }
  return { position, sizes };
};

const readFolder = (reader) => {
  if (reader.number() !== 1) fail("unsupported coder chain");
  const flags = reader.byte();
  const idLength = flags & 0x0f;
  const isComplex = (flags & 0x10) !== 0;
  const hasProperties = (flags & 0x20) !== 0;
  if (isComplex || flags & 0x80) fail("unsupported coder");
  const method = Array.from(reader.bytes(idLength), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const properties = hasProperties ? reader.bytes(reader.number()) : new Uint8Array(0);
  return { crc: null, method, properties, size: 0 };
};

const readFolders = (reader) => {
  reader.expect(ID.folder);
  const count = reader.count();
  if (reader.byte() !== 0) fail("external folders");
  const folders = Array.from({ length: count }, () => readFolder(reader));
  reader.expect(ID.unpackSize);
  for (const folder of folders) folder.size = reader.number();
  for (let id = reader.number(); id !== ID.end; id = reader.number()) {
    if (id !== ID.crc) fail("bad folder info");
    const crcs = reader.crcs(count);
    for (const [index, folder] of folders.entries()) folder.crc = crcs[index];
  }
  return folders;
};

/** The header stores every file size in a folder except the last, which is the rest of the folder. */
const readFileSizes = (reader, folder, count) => {
  if (count === 0) return [];
  const sizes = Array.from({ length: count - 1 }, () => reader.number());
  const last = folder.size - sizes.reduce((sum, size) => sum + size, 0);
  if (last < 0) fail("bad file sizes");
  return [...sizes, last];
};

const readSubStreams = (reader, folders) => {
  let id = reader.number();
  let counts = folders.map(() => 1);
  if (id === ID.unpackStreamCount) {
    counts = folders.map(() => reader.count());
    id = reader.number();
  }
  if (id !== ID.size && counts.some((count) => count > 1)) fail("missing file sizes");
  for (const [index, folder] of folders.entries())
    folder.files = readFileSizes(reader, folder, counts[index]).map((size) => ({ crc: null, size }));
  if (id === ID.size) id = reader.number();
  // A folder with one file and its own checksum repeats no checksum here.
  const unchecked = folders
    .filter(({ crc, files }) => files.length !== 1 || crc === null)
    .flatMap(({ files }) => files);
  for (; id !== ID.end; id = reader.number()) {
    if (id !== ID.crc) fail("bad file checksums");
    const crcs = reader.crcs(unchecked.length);
    for (const [index, file] of unchecked.entries()) file.crc = crcs[index];
  }
};

const readStreams = (reader) => {
  let id = reader.number();
  let pack = { position: 0, sizes: [] };
  let folders = [];
  if (id === ID.packInfo) {
    pack = readPackInfo(reader);
    id = reader.number();
  }
  if (id === ID.unpackInfo) {
    folders = readFolders(reader);
    id = reader.number();
  }
  for (const folder of folders) folder.files = [{ crc: null, size: folder.size }];
  if (id === ID.subStreams) {
    readSubStreams(reader, folders);
    id = reader.number();
  }
  if (id !== ID.end) fail("bad stream info");
  if (pack.sizes.length !== folders.length) fail("bad pack count");
  let offset = SIGNATURE_HEADER_BYTES + pack.position;
  for (const [index, folder] of folders.entries()) {
    folder.packedStart = offset;
    offset += pack.sizes[index];
    folder.packedEnd = offset;
  }
  return folders;
};

/** Unpack a folder into decoder memory and return its address. */
const unpackFolder = (archive, folder) => {
  if (folder.packedEnd > archive.length) fail("truncated data");
  const packed = archive.subarray(folder.packedStart, folder.packedEnd);
  const source = copyToHeap(packed);
  let target = source;
  if (folder.method === COPY_METHOD) {
    if (packed.length !== folder.size) fail("bad stored size");
  } else {
    const method = DECODER_METHODS[folder.method] ?? fail(`unsupported method ${folder.method}`);
    const properties = copyToHeap(folder.properties);
    target = allocate(folder.size);
    const status = decoder.decode(
      method,
      properties,
      folder.properties.length,
      source,
      packed.length,
      target,
      folder.size,
    );
    if (status !== 0) fail("corrupt data");
  }
  checkCrc(target, folder.size, folder.crc);
  return target;
};

const readFileNames = (reader, byteLength) => {
  if (reader.byte() !== 0) fail("external names");
  return new TextDecoder("utf-16le").decode(reader.bytes(byteLength - 1)).split("\0");
};

/** List the names of files with data and of empty files; directories are in neither list. */
const readFiles = (reader) => {
  const count = reader.count();
  let names = [""];
  let hasNoData = Array(count).fill(false);
  let isEmptyFile = [];
  for (let id = reader.number(); id !== ID.end; id = reader.number()) {
    const byteLength = reader.number();
    const property = new HeaderReader(reader.bytes(byteLength));
    if (id === ID.names) names = readFileNames(property, byteLength);
    else if (id === ID.emptyStream) hasNoData = property.bits(count);
    else if (id === ID.emptyFile) isEmptyFile = property.bits(hasNoData.filter(Boolean).length);
  }
  // Every name ends with a separator, so a complete list splits into one extra empty string.
  if (names.length <= count) fail("missing names");
  const listed = names.slice(0, count);
  const withoutData = listed.filter((_, index) => hasNoData[index]);
  return {
    empty: withoutData.filter((_, index) => isEmptyFile[index]),
    withData: listed.filter((_, index) => !hasNoData[index]),
  };
};

const openHeader = (archive) => {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const start = SIGNATURE_HEADER_BYTES + Number(view.getBigUint64(12, true));
  const size = Number(view.getBigUint64(20, true));
  if (start + size > archive.length) fail("truncated");
  const bytes = archive.subarray(start, start + size);
  checkCrc(copyToHeap(bytes), size, view.getUint32(28, true));
  const reader = new HeaderReader(bytes);
  const id = reader.number();
  if (id === ID.header) return reader;
  if (id !== ID.encodedHeader) fail("bad header");
  const folders = readStreams(reader);
  if (folders.length !== 1) fail("bad encoded header");
  const pointer = unpackFolder(archive, folders[0]);
  const decoded = new HeaderReader(heap().slice(pointer, pointer + folders[0].size));
  decoded.expect(ID.header);
  return decoded;
};

const extract = (archive) => {
  const reader = openHeader(archive);
  let id = reader.number();
  let folders = [];
  if (id === ID.mainStreams) {
    folders = readStreams(reader);
    id = reader.number();
  }
  if (id !== ID.files) fail("bad file list");
  const { empty, withData } = readFiles(reader);
  if (withData.length !== folders.flatMap(({ files }) => files).length) fail("bad file count");

  const unpacked = [];
  for (const folder of folders) {
    decoder.reset();
    let pointer = unpackFolder(archive, folder);
    for (const { crc, size } of folder.files) {
      checkCrc(pointer, size, crc);
      unpacked.push({ data: heap().slice(pointer, pointer + size), file: withData[unpacked.length] });
      pointer += size;
    }
  }
  return [...unpacked, ...empty.map((file) => ({ data: new Uint8Array(0), file }))];
};

self.onmessage = (event) => {
  try {
    // Send only after every checksum passes, so a failed archive sends nothing before the fallback.
    for (const { data, file } of extract(event.data))
      postMessage({ data, file, size: data.length, t: MESSAGE.file }, [data.buffer]);
    postMessage({ t: MESSAGE.done });
  } catch (error) {
    postMessage({ error: String(error?.message ?? error), t: MESSAGE.failed });
  }
  close();
};
