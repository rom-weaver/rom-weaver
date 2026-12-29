import { Check, ChevronRight, File, Folder, FolderOpen, Inbox, Plus } from "lucide-react";
import { useId } from "react";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { ServerPicker } from "./components/ds/server-files-context.tsx";
import { isServerFileName } from "./remote-search.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const matchesAccept = (name: string, accept = "") => {
  const extensions = accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.startsWith("."));
  return !extensions.length || extensions.some((extension) => name.toLowerCase().endsWith(extension));
};

type Listing = { path: string; entries: RemoteEntry[] };

/** Whether this page can add or open a file. */
const fileListed = (picker?: ServerPicker) =>
  picker ? (name: string) => matchesAccept(name, picker.accept) : isServerFileName;

/** Every folder, and the files this page can add or open. */
const listedEntries = (listing: Listing | null, picker?: ServerPicker) => {
  const listed = fileListed(picker);
  return listing?.entries.filter((entry) => entry.kind === "folder" || listed(entry.name)) ?? [];
};

type FolderActions = {
  busy: boolean;
  disabled: boolean;
  picker?: ServerPicker;
  /** The files ticked to be added together, by path. */
  selected: ReadonlyMap<string, RemoteEntry>;
  /** Whether a kept ROM already holds a file. */
  isKept: (entry: RemoteEntry) => boolean;
  /** Adds the columns a wide screen has room for. */
  wide: boolean;
  onOpen: (path: string) => void;
  onToggle: (entry: RemoteEntry) => void;
  onUse: (entries: RemoteEntry[]) => void;
};

const ModifiedDate = ({ modifiedAt }: { modifiedAt: number | null }) => {
  const localizer = useUiLocalizer();
  return (
    <span className="rfb-date">
      {modifiedAt === null
        ? "—"
        : new Intl.DateTimeFormat(localizer.locale, { dateStyle: "medium" }).format(modifiedAt)}
    </span>
  );
};

const FolderRow = ({ busy, entry, onOpen, wide }: FolderActions & { entry: RemoteEntry }) => {
  const localizer = useUiLocalizer();
  return (
    <button
      aria-label={localizer.message("ui.remoteLibrary.openNamed", { fileName: entry.name })}
      className="rfb-row is-folder"
      disabled={busy}
      type="button"
      onClick={() => onOpen(entry.path)}
    >
      <Folder aria-hidden="true" />
      <span className="rfb-name">{entry.name}</span>
      {wide ? <ModifiedDate modifiedAt={entry.modifiedAt} /> : null}
      {wide ? <span className="rfb-size" /> : <ChevronRight aria-hidden="true" />}
    </button>
  );
};

/** A tick where a page takes several files, else what one tap does. */
const RowAction = ({ picker, ticked }: { picker?: ServerPicker; ticked: boolean }) => {
  if (picker?.multiple) {
    return (
      <span aria-hidden="true" className="rfb-check">
        {ticked ? <Check /> : null}
      </span>
    );
  }
  const Icon = picker ? Plus : ChevronRight;
  return <Icon aria-hidden="true" />;
};

/** The label says what tapping a file does. */
const fileActionLabel = (picker?: ServerPicker) => {
  if (picker?.multiple) return "ui.remoteLibrary.selectNamed";
  return picker ? "ui.remoteLibrary.pickNamed" : "ui.remoteLibrary.openNamed";
};

/** A file's folder in search results, else its date where there is room, and its size. */
const RowDetails = ({
  entry,
  folder,
  id,
  wide,
}: {
  entry: RemoteEntry;
  folder?: string;
  id: string;
  wide: boolean;
}) => {
  const date = wide ? <ModifiedDate modifiedAt={entry.modifiedAt} /> : null;
  return (
    <span className="rfb-details" id={id}>
      {folder === undefined ? date : <span className="rfb-folder mono">{folder || "/"}</span>}
      <span className="rfb-size mono">{entry.size === null ? "" : formatByteSize(entry.size)}</span>
    </span>
  );
};

/** The whole row ticks a file, adds it, or asks what to do with it. */
const FileRow = ({
  busy,
  disabled,
  entry,
  folder,
  isKept,
  onToggle,
  onUse,
  picker,
  selected,
  wide,
}: FolderActions & {
  entry: RemoteEntry;
  /** Shown in place of the date in search results, which come from every folder. */
  folder?: string;
}) => {
  const localizer = useUiLocalizer();
  const detailsId = useId();
  const multiple = !!picker?.multiple;
  const ticked = multiple && selected.has(entry.path);
  const action = <RowAction picker={picker} ticked={ticked} />;
  return (
    <button
      aria-describedby={detailsId}
      aria-label={localizer.message(fileActionLabel(picker), { fileName: entry.name })}
      aria-pressed={multiple ? ticked : undefined}
      className={folder === undefined ? "rfb-row" : "rfb-row is-found"}
      disabled={busy || (!multiple && disabled)}
      type="button"
      onClick={() => (multiple ? onToggle(entry) : onUse([entry]))}
    >
      {wide ? action : <File aria-hidden="true" />}
      <span className="rfb-name">
        {entry.name}
        {isKept(entry) ? <span className="rfb-kept">{localizer.message("ui.remoteLibrary.onDevice")}</span> : null}
      </span>
      <RowDetails entry={entry} folder={folder} id={detailsId} wide={wide} />
      {wide ? null : action}
    </button>
  );
};

const EmptyFolder = ({ busy, path, picker, onOpen }: FolderActions & { path: string }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="rfb-empty">
      <Inbox aria-hidden="true" />
      <h4>{localizer.message(picker ? "ui.remoteLibrary.emptyTitle" : "ui.remoteLibrary.emptyPlayTitle")}</h4>
      <p>{localizer.message(picker ? "ui.remoteLibrary.emptyFiles" : "ui.remoteLibrary.empty")}</p>
      {path ? (
        <button className="btn ghost" disabled={busy} type="button" onClick={() => onOpen("")}>
          {localizer.message("ui.remoteLibrary.backToRoot")}
        </button>
      ) : null}
    </div>
  );
};

/** The open folder, or the row that first contacts a saved server. */
const RemoteFolder = ({
  entries,
  listing,
  ...actions
}: FolderActions & { entries: RemoteEntry[]; listing: Listing | null }) => {
  const localizer = useUiLocalizer();
  const { busy, onOpen, wide } = actions;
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
  return (
    <>
      {wide ? (
        <div aria-hidden="true" className="rfb-columns">
          <span />
          <span>{localizer.message("ui.remoteLibrary.columnName")}</span>
          <span>{localizer.message("ui.remoteLibrary.columnModified")}</span>
          <span className="rfb-size">{localizer.message("ui.remoteLibrary.columnSize")}</span>
        </div>
      ) : null}
      {entries.length ? (
        <ul className="rfb-list">
          {entries.map((entry) => (
            <li key={entry.path}>
              {entry.kind === "folder" ? (
                <FolderRow {...actions} entry={entry} />
              ) : (
                <FileRow {...actions} entry={entry} />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyFolder {...actions} path={listing.path} />
      )}
    </>
  );
};

export { type FolderActions, type Listing, FileRow, fileListed, listedEntries, RemoteFolder };
