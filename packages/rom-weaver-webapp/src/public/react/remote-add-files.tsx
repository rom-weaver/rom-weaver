import { Modal } from "./components/ds/modal.tsx";
import type { ServerFilesDialogProps } from "./components/ds/server-files-context.tsx";
import { RemoteLibraryPanel } from "./remote-library-panel.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/** The Add files choice. A page that does more than take files passes its own server view as `children`. */
const ServerFilesDialog = ({ chooseFromDevice, children, close, picker }: ServerFilesDialogProps) => {
  const localizer = useUiLocalizer();
  return (
    <Modal onClose={close} open title={localizer.message("ui.drop.addFiles")}>
      <button className="btn primary" type="button" onClick={chooseFromDevice}>
        {localizer.message("ui.remoteLibrary.fromDevice")}
      </button>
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
    </Modal>
  );
};

export default ServerFilesDialog;
