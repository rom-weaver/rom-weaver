import { isStandaloneEmulatorSettingsFileName } from "../../storage/shared/emulator-backup-file-name.ts";
import { Download, RefreshCw, Trash2, Upload } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { saveExportedFile } from "../../lib/remote/save-export.ts";
import { DropdownSelect } from "../../public/react/components/ds/dropdown-select.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { areAlphaToolsEnabled } from "../../lib/alpha-tools.ts";
import { ConfirmDialog } from "../../public/react/components/ds/modal.tsx";
import { useServerAddFiles } from "../../public/react/use-server-add-files.tsx";
import { getSaveFileCore, isPs2CardName, PS2_CORE } from "../../public/react/components/emulatorjs.ts";
import { convertPlayerSave, MEMORY_CARD_SAVE_ERROR, readRawSave } from "../../public/react/emulator-player-save.ts";
import {
  createEmulatorSaveExport,
  deleteEmulatorSave,
  hasExportableSave,
  deleteEmulatorStateSlot,
  importEmulatorSavePart,
  importPs2MemoryCard,
  importReplacesStoredData,
  listEmulatorSaves,
  loadEmulatorSaveSlots,
  PS2_MEMORY_CARD_ID,
  readEmulatorSave,
  registerEmulatorSaveSyncObserver,
  readStoredPs2MemoryCard,
  type EmulatorSaveRecord,
} from "../../storage/browser/emulator-saves.ts";
import {
  compressEmulatorSaveExport,
  exportAllEmulatorSaves,
  exportEmulatorSettingsFile,
  extractEmulatorSaveExports,
  importEmulatorSaveBackups,
  NO_EXPORTABLE_SAVES_ERROR,
  parseEmulatorSaveBackup,
  type EmulatorSaveBackup,
} from "../../storage/browser/emulator-save-export.ts";
import { hasCustomEmulatorSettings } from "../../storage/browser/emulator-settings-schema.ts";
import {
  importEmulatorSettings,
  parseEmulatorSettingsBlob,
  useEmulatorSettings,
} from "../../storage/browser/emulator-settings.ts";
import { EMULATOR_STATE_SLOTS } from "../../storage/browser/emulator-state-slots.ts";

const formatSaveSize = (value: Uint8Array | undefined, localizer: Localizer) =>
  value ? formatByteSize(value.byteLength) : localizer.message("ui.saves.emulator.none");

/** `warnings` say what the conversion could not check. */
type ImportedSave = { bytes: Blob | Uint8Array; warnings: string[] };

/**
 * A save whose name says its system is converted to what that core reads. Any other is taken out of its wrapper. A
 * PS2 or GameCube save belongs to no one ROM: it goes onto a memory card.
 */
const readImportedSave = async (file: File): Promise<ImportedSave> => {
  const core = getSaveFileCore(file.name);
  if (core === PS2_CORE) throw new Error(MEMORY_CARD_SAVE_ERROR);
  const { bytes, warnings } = core ? await convertPlayerSave([file], { core }) : await readRawSave(file);
  if (!bytes) throw new Error(MEMORY_CARD_SAVE_ERROR);
  return { bytes, warnings };
};

/** A whole card replaces the stored one. An export of one save is added to a copy of it, not to a preview. */
const readImportedCard = async (file: File): Promise<ImportedSave> => {
  if (isPs2CardName(file.name)) return { bytes: file, warnings: [] };
  const { bytes, warnings } = await convertPlayerSave([file], { core: PS2_CORE, readPs2Card: readStoredPs2MemoryCard });
  if (!bytes) throw new Error(MEMORY_CARD_SAVE_ERROR);
  return { bytes, warnings };
};

type ReadyEmulatorSaveExport = {
  blob: Blob;
  fileName: string;
  gameId: string;
};

/** Save backups dropped elsewhere on the page; `id` tells two drops of the same files apart. */
type EmulatorSaveImportRequest = {
  files: File[];
  id: number;
};

type ImportKind = "combined" | "ps2Card" | "settings" | "sram" | "state";

const STATE_SLOTS = Array.from({ length: EMULATOR_STATE_SLOTS }, (_, index) => index + 1);

/** Slot 1 shows as the save's `state`, so only the later slots are listed. */
const extraSlots = (save: EmulatorSaveRecord) => save.slots?.filter((meta) => meta.slot > 1) ?? [];

