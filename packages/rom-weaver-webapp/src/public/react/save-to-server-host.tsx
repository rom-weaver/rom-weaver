import { useSyncExternalStore } from "react";
import { readSaveExport, subscribeSaveExport } from "../../lib/remote/save-export.ts";
import { createLazySource, LazyDialog } from "../../webapp/components/lazy-part.tsx";

/** Loaded when a visitor with a WebDAV server first exports a save. */
const SAVE_DIALOG = createLazySource(() => import("./save-to-server-dialog.tsx"));

/** One place for every export, so the choice outlives the menu or panel that started it. */
const SaveToServerHost = () => {
  const request = useSyncExternalStore(subscribeSaveExport, readSaveExport, readSaveExport);
  if (!request) return null;
  return (
    <LazyDialog
      area="save-to-server"
      onClose={() => request.settle(false)}
      onReload={() => window.location.reload()}
      source={SAVE_DIALOG}
    >
      {(Dialog) => <Dialog key={request.id} request={request} />}
    </LazyDialog>
  );
};

export { SaveToServerHost };
