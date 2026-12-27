import { type Disc, describeDisc, getDiscOrigin, relateDiscs, renameDisc } from "../../lib/disc/disc-model.ts";
import { toDiscOutputBaseName } from "../../lib/output/output-name-validation.ts";
import type { RomInputGroup } from "./apply-rom-input-rows.tsx";
import type { RomInputRowState } from "./patcher-ui-state.ts";

/**
 * The disc behind one Apply ROM card, read from the sheet text staging kept and the track rows' sizes. A card
 * with a CUE and a GDI gives one disc for each, GDI first, as the run reads them.
 */
const readApplyCardDiscs = (rows: RomInputRowState[]): Disc[] => {
  const tracks = rows
    .filter((row) => row.kind !== "cue" && row.kind !== "gdi")
    .map((row) => ({ name: row.info.fileName, size: row.size ?? row.sourceSize ?? 0 }));
  const [first] = tracks;
  if (!first) return [];
  return (["gdi", "cue"] as const).flatMap((kind) => {
    const text = rows.find((row) => row[`${kind}Text`])?.[`${kind}Text`];
    if (!text) return [];
    const sheetName =
      rows.find((row) => row[`${kind}FileName`])?.[`${kind}FileName`] ||
      `${first.name.replace(/( \(Track \d+\))?\.[^.]+$/i, "")}.${kind}`;
    return describeDisc({ name: sheetName, size: new TextEncoder().encode(text).byteLength }, text, tracks);
  });
};

/**
 * The discs among Apply's ROM cards, each card's rows given together. A lone disc is named after the output,
 * as `nameDiscFiles` saves it.
 */
const readApplyDiscs = (groups: RomInputGroup[], outputName: string): Disc[] => {
  const discs = groups.flatMap((group) =>
    readApplyCardDiscs(group.kind === "disc" ? group.rows.map((entry) => entry.row) : [group.row]),
  );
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

export { readApplyCardDiscs, readApplyDiscOrigin, readApplyDiscs };
