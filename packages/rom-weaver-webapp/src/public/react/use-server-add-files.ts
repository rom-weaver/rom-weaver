import { type MouseEvent, type RefObject, useState } from "react";
import { flushSync } from "react-dom";
import { readRemoteServer } from "../../lib/remote/remote-server.ts";

/**
 * Turns Add files into a choice between the visitor's server and this device once a
 * server is set up. Without one, the file picker opens as before.
 */
const useServerAddFiles = (inputRef: RefObject<HTMLInputElement | null>) => {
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
    inputRef.current?.click();
    setFromDevice(false);
  };

  return { chooseFromDevice, close: () => setOpen(false), onBrowseStart, open };
};

export { useServerAddFiles };
