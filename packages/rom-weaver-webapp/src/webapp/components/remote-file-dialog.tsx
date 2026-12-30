/** Asks what to do with a server file, by name, offering a dropped file's choices, then downloads it once chosen. */

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { requestRemotePlay } from "../../lib/remote/remote-play-request.ts";
import { readRemotePassword, readRemoteServer } from "../../lib/remote/remote-server.ts";
import { Modal } from "../../public/react/components/ds/modal.tsx";
import { prepareEmulatorAudioContext } from "../../public/react/emulator-audio-context.ts";
import { isWeaveFileName } from "../../public/react/file-classification.ts";
import { RemoteStatus, useRemoteRequests } from "../../public/react/remote-download.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { WebappView } from "../webapp-state-types.ts";
import { DropRouteDialog } from "./drop-route-dialog.tsx";

type RemoteFileDialogProps = {
  entry: RemoteEntry;
  /** The page the file was chosen on. */
  from: WebappView;
  iconFor?: (view: WebappView) => ReactNode;
  labelFor: (view: WebappView, localizer: ReturnType<typeof useUiLocalizer>) => string;
  onClose: () => void;
  /** Hands the downloaded file to the page chosen for it. */
  onOpenFiles: (view: WebappView, files: File[]) => void;
  onSelectTab: (view: WebappView) => void;
};

/** The download for a page other than the Emulator's, which shows its own. */
const RemoteFileDownload = ({
  entry,
  onClose,
  onFile,
}: {
  entry: RemoteEntry;
  onClose: () => void;
  onFile: (file: File) => void;
}) => {
  const localizer = useUiLocalizer();
  const { clearDownload, download, error, fetchEntry, run } = useRemoteRequests("remote-choice");
  const startRef = useRef<() => void>(() => undefined);
  startRef.current = () => {
    const server = readRemoteServer();
    if (!server) {
      onClose();
      return;
    }
    void run(async (signal) => {
      const source = await fetchEntry({ password: readRemotePassword(), server }, entry, signal);
      if (signal.aborted) {
        await source.cleanup().catch(() => undefined);
        return;
      }
      clearDownload();
      // The page holds the file; the next start of the app removes the download.
      onFile(source.file);
    });
  };
  useEffect(() => startRef.current(), []);

  return (
    <Modal onClose={onClose} open title={entry.name} variant="select-modal">
      <div className="rfb">
        {download || error ? (
          <RemoteStatus download={download} error={error} onCancel={onClose} />
        ) : (
          <p className="rfb-note" role="status">
            {localizer.message("ui.player.loading")}
          </p>
        )}
      </div>
    </Modal>
  );
};

const RemoteFileDialog = ({
  entry,
  from,
  iconFor,
  labelFor,
  onClose,
  onOpenFiles,
  onSelectTab,
}: RemoteFileDialogProps) => {
  const [chosen, setChosen] = useState<WebappView>();
  // Stands for the file in the question, which goes by names alone.
  const [placeholder] = useState(() => new File([], entry.name));

  if (chosen) {
    return (
      <RemoteFileDownload
        entry={entry}
        onClose={onClose}
        onFile={(file) => {
          onClose();
          onOpenFiles(chosen, [file]);
        }}
      />
    );
  }
  return (
    <DropRouteDialog
      iconFor={iconFor}
      labelFor={labelFor}
      onCancel={onClose}
      onDeliver={(view) => {
        // Unlock audio on this click, since the game starts after the download.
        if (view === "test") prepareEmulatorAudioContext();
        // A weave builds in Apply before it plays, so treat it like any other file.
        if (view !== "test" || isWeaveFileName(entry.name)) {
          setChosen(view);
          return;
        }
        onClose();
        requestRemotePlay(entry);
        if (from !== "test") onSelectTab("test");
      }}
      request={{ chooseDestination: true, files: [placeholder], from, id: 0, serverFile: true }}
    />
  );
};

export { RemoteFileDialog };
