// Made-up programs, one for each bundled core, that only need to keep their core running. Each one loops in
// place. None of them holds game data or firmware.

const ascii = (text) => new TextEncoder().encode(text);

const bytesAt = (length, ...parts) => {
  const bytes = new Uint8Array(length);
  for (const [offset, data] of parts) bytes.set(data, offset);
  return bytes;
};

const words = (values, littleEndian) => {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  for (const [index, value] of values.entries()) view.setUint32(index * 4, value, littleEndian);
  return bytes;
};

/** ARM `b .` */
const ARM_LOOP = words([0xeafffffe], true);

export const buildGameBoyRom = () => {
  const rom = bytesAt(0x8000, [0x100, [0x00, 0xc3, 0x50, 0x01]], [0x134, ascii("LOOP")], [0x150, [0x18, 0xfe]]);
  let checksum = 0;
  for (let offset = 0x134; offset <= 0x14c; offset += 1) checksum = (checksum - rom[offset] - 1) & 0xff;
  rom[0x14d] = checksum;
  return rom;
};

export const buildGbaRom = () => {
  const rom = bytesAt(0x1000, [0, ARM_LOOP], [0xa0, ascii("LOOP")], [0xb2, [0x96]]);
  let checksum = -0x19;
  for (let offset = 0xa0; offset <= 0xbc; offset += 1) checksum -= rom[offset];
  rom[0xbd] = checksum & 0xff;
  return rom;
};

export const buildGenesisRom = () =>
  bytesAt(0x10000, [0, words([0x00fffe00, 0x200], false)], [0x100, ascii("SEGA MEGA DRIVE ")], [0x200, [0x60, 0xfe]]);

/** `di`, then `jr` to itself. */
export const buildMasterSystemRom = () => bytesAt(0x8000, [0, [0xf3, 0x18, 0xfe]], [0x7ff0, ascii("TMR SEGA")]);

export const PAUSE_MARKER = "PAUSE WAS PUSHED";

/** Loops in place. The console's Pause button jumps to `$66`, which copies the marker into memory at `$c000`. */
export const buildMasterSystemPauseRom = () =>
  bytesAt(
    0x8000,
    // `di`, `ld sp, $dff0`, then `jr` to itself.
    [0, [0xf3, 0x31, 0xf0, 0xdf, 0x18, 0xfe]],
    // `ld hl, $80`, `ld de, $c000`, `ld bc, length`, `ldir`, `retn`
    [0x66, [0x21, 0x80, 0x00, 0x11, 0x00, 0xc0, 0x01, PAUSE_MARKER.length, 0x00, 0xed, 0xb0, 0xed, 0x45]],
    [0x80, ascii(PAUSE_MARKER)],
    [0x7ff0, ascii("TMR SEGA")],
  );

export const buildAtari7800Rom = () => {
  const header = 128;
  const size = 0x8000;
  const vector = [0x00, 0x80];
  return bytesAt(
    header + size,
    [0, [1]],
    [1, ascii("ATARI7800")],
    [17, ascii("LOOP")],
    [49, words([size], false)],
    // `jmp $8000`, which the three vectors also point at.
    [header, [0x4c, 0x00, 0x80]],
    [header + size - 6, [...vector, ...vector, ...vector]],
  );
};

export const buildLynxRom = () =>
  bytesAt(64 + 0x10000, [0, ascii("LYNX")], [4, [0x00, 0x01]], [8, [0x01, 0x00]], [10, ascii("LOOP")]);

/** Boot code that sets up the picture, so that the console draws frames, then loops in place. */
export const buildN64Rom = () => {
  // Each pair is a video register's offset and its value: control, width, interrupt line, lines and line time.
  const video = [0x00, 0x3202, 0x08, 320, 0x0c, 2, 0x18, 525, 0x1c, 3093];
  const boot = [0x3c08a440]; // `lui t0, 0xa440`
  for (let index = 0; index < video.length; index += 2) {
    // `ori t1, zero, value`, then `sw t1, offset(t0)`
    boot.push((0x34090000 | video[index + 1]) >>> 0, (0xad090000 | video[index]) >>> 0);
  }
  boot.push(0x1000ffff, 0); // `b .`, then `nop`
  return bytesAt(
    0x101000,
    [0, words([0x80371240, 0x0000000f, 0x80000400], false)],
    [0x20, ascii("LOOP")],
    [0x40, words(boot, false)],
  );
};

