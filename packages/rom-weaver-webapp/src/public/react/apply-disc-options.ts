import { type Disc, describeDisc, getDiscOrigin, relateDiscs } from "../../lib/disc/disc-model.ts";
import type { RomInputGroup } from "./apply-rom-input-rows.tsx";
import type { RomInputRowState } from "./patcher-ui-state.ts";

/** The disc behind one Apply ROM card, read from the sheet text staging kept and the track rows' sizes. */
const readApplyDisc = (rows: RomInputRowState[]): Disc | undefined => {
  const cueText = rows.find((row) => row.cueText)?.cueText;
  const gdiText = rows.find((row) => row.gdiText)?.gdiText;
  const text = gdiText || cueText;
  const tracks = rows
    .filter((row) => row.kind !== "cue" && row.kind !== "gdi")
    .map((row) => ({ name: row.info.fileName, size: row.size ?? row.sourceSize ?? 0 }));
  const [first] = tracks;
  if (!(text && first)) return undefined;
  const sheetName =
    rows.find((row) => row.sheetFileName)?.sheetFileName ||
    `${first.name.replace(/( \(Track \d+\))?\.[^.]+$/i, "")}.${gdiText ? "gdi" : "cue"}`;
  return describeDisc({ name: sheetName, size: new TextEncoder().encode(text).byteLength }, text, tracks);
};

/** Apply renames a one-BIN CUE set after the output, as `createArchiveEntriesFromOutputAssets` does. */
const nameAsSaved = (disc: Disc, outputName: string): Disc => {
  if (!(disc.sheetKind === "cue" && disc.referenced.length === 1)) return disc;
  return {
    ...disc,
    files: disc.files.map((file) => ({ name: `${outputName}.bin`, size: file.size })),
    name: outputName,
    sheet: { name: `${outputName}.cue`, size: disc.sheet.size },
  };
};

/** The discs among Apply's ROM cards, each card's rows given together, named as Apply saves them. */
const readApplyDiscs = (groups: RomInputGroup[], outputName: string): Disc[] =>
  relateDiscs(
    groups.flatMap((group) => {
      const disc = readApplyDisc(group.kind === "disc" ? group.rows.map((entry) => entry.row) : [group.row]);
      return disc ? nameAsSaved(disc, outputName) : [];
    }),
  );

/** The container the ROM was unpacked from, for the switch's "CHD in" wording. */
const readApplyDiscOrigin = (romInputs: RomInputRowState[]) => {
  const source = romInputs.find((row) => row.archivePathEntries?.length)?.archivePathEntries?.[0]?.fileName;
  return source ? getDiscOrigin(source) : undefined;
};

export { readApplyDisc, readApplyDiscOrigin, readApplyDiscs };
