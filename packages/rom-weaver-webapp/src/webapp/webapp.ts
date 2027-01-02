/* RomWeaver (complete webapp implementation) v20240809 - Marc Robledo 2016-2024 - http://www.marcrobledo.com/license */

import { createElement, useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { getWorkbenchActivity } from "../lib/activity-store.ts";
import { collectBrowserInfo } from "../lib/browser-info.ts";
import { configureLogger, createLogger, logStep } from "../lib/logging.ts";
import { disposeAllEntries, getEmulatorSessionState } from "../public/react/emulator-session-store.ts";
import {
  GUIDED_SAMPLE_VIEWS,
  ONBOARDING_DISMISS_EVENT,
  readGuidedSampleFromSearch,
  requestGuidedSampleStart,
} from "../public/react/guided-sample-start.ts";
import { getBrowserStorageEstimateState } from "../storage/browser/browser-storage-estimate.ts";
import { listKeptRoms } from "../storage/browser/kept-roms.ts";
import { setByteUnitSystem } from "../presentation/formatting/index.ts";
import { SUPPORT_PROMPT_OFF_EVENT } from "./components/support-prompt.tsx";
import { resetBrowserTransientOpfs, startBrowserOpfsBootCleanup } from "../storage/browser/browser-opfs-cleanup.ts";
import { markRomWeaverRunnerStale, resetRomWeaverRunner } from "../workers/rom-weaver/runner-control.ts";
import { APP_BUILD_VERSION, APP_VERSION, COMMIT_HASH, DIRTY_HASH, GIT_BRANCH } from "./build-version.ts";
import { APP_BASE_PATH } from "./app-base.ts";
import {
  type CreatorMode,
  matchAppRoute,
  readAppBaseUrl,
  readCreatorModeFromSearch,
  readRequestedOutputFromSearch,
  removeRequestedOutputFromSearch,
  type RequestedOutput,
  removeCreatorModeFromSearch,
  VIEW_TO_ROUTE_SLUG,
} from "./app-routes.ts";
import {
  localizedWorkflowSlug,
  readWorkflowEntryFromPathname,
  readWorkflowLocaleFromPathname,
} from "./workflow-seo.mjs";
import { readDocsSlugFromPathname } from "./docs-routing.mjs";
import { recordFirstVisit } from "./last-seen-version.ts";
import { installLogStore } from "./log-store.ts";
import { createEmptyVitePageUpdateState, createVitePageUpdateState, getPageUpdateState } from "./page-update-state.ts";
import { isFilePickerOpen } from "./file-picker-state.ts";
import { createPwaServiceWorkerClient } from "./pwa/pwa-service-worker-client.ts";
import { setOfflineWarmupEnabled } from "./pwa/offline-warmup-client.ts";
import { createServiceWorkerBootGate } from "./pwa/service-worker-boot-gate.ts";
import { createBrowserLocalizer, preloadCatalog } from "../presentation/localization/index.ts";
import {
  applyHostDefaultSettings,
  getBuiltInDefaultSettings,
  LOCAL_STORAGE_SETTINGS_ID,
  loadSettings,
  type SettingsState,
} from "./settings/settings-state.ts";
import { captureShellClicks, replayShellClicks, replayShellSelections } from "./shell-click-replay.ts";
import { getUnloadConfirmationMessageId, shouldWarnBeforeUnload } from "./unload-guard.ts";
import { readUrlSessionRequest } from "./url-session/url-session-request.ts";
import { FIND_SCOPE_LABELS } from "./find-scope.ts";
import { createWebappRootController } from "./webapp-controller.ts";
import { readPwaState } from "./components/shell.tsx";
import { getSoftNavigationUrl } from "./soft-navigation.ts";
import { rebasePoppedConsoleRoute } from "./console-route-rebase.ts";
import { resolveThreads, selectViewWithTransition, WebappRoot } from "./webapp-root.tsx";
import { preloadDocsRouteHtml, preloadWorkflowRoute } from "./workflow-routes.tsx";
import {
  type ConfirmationDialogState,
  type PickResetChoice,
  createEmptyConfirmationDialogState,
  type WebappRootProps,
} from "./webapp-root-types.ts";
import { installWebMcp } from "./webmcp.ts";
import type { WebappView } from "./webapp-state-types.ts";

// localStorage.setItem(LOCAL_STORAGE_SETTINGS_ID, JSON.stringify(settings))
// SETTINGS_VALID_CHD_CREATECD_CODECS = ['cdzs', 'cdlz', 'cdzl', 'cdfl']
// validCodecs.indexOf(codec) === -1
// rawDraft.compressionProfile
// normalizeOptionalIntegerOverride
// getCompressionLevelsForSettings(settings)

const SERVICE_WORKER_ENABLED = __SERVICE_WORKER_ENABLED__;
const SERVICE_WORKER_CACHE_PREFIX = "precache-rom-weaver-";
const SERVICE_WORKER_CACHE_VERSION_TIMEOUT_MS = 1500;
const SERVICE_WORKER_UPDATE_INTERVAL_MS = __SERVICE_WORKER_UPDATE_INTERVAL_MS__;
// Once controlled but still not isolated this long, the gate reloads to retry the COOP/COEP handshake.
const SERVICE_WORKER_BOOT_GATE_STUCK_RELOAD_MS = 2000;
// Absolute backstop before booting un-isolated (covers a worker that never installs).
const SERVICE_WORKER_BOOT_GATE_TIMEOUT_MS = 10000;
// Cap on gate-initiated reloads so a browser that can never isolate is not stuck reloading.
const SERVICE_WORKER_BOOT_GATE_MAX_RELOADS = 3;

installLogStore();

const logger = createLogger("webapp");
let confirmationDialogState = createEmptyConfirmationDialogState();
let agentApprovalDialogState = createEmptyConfirmationDialogState();
let resolvePendingAgentApproval: ((accepted: boolean) => void) | null = null;
let renderWebappRootIfReady = () => undefined;
let resolvePendingConfirmation: ((accepted: boolean | "alternate") => void) | null = null;
let vitePageUpdateState = createEmptyVitePageUpdateState();
let takeoverFileMissing = false;
let pageResetKey = 0;
if (typeof window !== "undefined") {
  const keptRomReconciliation = listKeptRoms().catch((error: unknown) => {
    logger.debug("Kept ROM reconciliation unavailable", { message: String(error) });
  });
  const bootCleanup = startBrowserOpfsBootCleanup().catch((error: unknown) => {
    logger.warn("Initial OPFS cleanup failed", { message: error instanceof Error ? error.message : String(error) });
  });
  // Both tasks start storage workers. A navigation that cuts off a worker load shows as a
  // WebKit page error. The E2E accessibility audit waits for this marker.
  void Promise.all([keptRomReconciliation, bootCleanup]).then(() => {
    document.documentElement.dataset.startupStorage = "settled";
  });
  // Before the gate below can hold rendering for a service worker reload, after
  // which a first visit would look like a returning one.
  recordFirstVisit();
}
// Suppresses the first render until cross-origin isolation settles so the un-isolated first document
// never flashes before the service worker reloads the page. Decided synchronously at construction.
const serviceWorkerBootGate = createServiceWorkerBootGate({
  logger,
  maxReloads: SERVICE_WORKER_BOOT_GATE_MAX_RELOADS,
  navigator: typeof navigator === "undefined" ? undefined : navigator,
  serviceWorkerEnabled: SERVICE_WORKER_ENABLED,
  sessionStorage: typeof sessionStorage === "undefined" ? undefined : sessionStorage,
  stuckReloadMs: SERVICE_WORKER_BOOT_GATE_STUCK_RELOAD_MS,
  timeoutMs: SERVICE_WORKER_BOOT_GATE_TIMEOUT_MS,
  window: typeof window === "undefined" ? undefined : window,
});
const VITE_PAGE_RELOAD_TIMEOUT_MS = 20;
const VITE_RELOAD_PATTERN = /\blocation\.reload\s*\(/;

const deferViteReload = (payload?: { label?: string; source?: string }) => {
  vitePageUpdateState = createVitePageUpdateState(payload || { source: "vite" });
  renderWebappRootIfReady();
};

function closeConfirmationDialog(accepted: boolean | "alternate") {
  const resolver = resolvePendingConfirmation;
  resolvePendingConfirmation = null;
  confirmationDialogState = createEmptyConfirmationDialogState();
  renderWebappRootIfReady();
  resolver?.(accepted);
}

/** For text built outside React, in the language the user picked. */
const getAppLocalizer = () => createBrowserLocalizer(webappController.getState().settings.language);

type ConfirmationOptions = Omit<ConfirmationDialogState, "open"> &
  Partial<Pick<ConfirmationDialogState, "confirmLabel" | "cancelLabel" | "level">>;

function requestConfirmation(options: ConfirmationOptions) {
  return requestChoice(options).then((choice) => choice === true);
}

function requestChoice(options: ConfirmationOptions) {
  if (resolvePendingConfirmation) closeConfirmationDialog(false);
  confirmationDialogState = {
    ...createEmptyConfirmationDialogState(),
    ...options,
    open: true,
  };
  renderWebappRootIfReady();
  return new Promise<boolean | "alternate">((resolve) => {
    resolvePendingConfirmation = resolve;
  });
}

function closeAgentApprovalDialog(accepted: boolean) {
  const resolver = resolvePendingAgentApproval;
  resolvePendingAgentApproval = null;
  agentApprovalDialogState = createEmptyConfirmationDialogState();
  renderWebappRootIfReady();
  resolver?.(accepted);
}

function requestAgentApproval(description: string) {
  if (resolvePendingAgentApproval) closeAgentApprovalDialog(false);
  agentApprovalDialogState = {
    ...createEmptyConfirmationDialogState(),
    open: true,
    title: "Run a browser action requested by an agent?",
    message: `${description}. Your files stay on this device. Existing validation and safety dialogs still apply.`,
    confirmLabel: "Approve action",
  };
  return new Promise<boolean>((resolve) => {
    resolvePendingAgentApproval = resolve;
    renderWebappRootIfReady();
  });
}

async function confirmPickReset(scope: "apply" | "cheats", replaceable: boolean): Promise<PickResetChoice | null> {
  const localizer = getAppLocalizer();
  const page = localizer.message(FIND_SCOPE_LABELS[scope]);
  const choice = await requestChoice({
    cancelLabel: localizer.message("ui.find.resetCancel"),
    level: "discard",
    ...(replaceable
      ? {
          alternateLabel: localizer.message("ui.find.resetConfirm"),
          confirmLabel: localizer.message("ui.find.replaceConfirm"),
          message: localizer.message("ui.find.replaceBody", { page }),
          title: localizer.message("ui.find.replaceTitle"),
        }
      : {
          confirmLabel: localizer.message("ui.find.resetConfirm"),
          message: localizer.message("ui.find.resetBody", { page }),
          title: localizer.message("ui.find.resetTitle"),
        }),
  });
  if (choice === "alternate") return "reset";
  if (!choice) return null;
  return replaceable ? "replace" : "reset";
}

async function confirmReloadUpdate() {
  const navigationGuardState = getNavigationGuardState();
  if (!shouldWarnBeforeUnload(navigationGuardState)) return true;
  const localizer = getAppLocalizer();
  return requestConfirmation({
    cancelLabel: localizer.message("ui.confirm.stay"),
    confirmLabel: localizer.message("ui.confirm.reloadConfirm"),
    level: "leave",
    message: localizer.message(getUnloadConfirmationMessageId(navigationGuardState)),
    title: localizer.message("ui.confirm.reloadTitle"),
  });
}

const FORCE_HTTPS_HOSTS = ["www.marcrobledo.com"];
let applicationStatusReady = false;
let lastApplicationStatus = "";
function logApplicationStatus(message: string, force = false) {
  const status = {
    branch: GIT_BRANCH,
    buildVersion: APP_BUILD_VERSION,
    commit: COMMIT_HASH,
    dirty: !!DIRTY_HASH,
    dirtyHash: DIRTY_HASH || undefined,
    runtime: readPwaState() ? "pwa" : "web",
    serviceWorkerStatus: serviceWorkerClient.getState().serviceWorkerStatus,
    threads: resolveThreads(webappController.getState().settings.threads),
    version: APP_VERSION,
  };
  const serializedStatus = JSON.stringify(status);
  if (!force && serializedStatus === lastApplicationStatus) return;
  lastApplicationStatus = serializedStatus;
  logger.info(message, status);
}
const serviceWorkerClient = createPwaServiceWorkerClient({
  buildVersion: APP_BUILD_VERSION,
  cachePrefix: SERVICE_WORKER_CACHE_PREFIX,
  cacheVersionTimeoutMs: SERVICE_WORKER_CACHE_VERSION_TIMEOUT_MS,
  document: typeof document === "undefined" ? undefined : document,
  enabled: SERVICE_WORKER_ENABLED,
  isPageIdle: () => isPageIdle(),
  navigator: typeof navigator === "undefined" ? undefined : navigator,
  onStateChange: () => {
    if (applicationStatusReady) logApplicationStatus("Application status changed");
    renderWebappRootIfReady();
  },
  sessionStorage: typeof sessionStorage === "undefined" ? undefined : sessionStorage,
  updateIntervalMs: SERVICE_WORKER_UPDATE_INTERVAL_MS,
  window: typeof window === "undefined" ? undefined : window,
});

if (typeof window !== "undefined") {
  window.ROM_WEAVER_SERVICE_WORKER = {
    forceCacheAndReload: () => serviceWorkerClient.forceCacheAndReload(),
    getState: () => serviceWorkerClient.getState(),
    refreshCacheVersion: () => serviceWorkerClient.refreshCacheVersion(),
  };
}

const applySettingsToRuntime = (settings: SettingsState) => {
  setByteUnitSystem(settings.byteUnits);
  setOfflineWarmupEnabled(settings.offlineCopyEnabled);
  configureLogger({ level: typeof settings.logLevel === "string" ? settings.logLevel : undefined });
  if (applicationStatusReady) logApplicationStatus("Application status changed");
  logger.debug("Applying runtime settings", {
    logLevel: settings.logLevel,
    byteUnits: settings.byteUnits,
    threads: settings.threads,
  });
};

// A path the app does not serve is the not-found page where it stands, whatever document the host sent.
let isNotFoundPage = document.documentElement.dataset.page === "not-found" || matchAppRoute() === null;
// Old weave links used the Apply route's query/hash state. Keep guided
// samples and URL sessions shareable, but replace their route before React
// chooses a workflow. Direct ROM/patch sessions remain on Apply.
const legacyWorkflowPath = (pathname: string): string =>
  pathname
    .replace(/\/(?:apply-patches|apply-patch)(?:\.html|\/index\.html|\/)?$/iu, "/apply-rom-patches")
    .replace(/\/(?:weave-patches|bundle-patches|bundle|weave)(?:\.html|\/index\.html|\/)?$/iu, "/weave-rom-patches");

const legacyWeaveTargetView = (url: URL, currentView: WebappView | null): WebappView | null => {
  const params = url.searchParams;
  const hasWeaveSession = params.has("weave") || params.has("bundle");
  const onPatcher = currentView === "patcher";
  const hasLegacyGuide = onPatcher && ["weave", "bundle"].includes(params.get("guide") || "");
  const hasLegacyHash = onPatcher && ["#weave", "#bundle"].includes(url.hash.toLowerCase());
  // A weave link on the Emulator page asks to play it.
  if (hasWeaveSession) return currentView === "test" ? null : "weave";
  if (hasLegacyGuide || hasLegacyHash) return "weave";
  return params.has("rom") || params.has("patch") ? "patcher" : null;
};

const replaceLegacyWeaveRoute = (): boolean => {
  if (isNotFoundPage) return false;
  let currentUrl = new URL(window.location.href);
  const renamedPath = legacyWorkflowPath(currentUrl.pathname);
  const routeWasRenamed = renamedPath !== currentUrl.pathname;
  if (routeWasRenamed) {
    currentUrl.pathname = renamedPath;
    window.history.replaceState(window.history.state, "", currentUrl);
    currentUrl = new URL(window.location.href);
  }
  const locale = readWorkflowLocaleFromPathname(currentUrl.pathname, APP_BASE_PATH) ?? "en";
  const currentView = matchAppRoute(currentUrl.pathname);
  const targetView = legacyWeaveTargetView(currentUrl, currentView);
  if (!targetView || currentView === targetView) return routeWasRenamed;
  const nextUrl = new URL(
    localizedWorkflowSlug(targetView === "weave" ? "weave-rom-patches" : "apply-rom-patches", locale),
    readAppBaseUrl(),
  );
  nextUrl.search = currentUrl.search;
  window.history.replaceState(window.history.state, "", nextUrl);
  return true;
};
const weaveRouteWasReplaced = replaceLegacyWeaveRoute();

// `?mode=` on a Create URL is one-shot: it leaves the address bar once a render hands it to
// the root, so Back or Forward to that entry cannot reapply it over the reader's own choice.
// Until then it stays in the URL, so a boot-gate reload for cross-origin isolation reads it
// again. The request is held until the reader leaves Create, so a form that mounts later
// still receives it.
let pendingCreatorMode: CreatorMode | null = null;
let creatorModeInUrl = false;
const takeCreatorModeFromUrl = () => {
  const mode = readCreatorModeFromSearch(window.location.search);
  if (!mode || matchAppRoute() !== "creator") return;
  pendingCreatorMode = mode;
  creatorModeInUrl = true;
};
const dropCreatorModeFromUrl = () => {
  if (!creatorModeInUrl) return;
  creatorModeInUrl = false;
  const url = new URL(window.location.href);
  url.search = removeCreatorModeFromSearch(url.search);
  window.history.replaceState(window.history.state, "", url);
};
takeCreatorModeFromUrl();

// Like `?mode=`, `?output=chd` leaves the URL once the root receives it.
// Compress keeps the requested format until the reader leaves or resets the page.
let pendingRequestedOutput: RequestedOutput | null = null;
let requestedOutputInUrl = false;
const takeRequestedOutputFromUrl = () => {
  const output = readRequestedOutputFromSearch(window.location.search);
  if (!output || matchAppRoute() !== "compress") return;
  pendingRequestedOutput = output;
  requestedOutputInUrl = true;
};
const dropRequestedOutputFromUrl = () => {
  if (!requestedOutputInUrl) return;
  requestedOutputInUrl = false;
  const url = new URL(window.location.href);
  url.search = removeRequestedOutputFromSearch(url.search);
  window.history.replaceState(window.history.state, "", url);
};
takeRequestedOutputFromUrl();
// The view the served document was prerendered as. Dev serves unstamped documents, which follow the route.
const servedDocumentView: WebappView =
  (document.documentElement.dataset.view as WebappView | undefined) ?? matchAppRoute() ?? "home";

// `?weave=` / `?rom=&patch=` URL API, parsed once per page lifetime. The
// params stay in the address bar so the session URL remains shareable; only
// this boot-time read consumes them.
const urlSessionParse =
  typeof window === "undefined"
    ? { request: null, warnings: [] }
    : readUrlSessionRequest(window.location.search, readAppBaseUrl());
for (const warning of urlSessionParse.warnings) {
  logger.warn(`url session: ${warning}`);
}
const settingsStorage = typeof localStorage === "undefined" ? undefined : localStorage;
// Before the controller loads saved settings: they start from the defaults a self-hosted server seeds.
applyHostDefaultSettings(settingsStorage);
const webappController = createWebappRootController({
  initialHistoryMode: isNotFoundPage ? "none" : "replace",
  onApplySettings: applySettingsToRuntime,
  onCreatorViewRequested: () => true,
  onLocalizationChange: () => undefined,
  storage: settingsStorage,
});
applySettingsToRuntime(webappController.getState().settings);
if (FORCE_HTTPS_HOSTS.indexOf(location.hostname) !== -1 && location.protocol === "http:")
  location.href = window.location.href.replace("http:", "https:");
else serviceWorkerClient.initialize();
logger.info("Browser environment", collectBrowserInfo());
let loggedView = "";
const logViewStep = () => {
  const { currentView } = webappController.getState();
  if (currentView === loggedView) return;
  loggedView = currentView;
  logStep("page", `showing ${VIEW_TO_ROUTE_SLUG[currentView] || "home"}`);
};
logViewStep();
webappController.subscribe(logViewStep);
applicationStatusReady = true;

// The landing tab's workflow form is its own chunk. Start it at module
// evaluation, then wait for it before hydration so React does not commit a
// Suspense fallback over the prerendered form. A docs document additionally
// waits for the served guide's HTML chunk, which hydration must find in the
// docs page cache. A failed load resolves anyway - the route's Suspense
// boundary owns the error.
const preloadInitialWorkflowRoute = async (): Promise<unknown> => {
  const { currentView: view, settings } = webappController.getState();
  // The first render after hydration MUST have the browser or saved language
  // catalog available so it does not flash untranslated messages.
  const catalogs = [preloadCatalog(), preloadCatalog(settings.language)];
  await Promise.all([preloadWorkflowRoute(view), ...catalogs]);
  if (view === "docs") await preloadDocsRouteHtml();
  return undefined;
};
const initialWorkflowRoute = isNotFoundPage ? Promise.resolve() : preloadInitialWorkflowRoute().catch(() => undefined);
let initialWorkflowRouteReady = false;
void initialWorkflowRoute.then(() => {
  initialWorkflowRouteReady = true;
  renderWebappRoot();
});

let webappRootInitialized = false;
let appRoot: Root | null = null;
let appRootHydrating = false;
let renderQueuedWhileHydrating = false;
// Whether index.html shipped the prerendered boot shell inside #webapp-root.
let hadPrerenderedShell = false;

const markWebappMounted = () => {
  const appRootElement = document.getElementById("webapp-root");
  if (!appRootElement) return;
  const firstMount = appRootElement.hasAttribute("aria-busy");
  if (firstMount && hadPrerenderedShell) {
    // Same synchronous step as releasing aria-busy, so the panel never
    // leaves the settled state. Docs has its own settled rule, and What's new
    // prerenders only its heading (the changelog arrives after hydration), so
    // both keep their own entry.
    appRootElement
      .querySelector<HTMLElement>(".panel.workflow:not([hidden]):not(#panel-docs, #panel-whats-new)")
      ?.setAttribute("data-shell-panel", "");
    appRootElement.dataset.shellSettled = "true";
  }
  appRootElement.removeAttribute("aria-busy");
  if (!firstMount) return;
  // Last, so any state change it triggers lands on a fully settled first frame.
  replayShellClicks(appRootElement);
  replayShellSelections(appRootElement);
};

const WebappClientRoot = (props: WebappRootProps) => {
  useLayoutEffect(() => {
    const wasHydrating = appRootHydrating;
    appRootHydrating = false;
    markWebappMounted();
    if (!(wasHydrating || renderQueuedWhileHydrating)) return;
    renderQueuedWhileHydrating = false;
    queueMicrotask(renderWebappRoot);
  }, []);
  return createElement(WebappRoot, props);
};

const patcherSessionHasFormChanges = (session: ReturnType<typeof webappController.getState>["patcherSession"]) =>
  !!(session.outputName.trim() || (session.outputCompression && session.outputCompression !== "none"));

const getNavigationGuardState = () => {
  const state = webappController.getState();
  return {
    creatorState: {
      modifiedFilePresent: state.creatorSession.modifiedFilePresent,
      originalFilePresent: state.creatorSession.originalFilePresent,
      outputName: state.creatorSession.outputName,
      patchType: state.creatorSession.patchType,
    },
    outputState: {
      pendingDownloadFileName: state.patcherSession.pendingDownloadFileName,
    },
    patcherFormEdited: patcherSessionHasFormChanges(state.patcherSession),
    patchStackState: {
      items: Array.from({ length: state.patcherSession.patchCount }),
    },
    romFilePresent: state.patcherSession.romFilePresent,
    ppfUndoActive: state.ppfUndoSession.active,
    playlistActive: state.playlistSession.active,
    compressActive: state.compressSession.active,
    convertActive: state.convertSession.active,
    saveEditorActive: state.saveEditorSession.active,
    trimState: {
      outputName: state.trimSession.outputName,
      sourceFilePresent: state.trimSession.sourceFilePresent,
    },
  };
};

// The settings and log console is a native <dialog>. The confirmation and agent approval dialogs and
// every Modal carry aria-modal.
const OPEN_MODAL_SELECTOR = 'dialog[open], [role="dialog"][aria-modal="true"]';

// Checks more than the unload guard does. The extra checks stay out of the guard so closing a tab
// does not warn.
const isPageIdle = () => {
  if (shouldWarnBeforeUnload(getNavigationGuardState())) return false;
  if (getEmulatorSessionState().entries.length > 0) return false;
  if (getWorkbenchActivity().state !== "idle") return false;
  if (isFilePickerOpen()) return false;
  return !document.querySelector(OPEN_MODAL_SELECTOR);
};

const isLikelyViteReloadTimer = (handler: TimerHandler, timeout?: number) => {
  if (timeout !== VITE_PAGE_RELOAD_TIMEOUT_MS) return false;
  if (typeof handler === "function") return VITE_RELOAD_PATTERN.test(Function.prototype.toString.call(handler));
  if (typeof handler === "string") return handler.indexOf("location.reload") !== -1;
  return false;
};

const installViteReloadGuard = () => {
  if (!(import.meta.hot && typeof window !== "undefined")) return;
  const guardedSetTimeout = window.setTimeout as typeof window.setTimeout & { __romWeaverViteReloadGuard?: boolean };
  if (guardedSetTimeout.__romWeaverViteReloadGuard) return;
  const originalSetTimeout = window.setTimeout.bind(window) as typeof window.setTimeout;
  const nextSetTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    if (isLikelyViteReloadTimer(handler, timeout)) {
      deferViteReload({ source: "vite" });
      return originalSetTimeout(() => undefined, 0);
    }
    return originalSetTimeout(handler, timeout, ...args);
  }) as typeof window.setTimeout & { __romWeaverViteReloadGuard?: boolean };
  nextSetTimeout.__romWeaverViteReloadGuard = true;
  window.setTimeout = nextSetTimeout;
};

