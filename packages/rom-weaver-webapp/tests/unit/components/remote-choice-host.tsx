/** Shows the dialog for a chosen server file, as the app shell does. */
import { useSyncExternalStore } from "react";
import {
  clearRemoteChoice,
  readRemoteChoice,
  subscribeRemoteChoice,
} from "../../../src/lib/remote/remote-play-request.ts";
import { RemoteFileDialog } from "../../../src/webapp/components/remote-file-dialog.tsx";
import type { WebappView } from "../../../src/webapp/webapp-state-types.ts";

const RemoteChoiceHost = ({
  from = "test",
  onOpenFiles = () => undefined,
  onSelectTab = () => undefined,
}: {
  from?: WebappView;
  onOpenFiles?: (view: WebappView, files: File[]) => void;
  onSelectTab?: (view: WebappView) => void;
}) => {
  const entry = useSyncExternalStore(subscribeRemoteChoice, readRemoteChoice, readRemoteChoice);
  return entry ? (
    <RemoteFileDialog
      entry={entry}
      from={from}
      labelFor={(view) => (view === "patcher" ? "Apply Patches" : view)}
      onClose={clearRemoteChoice}
      onOpenFiles={onOpenFiles}
      onSelectTab={onSelectTab}
    />
  ) : null;
};

export { RemoteChoiceHost };
