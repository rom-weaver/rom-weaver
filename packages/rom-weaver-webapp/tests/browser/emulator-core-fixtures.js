// Made-up programs, one for each bundled core. Each one draws a picture with two large areas of colour, then loops
// in place, so a core that runs but shows nothing fails its test. None of them holds game data or firmware.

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
  const program = [
    // Wait for line 144, then turn the screen off: `ldh a, [$44]`, `cp 144`, `jr nz`, `xor a`, `ldh [$40], a`
    [0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, 0xaf, 0xe0, 0x40],
    // Give every tile a dark left half: `ld hl, $8000`, then `ld [hl], $f0`, `inc hl`, `ld a, h`, `cp $98`, `jr nz`
    [0x21, 0x00, 0x80, 0x36, 0xf0, 0x23, 0x7c, 0xfe, 0x98, 0x20, 0xf8],
    // Set the palette, turn the screen on, then `jr` to itself.
    [0x3e, 0xe4, 0xe0, 0x47, 0x3e, 0x91, 0xe0, 0x40, 0x18, 0xfe],
  ].flat();
  const rom = bytesAt(0x8000, [0x100, [0x00, 0xc3, 0x50, 0x01]], [0x134, ascii("LOOP")], [0x150, program]);
  let checksum = 0;
  for (let offset = 0x134; offset <= 0x14c; offset += 1) checksum = (checksum - rom[offset] - 1) & 0xff;
  rom[0x14d] = checksum;
  return rom;
};

/** ARM code that stores `count` red pixels from the address in `r0`, then loops in place. */
const armRedPixels = (moveCount) => [
  0xe3a0101f, // mov r1, #0x1f
  moveCount,
  0xe0c010b2, // strh r1, [r0], #2
  0xe2522001, // subs r2, r2, #1
  0x1afffffc, // bne to the strh
  0xeafffffe, // b .
];

/** Shows a bitmap whose top half is red. */
export const buildGbaRom = () => {
  const program = [
    0xe3a00301, // mov r0, #0x04000000
    0xe3a01b01, // mov r1, #0x400
    0xe3811003, // orr r1, r1, #3
    0xe1c010b0, // strh r1, [r0]
    0xe3a00406, // mov r0, #0x06000000
    ...armRedPixels(0xe3a02c4b), // mov r2, #240 * 80
  ];
  const rom = bytesAt(
    0x1000,
    [0, words([0xea00002e], true)], // b 0xc0
    [0xa0, ascii("LOOP")],
    [0xb2, [0x96]],
    [0xc0, words(program, true)],
  );
  let checksum = -0x19;
  for (let offset = 0xa0; offset <= 0xbc; offset += 1) checksum -= rom[offset];
  rom[0xbd] = checksum & 0xff;
  return rom;
};

const words16 = (values) => values.flatMap((value) => [value >> 8, value & 0xff]);

/** Fills the screen with tile 0, which is half red and half blue. */
export const buildGenesisRom = () => {
  // Display mode 5 off, both planes' maps, backdrop, scrolling, step 2 and 32x32 tiles.
  const registers = [0x8004, 0x8104, 0x8230, 0x8407, 0x8700, 0x8b00, 0x8c00, 0x8d3c, 0x8f02, 0x9000];
  const program = words16(
    [
      [0x41f9, 0x00c0, 0x0004], // lea $c00004, a0
      [0x43f9, 0x00c0, 0x0000], // lea $c00000, a1
      registers.flatMap((value) => [0x30bc, value]), // move.w #value, (a0)
      [0x20bc, 0xc000, 0x0000], // move.l #colour 0, (a0)
      [0x22bc, 0x000e, 0x0e00], // move.l #red and blue, (a1)
      [0x20bc, 0x4000, 0x0000], // move.l #tile 0, (a0)
      0x7007, // moveq #7, d0
      [0x22bc, 0x0000, 0x1111], // move.l #row, (a1)
      [0x51c8, 0xfff8], // dbra d0 to the row
      [0x30bc, 0x8144], // move.w #display on, (a0)
      0x60fe, // bra to itself
    ].flat(),
  );
  return bytesAt(0x10000, [0, words([0x00fffe00, 0x200], false)], [0x100, ascii("SEGA MEGA DRIVE ")], [0x200, program]);
};

