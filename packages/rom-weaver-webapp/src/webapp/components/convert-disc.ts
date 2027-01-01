import { useEffect, useMemo, useRef, useState } from "react";
import { type Disc, describeDisc, isDiscSheetName } from "../../lib/disc/disc-model.ts";
import { layOutDiscFiles, readOutputDiscs, readOutputFiles } from "../../lib/disc/disc-rewrite.ts";
import { getBaseFileName } from "../../lib/input/path-utils.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { hasBinDiscEvidence, loadBrowserRuntime, type ValidatedCompressInput } from "../compress-service.ts";
import { isCompressedSet, selectConvertExtractSource } from "../convert-service.ts";
import { type ExtractSelection, outputPath } from "../extract-service.ts";
import { useFormDiscs, useReadDiscs } from "../use-form-discs.ts";

type ReplacedCue = { cue: Disc<File>; gdi: Disc<File>; skipped: File[] };

/**
 * A same-folder GDI replaces a CUE that shares its base name or a track. A GDI with missing tracks replaces
 * nothing; `skipped` omits tracks another disc uses.
 */
const findReplacedCues = (discs: Disc<File>[]): ReplacedCue[] => {
  const isSameDisc = (cue: Disc<File>, gdi: Disc<File>) =>
    cue.folder === gdi.folder &&
    (cue.name.toLowerCase() === gdi.name.toLowerCase() || cue.files.some((file) => gdi.files.includes(file)));
  const gdis = discs.filter((disc) => disc.sheetKind === "gdi" && !disc.missing.length);
  const pairs = discs.flatMap((cue) => {
    const gdi = cue.sheetKind === "cue" ? gdis.find((disc) => isSameDisc(cue, disc)) : undefined;
    return gdi ? [{ cue, gdi }] : [];
  });
  const kept = discs.filter((disc) => !pairs.some(({ cue }) => cue === disc));
  const used = new Set(kept.flatMap((disc) => disc.files));
  return pairs.map(({ cue, gdi }) => ({
    cue,
    gdi,
    skipped: [cue.sheet, ...cue.files.filter((file) => !used.has(file))],
  }));
};

const sheetPath = (disc: Disc<File>) => (disc.folder ?? "") + disc.sheet.name;

const describeReplacedCues = (localizer: Localizer, replaced: Pick<ReplacedCue, "cue" | "gdi">[]): string[] =>
  replaced.map(({ cue, gdi }) => localizer.message("ui.convert.usedGdi", { cue: sheetPath(cue), gdi: sheetPath(gdi) }));

/** Prefers the GDI for each disc a container holds as a GDI and a CUE. */
const selectConvertDisc = async (localizer: Localizer, outputs: PublicOutput[]) => {
  // A sheet without tracks, such as the `._` twin macOS adds to a ZIP, is no disc.
  const replaced = findReplacedCues(await readOutputDiscs(outputs));
  if (!replaced.length) return;
  const skipped = new Set(
    replaced.flatMap(({ cue, skipped: files }) => files.map((file) => (cue.folder ?? "") + file.name)),
  );
  return {
    outputs: outputs.filter((output) => !skipped.has(outputPath(output))),
    warnings: describeReplacedCues(localizer, replaced),
  };
};

const NO_FILES: File[] = [];

/** `removed`, plus each skipped CUE and its tracks whose GDI is removed. They have no card of their own. */
const addReplacedFiles = (removed: File[], replaced: ReplacedCue[]): File[] => [
  ...removed,
  ...replaced.flatMap(({ gdi, skipped }) => (removed.includes(gdi.sheet) ? skipped : [])),
];

/**
 * The staged files to convert, without the CUEs that loose GDIs replace. Until the sheets are read, `files`
 * holds every staged file and `readyFiles` none. `packsAll` keeps every file, because an archive can hold both sheets.
 */
const useLooseConvertFiles = (staged: File[], packsAll: boolean) => {
  const discs = useReadDiscs(staged);
  return useMemo(() => {
    if (packsAll) return { files: staged, readyFiles: staged, replaced: [] };
    const replaced = findReplacedCues(discs ?? []);
    const skipped = new Set(replaced.flatMap((pair) => pair.skipped));
    const files = skipped.size ? staged.filter((file) => !skipped.has(file)) : staged;
    return { files, readyFiles: discs ? files : NO_FILES, replaced };
  }, [discs, packsAll, staged]);
};

type ConvertDiscOptions = {
  extraction: {
    busy: boolean;
    discs: Disc<File>[];
    extract: (file: File, companions: File[]) => Promise<void>;
    outputs: PublicOutput[];
  };
  files: File[];
  /** Set while the picker opens a staged archive, which then MUST NOT unpack by itself. */
  opening: boolean;
  /** The files are packed as they are. An archive among them stays closed and a missing track stops nothing. */
  packsAll: boolean;
  validated: ValidatedCompressInput | null;
};

