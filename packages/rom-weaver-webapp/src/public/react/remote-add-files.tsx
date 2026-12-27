import { ChevronRight, MonitorSmartphone } from "lucide-react";
import { Modal } from "./components/ds/modal.tsx";
import type { ServerFilesDialogProps } from "./components/ds/server-files-context.tsx";
import { RemoteLibraryPanel } from "./remote-library-panel.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/** The Add files choice. A page that does more than take files passes its own server view as `children`. */
const ServerFilesDialog = ({ chooseFromDevice, children, close, picker }: ServerFilesDialogProps) => {
  const localizer = useUiLocalizer();
  return (
    <Modal onClose={close} open title={localizer.message("ui.drop.addFiles")}>
      <div className="rfb-stack">
        <div className="rfb">
          <button className="rfb-row is-folder" type="button" onClick={chooseFromDevice}>
            <MonitorSmartphone aria-hidden="true" />
            <span className="rfb-name">{localizer.message("ui.remoteLibrary.fromDevice")}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
        {children ?? (
          <RemoteLibraryPanel
            browseOnOpen
            onOpenSettings={close}
            picker={{
              ...picker,
              onPick: (files) => {
                close();
                picker.onPick(files);
              },
            }}
          />
        )}
      </div>
    </Modal>
  );
};

export default ServerFilesDialog;