const isPageUpdateReady = () => vitePageUpdateState.ready || takeoverFileMissing;

const reloadPendingUpdate = async (): Promise<boolean> => {
  if (!(isPageUpdateReady() && (await confirmReloadUpdate()))) return false;
  window.location.reload();
  return true;
};

// After an update takes over, this page keeps running its own build. A file that build loads later
// can be gone from the host and every cache. Only a reload recovers.
const markTakeoverFileMissing = (message: string, details: Record<string, unknown>) => {
  if (takeoverFileMissing || !serviceWorkerClient.hasUpdateTakenOver()) return;
  logger.warn(message, details);
  takeoverFileMissing = true;
  renderWebappRootIfReady();
};

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    markTakeoverFileMissing("A file of this page's build failed to load after an update took over", {
      error: String(event.payload),
    });
  });
  // Worker scripts and WebAssembly files fail without a page event, so the worker reports them.
  navigator.serviceWorker?.addEventListener("message", (event) => {
    const data = (event.data ?? {}) as Record<string, unknown>;
    if (data.action !== "build-file-missing") return;
    markTakeoverFileMissing("A file of this page's build is missing after an update took over", { url: data.url });
  });
  // A page in the back/forward cache is no open tab to the worker, which may have deleted its build's files.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) markTakeoverFileMissing("Restored from the back/forward cache after an update took over", {});
  });
}

