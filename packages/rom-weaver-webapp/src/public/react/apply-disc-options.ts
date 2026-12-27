import { type Disc, describeDisc, getDiscOrigin, relateDiscs, renameDisc } from "../../lib/disc/disc-model.ts";
import { toDiscOutputBaseName } from "../../lib/output/output-name-validation.ts";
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

/**
 * The discs among Apply's ROM cards, each card's rows given together. A lone disc is named after the output,
 * as `nameDiscFiles` saves it.
 */
const readApplyDiscs = (groups: RomInputGroup[], outputName: string): Disc[] => {
  const discs = groups.flatMap((group) => {
    const disc = readApplyDisc(group.kind === "disc" ? group.rows.map((entry) => entry.row) : [group.row]);
    return disc ? [disc] : [];
  });
  const related = relateDiscs(discs);
  const [disc] = related;
  const name = toDiscOutputBaseName(outputName);
  if (!(disc && name) || related.length > 1) return related;
  return relateDiscs([renameDisc(disc, name) ?? disc]);
};

/** The container the ROM was unpacked from, for the switch's "CHD in" wording. */
const readApplyDiscOrigin = (romInputs: RomInputRowState[]) => {
  const source = romInputs.find((row) => row.archivePathEntries?.length)?.archivePathEntries?.[0]?.fileName;
  return source ? getDiscOrigin(source) : undefined;
};

export { readApplyDisc, readApplyDiscOrigin, readApplyDiscs };
