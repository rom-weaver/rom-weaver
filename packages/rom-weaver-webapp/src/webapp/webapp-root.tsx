import { setTestOriginalHandler } from "../public/react/test-original.ts";
import { followAppLink } from "./soft-navigation.ts";
import { isLocalFolderSupported } from "../storage/browser/local-folder-support.ts";
import { getSoftNavigationUrl } from "./soft-navigation.ts";
import { discardShellSelections } from "./shell-click-replay.ts";
import { trackSelectionDelivery } from "../lib/input/selection-delivery.ts";
import {
  Archive,
  BookOpen,
  Cpu,
  FileDiff,
  FilePlus,
  Gamepad,
  Hash,
  House,
  ListMusic,
  PackageOpen,
  Repeat,
  RotateCcw,
  Save as SaveIcon,
  SaveAll,
  ScanSearch,
  Scissors,
  Search,
  Spool,
  Stamp,
  Undo2,
  WandSparkles,
  Trash2,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useMemo,
} from "react";
import { getWorkbenchActivity, subscribeWorkbenchActivity } from "../lib/activity-store.ts";
import type { WeaveApplySession } from "../lib/weave/weave-session-model.ts";
import { readDataTransferFiles } from "../lib/input/dropped-files.ts";
import { createLogger } from "../lib/logging.ts";
import { markDropReceived, markResultPaintedAfterFinish } from "../lib/perf/op-perf-marks.ts";
import { perfNow, recordDrop } from "../lib/runtime/perf-latency.ts";
import { getDefaultBrowserThreadCount } from "../platform/shared/compression-options.ts";
import { runFlatViewTransition } from "../public/react/components/ds/flat-transition.ts";
import { ConfirmDialog } from "../public/react/components/ds/index.ts";
import { StartOverProvider } from "../public/react/components/ds/start-over.tsx";
import { resetApplySessionOverrides } from "../public/react/apply-session-overrides.ts";
import { notifyGuidedSampleView } from "../public/react/guided-sample-start.ts";
import {
  prepareEmulatorAudioContext,
  requestEmulatorStartFromUserAction,
} from "../public/react/emulator-audio-context.ts";
import type { PageFileDrop } from "../public/react/public-types.ts";
import { chosenConvertMode } from "./convert-mode.ts";
// Deliberately NOT the ../public/react/index.tsx barrel: that barrel re-exports
// every workflow form, so a static import of it pulls all four route chunks
// back into the entry and defeats the split below.
import { RomWeaverSettingsProvider } from "../public/react/settings-context.tsx";
import { setActiveSelectionForm } from "../public/react/input-selection-handler.ts";
import type { RomLookupResult, RomLookupResultRequest } from "../public/react/use-rom-lookup.ts";
import { useUiLocalizer } from "../public/react/settings-context.tsx";
import {
  type DropEntry,
  type GuideDestination,
  type GuideFiles,
  countDropEntries,
  isEmulatorSaveExportName,
  isWrongPageDrop,
  planFileClaim,
  planRoutedDrop,
  isSaveFileName,
} from "../public/react/drop-destination.ts";
import { clearRemoteChoice } from "../lib/remote/remote-play-request.ts";
import { scheduleBrowserRuntimePreload } from "./browser-runtime-preload.ts";
import { CHANNEL_BADGE } from "./build-channel.ts";
import { observePanelHeadFit } from "./panel-head-fit.ts";
import {
  appHomeHref,
  appPathHref,
  ALPHA_WORKFLOW_VIEWS,
  BETA_WORKFLOW_VIEWS,
  DOCS_PAGE_TITLE_ID,
  readActiveToolLocale,
} from "./app-routes.ts";
import { guideConversionFor, guideFilesFor } from "./guide-conversion.ts";
import { useAppBaseUrl } from "./use-app-base-url.ts";
import { releaseLargeEntriesOnLargeInput } from "./large-input-release.ts";
import { APP_BUILD_VERSION, APP_VERSION, COMMITS_SINCE_VERSION, DIRTY_HASH } from "./build-version.ts";
import { RemoteFileHost } from "./components/remote-file-host.tsx";
import type { DropRouteRequest } from "./components/drop-route-dialog.tsx";
import type { EmulatorSaveImportRequest } from "./components/emulator-saves-panel.tsx";
import { getEmulatorSessionState, releaseLargeEntriesOnRunStart } from "../public/react/emulator-session-store.ts";
import { hasStagedFiles } from "../public/react/staged-files.ts";
import { createLazySource, LazyDialog, LazyPart } from "./components/lazy-part.tsx";
import { LoadErrorBoundary } from "./components/load-error-boundary.tsx";
import { LoadRetryNotice } from "./components/load-retry-notice.tsx";
import { PausedGameBanner } from "./components/paused-game-banner.tsx";
import { RelatedStrip } from "./components/related-strip.tsx";
import { Masthead } from "./components/shell.tsx";
import { type ClaimFiles, FileClaimContext } from "../public/react/components/ds/file-claim-context.tsx";
import { HeroDetailsContext } from "../public/react/components/ds/hero-details-context.tsx";
import { type SendFiles, SendFilesContext } from "../public/react/send-files-context.tsx";
import { ServerFilesContext } from "../public/react/components/ds/server-files-context.tsx";
import { SaveSyncHost } from "../public/react/save-sync-host.tsx";
import { SaveToServerHost } from "../public/react/save-to-server-host.tsx";
import { SERVER_FILES } from "../public/react/server-files.tsx";
import { WorkflowAbout } from "./components/workflow-about.tsx";
import type { WorkflowTab } from "./components/shell.tsx";
import type { WorkflowEntryLink } from "./components/shell-nav.tsx";
// Static, unlike the routes: a deploy that is waiting has already replaced
// the old hashed chunks on the host, so a lazy banner could no longer load.
import { UpdateBanner } from "./components/update-banner.tsx";
import { openSupportDialog, SupportDialogHost } from "./components/support-dialog-host.tsx";
import { SupportPrompt } from "./components/support-prompt.tsx";
import { useScreenWakeLock } from "./components/wake-lock-notice.tsx";
import { docLocale } from "./docs-routing.mjs";
import { resolveHostIngestFiles, subscribeHostIngest } from "./host-ingest.ts";
import { runAppearanceTransition } from "./appearance-transition.ts";
import { ABOUT_URL, GITHUB_URL, PRIVACY_URL, SUPPORT_URL } from "./project-links.ts";
import { getSettingsUiState, SETTINGS_FIELD_METADATA, type SettingsFieldKey } from "./settings/settings-state.ts";
import { shouldWarnBeforeUnload } from "./unload-guard.ts";
import type { WebappView } from "./webapp-state-types.ts";
import { UrlSessionBanner } from "./url-session/url-session-banner.tsx";
import { useUrlSessionBoot } from "./url-session/use-url-session-boot.ts";
import { readUpdateDismissed, writeUpdateDismissed } from "./update-dismissal.ts";
import { useOfflineStatus } from "./use-offline-status.ts";
import { useUpdatedSince } from "./use-updated-since.ts";
import { isFileDragTransfer, isInsideLocalDropZone, usePageDragging } from "./use-page-drag.ts";
import { loadLogDialog, loadSettingsPanel, loadSettingsSwitch, useUnifiedDialog } from "./use-unified-dialog.ts";
import { TOOL_GROUPS } from "./tool-groups.ts";
import { TOOL_LABEL_IDS } from "./tool-label-ids.ts";
import type { WebappRootProps } from "./webapp-root-types.ts";
import {
  ApplyPatchRoute,
  WeaveRoute,
  ChecksumRouteForm,
  CreatePatchRoute,
  CompressRouteForm,
  ConvertRouteForm,
  DocsPageRoute,
  EmulatorTestRoute,
  ExtractRouteForm,
  HomePageRoute,
  IdentifyRouteForm,
  preloadWorkflowRoute,
  PlaylistRouteForm,
  PpfUndoRouteForm,
  SaveEditorRouteForm,
  TrimPatchRoute,
  WhatsNewPageRoute,
} from "./workflow-routes.tsx";
import {
  activeWorkflowEntry,
  createLocalizedWorkflowRoute,
  createSocialImageMetadata,
  createWhatsNewStructuredData,
  createWorkflowStructuredData,
  WHATS_NEW_ROUTE,
  workflowHtmlLang,
  workflowLanguageAlternates,
  workflowOgLocales,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_SEO_ROUTES,
  withChannelBadge,
} from "./workflow-seo.mjs";

const WORKFLOW_TAB_ITEMS: Omit<WorkflowTab, "group" | "menuOrder">[] = [
  {
    dock: true,
    href: "apply-rom-patches",
    icon: <Stamp aria-hidden="true" />,
    id: "patcher",
    label: "Apply Patches",
    labelId: TOOL_LABEL_IDS["apply-rom-patches"],
    railLabel: "Apply",
    railLabelId: "ui.nav.short.apply",
  },
  {
    dock: true,
    href: "create-rom-patch",
    icon: <FileDiff aria-hidden="true" />,
    id: "creator",
    label: "Create Patch",
    labelId: TOOL_LABEL_IDS["create-rom-patch"],
    railLabel: "Create",
    railLabelId: "ui.nav.short.create",
  },
  {
    href: "weave-rom-patches",
    icon: <Spool aria-hidden="true" />,
    id: "weave",
    label: "Weave Patches",
    labelId: TOOL_LABEL_IDS["weave-rom-patches"],
    railLabel: "Weave",
    railLabelId: "ui.nav.short.weave",
  },
  {
    href: "ppf-undo",
    icon: <Undo2 aria-hidden="true" />,
    id: "ppf-undo",
    label: "PPF undo",
    labelId: TOOL_LABEL_IDS["ppf-undo"],
  },
  {
    dock: true,
    href: "identify-rom",
    icon: <ScanSearch aria-hidden="true" />,
    id: "identify",
    label: "Identify ROM",
    labelId: TOOL_LABEL_IDS["identify-rom"],
    railLabel: "Identify",
    railLabelId: "ui.nav.short.identify",
  },
  {
    href: "file-checksum",
    icon: <Hash aria-hidden="true" />,
    id: "checksum",
    label: "Checksum file",
    labelId: TOOL_LABEL_IDS["file-checksum"],
    railLabel: "Checksum",
    railLabelId: "ui.nav.short.checksum",
  },
  {
    href: "compress-files",
    icon: <Archive aria-hidden="true" />,
    id: "compress",
    label: "Compress files",
    labelId: TOOL_LABEL_IDS["compress-files"],
    railLabel: "Compress",
    railLabelId: "ui.nav.short.compress",
  },
  {
    href: "convert-files",
    icon: <Repeat aria-hidden="true" />,
    id: "convert",
    label: "Convert files",
    labelId: TOOL_LABEL_IDS["convert-files"],
    railLabel: "Convert",
    railLabelId: "ui.nav.short.convert",
  },
  {
    href: "extract-files",
    icon: <PackageOpen aria-hidden="true" />,
    id: "extract",
    label: "Extract files",
    labelId: TOOL_LABEL_IDS["extract-files"],
    railLabel: "Extract",
    railLabelId: "ui.nav.short.extract",
  },
  {
    href: "trim-rom",
    icon: <Scissors aria-hidden="true" />,
    id: "trim",
    label: "Trim ROM",
    labelId: TOOL_LABEL_IDS["trim-rom"],
    railLabel: "Trim",
    railLabelId: "ui.nav.short.trim",
  },
  {
    href: "create-m3u-playlist",
    icon: <ListMusic aria-hidden="true" />,
    id: "playlist",
    label: "Make playlist",
    labelId: TOOL_LABEL_IDS["create-m3u-playlist"],
    railLabel: "Playlist",
    railLabelId: "ui.nav.short.playlist",
  },
  {
    dock: true,
    href: "rom-emulator",
    icon: <Gamepad aria-hidden="true" />,
    id: "test",
    label: "ROM Emulator",
    labelId: TOOL_LABEL_IDS["rom-emulator"],
    railLabel: "Emulator",
    railLabelId: "ui.nav.short.emulator",
  },
  {
    href: "rom-save-editor",
    icon: <SaveIcon aria-hidden="true" />,
    id: "save-editor",
    label: "Save Editor",
    labelId: TOOL_LABEL_IDS["rom-save-editor"],
  },
  {
    href: "docs",
    icon: <BookOpen aria-hidden="true" />,
    id: "docs",
    label: "Docs",
    labelId: "ui.nav.docs",
  },
];

