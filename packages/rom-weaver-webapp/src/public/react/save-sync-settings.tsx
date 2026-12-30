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
      await syncAllRemoteSaves();
    } catch {
      publishSaveSyncNotice({ kind: "error", messageId: "ui.saveSync.failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="setchecks">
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
      </div>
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
