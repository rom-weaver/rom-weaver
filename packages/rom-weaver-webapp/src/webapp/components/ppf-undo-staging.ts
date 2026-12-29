import { isCueEntryFileName, isGdiEntryFileName } from "../../lib/input/archive.ts";
import { createArchiveOutput } from "../../lib/output/archive-output-service.ts";
import type { useCandidateSelection } from "../../public/react/candidate-selection.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { SourceMetadata } from "../../types/workflow-source.ts";

type PreparedUndoInput = {
  file: File;
  kind: "patch" | "rom";
  output?: PublicOutput;
  companions?: PublicOutput[];
  target?: string;
  metadata?: SourceMetadata;
};

type BrowserRuntime = (typeof import("../../platform/browser/workflow-runtime.ts"))["browserRuntime"];
type Ingested = Awaited<ReturnType<NonNullable<NonNullable<BrowserRuntime["ingest"]>["run"]>>>;
type IngestedAsset = Ingested["result"]["assets"][number];
type SelectFile = ReturnType<typeof useCandidateSelection>["selectFile"];
type ChosenInputs = Partial<Record<PreparedUndoInput["kind"], PreparedUndoInput>>;

type CollectedInputs = {
  candidates: PreparedUndoInput[];
  notices: string[];
  invalidPatch: boolean;
};

const isSheet = (asset: IngestedAsset) =>
  asset.kind === "cue" || asset.kind === "gdi" || !!asset.cueText || !!asset.gdiText;

const toFile = async (output: PublicOutput | undefined, name: string, fallback: File) => {
  if (!output) return fallback;
  const blob = await output.vfs.getFile?.(output.path);
  if (!blob) throw new Error(`Extracted input is unavailable: ${name}`);
  return new File([blob], name, { type: "application/octet-stream" });
};