const ENTRY_LINK_ITEMS: Omit<WorkflowEntryLink, "after">[] = [
  {
    href: "apply-cheats",
    icon: <WandSparkles aria-hidden="true" />,
    id: "apply-cheats",
    label: "Apply cheats",
    labelId: TOOL_LABEL_IDS["apply-cheats"],
  },
  {
    href: "create-rom-cheat-patch",
    icon: <FilePlus aria-hidden="true" />,
    id: "create-rom-cheat-patch",
    label: "Create cheat patch",
    labelId: TOOL_LABEL_IDS["create-rom-cheat-patch"],
  },
  {
    href: "convert-save",
    icon: <SaveAll aria-hidden="true" />,
    id: "convert-save",
    label: "Convert save",
    labelId: TOOL_LABEL_IDS["convert-save"],
  },
];
const MENU_SLUGS: readonly string[] = TOOL_GROUPS.flatMap((group) => group.slugs);
const toolGroupOf = (slug: string) => TOOL_GROUPS.find((group) => (group.slugs as readonly string[]).includes(slug));

// A row follows the tab listed before it in its group. Cheats has no tabs, so its rows stay under their heading.
const ENTRY_LINKS: WorkflowEntryLink[] = ENTRY_LINK_ITEMS.map((link) => {
  const slugs: readonly string[] = toolGroupOf(link.href)?.slugs ?? [];
  const previousSlug = slugs[slugs.indexOf(link.href) - 1];
  return { ...link, after: WORKFLOW_TAB_ITEMS.find((tab) => tab.href === previousSlug)?.id };
}).sort((first, second) => MENU_SLUGS.indexOf(first.href) - MENU_SLUGS.indexOf(second.href));
const resolveEntryLinks = (baseUrl: string, locale: string) =>
  ENTRY_LINKS.map((link) => ({ ...link, href: appPathHref(link.href, baseUrl, locale) }));

// Alpha tabs come from ALPHA_WORKFLOW_VIEWS, the set selectView gates on. Beta tabs are open to everyone and only show a chip.
const WORKFLOW_TABS: WorkflowTab[] = WORKFLOW_TAB_ITEMS.map((tab) => ({
  ...tab,
  group: toolGroupOf(tab.href)?.group ?? "project",
  menuOrder: MENU_SLUGS.indexOf(tab.href),
  alpha: ALPHA_WORKFLOW_VIEWS.has(tab.id as WebappView),
  beta: BETA_WORKFLOW_VIEWS.has(tab.id as WebappView),
}));

/** A workflow's navigation icon and label, for the dialogs that offer it. */
const workflowIcon = (view: WebappView) => WORKFLOW_TABS.find((tab) => tab.id === view)?.icon;
const workflowLabel = (view: WebappView, localizer: ReturnType<typeof useUiLocalizer>) => {
  const tab = WORKFLOW_TABS.find((entry) => entry.id === view);
  return tab?.labelId ? localizer.message(tab.labelId) : (tab?.label ?? view);
};

// Keep the trace inspector out of the initial weave, but share its loader so
// the masthead and idle post-boot preload can fetch the same promise.
const LOG_DIALOG = createLazySource(loadLogDialog);
const SETTINGS_PANEL = createLazySource(loadSettingsPanel);
const SETTINGS_SWITCH = createLazySource(loadSettingsSwitch);
// Only a drop that could go to more than one place opens it, so it stays out of the entry chunk.
const loadDropRouteDialog = () =>
  import("./components/drop-route-dialog.tsx").then((module) => ({ default: module.DropRouteDialog }));
const DROP_ROUTE_DIALOG = createLazySource(loadDropRouteDialog);
const SettingsLoadFailed = (props: { onReload: () => void; onRetry: () => void }) => (
  <LoadRetryNotice {...props} message={useUiLocalizer().message("ui.loadFailed.settings")} />
);
type BrowserApiModule = typeof import("../platform/browser/browser-api.ts");
const preloadBrowserRuntime = (options: Parameters<BrowserApiModule["preloadBrowserRuntime"]>[0] = {}) =>
  import("../platform/browser/browser-api.ts").then(({ preloadBrowserRuntime: preload }) => preload(options));

const logger = createLogger("webapp-root");

type WorkflowSeoMetadataRoute = {
  baseSlug?: string;
  description: string;
  locale?: { code: string };
  slug: string;
  title: string;
};

const updateWorkflowHeadMetadata = (route: WorkflowSeoMetadataRoute, localeCode: string) => {
  const title = withChannelBadge(route.title, CHANNEL_BADGE);
  const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
  document.title = title;
  document
    .querySelector<HTMLMetaElement>('meta[property="og:locale"]')
    ?.setAttribute("content", workflowOgLocales(localeCode).current);
  const metadata: Array<[string, string, string]> = [
    ["name", "description", route.description],
    ["property", "og:title", title],
    ["property", "og:description", route.description],
    ["property", "og:type", "website"],
    ["property", "og:url", canonicalUrl],
    ["name", "twitter:title", title],
    ["name", "twitter:description", route.description],
    ...createSocialImageMetadata(route.slug, title),
  ];
  for (const [attribute, name, content] of metadata) {
    document.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`)?.setAttribute("content", content);
  }
  document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.setAttribute("href", canonicalUrl);
};

const syncOpenGraphAlternates = (localeCode: string, includeAlternates: boolean) => {
  for (const element of document.querySelectorAll('meta[property="og:locale:alternate"]')) element.remove();
  if (!includeAlternates) return;
  for (const locale of workflowOgLocales(localeCode).alternates) {
    const element = document.createElement("meta");
    element.setAttribute("property", "og:locale:alternate");
    element.setAttribute("content", locale);
    document.head.append(element);
  }
};

const syncWorkflowAlternateLinks = (
  route: WorkflowSeoMetadataRoute,
  localeCode: string,
  includeWorkflowLinks: boolean,
) => {
  for (const element of document.querySelectorAll('link[rel="alternate"]')) element.remove();
  if (!includeWorkflowLinks) return;
  const baseSlug = route.baseSlug ?? route.slug;
  for (const alternate of workflowLanguageAlternates(baseSlug)) {
    const link = document.createElement("link");
    link.setAttribute("rel", "alternate");
    link.setAttribute("hreflang", alternate.hreflang);
    link.setAttribute("href", `https://rom-weaver.com/${alternate.slug}`);
    document.head.append(link);
  }
  // Localized tool pages have no Markdown twin (localized guides stay in docs).
  if (localeCode !== "en") return;
  const markdown = document.createElement("link");
  markdown.setAttribute("rel", "alternate");
  markdown.setAttribute("type", "text/markdown");
  markdown.setAttribute("href", `/${baseSlug || "index"}.md`);
  document.head.append(markdown);
};

const syncWorkflowStructuredData = (data: object) => {
  const [existing, ...extras] = Array.from(
    document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]'),
  );
  for (const element of extras) element.remove();
  const script = existing ?? document.createElement("script");
  script.type = "application/ld+json";
  script.textContent = JSON.stringify(data);
  if (!existing) document.head.append(script);
};

const syncWorkflowSeoMetadata = (
  view: WebappView,
  workflowEntry: WebappRootProps["workflowEntry"],
  activeToolLocale = readActiveToolLocale(),
) => {
  if (view === "docs") return;
  for (const element of document.querySelectorAll(
    'meta[property="og:locale:alternate"], meta[property="article:modified_time"]',
  )) {
    element.remove();
  }
  if (view === "whats-new") {
    updateWorkflowHeadMetadata(WHATS_NEW_ROUTE, "en");
    syncWorkflowAlternateLinks(WHATS_NEW_ROUTE, "en", false);
    syncWorkflowStructuredData(createWhatsNewStructuredData(WHATS_NEW_ROUTE));
    return;
  }
  const localeCode = activeToolLocale;
  let baseRoute: { title: string; description: string; slug: string } | undefined =
    WORKFLOW_SEO_ROUTES[view as keyof typeof WORKFLOW_SEO_ROUTES];
  const entry = activeWorkflowEntry(view, workflowEntry);
  if (entry) baseRoute = WORKFLOW_ENTRY_ROUTES[entry];
  if (!baseRoute) {
    const tab = WORKFLOW_TABS.find((entry) => entry.id === view);
    document.title = withChannelBadge(tab ? `${tab.label} | ROM Weaver` : "ROM Weaver", CHANNEL_BADGE);
    return;
  }
  const route = createLocalizedWorkflowRoute(baseRoute, localeCode);
  updateWorkflowHeadMetadata(route, localeCode);
  syncOpenGraphAlternates(localeCode, true);
  syncWorkflowAlternateLinks(route, localeCode, true);
  syncWorkflowStructuredData(createWorkflowStructuredData(route, (route.baseSlug ?? route.slug) === ""));
};

// On a 404 page no view is on screen, so the Emulator MUST still be opened when it is chosen.
const remoteFileOrigin = (currentView: WebappRootProps["state"]["currentView"], notFound: boolean | undefined) =>
  notFound ? "home" : currentView;

type WebappRootPageDrop = {
  drop: PageFileDrop;
  view: WebappRootProps["state"]["currentView"];
};

