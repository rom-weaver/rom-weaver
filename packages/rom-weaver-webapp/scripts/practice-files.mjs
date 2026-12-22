/**
 * Synthetic files behind the format guides' practice files and screenshots. None holds game data:
 * each disc and cartridge is a valid header over a repeating byte pattern.
 *
 * `docs/samples/` holds the compressed counterparts, made from these bytes with the rom-weaver CLI.
 */

const PATTERN_LENGTH = 251;

const patterned = (length, start) => {
  const bytes = Buffer.alloc(length);
  for (let offset = start; offset < length; offset += 1) bytes[offset] = (offset - start) % PATTERN_LENGTH;
  return bytes;
};

/** A GameCube disc header over patterned data. */
export const createPracticeGamecubeIso = () => {
  const iso = patterned(1024 * 1024, 0x440);
  iso.write("RWTEST", 0, "latin1");
  iso.writeUInt32BE(0xc2339f3d, 0x1c);
  iso.write("rom-weaver practice disc", 0x20, "latin1");
  return iso;
};

/** A Nintendo 3DS cartridge (NCSD) header over patterned data. */
export const createPracticeCci = () => {
  const cci = patterned(1024 * 1024, 0x200);
  cci.write("NCSD", 0x100, "latin1");
  return cci;
};

/** A one-track data CD as `[name, bytes]` pairs: the cue sheet, then its track. */
export const createPracticeCueBin = () => [
  ["practice-disc.cue", Buffer.from('FILE "practice-disc.bin" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n')],
  ["practice-disc.bin", patterned(2048 * 512, 0)],
];
