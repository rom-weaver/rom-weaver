import { type MouseEvent, type ReactNode, type RefObject, useContext, useState } from "react";
import { flushSync } from "react-dom";
import { type ServerPicker, ServerFilesContext } from "./components/ds/server-files-context.tsx";

/**
 * Turns an add-files input into a choice between the visitor's server and this device once a
 * server is set up. Without one, the file picker opens as before.
 * `onClick` goes on the file input, and `dialog` anywhere in the same component.
 */
const useServerAddFiles = (
  inputRef: RefObject<HTMLInputElement | null>,
  picker: ServerPicker,
  renderServerFiles?: (close: () => void) => ReactNode,
) => {
  const serverFiles = useContext(ServerFilesContext);
  const [open, setOpen] = useState(false);
  const [fromDevice, setFromDevice] = useState(false);

  const onClick = (event: MouseEvent<HTMLInputElement>) => {
    if (fromDevice || !serverFiles?.hasServer()) return;
    event.preventDefault();
    setOpen(true);
  };
  const close = () => setOpen(false);
  const chooseFromDevice = () => {
    // Both renders land inside this tap, which the file picker requires.
    flushSync(() => {
      setOpen(false);
      setFromDevice(true);
    });
    inputRef.current?.click();
    setFromDevice(false);
  };
  const dialog =
    open && serverFiles ? (
      <serverFiles.Dialog chooseFromDevice={chooseFromDevice} close={close} picker={picker}>
        {renderServerFiles?.(close)}
      </serverFiles.Dialog>
    ) : null;

  return { dialog, onClick };
};

export { useServerAddFiles };
