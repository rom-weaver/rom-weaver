/**
 * Minimal unencrypted 3DS programs for the Azahar boot tests.
 * Each one loads at 0x00100000 and ends in `b .`.
 * The 3DSX first turns the top screen white. The CCI draws nothing.
 * A core that refuses the file never starts.
 */

const SPIN = 0xeafffffe; // ARM `b .`
const PAGE = 0x1000;
const MEDIA_UNIT = 0x200;
const CODE_ADDRESS = 0x0010_0000;

const ascii = (bytes, offset, text) => {
  for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
};

/** Fills the top screen's 240x400 24-bit frame, where it is when a program starts, with white. */
const DRAW_TOP_SCREEN = [
  0xe3a0041f, // mov r0, #0x1f000000
  0xe280081e, // add r0, r0, #0x1e0000
  0xe2800a06, // add r0, r0, #0x6000
  0xe3e01000, // mvn r1, #0
  0xe3a02b46, // mov r2, #0x11800
  0xe2822e14, // add r2, r2, #0x140
  0xe4801004, // str r1, [r0], #4
  0xe2522001, // subs r2, r2, #1
  0x1afffffc, // bne to the str
  SPIN,
];

const HEADER_3DSX = 0x2c;
const RELOC_HEADER_3DSX = 8;
const SEGMENT_BYTES = 4;
/** Bytes in the rodata and data segments at the end of the file. */
export const N3DSX_DATA_BYTES = SEGMENT_BYTES * 2;
/** Where the code starts in the file that `build3dsxTestProgram` returns. */
export const N3DSX_PROGRAM_START = HEADER_3DSX + RELOC_HEADER_3DSX * 3;

/** A 3DSX homebrew: header, three empty relocation headers, then code, rodata and data. */
export const build3dsxTestProgram = () => {
  const codeSize = DRAW_TOP_SCREEN.length * 4;
  const bytes = new Uint8Array(N3DSX_PROGRAM_START + codeSize + N3DSX_DATA_BYTES);
  const view = new DataView(bytes.buffer);
  ascii(bytes, 0, "3DSX");
  view.setUint16(4, HEADER_3DSX, true);
  view.setUint16(6, RELOC_HEADER_3DSX, true);
  view.setUint32(16, codeSize, true); // code
  view.setUint32(20, SEGMENT_BYTES, true); // rodata
  view.setUint32(24, SEGMENT_BYTES, true); // data, with no zero-filled section
  for (const [index, instruction] of DRAW_TOP_SCREEN.entries())
    view.setUint32(N3DSX_PROGRAM_START + index * 4, instruction, true);
  return bytes;
};

/**
 * A 3DS cartridge image (CCI). Its NCSD header puts the first partition at 0x4000.
 * That NCCH partition has the no-crypto flag and an extended header.
 * Its file system (ExeFS) holds one `.code` section: one page each of text, rodata and data.
 */
export const build3dsCciTestProgram = () => {
  const ncchOffset = 0x4000;
  const exheaderOffset = 0x200;
  const exefsOffset = 0xa00;
  const codeSize = PAGE * 3;
  const exefsSize = 0x200 + codeSize;
  const ncchSize = exefsOffset + exefsSize;
  const bytes = new Uint8Array(ncchOffset + ncchSize);
  const view = new DataView(bytes.buffer);
  const programId = 0x0004_0000_0f80_3d00n;

  // NCSD header.
  ascii(bytes, 0x100, "NCSD");
  view.setUint32(0x104, bytes.length / MEDIA_UNIT, true);
  view.setBigUint64(0x108, programId, true);
  view.setUint32(0x120, ncchOffset / MEDIA_UNIT, true);
  view.setUint32(0x124, ncchSize / MEDIA_UNIT, true);

  // NCCH header.
  const ncch = ncchOffset;
  ascii(bytes, ncch + 0x100, "NCCH");
  view.setUint32(ncch + 0x104, ncchSize / MEDIA_UNIT, true);
  view.setBigUint64(ncch + 0x108, programId, true);
  view.setUint16(ncch + 0x112, 2, true); // NCCH version
  view.setBigUint64(ncch + 0x118, programId, true);
  ascii(bytes, ncch + 0x150, "CTR-P-RWBT");
  view.setUint32(ncch + 0x180, 0x400, true); // extended header size
  bytes[ncch + 0x18c] = 1; // platform: CTR
  bytes[ncch + 0x18d] = 0x03; // data, executable, application
  bytes[ncch + 0x18f] = 0x06; // no RomFS, no crypto
  view.setUint32(ncch + 0x1a0, exefsOffset / MEDIA_UNIT, true);
  view.setUint32(ncch + 0x1a4, exefsSize / MEDIA_UNIT, true);
  view.setUint32(ncch + 0x1a8, 1, true);

  // Extended header: code set, system info and ARM11 capabilities.
  const exheader = ncch + exheaderOffset;
  ascii(bytes, exheader, "RWBOOT");
  const segment = (offset, address) => {
    view.setUint32(exheader + offset, address, true);
    view.setUint32(exheader + offset + 4, 1, true);
    view.setUint32(exheader + offset + 8, PAGE, true);
  };
  segment(0x10, CODE_ADDRESS);
  view.setUint32(exheader + 0x1c, 0x4000, true); // stack size
  segment(0x20, CODE_ADDRESS + PAGE);
  segment(0x30, CODE_ADDRESS + PAGE * 2);
  view.setBigUint64(exheader + 0x1c8, programId, true); // jump id
  const localCaps = exheader + 0x200;
  view.setBigUint64(localCaps, programId, true);
  view.setUint32(localCaps + 0x08, 2, true); // core version
  bytes[localCaps + 0x0f] = 0x30; // main thread priority
  const kernelCaps = exheader + 0x370;
  for (let index = 0; index < 28; index += 1) view.setUint32(kernelCaps + index * 4, 0xffffffff, true);
  view.setUint32(kernelCaps, 0xfc00_0220, true); // kernel version 2.32
  view.setUint32(kernelCaps + 4, 0xfe00_0200, true); // handle table size
  bytes.copyWithin(exheader + 0x600, exheader + 0x200, exheader + 0x400); // access descriptor's copy of the caps

  // ExeFS: one `.code` section that starts right after the ExeFS header.
  const exefs = ncch + exefsOffset;
  ascii(bytes, exefs, ".code");
  view.setUint32(exefs + 12, codeSize, true);
  view.setUint32(exefs + 0x200, SPIN, true);
  return bytes;
};
