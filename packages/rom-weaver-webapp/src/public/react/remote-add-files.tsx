import type { ReactNode } from "react";
import { Modal } from "./components/ds/modal.tsx";
import { RemoteLibraryPanel, type ServerPicker } from "./remote-library-panel.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/** The Add files choice. A page that does more than take files passes its own server view as `children`. */
const ServerFilesDialog = ({
  chooseFromDevice,
  children,
  close,
  picker,
}: {
  chooseFromDevice: () => void;
  children?: ReactNode;
  close: () => void;
  picker: ServerPicker;
}) => {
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
