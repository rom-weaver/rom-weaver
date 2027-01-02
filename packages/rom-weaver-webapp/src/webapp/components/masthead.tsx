import {
  ArrowLeft,
  ChevronRight,
  HardDrive,
  Heart,
  House,
  Info,
  Newspaper,
  ScrollText,
  Search,
  Settings,
} from "lucide-react";
import type { ComponentProps, Dispatch, ReactNode, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { appPathHref } from "../app-routes.ts";
import { DocsNavigation } from "../docs-navigation.tsx";
import { BrandMark } from "./brand-mark.tsx";
import { FindDialog } from "./find-dialog.tsx";
import { FIND_SHORTCUT_HINT, FindPalette } from "./find-palette.tsx";
import type { FindAction } from "../find-index.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { RomLookupResult } from "../../public/react/use-rom-lookup.ts";
import { useScopedFind } from "./use-find-request.ts";
import { useKeyboardInset } from "./use-keyboard-inset.ts";
import { useRomWeaverSettings, useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { ServiceWorkerStatus } from "../pwa/service-worker-cache-state.ts";
import { Github } from "./shell-common.tsx";
import type { NavEntry, NavGroup, NavSectionData, WorkflowEntryLink, WorkflowTab } from "./shell-nav.tsx";
import { localizeNavLabels, MenuSheet, NAV_GROUP_TITLES, PhoneDock, SideNav, fullNameFor } from "./shell-nav.tsx";
import { AccentTile, ProjectTiles, SettingsTile, ThemeTile } from "./menu-tools.tsx";
import { requestRemoteChoice } from "../../lib/remote/remote-play-request.ts";
import type { OfflineWarmupDisplayProgress, RuntimeState } from "./runtime-status.tsx";
import {
  BuildTag,
  NewsDot,
  HEADER_RUNTIME_MESSAGES,
  RUNTIME_MESSAGES,
  RuntimeGlyph,
  StatusChip,
  describeWarmupUnit,
  guardExternalClick,
  installingRuntimeLabel,
  installingRuntimeWording,
  offlineWarmupPercent,
  resolveRuntimeState,
  useHydratedServiceWorkerStatus,
} from "./runtime-status.tsx";

/** The extra name and dot a control labelled `name` carries while unread news waits. */
const newsMark = (hasNews: boolean, localizer: Localizer, name: string) =>
  hasNews ? { mark: <NewsDot />, title: localizer.message("ui.update.newSinceLastVisit", { name }) } : undefined;

const isSheetTool = (tool: string | null) => tool === "theme:sheet" || tool === "accent:sheet";
const NO_ENTRY_LINKS: readonly WorkflowEntryLink[] = [];
const DESKTOP_TOPBAR_NAV_IDS = new Set(["github", "settings", "status", "support"]);

/** An entry page shows a tab's view at its own URL. That tab is not the current page, so its link must navigate. */
const tabRouting = (currentTab: string, currentEntry: string | null) => {
  if (currentEntry) return { linkOnlyTab: currentTab, pageTab: undefined };
  return { linkOnlyTab: currentTab === "docs" ? currentTab : undefined, pageTab: currentTab };
};

const entryRow = ({ href, icon, id, label }: WorkflowEntryLink, currentEntry: string | null): NavEntry => {
  const current = id === currentEntry;
  // Following the current page's own link would add a duplicate history entry.
  return { current, href, icon, id, label, onSelect: current ? () => undefined : undefined };
};

const cheatSections = (
  entryLinks: readonly WorkflowEntryLink[],
  currentEntry: string | null,
  localizer: Localizer,
): NavSectionData[] => {
  const entries = entryLinks.filter((link) => !link.after).map((link) => entryRow(link, currentEntry));
  return entries.length ? [{ entries, id: "cheats", title: localizer.message(NAV_GROUP_TITLES.cheats) }] : [];
};

// `/` outside a text field, plus the ⌘K / Ctrl+K alias.
const isFindShortcut = (event: KeyboardEvent) => {
  if (event.altKey) return false;
  const modified = event.metaKey || event.ctrlKey;
  if (modified) return !event.shiftKey && event.key.toLowerCase() === "k";
  return event.key === "/" && !isTextEntryTarget(event.target);
};

/** The runtime chip's wording, percent, and tooltip. Only an install in progress has a percent and a detail. */
const describeRuntime = (
  localizer: Localizer,
  runtimeState: RuntimeState,
  offlineProgress: OfflineWarmupDisplayProgress | null,
) => {
  /* The chip prints the percent in its own tabular-numeral span, so the visible
     wording stays percent-free; only the accessible name, which replaces the
     whole chip rather than adding to it, carries the number. */
  if (runtimeState !== "installing") {
    const label = localizer.message(RUNTIME_MESSAGES[runtimeState].label);
    return { runtimeLabel: label, runtimePercent: null, runtimeTitle: label };
  }
  const spokenLabel = installingRuntimeLabel(localizer, offlineProgress);
  const detail = describeWarmupUnit(localizer, offlineProgress);
  return {
    runtimeLabel: installingRuntimeWording(localizer, offlineProgress),
    runtimePercent: offlineWarmupPercent(offlineProgress),
    /* A middle dot, not a second colon: the installing wording already ends in
       ": <percent>%", and "copy: 25%: EmulatorJS file x" reads as one broken list. */
    runtimeTitle: detail ? `${spokenLabel} · ${detail}` : spokenLabel,
  };
};

/** `/` from anywhere outside a text field, plus the ⌘K / Ctrl+K alias. */
const useFindShortcut = ({
  openTools,
  setFindOpen,
  setMenuOpen,
}: {
  openTools: (focusFind: boolean) => void;
  setFindOpen: Dispatch<SetStateAction<boolean>>;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isFindShortcut(event)) return;
      // A modal dialog makes the shell inert; the shortcut must not open a
      // palette nobody can reach behind its backdrop.
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      // Below the threshold the top bar is hidden and Find lives in Menu, so
      // the shortcut opens Menu; Escape then has a visible trigger to return to.
      if (window.matchMedia("(max-width: 999px)").matches) {
        if (document.getElementById("menu-sheet")?.hidden === false) setMenuOpen(false);
        else openTools(true);
        return;
      }
      setMenuOpen(false);
      setFindOpen((open) => !open);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openTools, setFindOpen, setMenuOpen]);
};

