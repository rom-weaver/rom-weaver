/** Opens the dialog about a server file once one is chosen, wherever that was. */

import { type ComponentProps, useSyncExternalStore } from "react";
import { clearRemoteChoice, readRemoteChoice, subscribeRemoteChoice } from "../../lib/remote/remote-play-request.ts";
import { createLazySource, LazyDialog } from "./lazy-part.tsx";
import type { RemoteFileDialog } from "./remote-file-dialog.tsx";

type RemoteFileHostProps = Omit<ComponentProps<typeof RemoteFileDialog>, "entry" | "onClose"> & {
  onReload: () => void;
};

/** Loaded when a visitor first chooses a file on their server. */
const loadRemoteFileDialog = () =>
  import("./remote-file-dialog.tsx").then((module) => ({ default: module.RemoteFileDialog }));
const REMOTE_FILE_DIALOG = createLazySource(loadRemoteFileDialog);

const RemoteFileHost = ({ onReload, ...props }: RemoteFileHostProps) => {
  const entry = useSyncExternalStore(subscribeRemoteChoice, readRemoteChoice, readRemoteChoice);
  return entry ? (
    <LazyDialog area="remote-file" onClose={clearRemoteChoice} onReload={onReload} source={REMOTE_FILE_DIALOG}>
      {(Dialog) => <Dialog {...props} key={entry.url} entry={entry} onClose={clearRemoteChoice} />}
    </LazyDialog>
  ) : null;
};

export { RemoteFileHost };
