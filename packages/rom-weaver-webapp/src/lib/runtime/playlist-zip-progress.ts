import type { RomWeaverRunJsonEvent } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

/** The store's share of the bar, as a fraction of one compressed disc's share. */
const STORE_WEIGHT = 0.1;

/** A running ZIP never reads 100; only the playlist command's own report does. */
const MAX_RUNNING_PERCENT = 99;

/** A disc `--compress` copies as it is. */
const COMPRESSED_DISC_FILE = /\.(chd|rvz)$/i;

/** The `format`s of the CHD and RVZ handlers' progress events; the ZIP store reports another. */
const DISC_FORMATS: ReadonlySet<unknown> = new Set(["chd", "rvz"]);

const countDiscsToCompress = (discPaths: readonly string[], compress: boolean) =>
  compress ? discPaths.filter((path) => !COMPRESSED_DISC_FILE.test(path)).length : 0;

/** The playlist command's percent-less event that it begins compressing the next disc. */
const isDiscCompressionStart = (event: RomWeaverRunJsonEvent) =>
  event.command === "playlist" && event.stage === "compress" && typeof event.percent !== "number";

const isPlaylistFinished = (event: RomWeaverRunJsonEvent) =>
  event.command === "playlist" && event.status === "succeeded";

/**
 * Maps one playlist ZIP's events onto a percent from 0 to 100 that never falls.
 * Each compressed disc weighs 1 and the store 0.1, or 1 with no disc compressed.
 */
const createPlaylistZipProgress = (discsToCompress: number) => {
  const storeWeight = discsToCompress > 0 ? STORE_WEIGHT : 1;
  const totalWeight = discsToCompress + storeWeight;
  let startedDiscs = 0;
  let highestPercent = 0;
  return (event: RomWeaverRunJsonEvent): number | null => {
    if (isPlaylistFinished(event)) return 100;
    if (isDiscCompressionStart(event)) {
      startedDiscs += 1;
      return null;
    }
    if (typeof event.percent !== "number" || Number.isNaN(event.percent)) return null;
    const fraction = Math.min(Math.max(event.percent, 0), 100) / 100;
    const compressing = discsToCompress > 0 && DISC_FORMATS.has(event.format);
    const currentDisc = Math.min(Math.max(startedDiscs - 1, 0), discsToCompress - 1);
    const finishedWeight = compressing ? currentDisc + fraction : discsToCompress + fraction * storeWeight;
    const percent = Math.min((finishedWeight / totalWeight) * 100, MAX_RUNNING_PERCENT);
    highestPercent = Math.max(highestPercent, percent);
    return highestPercent;
  };
};

/** Wraps a listener so its percent runs once from 0 to 100 across the ZIP. */
const withPlaylistZipProgress = (
  discsToCompress: number,
  onEvent?: (event: RomWeaverRunJsonEvent) => void,
): ((event: RomWeaverRunJsonEvent) => void) | undefined => {
  if (!onEvent) return undefined;
  const toPercent = createPlaylistZipProgress(discsToCompress);
  return (event) => {
    const percent = toPercent(event);
    onEvent(percent === null ? event : { ...event, percent });
  };
};

export { countDiscsToCompress, withPlaylistZipProgress };
