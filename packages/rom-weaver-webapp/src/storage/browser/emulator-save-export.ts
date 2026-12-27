import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import {
  createEmulatorSaveExport,
  hasExportableSave,
  importEmulatorSave,
  listEmulatorSaves,
  loadEmulatorSaveSlots,
} from "./emulator-saves.ts";

type EmulatorSaveExport = {
  blob: Blob;
  fileName: string;
};

const getOutput = (result: PublicOutput | { output: PublicOutput }): PublicOutput =>
  "output" in result ? result.output : result;

const getEntryName = (entry: { fileName?: string; filename?: string; name?: string }): string =>
  String(entry.fileName || entry.filename || entry.name || "").trim();

const getCompressedFileName = (fileName: string): string => {
  const normalized = fileName.trim() || "emulator-save.rw-emulator-save.json";
  return normalized.replace(/\.json$/i, ".zip");
};

const readPublicOutputBlob = async (
  runtime: typeof import("../../platform/browser/workflow-runtime.ts").browserRuntime,
  output: PublicOutput,
): Promise<Blob> => {
  try {
    return await runtime.publicOutput.getBlob(output);
  } finally {
    await output.dispose().catch(() => undefined);
  }
};

const compressEmulatorSaveExport = async (source: EmulatorSaveExport): Promise<EmulatorSaveExport> => {
  return compressSaveExports([source], getCompressedFileName(source.fileName));
};

const exportAllEmulatorSaves = async (): Promise<EmulatorSaveExport> => {
  const saves = (await listEmulatorSaves()).filter(hasExportableSave);
  if (!saves.length) throw new Error("There are no emulator saves to export.");
  const sources = await Promise.all(
    saves.map(async (save) => ({
      ...createEmulatorSaveExport(await loadEmulatorSaveSlots(save), save.gameId),
      fileName: `${save.gameId}.rw-emulator-save.json`,
    })),
  );
  return compressSaveExports(sources, "rom-weaver-all-saves.zip");
};

const compressSaveExports = async (sources: EmulatorSaveExport[], outputName: string): Promise<EmulatorSaveExport> => {
  const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
  const create = browserRuntime.compression.create;
  if (!create) throw new Error("The rom-weaver compression runtime is unavailable.");

  const result = await create({
    entries: await Promise.all(
      sources.map(async (source) => ({
        arrayBuffer: await source.blob.arrayBuffer(),
        fileName: source.fileName,
      })),
    ),
    format: "zip",
    options: {
      outputName,
    },
  });
  const output = getOutput(result);
  return {
    blob: await readPublicOutputBlob(browserRuntime, output),
    fileName: output.fileName || outputName,
  };
};

type EmulatorSaveBackup = { blob: Blob; name: string };

/** A ZIP made on macOS holds a `._` twin of each file, which is not a save. */
const isSaveJsonName = (name: string) => /\.json$/i.test(name) && !/(^|\/)\._[^/]*$/.test(name);

/** Every save export in a ZIP: one for a single save, or one per game for Export all saves. */
const extractEmulatorSaveExports = async (source: Blob): Promise<EmulatorSaveBackup[]> => {
  const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
  const probe = browserRuntime.compression.probe;
  const extract = browserRuntime.compression.extract;
  if (!(probe && extract)) throw new Error("The rom-weaver archive runtime is unavailable.");

  const probed = await probe({
    format: "zip",
    options: { interactiveSelectionEnabled: false },
    source,
  });
  const names = probed.entries.map(getEntryName).filter(isSaveJsonName);
  if (!names.length) throw new Error("The compressed file contains no save export JSON.");

  const backups: EmulatorSaveBackup[] = [];
  // A direct extract takes one entry at a time.
  for (const name of names) {
    const result = await extract({
      entries: [name],
      format: "zip",
      options: { directExtract: true },
      source,
    });
    const output = result.output || result.outputs[0];
    if (!output) throw new Error("The compressed file contains no extractable save export.");
    backups.push({ blob: await readPublicOutputBlob(browserRuntime, output), name });
  }
  return backups;
};

/** Stores each backup. One that cannot be stored does not stop the rest, but it is an error when none can. */
const importEmulatorSaveBackups = async (
  backups: readonly EmulatorSaveBackup[],
): Promise<{ failed: string[]; imported: number }> => {
  const failed: string[] = [];
  let firstError: unknown;
  for (const { blob, name } of backups) {
    try {
      await importEmulatorSave(blob);
    } catch (error) {
      firstError ??= error;
      failed.push(name);
    }
  }
  if (failed.length && failed.length === backups.length) throw firstError;
  return { failed, imported: backups.length - failed.length };
};

export {
  compressEmulatorSaveExport,
  exportAllEmulatorSaves,
  extractEmulatorSaveExports,
  getCompressedFileName,
  importEmulatorSaveBackups,
  type EmulatorSaveBackup,
};