/** Reads the save as stored now, which may be newer than the listed one, with the bytes of its later slots. */
const readForExport = async (gameId: string) => {
  const save = await readEmulatorSave(gameId);
  if (!(save && hasExportableSave(save))) throw new Error(NO_EXPORTABLE_SAVES_ERROR);
  return loadEmulatorSaveSlots(save);
};

/** Raw SRAM and save states belong to one ROM, named by its SHA-1. */
const needsRomSha1 = (kind: ImportKind) => kind === "sram" || kind === "state";

const isSha1 = (value: string) => /^[a-f0-9]{40}$/.test(value);

type PendingImport = {
  file: File;
  kind: ImportKind;
};

const isZipFile = (file: File) => /\.zip$/i.test(file.name) || file.type === "application/zip";

const initialImportKind = (file: File): ImportKind => {
  if (isStandaloneEmulatorSettingsFileName(file.name)) return "settings";
  if (isZipFile(file) || /\.json$/i.test(file.name)) return "combined";
  if (getSaveFileCore(file.name) === PS2_CORE) return "ps2Card";
  if (/\.(state|ss\d*|savestate)$/i.test(file.name)) return "state";
  return "sram";
};

/** Says what an import does: it adds an exported PS2 save to the card, and any other replaces the stored save. */
const replacedSaveMessage = (
  { file, kind }: PendingImport,
  [replaced, ...others]: readonly EmulatorSaveRecord[],
  localizer: Localizer,
) => {
  if (!replaced) return "";
  if (others.length) return localizer.message("ui.saves.emulator.importReplacesMany", { count: others.length + 1 });
  const addsToCard = kind === "ps2Card" && !isPs2CardName(file.name);
  return localizer.message(addsToCard ? "ui.saves.emulator.importAddsToCard" : "ui.saves.emulator.importReplaces", {
    date: new Date(replaced.updatedAt).toLocaleString(localizer.locale),
    label: replaced.label,
  });
};

const readSaveBackups = async (file: File): Promise<EmulatorSaveBackup[]> =>
  isZipFile(file) ? extractEmulatorSaveExports(file) : [{ blob: file, name: file.name }];

/** `imported` counts saves in a rom-weaver export. `failed` names files that could not be stored. */
type ImportResult = { failed?: string[]; imported?: number; importedSettings?: boolean; warnings: string[] };

const NO_IMPORT_RESULT: ImportResult = { warnings: [] };

/** Stores an import, and returns what came of it. */
const importPending = async ({ file, kind }: PendingImport, sha1: string, slot: number): Promise<ImportResult> => {
  if (kind === "combined") return { ...(await importEmulatorSaveBackups(await readSaveBackups(file))), warnings: [] };
  if (kind === "settings") {
    importEmulatorSettings(await parseEmulatorSettingsBlob(file));
    return { importedSettings: true, warnings: [] };
  }
  if (kind === "ps2Card") {
    const card = await readImportedCard(file);
    await importPs2MemoryCard(card.bytes);
    return { warnings: card.warnings };
  }
  const save = kind === "sram" ? await readImportedSave(file) : { bytes: file, warnings: [] };
  await importEmulatorSavePart({
    data: save.bytes,
    part: kind,
    sha1,
    ...(kind === "state" && slot > 1 ? { slot } : {}),
  });
  return { warnings: save.warnings };
};

const ImportResultNotices = ({ failed = [], imported = 0, importedSettings = false, warnings }: ImportResult) => {
  const localizer = useUiLocalizer();
  let importedNotice: string | undefined;
  if (imported) {
    importedNotice = localizer.message(
      importedSettings ? "ui.saves.emulator.importedSavesAndSettings" : "ui.saves.emulator.imported",
      { count: imported },
    );
  } else if (importedSettings) {
    importedNotice = localizer.message("ui.saves.emulator.importedSettings");
  }
  return (
    <>
      {importedNotice ? <Notice level="info">{importedNotice}</Notice> : null}
      {failed.length ? (
        <Notice level="warn">
          {localizer.message("ui.saves.emulator.importFailed", { count: failed.length, names: failed.join(", ") })}
        </Notice>
      ) : null}
      {warnings.length ? (
        <Notice level="warn">{localizer.message("ui.test.save.warnings", { warnings: warnings.join("; ") })}</Notice>
      ) : null}
    </>
  );
};

