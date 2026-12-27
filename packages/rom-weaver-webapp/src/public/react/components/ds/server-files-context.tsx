import { type ComponentType, createContext, type ReactNode } from "react";

/** Hands files to a page, as the device file picker would. */
type ServerPicker = {
  /** The page's file input `accept`, which limits the files listed. */
  accept?: string;
  multiple: boolean;
  onPick: (files: File[]) => void;
};

type ServerFilesDialogProps = {
  chooseFromDevice: () => void;
  /** Replaces the file list, for a page that does more than take files. */
  children?: ReactNode;
  close: () => void;
  picker: ServerPicker;
};

/**
 * The visitor's server, as Add files offers it. The app shell provides it, so the drop
 * zone itself reads no storage.
 */
type ServerFiles = {
  Dialog: ComponentType<ServerFilesDialogProps>;
  hasServer: () => boolean;
};

const ServerFilesContext = createContext<ServerFiles | null>(null);

export { type ServerFiles, ServerFilesContext, type ServerFilesDialogProps, type ServerPicker };