/** The build tag, and beside it the runtime chip when the header previews one. */
const BuildFacts = ({
  runtimeStatus,
  showRuntimeStatus,
  version,
  ...tag
}: Omit<ComponentProps<typeof BuildTag>, "version"> & {
  runtimeStatus: ReactNode;
  showRuntimeStatus: boolean;
  version: string | undefined;
}) => (
  <span className="build-facts">
    {version ? <BuildTag {...tag} version={version} /> : null}
    {showRuntimeStatus ? <span className="build-runtime">{runtimeStatus}</span> : null}
  </span>
);

/** The mark and wordmark, with the build facts under the wordmark or in their own row. */
const Brand = ({
  buildFacts,
  buildFactsBelow,
  homeHref,
  localizer,
}: {
  buildFacts: ReactNode;
  buildFactsBelow: boolean;
  homeHref: string;
  localizer: Localizer;
}) => (
  <span className="brand">
    {/* The wordmark link below is the one labelled home link; the mark is a
        pointer-only duplicate, hidden from assistive tech and the tab order. */}
    <span aria-hidden="true" className="brand-mark-wrap">
      <a className="brand-mark-link" href={homeHref} tabIndex={-1}>
        <BrandMark />
      </a>
    </span>
    <span className="brand-copy">
      <a aria-label={localizer.message("ui.nav.home")} className="brand-word-link" href={homeHref}>
        <span className="brand-word">
          ROM <b>Weaver</b>
        </span>
      </a>
      {buildFactsBelow ? null : buildFacts}
    </span>
    {buildFactsBelow ? <span className="title-build-row">{buildFacts}</span> : null}
  </span>
);