type SaveImportPreview = { includesSettings: boolean; replacedSaves: EmulatorSaveRecord[] };

type BackedUpEntryLookup = { includesSettings: boolean; save?: EmulatorSaveRecord };

const lookupBackedUpEntry = async (backup: EmulatorSaveBackup): Promise<BackedUpEntryLookup> => {
  const parsed = await parseEmulatorSaveBackup(backup);
  if (parsed.kind === "settings") return { includesSettings: true };
  const stored = await readEmulatorSave(parsed.save.gameId);
  const replaced = stored && importReplacesStoredData(stored, parsed.save);
  return { includesSettings: false, save: replaced ? stored : undefined };
};

/** The stored saves a file's backups would replace, and whether it carries settings. Import reports unreadable backups. */
const findBackedUpSaves = async (file: File): Promise<SaveImportPreview> => {
  const backups = await readSaveBackups(file);
  const found = await Promise.allSettled(backups.map(lookupBackedUpEntry));
  const entries = found.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  return {
    includesSettings: entries.some((entry) => entry.includesSettings),
    replacedSaves: entries.flatMap((entry) => (entry.save ? [entry.save] : [])),
  };
};

/** The stored save a raw part or a memory card would overwrite. */
const findReplacedPart = async ({ kind }: PendingImport, sha1: string, slot: number) => {
  if (kind === "ps2Card") return readEmulatorSave(PS2_MEMORY_CARD_ID);
  const gameId = sha1.trim().toLowerCase();
  if (!isSha1(gameId)) return undefined;
  const existing = await readEmulatorSave(gameId);
  if (kind === "state" && slot > 1) {
    return existing && extraSlots(existing).some((meta) => meta.slot === slot) ? existing : undefined;
  }
  return existing?.[kind === "state" ? "state" : "sram"] ? existing : undefined;
};

/** The stored saves that an import would overwrite. */
const findReplacedSaves = async (pending: PendingImport, sha1: string, slot: number): Promise<SaveImportPreview> => {
  if (pending.kind === "settings") return { includesSettings: true, replacedSaves: [] };
  if (pending.kind === "combined") return findBackedUpSaves(pending.file);
  const replaced = await findReplacedPart(pending, sha1, slot);
  return { includesSettings: false, replacedSaves: replaced ? [replaced] : [] };
};

/** What importing the file now picked would replace. Undefined until the stored saves have been looked up. */
const useImportPreview = (pending: PendingImport | undefined, sha1: string, slot: number) => {
  const target = useMemo(() => (pending ? { pending, sha1, slot } : null), [pending, sha1, slot]);
  const [checked, setChecked] = useState<{ target: typeof target; preview: SaveImportPreview } | null>(null);
  useEffect(() => {
    if (!target) return;
    let current = true;
    void findReplacedSaves(target.pending, target.sha1, target.slot)
      // A file that cannot be read shows its error on Import, so a failed lookup only unblocks it.
      .catch((): SaveImportPreview => ({ includesSettings: false, replacedSaves: [] }))
      .then((preview) => {
        if (current) setChecked({ preview, target });
      });
    return () => {
      current = false;
    };
  }, [target]);
  return checked?.target === target ? checked?.preview : undefined;
};

/** Which slot an imported state goes into; other kinds have none. */
const ImportSlotField = ({
  kind,
  slot,
  disabled,
  onChange,
}: {
  kind: ImportKind;
  slot: number;
  disabled: boolean;
  onChange: (slot: number) => void;
}) => {
  const localizer = useUiLocalizer();
  if (kind !== "state") return null;
  return (
    <>
      <label htmlFor="emulator-save-import-slot">{localizer.message("ui.saves.emulator.slotLabel")}</label>
      <DropdownSelect
        className="select"
        disabled={disabled}
        id="emulator-save-import-slot"
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        value={String(slot)}
      >
        {STATE_SLOTS.map((value) => (
          <option key={value} value={value}>
            {localizer.message("ui.player.slot", { slot: value })}
          </option>
        ))}
      </DropdownSelect>
    </>
  );
};