/** The track's path relative to its sheet, with glob characters escaped. */
const getSheetTarget = (asset: IngestedAsset, sheetPath: string) => {
  const trackPath = (asset.path || asset.fileName).split("/");
  const sheetDirectory = sheetPath.split("/").slice(0, -1);
  while (sheetDirectory.length && sheetDirectory[0] === trackPath[0]) {
    sheetDirectory.shift();
    trackPath.shift();
  }
  const target = [...sheetDirectory.map(() => ".."), ...trackPath].join("/");
  return target.replace(/[[*?]/g, (character) => `[${character}]`);
};

const findSheet = (asset: IngestedAsset, ingested: Ingested) => {
  if (!asset.discGroupId) return { companions: [], sheet: undefined, sheetOutput: undefined };
  const group = ingested.result.assets.filter((entry) => entry.discGroupId === asset.discGroupId);
  const sheet = group.find(isSheet);
  if (!sheet) return { companions: [], sheet, sheetOutput: undefined };
  const sheetOutput = ingested.outputs.find((entry) => entry.path === sheet.path);
  if (!sheetOutput) {
    throw new Error("Disc sheet is unavailable; add the disc and its tracks together in an archive.");
  }
  const companions = ingested.outputs.filter(
    (entry) => group.some((member) => member.path === entry.path) && entry !== sheetOutput,
  );
  return { companions, sheet, sheetOutput };
};

const toRomInput = async (asset: IngestedAsset, ingested: Ingested, fallback: File): Promise<PreparedUndoInput> => {
  const output = ingested.outputs.find((entry) => entry.path === asset.path);
  const { companions, sheet, sheetOutput } = findSheet(asset, ingested);
  const target = sheet ? getSheetTarget(asset, sheet.path) : undefined;
  return {
    file: await toFile(output, asset.fileName, fallback),
    kind: "rom",
    output: sheetOutput || output,
    companions,
    metadata: {
      recommendedFormat: asset.recommendedFormat,
      ...(asset.chdCreateMode ? { chdCreateMode: asset.chdCreateMode } : {}),
      ...(asset.platform ? { platform: asset.platform } : {}),
      format: asset.discFormat || sheet?.discFormat,
      cuePath: sheetOutput?.path,
      ...(sheet?.cueText ? { cueText: sheet.cueText } : {}),
    },
    ...(target === undefined ? {} : { target }),
  };
};

/** Add one ingested source's ROMs, PPF patches and notices to `collected`. */
const collectInputs = async (ingested: Ingested, file: File, collected: CollectedInputs) => {
  for (const asset of ingested.result.assets) {
    if (!isSheet(asset)) collected.candidates.push(await toRomInput(asset, ingested, file));
  }
  for (const patch of ingested.result.patches) {
    if (!patch.isValidPatch || patch.format.toLowerCase() !== "ppf") {
      collected.invalidPatch = true;
      collected.notices.push(`Ignored ${patch.fileName}: PPF Undo requires a valid PPF patch.`);
      continue;
    }
    const output = ingested.patchOutputs.find((entry) => entry.path === patch.leafPath);
    collected.candidates.push({ file: await toFile(output, patch.fileName, file), kind: "patch", output });
  }
  if (!(ingested.result.assets.length || ingested.result.patches.length)) {
    collected.notices.push(`No ROM or PPF patch was found in ${file.name}.`);
  }
};

/** Loose disc sheets and their tracks are zipped, so ingest sees them as one disc. */
const getSources = async (files: File[], runtime: BrowserRuntime, signal: AbortSignal, outputs: PublicOutput[]) => {
  if (!files.some((file) => isCueEntryFileName(file.name) || isGdiEntryFileName(file.name))) {
    return files.map((file) => ({ source: file as File | PublicOutput, name: file.name }));
  }
  const packed = await createArchiveOutput({
    compression: "zip",
    entries: files.map((file) => ({ filename: file.name, file })),
    options: { signal },
    outputName: "disc-inputs.zip",
    overrides: { zipCodec: "store" },
    runtime,
  });
  outputs.push(packed);
  return [{ source: packed as File | PublicOutput, name: packed.fileName }];
};

/** Every output created on the way is added to `outputs`, so the caller can dispose it even after a throw. */
const collectUndoInputs = async (
  files: File[],
  runtime: BrowserRuntime,
  signal: AbortSignal,
  outputs: PublicOutput[],
) => {
  if (!runtime.ingest?.run) throw new Error("Input ingestion is unavailable");
  const collected: CollectedInputs = { candidates: [], notices: [], invalidPatch: false };
  for (const { source, name } of await getSources(files, runtime, signal, outputs)) {
    const file = source instanceof File ? source : files[0];
    if (!file) throw new Error("No input source is available");
    const ingested = await runtime.ingest.run({
      source,
      fileName: name,
      identify: false,
      select: ["**"],
      interactiveSelectionEnabled: false,
      signal,
    });
    outputs.push(...ingested.outputs, ...ingested.patchOutputs);
    await collectInputs(ingested, file, collected);
  }
  return collected;
};

type InputQuestion = {
  kind: PreparedUndoInput["kind"];
  options: PreparedUndoInput[];
  notices: string[];
  files: File[];
};

const askForOne = async ({ kind, options, notices, files }: InputQuestion, selectFile: SelectFile) => {
  const warning = `Choose one ${kind === "rom" ? "patched ROM" : "PPF patch"}; the other inputs will be ignored.`;
  notices.push(warning);
  const choice = await selectFile({
    role: kind === "rom" ? "input" : "patch",
    sourceName: files.map((file) => file.name).join(", "),
    warnings: [warning],
    candidates: options.map((candidate, index) => ({
      type: "file",
      id: String(index),
      fileName: candidate.file.name,
      kind,
      size: candidate.file.size,
      selectable: true,
    })),
  });
  const selected = options[Number(choice.id)];
  if (!selected) throw new Error("No input was selected");
  return selected;
};

/** Keep one ROM and one patch, asking when there are several. */
const chooseUndoInputs = async (
  collected: CollectedInputs,
  files: File[],
  selectFile: SelectFile,
): Promise<ChosenInputs> => {
  const chosen: ChosenInputs = {};
  for (const kind of ["rom", "patch"] as const) {
    const options = collected.candidates.filter((candidate) => candidate.kind === kind);
    const selected =
      options.length > 1
        ? await askForOne({ kind, options, files, notices: collected.notices }, selectFile)
        : options[0];
    if (selected) chosen[kind] = selected;
  }
  return chosen;
};

/** Dispose every output that no kept input still reads. */
const disposeUnused = async (outputs: PublicOutput[], kept: Iterable<PreparedUndoInput>) => {
  const inputs = [...kept];
  await Promise.all(
    outputs
      .filter((output) => !inputs.some((entry) => entry.output === output || entry.companions?.includes(output)))
      .map((output) => output.dispose()),
  );
};

export { chooseUndoInputs, collectUndoInputs, disposeUnused };
export type { ChosenInputs, CollectedInputs, PreparedUndoInput };
