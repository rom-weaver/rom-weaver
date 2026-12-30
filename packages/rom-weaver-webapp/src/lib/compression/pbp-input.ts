import { parseCueFile } from "../input/rom-specific-file-utils.ts";

const CUE_HIGH_DENSITY_PATTERN = /^\s*REM\s+HIGH-DENSITY AREA\b/im;
const PBP_SECTOR_BYTES = 2352;
const PBP_SECTOR_HEADER_BYTES = 16;

type PbpTrackLike = { audio?: boolean; mode?: string; number?: number };

/** Whether tracks form the PlayStation 1 layout PBP stores: one MODE2/2352 data track, then audio. */
const isPbpTrackSequence = (tracks: readonly PbpTrackLike[]): boolean => {
  const first = tracks[0];
  if (!first || first.number !== 1 || first.mode !== "MODE2/2352") return false;
  return tracks.slice(1).every((track) => track.mode === "AUDIO");
};

/** Whether a CUE matches PBP's track layout: MODE2/2352 first, then AUDIO, without high-density markers. */
const isPbpCueText = (cueText: string): boolean => {
  if (CUE_HIGH_DENSITY_PATTERN.test(cueText)) return false;
  return isPbpTrackSequence(parseCueFile(cueText).tracks);
};

/** Whether a raw `.bin` starts with a Mode 2/2352 CD sector. */
const hasMode2RawFirstSector = async (file: Blob): Promise<boolean> => {
  const header = new Uint8Array(await file.slice(0, PBP_SECTOR_HEADER_BYTES).arrayBuffer());
  if (header.length < PBP_SECTOR_HEADER_BYTES) return false;
  if (header[0] !== 0x00 || header[11] !== 0x00) return false;
  for (let index = 1; index < 11; index += 1) {
    if (header[index] !== 0xff) return false;
  }
  return header[15] === 0x02;
};

export { hasMode2RawFirstSector, isPbpCueText, isPbpTrackSequence, PBP_SECTOR_BYTES };