/** Whether the container lists a disc sheet. Such a container is unpacked before it is shown. */
const holdsDisc = async (file: File): Promise<boolean> => {
  const probe = (await loadBrowserRuntime()).compression.probe;
  const listed = await probe?.({ source: file }).catch(() => undefined);
  return !!listed?.entries.some((entry) => isDiscSheetName(entry.filename));
};

/** The one container that the staged files make up, unless the run packs them as they are. */
const selectPackedSource = (files: File[], packsAll: boolean): ExtractSelection | null =>
  !packsAll && isCompressedSet(files) ? selectConvertExtractSource(files) : null;

/** Unpacks a container that holds a disc, once. Returns the last one it started on. */
const useUnpackDiscOnce = (
  container: ExtractSelection | null,
  extract: ConvertDiscOptions["extraction"]["extract"],
) => {
  const [unpacked, setUnpacked] = useState<ExtractSelection | null>(null);
  // Closing the picker restores the same container, which MUST NOT unpack a second time.
  const startedRef = useRef<ExtractSelection | null>(null);

  useEffect(() => {
    if (!container || startedRef.current === container) return;
    let isCurrent = true;
    void holdsDisc(container.file).then((hasDisc) => {
      if (!(isCurrent && hasDisc)) return;
      startedRef.current = container;
      setUnpacked(container);
      void extract(container.file, container.companions);
    });
    return () => {
      isCurrent = false;
    };
  }, [container, extract]);

  return unpacked;
};

/** The discs the staged files hold: loose sheets, or a container unpacked when staged. */
const useConvertDisc = ({ extraction, files, opening, packsAll, validated }: ConvertDiscOptions) => {
  const { busy, discs: extractedDiscs, extract, outputs } = extraction;
  const looseDiscs = useFormDiscs(files);
  const packedSource = useMemo(() => selectPackedSource(files, packsAll), [files, packsAll]);
  const container = opening ? null : packedSource;
  const unpacked = useUnpackDiscOnce(container, extract);

  // A cancelled or failed unpack leaves nothing, so the container shows as a file again and Run can retry it.
  const isContainerDisc = !!container && unpacked === container && (busy || outputs.length + extractedDiscs.length > 0);
  const discs = isContainerDisc ? extractedDiscs : looseDiscs;
  const loneBin = !packsAll && files.length === 1 && /\.bin$/i.test(files[0]?.name ?? "") ? files[0] : undefined;
  return {
    binWithoutCue: loneBin && hasBinDiscEvidence(validated?.probe) ? loneBin : undefined,
    container: isContainerDisc ? container : null,
    discs,
    missingTracks: !packsAll && discs.some((disc) => disc.missing.length > 0),
  };
};

/** `files` without those that no sheet among them names and without sheets that name none. CHD and PBP refuse both. */
const dropUnreferencedFiles = async (files: File[]): Promise<File[]> => {
  const trackName = (name: string) => getBaseFileName(name).toLowerCase();
  const sheets = files.filter((file) => isDiscSheetName(file.name));
  const discs = await Promise.all(sheets.map(async (sheet) => describeDisc(sheet, await sheet.text(), [])));
  const referenced = new Set(discs.flatMap((disc) => disc.referenced.map(trackName)));
  const discSheets = new Set(discs.flatMap((disc) => (disc.referenced.length ? [disc.sheet] : [])));
  return files.filter((file) => discSheets.has(file) || referenced.has(trackName(file.name)));
};

/** The files of an unpacked container that a `format` run compresses. */
const readContainerDiscFiles = async (
  extracted: { outputs: PublicOutput[]; source: PublicOutput[] },
  format: string,
): Promise<File[]> => {
  // CHD has no folders; PBP keeps folder names so same-named tracks fit.
  if (format === "chd") {
    const flat = extracted.source.map((output) => ({ ...output, relativePath: undefined }));
    return dropUnreferencedFiles(await readOutputFiles(flat));
  }
  if (format === "pbp") return dropUnreferencedFiles(await readOutputFiles(extracted.source));
  return readOutputFiles(extracted.outputs);
};

/**
 * Returns the disc compression files. CHD and PBP use pre-layout `source` files.
 * ZIP and 7z use the selected BIN layout. Callers MUST `dispose` when done.
 */
const readDiscRunFiles = async (request: {
  extracted: { outputs: PublicOutput[]; source: PublicOutput[] };
  files: File[];
  format: string;
  isContainer: boolean;
  signal?: AbortSignal;
  split: boolean;
}): ReturnType<typeof layOutDiscFiles> => {
  const { extracted, files, format, isContainer, signal, split } = request;
  if (isContainer || format === "chd" || format === "pbp") {
    const runFiles = isContainer ? await readContainerDiscFiles(extracted, format) : files;
    return { dispose: async () => undefined, files: runFiles, warnings: [] };
  }
  const { compression } = await loadBrowserRuntime();
  return layOutDiscFiles(files, { compression, signal, split });
};

export {
  addReplacedFiles,
  describeReplacedCues,
  readDiscRunFiles,
  selectConvertDisc,
  useConvertDisc,
  useLooseConvertFiles,
};
