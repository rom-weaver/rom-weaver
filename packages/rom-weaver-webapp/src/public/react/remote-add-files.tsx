import { ChevronRight, MonitorSmartphone } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Modal } from "./components/ds/modal.tsx";
import type { ServerFilesDialogProps } from "./components/ds/server-files-context.tsx";
import { PHONE_QUERY } from "./components/ds/use-swipe-to-close.ts";
import { RemoteDialogContext } from "./remote-dialog-context.ts";
import { RemoteLibraryPanel } from "./remote-library-panel.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const subscribeViewport = (onChange: () => void) => {
  const phone = window.matchMedia(PHONE_QUERY);
  phone.addEventListener("change", onChange);
  return () => phone.removeEventListener("change", onChange);
};
const isWideViewport = () => !window.matchMedia(PHONE_QUERY).matches;

/** The Add files choice. A page that does more than take files passes its own server view as `children`. */
const ServerFilesDialog = ({ chooseFromDevice, children, close, picker }: ServerFilesDialogProps) => {
  const localizer = useUiLocalizer();
  const wide = useSyncExternalStore(subscribeViewport, isWideViewport);
  const files = children ?? (
    <RemoteLibraryPanel
      browseOnOpen
      onOpenSettings={close}
      picker={{
        ...picker,
        onPick: (picked) => {
          close();
          picker.onPick(picked);
        },
      }}
    />
  );
  return (
    <Modal
      onClose={close}
      open
      title={localizer.message("ui.drop.addFiles")}
      variant={wide ? "server-files-modal is-wide" : "server-files-modal"}
    >
      {/* One tree for both layouts: a remount of the files would cancel a download when the screen turns. */}
      <RemoteDialogContext.Provider value={wide ? { cancel: close, chooseFromDevice } : null}>
        <div className={wide ? "rfb-contents" : "rfb-stack"}>
          {wide ? null : (
            <div className="rfb">
              <button className="rfb-row is-folder" type="button" onClick={chooseFromDevice}>
                <MonitorSmartphone aria-hidden="true" />
                <span className="rfb-name">{localizer.message("ui.remoteLibrary.fromDevice")}</span>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          )}
          {files}
        </div>
      </RemoteDialogContext.Provider>
    </Modal>
  );
};

export default ServerFilesDialog;