/** The save states past the first, each with its own delete. */
const ExtraSlotList = ({ save, onDelete }: { save: EmulatorSaveRecord; onDelete: (slot: number) => void }) => {
  const localizer = useUiLocalizer();
  return extraSlots(save).map((meta) => (
    <span className="emulator-save-slot" key={meta.slot}>
      {localizer.message("ui.saves.emulator.slot", {
        date: new Date(meta.savedAt).toLocaleString(localizer.locale),
        size: formatByteSize(meta.size),
        slot: meta.slot,
      })}
      <button
        aria-label={localizer.message("ui.saves.emulator.deleteSlot", { slot: meta.slot })}
        className="btn slim ghost"
        onClick={() => onDelete(meta.slot)}
        type="button"
      >
        <Trash2 aria-hidden="true" />
      </button>
    </span>
  ));
};

const ExportSaveButton = ({
  className,
  busy,
  disabled,
  ready,
  onClick,
}: {
  className: string;
  busy: boolean;
  disabled: boolean;
  /** The export is built and waits for one more tap to download. */
  ready: boolean;
  onClick: () => void;
}) => {
  const localizer = useUiLocalizer();
  return (
    <button aria-busy={busy} className={className} disabled={disabled} onClick={onClick} type="button">
      <Download aria-hidden="true" />{" "}
      {ready ? localizer.message("ui.common.download") : localizer.message("ui.saves.emulator.export")}
    </button>
  );
};

/** A delete awaiting confirmation: one slot, or without one the game's whole save. */
type PendingDelete = { save: EmulatorSaveRecord; slot?: number };

/** What a delete removes: one slot, only the place from Stop, or everything stored for the game. */
const deleteText = ({ save, slot }: PendingDelete, localizer: Localizer) => {
  const { label } = save;
  if (slot !== undefined) return localizer.message("ui.saves.emulator.deleteSlotBody", { label, slot });
  const holdsOnlyStop = save.stop && !hasExportableSave(save);
  const text = localizer.message(holdsOnlyStop ? "ui.saves.emulator.deleteStopBody" : "ui.saves.emulator.deleteBody", {
    label,
  });
  // The save in use is on the list too.
  const hasEarlierSaves = (save.recent?.length ?? 0) > (save.sram ? 1 : 0);
  return hasEarlierSaves ? `${text} ${localizer.message("ui.saves.emulator.deleteRecent")}` : text;
};

/** Offers to export the save before it is deleted. */
const DeleteSaveDialog = ({
  target,
  error,
  exporting,
  readyId,
  onCancel,
  onConfirm,
  onExport,
}: {
  target: PendingDelete | null;
  error: string;
  exporting: boolean;
  /** The save whose export is built and waits for one more tap to download. */
  readyId: string | undefined;
  onCancel: () => void;
  onConfirm: (target: PendingDelete) => void;
  onExport: (save: EmulatorSaveRecord) => void;
}) => {
  const localizer = useUiLocalizer();
  if (!target) return null;
  const { save, slot } = target;
  return (
    <ConfirmDialog
      body={
        <>
          {deleteText(target, localizer)}
          {error ? (
            <p className="emulator-saves-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      }
      cancelLabel={localizer.message("ui.common.cancel")}
      confirmDisabled={exporting}
      confirmLabel={localizer.message("ui.saves.emulator.delete")}
      danger
      extraAction={
        hasExportableSave(save) ? (
          <ExportSaveButton
            busy={exporting}
            className="btn ghost"
            disabled={exporting}
            onClick={() => onExport(save)}
            ready={readyId === save.gameId}
          />
        ) : null
      }
      onCancel={onCancel}
      onConfirm={() => onConfirm(target)}
      open
      title={localizer.message(
        slot === undefined ? "ui.saves.emulator.deleteConfirm" : "ui.saves.emulator.deleteSlotConfirm",
      )}
    />
  );
};

const EmulatorSavesActions = ({
  exportingId,
  hasExportableSaves,
  hasSettings,
  importing,
  loading,
  onExportAll,
  onExportSettings,
  onImportFile,
  onRefresh,
}: {
  exportingId: string | null;
  hasExportableSaves: boolean;
  hasSettings: boolean;
  importing: boolean;
  loading: boolean;
  onExportAll: () => void;
  onExportSettings: () => void;
  onImportFile: (file: File) => void;
  onRefresh: () => void;
}) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement>(null);
  // No `accept`: raw saves have many extensions, so the server view lists every file.
  const server = useServerAddFiles(inputRef, {
    multiple: false,
    onPick: ([file]) => {
      if (file) onImportFile(file);
    },
  });
  return (
    <div className="emulator-saves-actions">
      <button
        className="btn slim ghost"
        disabled={!(hasExportableSaves || hasSettings) || exportingId !== null || importing}
        onClick={onExportAll}
        type="button"
      >
        <Download aria-hidden="true" />{" "}
        {localizer.message(hasSettings ? "ui.saves.emulator.exportAllWithSettings" : "ui.saves.emulator.exportAll")}
      </button>
      <button
        className="btn slim ghost"
        disabled={!hasSettings || exportingId !== null || importing}
        onClick={onExportSettings}
        type="button"
      >
        <Download aria-hidden="true" /> {localizer.message("ui.saves.emulator.exportSettings")}
      </button>
      <button
        aria-label={localizer.message("ui.saves.emulator.refresh")}
        className="btn slim ghost emulator-saves-refresh"
        onClick={onRefresh}
        type="button"
      >
        <RefreshCw aria-hidden="true" className={loading ? "spin" : undefined} />
      </button>
      <button className="btn slim ghost" disabled={importing} onClick={() => inputRef.current?.click()} type="button">
        <Upload aria-hidden="true" /> {localizer.message("ui.saves.emulator.importSave")}
      </button>
      <input
        accept="application/json,application/zip,.json,.zip,*/*"
        hidden
        disabled={importing}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onImportFile(file);
        }}
        onClick={(event) => {
          if (areAlphaToolsEnabled()) server.onClick(event);
        }}
        ref={inputRef}
        type="file"
      />
      {server.dialog}
    </div>
  );
};