const Masthead = ({
  channelBadge,
  commitsSinceVersion,
  onAccentChange,
  tabs: sourceTabs,
  currentEntry = null,
  currentTab,
  entryLinks: sourceEntryLinks = NO_ENTRY_LINKS,
  docsSlug = "docs",
  dirty,
  hasNews = false,
  homeHref,
  onSelectTab,
  onOpenWhatsNew,
  onOpenAbout,
  onOpenSupport,
  onOpenLog,
  onOpenStatus,
  onOpenStorage,
  onPreloadLog,
  onOpenSettings,
  onOpenSettingsField,
  onApplyQuery,
  onGameQuery,
  onIdentifyQuery,
  serviceWorkerStatus,
  offlineProgress = null,
  previewRuntimeState = null,
  previewPhoneOverlay = false,
  previewVersionStatus = false,
  confirmExternalNavigation,
  supportHref,
  githubHref,
  updateReady = false,
  version,
  versionTitle,
}: {
  /** Deploy channel marker; empty on production, which wears the plain brand. */
  channelBadge?: string;
  commitsSinceVersion?: number | null;
  onAccentChange?: (accent: string) => void;
  tabs: WorkflowTab[];
  /** The workflow entry page on screen, which its own row marks instead of its view's. */
  currentEntry?: WorkflowEntryLink["id"] | null;
  currentTab: string;
  entryLinks?: readonly WorkflowEntryLink[];
  docsSlug?: string;
  dirty?: boolean;
  /** Unread news: marks the version chip and the What's new entry. */
  hasNews?: boolean;
  /** Base URL of the app's Home route. */
  homeHref: string;
  onSelectTab: (id: string) => void;
  onOpenWhatsNew: () => void;
  onOpenAbout?: () => void;
  /** Opens the support dialog; the support href stays for modified clicks. */
  onOpenSupport?: () => void;
  onOpenLog: () => void;
  onOpenStatus: () => void;
  onOpenStorage?: () => void;
  onPreloadLog?: () => void;
  onOpenSettings: () => void;
  /** Find's deep link into one settings field; falls back to plain Settings. */
  onOpenSettingsField?: (fieldId: string) => void;
  /** Send a game picked in Find to Apply's or the cheats page's missing ROM. */
  onApplyQuery?: (result: RomLookupResult, scope: "apply" | "cheats", leaveFind: () => void) => void;
  /** Ask what to do with a game picked in Find under the Games chip. */
  onGameQuery?: (result: RomLookupResult, leaveFind: () => void) => void;
  /** Send a game picked in Find to the Identify workflow. */
  onIdentifyQuery?: (result: RomLookupResult) => void;
  serviceWorkerStatus?: ServiceWorkerStatus | null;
  offlineProgress?: OfflineWarmupDisplayProgress | null;
  previewRuntimeState?: RuntimeState | null;
  previewPhoneOverlay?: boolean;
  previewVersionStatus?: boolean;
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
  supportHref?: string;
  githubHref?: string;
  updateReady?: boolean;
  version?: string;
  versionTitle?: string;
}) => {
  const settings = useRomWeaverSettings();
  const localizer = useUiLocalizer();
  const tabs = useMemo(() => localizeNavLabels(sourceTabs, localizer), [localizer, sourceTabs]);
  const entryLinks = useMemo(() => localizeNavLabels(sourceEntryLinks, localizer), [localizer, sourceEntryLinks]);
  const alphaToolsEnabled = settings.alphaToolsEnabled !== false;
  /* Keyed by kind AND copy: the same viewport now shows the pair twice - the
     chrome copy and the one inside the navigation - and a key of "theme" alone
     would open both menus from one press. */
  const [openTool, setOpenTool] = useState<string | null>(null);
  /* The control that opened the popover, so Escape returns focus to it. Several
     copies of the pair are in the DOM at once, so the DOM cannot say which one
     the user actually used. */
  const openToolRef = useRef<HTMLButtonElement | null>(null);
  const toggleTool = (key: string, button: HTMLButtonElement | null) => {
    openToolRef.current = button;
    setOpenTool((open) => (open === key ? null : key));
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  /* Find opens from the top bar on desktop. The phone has no Find trigger:
     its Find box lives at the foot of the Menu sheet. */
  const findTriggerRef = useRef<HTMLButtonElement | null>(null);
  const navLabel = localizer.message("ui.nav.primary");

  /* The prerendered shell omits disabled alpha rows, except the current page's own.
     The setting is client-only, so enabled rows mount after hydration. */
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const alphaVisible = hydrated && alphaToolsEnabled;
  // Find honours the alpha-tools setting the way the nav does. It never renders
  // before hydration, so it can read the setting directly.
  const findSources = useMemo(
    () => ({
      baseHref: homeHref,
      entryLinks,
      supportHref,
      githubHref,
      tabs: tabs.filter((tab) => alphaToolsEnabled || !tab.alpha),
    }),
    [alphaToolsEnabled, entryLinks, supportHref, githubHref, homeHref, tabs],
  );
  const closeFind = useCallback(() => setFindOpen(false), []);
  /* Menu opens for browsing, so the keyboard stays down; the Find shortcut
     asks for the box. iOS raises the keyboard only for a focus made inside the
     keypress, on a field that is already rendered, so the sheet MUST commit
     before this returns. */
  const showMenu = useCallback(() => {
    setFindOpen(false);
    // A header popover would paint over the sheet.
    setOpenTool(null);
    setMenuMounted(true);
    setMenuOpen(true);
  }, []);
  const openTools = useCallback(
    (focusFind: boolean) => {
      flushSync(showMenu);
      if (focusFind) document.querySelector<HTMLInputElement>("#menu-sheet .find-input")?.focus();
    },
    [showMenu],
  );
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  /* A page's search button opens the Find box this width has; one inside a
     dialog gets its own Find over that dialog. */
  const scopedFind = useScopedFind({
    isShellFindOpen: menuOpen || findOpen,
    onApplyQuery,
    onGameQuery,
    onIdentifyQuery,
    show: (inDialog) => {
      if (inDialog) return;
      if (window.matchMedia("(max-width: 999px)").matches) {
        showMenu();
        return;
      }
      setOpenTool(null);
      setMenuOpen(false);
      setFindOpen(true);
    },
  });
  const { sheetRequest } = scopedFind;
  /* Desktop docs pages stack the docs navigation over the tool rail; the arrow
     rolls it back without leaving the page. */
  const [railLevel, setRailLevel] = useState(railLevelFor(currentTab));
  useEffect(() => {
    if (currentTab !== "docs") {
      setRailLevel("tools");
      return;
    }
    // Coming from a tool, the docs level mounts rolled back; opening it two frames
    // later, after its closed position has been styled, lets the slide play.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setRailLevel("docs"));
    });
    return () => cancelAnimationFrame(frame);
  }, [currentTab]);
  const showRailLevel = useCallback((level: "docs" | "tools") => {
    flushSync(() => setRailLevel(level));
    // The control that was pressed is now hidden, so focus moves to its counterpart.
    // Without preventScroll the focus would scroll the level away from the current guide.
    document
      .querySelector<HTMLElement>(level === "docs" ? ".docs-rail-back" : "#tools-docs")
      ?.focus({ preventScroll: true });
  }, []);
  const menuRoute = useRef(`${currentTab}:${currentEntry ?? ""}:${docsSlug}`);
  useEffect(() => {
    const route = `${currentTab}:${currentEntry ?? ""}:${docsSlug}`;
    if (menuRoute.current === route) return;
    menuRoute.current = route;
    setMenuOpen(false);
    setFindOpen(false);
  }, [currentEntry, currentTab, docsSlug]);
  useEffect(() => {
    if (currentTab !== "docs") return;
    const desktop = window.matchMedia("(min-width: 1000px)");
    const closeDesktopMenu = () => {
      if (desktop.matches) {
        setMenuOpen(false);
      }
    };
    desktop.addEventListener("change", closeDesktopMenu);
    return () => desktop.removeEventListener("change", closeDesktopMenu);
  }, [currentTab]);
  // Narrowing the window hides the top bar, so an open Find moves to the Find box in Menu.
  useEffect(() => {
    if (!findOpen) return;
    const desktop = window.matchMedia("(min-width: 1000px)");
    const moveFindToMenu = () => {
      if (!desktop.matches) openTools(true);
    };
    desktop.addEventListener("change", moveFindToMenu);
    return () => desktop.removeEventListener("change", moveFindToMenu);
  }, [findOpen, openTools]);
  const openSettingsAt = (fieldId?: string) => {
    if (fieldId && onOpenSettingsField) onOpenSettingsField(fieldId);
    else onOpenSettings();
  };
  const onFindAction = (action: FindAction) => {
    switch (action.type) {
      case "view":
        onSelectTab(action.view);
        break;
      case "server-file":
        requestRemoteChoice(action.entry);
        break;
      case "server-search":
        // Find runs this itself and stays open.
        break;
      case "settings":
        openSettingsAt(action.fieldId);
        break;
      case "status":
        onOpenStatus();
        break;
      case "storage":
        (onOpenStorage ?? onOpenLog)();
        break;
      case "logs":
        onOpenLog();
        break;
      case "changelog":
        onSelectTab("whats-new");
        break;
      case "link":
        // The row's own href opens it.
        break;
      case "support":
        onOpenSupport?.();
        break;
      case "external":
        openExternalFromFind(action.href, confirmExternalNavigation);
        break;
    }
  };
  useFindShortcut({ openTools, setFindOpen, setMenuOpen });

  /* The sheet covers the page and its scrim blocks pointer input, so the
     keyboard has to agree: what the sheet covers goes inert while it is open,
     or Tab walks into controls nobody can see or click. The dock stays live
     because its Menu button is what closes the sheet again, and the scrim is a
     close control in its own right. Only attributes set here are cleared, so a
     dialog that inerted the same node keeps its own. */
  useEffect(() => {
    if (!menuOpen) return undefined;
    const sheet = document.getElementById("menu-sheet");
    const covered = Array.from(sheet?.parentElement?.children ?? []).filter(
      (node) => node !== sheet && !node.matches(".dock, .scrim") && !node.hasAttribute("inert"),
    );
    for (const node of covered) node.setAttribute("inert", "");
    return () => {
      for (const node of covered) node.removeAttribute("inert");
    };
  }, [menuOpen]);

  useKeyboardInset(menuOpen || !!scopedFind.dialogRequest);

  // Pointer-down rather than click so a press that starts outside dismisses
  // before the target's own handler runs.
  useEffect(() => {
    if (!openTool) return undefined;
    /* Scoped to the anchor, not to one cluster: the appearance tiles render in
       several places and a press inside the copy the current layout shows would
       otherwise count as "outside", closing the popover on pointerdown so the
       click never reached the choice. */
    const dismiss = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".tool-anchor")) return;
      setOpenTool(null);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenTool(null);
      openToolRef.current?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [openTool]);

  const hydratedStatus = useHydratedServiceWorkerStatus(serviceWorkerStatus);
  const runtimeState =
    previewRuntimeState ??
    resolveRuntimeState(hydratedStatus, updateReady, offlineProgress, settings.offlineCopyEnabled);
  const { runtimeLabel, runtimePercent, runtimeTitle } = describeRuntime(localizer, runtimeState, offlineProgress);
  const headerRuntimeLabel = localizer.message(HEADER_RUNTIME_MESSAGES[runtimeState]);

  const githubBaseHref = githubHref ? `${githubHref.replace(/\/$/, "")}/` : undefined;
  const openStorage = onOpenStorage ?? onOpenLog;

  const { linkOnlyTab, pageTab } = tabRouting(currentTab, currentEntry);

  /* One description of the nav, rendered by the sidebar and by the phone menu.
     Both layouts MUST carry every destination under the same headings. */
  const sections: NavSectionData[] = useMemo(() => {
    const workflowGroup = (group: NavGroup): NavSectionData => ({
      entries: tabs
        // Keep the current alpha page in the nav while the setting is off.
        .filter((tab) => tab.group === group && (!tab.alpha || alphaVisible || tab.id === currentTab))
        .flatMap((tab) => [
          {
            alpha: tab.alpha,
            beta: tab.beta,
            current: tab.id === pageTab && (tab.id !== "docs" || docsSlug === "docs"),
            href: tab.href,
            icon: tab.icon,
            id: tab.id,
            label: tab.railLabel ?? tab.label,
            // Docs, and an entry page's view, change the URL by following the link.
            onSelect: tab.id === linkOnlyTab ? undefined : () => onSelectTab(tab.id),
            title: fullNameFor(tab),
          },
          ...entryLinks.filter((link) => link.after === tab.id).map((link) => entryRow(link, currentEntry)),
        ]),
      id: group,
      title: localizer.message(NAV_GROUP_TITLES[group]),
    });
    const device: NavSectionData = {
      /* The settings console's own order, so the group reads like its tab bar. */
      entries: [
        {
          icon: <Settings aria-hidden="true" />,
          id: "settings",
          label: localizer.message("ui.settings.title"),
          onSelect: onOpenSettings,
        },
        {
          /* The parser-time resolver in `index.html` MUST rewrite this
             glyph along with the status chips, or hydration mismatches. */
          icon: (
            <span className="nav-runtime" data-sw={runtimeState}>
              <RuntimeGlyph percent={runtimePercent} state={runtimeState} />
            </span>
          ),
          id: "status",
          label: localizer.message("ui.console.offline"),
          onSelect: onOpenStatus,
          shortLabel: localizer.message("ui.status.offline"),
        },
        {
          icon: <HardDrive aria-hidden="true" />,
          id: "storage",
          label: localizer.message("ui.console.storage"),
          onSelect: openStorage,
          shortLabel: localizer.message("ui.log.tabStorage"),
        },
        {
          icon: <ScrollText aria-hidden="true" />,
          id: "logs",
          label: localizer.message("ui.log.tabLogs"),
          onSelect: onOpenLog,
        },
        ...(onOpenAbout
          ? [
              {
                icon: <Info aria-hidden="true" />,
                id: "about",
                label: localizer.message("ui.console.about"),
                onSelect: onOpenAbout,
              },
            ]
          : []),
      ],
      id: "device",
      title: localizer.message("ui.tools.app"),
    };
    const project = workflowGroup("project");
    project.entries.unshift({
      current: currentTab === "home",
      href: homeHref,
      icon: <House aria-hidden="true" />,
      id: "home",
      label: localizer.message("ui.nav.homeShort"),
      onSelect: () => onSelectTab("home"),
    });
    const whatsNewLabel = localizer.message("ui.update.whatsNew");
    const whatsNewNews = newsMark(hasNews, localizer, whatsNewLabel);
    project.entries.push({
      current: currentTab === "whats-new",
      href: appPathHref("whats-new", homeHref),
      icon: <Newspaper aria-hidden="true" />,
      id: "whats-new",
      label: whatsNewLabel,
      onSelect: () => onSelectTab("whats-new"),
      title: whatsNewNews?.title,
      trailing: whatsNewNews?.mark,
    });
    if (githubHref) {
      project.entries.push({
        external: true,
        href: githubHref,
        icon: <Github aria-hidden="true" />,
        id: "github",
        label: localizer.message("ui.tools.githubShort"),
        onExternalClick: (event) => guardExternalClick(event, githubHref, confirmExternalNavigation),
        title: localizer.message("ui.tools.github"),
      });
    }
    if (supportHref) {
      project.entries.push({
        className: "nav-support",
        href: supportHref,
        icon: <Heart aria-hidden="true" />,
        id: "support",
        label: localizer.message("ui.footer.donate"),
        onSelect: onOpenSupport,
        shortLabel: localizer.message("ui.footer.donateShort"),
      });
    }
    return [
      project,
      workflowGroup("patches"),
      ...cheatSections(entryLinks, currentEntry, localizer),
      workflowGroup("roms"),
      workflowGroup("files"),
      device,
    ];
  }, [
    alphaVisible,
    confirmExternalNavigation,
    currentEntry,
    currentTab,
    entryLinks,
    linkOnlyTab,
    pageTab,
    supportHref,
    docsSlug,
    githubHref,
    hasNews,
    homeHref,
    localizer,
    onOpenAbout,
    onOpenSupport,
    onOpenLog,
    onOpenSettings,
    onOpenStatus,
    onSelectTab,
    openStorage,
    runtimePercent,
    runtimeState,
    tabs,
  ]);

  // The sidebar's Docs row opens the nested docs navigation; desktop top-bar controls stay out of the rail.
  const railSections: NavSectionData[] = useMemo(
    () =>
      sections.map((section) => ({
        ...section,
        entries: section.entries
          .filter((entry) => !DESKTOP_TOPBAR_NAV_IDS.has(entry.id))
          .map((entry) => {
            if (entry.id !== "docs") return entry;
            const onDocs = currentTab === "docs";
            return {
              ...entry,
              current: onDocs ? "location" : entry.current,
              onSelect: onDocs ? () => showRailLevel("docs") : entry.onSelect,
              trailing: <ChevronRight aria-hidden="true" className="nav-row-drill" />,
            };
          }),
      })),
    [currentTab, showRailLevel, sections],
  );
  // Desktop only: phones reach the docs through the docs bar above the dock.
  const docsSections: NavSectionData[] = [
    {
      id: "docs-head",
      title: "",
      entries: [],
      content: (
        <div className="docs-rail-head">
          <button
            aria-label={localizer.message("ui.docs.backToTools")}
            className="docs-rail-back"
            onClick={() => showRailLevel("tools")}
            title={localizer.message("ui.docs.backToTools")}
            type="button"
          >
            <ArrowLeft aria-hidden="true" />
          </button>
          <p className="docs-rail-title">
            {tabs.find((tab) => tab.id === "docs")?.icon}
            {localizer.message("ui.nav.docs")}
          </p>
        </div>
      ),
    },
    {
      id: "docs",
      title: "",
      entries: [],
      content: <DocsNavigation currentSlug={docsSlug} overviewId="tab-docs" />,
    },
  ];
  // No alpha workflow claims a dock slot, so the dock needs no reveal pass.
  const dockTabs = tabs.filter((tab) => tab.dock && !tab.alpha);
  const menuLabel = localizer.message("ui.tools.menu");
  const headerStatus = (
    <StatusChip
      iconOnly
      label={runtimeLabel}
      localizer={localizer}
      onOpenStatus={() => {
        closeMenu();
        onOpenStatus();
      }}
      percent={runtimePercent}
      state={runtimeState}
      title={runtimeTitle}
    />
  );
  const buildFacts = (
    <BuildFacts
      channelBadge={channelBadge}
      commitsSinceVersion={commitsSinceVersion}
      confirmExternalNavigation={confirmExternalNavigation}
      dirty={dirty}
      githubBaseHref={githubBaseHref}
      hasNews={hasNews}
      localizer={localizer}
      onOpenWhatsNew={onOpenWhatsNew}
      runtimeStatus={
        <StatusChip
          label={headerRuntimeLabel}
          localizer={localizer}
          onOpenStatus={() => {
            closeMenu();
            onOpenStatus();
          }}
          percent={runtimePercent}
          state={runtimeState}
          title={runtimeTitle}
        />
      }
      showRuntimeStatus={previewVersionStatus}
      version={version}
      versionTitle={versionTitle}
    />
  );
  /* Theme, accent, and settings appear in the chrome (the top bar on desktop,
     the brand row on the phone) and again inside navigation, so each copy owns
     its own popover key and radio group name. */
  const appearanceTiles = (scope: string, navRow = false) => (
    <>
      <ThemeTile
        localizer={localizer}
        navRow={navRow}
        onToggle={(button) => toggleTool(`theme:${scope}`, button)}
        open={openTool === `theme:${scope}`}
      />
      <AccentTile
        localizer={localizer}
        name={`shell-accent-${scope}`}
        navRow={navRow}
        onChange={(accent) => onAccentChange?.(accent)}
        onToggle={(button) => toggleTool(`accent:${scope}`, button)}
        open={openTool === `accent:${scope}`}
      />
    </>
  );
  const settingsTile = (
    <SettingsTile
      localizer={localizer}
      onOpenSettings={() => {
        closeMenu();
        onOpenSettings();
      }}
    />
  );
  const toolRail = (idPrefix?: string) => (
    <SideNav idPrefix={idPrefix} localizer={localizer} navLabel={navLabel} sections={railSections} />
  );
  const projectTiles = (
    <ProjectTiles
      confirmExternalNavigation={confirmExternalNavigation}
      supportHref={supportHref}
      githubHref={githubHref}
      localizer={localizer}
      onOpenSupport={onOpenSupport}
    />
  );
  const headerTools = (scope: "desktop" | "phone") => (
    <>
      {projectTiles}
      <span aria-hidden="true" className="tool-separator" />
      <span className={`${scope}-runtime header-runtime`}>{headerStatus}</span>
      {appearanceTiles(scope)}
      {settingsTile}
    </>
  );

  return (
    <>
      <a className="skip-link" href="#main-content">
        {localizer.message("ui.common.skipToMain")}
      </a>
      {/* One banner for the whole chrome. It is `display: contents` on desktop,
          so the identity block and the top bar each land in their own grid cell
          while staying inside a single landmark - two `header` elements at this
          level would leave the page with two banners. */}
      <header className="shell-banner">
        {/* One column on desktop, one page header on the phone. */}
        <div className="side-col">
          <div className="shell-head">
            <div className="shell-head-top">
              <Brand
                buildFacts={buildFacts}
                buildFactsBelow={previewVersionStatus}
                homeHref={homeHref}
                localizer={localizer}
              />
              {/* The phone carries the same tools, in the same order, as the desktop top bar. */}
              <div className="shell-head-tools">{headerTools("phone")}</div>
            </div>
          </div>
          {/* Desktop: every destination the app has, named, in one column. */}
          {currentTab === "docs" ? (
            <aside className="side-rail docs-rail" data-level={railLevel}>
              <div className="rail-level rail-level-docs">
                <SideNav localizer={localizer} navLabel={navLabel} sections={docsSections} />
              </div>
              <div className="rail-level rail-level-tools">{toolRail("tools-")}</div>
            </aside>
          ) : (
            <aside className="side-rail">{toolRail()}</aside>
          )}
        </div>
        {/* Desktop top bar: the one box that reaches everything, and the controls
          that change this browser rather than the app. No destinations, so
          nothing in the app is listed in two navigations. */}
        <div className="topbar">
          <div className="topbar-find-wrap">
            <button
              aria-controls="find-palette"
              aria-expanded={findOpen}
              aria-haspopup="dialog"
              aria-keyshortcuts="/ Control+K Meta+K"
              className="topbar-find"
              onClick={() => setFindOpen((open) => !open)}
              ref={findTriggerRef}
              type="button"
            >
              <Search aria-hidden="true" />
              <span className="topbar-find-text">{localizer.message("ui.find.placeholder")}</span>
              <kbd>{FIND_SHORTCUT_HINT}</kbd>
            </button>
            <FindPalette
              localizer={localizer}
              onAction={onFindAction}
              onClose={closeFind}
              onPick={scopedFind.pickGame}
              open={findOpen}
              request={sheetRequest}
              sources={findSources}
              triggerRef={scopedFind.returnFocusRef(findTriggerRef)}
            />
          </div>
          <div className="topbar-tools">{headerTools("desktop")}</div>
        </div>
      </header>
      {previewPhoneOverlay ? (
        <span className="phone-overlay-runtime" data-sw={runtimeState} hidden={menuOpen || findOpen}>
          <StatusChip
            label={runtimeLabel}
            localizer={localizer}
            onOpenStatus={() => {
              closeMenu();
              onOpenStatus();
            }}
            percent={runtimePercent}
            state={runtimeState}
            title={runtimeTitle}
          />
        </span>
      ) : null}
      <PhoneDock
        closeLabel={localizer.message("ui.common.close")}
        current={pageTab}
        followLinkTab={linkOnlyTab}
        menuControls="menu-sheet"
        menuLabel={menuLabel}
        menuNews={newsMark(hasNews, localizer, menuLabel)}
        menuOpen={menuOpen}
        navLabel={navLabel}
        onSelect={onSelectTab}
        onToggleMenu={() => {
          setFindOpen(false);
          onPreloadLog?.();
          if (menuOpen) setMenuOpen(false);
          else openTools(false);
        }}
        tabs={dockTabs}
        triggerRef={menuTriggerRef}
      />
      {/* The parser-time resolver runs here, after the identity slots exist. */}
      <span className="shell-identity" hidden />
      <FindDialog find={scopedFind} localizer={localizer} onAction={onFindAction} sources={findSources} />
      <MenuSheet
        appearance={appearanceTiles("sheet", true)}
        localizer={localizer}
        onClose={closeMenu}
        open={menuOpen}
        opened={menuMounted}
        search={
          <FindPalette
            embedded
            localizer={localizer}
            onAction={onFindAction}
            onClose={closeMenu}
            onPick={scopedFind.pickGame}
            open={menuOpen}
            request={sheetRequest}
            sources={findSources}
            triggerRef={scopedFind.returnFocusRef(menuTriggerRef)}
          />
        }
        sections={[
          ...sections.filter((section) => section.id !== "project" && section.id !== "device"),
          ...sections.filter((section) => section.id === "project"),
          ...sections.filter((section) => section.id === "device"),
        ]}
        toolOpen={isSheetTool(openTool)}
        triggerRef={menuTriggerRef}
      />
      {/* A real button, so the backdrop is dismissable by keyboard too and
          carries a name rather than being an unlabelled click surface. */}
      <button
        aria-label={localizer.message("ui.common.close")}
        className="scrim"
        hidden={!menuOpen}
        onClick={closeMenu}
        type="button"
      />
    </>
  );
};

/** The desktop rail starts on the docs level only on a docs page. */
const railLevelFor = (tab: string): "docs" | "tools" => (tab === "docs" ? "docs" : "tools");

/** `/` MUST keep typing into a field; only a bare `/` on the page opens Find. */
const isTextEntryTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
  );
};

/** Find's external rows open like the nav links: guarded when a job is running. */
const openExternalFromFind = (href: string, confirmExternalNavigation?: (href: string) => Promise<boolean>) => {
  if (!confirmExternalNavigation) {
    window.open(href, "_blank", "noopener,noreferrer");
    return;
  }
  void confirmExternalNavigation(href).then((accepted) => {
    if (accepted) window.open(href, "_blank", "noopener,noreferrer");
  });
};

export { Masthead };