export const buildNdsRom = () =>
  bytesAt(
    0x8000,
    [0, ascii("LOOP")],
    [0x0c, ascii("####")],
    // ARM9 then ARM7: file offset, entry, load address, size.
    [0x20, words([0x4000, 0x02000000, 0x02000000, 4, 0x4200, 0x02380000, 0x02380000, 4], true)],
    [0x80, words([0x8000, 0x4000], true)],
    [0x4000, ARM_LOOP],
    [0x4200, ARM_LOOP],
  );

/** A plain MIPS executable with one loaded segment, which holds `b .` and `nop`. */
export const buildPspElf = () => {
  const entry = 0x08804000;
  const header = new Uint8Array(52);
  const view = new DataView(header.buffer);
  header.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]);
  view.setUint16(16, 2, true);
  view.setUint16(18, 8, true);
  view.setUint32(20, 1, true);
  view.setUint32(24, entry, true);
  view.setUint32(28, 52, true);
  view.setUint32(36, 0x10a23001, true);
  view.setUint16(40, 52, true);
  view.setUint16(42, 32, true);
  view.setUint16(44, 1, true);
  return bytesAt(
    0x200,
    [0, header],
    [52, words([1, 0x100, entry, entry, 8, 8, 5, 16], true)],
    [0x100, words([0x1000ffff, 0], true)],
  );
};

const RAW_SECTOR_BYTES = 2352;

const rawSectors = (count, mode, dataOffset, sectors) => {
  const bytes = new Uint8Array(count * RAW_SECTOR_BYTES);
  for (let lba = 0; lba < count; lba += 1) {
    const sector = bytes.subarray(lba * RAW_SECTOR_BYTES, (lba + 1) * RAW_SECTOR_BYTES);
    sector.fill(0xff, 1, 11);
    const frames = lba + 150;
    const bcd = (value) => (Math.floor(value / 10) << 4) | (value % 10);
    sector.set([bcd(Math.floor(frames / 4500)), bcd(Math.floor(frames / 75) % 60), bcd(frames % 75), mode], 12);
    if (sectors[lba]) sector.set(sectors[lba], dataOffset);
  }
  return bytes;
};

const directoryRecord = (name, lba, size) => {
  const length = 33 + name.length + (name.length % 2 === 0 ? 1 : 0);
  const record = new Uint8Array(length);
  const view = new DataView(record.buffer);
  record[0] = length;
  view.setUint32(2, lba, true);
  view.setUint32(10, size, true);
  record[32] = name.length;
  record.set(ascii(name), 33);
  return record;
};

/** A disc whose `SYSTEM.CNF` starts a program that jumps to itself. */
export const buildPlayStationBin = () => {
  const config = ascii("BOOT = cdrom:\\MAIN.EXE;1\r\nTCB = 4\r\nEVENT = 10\r\nSTACK = 801FFFF0\r\n");
  const volume = bytesAt(
    2048,
    [0, [1, ...ascii("CD001"), 1]],
    [8, ascii("PLAYSTATION")],
    [80, words([32], true)],
    [156, directoryRecord("\0", 18, 2048)],
  );
  const root = bytesAt(
    2048,
    [0, directoryRecord("SYSTEM.CNF;1", 20, config.length)],
    [48, directoryRecord("MAIN.EXE;1", 22, 4096)],
  );
  const address = 0x80010000;
  const header = bytesAt(
    2048,
    [0, ascii("PS-X EXE")],
    [0x10, words([address], true)],
    [0x18, words([address, 2048], true)],
    [0x30, words([0x801ffff0], true)],
  );
  // `j 0x80010000`, then `nop`
  const program = bytesAt(2048, [0, words([0x08004000, 0], true)]);
  return rawSectors(32, 2, 24, { 16: volume, 18: root, 20: config, 22: header, 23: program });
};

export const buildSaturnBin = () => rawSectors(40, 1, 16, { 0: ascii("SEGA SEGASATURN ") });
