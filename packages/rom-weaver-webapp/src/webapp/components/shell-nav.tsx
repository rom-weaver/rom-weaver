import { TextSearch, X } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useEffect } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { WORKFLOW_ENTRY_ROUTES } from "../workflow-seo.mjs";
import { join } from "./shell-common.tsx";

/**
 * One entry of the primary nav. Every workflow is named and reachable in both
 * layouts: `group` files it under a heading that carries the noun, so the entry
 * itself only needs the verb. `dock: true` also gives it one of the phone
 * dock's four workflow slots; everything else reaches the phone through Menu.
 * An `alpha` entry stays behind the alpha-tools setting and shows a chip while it
 * is on. A `beta` entry is generally available and only shows the chip.
 */
type WorkflowTab = {
  alpha?: boolean;
  beta?: boolean;
  dock?: boolean;
  group: NavGroup;
  href: string;
  icon: ReactNode;
  id: string;
  /** Full name: Find, the document title, and the page heading use it. */
  label: string;
  /** The label's catalog entry; the English `label` stands in without one. */
  labelId?: MessageId;
  /** Place among its group's rows. Without it the rows keep the list's order. */
  menuOrder?: number;
  /** Short name for the nav, where the group heading already carries the noun. */
  railLabel?: string;
  railLabelId?: MessageId;
};
type NavGroup = "cheats" | "files" | "patches" | "project" | "roms";

const NAV_GROUP_TITLES: Record<NavGroup, MessageId> = {
  cheats: "ui.nav.groupCheats",
  files: "ui.nav.groupFiles",
  patches: "ui.nav.groupPatches",
  project: "ui.tools.project",
  roms: "ui.nav.groupRoms",
};

/** A page that opens a workflow view at its own URL. Its nav row is a plain link. */
type WorkflowEntryLink = Pick<WorkflowTab, "href" | "icon" | "label" | "labelId"> & {
  /** The tab whose row this one follows. Without it the row sits under Cheats. */
  after?: string;
  id: keyof typeof WORKFLOW_ENTRY_ROUTES;
};

/** One rendered nav row, shared by the desktop sidebar and the phone menu. */
type NavEntry = {
  alpha?: boolean;
  beta?: boolean;
  className?: string;
  /** `true` marks the page itself; `"location"` marks the section the page belongs to. */
  current?: boolean | "location";
  /** Opens in a new tab: the row keeps its href and takes the external guard. */
  external?: boolean;
  href?: string;
  icon: ReactNode;
  id: string;
  label: string;
  /** Runs instead of following the href, for a row that routes or opens a dialog. */
  onSelect?: () => void;
  /** Runs before an external row opens, for the running-job guard. */
  onExternalClick?: (event: React.MouseEvent) => void;
  /** Extra accessible name where the visible label is deliberately short. */
  title?: string;
  /** The phone Menu's label, where the full one would wrap its tile; the full one stays the name. */
  shortLabel?: string;
  /** Decoration rendered after the label. */
  trailing?: ReactNode;
};
type NavSectionData = { entries: NavEntry[]; id: string; title: string; content?: ReactNode };

/** The same tabs or entry links with their names in the reader's language. */
const localizeNavLabels = <Item extends Pick<WorkflowTab, "label" | "labelId" | "railLabel" | "railLabelId">>(
  items: readonly Item[],
  localizer: Localizer,
): Item[] =>
  items.map((item) => ({
    ...item,
    label: item.labelId ? localizer.message(item.labelId) : item.label,
    railLabel: item.railLabelId ? localizer.message(item.railLabelId) : item.railLabel,
  }));

/**
 * The full name, when it is safe to use as the accessible name of a row that
 * shows the short one. WCAG 2.5.3 (Label in Name) requires the accessible name
 * to contain the visible text, so a speech user saying what they can read
 * actually activates the row. A short label that is not contained in the full
 * name keeps its visible label as the accessible name instead.
 */
const fullNameFor = (tab: WorkflowTab) => {
  if (!tab.railLabel) return undefined;
  return tab.label.toLowerCase().includes(tab.railLabel.toLowerCase()) ? tab.label : undefined;
};

