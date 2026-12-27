import { readRemoteServer } from "../../lib/remote/remote-server.ts";
import { createLazySource, LazyDialog } from "../../webapp/components/lazy-part.tsx";
import type { ServerFiles, ServerFilesDialogProps } from "./components/ds/server-files-context.tsx";

/** Loaded when a visitor with a server first opens Add files. */
const SERVER_FILES_DIALOG = createLazySource(() => import("./remote-add-files.tsx"));

const ServerFilesLazyDialog = (props: ServerFilesDialogProps) => (
  <LazyDialog
    area="server-files"
    onClose={props.close}
    onReload={() => window.location.reload()}
    source={SERVER_FILES_DIALOG}
  >
    {(Dialog) => <Dialog {...props} />}
  </LazyDialog>
);

const SERVER_FILES: ServerFiles = { Dialog: ServerFilesLazyDialog, hasServer: () => readRemoteServer() !== null };

export { SERVER_FILES };
