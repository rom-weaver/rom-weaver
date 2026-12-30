import { ChevronLeft, MonitorSmartphone, RefreshCw, Server, Settings } from "lucide-react";
import { Fragment } from "react";
import type { ServerPicker } from "./components/ds/server-files-context.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const parentPath = (path: string) => path.replace(/[^/]+\/$/, "");
const segmentsOf = (path: string) => path.split("/").filter(Boolean);
/** Where the browser is, without the scheme. */
const location = (rootUrl: string, path: string) =>
  `${rootUrl.replace(/^[a-z]+:\/\//i, "").replace(/\/$/, "")}/${path}`;

type BarProps = {
  busy: boolean;
  /** The open folder, or null before the server has been contacted. */
  path: string | null;
  onOpen: (path: string) => void;
};

const refreshFolder = ({ path, onOpen }: BarProps) => (path === null ? null : () => onOpen(path));

/** Reads the open folder again, or every folder while a search shows. */
const RefreshButton = ({ busy, onRefresh }: { busy: boolean; onRefresh: (() => void) | null }) => {
  const localizer = useUiLocalizer();
  return onRefresh ? (
    <button
      aria-label={localizer.message("ui.remoteLibrary.refresh")}
      className="rfb-tool"
      disabled={busy}
      type="button"
      onClick={onRefresh}
    >
      <RefreshCw aria-hidden="true" />
    </button>
  ) : null;
};

/** The narrow screen's bar: up, the folder's name and address, refresh and change server. */
const CompactBar = ({
  headingId,
  onChangeServer,
  onRefresh,
  rootUrl,
  ...bar
}: BarProps & {
  headingId: string;
  onChangeServer: () => void;
  /** Takes the place of reading the folder again. */
  onRefresh?: () => void;
  rootUrl: string;
}) => {
  const localizer = useUiLocalizer();
  const { busy, onOpen, path } = bar;
  return (
    <div className="rfb-bar">
      {path ? (
        <button
          aria-label={localizer.message("ui.remoteLibrary.up")}
          className="rfb-tool"
          disabled={busy}
          type="button"
          onClick={() => onOpen(parentPath(path))}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : (
        <span className="rfb-lead">
          <Server aria-hidden="true" />
        </span>
      )}
      <div className="rfb-where">
        <h3 id={headingId}>{segmentsOf(path ?? "").at(-1) ?? localizer.message("ui.remoteLibrary.title")}</h3>
        <p className="mono">{location(rootUrl, path ?? "")}</p>
      </div>
      <RefreshButton busy={busy} onRefresh={onRefresh ?? refreshFolder(bar)} />
      <button
        aria-label={localizer.message("ui.remoteLibrary.edit")}
        className="rfb-tool"
        title={localizer.message("ui.remoteLibrary.edit")}
        type="button"
        onClick={onChangeServer}
      >
        <Settings aria-hidden="true" />
      </button>
    </div>
  );
};

/** The wide dialog's bar: a path whose folders can each be opened again. */
const Breadcrumbs = (bar: BarProps) => {
  const localizer = useUiLocalizer();
  const { busy, onOpen, path } = bar;
  const segments = segmentsOf(path ?? "");
  const names = [localizer.message("ui.remoteLibrary.title"), ...segments];
  return (
    <div className="rfb-bar">
      <div className="rfb-crumbs">
        {names.map((name, depth) => {
          const target = depth ? `${segments.slice(0, depth).join("/")}/` : "";
          return (
            <Fragment key={target}>
              {depth ? <span aria-hidden="true">/</span> : null}
              {depth === segments.length ? (
                <strong aria-current="page">{name}</strong>
              ) : (
                <button disabled={busy} type="button" onClick={() => onOpen(target)}>
                  {name}
                </button>
              )}
            </Fragment>
          );
        })}
      </div>
      <RefreshButton busy={busy} onRefresh={refreshFolder(bar)} />
    </div>
  );
};

/** The wide dialog's places to add from. */
const Sidebar = ({
  onChangeServer,
  onChooseFromDevice,
  onOpenRoot,
  rootUrl,
}: {
  onChangeServer: () => void;
  onChooseFromDevice: () => void;
  onOpenRoot: () => void;
  rootUrl: string;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="rfb-side">
      <button
        aria-label={localizer.message("ui.remoteLibrary.fromDevice")}
        className="rfb-place"
        type="button"
        onClick={onChooseFromDevice}
      >
        <MonitorSmartphone aria-hidden="true" />
        <span>{localizer.message("ui.remoteLibrary.thisDevice")}</span>
      </button>
      <button aria-current="true" className="rfb-place" type="button" onClick={onOpenRoot}>
        <Server aria-hidden="true" />
        <span>
          {localizer.message("ui.remoteLibrary.title")}
          <small className="mono">{location(rootUrl, "")}</small>
        </span>
      </button>
      <button className="rfb-place rfb-change" type="button" onClick={onChangeServer}>
        <Settings aria-hidden="true" />
        <span>{localizer.message("ui.remoteLibrary.edit")}</span>
      </button>
    </div>
  );
};

/** The wide dialog's Cancel, plus Add for a page that takes several files. */
const Footer = ({
  busy,
  count,
  onAdd,
  onCancel,
  picker,
}: {
  busy: boolean;
  count: number;
  onAdd: () => void;
  onCancel: () => void;
  picker?: ServerPicker;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="rfb-foot">
      <span aria-live="polite" className="rfb-count">
        {picker?.multiple ? localizer.message("ui.remoteLibrary.selectedCount", { count }) : null}
      </span>
      <button className="btn ghost" type="button" onClick={onCancel}>
        {localizer.message("ui.common.cancel")}
      </button>
      {picker?.multiple ? (
        <button className="btn primary" disabled={busy || !count} type="button" onClick={onAdd}>
          {count ? localizer.message("ui.select.addFiles", { count }) : localizer.message("ui.drop.addFiles")}
        </button>
      ) : null}
    </div>
  );
};

export { Breadcrumbs, CompactBar, Footer, RefreshButton, Sidebar };
