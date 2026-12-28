import { RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import { isLocalFolderSupported, type LocalFolderPermissionState } from "../../storage/browser/local-folder-support.ts";
import {
  indexLocalFolderRoms,
  MAX_LOCAL_FOLDER_DEPTH,
  MAX_LOCAL_FOLDER_FILES,
  searchLocalFolderEntries,
  type LocalFolderIndexResult,
  type LocalFolderRomEntry,
} from "../../storage/browser/local-folder-index.ts";
import {
  clearLocalFolderSyncNotice,
  readLocalFolderSyncNotice,
  subscribeLocalFolderSyncNotice,
  syncAllMappedLocalFolderSaves,
} from "../../storage/browser/local-folder-save-sync.ts";
import {
  clearLocalFolderSavesHandle,
  forgetLocalFolderMount,
  LOCAL_FOLDER_CHANGED_EVENT,
  pickLocalRomsDirectory,
  pickLocalSavesDirectory,
  readLocalFolderMountStatus,
  reconnectLocalFolder,
  reconnectLocalSavesFolder,
  setLocalFolderSavesSyncEnabled,
  type LocalFolderMountRecord,
  type LocalFolderMountStatus,
} from "../../storage/browser/local-folder-store.ts";
import { Notice } from "./components/ds/feedback.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const MAX_VISIBLE_ROWS = 200;
const ROW_INCREMENT = 200;

type LocalFolderPlaySource = { entry: LocalFolderRomEntry; file: File };

type LocalFolderPanelProps = {
  active?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onPlay?: (source: LocalFolderPlaySource) => Promise<unknown>;
  onPlayStart?: () => AbortSignal;
};

const isAbortError = (reason: unknown) => reason instanceof DOMException && reason.name === "AbortError";
const isMissingFileError = (reason: unknown) => reason instanceof DOMException && reason.name === "NotFoundError";
const isPermissionError = (reason: unknown) =>
  reason instanceof DOMException && (reason.name === "NotAllowedError" || reason.name === "SecurityError");

const errorMessageOf = (reason: unknown): string =>
  reason instanceof Error && reason.message ? reason.message : String(reason);

const playErrorMessage = (reason: unknown, localizer: Localizer): string => {
  if (isMissingFileError(reason)) return localizer.message("ui.localFolder.missingFile");
  if (isPermissionError(reason)) return localizer.message("ui.localFolder.permissionExpired");
  return errorMessageOf(reason);
};

const sameMountStatus = (previous: LocalFolderMountStatus | null, next: LocalFolderMountStatus): boolean => {
  if (!previous || previous.kind !== next.kind) return false;
  if (previous.kind !== "mounted" || next.kind !== "mounted") return true;
  return (
    previous.romsPermission === next.romsPermission &&
    previous.savesPermission === next.savesPermission &&
    previous.mount.updatedAt === next.mount.updatedAt &&
    previous.mount.romsFolderName === next.mount.romsFolderName &&
    previous.mount.savesFolderName === next.mount.savesFolderName &&
    previous.mount.savesSyncEnabled === next.mount.savesSyncEnabled &&
    Boolean(previous.mount.savesHandle) === Boolean(next.mount.savesHandle)
  );
};

const FolderStatus = ({
  status,
  permissionMessage,
  onReconnect,
}: {
  status: LocalFolderMountStatus;
  permissionMessage: string;
  onReconnect?: () => void;
}) => {
  const localizer = useUiLocalizer();
  if (status.kind === "none") return null;
  if (status.kind === "unreadable") {
    return (
      <p className="emulator-saves-error" role="status">
        {localizer.message("ui.localFolder.unreadable")}
      </p>
    );
  }
  const { mount, romsPermission } = status;
  return (
    <>
      <p>{localizer.message("ui.localFolder.romsFolder", { name: mount.romsFolderName })}</p>
      {romsPermission === "granted" ? null : (
        <>
          <p role="status">{permissionMessage}</p>
          {onReconnect ? (
            <div className="emulator-saves-actions">
              <button className="btn slim ghost" type="button" onClick={onReconnect}>
                {localizer.message("ui.localFolder.reconnect")}
              </button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
};

const SavesControls = ({
  busy,
  disabled,
  mount,
  savesPermission,
  onChoose,
  onChange,
  onDisconnect,
  onReconnect,
  onToggleSync,
  onSyncNow,
}: {
  busy: boolean;
  disabled: boolean;
  mount: LocalFolderMountRecord;
  savesPermission: LocalFolderPermissionState | null;
  onChoose: () => void;
  onChange: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
  onToggleSync: (enabled: boolean) => void;
  onSyncNow: () => void;
}) => {
  const localizer = useUiLocalizer();
  const locked = busy || disabled;
  if (!mount.savesHandle) {
    return (
      <div className="emulator-saves-heading">
        <div>
          <p>{localizer.message("ui.localFolder.savesDescription")}</p>
        </div>
        <div className="emulator-saves-actions">
          <button className="btn slim ghost" disabled={locked} type="button" onClick={onChoose}>
            {localizer.message("ui.localFolder.savesChoose")}
          </button>
        </div>
      </div>
    );
  }
  const needsPermission = savesPermission !== "granted";
  const canSync = mount.savesSyncEnabled && !needsPermission;
  return (
    <div className="emulator-saves-heading">
      <div className="emulator-save-info">
        <p>{localizer.message("ui.localFolder.savesFolder", { name: mount.savesFolderName ?? "" })}</p>
        {needsPermission ? <p role="status">{localizer.message("ui.localFolder.savesPermissionNeeded")}</p> : null}
        <label className="popt opt">
          <input
            checked={mount.savesSyncEnabled}
            disabled={locked}
            type="checkbox"
            onChange={(event) => onToggleSync(event.currentTarget.checked)}
          />
          {localizer.message("ui.localFolder.savesSync")}
        </label>
      </div>
      <div className="emulator-saves-actions">
        {needsPermission ? (
          <button className="btn slim ghost" disabled={locked} type="button" onClick={onReconnect}>
            {localizer.message("ui.localFolder.reconnectSaves")}
          </button>
        ) : null}
        <button className="btn slim ghost" disabled={locked} type="button" onClick={onChange}>
          {localizer.message("ui.localFolder.savesChange")}
        </button>
        <button className="btn slim ghost" disabled={locked} type="button" onClick={onDisconnect}>
          {localizer.message("ui.localFolder.savesDisconnect")}
        </button>
        <button className="btn slim ghost" disabled={locked || !canSync} type="button" onClick={onSyncNow}>
          {localizer.message("ui.localFolder.syncNow")}
        </button>
      </div>
    </div>
  );
};

const HeaderActions = ({
  compact,
  locked,
  mount,
  status,
  onChooseFolder,
  onForgetFolder,
  onRefresh,
}: {
  compact: boolean;
  locked: boolean;
  mount: LocalFolderMountRecord | null;
  status: LocalFolderMountStatus | null;
  onChooseFolder: () => void;
  onForgetFolder: () => void;
  onRefresh: () => void;
}) => {
  const localizer = useUiLocalizer();
  if (!status) return null;
  if (status.kind === "none") {
    return (
      <div className="emulator-saves-actions">
        <button className="btn slim ghost" disabled={locked} type="button" onClick={onChooseFolder}>
          {localizer.message("ui.localFolder.mount")}
        </button>
      </div>
    );
  }
  if (status.kind === "unreadable") {
    return (
      <div className="emulator-saves-actions">
        <button className="btn slim ghost" disabled={locked} type="button" onClick={onForgetFolder}>
          {localizer.message("ui.localFolder.forget")}
        </button>
      </div>
    );
  }
  return (
    <div className="emulator-saves-actions">
      <button className="btn slim ghost" disabled={locked} type="button" onClick={onChooseFolder}>
        {localizer.message("ui.localFolder.change")}
      </button>
      <button className="btn slim ghost" disabled={locked} type="button" onClick={onForgetFolder}>
        {localizer.message("ui.localFolder.forget")}
      </button>
      {compact || !mount ? null : (
        <button className="btn slim ghost" disabled={locked} type="button" onClick={onRefresh}>
          <RefreshCw aria-hidden="true" />
          {localizer.message("ui.localFolder.refresh")}
        </button>
      )}
    </div>
  );
};

const SyncNoticeBanner = ({
  locked,
  notice,
  onDismiss,
  onReconnect,
}: {
  locked: boolean;
  notice: ReturnType<typeof readLocalFolderSyncNotice>;
  onDismiss: () => void;
  onReconnect: () => void;
}) => {
  const localizer = useUiLocalizer();
  if (!notice) return null;
  const level = notice.kind === "error" ? "error" : notice.kind === "synced" ? "info" : "warn";
  return (
    <Notice level={level} onDismiss={onDismiss}>
      {notice.message}
      {notice.kind === "permission-needed" ? (
        <>
          {" "}
          <button className="btn slim ghost" disabled={locked} type="button" onClick={onReconnect}>
            {localizer.message("ui.localFolder.reconnectSaves")}
          </button>
        </>
      ) : null}
    </Notice>
  );
};

const RomList = ({
  active,
  busy,
  disabled,
  index,
  indexing,
  onPlay,
  onQueryChange,
  onShowMore,
  query,
  visibleCount,
}: {
  active: boolean;
  busy: boolean;
  disabled: boolean;
  index: LocalFolderIndexResult | null;
  indexing: boolean;
  onPlay?: (entry: LocalFolderRomEntry) => void;
  onQueryChange: (query: string) => void;
  onShowMore: () => void;
  query: string;
  visibleCount: number;
}) => {
  const localizer = useUiLocalizer();
  const matches = useMemo(() => (index ? searchLocalFolderEntries(index.entries, query) : []), [index, query]);
  const shown = matches.slice(0, visibleCount);
  return (
    <div className="emulator-saves-list">
      <div className="rfb-search-row">
        <div className="rfb-search">
          <label className="rfb-search-box">
            <Search aria-hidden="true" />
            <input
              aria-label={localizer.message("ui.localFolder.search")}
              autoComplete="off"
              enterKeyHint="search"
              placeholder={localizer.message("ui.localFolder.search")}
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.currentTarget.value)}
            />
          </label>
          {query ? (
            <button
              aria-label={localizer.message("ui.localFolder.searchClear")}
              className="rfb-tool"
              type="button"
              onClick={() => onQueryChange("")}
            >
              <X aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      {indexing && !index ? <p role="status">{localizer.message("ui.localFolder.indexing")}</p> : null}
      {index?.truncatedByDepth ? (
        <p role="status">{localizer.message("ui.localFolder.truncatedDepth", { depth: MAX_LOCAL_FOLDER_DEPTH })}</p>
      ) : null}
      {index?.truncatedByFiles ? (
        <p role="status">{localizer.message("ui.localFolder.truncatedFiles", { count: MAX_LOCAL_FOLDER_FILES })}</p>
      ) : null}
      {index && !matches.length ? (
        <p role="status">{localizer.message(query.trim() ? "ui.localFolder.searchEmpty" : "ui.localFolder.empty")}</p>
      ) : null}
      {shown.length ? (
        <ul className="rfb-list emulator-saves-list">
          {shown.map((entry) => (
            <li className="emulator-save-row" key={entry.relativePath}>
              <div className="emulator-save-info">
                <strong>{entry.name}</strong>
                {entry.folder ? <span className="emulator-save-sha">{entry.folder}</span> : null}
              </div>
              {onPlay ? (
                <div className="emulator-save-actions">
                  <button
                    className="btn slim ghost"
                    disabled={!active || disabled || busy}
                    type="button"
                    onClick={() => onPlay(entry)}
                  >
                    {localizer.message("ui.localFolder.play")}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {matches.length > visibleCount ? (
        <div className="emulator-saves-actions">
          <button className="btn slim ghost" type="button" onClick={onShowMore}>
            {localizer.message("ui.localFolder.showMore")}
          </button>
        </div>
      ) : null}
    </div>
  );
};

const LocalFolderPanelInner = ({
  active = true,
  compact = false,
  disabled = false,
  onPlay,
  onPlayStart,
}: LocalFolderPanelProps) => {
  const localizer = useUiLocalizer();
  const titleId = useId();
  const [status, setStatus] = useState<LocalFolderMountStatus | null>(null);
  const [index, setIndex] = useState<LocalFolderIndexResult | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(MAX_VISIBLE_ROWS);
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);
  const actionRef = useRef(false);
  const statusRevisionRef = useRef(0);
  const scanRevisionRef = useRef(0);
  const scanAbortRef = useRef<AbortController | null>(null);
  const playbackAbortRef = useRef<AbortController | null>(null);
  const notice = useSyncExternalStore(
    subscribeLocalFolderSyncNotice,
    readLocalFolderSyncNotice,
    readLocalFolderSyncNotice,
  );

  const loadStatus = useCallback(async () => {
    const revision = ++statusRevisionRef.current;
    try {
      const next = await readLocalFolderMountStatus();
      if (!mountedRef.current || revision !== statusRevisionRef.current) return;
      setStatus((previous) => (sameMountStatus(previous, next) ? previous : next));
    } catch (reason) {
      if (mountedRef.current && revision === statusRevisionRef.current) setError(errorMessageOf(reason));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadStatus();
    const changed = () => void loadStatus();
    window.addEventListener(LOCAL_FOLDER_CHANGED_EVENT, changed);
    window.addEventListener("focus", changed);
    return () => {
      mountedRef.current = false;
      playbackAbortRef.current?.abort();
      window.removeEventListener(LOCAL_FOLDER_CHANGED_EVENT, changed);
      window.removeEventListener("focus", changed);
    };
  }, [loadStatus]);

  useEffect(() => {
    if (!active) playbackAbortRef.current?.abort();
  }, [active]);

  const mount = status?.kind === "mounted" ? status.mount : null;
  const romsHandle =
    mount && status?.kind === "mounted" && status.romsPermission === "granted" ? mount.romsHandle : null;
  const savesHandle = mount?.savesHandle ?? null;

  const startIndexScan = useCallback(() => {
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    const revision = ++scanRevisionRef.current;
    if (!(active && !compact && romsHandle)) {
      setIndex(null);
      setIndexing(false);
      return;
    }
    setIndexing(true);
    void indexLocalFolderRoms(romsHandle, { savesHandle, signal: controller.signal })
      .then((result) => {
        if (!mountedRef.current || revision !== scanRevisionRef.current) return;
        setIndex(result);
        setVisibleCount(MAX_VISIBLE_ROWS);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || isAbortError(reason)) return;
        if (mountedRef.current && revision === scanRevisionRef.current) setError(errorMessageOf(reason));
      })
      .finally(() => {
        if (revision === scanRevisionRef.current) setIndexing(false);
      });
  }, [active, compact, romsHandle, savesHandle]);

  useEffect(() => {
    startIndexScan();
    return () => scanAbortRef.current?.abort();
  }, [startIndexScan]);

  const run = async (
    action: () => Promise<void>,
    describe: (reason: unknown) => string = errorMessageOf,
  ): Promise<void> => {
    if (actionRef.current) return;
    actionRef.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      if (mountedRef.current && !isAbortError(reason)) setError(describe(reason));
    } finally {
      actionRef.current = false;
      if (mountedRef.current) {
        setBusy(false);
        void loadStatus();
      }
    }
  };

  const updateQuery = (value: string) => {
    setQuery(value);
    setVisibleCount(MAX_VISIBLE_ROWS);
  };

  const chooseRoms = () =>
    void run(async () => {
      const picked = await pickLocalRomsDirectory();
      if (picked) {
        updateQuery("");
        clearLocalFolderSyncNotice();
      }
    });

  const forgetFolder = () =>
    void run(async () => {
      await forgetLocalFolderMount();
      updateQuery("");
      clearLocalFolderSyncNotice();
    });

  const reconnectRoms = () =>
    void run(async () => {
      const result = await reconnectLocalFolder({ includeSaves: true });
      if (result.romsPermission !== "granted") setError(localizer.message("ui.localFolder.permissionDenied"));
    });

  const chooseSaves = () =>
    void run(async () => {
      if (mount) await pickLocalSavesDirectory(mount.romsHandle);
    });

  const changeSaves = chooseSaves;

  const disconnectSaves = () =>
    void run(async () => {
      await clearLocalFolderSavesHandle();
      clearLocalFolderSyncNotice();
    });

  const reconnectSaves = () =>
    void run(async () => {
      const permission = await reconnectLocalSavesFolder();
      if (permission !== "granted") setError(localizer.message("ui.localFolder.permissionDenied"));
    });

  const toggleSync = (enabled: boolean) =>
    void run(async () => {
      await setLocalFolderSavesSyncEnabled(enabled);
    });

  const syncNow = () =>
    void run(async () => {
      const result = await syncAllMappedLocalFolderSaves();
      if (result.status === "permission-needed") setError(localizer.message("ui.localFolder.savesPermissionNeeded"));
      else if (result.status === "skipped") setError(localizer.message("ui.localFolder.syncStorageOff"));
    });

  const playEntry = (entry: LocalFolderRomEntry) =>
    void run(
      async () => {
        const controller = new AbortController();
        playbackAbortRef.current = controller;
        const parentSignal = onPlayStart?.();
        const signal = parentSignal ? AbortSignal.any([controller.signal, parentSignal]) : controller.signal;
        try {
          signal.throwIfAborted();
          const file = await entry.handle.getFile();
          signal.throwIfAborted();
          await onPlay?.({ entry, file });
        } finally {
          if (playbackAbortRef.current === controller) playbackAbortRef.current = null;
        }
      },
      (reason) => playErrorMessage(reason, localizer),
    );

  const locked = busy || disabled;
  const showList = !compact && Boolean(active && romsHandle);
  return (
    <section aria-busy={busy || indexing} aria-labelledby={titleId} className="emulator-saves-panel">
      <div className="emulator-saves-heading">
        <div>
          <h3 className="dlg-section-title" id={titleId}>
            {localizer.message("ui.localFolder.title")}
          </h3>
          <p>{localizer.message("ui.localFolder.description")}</p>
        </div>
        <HeaderActions
          compact={compact}
          locked={locked}
          mount={mount}
          status={status}
          onChooseFolder={chooseRoms}
          onForgetFolder={forgetFolder}
          onRefresh={startIndexScan}
        />
      </div>
      {error ? (
        <p className="emulator-saves-error" role="status">
          {error}
        </p>
      ) : null}
      <SyncNoticeBanner
        locked={locked}
        notice={notice}
        onDismiss={clearLocalFolderSyncNotice}
        onReconnect={reconnectSaves}
      />
      <FolderStatus
        permissionMessage={localizer.message("ui.localFolder.permissionNeeded")}
        status={status ?? { kind: "none" }}
        onReconnect={reconnectRoms}
      />
      {mount ? (
        <SavesControls
          busy={busy}
          disabled={disabled}
          mount={mount}
          savesPermission={status?.kind === "mounted" ? status.savesPermission : null}
          onChoose={chooseSaves}
          onChange={changeSaves}
          onDisconnect={disconnectSaves}
          onReconnect={reconnectSaves}
          onSyncNow={syncNow}
          onToggleSync={toggleSync}
        />
      ) : null}
      {showList ? (
        <RomList
          active={active}
          busy={busy}
          disabled={disabled}
          index={index}
          indexing={indexing}
          onPlay={playEntry}
          onQueryChange={updateQuery}
          onShowMore={() => setVisibleCount((count) => count + ROW_INCREMENT)}
          query={query}
          visibleCount={visibleCount}
        />
      ) : null}
    </section>
  );
};

const subscribeNever = () => () => undefined;
const getServerSupported = () => false;

/** Chromium-only local folder panel. Renders nothing, and opens nothing, on Safari and Firefox. */
const LocalFolderPanel = (props: LocalFolderPanelProps) => {
  const supported = useSyncExternalStore(subscribeNever, isLocalFolderSupported, getServerSupported);
  if (!supported) return null;
  return <LocalFolderPanelInner {...props} />;
};

export type { LocalFolderPlaySource };
export { LocalFolderPanel };
