import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { CompressionWorkflowOptions, PublicOutput } from "../../types/workflow-runtime-types.ts";
import { getBaseFileName } from "../input/path-utils.ts";
import { type Disc, isDiscSheetName, planDiscLayout, readDiscSets, renameDisc } from "./disc-model.ts";
import { decodeBytes, rewriteSheetReferences } from "./sheet-references.ts";

type RewriteOptions = Pick<CompressionWorkflowOptions, "onProgress" | "signal">;

/**
 * The outputs in the chosen layout. `created` are the new ones, which the caller MUST dispose with its own.
 * `warnings` name the discs kept as stored.
 */
type DiscLayoutResult = { created: PublicOutput[]; outputs: PublicOutput[]; warnings: string[] };

/** The disc rewritten, or why the engine does not read its sheet. */
type DiscExtraction = { outputs: PublicOutput[]; warning?: string };

const outputPath = (output: PublicOutput): string => output.relativePath || output.fileName;
const folderOf = (output: PublicOutput): string =>
  outputPath(output).slice(0, -getBaseFileName(outputPath(output)).length);

const readOutputFile = async (output: PublicOutput): Promise<File> => {
  const stored = await output.vfs.getFile?.(output.path);
  if (!stored) throw new Error(`Extracted file is not available: ${output.fileName}`);
  return new File([stored], output.fileName);
};

/** The sheets of one folder of outputs, with the outputs each one names. */
const readFolderDiscs = async (outputs: PublicOutput[]) => {
  const hasSheet = outputs.some((output) => isDiscSheetName(output.fileName));
  if (!hasSheet) return { discs: [], byFile: new Map<File, PublicOutput>() };
  const files = await Promise.all(outputs.map(readOutputFile));
  const byFile = new Map(files.map((file, index) => [file, outputs[index] as PublicOutput]));
  const { discs } = await readDiscSets(files);
  return { byFile, discs };
};

const discsToRewrite = (discs: Disc<File>[], split: boolean): Set<Disc<File>> =>
  new Set(discs.filter((disc) => !disc.missing.length && planDiscLayout(disc, split).changed));

const extractDisc = async (
  disc: Disc<File>,
  split: boolean,
  compression: WorkflowRuntime["compression"],
  options: RewriteOptions,
): Promise<DiscExtraction> => {
  const extract = compression.extract;
  if (!extract) throw new Error("Extraction is not available in this browser.");
  try {
    const result = await extract({
      companionFiles: disc.files,
      entries: [],
      extractAll: true,
      options: { ...options, chdSplitBin: split },
      source: disc.sheet,
    });
    return { outputs: result.outputs };
  } catch (error) {
    // The engine reads fewer sheet directives and track file types than a disc may use.
    const isRejectedSheet = error instanceof Error && "kind" in error && error.kind === "validation";
    if (!isRejectedSheet) throw error;
    return { outputs: [], warning: `Kept ${disc.sheet.name} as stored: ${error.message}` };
  }
};

/** The discs among `outputs`, one folder at a time. */
const readOutputDiscs = async (outputs: PublicOutput[]): Promise<Disc<File>[]> => {
  const folders = [...new Set(outputs.map(folderOf))];
  const perFolder = await Promise.all(
    folders.map((folder) => readFolderDiscs(outputs.filter((output) => folderOf(output) === folder))),
  );
  return perFolder.flatMap(({ discs }, index) => discs.map((disc) => ({ ...disc, folder: folders[index] })));
};

/**
 * Rewrite every complete disc among `outputs` to one BIN, or with `split` to one BIN per track.
 * Discs already in that layout, and files that are no disc, stay as they are.
 */