/** Fills the screen with tile 0, which has two colours. Game Gear colours take two bytes, so the four here suit both. */
export const buildMasterSystemRom = () => {
  // What goes to the control port ($bf) and the data port ($be), in turn.
  const writes = [
    [
      0xbf,
      [4, 0x80, 0x80, 0x81, 0xff, 0x82, 0xff, 0x83, 0xff, 0x84, 0xff, 0x85, 0xfb, 0x86, 0, 0x87, 0, 0x88, 0, 0x89],
    ],
    [0xbf, [0x00, 0xc0]],
    [0xbe, [0x03, 0x30, 0x30, 0x0f]],
    [0xbf, [0x00, 0x40]],
    [0xbe, Array.from({ length: 32 }, (_, index) => (index % 4 === 0 ? 0x0f : 0))],
    [0xbf, [0xc0, 0x81]],
  ];
  const data = writes.flatMap(([, bytes]) => bytes);
  const program = [
    [0xf3, 0x21, 0x80, 0x00], // `di`, `ld hl, $80`
    writes.flatMap(([port, bytes]) => [0x01, port, bytes.length, 0xed, 0xb3]), // `ld bc, length and port`, `otir`
    [0x18, 0xfe], // `jr` to itself
  ].flat();
  return bytesAt(0x8000, [0, program], [0x80, data], [0x7ff0, ascii("TMR SEGA")]);
};

/** Fills video memory with one value, so the whole background repeats a tile that is half red and half blue. */
export const buildSnesRom = () => {
  const store = (value, register) => [0xa9, value, 0x8d, register, 0x21]; // lda #value, sta $21xx
  const clear = (register) => [0x9c, register, 0x21]; // stz $21xx
  const program = [
    [0x78, 0x18, 0xfb, 0xc2, 0x10, 0xe2, 0x20], // sei, clc, xce, rep #$10, sep #$20
    [...store(0x80, 0x00), ...clear(0x05), ...store(0x04, 0x07), ...clear(0x0b)], // blank, mode 0, map, tiles
    [...clear(0x0d), ...clear(0x0d), ...clear(0x0e), ...clear(0x0e)], // no scrolling
    [...store(0x80, 0x15), 0xa2, 0x00, 0x00, 0x8e, 0x16, 0x21], // video memory from address 0
    [0xa2, 0x0f, 0x00, 0xa0, 0x00, 0x80], // ldx #$000f, ldy #$8000
    [0x8e, 0x18, 0x21, 0x88, 0xd0, 0xfa], // stx $2118, dey, bne to the stx
    [...clear(0x21), ...store(0x1f, 0x22), ...clear(0x22), ...clear(0x22), ...store(0x7c, 0x22)], // two colours
    [...store(0x01, 0x2c), ...store(0x0f, 0x00), 0x80, 0xfe], // background 1 on, full brightness, bra to itself
  ].flat();
  return bytesAt(
    0x8000,
    [0, program],
    [0x7fc0, ascii("LOOP                 ")],
    [0x7fd5, [0x20, 0, 5, 0, 1, 0x33, 0, 0xff, 0xff]],
    [0x7ffc, [0x00, 0x80]],
  );
};

export const PAUSE_MARKER = "PAUSE WAS PUSHED";

/** The console's Pause button jumps to `$66`, which copies the marker into memory at `$c000`. */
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
    // `lda`/`sta` pairs that point MARIA at the line list and start it, then `stx $24`, `inx`, `stx $20` and `jmp`,
    // which give each line its own background colour. The three vectors point at the start.
    [header, [0xa9, 0x81, 0x85, 0x2c, 0xa9, 0x00, 0x85, 0x30, 0xa9, 0x40, 0x85, 0x3c]],
    [header + 12, [0x86, 0x24, 0xe8, 0x86, 0x20, 0x4c, 0x0c, 0x80]],
    // 32 zones of 16 lines. Each one's object list, at $8200, is empty.
    [header + 0x100, Array.from({ length: 32 }, () => [0x0f, 0x82, 0x00]).flat()],
    [header + size - 6, [...vector, ...vector, ...vector]],
  );
};

