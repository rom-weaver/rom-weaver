import { useState, useSyncExternalStore } from "react";
import {
  isSaveSyncEnabled,
  publishSaveSyncNotice,
  readSaveSyncNotice,
  readSaveSyncRevision,
  setSaveSyncEnabled,
  subscribeSaveSyncEnabled,
  subscribeSaveSyncNotice,
  syncFolderPath,
} from "../../lib/remote/save-sync-state.ts";
import type { RemoteServer } from "../../lib/remote/remote-server.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** Reads the save ID of the game in the player, loaded with the player's code only when sync runs. */
const loadRunningSaveId = async (): Promise<() => string | undefined> => {
  const { getEmulatorSessionState } = await import("./emulator-session-store.ts");
  const { createEmulatorGameIdentity } = await import("./components/emulator-document.ts");
  return () => {
    const { currentGameId, entries } = getEmulatorSessionState();
    const game = entries.find((entry) => entry.id === currentGameId);
    if (!game?.checksum) return undefined;
    return createEmulatorGameIdentity({ checksum: game.checksum, core: game.core, fileName: game.fileName }).saveId;
  };
};

/** The sync switch in Settings, below the server it belongs to. */
const SaveSyncSettings = ({ server }: { server: RemoteServer }) => {
  const localizer = useUiLocalizer();
  useSyncExternalStore(subscribeSaveSyncEnabled, readSaveSyncRevision, readSaveSyncRevision);
  const notice = useSyncExternalStore(subscribeSaveSyncNotice, readSaveSyncNotice, readSaveSyncNotice);
  const [busy, setBusy] = useState(false);
  const enabled = isSaveSyncEnabled();

  const sync = async () => {
    setBusy(true);
    try {
      const { syncAllRemoteSaves } = await import("../../storage/browser/remote-save-sync.ts");
      await syncAllRemoteSaves({ runningSaveId: await loadRunningSaveId() });
    } catch {
      publishSaveSyncNotice({ kind: "error", messageId: "ui.saveSync.failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <label className="popt opt">
        <input
          checked={enabled}
          type="checkbox"
          onChange={(event) => {
            setSaveSyncEnabled(event.currentTarget.checked);
            if (event.currentTarget.checked) void sync();
          }}
        />
        {localizer.message("ui.saveSync.label")}
      </label>
      <p className="identify-pack-note">{localizer.message("ui.saveSync.note", { folder: syncFolderPath(server) })}</p>
      {enabled ? (
        <div className="emulator-saves-actions">
          <button className="btn slim" disabled={busy} type="button" onClick={() => void sync()}>
            {localizer.message(busy ? "ui.saveSync.syncing" : "ui.saveSync.now")}
          </button>
        </div>
      ) : null}
      {enabled && notice && !busy ? (
        <p className="identify-pack-note" role="status">
          {localizer.message(notice.messageId, notice.values)}
        </p>
      ) : null}
    </>
  );
};

export { SaveSyncSettings };