const EmulatorSavesPanel = ({
  active = true,
  importRequest = null,
  onImportStarted,
  setting,
}: {
  active?: boolean;
  importRequest?: EmulatorSaveImportRequest | null;
  /** Called once the request is taken, so a remounted panel does not import it again. */
  onImportStarted?: () => void;
  /** The switch that decides whether new saves are stored. */
  setting?: ReactNode;
}) => {
  const localizer = useUiLocalizer();
  const emulatorSettings = useEmulatorSettings();
  const hasSettings = hasCustomEmulatorSettings(emulatorSettings);
  const handledImportIdRef = useRef<number | null>(null);
  const importingRef = useRef(false);
  const [importing, setImporting] = useState(false);
  const [saves, setSaves] = useState<EmulatorSaveRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [importResult, setImportResult] = useState<ImportResult>(NO_IMPORT_RESULT);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [readyExport, setReadyExport] = useState<ReadyEmulatorSaveExport | null>(null);
  const [allExport, setAllExport] = useState<Awaited<ReturnType<typeof exportAllEmulatorSaves>> | null>(null);
  // Dropped backups queue here so each one waits for its own Import click.
  const [pendingImports, setPendingImports] = useState<PendingImport[]>([]);
  const pendingImport = pendingImports[0];
  const [importSha1, setImportSha1] = useState("");
  const [importSlot, setImportSlot] = useState(1);
  const importPreview = useImportPreview(pendingImport, importSha1, importSlot);
  const replacedSaves = importPreview?.replacedSaves ?? [];
  const includesSettings = pendingImport?.kind === "settings" || importPreview?.includesSettings;
  // A prepared export is stale once any save changes, including one built while the change happened.
  const savesRevisionRef = useRef(0);
  const discardPreparedExports = useCallback(() => {
    savesRevisionRef.current += 1;
    setReadyExport(null);
    setAllExport(null);
  }, []);
  useEffect(() => registerEmulatorSaveSyncObserver(discardPreparedExports), [discardPreparedExports]);
  const previousSettingsRef = useRef(emulatorSettings);
  useEffect(() => {
    if (previousSettingsRef.current === emulatorSettings) return;
    previousSettingsRef.current = emulatorSettings;
    discardPreparedExports();
  }, [emulatorSettings, discardPreparedExports]);
  const refresh = useCallback(async () => {
    discardPreparedExports();
    setLoading(true);
    setError("");
    try {
      setSaves(await listEmulatorSaves());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, [discardPreparedExports]);
  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);
  useEffect(() => {
    if (!importRequest || handledImportIdRef.current === importRequest.id) return;
    handledImportIdRef.current = importRequest.id;
    onImportStarted?.();
    const dropped = importRequest.files.map((file): PendingImport => ({
      file,
      kind: initialImportKind(file),
    }));
    setPendingImports((current) => [...current, ...dropped]);
  }, [importRequest, onImportStarted]);
  const reportActionError = (reason: unknown) => {
    setError(reason instanceof Error ? reason.message : String(reason));
  };

  const askDelete = (target: PendingDelete) => {
    setError("");
    setPendingDelete(target);
  };

  const confirmDelete = ({ save, slot }: PendingDelete) => {
    setPendingDelete(null);
    const deleted = slot === undefined ? deleteEmulatorSave(save.gameId) : deleteEmulatorStateSlot(save.gameId, slot);
    void deleted.then(refresh).catch(reportActionError);
  };

  const exportSave = async (save: EmulatorSaveRecord) => {
    setExportingId(save.gameId);
    setError("");
    const cached = readyExport?.gameId === save.gameId ? readyExport : undefined;
    const revision = savesRevisionRef.current;
    try {
      const exported =
        cached || (await compressEmulatorSaveExport(createEmulatorSaveExport(await readForExport(save.gameId))));
      try {
        await saveExportedFile(exported.blob, exported.fileName);
        setReadyExport(null);
      } catch (reason) {
        if (revision === savesRevisionRef.current) setReadyExport({ ...exported, gameId: save.gameId });
        throw reason;
      }
    } catch (reason) {
      reportActionError(reason);
    } finally {
      setExportingId(null);
    }
  };

  const exportAll = async () => {
    setExportingId("all");
    setError("");
    const revision = savesRevisionRef.current;
    try {
      const exported = allExport || (await exportAllEmulatorSaves());
      if (revision === savesRevisionRef.current) setAllExport(exported);
      await saveExportedFile(exported.blob, exported.fileName);
      setAllExport(null);
      if (exported.skippedGames) {
        setError(localizer.message("ui.saves.emulator.exportSkipped", { games: exported.skippedGames.join(", ") }));
      }
    } catch (reason) {
      reportActionError(reason);
    } finally {
      setExportingId(null);
    }
  };

  const exportSettings = async () => {
    setExportingId("settings");
    setError("");
    try {
      const exported = exportEmulatorSettingsFile();
      await saveExportedFile(exported.blob, exported.fileName);
    } catch (reason) {
      reportActionError(reason);
    } finally {
      setExportingId(null);
    }
  };

  const importSelectedFile = (file: File) => {
    if (importingRef.current) return;
    setImportSha1("");
    setPendingImports([{ file, kind: initialImportKind(file) }]);
  };

  const finishPendingImport = (completed: PendingImport) => {
    setPendingImports((current) => (current[0] === completed ? current.slice(1) : current));
    setImportSha1("");
  };

  const submitImport = async () => {
    if (!pendingImport || importingRef.current) return;
    importingRef.current = true;
    setImporting(true);
    setError("");
    setImportResult(NO_IMPORT_RESULT);
    try {
      setImportResult(await importPending(pendingImport, importSha1, importSlot));
      finishPendingImport(pendingImport);
      await refresh();
    } catch (reason) {
      reportActionError(reason);
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  };

  return (
    <section aria-labelledby="emulator-saves-title" className="emulator-saves-panel">
      <div className="emulator-saves-heading">
        <div>
          <h3 className="dlg-section-title" id="emulator-saves-title">
            {localizer.message("ui.saves.emulator.title")}
          </h3>
          <p>{localizer.message("ui.saves.emulator.description")}</p>
        </div>
        <EmulatorSavesActions
          exportingId={exportingId}
          hasExportableSaves={saves.some(hasExportableSave)}
          hasSettings={hasSettings}
          importing={importing}
          loading={loading}
          onExportAll={() => void exportAll()}
          onExportSettings={() => void exportSettings()}
          onImportFile={importSelectedFile}
          onRefresh={() => void refresh()}
        />
      </div>
      {setting}
      <ImportResultNotices {...importResult} />
      {error ? (
        <p className="emulator-saves-error" role="alert">
          {error}
        </p>
      ) : null}
      {pendingImport ? (
        <form
          aria-busy={importing}
          className="emulator-save-import-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitImport();
          }}
        >
          <div>
            <strong>{localizer.message("ui.saves.emulator.importFile", { name: pendingImport.file.name })}</strong>
            <span>{localizer.message("ui.saves.emulator.importHint")}</span>
          </div>
          <label htmlFor="emulator-save-import-kind">{localizer.message("ui.saves.emulator.fileType")}</label>
          <DropdownSelect
            className="select"
            id="emulator-save-import-kind"
            disabled={importing}
            onChange={(event) => {
              // Read the value during dispatch because currentTarget is cleared before a deferred state updater runs.
              if (importingRef.current) return;
              const kind = event.currentTarget.value as ImportKind;
              setPendingImports(([first, ...rest]) => (first ? [{ ...first, kind }, ...rest] : rest));
            }}
            value={pendingImport.kind}
          >
            <option value="combined">{localizer.message("ui.saves.emulator.kindCombined")}</option>
            <option value="settings">{localizer.message("ui.saves.emulator.kindSettings")}</option>
            <option value="sram">SRAM</option>
            <option value="ps2Card">{localizer.message("ui.saves.emulator.kindPs2Card")}</option>
            <option value="state">{localizer.message("ui.saves.emulator.kindState")}</option>
          </DropdownSelect>
          {needsRomSha1(pendingImport.kind) ? (
            <>
              <label htmlFor="emulator-save-import-sha1">{localizer.message("ui.saves.emulator.romSha1")}</label>
              <input
                autoComplete="off"
                className="input mono"
                id="emulator-save-import-sha1"
                disabled={importing}
                onChange={(event) => setImportSha1(event.currentTarget.value)}
                spellCheck="false"
                value={importSha1}
              />
            </>
          ) : null}
          <ImportSlotField disabled={importing} kind={pendingImport.kind} onChange={setImportSlot} slot={importSlot} />
          {includesSettings ? (
            <Notice level="info">{localizer.message("ui.saves.emulator.importIncludesSettings")}</Notice>
          ) : null}
          {replacedSaves.length ? (
            <p className="emulator-saves-error">{replacedSaveMessage(pendingImport, replacedSaves, localizer)}</p>
          ) : null}
          <div className="emulator-save-import-actions">
            <button
              className="btn slim primary"
              disabled={importing || !importPreview || (needsRomSha1(pendingImport.kind) && !importSha1.trim())}
              type="submit"
            >
              {localizer.message("ui.saves.emulator.import")}
            </button>
            <button
              className="btn slim ghost"
              disabled={importing}
              onClick={() => {
                if (!importingRef.current) finishPendingImport(pendingImport);
              }}
              type="button"
            >
              {localizer.message("ui.common.cancel")}
            </button>
          </div>
        </form>
      ) : null}
      {loading || saves.length ? null : (
        <div className="emulator-saves-empty">
          <strong>{localizer.message("ui.saves.emulator.emptyTitle")}</strong>
          <span>{localizer.message("ui.saves.emulator.emptyBody")}</span>
        </div>
      )}
      {saves.length ? (
        <ul className="emulator-saves-list">
          {saves.map((save) => (
            <li className="emulator-save-row" key={save.gameId}>
              <div className="emulator-save-info">
                <strong>{save.label}</strong>
                {isSha1(save.gameId) ? (
                  <span className="emulator-save-sha">
                    {localizer.message("ui.saves.emulator.fingerprint", { sha1: save.gameId })}
                  </span>
                ) : null}
                <span className="emulator-save-sizes">
                  {save.stop && !hasExportableSave(save)
                    ? localizer.message("ui.player.whereStopped")
                    : localizer.message("ui.saves.emulator.sizes", {
                        sram: formatSaveSize(save.sram, localizer),
                        state: formatSaveSize(save.state, localizer),
                      })}
                </span>
                <ExtraSlotList onDelete={(slot) => askDelete({ save, slot })} save={save} />
              </div>
              <div className="emulator-save-actions">
                {hasExportableSave(save) ? (
                  <ExportSaveButton
                    busy={exportingId === save.gameId}
                    className="btn slim ghost"
                    disabled={exportingId !== null}
                    onClick={() => void exportSave(save)}
                    ready={readyExport?.gameId === save.gameId}
                  />
                ) : null}
                <button className="btn slim ghost" onClick={() => askDelete({ save })} type="button">
                  <Trash2 aria-hidden="true" /> {localizer.message("ui.saves.emulator.delete")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <DeleteSaveDialog
        error={error}
        exporting={exportingId !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        onExport={(save) => void exportSave(save)}
        readyId={readyExport?.gameId}
        target={pendingDelete}
      />
    </section>
  );
};

export { EmulatorSavesPanel, type EmulatorSaveImportRequest };