/** A homebrew image, which the core copies to memory and starts: the program, then a frame whose top half is red. */
export const buildLynxRom = () => {
  const load = 0x1f00;
  const frame = 0x2000;
  const halfFrameBytes = 80 * 51;
  const header = 10;
  const size = header + frame - load + halfFrameBytes * 2;
  const pairs = [
    [0x00, 158, 0x01, 0x18, 0x08, 104, 0x09, 0x1f], // line and frame timers
    [0x92, 0x0d, 0x93, 0x29, 0x94, frame & 0xff, 0x95, frame >> 8], // display on, and its address
    [0xa0, 0x00, 0xb0, 0x00, 0xa1, 0x00, 0xb1, 0x0f], // colour 0 is black and colour 1 is red
  ].flat();
  const program = [];
  // `lda #value`, then `sta $fdxx`
  for (let index = 0; index < pairs.length; index += 2) program.push(0xa9, pairs[index + 1], 0x8d, pairs[index], 0xfd);
  program.push(0x80, 0xfe); // `bra` to itself
  return bytesAt(
    size,
    [0, [0x80, 0x08, load >> 8, load & 0xff, size >> 8, size & 0xff]],
    [6, ascii("BS93")],
    [header, program],
    [header + frame - load, new Uint8Array(halfFrameBytes).fill(0x11)],
  );
};

/** MIPS code that stores each value at its offset from `base`. */
const mipsStores = (base, pairs) => [
  (0x3c080000 | (base >>> 16)) >>> 0, // lui t0, base
  ...pairs.flatMap(([offset, value]) => [
    (0x3c090000 | (value >>> 16)) >>> 0, // lui t1, value's upper half
    (0x35290000 | (value & 0xffff)) >>> 0, // ori t1, t1, value's lower half
    (0xad090000 | offset) >>> 0, // sw t1, offset(t0)
  ]),
];

/** `b .`, then `nop` */
const MIPS_LOOP = [0x1000ffff, 0];

/** Boot code that has the display processor fill the top half with red and the bottom half with blue. */
export const buildN64Rom = () => {
  const frame = 0x00100000;
  // The console copies the start of the cartridge to the signal processor's memory, where the drawing list stays.
  const listOffset = 0x400;
  const list = [
    [0xff10013f, frame], // draw to a 320-pixel, 16-bit frame
    [0xed000000, 0x005003c0], // clip to 320x240
    [0xef300000, 0], // fill mode
    [0xf7000000, 0xf801f801, 0xf64fc1dc, 0], // red, from (0, 0) to (319, 119)
    [0xe7000000, 0], // wait for the fill
    [0xf7000000, 0x003f003f, 0xf64fc3bc, 0x000001e0], // blue, from (0, 120) to (319, 239)
    [0xe9000000, 0], // done
  ].flat();
  const boot = [
    // Video registers: control, frame, width, interrupt line, timings, picture area and scale.
    ...mipsStores(0xa4400000, [
      [0x00, 0x3202],
      [0x04, frame],
      [0x08, 320],
      [0x0c, 2],
      [0x14, 0x03e52239],
      [0x18, 525],
      [0x1c, 3093],
      [0x20, 0x0c150c15],
      [0x24, 0x006c02ec],
      [0x28, 0x002501ff],
      [0x2c, 0x000e0204],
      [0x30, 0x200],
      [0x34, 0x400],
    ]),
    // Display processor: read the list from the signal processor's memory, from its start to its end.
    ...mipsStores(0xa4100000, [
      [0x0c, 2],
      [0x00, listOffset],
      [0x04, listOffset + list.length * 4],
    ]),
    ...MIPS_LOOP,
  ];
  return bytesAt(
    0x101000,
    [0, words([0x80371240, 0x0000000f, 0x80000400], false)],
    [0x20, ascii("LOOP")],
    [0x40, words(boot, false)],
    [listOffset, words(list, false)],
  );
};

