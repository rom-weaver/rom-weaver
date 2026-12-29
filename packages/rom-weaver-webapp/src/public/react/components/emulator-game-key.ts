import { createLogger } from "../../../lib/logging.ts";

const logger = createLogger("emulator-game-key");

const RAW_SECTOR_BYTES = 2352;
const SECTOR_BYTES = 2048;
const VOLUME_DESCRIPTOR_SECTOR = 16;
/** A root directory or a SYSTEM.CNF larger than this is damaged. */
const MAX_DISC_FILE_BYTES = 64 * 1024;

const toText = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

const readBytes = async (blob: Blob, offset: number, length: number) =>
  new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());

/** A Nintendo code is a type letter, two title letters and a region letter. Every region shares the first three. */
const nintendoTitleCode = (code: string) => (/^[A-Z0-9]{4}$/.test(code) ? code.slice(0, 3) : undefined);

const readGbaCode = async (rom: Blob) => nintendoTitleCode(toText(await readBytes(rom, 0xac, 4)));

const readNdsCode = async (rom: Blob) => nintendoTitleCode(toText(await readBytes(rom, 0x0c, 4)));

/** Reads the header of a big-endian (z64), byte-swapped (v64) or little-endian (n64) dump. */
const readN64Code = async (rom: Blob) => {
  const header = await readBytes(rom, 0, 0x40);
  const swap = { 0x80: 0, 0x37: 1, 0x40: 3 }[header[0] ?? 0];
  if (header.length < 0x40 || swap === undefined) return undefined;
  return nintendoTitleCode(toText(Uint8Array.from([0x3b, 0x3c, 0x3d, 0x3e], (offset) => header[offset ^ swap] ?? 0)));
};

const cleanTitle = (title: string) => {
  const cleaned = title.replace(/\0[\s\S]*$/, "").trim();
  return cleaned.replace(/\s/g, "").length > 1 ? cleaned : undefined;
};

const readGameBoyTitle = async (rom: Blob) => {
  const title = await readBytes(rom, 0x134, 0x10);
  // A Game Boy Color header keeps its color flag in the last byte.
  const isColor = title.length === 0x10 && ((title[0x0f] ?? 0) & 0x80) !== 0;
  const text = toText(title.subarray(0, isColor ? 0x0f : 0x10));
  // Later Color headers end with a maker code, whose last letter names the region.
  const [, name, makerCode] = (isColor && text.match(/^([\s\S]{11})([ABHKV][A-Z0-9]{2})[A-Z]$/)) || [];
  if (name === undefined) return cleanTitle(text);
  return `${cleanTitle(name) ?? ""}:${makerCode}`;
};

/** Reads the title at each place that a cartridge map puts it. Only a real header has a checksum and its complement. */
const readSnesTitle = async (rom: Blob) => {
  const copierHeader = rom.size % 1024 === 512 ? 512 : 0;
  for (const base of [0x7fc0, 0xffc0, 0x40ffc0]) {
    const header = await readBytes(rom, copierHeader + base, 0x20);
    if (header.length < 0x20) continue;
    const word = (offset: number) => (header[offset] ?? 0) | ((header[offset + 1] ?? 0) << 8);
    if ((word(0x1c) ^ word(0x1e)) !== 0xffff) continue;
    const title = cleanTitle(toText(header.subarray(0, 0x15)));
    if (title) return title;
  }
  return undefined;
};

/** `GM 00001009-00` is a kind, a product number and a revision, and every revision is the same game. */
const readMegaDriveSerial = async (rom: Blob) => {
  const header = toText(await readBytes(rom, 0x100, 0x8e));
  if (!/^ ?SEGA/.test(header)) return undefined;
  const serial = header
    .slice(0x80)
    .replace(/-\d\d\s*$/, "")
    .replace(/\s/g, "");
  return /[1-9]/.test(serial) ? serial : undefined;
};

const readSegaCartridgeCode = async (rom: Blob) => {
  const header = await readBytes(rom, 0x7ff0, 0x10);
  if (!toText(header).startsWith("TMR SEGA")) return undefined;
  const digits = [(header[0x0e] ?? 0) >> 4, header[0x0d] ?? 0, header[0x0c] ?? 0];
  const code = digits.map((digit) => digit.toString(16).padStart(2, "0")).join("");
  return /[1-9]/.test(code) ? code : undefined;
};

type DiscReader = (sector: number, length: number) => Promise<Uint8Array>;

