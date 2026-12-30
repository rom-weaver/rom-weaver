import { useEffect, useMemo, useState } from "react";
import { type Disc, describeDisc, isDiscSheetName, readDiscSets } from "../../lib/disc/disc-model.ts";
import { layOutDiscFiles, readOutputDiscs, readOutputFiles } from "../../lib/disc/disc-rewrite.ts";
import { getBaseFileName } from "../../lib/input/path-utils.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { hasBinDiscEvidence, loadBrowserRuntime, type ValidatedCompressInput } from "../compress-service.ts";
import { isCompressedSet, selectConvertExtractSource } from "../convert-service.ts";
import { type ExtractSelection, outputPath } from "../extract-service.ts";
import { useFormDiscs } from "../use-form-discs.ts";

/**
 * The CUE to skip when two sheets hold one disc as a GDI and a CUE: they share a folder, and a base name or a
 * supplied track. A GDI with missing tracks replaces nothing.
 */
const findReplacedCue = (discs: Disc<File>[]) => {
  if (discs.length !== 2) return;
  const cue = discs.find((disc) => disc.sheetKind === "cue");
  const gdi = discs.find((disc) => disc.sheetKind === "gdi");
  if (!(cue?.sharesFiles && gdi) || gdi.missing.length) return;
  return { cue, gdi, skipped: [cue.sheet, ...cue.files.filter((file) => !gdi.files.includes(file))] };
};

/** Prefers the GDI when a container holds one disc as a GDI and a CUE. */
const selectConvertDisc = async (outputs: PublicOutput[]) => {
  // A sheet without tracks, such as the `._` twin macOS adds to a ZIP, is no disc.
  const replaced = findReplacedCue(await readOutputDiscs(outputs));
  if (!replaced) return;
  const { cue, gdi } = replaced;
  const skipped = new Set(replaced.skipped.map((file) => (cue.folder ?? "") + file.name));
  return {
    cue: cue.sheet.name,
    gdi: gdi.sheet.name,
    outputs: outputs.filter((output) => !skipped.has(outputPath(output))),
  };
};

type ReplacedCue = ReturnType<typeof findReplacedCue>;
type LooseSelection = { files: File[]; replaced: ReplacedCue; staged: File[] };

const NO_FILES: File[] = [];

const describeReplacedCue = (localizer: Localizer, replaced: ReplacedCue): string[] =>
  replaced
    ? [localizer.message("ui.convert.usedGdi", { cue: replaced.cue.sheet.name, gdi: replaced.gdi.sheet.name })]
    : [];

/** `removed`, plus the skipped CUE and its tracks when their GDI is removed. They have no card of their own. */
const addReplacedFiles = (removed: File[], replaced: ReplacedCue): File[] =>
  replaced && removed.includes(replaced.gdi.sheet) ? [...removed, ...replaced.skipped] : removed;

/**
 * The staged files to convert, without a CUE that a loose GDI replaces. Until the sheets are read, `files`
 * holds every staged file and `readyFiles` none.
 */
const useLooseConvertFiles = (staged: File[]) => {
  const [selection, setSelection] = useState<LooseSelection | null>(null);
  const hasBothSheets = ["cue", "gdi"].every((kind) =>
    staged.some((file) => file.name.toLowerCase().endsWith(`.${kind}`)),
  );
  useEffect(() => {
    if (!hasBothSheets) return;
    let isCurrent = true;
    const select = (replaced: ReplacedCue) => {
      if (!isCurrent) return;
      const files = replaced ? staged.filter((file) => !replaced.skipped.includes(file)) : staged;
      setSelection({ files, replaced, staged });
    };
    // An unreadable sheet replaces nothing; validation reports it.
    void readDiscSets(staged).then(
      ({ discs }) => select(findReplacedCue(discs)),
      () => select(undefined),
    );
    return () => {
      isCurrent = false;
    };
  }, [hasBothSheets, staged]);
  if (!hasBothSheets) return { files: staged, readyFiles: staged, replaced: undefined };
  if (selection?.staged !== staged) return { files: staged, readyFiles: NO_FILES, replaced: undefined };
  return { files: selection.files, readyFiles: selection.files, replaced: selection.replaced };
};

type ConvertDiscOptions = {
  extraction: {
    busy: boolean;
    discs: Disc<File>[];
    extract: (file: File, companions: File[]) => Promise<void>;
    outputs: PublicOutput[];
  };
  files: File[];
  validated: ValidatedCompressInput | null;
};

/** Whether the container lists a disc sheet. Such a container is unpacked before it is shown. */
const holdsDisc = async (file: File): Promise<boolean> => {
  const probe = (await loadBrowserRuntime()).compression.probe;
  const listed = await probe?.({ source: file }).catch(() => undefined);
  return !!listed?.entries.some((entry) => isDiscSheetName(entry.filename));
};

/** The discs the staged files hold: loose sheets, or a container unpacked when staged. */
const useConvertDisc = ({ extraction, files, validated }: ConvertDiscOptions) => {
  const { busy, discs: extractedDiscs, extract, outputs } = extraction;
  const looseDiscs = useFormDiscs(files);
  const container: ExtractSelection | null = useMemo(
    () => (isCompressedSet(files) ? selectConvertExtractSource(files) : null),
    [files],
  );
  const [unpacked, setUnpacked] = useState<ExtractSelection | null>(null);

  useEffect(() => {
    if (!container) return;
    let isCurrent = true;
    void holdsDisc(container.file).then((hasDisc) => {
      if (!(isCurrent && hasDisc)) return;
      setUnpacked(container);
      void extract(container.file, container.companions);
    });
    return () => {
      isCurrent = false;
    };
  }, [container, extract]);

  // A cancelled or failed unpack leaves nothing, so the container shows as a file again and Run can retry it.
  const isContainerDisc = !!container && unpacked === container && (busy || outputs.length + extractedDiscs.length > 0);
  const discs = isContainerDisc ? extractedDiscs : looseDiscs;
  const loneBin = files.length === 1 && /\.bin$/i.test(files[0]?.name ?? "") ? files[0] : undefined;
  return {
    binWithoutCue: loneBin && hasBinDiscEvidence(validated?.probe) ? loneBin : undefined,
    container: isContainerDisc ? container : null,
    discs,
    missingTracks: discs.some((disc) => disc.missing.length > 0),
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
  describeReplacedCue,
  readDiscRunFiles,
  selectConvertDisc,
  useConvertDisc,
  useLooseConvertFiles,
};
