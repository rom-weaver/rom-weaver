import type { RomWeaverRunJsonEvent } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

/** The store's share of the bar, as a fraction of one compressed disc's share. */
const STORE_WEIGHT = 0.1;

/** A running ZIP never reads 100; only the playlist command's own report does. */
const MAX_RUNNING_PERCENT = 99;

const CHD_FILE = /\.chd$/i;

/** The `format` of the CHD handler's progress events; the ZIP store reports another. */
const CHD_FORMAT = "chd";

/** How many discs `--chd` compresses: every disc that is not a CHD already. */
const countDiscsToCompress = (discPaths: readonly string[], chd: boolean) =>
  chd ? discPaths.filter((path) => !CHD_FILE.test(path)).length : 0;

/** The playlist command's percent-less event that it begins compressing the next disc. */
const isDiscCompressionStart = (event: RomWeaverRunJsonEvent) =>
  event.command === "playlist" && event.stage === "compress" && typeof event.percent !== "number";

const isPlaylistFinished = (event: RomWeaverRunJsonEvent) =>
  event.command === "playlist" && event.status === "succeeded";

/**
 * Maps the engine's progress events of one playlist ZIP onto a single percent from 0 to 100.
 *
 * The engine reports each disc's CHD compression and then the ZIP store, each from 0 to 100.
 * Each compressed disc takes an equal slice of the whole and the store takes a smaller last one.
 * With no disc compressed, the store takes the whole bar.
 * The result never falls, and stays under 100 until the playlist command reports it is done.
 * It returns `null` for an event that carries no percent.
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
    const compressing = discsToCompress > 0 && event.format === CHD_FORMAT;
    const currentDisc = Math.min(Math.max(startedDiscs - 1, 0), discsToCompress - 1);
    const finishedWeight = compressing ? currentDisc + fraction : discsToCompress + fraction * storeWeight;
    const percent = Math.min((finishedWeight / totalWeight) * 100, MAX_RUNNING_PERCENT);
    highestPercent = Math.max(highestPercent, percent);
    return highestPercent;
  };
};

/** Wraps an event listener so the percent it sees runs once from 0 to 100 across the whole ZIP. */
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