/** Reads the data of a disc image with raw 2352-byte or plain 2048-byte sectors. */
const createDiscReader = async (disc: Blob): Promise<DiscReader> => {
  const start = await readBytes(disc, 0, 16);
  const isRaw = start[0] === 0 && start.subarray(1, 11).every((byte) => byte === 0xff) && start[11] === 0;
  if (!isRaw) return (sector, length) => readBytes(disc, sector * SECTOR_BYTES, length);
  const dataOffset = start[15] === 2 ? 24 : 16;
  return async (sector, length) => {
    const parts: Blob[] = [];
    for (let done = 0; done < length; done += SECTOR_BYTES) {
      const offset = (sector + done / SECTOR_BYTES) * RAW_SECTOR_BYTES + dataOffset;
      parts.push(disc.slice(offset, offset + Math.min(SECTOR_BYTES, length - done)));
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  };
};

/** The extent of a file in a disc's root directory. */
const findRootFile = async (read: DiscReader, wanted: string) => {
  const volume = await read(VOLUME_DESCRIPTOR_SECTOR, SECTOR_BYTES);
  if (volume.length < SECTOR_BYTES || toText(volume.subarray(1, 6)) !== "CD001") return undefined;
  const extent = (bytes: Uint8Array, record: number) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset + record);
    return { length: view.getUint32(10, true), sector: view.getUint32(2, true) };
  };
  const root = extent(volume, 156);
  if (root.length > MAX_DISC_FILE_BYTES) return undefined;
  const directory = await read(root.sector, root.length);
  for (let record = 0; record + 33 <= directory.length;) {
    const recordLength = directory[record] ?? 0;
    if (!recordLength) {
      // Records never cross a sector, so the rest of this one is empty.
      record = (Math.floor(record / SECTOR_BYTES) + 1) * SECTOR_BYTES;
      continue;
    }
    const nameEnd = record + 33 + (directory[record + 32] ?? 0);
    const name = toText(directory.subarray(record + 33, nameEnd)).toUpperCase();
    if (name.replace(/;\d+$/, "") === wanted) return extent(directory, record);
    record += recordLength;
  }
  return undefined;
};

/** The same code that the engine reports as `game_id` for a CHD: `SLUS-00594` from `cdrom:\SLUS_005.94;1`. */
const readPlayStationCode = async (disc: Blob) => {
  const read = await createDiscReader(disc);
  const file = await findRootFile(read, "SYSTEM.CNF");
  if (!file || file.length > MAX_DISC_FILE_BYTES) return undefined;
  const config = toText(await read(file.sector, file.length)).toUpperCase();
  const program = config
    .match(/^\s*BOOT\s*=\s*(\S+)/m)?.[1]
    ?.split(/[\\/:]/)
    .at(-1);
  const [, letters, digits] = program?.match(/^([A-Z]{4})([^;]*)/) ?? [];
  const number = digits?.replace(/[-_.]/g, "");
  return number && /^\d{5}$/.test(number) ? `${letters}-${number}` : undefined;
};

/** A Saturn disc starts with a fixed block that names the product, then its version. */
const readSaturnCode = async (disc: Blob) => {
  const read = await createDiscReader(disc);
  const system = toText(await read(0, 0x30));
  if (!system.startsWith("SEGA SEGASATURN")) return undefined;
  return system.slice(0x20, 0x2a).trim() || undefined;
};

const CODE_READERS: Readonly<Record<string, (rom: Blob) => Promise<string | undefined>>> = {
  gb: readGameBoyTitle,
  gba: readGbaCode,
  n64: readN64Code,
  nds: readNdsCode,
  psx: readPlayStationCode,
  sega32x: readMegaDriveSerial,
  segaGG: readSegaCartridgeCode,
  segaMD: readMegaDriveSerial,
  segaMS: readSegaCartridgeCode,
  segaSaturn: readSaturnCode,
  snes: readSnesTitle,
};

/** The code or title inside a ROM. A ROM that names no game, or that cannot be read, gives `undefined`. */
const readEmulatorGameCode = async (blob: Blob, core: string): Promise<string | undefined> => {
  try {
    return await CODE_READERS[core]?.(blob);
  } catch (error) {
    logger.debug("could not read the game code of a ROM", {
      core,
      message: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
};

/**
 * Names the game that a ROM is a version of, from the code or title inside the ROM. A hack, a revision and usually
 * another region of one game give one key. `gameCode` is the code that was already read from a disc whose `blob`
 * is compressed or zipped. Returns `undefined` for a system or a ROM that names no game, such as an NES ROM.
 *
 * It reads at most about 130 KiB of a disc: the root directory and SYSTEM.CNF, each capped at 64 KiB.
 */
const readEmulatorGameKey = async (rom: {
  blob: Blob;
  core: string;
  gameCode?: string;
}): Promise<string | undefined> => {
  const { blob, core, gameCode } = rom;
  // A GameCube code is a Nintendo code with a maker code after it.
  const code =
    core === "dolphin"
      ? nintendoTitleCode(gameCode?.slice(0, 4) ?? "")
      : gameCode || (await readEmulatorGameCode(blob, core));
  logger.debug("read the game code of a ROM", { code, core });
  return code ? `${core}:${code}` : undefined;
};

export { readEmulatorGameCode, readEmulatorGameKey };