import.meta.hot?.on("rom-weaver:reload-available", (payload) => {
  markRomWeaverRunnerStale();
  vitePageUpdateState = createVitePageUpdateState(payload);
  renderWebappRootIfReady();
});
import.meta.hot?.on("vite:beforeFullReload", (payload) => {
  // Defer full reload to the in-app update guard.
  markRomWeaverRunnerStale();
  deferViteReload({ label: payload?.path, source: "vite" });
});

// Every direct route gets a shell for its own view. A route shell MUST match
// the view used for hydration or React discards the server-rendered content.
const PRERENDERED_VIEWS = new Set<WebappView>([
  "weave",
  "checksum",
  "compress",
  "convert",
  "creator",
  "docs",
  "home",
  "identify",
  "patcher",
  "playlist",
  "ppf-undo",
  "save-editor",
  "extract",
  "test",
  "trim",
  "whats-new",
]);

// Hydration has to start from the view the *served document* was rendered as,
// or React discards the whole shell - never from controller state, which may
// already have normalized the address bar.
const readHydrationView = (): WebappView =>
  PRERENDERED_VIEWS.has(servedDocumentView) ? servedDocumentView : "patcher";

const readHydrationAlphaToolsEnabled = (): boolean => document.documentElement.dataset.alphaToolsEnabled === "true";

