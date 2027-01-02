/**
 * A zip without compression or dates, so the same files always make the same bytes. It reads back only zips of that
 * kind.
 */
type StoredZipEntry = { path: string; bytes: Uint8Array };

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const LOCAL_BYTES = 30;
const CENTRAL_BYTES = 46;
const END_BYTES = 22;
const ZIP_VERSION = 20;
/** The general-purpose flag that says names are UTF-8. */
const UTF8_FLAG = 0x0800;
/** 1980-01-01, the first date a zip can hold. */
const FIXED_DATE = 0x21;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const concat = (parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
};

const createStoredZip = (entries: readonly StoredZipEntry[]): Uint8Array => {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const { path, bytes } of [...entries].sort((left, right) => (left.path < right.path ? -1 : 1))) {
    const name = new TextEncoder().encode(path);
    const crc = crc32(bytes);
    const local = new Uint8Array(LOCAL_BYTES);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, LOCAL_SIGNATURE, true);
    localView.setUint16(4, ZIP_VERSION, true);
    localView.setUint16(6, UTF8_FLAG, true);
    localView.setUint16(12, FIXED_DATE, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, bytes.byteLength, true);
    localView.setUint32(22, bytes.byteLength, true);
    localView.setUint16(26, name.byteLength, true);
    const central = new Uint8Array(CENTRAL_BYTES);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, CENTRAL_SIGNATURE, true);
    centralView.setUint16(4, ZIP_VERSION, true);
    // The version, flags, method, date, checksum, sizes, and name length repeat the local header.
    central.set(local.subarray(4, 28), 6);
    centralView.setUint32(42, offset, true);
    locals.push(local, name, bytes);
    centrals.push(central, name);
    offset += LOCAL_BYTES + name.byteLength + bytes.byteLength;
  }
  const directory = concat(centrals);
  const end = new Uint8Array(END_BYTES);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, END_SIGNATURE, true);
  endView.setUint16(8, centrals.length / 2, true);
  endView.setUint16(10, centrals.length / 2, true);
  endView.setUint32(12, directory.byteLength, true);
  endView.setUint32(16, offset, true);
  return concat([...locals, directory, end]);
};

/** The entries of a zip from `createStoredZip`, or `null` for any other bytes, damaged ones included. */
const readStoredZip = (zip: Uint8Array): StoredZipEntry[] | null => {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.byteLength - END_BYTES;
  if (end < 0 || view.getUint32(end, true) !== END_SIGNATURE) return null;
  const count = view.getUint16(end + 10, true);
  const entries: StoredZipEntry[] = [];
  let central = view.getUint32(end + 16, true);
  // Entries that share their bytes could otherwise grow far past the size of the zip.
  let totalBytes = 0;
  for (let index = 0; index < count; index += 1) {
    if (central + CENTRAL_BYTES > end || view.getUint32(central, true) !== CENTRAL_SIGNATURE) return null;
    const method = view.getUint16(central + 10, true);
    const size = view.getUint32(central + 24, true);
    const nameBytes = view.getUint16(central + 28, true);
    const local = view.getUint32(central + 42, true);
    const start = local + LOCAL_BYTES + nameBytes;
    totalBytes += size;
    if (method !== 0 || start + size > end || totalBytes > zip.byteLength) return null;
    const bytes = zip.slice(start, start + size);
    if (crc32(bytes) !== view.getUint32(central + 16, true)) return null;
    const name = zip.subarray(central + CENTRAL_BYTES, central + CENTRAL_BYTES + nameBytes);
    entries.push({ bytes, path: new TextDecoder().decode(name) });
    central += CENTRAL_BYTES + nameBytes + view.getUint16(central + 30, true) + view.getUint16(central + 32, true);
  }
  return entries;
};

export type { StoredZipEntry };
export { concat, createStoredZip, readStoredZip };
