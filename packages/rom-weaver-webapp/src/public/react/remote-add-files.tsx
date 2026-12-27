import { type MouseEvent, useState } from "react";
import { flushSync } from "react-dom";
import { readRemoteServer } from "../../lib/remote/remote-server.ts";
import { Modal } from "./components/ds/modal.tsx";
import { RemoteLibraryPanel, type RemoteLibraryProps } from "./remote-library-panel.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/**
 * Turns Add files into a choice between the visitor's server and this device once a
 * server is set up. Without one, the file picker opens as before.
 */
const useServerAddFiles = (inputId: string) => {
  const [open, setOpen] = useState(false);
  const [fromDevice, setFromDevice] = useState(false);

  /** The file input's click handler. */
  const onBrowseStart = (event: MouseEvent<HTMLInputElement>) => {
    if (fromDevice || !readRemoteServer()) return;
    event.preventDefault();
    setOpen(true);
  };
  const chooseFromDevice = () => {
    // Both renders land inside this tap, which the file picker requires.
    flushSync(() => {
      setOpen(false);
      setFromDevice(true);
    });
    document.getElementById(inputId)?.click();
    setFromDevice(false);
  };

  return { chooseFromDevice, close: () => setOpen(false), onBrowseStart, open };
};

const AddFilesDialog = ({
  chooseFromDevice,
  close,
  disabled,
  onPlay,
  onPlayStart,
  open,
}: Pick<RemoteLibraryProps, "disabled" | "onPlay" | "onPlayStart"> & {
  chooseFromDevice: () => void;
  close: () => void;
  open: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <Modal onClose={close} open={open} title={localizer.message("ui.drop.addFiles")}>
      <button className="btn primary" type="button" onClick={chooseFromDevice}>
        {localizer.message("ui.remoteLibrary.fromDevice")}
      </button>
      <RemoteLibraryPanel
        browseOnOpen
        disabled={disabled}
        onOpenSettings={close}
        onPlay={(source) => {
          close();
          return onPlay(source);
        }}
        onPlayStart={onPlayStart}
      />
    </Modal>
  );
};

export { AddFilesDialog, useServerAddFiles };