/** Finds the mount element on the first render and creates the root there, unless its shell can be hydrated. */
const prepareAppRoot = (): { appRootElement: HTMLElement | null; shouldHydrate: boolean } => {
  const appRootElement = document.getElementById("webapp-root");
  if (!appRootElement) return { appRootElement, shouldHydrate: false };
  hadPrerenderedShell = appRootElement.childElementCount > 0;
  // Without a prerendered shell nothing is on screen to keep settled.
  // So the busy-phase CSS MUST NOT postpone panel-in until aria-busy releases.
  if (!hadPrerenderedShell) appRootElement.dataset.shellAbsent = "true";
  // Always drained, shell or not, so the inline capture listener stops here.
  captureShellClicks();
  // A not-found page over any other document has no markup to adopt.
  const servedNotFoundDocument = document.documentElement.dataset.page === "not-found";
  const shouldHydrate = hadPrerenderedShell && !weaveRouteWasReplaced && (!isNotFoundPage || servedNotFoundDocument);
  if (!shouldHydrate) appRoot = createRoot(appRootElement);
  return { appRootElement, shouldHydrate };
};

const createHydrationState = (state: WebappRootProps["state"]): WebappRootProps["state"] => {
  const settings = {
    // The prerendered shell knows only the built-in defaults; server defaults apply after hydration.
    ...getBuiltInDefaultSettings(),
    alphaToolsEnabled: readHydrationAlphaToolsEnabled(),
    language: document.documentElement.dataset.shellLanguage || document.documentElement.lang || "en",
    // index.html also paints the runtime chip from this flag, so the first client render MUST agree.
    offlineCopyEnabled: document.documentElement.dataset.offlineCopyEnabled !== "false",
    // index.html paints the thread count from saved settings alone, before host-config/settings.js runs.
    threads: loadSettings(settingsStorage, getBuiltInDefaultSettings()).threads,
  };
  return {
    ...state,
    currentView: readHydrationView(),
    draftSettings: { ...settings },
    settings,
    startup: { message: "", status: "ready" as const },
  };
};