const ariaCurrentFor = (current: NavEntry["current"]) => (current === true ? "page" : current || undefined);

const activateOnClick = (event: React.MouseEvent, run: () => void) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  run();
};

/**
 * A nav row. A destination inside the app is a real link, so middle-click and
 * "open in new tab" keep working and a plain activation routes in place; a
 * surface that opens a dialog is a button, because it is not a URL.
 */
const NavRow = ({
  entry,
  className,
  idPrefix,
  localizer,
  onNavigate,
}: {
  className: string;
  entry: NavEntry;
  /** Prefix for the row ids; set only on sidebar copies. */
  idPrefix?: string;
  localizer: Localizer;
  onNavigate?: () => void;
}) => {
  const body = (
    <>
      {entry.icon}
      <span className="nav-row-label">{entry.label}</span>
      {entry.shortLabel ? (
        <span aria-hidden="true" className="nav-row-short">
          {entry.shortLabel}
        </span>
      ) : null}
      {/* The chip's word is generated content. Named rows, such as "Trim ROM",
          cannot show it as text (axe flags the mismatch). Unnamed rows still read it. */}
      {entry.alpha ? <span className="nav-alpha" data-label={localizer.message("ui.tools.alpha")} /> : null}
      {entry.beta ? <span className="nav-beta" data-label={localizer.message("ui.tools.beta")} /> : null}
      {entry.trailing}
    </>
  );
  const rowClass = join(className, entry.className);
  // The phone Menu hides the full label behind the short one, so the full one names the row.
  const name = entry.title ?? (entry.shortLabel ? entry.label : undefined);
  // A sidebar copy is found by its prefixed id; the Menu sheet copy needs its own
  // handle, which stays off the sidebar so the prerendered shell does not carry it.
  const navId = idPrefix ? undefined : entry.id;
  if (entry.href) {
    return (
      <a
        aria-current={ariaCurrentFor(entry.current)}
        aria-label={name}
        className={rowClass}
        data-nav={navId}
        href={entry.href}
        id={idPrefix ? `${idPrefix}${entry.id}` : undefined}
        onClick={(event) => {
          onNavigate?.();
          if (entry.external) {
            entry.onExternalClick?.(event);
            return;
          }
          if (entry.onSelect) activateOnClick(event, entry.onSelect);
        }}
        rel={entry.external ? "noreferrer" : undefined}
        target={entry.external ? "_blank" : undefined}
      >
        {body}
      </a>
    );
  }
  return (
    <button
      aria-label={name}
      className={rowClass}
      data-nav={navId}
      id={idPrefix ? `${idPrefix}${entry.id}` : undefined}
      onClick={() => {
        onNavigate?.();
        entry.onSelect?.();
      }}
      type="button"
    >
      {body}
    </button>
  );
};

/**
 * Desktop primary nav. Every destination the app has, named, under the heading
 * that supplies its noun - there is no second navigation and nothing hides
 * behind an overflow menu.
 */
const SideNav = ({
  idPrefix = "tab-",
  localizer,
  navLabel,
  sections,
}: {
  /** Prefix for row ids; only the copy the panels are labelled by MAY use `tab-`. */
  idPrefix?: string;
  localizer: Localizer;
  navLabel: string;
  sections: NavSectionData[];
}) => (
  <nav aria-label={navLabel} className="side-nav">
    {sections.map((section) => (
      <fieldset className="nav-group" key={section.id}>
        {section.title ? <legend className="nav-group-label">{section.title}</legend> : null}
        {section.entries.map((entry) => (
          <div key={entry.id}>
            <NavRow className="nav-row" entry={entry} idPrefix={idPrefix} localizer={localizer} />
          </div>
        ))}
        {section.content}
      </fieldset>
    ))}
  </nav>
);

/**
 * The phone dock: the dock workflows, then Menu. Menu opens the menu sheet,
 * which carries every destination and the Find box; while the sheet or a
 * surface opened from it is up, the same slot reads Close and shuts it, so the
 * way out sits where the way in was.
 */