/** The top screen shows a bitmap whose top half is red. */
export const buildNdsRom = () => {
  const program = [
    0xe3a00301, // mov r0, #0x04000000
    0xe3a01080, // mov r1, #0x80
    0xe5c01240, // strb r1, [r0, #0x240]: give memory bank A to the processor
    0xe3a01802, // mov r1, #0x20000
    0xe5801000, // str r1, [r0]: show bank A
    0xe2802c03, // add r2, r0, #0x300
    0xe59f1020, // ldr r1, [pc, #0x20]
    0xe5821004, // str r1, [r2, #4]: turn the screens on
    0xe3a0051a, // mov r0, #0x06800000
    ...armRedPixels(0xe3a02c60), // mov r2, #256 * 96
  ];
  // The program loops at word 14, so the constant that the `ldr` reads can sit at word 16.
  program[16] = 0x820f;
  return bytesAt(
    0x8000,
    [0, ascii("LOOP")],
    [0x0c, ascii("####")],
    // ARM9 then ARM7, outside the encrypted area at $4000: file offset, entry, load address, size.
    [0x20, words([0x200, 0x02000000, 0x02000000, 0x80, 0x400, 0x02380000, 0x02380000, 4], true)],
    [0x80, words([0x8000, 0x200], true)],
    [0x200, words(program, true)],
    [0x400, ARM_LOOP],
  );
};

/** A plain MIPS executable that shows a frame whose top half is red. Its one segment holds code and module data. */
export const buildPspElf = () => {
  const base = 0x08804000;
  const segmentOffset = 0x100;
  const [moduleInfo, imports, importName, importIds, importCalls] = [0x100, 0x140, 0x160, 0x170, 0x180];
  const code = [
    [0x3c084400, 0x3c09ff00, 0x352900ff], // lui t0, 0x4400 (video memory), then t1 = red
    [0x3c0a0001, 0x354a1000], // t2 = 512 * 136 pixels
    [0xad090000, 0x25080004, 0x254affff, 0x1540fffc, 0], // sw, addiu, addiu, bne to the sw, nop
    [0x3c044400, 0x24050200, 0x24060003, 0x24070001], // video memory, 512 pixels a line, 32-bit colour, next frame
    [(0x0c000000 | ((base + importCalls) >>> 2)) >>> 0, 0], // jal sceDisplaySetFrameBuf, nop
    MIPS_LOOP,
  ].flat();
  const segment = bytesAt(
    0x190,
    [0, words(code, true)],
    [moduleInfo, [0, 0, 1, 1, ...ascii("LOOP")]],
    [moduleInfo + 0x2c, words([base + imports, base + imports + 20], true)],
    // The import's name, flags, sizes (five words, one function), function ids and call stubs.
    [imports, words([base + importName, 0x40010011, 0x00010005, base + importIds, base + importCalls], true)],
    [importName, ascii("sceDisplay")],
    [importIds, words([0x289d82fe], true)],
    [importCalls, words([0x03e00008, 0], true)],
  );
  const header = new Uint8Array(52);
  const view = new DataView(header.buffer);
  header.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]);
  view.setUint16(16, 2, true);
  view.setUint16(18, 8, true);
  view.setUint32(20, 1, true);
  view.setUint32(24, base, true);
  view.setUint32(28, 52, true);
  view.setUint32(36, 0x10a23001, true);
  view.setUint16(40, 52, true);
  view.setUint16(42, 32, true);
  view.setUint16(44, 1, true);
  return bytesAt(
    segmentOffset + segment.length,
    [0, header],
    // The console reads the segment's physical address as the module data's place in the file.
    [52, words([1, segmentOffset, base, segmentOffset + moduleInfo, segment.length, segment.length, 7, 16], true)],
    [segmentOffset, segment],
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

export const directoryRecord = (name, lba, size) => {
  const length = 33 + name.length + (name.length % 2 === 0 ? 1 : 0);
  const record = new Uint8Array(length);
  const view = new DataView(record.buffer);
  record[0] = length;
  // Both numbers are stored twice: little-endian, then big-endian.
  view.setUint32(2, lba, true);
  view.setUint32(6, lba, false);
  view.setUint32(10, size, true);
  view.setUint32(14, size, false);
  record[32] = name.length;
  record.set(ascii(name), 33);
  return record;
};

/** A disc whose `SYSTEM.CNF` starts a program that fills the top half with red and the bottom half with blue. */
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
    [46, directoryRecord("MAIN.EXE;1", 22, 4096)],
  );
  const address = 0x80010000;
  const header = bytesAt(
    2048,
    [0, ascii("PS-X EXE")],
    [0x10, words([address], true)],
    [0x18, words([address, 2048], true)],
    [0x30, words([0x801ffff0], true)],
  );
  const [draw, control] = [0x1810, 0x1814];
  const code = [
    ...mipsStores(0x1f800000, [
      [control, 0x00000000], // reset
      [control, 0x08000001], // 320x240
      [control, 0x06c60260], // columns of the picture
      [control, 0x07042018], // lines of the picture
      ...[0x020000ff, 0x00000000, 0x00780140].map((value) => [draw, value]), // red, at (0, 0), 320x120
      ...[0x02ff0000, 0x00780000, 0x00780140].map((value) => [draw, value]), // blue, at (0, 120), 320x120
      [control, 0x03000000], // display on
    ]),
    ...MIPS_LOOP,
  ];
  const program = bytesAt(2048, [0, words(code, true)]);
  return rawSectors(32, 2, 24, { 16: volume, 18: root, 20: config, 22: header, 23: program });
};