/** Forgets the URL's one-time view requests once another view is open. Also takes them out of the address bar. */
const dropServedUrlRequests = (currentView: WebappView, shouldHydrate: boolean) => {
  if (currentView !== "creator") pendingCreatorMode = null;
  if (!shouldHydrate) dropCreatorModeFromUrl();
  if (currentView !== "compress") pendingRequestedOutput = null;
  if (!shouldHydrate) dropRequestedOutputFromUrl();
};

const renderWebappRoot = (): undefined => {
  // Suppress all renders (including reactive ones from the service worker state machine) while the boot
  // gate is closed, so the un-isolated first document stays on the static background until the SW reload.
  if (serviceWorkerBootGate.isGated()) return undefined;
  if (!initialWorkflowRouteReady) return undefined;
  if (appRootHydrating) {
    renderQueuedWhileHydrating = true;
    return undefined;
  }
  const { appRootElement, shouldHydrate } = appRoot ? { appRootElement: null, shouldHydrate: false } : prepareAppRoot();
  const serviceWorkerCache = serviceWorkerClient.getState();
  const state = webappController.getState();
  dropServedUrlRequests(state.currentView, shouldHydrate);
  const rootState: WebappRootProps["state"] = shouldHydrate ? createHydrationState(state) : state;
  // The prerendered shell cannot know the query. A reset page MUST NOT load it again.
  const isUrlSpent = shouldHydrate || pageResetKey > 0;
  const webappRoot = createElement(WebappClientRoot, {
    actions: {
      onCancelConfirmation: () => closeConfirmationDialog(false),
      onCloseSettings: () => {
        // Back closes Settings under an open question, which MUST NOT stay answerable.
        if (resolvePendingConfirmation) closeConfirmationDialog(false);
        webappController.closeSettings();
      },
      onAccentChange: (accent) => webappController.setAccent(accent),
      onAlternateConfirmation: () => closeConfirmationDialog("alternate"),
      onConfirmConfirmation: () => closeConfirmationDialog(true),
      onConfirmPickReset: confirmPickReset,
      onConfirmExternalNavigation: async () => {
        const navigationGuardState = getNavigationGuardState();
        if (!shouldWarnBeforeUnload(navigationGuardState)) return true;
        const localizer = getAppLocalizer();
        return requestConfirmation({
          cancelLabel: localizer.message("ui.confirm.stay"),
          confirmLabel: localizer.message("ui.confirm.leaveConfirm"),
          level: "leave",
          message: localizer.message("ui.confirm.leaveBody"),
          title: localizer.message("ui.confirm.leaveTitle"),
        });
      },
      onCreatorModifiedChange: (file) => webappController.setCreatorModifiedState(file),
      onCreatorOriginalChange: (file) => webappController.setCreatorOriginalState(file),
      onCreatorPatchTypeChange: (patchType) => webappController.setCreatorPatchType(patchType),
      onCreatorSettingsChange: (settings) => webappController.setCreatorSettingsState(settings),
      onDraftChange: (field, value) =>
        webappController.updateDraftSetting(field as Parameters<typeof webappController.updateDraftSetting>[0], value),
      onDetailedViewEnabledChange: (enabled) => webappController.setDetailedViewEnabled(enabled),
      onLanguageChange: (language) => webappController.setLanguage(language),
      onLogLevelChange: (level) => webappController.setLogLevel(level),
      onOfflineCopyEnabledChange: (enabled) => webappController.setOfflineCopyEnabled(enabled),
      onOpenSettings: () => webappController.openSettings(),
      onAlwaysPatchAnyway: () => webappController.setRequireInputChecksumMatch(false),
      onPatcherWeavePackageChange: (value) => webappController.setWeavePackage(value),
      onPatcherInputsChange: (inputs) => webappController.setPatcherInputState(inputs),
      onPatcherPatchesChange: (patches) => webappController.setPatcherPatchState(patches),
      onPatcherSettingsChange: (settings) => webappController.setPatcherSettingsState(settings),
      onReloadUpdate: () => {
        void reloadPendingUpdate();
      },
      onReset: () => {
        void (async () => {
          const localizer = getAppLocalizer();
          const accepted = await requestConfirmation({
            cancelLabel: localizer.message("ui.common.cancel"),
            confirmLabel: localizer.message("ui.workflow.startOver"),
            level: "discard",
            message: localizer.message("ui.confirm.resetBody"),
            title: localizer.message("ui.confirm.resetTitle"),
          });
          if (!accepted) return;
          // A file that one job failed to close MUST NOT keep the page from clearing. The sweep below skips it.
          await resetRomWeaverRunner({ terminate: true }).catch((error: unknown) => {
            logger.warn("Reset could not close every file", {
              message: error instanceof Error ? error.message : String(error),
            });
          });
          // Close the games first. A game can read its ROM from a stored file the sweep below removes.
          disposeAllEntries();
          const cleanup = resetBrowserTransientOpfs().catch((error: unknown) => {
            logger.warn("Reset OPFS cleanup failed", {
              message: error instanceof Error ? error.message : String(error),
            });
          });
          webappController.resetPage();
          pendingRequestedOutput = null;
          pendingCreatorMode = null;
          pageResetKey += 1;
          renderWebappRoot();
          await cleanup;
        })();
      },
      onResetView: (view) => webappController.resetView(view),
      onRestoreDefaults: () => {
        void (async () => {
          const localizer = getAppLocalizer();
          const accepted = await requestConfirmation({
            cancelLabel: localizer.message("ui.common.cancel"),
            confirmLabel: localizer.message("ui.settings.resetConfirm"),
            level: "discard",
            message: localizer.message("ui.settings.resetBody"),
            title: localizer.message("ui.settings.resetTitle"),
          });
          if (accepted) webappController.restoreDefaults();
        })();
      },
      onSelectView: (view, options) => {
        // A routed drop can recover the missing-page document without losing its files.
        isNotFoundPage = false;
        if (document.documentElement.dataset.page === "not-found") document.documentElement.dataset.page = "app";
        webappController.selectView(view, options);
      },
      onStartGuide: (guide) => {
        const view = GUIDED_SAMPLE_VIEWS[guide];
        if (webappController.selectView(view) !== view) return;
        const url = new URL(window.location.href);
        url.search = "";
        url.searchParams.set("guide", guide);
        window.history.replaceState(window.history.state, "", url);
        requestGuidedSampleStart(guide);
      },
      // The forms report these from passive effects, where the controller's synchronous
      // re-render (flushSync) is not allowed, so each is applied one microtask later.
      onPpfUndoSessionChange: (active) => queueMicrotask(() => webappController.setPpfUndoSessionState(active)),
      onPlaylistSessionChange: (active) => queueMicrotask(() => webappController.setPlaylistSessionState(active)),
      onCompressSessionChange: (active) => queueMicrotask(() => webappController.setCompressSessionState(active)),
      onConvertSessionChange: (active) => queueMicrotask(() => webappController.setConvertSessionState(active)),
      onSaveEditorSessionChange: (active) => queueMicrotask(() => webappController.setSaveEditorSessionState(active)),
      onTrimOutputFormatChange: (format) => webappController.setTrimOutputFormat(format),
      onTrimSettingsChange: (settings) => webappController.setTrimSettingsState(settings),
      onTrimSourceChange: (file) => webappController.setTrimSourceState(file),
    },
    confirmationDialog: confirmationDialogState,
    agentApprovalDialog: {
      state: agentApprovalDialogState,
      onCancel: () => closeAgentApprovalDialog(false),
      onConfirm: () => closeAgentApprovalDialog(true),
    },
    docsSlug: readDocsSlugFromPathname(window.location.pathname, APP_BASE_PATH) ?? "docs",
    workflowEntry: readWorkflowEntryFromPathname(window.location.pathname, APP_BASE_PATH),
    // The prerendered shell cannot know the query; the render after hydration applies it.
    creatorMode: shouldHydrate ? null : pendingCreatorMode,
    requestedOutput: shouldHydrate ? null : pendingRequestedOutput,
    notFound: isNotFoundPage,
    pageUpdate: getPageUpdateState({ ready: !shouldHydrate && isPageUpdateReady() }),
    serviceWorkerCache,
    state: rootState,
    urlSession: !isUrlSpent && urlSessionParse.request ? urlSessionParse : null,
    key: pageResetKey,
  });
  if (shouldHydrate && appRootElement) {
    appRootHydrating = true;
    appRoot = hydrateRoot(appRootElement, webappRoot);
    return undefined;
  }
  const root = appRoot;
  if (!root) return undefined;
  flushSync(() => {
    root.render(webappRoot);
  });
  return undefined;
};
renderWebappRootIfReady = renderWebappRoot;