const applyDiscLayout = async (
  outputs: PublicOutput[],
  split: boolean,
  compression: WorkflowRuntime["compression"],
  options: RewriteOptions = {},
): Promise<DiscLayoutResult> => {
  const created: PublicOutput[] = [];
  const replaced = new Set<PublicOutput>();
  const rewritten: PublicOutput[] = [];
  const warnings: string[] = [];
  try {
    for (const folder of new Set(outputs.map(folderOf))) {
      const { discs, byFile } = await readFolderDiscs(outputs.filter((output) => folderOf(output) === folder));
      for (const disc of discsToRewrite(discs, split)) {
        const { outputs: extracted, warning } = await extractDisc(disc, split, compression, options);
        if (warning) {
          warnings.push(warning);
          continue;
        }
        created.push(...extracted);
        rewritten.push(...extracted.map((output) => ({ ...output, relativePath: `${folder}${output.fileName}` })));
        for (const file of [disc.sheet, ...disc.files]) {
          const output = byFile.get(file);
          if (output) replaced.add(output);
        }
      }
    }
  } catch (error) {
    await Promise.all(created.map((output) => output.dispose().catch(() => undefined)));
    throw error;
  }
  return { created, outputs: [...outputs.filter((output) => !replaced.has(output)), ...rewritten], warnings };
};

/** The files an extraction wrote, readable as inputs again. Their names keep the folder they were in. */
const readOutputFiles = (outputs: PublicOutput[]): Promise<File[]> =>
  Promise.all(outputs.map(async (output) => new File([await readOutputFile(output)], outputPath(output))));

/**
 * `files` with their one disc saved under `name`, as `renameDisc` names it. They stay as they are with no disc,
 * with several, or when the disc cannot take the name.
 */
const nameDiscFiles = async (files: File[], name: string): Promise<File[]> => {
  const { discs } = await readDiscSets(files);
  const [disc] = discs;
  if (!disc || discs.length > 1) return files;
  // A disc in neither layout was kept as stored, so its BINs have no new names to take.
  const isLaidOut = disc.referenced.length === 1 || disc.referenced.length === disc.tracks.length;
  const renamed = isLaidOut ? renameDisc(disc, name) : undefined;
  if (!renamed) return files;
  const names = new Map(disc.files.map((file, index) => [file, renamed.files[index]?.name ?? file.name]));
  // The sheet is read one byte per character, and references follow the order of `disc.files`.
  const references = new Map<string, string>();
  const sheet = await rewriteSheetReferences(disc.sheet, (reference) => {
    const next = references.get(reference) ?? renamed.files[references.size]?.name;
    if (next === undefined) return undefined;
    references.set(reference, next);
    return decodeBytes(new TextEncoder().encode(next));
  });
  return files.map((file) => {
    if (file === disc.sheet) return new File([sheet], renamed.sheet.name);
    const next = names.get(file);
    return next === undefined ? file : new File([file], next);
  });
};

/**
 * The staged files with every complete disc rewritten to the chosen layout. `warnings` name the discs kept
 * as stored. Callers MUST `dispose` once they are done with `files`.
 */
const layOutDiscFiles = async (
  files: File[],
  split: boolean,
  compression: WorkflowRuntime["compression"],
  options: RewriteOptions = {},
): Promise<{ dispose: () => Promise<void>; files: File[]; warnings: string[] }> => {
  const { discs, others } = await readDiscSets(files);
  const created: PublicOutput[] = [];
  const dispose = async () => {
    await Promise.all(created.map((output) => output.dispose()));
  };
  const laidOut = [...others];
  const warnings: string[] = [];
  const rewrite = discsToRewrite(discs, split);
  try {
    for (const disc of discs) {
      const extraction = rewrite.has(disc) ? await extractDisc(disc, split, compression, options) : undefined;
      if (extraction?.warning) warnings.push(extraction.warning);
      if (!extraction || extraction.warning) {
        laidOut.push(disc.sheet, ...disc.files);
        continue;
      }
      const extracted = extraction.outputs;
      created.push(...extracted);
      laidOut.push(...(await readOutputFiles(extracted)));
    }
  } catch (error) {
    await dispose().catch(() => undefined);
    throw error;
  }
  // Two sheets that are kept can name one file.
  return { dispose, files: [...new Set(laidOut)], warnings };
};

export { applyDiscLayout, layOutDiscFiles, nameDiscFiles, readOutputDiscs, readOutputFiles };
