/** The server files named after the game Identify found, each with a button that plays it. */

import { Play, Server } from "lucide-react";
import { useId, useSyncExternalStore } from "react";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import {
  cancelRemoteIndexScan,
  readRemoteIndex,
  scanRemoteIndex,
  subscribeRemoteIndex,
  type RemoteIndex,
} from "../../lib/remote/remote-index.ts";
import { readRemoteServer, readRemoteServerRevision, subscribeRemoteServer } from "../../lib/remote/remote-server.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { useDescribeRemoteError, useKeptRemoteFiles } from "./remote-download.tsx";
import { discOf, folderOf, matchRemoteGame } from "./remote-search.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { RomLookupResult } from "./use-rom-lookup.ts";

/** The game's releases: the one found, its other names, and its other discs. */
const gameOf = ({ discs, identification }: RomLookupResult) => {
  const [match] = identification.matches;
  if (!match) return undefined;
  const releases = [match.name, ...(match.alternateNames ?? []), ...(discs ?? []).map((disc) => disc.match.name)];
  return { platform: match.platform, releases, title: match.name };
};

const FileRows = ({ files, onPlay }: { files: RemoteEntry[]; onPlay: (entry: RemoteEntry) => void }) => {
  const localizer = useUiLocalizer();
  const keptGameId = useKeptRemoteFiles();
  return (
    <ul className="rfb-list">
      {files.map((file) => {
        const disc = discOf(file);
        return (
          <li className="rfb-row is-static" key={file.path}>
            {disc ? <span className="rfb-disc">{localizer.message("ui.identify.disc", { disc })}</span> : null}
            <span className="rfb-name">
              {file.name}
              <span className="rfb-folder mono">
                {[folderOf(file), file.size === null ? "" : formatByteSize(file.size)].filter(Boolean).join(" · ")}
              </span>
              {keptGameId(file) ? (
                <span className="rfb-kept">{localizer.message("ui.remoteLibrary.onDevice")}</span>
              ) : null}
            </span>
            <button
              aria-label={localizer.message("ui.remoteLibrary.playNamed", { fileName: file.name })}
              className="btn primary slim"
              type="button"
              onClick={() => onPlay(file)}
            >
              <Play aria-hidden="true" />
              {localizer.message("ui.identify.play")}
            </button>
          </li>
        );
      })}
    </ul>
  );
};

/** The read in progress, the button that starts one, or the files it found. */
const GameFilesBody = ({
  files,
  index,
  onPlay,
}: {
  files: RemoteEntry[];
  index: RemoteIndex;
  onPlay: (entry: RemoteEntry) => void;
}) => {
  const localizer = useUiLocalizer();
  const describeError = useDescribeRemoteError();
  const read = () => void scanRemoteIndex();
  if (index.status === "scanning") {
    return (
      <div className="rfb-status" role="status">
        <span>{localizer.message("ui.remoteLibrary.readingCount", index.progress)}</span>
        <button className="btn slim ghost" type="button" onClick={cancelRemoteIndexScan}>
          {localizer.message("ui.remoteLibrary.cancel")}
        </button>
      </div>
    );
  }
  if (index.files === null) {
    return (
      <div className="rfb-empty">
        {index.status === "error" ? <p role="status">{describeError(index.error)}</p> : null}
        <button className="btn ghost" type="button" onClick={read}>
          {localizer.message("ui.identify.serverSearch")}
        </button>
      </div>
    );
  }
  return (
    <>
      {files.length ? (
        <>
          <FileRows files={files} onPlay={onPlay} />
          <p className="rfb-note">{localizer.message("ui.identify.serverNote")}</p>
        </>
      ) : (
        <p className="rfb-note" role="status">
          {localizer.message("ui.identify.serverNone")}
        </p>
      )}
      <button className="btn slim ghost rfb-reread" type="button" onClick={read}>
        {localizer.message("ui.remoteLibrary.readAgain")}
      </button>
    </>
  );
};

/** Shows nothing until a server is set up. */
const RemoteGameFiles = ({ lookup, onPlay }: { lookup: RomLookupResult; onPlay: (entry: RemoteEntry) => void }) => {
  const localizer = useUiLocalizer();
  useSyncExternalStore(subscribeRemoteServer, readRemoteServerRevision, readRemoteServerRevision);
  const index = useSyncExternalStore(subscribeRemoteIndex, readRemoteIndex, readRemoteIndex);
  const headingId = useId();
  const game = gameOf(lookup);
  if (!(game && readRemoteServer())) return null;
  const files = index.files ? matchRemoteGame(index.files, game) : [];
  // A system the player has no core for is left out unless a file of its own name kind turns up.
  if (!(files.length || getEmulatorJsCore(game.platform))) return null;

  return (
    <section aria-labelledby={headingId} className="rfb rfb-game">
      <div className="rfb-bar">
        <span className="rfb-lead">
          <Server aria-hidden="true" />
        </span>
        <div className="rfb-where">
          <h3 id={headingId}>{localizer.message("ui.identify.serverTitle")}</h3>
        </div>
      </div>
      <GameFilesBody files={files} index={index} onPlay={onPlay} />
    </section>
  );
};

export { RemoteGameFiles };