webappController.subscribe(renderWebappRoot);
installViteReloadGuard();
const disposeWebMcp = installWebMcp({
  getState: () => {
    const { currentView, patcherSession } = webappController.getState();
    return { currentView, patcherSession };
  },
  getRevision: () => JSON.stringify(webappController.getState().settings),
  openAlphaWorkflow: (view) => {
    webappController.selectView(view, { allowDisabledAlpha: true });
  },
  confirmAction: requestAgentApproval,
});
if (import.meta.hot) import.meta.hot.dispose(disposeWebMcp);

// Dialogs, drawers, modals, and run readouts cannot appear before the visitor interacts,
// so their stylesheet is a dynamic import: it starts fetching at boot but never blocks
// first render the way a <link> in the head would. Immediate rather than idle-scheduled,
// so the earliest possible interaction still finds the styles in place. The layer order
// in design-system/index.css keeps its cascade priority intact regardless of when it
// arrives.
import("./design-system/deferred.css").then(
  () => logger.trace("Deferred stylesheet loaded"),
  (error: unknown) =>
    logger.warn("Deferred stylesheet failed to load", {
      message: error instanceof Error ? error.message : String(error || ""),
    }),
);

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key !== LOCAL_STORAGE_SETTINGS_ID) return;
    if (typeof localStorage !== "undefined" && event.storageArea && event.storageArea !== localStorage) return;
    webappController.reloadPersistedSettings();
  });
  // "Hide practice-run links" on the sample link persists through the
  // settings so the Settings panel checkbox can bring it back.
  window.addEventListener(ONBOARDING_DISMISS_EVENT, () => webappController.setOnboardingEnabled(false));
  // "Don't ask" on the support prompt also turns the setting off. The Settings switch can bring it back.
  window.addEventListener(SUPPORT_PROMPT_OFF_EVENT, () => webappController.setSupportPromptEnabled(false));
  window.addEventListener("pagehide", () => webappController.flushSettings());
  // A real page unload - reload, address bar, closing the tab - is the one
  // exit the app cannot soft-navigate. Everything else that could lose staged
  // work already asks first; this was the hole. The browser writes its own
  // wording, so preventDefault is the whole API.
  window.addEventListener("beforeunload", (event) => {
    if (isNotFoundPage || !shouldWarnBeforeUnload(getNavigationGuardState())) return;
    event.preventDefault();
  });
  const syncRouteFromUrl = (scrollTo?: () => void) => {
    if (isNotFoundPage) return;
    replaceLegacyWeaveRoute();
    const view = matchAppRoute();
    if (!view) return;
    webappController.syncRouteLanguage();
    const guide = readGuidedSampleFromSearch(window.location.search);
    const applyRoute = () => {
      const selectedView = webappController.selectView(view, { historyMode: "none" });
      if (selectedView !== view) {
        webappController.selectView(selectedView, { historyMode: "replace" });
        return;
      }
      // Visited workflows stay mounted, so their guide hook cannot reread a new query.
      // Dispatch the same event used by in-place guide starts.
      if (guide) requestGuidedSampleStart(guide);
    };
    // Guide to guide is a page turn inside one route, not a mode switch. The
    // masthead, trail, and dock are identical either side of it while the
    // reader's scroll position is not, so a root crossfade dissolves the whole
    // screen and reads as a reload. The article carries the transition on its
    // own instead (`docs-page-in` in docs.css), and the scroll lands in the
    // same synchronous render, so the new guide is never painted at the old
    // guide's offset first.
    const withinDocs = view === "docs" && webappController.getState().currentView === "docs";
    if (withinDocs) {
      applyRoute();
      scrollTo?.();
      return;
    }
    selectViewWithTransition(applyRoute);
    // A mode switch updates inside a view transition, so the DOM the scroll
    // target lives in only exists on the next frame.
    if (scrollTo) window.requestAnimationFrame(scrollTo);
  };

  // Back/forward carries the browser's own scroll restoration; only a click
  // decides where the reader lands.
  window.addEventListener("popstate", () => {
    rebasePoppedConsoleRoute(webappController.getState().settings.language);
    syncRouteFromUrl();
  });
  document.addEventListener("click", (event) => {
    if (isNotFoundPage) return;
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor) return;
    const url = getSoftNavigationUrl(event, anchor, new URL(window.location.href));
    if (!url) return;
    event.preventDefault();
    window.history.pushState(window.history.state, "", url);
    takeCreatorModeFromUrl();
    takeRequestedOutputFromUrl();
    syncRouteFromUrl(() => {
      if (url.hash) {
        const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
        target?.scrollIntoView({ block: "start" });
        target?.focus({ preventScroll: true });
      } else {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
    });
  });
}