/** A disc whose start-up sector shows a 512-pixel bitmap: 112 red lines, then 112 blue ones. */
export const buildSaturnBin = () => {
  // Each pair is a video register's offset and its value.
  const video = [
    [0x0e, 0, 0x10, 0x4444, 0x12, 0x4444, 0x14, 0x4444, 0x16, 0x4444, 0x18, 0x4444, 0x1a, 0x4444], // memory access
    [0x28, 0x32, 0x2c, 0, 0x3c, 0], // one bitmap layer with 15-bit colours, from address 0
    [0x70, 0, 0x72, 0, 0x74, 0, 0x76, 0, 0x78, 1, 0x7a, 0, 0x7c, 1, 0x7e, 0], // no scrolling or zoom
    [0xf8, 1, 0x20, 0x101], // its priority, and no other layer
  ].flat();
  const start = 0x06002e00;
  const constantsOffset = 0x40;
  const videoOffset = 0x60;
  const constants = [start + videoOffset, 0x25f80000, 0x25e00000, 512 * 112, 0x801f, 0xfc00];
  const [videoTable, registers, bitmap, halfPixels, red, blue] = constants.keys();
  const code = [];
  // `mov.l @(constant, pc), register`
  const load = (register, constant) => {
    const pc = (code.length * 2 + 4) & ~3;
    code.push(0xd000 | (register << 8) | ((constantsOffset + constant * 4 - pc) / 4));
  };
  load(3, videoTable);
  load(1, registers);
  code.push(0xe200 | (video.length / 2)); // mov #pairs, r2
  code.push(0x6035, 0x6435, 0x0145, 0x4210, 0x8bfa); // mov.w @r3+, r0 and r4; mov.w r4, @(r0, r1); dt r2; bf
  load(1, bitmap);
  for (const colour of [red, blue]) {
    load(0, colour);
    load(2, halfPixels);
    code.push(0x2101, 0x7102, 0x4210, 0x8bfb); // mov.w r0, @r1; add #2, r1; dt r2; bf to the mov.w
  }
  code.push(0xaffe, 0x0009); // bra to itself; nop
  const startUp = bytesAt(
    4096,
    [0, ascii("SEGA SEGASATURN ")],
    [0x40, ascii("JTUE")],
    [0xe0, words([0x1000], false)],
    [0xf0, words([0x06004000], false)],
    // The console starts the program here, past the space for the security code.
    [0xe00, words16(code)],
    [0xe00 + constantsOffset, words(constants, false)],
    [0xe00 + videoOffset, words16(video)],
  );
  const root = [
    ...directoryRecord("\0", 18, 2048),
    ...directoryRecord("\x01", 18, 2048),
    ...directoryRecord("LOOP.BIN;1", 20, 2048),
  ];
  return rawSectors(40, 1, 16, {
    0: startUp.subarray(0, 2048),
    1: startUp.subarray(2048),
    16: bytesAt(2048, [0, [1, ...ascii("CD001"), 1]], [156, directoryRecord("\0", 18, 2048)]),
    18: root,
  });
};
