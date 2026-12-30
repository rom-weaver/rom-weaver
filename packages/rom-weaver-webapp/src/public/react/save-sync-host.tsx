import { useEffect, useSyncExternalStore } from "react";
import { createLogger } from "../../lib/logging.ts";
import {
  isSaveSyncEnabled,
  readSaveSyncQuestion,
  readSaveSyncRevision,
  subscribeSaveSyncEnabled,
  subscribeSaveSyncQuestion,
} from "../../lib/remote/save-sync-state.ts";
import { createLazySource, LazyDialog } from "../../webapp/components/lazy-part.tsx";

const logger = createLogger("save-sync-host");

/** Loaded when this device and the server first hold different copies. */
const CONFLICT_DIALOG = createLazySource(() => import("./save-sync-dialog.tsx"));

/** Watches for changes while sync is on, and asks which copy to keep wherever the sync started. */
const SaveSyncHost = () => {
  const revision = useSyncExternalStore(subscribeSaveSyncEnabled, readSaveSyncRevision, readSaveSyncRevision);
  const question = useSyncExternalStore(subscribeSaveSyncQuestion, readSaveSyncQuestion, readSaveSyncQuestion);
  useEffect(() => {
    if (!isSaveSyncEnabled()) return;
    void import("../../storage/browser/remote-save-sync.ts")
      .then(({ startRemoteSaveSync }) => startRemoteSaveSync())
      .catch((error: unknown) => {
        logger.warn("could not start save sync", { error: String(error), revision });
      });
  }, [revision]);
  if (!question) return null;
  return (
    <LazyDialog
      area="save-sync"
      onClose={() => question.answer("later")}
      onReload={() => window.location.reload()}
      source={CONFLICT_DIALOG}
    >
      {(Dialog) => <Dialog key={question.id} question={question} />}
    </LazyDialog>
  );
};

export { SaveSyncHost };