const initializeWebapp = () => {
  if (webappRootInitialized) return;
  webappRootInitialized = true;

  logApplicationStatus("Initializing webapp", true);

  serviceWorkerClient.refreshCacheVersion();
  webappController.setStartupState("loading");
  renderWebappRoot();

  // Weave sessions open the weave workflow, except on the Emulator page, which plays them. Direct
  // ROM/patch sessions use Apply.
  const routeView = matchAppRoute();
  const opensWeave = urlSessionParse.request?.kind === "weave" && routeView !== "test";
  const initialMode = opensWeave ? "weave" : routeView || "patcher";
  webappController.setStartupState("ready");
  webappController.activateInitialView(initialMode, {
    fallbackOnError: true,
    historyMode: isNotFoundPage ? "none" : undefined,
  });
};

const bootWebapp = () => {
  initializeWebapp();
  void getBrowserStorageEstimateState().then(
    (storage) => {
      logger.debug("Browser storage initialized", { storage });
    },
    (error) => {
      logger.debug("Browser storage estimate skipped", {
        message: error instanceof Error ? error.message : String(error || ""),
      });
    },
  );
};

const startWebappBoot = () => serviceWorkerBootGate.start(bootWebapp);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startWebappBoot, { once: true });
} else {
  startWebappBoot();
}
