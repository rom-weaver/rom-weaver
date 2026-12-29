import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import {
  EMULATOR_SETTINGS_EXPORT_FILE_NAME,
  EMULATOR_SETTINGS_EXPORT_FORMAT,
  EMULATOR_SETTINGS_STANDALONE_FILE_NAME,
  hasCustomEmulatorSettings,
  isRecord,
  MAX_EMULATOR_SETTINGS_IMPORT_BYTES,
  serializeEmulatorSettingsExport,
} from "./emulator-settings-schema.ts";
import {
  createEmulatorSettingsExport,
  importEmulatorSettings,
  parseEmulatorSettingsBlob,
  readEmulatorSettings,
} from "./emulator-settings.ts";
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
  const settingsStore = readEmulatorSettings();
  const includeSettings = hasCustomEmulatorSettings(settingsStore);
  if (!(saves.length || includeSettings)) throw new Error("There are no emulator saves or settings to export.");
  const sources = await Promise.all(
    saves.map(async (save) => ({
      ...createEmulatorSaveExport(await loadEmulatorSaveSlots(save), save.gameId),
      fileName: `${save.gameId}.rw-emulator-save.json`,
    })),
  );
  if (includeSettings) {
    sources.push({
      blob: new Blob([serializeEmulatorSettingsExport(settingsStore)], { type: "application/json" }),
      fileName: EMULATOR_SETTINGS_EXPORT_FILE_NAME,
    });
  }
  return compressSaveExports(sources, "rom-weaver-all-saves.zip");
};

const exportEmulatorSettingsFile = (): EmulatorSaveExport => ({
  blob: new Blob([createEmulatorSettingsExport()], { type: "application/json" }),
  fileName: EMULATOR_SETTINGS_STANDALONE_FILE_NAME,
});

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

const SETTINGS_BACKUP_NAME = /(?:^|[\\/])rom-weaver-emulator-settings\.json$/i;
const SETTINGS_STANDALONE_NAME = /\.rw-emulator-settings(?: ?\(\d+\))?\.json$/i;

const isEmulatorSettingsFileName = (name: string): boolean => {
  const trimmed = name.trim();
  return SETTINGS_BACKUP_NAME.test(trimmed) || SETTINGS_STANDALONE_NAME.test(trimmed);
};

const readBackupFormat = async (blob: Blob): Promise<unknown> => {
  try {
    const parsed: unknown = JSON.parse(await blob.text());
    return isRecord(parsed) ? parsed.format : undefined;
  } catch {
    return undefined;
  }
};

/** Whether a JSON backup is an emulator settings export, judged by its `format` field. */
const isEmulatorSettingsBackupBlob = async (blob: Blob): Promise<boolean> => {
  if ((await readBackupFormat(blob)) !== EMULATOR_SETTINGS_EXPORT_FORMAT) return false;
  if (blob.size > MAX_EMULATOR_SETTINGS_IMPORT_BYTES) {
    throw new Error("The emulator settings file is too large.");
  }
  return true;
};

/** Whether a backup holds emulator settings, by its file name or its JSON `format` field. */
const isEmulatorSettingsBackup = async ({ blob, name }: EmulatorSaveBackup): Promise<boolean> =>
  isEmulatorSettingsFileName(name) || isEmulatorSettingsBackupBlob(blob);

/** A ZIP made on macOS holds a `._` twin of each file, which is not a backup. */
const isBackupJsonName = (name: string) => /\.json$/i.test(name) && !/(^|\/)\._[^/]*$/.test(name);

/** Every save or settings export in a ZIP: one for a single save, or one per game plus one settings export for Export all saves. */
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
  const names = probed.entries.map(getEntryName).filter(isBackupJsonName);
  if (!names.length) throw new Error("The compressed file contains no save or settings export JSON.");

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

type EmulatorSaveImportResult = { failed: string[]; imported: number; importedSettings: boolean };

/** Stores each backup. One that cannot be stored does not stop the rest, but it is an error when none can. */
const importEmulatorSaveBackups = async (backups: readonly EmulatorSaveBackup[]): Promise<EmulatorSaveImportResult> => {
  const failed: string[] = [];
  let imported = 0;
  let importedSettings = false;
  let firstError: unknown;
  for (const backup of backups) {
    try {
      if (await isEmulatorSettingsBackup(backup)) {
        const settings = await parseEmulatorSettingsBlob(backup.blob);
        importEmulatorSettings(settings);
        importedSettings = true;
      } else {
        await importEmulatorSave(backup.blob);
        imported += 1;
      }
    } catch (error) {
      firstError ??= error;
      failed.push(backup.name);
    }
  }
  if (failed.length && failed.length === backups.length) throw firstError;
  return { failed, imported, importedSettings };
};

export {
  compressEmulatorSaveExport,
  exportAllEmulatorSaves,
  exportEmulatorSettingsFile,
  extractEmulatorSaveExports,
  getCompressedFileName,
  importEmulatorSaveBackups,
  isEmulatorSettingsBackup,
  type EmulatorSaveBackup,
};
