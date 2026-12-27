import type { LoadedEmulatorRom } from "./emulator-load-rom.ts";

/** How a loaded ROM's session entry frees its stored file and counts its size. */
export const loadedRomStorageFields = (loaded: LoadedEmulatorRom) => ({
  ...(loaded.release ? { releaseRom: loaded.release } : {}),
  sizeBytes: loaded.blob.size,
  ...(loaded.expandedSizeBytes === undefined ? {} : { expandedSizeBytes: loaded.expandedSizeBytes }),
});