/* "auto" must resolve exactly the way the runtime and the Threads setting's
   `auto (N)` placeholder resolve it - raw hardwareConcurrency disagrees with
   both (it ignores the 4-thread floor and the non-isolated 1-thread case). */
const resolveThreads = (threads?: unknown): number => {
  const numeric = typeof threads === "number" ? threads : Number.parseInt(String(threads || ""), 10);
  if (Number.isFinite(numeric) && numeric >= 1) return numeric;
  return getDefaultBrowserThreadCount();
};

/* Entry animations (card-in / panel-in / …) must play once per mount, never
   when a hidden tab is re-shown (display:none -> block restarts CSS
   animations). Lock each as it finishes, exactly like the prototype. */
const ENTRY_ANIMATIONS = new Set(["card-in", "panel-in", "drop-in", "chip-in", "fault-in", "trace-in"]);

const useEntryAnimationLock = () => {
  useEffect(() => {
    const lock = (event: AnimationEvent) => {
      if (ENTRY_ANIMATIONS.has(event.animationName) && event.target instanceof HTMLElement)
        event.target.style.animation = "none";
    };
    document.addEventListener("animationend", lock);
    return () => document.removeEventListener("animationend", lock);
  }, []);
};

/* Mode switches crossfade flat - shared with the forms' empty-bench
   transition so all layout swaps use one mechanism. */
const selectViewWithTransition = (select: () => void) => runFlatViewTransition(select, "vt-mode");

/** Reset is a labelled, contextual workflow action now, not a global icon. */
const ResetButton = ({ onReset }: { onReset: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <button aria-label={localizer.message("ui.settings.reset")} className="reset-btn" onClick={onReset} type="button">
      <RotateCcw aria-hidden="true" />
      <span>{localizer.message("ui.settings.reset")}</span>
    </button>
  );
};

/** The workflow panel's heading controls, refitted to the room beside the first step's title. */
const WorkflowPanelHead = ({ children, threads }: { children: React.ReactNode; threads: boolean }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (ref.current ? observePanelHeadFit(ref.current) : undefined), []);
  return (
    <div className="workflow-panel-head" data-threads={threads ? "" : undefined} ref={ref}>
      {children}
    </div>
  );
};

/** File-detail switch for the workflow panel's step 1 heading band. */
const PanelViewToggle = ({ detailed, onChange }: { detailed: boolean; onChange: (enabled: boolean) => void }) => {
  const localizer = useUiLocalizer();
  const simpleLabel = localizer.message("ui.view.simple");
  const detailedLabel = localizer.message("ui.view.detailed");
  // A label click flips its switch, so stop a press on the word already on.
  const keepCurrentSide = (event: React.MouseEvent<HTMLLabelElement>) => {
    // A scripted click, such as one replayed after hydration, has no position to read.
    if (event.detail === 0 || event.target instanceof HTMLInputElement) return;
    const detailedSide = event.currentTarget.querySelector("span:last-child")?.getBoundingClientRect();
    // The compact switch hides one word, and then a press anywhere flips it.
    const simpleSide = event.currentTarget.querySelector("span")?.getBoundingClientRect();
    if (!(simpleSide?.width && detailedSide?.width)) return;
    const pressedDetailed = event.clientX >= detailedSide.left;
    if (pressedDetailed === detailed) event.preventDefault();
  };
  // The switch keeps one accessible name; its checked state carries on/off.
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: quality-reason: The input inside takes the keys; this only filters pointer presses.
    <label className="panel-view-toggle view-switch" onClick={keepCurrentSide}>
      <input
        aria-checked={detailed}
        aria-label={`${simpleLabel} / ${detailedLabel}`}
        checked={detailed}
        onChange={(event) => onChange(event.currentTarget.checked)}
        role="switch"
        type="checkbox"
      />
      <span data-current={detailed ? undefined : ""}>{simpleLabel}</span>
      <span data-current={detailed ? "" : undefined}>{detailedLabel}</span>
    </label>
  );
};

/** The page's thread count, a Detailed view control. Simple keeps it mounted but hidden
 * so the prerendered node survives hydration and the parser-time resolver can fill it. */
const PanelThreadCount = ({
  count,
  hidden,
  onOpenThreads,
  onPreloadSettings,
}: {
  count: number;
  hidden: boolean;
  onOpenThreads: () => void;
  onPreloadSettings?: () => void;
}) => {
  const localizer = useUiLocalizer();
  const singular = localizer.message("ui.env.thread");
  const plural = localizer.message("ui.env.threads");
  return (
    <button
      aria-haspopup="dialog"
      className="panel-threads-btn"
      data-thread-plural={plural}
      data-thread-singular={singular}
      hidden={hidden}
      onClick={onOpenThreads}
      onFocus={onPreloadSettings}
      onPointerDown={onPreloadSettings}
      onPointerEnter={onPreloadSettings}
      type="button"
    >
      <Cpu aria-hidden="true" className="panel-threads-icon" />
      <span className="panel-threads-text">
        <span className="panel-threads-count">{count}</span>{" "}
        <span className="panel-threads-word">{count === 1 ? singular : plural}</span>
      </span>
    </button>
  );
};

const PageFooter = () => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  return (
    <footer className="page-footer">
      <span>{localizer.message("ui.footer.local")}</span>
      <span className="page-footer-links">
        <a className="page-footer-link" href={appPathHref(ABOUT_URL, appBaseUrl)}>
          {localizer.message("ui.footer.about")}
        </a>
        <a className="page-footer-link" href={appPathHref(PRIVACY_URL, appBaseUrl)}>
          {localizer.message("ui.footer.privacy")}
        </a>
      </span>
    </footer>
  );
};

/* While a picked or dropped selection is read and handed to its workflow, the
   veil stays up and says where the files are going. */
type DropRouting = { phase: "reading"; selection: number } | { phase: "opening"; view: WebappView };
// Long enough to read the destination over the newly opened workflow.
const DROP_ROUTING_HOLD_MS = 800;

const DropVeil = ({ dragging, routing }: { dragging: boolean; routing: DropRouting | null }) => {
  const localizer = useUiLocalizer();
  // The veil fades out after routing ends; keep its last words until the next
  // drag so the fade never flashes back to "Release to add files".
  const lastRoutingRef = useRef(routing);
  if (routing) lastRoutingRef.current = routing;
  else if (dragging) lastRoutingRef.current = null;
  const shown = lastRoutingRef.current;
  const destination = shown?.phase === "opening" ? WORKFLOW_TABS.find((tab) => tab.id === shown.view) : undefined;
  const phaseKey = shown?.phase === "reading" ? `reading-${shown.selection}` : (destination?.id ?? "release");
  const page = destination?.labelId ? localizer.message(destination.labelId) : destination?.label;
  const opening = destination ? localizer.message("ui.drop.opening", { page }) : "";
  let announcement = "";
  if (routing?.phase === "reading") announcement = localizer.message("ui.drop.staging");
  else if (routing) announcement = opening;
  return (
    <>
      <div aria-hidden="true" className="dropveil">
        {/* Each selection replays the reading delay, even after a previous read finished. */}
        <span className={shown?.phase === "reading" ? "dropveil-text is-reading" : "dropveil-text"} key={phaseKey}>
          {destination ? (
            destination.icon
          ) : (
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M9 3 3 9l12 12 6-6Z" />
              <path d="m9 8.5 2 2m-4 1 2 2m3-7 2 2" />
            </svg>
          )}
          <span>
            {destination
              ? opening
              : localizer.message(shown?.phase === "reading" ? "ui.drop.staging" : "ui.drop.release")}
          </span>
        </span>
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>
    </>
  );
};

/**
 * Activity-store subscribers live OUTSIDE the root component: the stage line
 * updates on every progress tick, and re-rendering the whole workbench per
 * tick makes the weave animations stutter during extraction.
 */
const ActivityWakeLock = ({ pageHasPendingChanges }: { pageHasPendingChanges: boolean }) => {
  const activity = useSyncExternalStore(subscribeWorkbenchActivity, getWorkbenchActivity, getWorkbenchActivity);
  useScreenWakeLock(pageHasPendingChanges || activity.state === "running" || activity.state === "staging");
  return null;
};

const ActivityFinishMarker = () => {
  const activity = useSyncExternalStore(subscribeWorkbenchActivity, getWorkbenchActivity, getWorkbenchActivity);
  // The bench settles out of a run (running/staging → ready/done) on the commit batched with the result
  // render. Close the perceived-latency tail (romweaver:after-finish) on the paint that reveals the result;
  // skipping the in-progress states avoids firing on an intermediate step of a multi-step action (e.g. a ROM
  // load's extract before its checksum).
  const settled = activity.state !== "running" && activity.state !== "staging";
  useEffect(() => {
    if (settled) markResultPaintedAfterFinish();
  });
  return null;
};

/** Presses Find's own shortcut, which opens the top bar's box or the phone Menu's. */
const openFind = () => {
  document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "/" }));
};

// The address of a 404 page does not change while it is shown.
const subscribeNever = () => () => undefined;

const NotFoundPage = ({ onSelectTab }: { onSelectTab: (id: string) => void }) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  // One 404 document serves every address. Hydration reads the general page, and the docs version follows it.
  const missingGuide = useSyncExternalStore(
    subscribeNever,
    () => window.location.pathname.startsWith(`${appPathHref("docs", appBaseUrl)}/`),
    () => false,
  );
  const homeLink = (
    <a
      className={`btn ${missingGuide ? "ghost" : "primary"} not-found-home`}
      href={appPathHref("apply-rom-patches", appBaseUrl)}
      key="home"
    >
      <House aria-hidden="true" />
      {localizer.message("ui.nav.tool.apply")}
    </a>
  );
  const docsLink = (
    <a
      className={`btn ${missingGuide ? "primary" : "ghost"} not-found-docs`}
      href={appPathHref("docs", appBaseUrl)}
      key="docs"
    >
      <BookOpen aria-hidden="true" />
      {localizer.message("ui.notFound.browseDocs")}
    </a>
  );
  const searchButton = (
    <button className="btn ghost not-found-search" key="search" onClick={openFind} type="button">
      <Search aria-hidden="true" />
      {localizer.message("ui.notFound.search")}
    </button>
  );
  return (
    <section aria-labelledby="not-found-title" className="not-found-page">
      <div className="not-found-content">
        <h1 aria-label={localizer.message("ui.notFound.heading")} className="not-found-title" id="not-found-title">
          <span aria-hidden="true" className="not-found-code">
            404
          </span>
          <span aria-hidden="true" className="not-found-label">
            {localizer.message("ui.notFound.label")}
          </span>
        </h1>
        <p className="not-found-copy">
          {localizer.message(missingGuide ? "ui.notFound.docsCopy" : "ui.notFound.copy")}
        </p>
        <div className="not-found-actions">
          {missingGuide ? [docsLink, searchButton, homeLink] : [homeLink, docsLink]}
        </div>
        <RelatedStrip entryKey="not-found" onSelectTab={onSelectTab} />
      </div>
    </section>
  );
};

