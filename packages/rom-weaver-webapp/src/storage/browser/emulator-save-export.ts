import { isStandaloneEmulatorSettingsFileName } from "../shared/emulator-backup-file-name.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import {
  EMULATOR_SETTINGS_EXPORT_FILE_NAME,
  EMULATOR_SETTINGS_EXPORT_FORMAT,
  EMULATOR_SETTINGS_STANDALONE_FILE_NAME,
  hasCustomEmulatorSettings,
  isRecord,
  MAX_EMULATOR_SETTINGS_IMPORT_BYTES,
  serializeEmulatorSettingsExport,
  validateEmulatorSettingsExport,
  type EmulatorSettingsStore,
} from "./emulator-settings-schema.ts";
import {
  assertEmulatorSettingsFileSize,
  importEmulatorSettings,
  parseEmulatorSettingsBlob,
  readEmulatorSettings,
} from "./emulator-settings.ts";
import {
  createEmulatorSaveExport,
  hasExportableSave,
  parseEmulatorSaveExport,
  readEmulatorSaveJson,
  storeImportedEmulatorSave,
  type EmulatorSaveRecord,
  listEmulatorSaves,
  loadEmulatorSaveSlots,
} from "./emulator-saves.ts";
import { createLogger } from "../../lib/logging.ts";

const logger = createLogger("emulator-save-export");

type EmulatorSaveExport = {
  blob: Blob;
  fileName: string;
  /** Games that "Export all" could not put in the backup. */
  skippedGames?: string[];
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

const NO_EXPORTABLE_SAVES_ERROR = "There are no emulator saves or settings to export.";

/** One backup file for each save that can be exported, and the games whose save cannot. */
const serializeSaves = async (saves: EmulatorSaveRecord[]) => {
  const sources: EmulatorSaveExport[] = [];
  const skippedGames: string[] = [];
  let firstFailure = "";
  // One game at a time, so the state bytes of all games are not read into memory together.
  for (const save of saves) {
    try {
      sources.push({
        ...createEmulatorSaveExport(await loadEmulatorSaveSlots(save), save.gameId),
        fileName: `${save.gameId}.rw-emulator-save.json`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      firstFailure ||= message;
      skippedGames.push(save.label);
      logger.warn("Emulator save left out of the backup", { gameId: save.gameId, message });
    }
  }
  return { firstFailure, skippedGames, sources };
};

const exportAllEmulatorSaves = async (): Promise<EmulatorSaveExport> => {
  const saves = (await listEmulatorSaves()).filter(hasExportableSave);
  const settingsStore = readEmulatorSettings();
  const includeSettings = hasCustomEmulatorSettings(settingsStore);
  if (!(saves.length || includeSettings)) throw new Error(NO_EXPORTABLE_SAVES_ERROR);
  const settings = includeSettings
    ? createSettingsBackup(settingsStore, EMULATOR_SETTINGS_EXPORT_FILE_NAME)
    : undefined;
  const { firstFailure, skippedGames, sources } = await serializeSaves(saves);
  if (settings) sources.push(settings);
  if (!sources.length) throw new Error(`Could not export ${skippedGames.join(", ")}. ${firstFailure}`);
  const backup = await compressSaveExports(sources, "rom-weaver-all-saves.zip");
  return skippedGames.length ? { ...backup, skippedGames } : backup;
};

const createSettingsBackup = (store: EmulatorSettingsStore, fileName: string): EmulatorSaveExport => {
  const blob = new Blob([serializeEmulatorSettingsExport(store)], { type: "application/json" });
  if (blob.size > MAX_EMULATOR_SETTINGS_IMPORT_BYTES) {
    throw new Error("The emulator settings are too large for one backup file.");
  }
  return { blob, fileName };
};

const exportEmulatorSettingsFile = (): EmulatorSaveExport =>
  createSettingsBackup(readEmulatorSettings(), EMULATOR_SETTINGS_STANDALONE_FILE_NAME);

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
type ParsedEmulatorSaveBackup =
  | { kind: "settings"; settings: EmulatorSettingsStore }
  | { kind: "save"; save: EmulatorSaveRecord };

const parseEmulatorSaveBackup = async ({ blob, name }: EmulatorSaveBackup): Promise<ParsedEmulatorSaveBackup> => {
  const trimmed = name.trim();
  if (SETTINGS_BACKUP_NAME.test(trimmed) || isStandaloneEmulatorSettingsFileName(trimmed)) {
    return { kind: "settings", settings: await parseEmulatorSettingsBlob(blob) };
  }
  const parsed = await readEmulatorSaveJson(blob);
  if (isRecord(parsed) && parsed.format === EMULATOR_SETTINGS_EXPORT_FORMAT) {
    assertEmulatorSettingsFileSize(blob);
    return { kind: "settings", settings: validateEmulatorSettingsExport(parsed) };
  }
  return { kind: "save", save: parseEmulatorSaveExport(parsed) };
};

/** A `._` file in a macOS ZIP is a metadata twin, not a backup. */
const isBackupJsonName = (name: string) => /\.json$/i.test(name) && !/(^|\/)\._[^/]*$/.test(name);

/** A single-save ZIP holds one file. An all-saves ZIP holds one per game, plus settings when customized. */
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

/** Stores each backup. A failed one does not stop the rest. It is an error only when none is stored. */
const importEmulatorSaveBackups = async (backups: readonly EmulatorSaveBackup[]): Promise<EmulatorSaveImportResult> => {
  const failed: string[] = [];
  let imported = 0;
  let importedSettings = false;
  let firstError: unknown;
  for (const backup of backups) {
    try {
      const parsed = await parseEmulatorSaveBackup(backup);
      if (parsed.kind === "settings") {
        importEmulatorSettings(parsed.settings);
        importedSettings = true;
      } else {
        await storeImportedEmulatorSave(parsed.save);
        imported += 1;
      }
    } catch (error) {
      firstError ??= error;
      logger.warn("could not import an emulator save backup", { error: String(error), name: backup.name });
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
  NO_EXPORTABLE_SAVES_ERROR,
  parseEmulatorSaveBackup,
  type EmulatorSaveBackup,
};
