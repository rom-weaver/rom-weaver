import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { CompressionWorkflowOptions, PublicOutput } from "../../types/workflow-runtime-types.ts";
import { getBaseFileName } from "../input/path-utils.ts";
import { type Disc, isDiscSheetName, planDiscLayout, readDiscSets } from "./disc-model.ts";

type RewriteOptions = Pick<CompressionWorkflowOptions, "onProgress" | "signal">;

/** The outputs in the chosen layout. `created` are the new ones, which the caller MUST dispose with its own. */
type DiscLayoutResult = { created: PublicOutput[]; outputs: PublicOutput[] };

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

/**
 * The discs to rewrite. Sheets that share a file, or a name, stay as they are: rewriting them would write one
 * file twice or take a file the other sheet names.
 */
const discsToRewrite = (discs: Disc<File>[], split: boolean): Set<Disc<File>> => {
  const collides = (disc: Disc<File>) =>
    discs.some(
      (other) =>
        other !== disc &&
        (other.name.toLowerCase() === disc.name.toLowerCase() || other.files.some((file) => disc.files.includes(file))),
    );
  return new Set(
    discs.filter((disc) => !(disc.missing.length || collides(disc)) && planDiscLayout(disc, split).changed),
  );
};

const extractDisc = async (
  disc: Disc<File>,
  split: boolean,
  compression: WorkflowRuntime["compression"],
  options: RewriteOptions,
): Promise<PublicOutput[]> => {
  const extract = compression.extract;
  if (!extract) throw new Error("Extraction is not available in this browser.");
  const result = await extract({
    companionFiles: disc.files,
    entries: [],
    extractAll: true,
    options: { ...options, chdSplitBin: split },
    source: disc.sheet,
  });
  return result.outputs;
};

/** The discs among `outputs`, one folder at a time. */
const readOutputDiscs = async (outputs: PublicOutput[]): Promise<Disc<File>[]> => {
  const folders = [...new Set(outputs.map(folderOf))];
  const perFolder = await Promise.all(
    folders.map((folder) => readFolderDiscs(outputs.filter((output) => folderOf(output) === folder))),
  );
  return perFolder.flatMap(({ discs }) => discs);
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
  try {
    for (const folder of new Set(outputs.map(folderOf))) {
      const { discs, byFile } = await readFolderDiscs(outputs.filter((output) => folderOf(output) === folder));
      for (const disc of discsToRewrite(discs, split)) {
        const extracted = await extractDisc(disc, split, compression, options);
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
  return { created, outputs: [...outputs.filter((output) => !replaced.has(output)), ...rewritten] };
};

/** The files an extraction wrote, readable as inputs again. */
const readOutputFiles = (outputs: PublicOutput[]): Promise<File[]> => Promise.all(outputs.map(readOutputFile));

/**
 * The staged files with every complete disc rewritten to the chosen layout. Callers MUST `dispose` once
 * they are done with `files`.
 */
const layOutDiscFiles = async (
  files: File[],
  split: boolean,
  compression: WorkflowRuntime["compression"],
  options: RewriteOptions = {},
): Promise<{ dispose: () => Promise<void>; files: File[] }> => {
  const { discs, others } = await readDiscSets(files);
  const created: PublicOutput[] = [];
  const dispose = async () => {
    await Promise.all(created.map((output) => output.dispose()));
  };
  const laidOut = [...others];
  const rewrite = discsToRewrite(discs, split);
  try {
    for (const disc of discs) {
      if (!rewrite.has(disc)) {
        laidOut.push(disc.sheet, ...disc.files);
        continue;
      }
      const extracted = await extractDisc(disc, split, compression, options);
      created.push(...extracted);
      laidOut.push(...(await readOutputFiles(extracted)));
    }
  } catch (error) {
    await dispose().catch(() => undefined);
    throw error;
  }
  // Two sheets that are kept can name one file.
  return { dispose, files: [...new Set(laidOut)] };
};

export { applyDiscLayout, layOutDiscFiles, readOutputDiscs, readOutputFiles };