const isUpdateBannerOpen = ({
  previewRuntimeState,
  previewUpdateDismissed,
  updateDismissed,
  updateReady,
}: {
  previewRuntimeState: ReturnType<typeof useOfflineStatus>["previewRuntimeState"];
  previewUpdateDismissed: boolean;
  updateDismissed: boolean;
  updateReady: boolean;
}) =>
  previewRuntimeState === null
    ? updateReady && !updateDismissed
    : previewRuntimeState === "update" && !previewUpdateDismissed;

const hasPendingChanges = (state: WebappRootProps["state"]) =>
  shouldWarnBeforeUnload({
    creatorState: state.creatorSession,
    outputState: state.patcherSession,
    patchStackState: { items: Array.from({ length: state.patcherSession.patchCount }) },
    patcherFormEdited: !!(state.patcherSession.outputName.trim() || state.patcherSession.outputCompression !== "none"),
    romFilePresent: state.patcherSession.romFilePresent,
    ppfUndoActive: state.ppfUndoSession?.active ?? false,
    playlistActive: state.playlistSession?.active ?? false,
    compressActive: state.compressSession?.active ?? false,
    convertActive: state.convertSession?.active ?? false,
    saveEditorActive: state.saveEditorSession?.active ?? false,
    trimState: state.trimSession,
  });

/** The cheat page owns its mode; elsewhere a `?mode=` request picks it. */
const resolveCreatorEntry = (
  creatorMode: NonNullable<WebappRootProps["creatorMode"]> | null,
  workflowEntry: WebappRootProps["workflowEntry"],
) => (workflowEntry === "create-rom-cheat-patch" ? "cheats" : (creatorMode ?? undefined));

const urlSessionRequest = (urlSession: WebappRootProps["urlSession"], notFound: boolean) =>
  notFound ? null : (urlSession?.request ?? null);

/** What the Apply page holds. The stored patcher session cannot tell, because Weave writes to it too. */
const useApplyBench = (actions: WebappRootProps["actions"]) => {
  const [romCount, setRomCount] = useState(0);
  const [patchCount, setPatchCount] = useState(0);
  const { onPatcherInputsChange, onPatcherPatchesChange } = actions;
  const onInputsChange = useCallback<typeof onPatcherInputsChange>(
    (inputs) => {
      setRomCount(inputs.length);
      onPatcherInputsChange(inputs);
    },
    [onPatcherInputsChange],
  );
  const onPatchesChange = useCallback<typeof onPatcherPatchesChange>(
    (patches) => {
      setPatchCount(patches.length);
      onPatcherPatchesChange(patches);
    },
    [onPatcherPatchesChange],
  );
  // A cleared form remounts empty without reporting it.
  const markEmpty = useCallback(() => {
    setRomCount(0);
    setPatchCount(0);
  }, []);
  return { isEmpty: !(romCount || patchCount), markEmpty, onInputsChange, onPatchesChange };
};

const renderAgentApproval = (dialog: WebappRootProps["agentApprovalDialog"]) =>
  dialog ? (
    <ConfirmDialog
      body={dialog.state.message}
      cancelLabel={dialog.state.cancelLabel}
      confirmLabel={dialog.state.confirmLabel}
      onCancel={dialog.onCancel}
      onConfirm={dialog.onConfirm}
      open={dialog.state.open}
      title={dialog.state.title}
    />
  ) : null;

/** Save backups belong to no workflow, so they are taken out of the drop. */
const splitSaveBackups = (dropped: File[]) => {
  const backups = dropped.filter((file) => isEmulatorSaveExportName(file.name));
  const files = backups.length ? dropped.filter((file) => !backups.includes(file)) : dropped;
  return { backups, files };
};

const translatedGuideLocale = (view: WebappView, docsSlug: string) =>
  view === "docs" ? docLocale(docsSlug) : undefined;

const usesThreads = (view: WebappView) =>
  view === "weave" || view === "patcher" || view === "creator" || view === "trim";

/** Checksum has its own switch in its form. The others show the same cards in both views. */
const VIEWS_WITHOUT_TOGGLE: ReadonlySet<WebappView> = new Set([
  "checksum",
  "compress",
  "convert",
  "extract",
  "playlist",
  "ppf-undo",
]);

const appClassName = (pageDragging: boolean, dropRouting: DropRouting | null) =>
  `rw-app${pageDragging ? " rw-page-dragging" : ""}${dropRouting ? " rw-drop-routing" : ""}`;

const AlternateConfirmButton = ({ label, onClick }: { label: string | undefined; onClick: () => void }) =>
  label ? (
    <button className="btn danger" onClick={onClick} type="button">
      <Trash2 aria-hidden="true" />
      {label}
    </button>
  ) : null;