const PhoneDock = ({
  closeLabel,
  current,
  followLinkTab,
  menuControls,
  menuLabel,
  menuNews,
  menuOpen,
  navLabel,
  onSelect,
  onToggleMenu,
  tabs,
  triggerRef,
}: {
  closeLabel: string;
  current?: string;
  /** The tab an entry page belongs to. Its slot follows the link, since its view is already showing. */
  followLinkTab?: string;
  /** The sheet the Menu slot opens; the settings console's copy of the dock has none. */
  menuControls?: string;
  menuLabel: string;
  /** The Menu slot's extra accessible name and its mark, used while the slot reads Menu. */
  menuNews?: { mark: ReactNode; title: string };
  menuOpen: boolean;
  navLabel: string;
  onSelect: (id: string) => void;
  onToggleMenu: () => void;
  tabs: WorkflowTab[];
  triggerRef?: RefObject<HTMLButtonElement | null>;
}) => {
  const renderWorkflowTab = (tab: WorkflowTab) => (
    <a
      aria-current={tab.id === current ? "page" : undefined}
      className="dock-tab"
      data-mode={tab.id}
      href={tab.href}
      key={tab.id}
      onClick={tab.id === followLinkTab ? undefined : (event) => activateOnClick(event, () => onSelect(tab.id))}
    >
      {tab.icon}
      <span>{tab.railLabel ?? tab.label}</span>
    </a>
  );
  const menuText = menuOpen ? closeLabel : menuLabel;
  const news = menuOpen ? undefined : menuNews;

  return (
    <nav aria-label={navLabel} className="dock">
      {tabs.map(renderWorkflowTab)}
      <button
        aria-controls={menuControls}
        aria-expanded={menuOpen}
        aria-label={news?.title ?? menuText}
        className="dock-tab dock-menu"
        onClick={onToggleMenu}
        ref={triggerRef}
        type="button"
      >
        {menuOpen ? <X aria-hidden="true" /> : <TextSearch aria-hidden="true" />}
        <span>{menuText}</span>
        {news?.mark}
      </button>
    </nav>
  );
};

const MenuSheet = ({
  appearance,
  localizer,
  onClose,
  open,
  opened,
  search,
  sections,
  toolOpen,
  triggerRef,
}: {
  /** Theme and accent rows join This Device after the sheet opens. */
  appearance: ReactNode;
  localizer: Localizer;
  onClose: () => void;
  open: boolean;
  /** The secondary nav mounts after the first open, once hydration is complete. */
  opened: boolean;
  /** The Find box, pinned to the sheet's foot; while it holds a query its results replace the nav. */
  search?: ReactNode;
  sections: NavSectionData[];
  /** True while a popover inside THIS sheet is open; Escape closes that first.
      A popover in the chrome must not count: it is inert behind the sheet, so
      letting it claim the press would spend it on nothing. */
  toolOpen: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) => {
  useEffect(() => {
    if (!open || toolOpen) return undefined;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [onClose, open, toolOpen, triggerRef]);

  return (
    <nav aria-label={localizer.message("ui.tools.menu")} className="menu-sheet" hidden={!open} id="menu-sheet">
      <div className="menu-sheet-body">
        {opened
          ? sections.map((section) => (
              <fieldset className="nav-group" key={section.id}>
                {section.title ? <legend className="nav-group-label">{section.title}</legend> : null}
                {/* Tool rows pair up on phones. */}
                <div className="nav-group-grid">
                  {section.entries.map((entry) => (
                    <div key={entry.id}>
                      <NavRow className="nav-row" entry={entry} localizer={localizer} onNavigate={onClose} />
                    </div>
                  ))}
                  {section.id === "device" ? appearance : null}
                </div>
                {section.content}
              </fieldset>
            ))
          : null}
      </div>
      {search}
    </nav>
  );
};

export type { NavEntry, NavGroup, NavSectionData, WorkflowEntryLink, WorkflowTab };
export { activateOnClick, localizeNavLabels, MenuSheet, NAV_GROUP_TITLES, PhoneDock, SideNav, fullNameFor };
