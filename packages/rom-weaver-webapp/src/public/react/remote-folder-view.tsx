import { Check, ChevronRight, File, Folder, FolderOpen, Play, Plus } from "lucide-react";
import { useId } from "react";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { ServerPicker } from "./components/ds/server-files-context.tsx";
import { isArchiveFileName, isRomFileName } from "./file-classification.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** These name other files, which a single download does not bring along. */
const NEEDS_COMPANION_FILES = /\.(cue|gdi|m3u)$/i;

const isPlayableFileName = (name: string) =>
  !NEEDS_COMPANION_FILES.test(name) && (isRomFileName(name) || (isArchiveFileName(name) && !/\.rar$/i.test(name)));

const matchesAccept = (name: string, accept = "") => {
  const extensions = accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.startsWith("."));
  return !extensions.length || extensions.some((extension) => name.toLowerCase().endsWith(extension));
};

type Listing = { path: string; entries: RemoteEntry[] };

type FolderActions = {
  busy: boolean;
  disabled: boolean;
  picker?: ServerPicker;
  /** Paths ticked to be added together. */
  selected: ReadonlySet<string>;
  onOpen: (path: string) => void;
  onToggle: (path: string) => void;
  onUse: (entries: RemoteEntry[]) => void;
};

/** The whole row opens a folder, ticks a file, or adds or plays it. */
const RemoteEntryRow = ({
  busy,
  disabled,
  entry,
  onOpen,
  onToggle,
  onUse,
  picker,
  selected,
}: FolderActions & { entry: RemoteEntry }) => {
  const localizer = useUiLocalizer();
  const sizeId = useId();
  const fileName = entry.name;
  if (entry.kind === "folder") {
    return (
      <button
        aria-label={localizer.message("ui.remoteLibrary.openNamed", { fileName })}
        className="rfb-row is-folder"
        disabled={busy}
        type="button"
        onClick={() => onOpen(entry.path)}
      >
        <Folder aria-hidden="true" />
        <span className="rfb-name">{fileName}</span>
        <ChevronRight aria-hidden="true" />
      </button>
    );
  }
  const multiple = !!picker?.multiple;
  const ticked = multiple && selected.has(entry.path);
  const singleAction = picker ? "ui.remoteLibrary.pickNamed" : "ui.remoteLibrary.playNamed";
  const SingleIcon = picker ? Plus : Play;
  return (
    <button
      aria-describedby={entry.size === null ? undefined : sizeId}
      aria-label={localizer.message(multiple ? "ui.remoteLibrary.selectNamed" : singleAction, { fileName })}
      aria-pressed={multiple ? ticked : undefined}
      className="rfb-row"
      disabled={busy || (!multiple && disabled)}
      type="button"
      onClick={() => (multiple ? onToggle(entry.path) : onUse([entry]))}
    >
      <File aria-hidden="true" />
      <span className="rfb-name">{fileName}</span>
      {entry.size === null ? null : (
        <span className="rfb-size mono" id={sizeId}>
          {formatByteSize(entry.size)}
        </span>
      )}
      {multiple ? (
        <span aria-hidden="true" className="rfb-check">
          {ticked ? <Check /> : null}
        </span>
      ) : (
        <SingleIcon aria-hidden="true" />
      )}
    </button>
  );
};

/** The open folder, or the row that first contacts a saved server. */
const RemoteFolder = ({ listing, ...actions }: FolderActions & { listing: Listing | null }) => {
  const localizer = useUiLocalizer();
  const { busy, onOpen, onUse, picker, selected } = actions;
  // The server is contacted only on request, never just by opening the page.
  if (!listing) {
    return busy ? (
      <p className="rfb-note" role="status">
        {localizer.message("ui.player.loading")}
      </p>
    ) : (
      <button className="rfb-row is-folder" type="button" onClick={() => onOpen("")}>
        <FolderOpen aria-hidden="true" />
        <span className="rfb-name">{localizer.message("ui.remoteLibrary.browse")}</span>
        <ChevronRight aria-hidden="true" />
      </button>
    );
  }
  const listed = picker ? (name: string) => matchesAccept(name, picker.accept) : isPlayableFileName;
  const entries = listing.entries.filter((entry) => entry.kind === "folder" || listed(entry.name));
  const ticked = entries.filter((entry) => selected.has(entry.path));
  return (
    <>
      {entries.length ? (
        <ul className="rfb-list">
          {entries.map((entry) => (
            <li key={entry.path}>
              <RemoteEntryRow {...actions} entry={entry} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rfb-note">
          {localizer.message(picker ? "ui.remoteLibrary.emptyFiles" : "ui.remoteLibrary.empty")}
        </p>
      )}
      {ticked.length ? (
        <div className="rfb-foot">
          <button className="btn primary" disabled={busy} type="button" onClick={() => onUse(ticked)}>
            {localizer.message("ui.select.addFiles", { count: ticked.length })}
          </button>
        </div>
      ) : null}
    </>
  );
};

export { type Listing, RemoteFolder };
