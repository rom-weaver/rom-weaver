import { createContext } from "react";

/** Set inside the wide Add files dialog, whose sidebar and footer the browser then draws. */
type RemoteDialog = {
  cancel: () => void;
  chooseFromDevice: () => void;
};

const RemoteDialogContext = createContext<RemoteDialog | null>(null);

export { RemoteDialogContext };