function WebappRoot({
  state,
  pageUpdate,
  confirmationDialog,
  agentApprovalDialog,
  actions,
  serviceWorkerCache,
  urlSession,
  docsSlug = "docs",
  workflowEntry = null,
  creatorMode = null,
  requestedOutput = null,
  notFound: initiallyNotFound = false,
}: WebappRootProps) {
  const [recoveredDrop, setRecoveredDrop] = useState(false);
  const notFound = initiallyNotFound && !recoveredDrop;
  const resolvedAssetBaseUrl = useAppBaseUrl();
  const activeToolLocale = readActiveToolLocale();
  useEntryAnimationLock();
  useEffect(() => {
    if (notFound) return;
    syncWorkflowSeoMetadata(state.currentView, workflowEntry, activeToolLocale);
  }, [activeToolLocale, notFound, state.currentView, workflowEntry]);
  const {
    changePreviewRuntimeState,
    previewOfflineProgress,
    previewRuntimeState,
    previewUpdateDismissed,
    setPreviewUpdateDismissed,
  } = useOfflineStatus();
  // Route mid-command wasm host selection prompts to the visible tab's form. All
  // forms stay mounted, so without this the last-mounted form would own prompts.
  useEffect(() => {
    if (notFound) return;
    setActiveSelectionForm(
      state.currentView === "docs" || state.currentView === "whats-new" ? undefined : state.currentView,
    );
  }, [notFound, state.currentView]);
  const [updateDismissed, setUpdateDismissed] = useState(readUpdateDismissed);
  const updateReadyOpen = isUpdateBannerOpen({
    previewRuntimeState,
    previewUpdateDismissed,
    updateDismissed,
    updateReady: pageUpdate.ready,
  });
  const updatedSince = useUpdatedSince(state.currentView);
  const dismissUpdateBanner = () => {
    if (previewRuntimeState !== null) {
      setPreviewUpdateDismissed(true);
      return;
    }
    setUpdateDismissed(true);
    writeUpdateDismissed();
  };
  const pendingViewRef = useRef<WebappView | null>(null);
  // Workflow forms keep their local state (staged files, validated patches,
  // finished outputs) in component state, so unmounting on tab switch would
  // silently discard the user's work. Each form mounts on first visit and then
  // stays mounted but hidden, which preserves state across tab switches.
  const applyBench = useApplyBench(actions);
  const { markEmpty: markApplyEmpty } = applyBench;
  const [visitedViews, setVisitedViews] = useState<readonly WebappView[]>([state.currentView]);
  const [identifyLookupRequest, setIdentifyLookupRequest] = useState<RomLookupResultRequest>();
  const identifyLookupIdRef = useRef(0);
  const [applyRomLookupRequest, setApplyRomLookupRequest] = useState<RomLookupResultRequest>();
  const applyRomLookupIdRef = useRef(0);
  const currentViewRef = useRef(state.currentView);
  const openedViewRef = useRef(state.currentView);
  currentViewRef.current = state.currentView;
  const [pageDrops, setPageDrops] = useState<WebappRootPageDrop[]>([]);
  const pageDrop = pageDrops[0];
  const pendingDropsRef = useRef(new Map<number, () => void>());
  const routingQueueRef = useRef(Promise.resolve());
  const routingGenerationRef = useRef(0);
  const routingSelectionRef = useRef(0);
  const routeChoiceRef = useRef<(() => void) | null>(null);
  const pageDropIdRef = useRef(0);
  const [dropRoute, setDropRoute] = useState<DropRouteRequest | null>(null);
  const [saveImport, setSaveImport] = useState<EmulatorSaveImportRequest | null>(null);
  const clearSaveImport = useCallback(() => setSaveImport(null), []);
  const [dropRouting, setDropRouting] = useState<DropRouting | null>(null);
  const dropRoutingTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelFileRouting = useCallback(() => {
    discardShellSelections();
    clearTimeout(dropRoutingTimerRef.current);
    setDropRouting(null);
    routingGenerationRef.current += 1;
    routingQueueRef.current = Promise.resolve();
    for (const resolve of pendingDropsRef.current.values()) resolve();
    pendingDropsRef.current.clear();
    routeChoiceRef.current?.();
    routeChoiceRef.current = null;
    setPageDrops([]);
    setDropRoute(null);
    clearRemoteChoice();
  }, []);
  useEffect(() => {
    const handleSoftNavigation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      const current = new URL(window.location.href);
      const destination = getSoftNavigationUrl(event, anchor, current);
      if (destination && (destination.pathname !== current.pathname || destination.search !== current.search)) {
        cancelFileRouting();
      }
    };
    window.addEventListener("popstate", cancelFileRouting);
    document.addEventListener("click", handleSoftNavigation, true);
    return () => {
      window.removeEventListener("popstate", cancelFileRouting);
      document.removeEventListener("click", handleSoftNavigation, true);
    };
  }, [cancelFileRouting]);
  const enqueuePageDrop = useCallback(
    ({ view, ...drop }: { view: WebappView } & Omit<PageFileDrop, "id" | "onConsumed">) =>
      new Promise<void>((resolve) => {
        pageDropIdRef.current += 1;
        const id = pageDropIdRef.current;
        pendingDropsRef.current.set(id, resolve);
        const onConsumed = () => {
          pendingDropsRef.current.delete(id);
          setPageDrops((previous) => previous.filter((entry) => entry.drop.id !== id));
          resolve();
        };
        setPageDrops((previous) => [...previous, { view, drop: { ...drop, id, onConsumed } }]);
      }),
    [],
  );
  useEffect(
    () => () => {
      discardShellSelections();
      routingGenerationRef.current += 1;
      for (const resolve of pendingDropsRef.current.values()) resolve();
      pendingDropsRef.current.clear();
      routeChoiceRef.current?.();
    },
    [],
  );
  // Sets the veil's routing phase; a hold clears it after that many ms.
  const showDropRouting = useCallback((routing: DropRouting | null, holdMs?: number) => {
    clearTimeout(dropRoutingTimerRef.current);
    setDropRouting(routing);
    if (routing && holdMs !== undefined) {
      dropRoutingTimerRef.current = setTimeout(() => setDropRouting(null), holdMs);
    }
  }, []);
  useEffect(() => () => clearTimeout(dropRoutingTimerRef.current), []);
  const threads = state.settings.threads;
  const threadCount = resolveThreads(threads);
  useLayoutEffect(() => notifyGuidedSampleView(state.currentView), [state.currentView]);
  useLayoutEffect(() => {
    document.documentElement.dataset.alphaToolsEnabled = state.settings.alphaToolsEnabled ? "true" : "false";
  }, [state.settings.alphaToolsEnabled]);
  // Hydration reads the prerendered language from `data-shell-language`, or `lang` without it.
  // `lang` MUST change only after mount, and a translated guide keeps its own language.
  const guideLocale = translatedGuideLocale(state.currentView, docsSlug);
  useLayoutEffect(() => {
    document.documentElement.lang = guideLocale ?? workflowHtmlLang(state.settings.language);
  }, [guideLocale, state.settings.language]);
  useLayoutEffect(() => {
    document.documentElement.dataset.onboardingEnabled = state.settings.onboardingEnabled ? "true" : "false";
  }, [state.settings.onboardingEnabled]);
  useEffect(() => {
    if (notFound) return;
    let cancelled = false;
    const preloadDialogsWhenIdle = () => {
      if (cancelled) return;
      void loadLogDialog().catch(() => undefined);
      void loadSettingsPanel().catch(() => undefined);
    };
    const scheduleDialogPreload = () => {
      if (cancelled) return;
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(preloadDialogsWhenIdle, { timeout: 2000 });
      } else {
        window.setTimeout(preloadDialogsWhenIdle, 0);
      }
    };
    // A guide and the landing page never reach the ROM engine, so they warm the
    // dialogs only and leave the runtime preload to the workflow tabs. Preloading
    // here compiles the WASM module and starts both WASI worker pools, which lands
    // on the main thread right after first paint and blocks it; the workflow tab
    // the visitor clicks through to preloads the same runtime, memoized, so the
    // engine is still warmed exactly once.
    let cancelPreload: () => void = () => undefined;
    if (state.currentView === "docs" || state.currentView === "home") {
      scheduleDialogPreload();
    } else {
      cancelPreload = scheduleBrowserRuntimePreload(() => {
        if (cancelled) return;
        void preloadBrowserRuntime({ saves: state.currentView === "save-editor", threads }).then(scheduleDialogPreload);
      });
    }
    return () => {
      cancelled = true;
      cancelPreload();
    };
  }, [notFound, state.currentView, threads]);
  const {
    changeSetting,
    closeDialog,
    closeDialogForNavigation,
    handleDialogTabChange,
    logOpen,
    logTab,
    openAboutTab,
    openLogsTab,
    openSettingsTab,
    openStatusTab,
    openStorageTab,
    preloadLogDialog,
    preloadSettingsPanel,
    settingsFocusHint,
  } = useUnifiedDialog(actions, state);
  // A backup the dialog closed on before Saves & storage mounted MUST NOT import on a later visit.
  const logWasOpenRef = useRef(false);
  useEffect(() => {
    if (logWasOpenRef.current && !logOpen) setSaveImport(null);
    logWasOpenRef.current = logOpen;
  }, [logOpen]);
  /* Every workflow the user has visited stays mounted, so a single page drop
     would otherwise reach all of them at once - two forms staging the same file
     and overwriting each other's activity-store entry. The drop goes ONLY to the
     view it was made on, and only while that view is still the current one. */
  const pageDropFor = (view: WebappView) =>
    pageDrop && pageDrop.view === view && state.currentView === view ? pageDrop.drop : null;
  const openWhatsNew = useCallback(() => {
    cancelFileRouting();
    pendingViewRef.current = null;
    selectViewWithTransition(() => actions.onSelectView("whats-new"));
  }, [actions, cancelFileRouting]);
  // One identity per base, so Find's index is not rebuilt on every render.
  const mastheadTabs = useMemo(
    () => WORKFLOW_TABS.map((tab) => ({ ...tab, href: appPathHref(tab.href, resolvedAssetBaseUrl, activeToolLocale) })),
    [activeToolLocale, resolvedAssetBaseUrl],
  );

  const mastheadEntryLinks = useMemo(
    () => resolveEntryLinks(resolvedAssetBaseUrl, activeToolLocale),
    [activeToolLocale, resolvedAssetBaseUrl],
  );

  // The settings console draws its own copy of the phone dock: a modal makes the real one inert.
  const dockTabs = useMemo(() => mastheadTabs.filter((tab) => tab.dock && !tab.alpha), [mastheadTabs]);

  // The nav's own tab switch. Shared with the related-links strips (workflow
  // results, the docs footer, the not-found page) so every "go here next"
  // affordance in the app resolves through this one router.
  const handleSelectTab = useCallback(
    (id: string) => {
      cancelFileRouting();
      if (notFound) {
        if (id === "home") {
          window.location.assign(appHomeHref(resolvedAssetBaseUrl));
          return;
        }
        // The nav can also reach a view with no WorkflowTab entry (What's
        // new), so it falls back to the id itself as the slug.
        const href = WORKFLOW_TABS.find((tab) => tab.id === id)?.href ?? id;
        if (href) window.location.assign(appPathHref(href, resolvedAssetBaseUrl));
        return;
      }
      const view = id as WebappRootProps["state"]["currentView"];
      if (view === "test") requestEmulatorStartFromUserAction();
      if (view === "docs") {
        // Keep the current panel visible until the lazy Docs route is ready;
        // switching first leaves its navigation bar absent for one frame.
        const startingView = currentViewRef.current;
        pendingViewRef.current = view;
        void preloadWorkflowRoute(view).then(() => {
          if (pendingViewRef.current !== view || currentViewRef.current !== startingView) return;
          pendingViewRef.current = null;
          selectViewWithTransition(() => actions.onSelectView(view));
        });
        return;
      }
      pendingViewRef.current = null;
      selectViewWithTransition(() => actions.onSelectView(view, { leaveEntryPage: true }));
    },
    [actions, cancelFileRouting, notFound, resolvedAssetBaseUrl],
  );

  // URL-session sources land in the matching workflow's drop pipeline exactly
  // like a page-level drop (classification and routing stay Rust-driven).
  const deliverUrlSessionFiles = useCallback(
    (files: File[], linkedRom?: PageFileDrop["linkedRom"]) => {
      const isWeave = urlSession?.request?.kind === "weave";
      // A weave link opened on the Emulator page asks to play it.
      const play = isWeave && openedViewRef.current === "test";
      const sessionView = isWeave && !play ? "weave" : "patcher";
      actions.onSelectView(sessionView);
      cancelFileRouting();
      return enqueuePageDrop({ view: sessionView, files, playWeave: play, linkedRom });
    },
    [actions, cancelFileRouting, enqueuePageDrop, urlSession?.request?.kind],
  );
  const leaveOutLinkedRomRef = useRef<() => void>(() => undefined);
  // A `?rom=`/`?patch=` link can take minutes. Files the visitor dropped meanwhile go first, and their ROM stays.
  const deliverLinkedFiles = useCallback(
    async (files: File[]) => {
      const request = urlSession?.request;
      if (request?.kind !== "direct") {
        void deliverUrlSessionFiles(files);
        return;
      }
      let earlier: Promise<void> | undefined;
      while (earlier !== routingQueueRef.current) {
        earlier = routingQueueRef.current;
        await earlier.catch(() => undefined);
      }
      const [rom] = files;
      const linkedRom =
        request.romUrl && rom ? { file: rom, onLeftOut: () => leaveOutLinkedRomRef.current() } : undefined;
      await deliverUrlSessionFiles(files, linkedRom);
    },
    [deliverUrlSessionFiles, urlSession?.request],
  );
  // Hands a routed drop to its workflow exactly like a page-level drop on that tab.
  const deliverDrop = useCallback(
    async (
      view: WebappView,
      files: File[],
      dropOptions: Pick<PageFileDrop, "requestedFormat" | "playWeave" | "convertMode"> = {},
    ) => {
      setDropRoute(null);
      if (!files.length) return;
      const finishChoice = routeChoiceRef.current;
      routeChoiceRef.current = null;
      logger.debug("delivering routed drop", { count: files.length, from: currentViewRef.current, view });
      if (view === "test" && currentViewRef.current !== view) requestEmulatorStartFromUserAction();
      if (notFound) {
        setRecoveredDrop(true);
        actions.onSelectView(view);
      } else if (currentViewRef.current !== view) {
        pendingViewRef.current = null;
        const generation = routingGenerationRef.current;
        selectViewWithTransition(() => {
          if (generation === routingGenerationRef.current) actions.onSelectView(view);
        });
      }
      await enqueuePageDrop({ view, files, ...dropOptions });
      finishChoice?.();
    },
    [actions, enqueuePageDrop, notFound],
  );
  const sendFiles = useMemo<SendFiles>(
    () => ({ applyIsFree: applyBench.isEmpty, send: (view, files) => void deliverDrop(view, files) }),
    [applyBench.isEmpty, deliverDrop],
  );
  // A 404 page's tab switch loads a new page, which would drop the server game asked for.
  const selectRemoteFileTab = useCallback(
    (view: WebappView) => {
      if (!notFound) {
        handleSelectTab(view);
        return;
      }
      if (view === "test") requestEmulatorStartFromUserAction();
      setRecoveredDrop(true);
      actions.onSelectView(view);
    },
    [actions, handleSelectTab, notFound],
  );
  // Saves dropped with a weave: Apply would take them for ROMs, so the Emulator names them instead.
  const [skippedSaves, setSkippedSaves] = useState<string[]>([]);
  const clearSkippedSaves = useCallback(() => setSkippedSaves([]), []);
  // A weave is played by Apply, which builds it and then opens the Emulator.
  const startWeavePlay = useCallback(
    (files: File[]) => {
      // Called while the visitor's tap still counts, so WebKit lets the game start with sound.
      prepareEmulatorAudioContext();
      void deliverDrop("patcher", files, { playWeave: true });
    },
    [deliverDrop],
  );
  /** Plays a weave the visitor just brought, and names the saves left out of it. */
  const playWeave = useCallback(
    (files: File[]) => {
      const saves = files.filter((file) => isSaveFileName(file.name));
      setSkippedSaves(saves.map((file) => file.name));
      startWeavePlay(files.filter((file) => !saves.includes(file)));
    },
    [startWeavePlay],
  );
  // Takes files to the page the visitor chose for them.
  const openChosenFiles = useCallback(
    (view: WebappView, files: File[], entries?: DropEntry[]) => {
      // Emulate on a weave builds it in Apply first.
      if (view === "test" && countDropEntries(entries ?? files).weaves > 0) playWeave(files);
      else void deliverDrop(view, files, { convertMode: chosenConvertMode(view, files) });
    },
    [deliverDrop, playWeave],
  );
  // Opens the drop's workflow, or asks the visitor where to send it when unclear.
  const routeDroppedFiles = useCallback(
    async ({
      files,
      from,
      generation,
      guideDestination,
      guideFiles,
      requestedFormat,
      routeVeil,
    }: {
      files: File[];
      from: WebappView;
      generation: number;
      guideDestination?: GuideDestination;
      guideFiles?: GuideFiles;
      requestedFormat?: string;
      routeVeil: typeof showDropRouting;
    }) => {
      const routed = await planRoutedDrop(files, guideDestination, guideFiles);
      if (generation !== routingGenerationRef.current) return;
      const wrongPage = isWrongPageDrop(
        from,
        files.map((file) => ({ name: file.name })),
      );
      // Someone already on a tool is asked before it changes, even when only one other tool fits.
      if (routed.openView && !wrongPage) {
        const view = routed.openView;
        routeVeil({ phase: "opening", view });
        await preloadWorkflowRoute(view).catch(() => undefined);
        if (generation !== routingGenerationRef.current) return;
        routeVeil({ phase: "opening", view }, DROP_ROUTING_HOLD_MS);
        await deliverDrop(
          view,
          files,
          view === guideDestination ? { convertMode: chosenConvertMode(view, files), requestedFormat } : {},
        );
        return;
      }
      routeVeil(null);
      if (!routed.hasDestination) return;
      pageDropIdRef.current += 1;
      setDropRoute({
        chooseDestination: true,
        conversion: routed.conversion ?? undefined,
        entries: routed.entries,
        files,
        from,
        id: pageDropIdRef.current,
        wrongPage,
      });
      await new Promise<void>((resolve) => {
        routeChoiceRef.current = resolve;
      });
    },
    [deliverDrop],
  );
  useEffect(() => setTestOriginalHandler((files) => void deliverDrop("test", files)), [deliverDrop]);
  const routeFiles = useCallback(
    (
      selected: File[] | Promise<File[]>,
      directView?: WebappView,
      guideDestination?: GuideDestination,
      guideFiles?: GuideFiles,
      requestedFormat?: string,
    ) => {
      const from = currentViewRef.current;
      const generation = routingGenerationRef.current;
      const selection = ++routingSelectionRef.current;
      const routeVeil: typeof showDropRouting = (routing, holdMs) => {
        if (selection === routingSelectionRef.current && generation === routingGenerationRef.current) {
          showDropRouting(routing, holdMs);
        }
      };
      const deliverFiles = async (files: File[]) => {
        if (!files.length) {
          routeVeil(null);
          return;
        }
        if (directView) {
          routeVeil(null);
          await enqueuePageDrop({ view: directView, files });
          return;
        }
        await routeDroppedFiles({
          files,
          from,
          generation,
          guideDestination,
          guideFiles,
          requestedFormat,
          routeVeil,
        });
      };
      const importBackups = (backups: File[]) => {
        logger.debug("importing dropped save backups", { names: backups.map((file) => file.name) });
        pageDropIdRef.current += 1;
        setSaveImport({ files: backups, id: pageDropIdRef.current });
        openStorageTab();
      };
      routeVeil({ phase: "reading", selection });
      const delivery = routingQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          if (generation !== routingGenerationRef.current) return;
          const dropped = await selected;
          if (generation !== routingGenerationRef.current) return;
          if (!dropped.length) {
            routeVeil(null);
            return;
          }
          // Saves & storage imports the backups once the rest of the drop is routed. Two dialogs then never open
          // at once.
          const { backups, files } = splitSaveBackups(dropped);
          try {
            await deliverFiles(files);
          } finally {
            if (backups.length && generation === routingGenerationRef.current) importBackups(backups);
          }
        })
        .catch((error: unknown) => {
          routeVeil(null);
          throw error;
        });
      routingQueueRef.current = delivery;
      return delivery;
    },
    [enqueuePageDrop, openStorageTab, routeDroppedFiles, showDropRouting],
  );
  const routeGuideFiles = useCallback(
    (files: File[]) => {
      const guide = guideConversionFor(docsSlug);
      return routeFiles(files, undefined, guide?.destination, guideFilesFor(guide), guide?.requestedFormat);
    },
    [docsSlug, routeFiles],
  );
  useEffect(
    () =>
      subscribeHostIngest((paths) => {
        void resolveHostIngestFiles(paths)
          .then(deliverUrlSessionFiles)
          .catch((error) => logger.error("host OPFS ingest failed", { error: String(error) }));
      }),
    [deliverUrlSessionFiles],
  );
  // The `?weave=` boot's decorated session (enablement seed + output defaults + patch metadata);
  // the apply form consumes it once its patch list matches the weave's delivery.
  const [weaveSession, setWeaveSession] = useState<WeaveApplySession | null>(null);
  const urlSessionBoot = useUrlSessionBoot(
    urlSessionRequest(urlSession, notFound),
    (files) => void deliverLinkedFiles(files),
    setWeaveSession,
  );
  leaveOutLinkedRomRef.current = urlSessionBoot.leaveOutRom;

  useEffect(() => {
    setVisitedViews((previous) => (previous.includes(state.currentView) ? previous : [...previous, state.currentView]));
  }, [state.currentView]);
  useEffect(() => releaseLargeEntriesOnRunStart(), []);
  useEffect(() => releaseLargeEntriesOnLargeInput(() => currentViewRef.current === "test"), []);
  useEffect(() => {
    if (!isLocalFolderSupported()) return undefined;
    let cancelled = false;
    let stop: (() => void) | undefined;
    void import("../storage/browser/local-folder-save-sync.ts")
      .then(({ ensureLocalFolderSaveSyncStarted }) => {
        if (!cancelled) stop = ensureLocalFolderSaveSyncStarted();
      })
      .catch((error: unknown) => {
        logger.warn("could not start local folder save sync", { error: String(error) });
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  const isViewMounted = (view: WebappView) => state.currentView === view || visitedViews.includes(view);
  const openIdentifyLookup = useCallback(
    (result: RomLookupResult) => {
      identifyLookupIdRef.current += 1;
      setIdentifyLookupRequest({ id: identifyLookupIdRef.current, result });
      handleSelectTab("identify");
    },
    [handleSelectTab],
  );
  const carryIdentifyResultToApply = useCallback((result: RomLookupResult | undefined, replaceRom = false) => {
    applyRomLookupIdRef.current += 1;
    // One use: a remounted form MUST NOT drop a ROM added after the pick.
    let pending = replaceRom;
    const takeReplaceRom = () => {
      const take = pending;
      pending = false;
      return take;
    };
    setApplyRomLookupRequest({ id: applyRomLookupIdRef.current, result, takeReplaceRom });
  }, []);
  /** The request that holds the game Identify sent, until Apply gets a newer one. */
  const identifySentIdRef = useRef(0);
  const carryReportedResultToApply = useCallback(
    (result: RomLookupResult | undefined) => {
      carryIdentifyResultToApply(result);
      identifySentIdRef.current = result ? applyRomLookupIdRef.current : 0;
    },
    [carryIdentifyResultToApply],
  );
  const planOpenViewClaim = useCallback(
    (names: readonly { name: string }[]) => (notFound ? null : planFileClaim(state.currentView, names)),
    [notFound, state.currentView],
  );
  const runFileClaim = useCallback(
    (claim: "ask" | "backup" | "redirect", files: File[], from: WebappView) => {
      // The Emulator plays a dropped weave instead of asking for it to be applied first.
      if (claim === "redirect" && from === "test" && countDropEntries(files).weaves > 0) playWeave(files);
      else if (claim === "ask") void routeFiles(files);
      // Any workflow can receive a backup: it is imported, and the rest stays with this workflow.
      else if (claim === "backup") void routeFiles(files, from);
      else {
        pageDropIdRef.current += 1;
        setDropRoute({ files, from, id: pageDropIdRef.current });
      }
    },
    [playWeave, routeFiles],
  );
  // Files picked with a button get the same treatment as dropped ones. On a phone, that is the only way in.
  const claimFiles = useCallback<ClaimFiles>(
    (files) => {
      const claim = files.length ? planOpenViewClaim(files.map((file) => ({ name: file.name }))) : null;
      if (claim) runFileClaim(claim, files, state.currentView);
      return !!claim;
    },
    [planOpenViewClaim, runFileClaim, state.currentView],
  );
  const pageDragging = usePageDragging();
  // Page-level drag: dropping a file anywhere on the page (outside a dropzone
  // box) forwards it to the active tab's unified drop handler via `pageDrop`.
  useEffect(() => {
    const handlePageDragOver = (event: DragEvent) => {
      if (isInsideLocalDropZone(event) || !isFileDragTransfer(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const handlePageDrop = (event: DragEvent) => {
      if (isInsideLocalDropZone(event) || !isFileDragTransfer(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      if (logOpen || state.settingsDialogOpen || confirmationDialog.open || agentApprovalDialog?.state.open) return;
      const droppedAtMs = perfNow();
      // Read synchronously so dropped folders are captured before the transfer
      // clears; routing/classification is owned by the active tab's unified drop
      // handler, so the page-level listener just forwards every file to it.
      const droppedView = state.currentView;
      const needsDestination = notFound || ["home", "docs", "whats-new"].includes(droppedView);
      const readFiles = readDataTransferFiles(event.dataTransfer).then((files) => {
        markDropReceived();
        for (const file of files) recordDrop(file.name, droppedAtMs);
        logger.trace("unified drop zone received files", {
          count: files.length,
          names: files.map((file) => file.name),
          source: "page",
        });
        return files;
      });
      const guide = droppedView === "docs" ? guideConversionFor(docsSlug) : undefined;
      trackSelectionDelivery(
        event,
        routeFiles(
          readFiles,
          needsDestination ? undefined : droppedView,
          guide?.destination,
          guideFilesFor(guide),
          guide?.requestedFormat,
        ),
      );
    };
    // A workflow that cannot use a drop offers the one that can. This runs in
    // the capture phase, ahead of the tab's own drop zones, and only claims the
    // drop when the file names alone already call for a redirect.
    const handleRedirectDrop = (event: DragEvent) => {
      if (notFound) return;
      if (!(event.dataTransfer && isFileDragTransfer(event.dataTransfer))) return;
      if (logOpen || state.settingsDialogOpen || confirmationDialog.open || agentApprovalDialog?.state.open) return;
      const claim = planOpenViewClaim(Array.from(event.dataTransfer.files, (file) => ({ name: file.name })));
      if (!claim) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const fromView = state.currentView;
      void readDataTransferFiles(event.dataTransfer).then((files) => {
        if (files.length && currentViewRef.current === fromView) runFileClaim(claim, files, fromView);
      });
    };
    document.addEventListener("dragover", handlePageDragOver);
    document.addEventListener("drop", handleRedirectDrop, true);
    document.addEventListener("drop", handlePageDrop);
    return () => {
      document.removeEventListener("dragover", handlePageDragOver);
      document.removeEventListener("drop", handleRedirectDrop, true);
      document.removeEventListener("drop", handlePageDrop);
    };
  }, [
    agentApprovalDialog?.state.open,
    confirmationDialog.open,
    docsSlug,
    logOpen,
    notFound,
    planOpenViewClaim,
    routeFiles,
    runFileClaim,
    state.currentView,
    state.settingsDialogOpen,
  ]);

  // A chunk usually fails to load because a deploy replaced it.
  // After a takeover, the reload asks first only when the page has unsaved work.
  const reloadAfterLoadFailure = () => (pageUpdate.ready ? actions.onReloadUpdate() : window.location.reload());
  // Wider than the unload guard. That guard leaves some tools out, so closing the tab does not ask.
  const holdsWork = () =>
    hasPendingChanges(state) ||
    hasStagedFiles() ||
    getEmulatorSessionState().entries.length > 0 ||
    getWorkbenchActivity().state !== "idle";
  const cancelDropRoute = () => {
    setDropRoute(null);
    routeChoiceRef.current?.();
    routeChoiceRef.current = null;
  };
  const [viewResetKeys, setViewResetKeys] = useState<Partial<Record<WebappView, number>>>({});
  const handleStartOverView = useCallback(
    (view: WebappView) => {
      if (view === "weave") setWeaveSession(null);
      if (view === "identify") {
        setIdentifyLookupRequest(undefined);
        // Starting over also takes back the game Identify sent to Apply.
        if (identifySentIdRef.current === applyRomLookupIdRef.current) carryIdentifyResultToApply(undefined);
      }
      if (view === "patcher") {
        setApplyRomLookupRequest(undefined);
        resetApplySessionOverrides();
        markApplyEmpty();
      }
      actions.onResetView?.(view);
      setViewResetKeys((previous) => ({ ...previous, [view]: (previous[view] ?? 0) + 1 }));
      if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0 });
      }
    },
    [actions, carryIdentifyResultToApply, markApplyEmpty],
  );
  /** False while the mounted Apply form could only drop a game picked elsewhere. */
  const applyTakesPickRef = useRef(true);
  const applyReplacesRomRef = useRef(false);
  const onRomSearchableChange = useCallback((searchable: boolean, replaceable: boolean) => {
    applyTakesPickRef.current = searchable;
    applyReplacesRomRef.current = replaceable;
  }, []);
  const openApplyLookup = useCallback(
    async (result: RomLookupResult, scope: "apply" | "cheats", leaveFind: () => void) => {
      const choice = applyTakesPickRef.current
        ? "take"
        : await actions.onConfirmPickReset(scope, applyReplacesRomRef.current);
      if (!choice) return;
      leaveFind();
      if (choice === "reset") handleStartOverView("patcher");
      // The cheats page has its own address; the document's soft navigation opens it.
      if (scope === "cheats") followAppLink(appPathHref("apply-cheats", resolvedAssetBaseUrl));
      else handleSelectTab("patcher");
      carryIdentifyResultToApply(result, choice === "replace");
    },
    [actions, carryIdentifyResultToApply, handleSelectTab, handleStartOverView, resolvedAssetBaseUrl],
  );
  const settingsDraft = state.draftSettings as Parameters<typeof getSettingsUiState>[0];
  const settingsProps = {
    draftSettings: settingsDraft,
    onDraftChange: (field: SettingsFieldKey, value: string | boolean) =>
      // The accent fades to its new color, like the theme.
      field === "accent" && typeof value === "string"
        ? runAppearanceTransition(() => actions.onAccentChange(value), "accent")
        : changeSetting(field, value),
    uiState: getSettingsUiState(settingsDraft),
    validation: state.validation,
  };
  const settingsLoadFailed = (retry: () => void) => (
    <SettingsLoadFailed onReload={reloadAfterLoadFailure} onRetry={retry} />
  );
  const workflowPanelHead = (view: WebappView) => (
    <WorkflowPanelHead threads={usesThreads(view)}>
      {usesThreads(view) ? (
        <PanelThreadCount
          count={threadCount}
          hidden={state.settings.detailedViewEnabled !== true}
          onOpenThreads={() => openSettingsTab(SETTINGS_FIELD_METADATA.threads.id)}
          onPreloadSettings={preloadSettingsPanel}
        />
      ) : null}
      {VIEWS_WITHOUT_TOGGLE.has(view) ? null : (
        <PanelViewToggle
          detailed={state.settings.detailedViewEnabled === true}
          onChange={actions.onDetailedViewEnabledChange}
        />
      )}
      <ResetButton onReset={actions.onReset} />
    </WorkflowPanelHead>
  );
  const workflowPanel = (view: WebappView, form: React.ReactNode) => {
    if (!isViewMounted(view)) return null;
    return (
      /* A named section is already a region; it takes its name from the nav
         row that reaches it, since the sidebar is a nav rather than a tablist.
         A docs page takes it from its own heading. */
      <section
        aria-labelledby={view === "docs" ? DOCS_PAGE_TITLE_ID : `tab-${view}`}
        className="panel workflow"
        hidden={state.currentView !== view}
        id={`panel-${view}`}
      >
        {view === "docs" || view === "whats-new" ? null : workflowPanelHead(view)}
        <div className="workflow-body">
          <HeroDetailsContext.Provider
            value={<WorkflowAbout routeKey={activeWorkflowEntry(view, workflowEntry) ?? view} />}
          >
            {/* A route that fails to load takes down only its own panel, so the others keep their staged work. */}
            <LoadErrorBoundary area={view} onReload={reloadAfterLoadFailure}>
              {/* Only ever engages for a tab switch: the landing route is preloaded before the first mount. */}
              <Suspense
                fallback={
                  <h1 className="sr-only">
                    {view === "whats-new" ? "What's new" : WORKFLOW_TABS.find((tab) => tab.id === view)?.label}
                  </h1>
                }
              >
                <StartOverProvider key={viewResetKeys[view] ?? 0} onStartOver={() => handleStartOverView(view)}>
                  <FileClaimContext.Provider value={claimFiles}>{form}</FileClaimContext.Provider>
                </StartOverProvider>
              </Suspense>
            </LoadErrorBoundary>
          </HeroDetailsContext.Provider>
        </div>
      </section>
    );
  };
  const creatorEntry = resolveCreatorEntry(creatorMode, workflowEntry);
  const pageHasPendingChanges = hasPendingChanges(state);
  return (
    <RomWeaverSettingsProvider assetBaseUrl={resolvedAssetBaseUrl} settings={state.settings}>
      <div
        className={appClassName(pageDragging, dropRouting)}
        id="column"
        lang={workflowHtmlLang(state.settings.language)}
      >
        <div aria-hidden="true" className="status-bar-tint" />
        {/* The last resort: it catches what the panel and lazy dialog boundaries miss. */}
        <LoadErrorBoundary area="app" fullPage onReload={reloadAfterLoadFailure}>
          <div className="app">
            <Masthead
              homeHref={appHomeHref(resolvedAssetBaseUrl)}
              channelBadge={CHANNEL_BADGE}
              confirmExternalNavigation={actions.onConfirmExternalNavigation}
              currentEntry={activeWorkflowEntry(state.currentView, workflowEntry)}
              entryLinks={mastheadEntryLinks}
              currentTab={notFound ? "" : state.currentView}
              docsSlug={docsSlug}
              githubHref={GITHUB_URL}
              supportHref={appPathHref(SUPPORT_URL, resolvedAssetBaseUrl)}
              onAccentChange={actions.onAccentChange}
              commitsSinceVersion={COMMITS_SINCE_VERSION}
              dirty={Boolean(DIRTY_HASH)}
              hasNews={updatedSince.announce}
              onOpenWhatsNew={openWhatsNew}
              onOpenAbout={openAboutTab}
              onOpenSupport={openSupportDialog}
              onOpenLog={openLogsTab}
              onOpenStatus={openStatusTab}
              onOpenStorage={openStorageTab}
              onPreloadLog={preloadLogDialog}
              onOpenSettings={() => openSettingsTab()}
              onOpenSettingsField={openSettingsTab}
              onApplyQuery={openApplyLookup}
              onIdentifyQuery={openIdentifyLookup}
              serviceWorkerStatus={serviceWorkerCache.serviceWorkerStatus}
              offlineProgress={previewOfflineProgress}
              previewRuntimeState={previewRuntimeState}
              updateReady={pageUpdate.ready}
              version={APP_VERSION}
              versionTitle={`v${APP_BUILD_VERSION}`}
              onSelectTab={handleSelectTab}
              tabs={mastheadTabs}
            />
            {/* Mounted from the first reason to announce anything, so a closing banner can still slide away. */}
            {pageUpdate.ready || previewRuntimeState === "update" ? (
              <UpdateBanner
                hasUnreadUpdate={updatedSince.announce}
                onDismiss={dismissUpdateBanner}
                onOpenWhatsNew={openWhatsNew}
                onReload={actions.onReloadUpdate}
                open={updateReadyOpen}
              />
            ) : null}
            <UrlSessionBanner
              onDismiss={urlSessionBoot.dismissRomLeftOut}
              onRetry={urlSessionBoot.retry}
              state={urlSessionBoot.state}
            />
            <PausedGameBanner active={state.currentView !== "test"} onOpenTest={() => handleSelectTab("test")} />
            <ActivityWakeLock pageHasPendingChanges={pageHasPendingChanges} />
            <SupportPrompt />
            <SendFilesContext.Provider value={sendFiles}>
              <ServerFilesContext.Provider value={SERVER_FILES}>
                <main className={notFound ? "workbench is-not-found" : "workbench"} id="main-content" tabIndex={-1}>
                  {notFound ? (
                    <NotFoundPage onSelectTab={handleSelectTab} />
                  ) : (
                    <>
                      {isViewMounted("home") ? (
                        // `panel` puts this in the workbench's shared grid cell (banners.css).
                        // Without it, the drop veil takes row 1. The landing page then
                        // starts a veil's height down the page.
                        <div className="panel" hidden={state.currentView !== "home"}>
                          <LoadErrorBoundary area="home" onReload={reloadAfterLoadFailure}>
                            <Suspense fallback={null}>
                              <HomePageRoute baseUrl={resolvedAssetBaseUrl} onFiles={routeFiles} />
                            </Suspense>
                          </LoadErrorBoundary>
                        </div>
                      ) : null}
                      {workflowPanel(
                        "patcher",
                        <ApplyPatchRoute
                          cheatsPage={workflowEntry === "apply-cheats"}
                          onScreen={state.currentView === "patcher"}
                          weaveSession={weaveSession}
                          onAlwaysPatchAnyway={actions.onAlwaysPatchAnyway}
                          onWeavePackageChange={actions.onPatcherWeavePackageChange}
                          onInputsChange={applyBench.onInputsChange}
                          onPatchesChange={applyBench.onPatchesChange}
                          onSelectTab={handleSelectTab}
                          onSelectView={() => handleSelectTab("test")}
                          onReplaceWeaveToPlay={(files) => {
                            handleStartOverView("patcher");
                            startWeavePlay(files);
                          }}
                          onSettingsChange={actions.onPatcherSettingsChange}
                          pageDrop={pageDropFor("patcher")}
                          romLookupRequest={applyRomLookupRequest}
                          onRomSearchableChange={onRomSearchableChange}
                          startup={state.startup}
                        />,
                      )}
                      {workflowPanel(
                        "weave",
                        <WeaveRoute
                          mode="weave"
                          weaveSession={weaveSession}
                          onAlwaysPatchAnyway={actions.onAlwaysPatchAnyway}
                          onWeavePackageChange={actions.onPatcherWeavePackageChange}
                          onInputsChange={actions.onPatcherInputsChange}
                          onPatchesChange={actions.onPatcherPatchesChange}
                          onSelectTab={handleSelectTab}
                          onSelectView={() => handleSelectTab("test")}
                          onSettingsChange={actions.onPatcherSettingsChange}
                          pageDrop={pageDropFor("weave")}
                          startup={state.startup}
                        />,
                      )}
                      {workflowPanel(
                        "creator",
                        <CreatePatchRoute
                          entry={creatorEntry}
                          onModifiedChange={actions.onCreatorModifiedChange}
                          onOriginalChange={actions.onCreatorOriginalChange}
                          onPatchTypeChange={actions.onCreatorPatchTypeChange}
                          onSelectTab={handleSelectTab}
                          onSettingsChange={actions.onCreatorSettingsChange}
                          onTryPatch={
                            // Apply adds to the files it holds. A patch is therefore only tried on an empty bench.
                            applyBench.isEmpty ? (files) => void deliverDrop("patcher", files) : undefined
                          }
                          pageDrop={pageDropFor("creator")}
                        />,
                      )}
                      {workflowPanel(
                        "docs",
                        <DocsPageRoute
                          active={state.currentView === "docs"}
                          holdsWork={holdsWork}
                          onConvertFiles={routeGuideFiles}
                          onReload={reloadAfterLoadFailure}
                          onSelectTab={handleSelectTab}
                          slug={docsSlug}
                        />,
                      )}
                      {workflowPanel(
                        "whats-new",
                        <WhatsNewPageRoute
                          active={state.currentView === "whats-new"}
                          onReload={actions.onReloadUpdate}
                          since={updatedSince.since}
                          updateReady={pageUpdate.ready}
                        />,
                      )}
                      {workflowPanel(
                        "extract",
                        <ExtractRouteForm
                          onUseFilesInConvert={(files) => deliverDrop("convert", files, { convertMode: "files" })}
                          pageDrop={pageDropFor("extract")}
                        />,
                      )}
                      {workflowPanel(
                        "compress",
                        <CompressRouteForm
                          onSessionChange={actions.onCompressSessionChange}
                          onUseFilesInTrim={(files) => deliverDrop("trim", files)}
                          pageDrop={pageDropFor("compress")}
                          requestedFormat={requestedOutput ?? undefined}
                        />,
                      )}
                      {workflowPanel(
                        "convert",
                        <ConvertRouteForm
                          entry={workflowEntry === "convert-save" ? "saves" : undefined}
                          onSessionChange={actions.onConvertSessionChange}
                          onUseFilesInCreate={(files) => deliverDrop("creator", files)}
                          onUseFilesInTrim={(files) => deliverDrop("trim", files)}
                          pageDrop={pageDropFor("convert")}
                        />,
                      )}
                      {workflowPanel(
                        "identify",
                        <IdentifyRouteForm
                          lookupRequest={identifyLookupRequest}
                          onLookupResultChange={carryReportedResultToApply}
                          onSelectTab={handleSelectTab}
                          pageDrop={pageDropFor("identify")}
                        />,
                      )}
                      {workflowPanel("checksum", <ChecksumRouteForm pageDrop={pageDropFor("checksum")} />)}
                      {workflowPanel(
                        "test",
                        <EmulatorTestRoute
                          active={state.currentView === "test"}
                          onPlayWeave={playWeave}
                          skippedSaves={skippedSaves}
                          onDismissSkippedSaves={clearSkippedSaves}
                          pageDrop={pageDropFor("test")}
                        />,
                      )}
                      {workflowPanel(
                        "trim",
                        <TrimPatchRoute
                          onOutputFormatChange={actions.onTrimOutputFormatChange}
                          onSelectTab={handleSelectTab}
                          onSettingsChange={actions.onTrimSettingsChange}
                          onSourceChange={actions.onTrimSourceChange}
                          pageDrop={pageDropFor("trim")}
                        />,
                      )}
                      {workflowPanel(
                        "ppf-undo",
                        <PpfUndoRouteForm
                          onSessionChange={actions.onPpfUndoSessionChange}
                          pageDrop={pageDropFor("ppf-undo")}
                        />,
                      )}
                      {workflowPanel(
                        "playlist",
                        <PlaylistRouteForm
                          onSessionChange={actions.onPlaylistSessionChange}
                          pageDrop={pageDropFor("playlist")}
                        />,
                      )}
                      {workflowPanel(
                        "save-editor",
                        <SaveEditorRouteForm
                          onSessionChange={actions.onSaveEditorSessionChange}
                          onSelectTab={handleSelectTab}
                          pageDrop={pageDropFor("save-editor")}
                        />,
                      )}
                    </>
                  )}
                  <DropVeil dragging={pageDragging} routing={dropRouting} />
                </main>
              </ServerFilesContext.Provider>
            </SendFilesContext.Provider>
            <PageFooter />
            <span className="shell-threads-identity" hidden />
            {/* the dock is fixed, so the column reserves its height through the one
              variable masthead.css raises below the dock threshold */}
            <div aria-hidden="true" className="dock-pad" />
          </div>
          <ActivityFinishMarker />
          <SaveToServerHost />
          <SaveSyncHost />
          {logOpen ? (
            <ServerFilesContext.Provider value={SERVER_FILES}>
              <LazyDialog area="console" onClose={closeDialog} onReload={reloadAfterLoadFailure} source={LOG_DIALOG}>
                {(LogDialog) => (
                  <LogDialog
                    dockTabs={dockTabs}
                    initialTab={logTab}
                    licensesHref={`${resolvedAssetBaseUrl}docs/notices`}
                    onOpenWhatsNew={() => {
                      closeDialogForNavigation();
                      openWhatsNew();
                    }}
                    level={state.settings.logLevel}
                    onClose={closeDialog}
                    onLevelChange={actions.onLogLevelChange}
                    onSelectDockTab={(id) => {
                      // Like About's What's new: the console's entries stay, so Back returns to it.
                      closeDialogForNavigation();
                      handleSelectTab(id);
                    }}
                    onRestoreDefaults={actions.onRestoreDefaults}
                    onTabChange={handleDialogTabChange}
                    open={logOpen}
                    serviceWorkerStatus={serviceWorkerCache.serviceWorkerStatus}
                    offlineProgress={previewOfflineProgress}
                    previewRuntimeState={previewRuntimeState}
                    onPreviewRuntimeStateChange={changePreviewRuntimeState}
                    onReloadUpdate={actions.onReloadUpdate}
                    offlineCopyEnabled={state.settings.offlineCopyEnabled}
                    onOfflineCopyEnabledChange={actions.onOfflineCopyEnabledChange}
                    settingsFocusHint={settingsFocusHint}
                    emulatorSaveImport={saveImport}
                    onEmulatorSaveImportStarted={clearSaveImport}
                    renderSetting={(field) => (
                      <LazyPart area="settings" renderFailure={settingsLoadFailed} source={SETTINGS_SWITCH}>
                        {(SettingsSwitch) => <SettingsSwitch fieldKey={field} {...settingsProps} />}
                      </LazyPart>
                    )}
                    settingsPanel={
                      <LazyPart area="settings" renderFailure={settingsLoadFailed} source={SETTINGS_PANEL}>
                        {(SettingsPanel) => <SettingsPanel {...settingsProps} />}
                      </LazyPart>
                    }
                    updateReady={pageUpdate.ready}
                  />
                )}
              </LazyDialog>
            </ServerFilesContext.Provider>
          ) : null}
          <SupportDialogHost onReload={reloadAfterLoadFailure} />
          {dropRoute ? (
            <LazyDialog
              area="drop-route"
              onClose={cancelDropRoute}
              onReload={reloadAfterLoadFailure}
              source={DROP_ROUTE_DIALOG}
            >
              {(DropRouteDialog) => (
                <DropRouteDialog
                  key={dropRoute.id}
                  iconFor={workflowIcon}
                  labelFor={workflowLabel}
                  onCancel={cancelDropRoute}
                  onDeliver={(view, files) => openChosenFiles(view, files, dropRoute.entries)}
                  request={dropRoute}
                />
              )}
            </LazyDialog>
          ) : null}
          <RemoteFileHost
            from={remoteFileOrigin(state.currentView, notFound)}
            iconFor={workflowIcon}
            labelFor={workflowLabel}
            onOpenFiles={openChosenFiles}
            onReload={reloadAfterLoadFailure}
            onSelectTab={selectRemoteFileTab}
          />
        </LoadErrorBoundary>
        {/* Outside the boundary: the notice's Reload asks here before it drops staged work. */}
        <ConfirmDialog
          body={confirmationDialog.message}
          cancelLabel={confirmationDialog.cancelLabel}
          confirmLabel={confirmationDialog.confirmLabel}
          danger={!confirmationDialog.alternateLabel}
          extraAction={
            <AlternateConfirmButton
              label={confirmationDialog.alternateLabel}
              onClick={actions.onAlternateConfirmation}
            />
          }
          leaving={confirmationDialog.level === "leave"}
          onCancel={actions.onCancelConfirmation}
          onConfirm={actions.onConfirmConfirmation}
          stackActions={Boolean(confirmationDialog.alternateLabel)}
          open={confirmationDialog.open}
          title={confirmationDialog.title}
        />
        {renderAgentApproval(agentApprovalDialog)}
      </div>
    </RomWeaverSettingsProvider>
  );
}

export { resolveThreads, selectViewWithTransition, WebappRoot };
