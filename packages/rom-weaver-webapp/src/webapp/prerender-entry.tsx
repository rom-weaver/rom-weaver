import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { loadCatalog } from "../presentation/localization/catalog.ts";
import { setPrerenderToolLocale } from "./app-routes.ts";
import { getPageUpdateState, createEmptyVitePageUpdateState } from "./page-update-state.ts";
import { createServiceWorkerCacheState } from "./pwa/service-worker-cache-state.ts";
import { createWebappRootController } from "./webapp-controller.ts";
import { createEmptyConfirmationDialogState } from "./webapp-root-types.ts";
import type { WebappRootProps } from "./webapp-root-types.ts";
import { WebappRoot } from "./webapp-root.tsx";
import { preloadDocsRouteHtml, preloadWorkflowRoute } from "./workflow-routes.tsx";
import { DEFAULT_WORKFLOW_LOCALE, readWorkflowLocale } from "./workflow-seo.mjs";

/**
 * Build-time prerender of the landing shell: the exact markup the client's
 * first committed render produces (startup ready, requested public tab, no session),
 * rendered through react-dom/server so index.html can ship it inside
 * #webapp-root and the browser can paint the real shell before the weave
 * executes. The client hydrates this markup in place; see renderWebappRoot in
 * webapp.ts.
 *
 * Workflow forms are lazy route chunks, so the requested tab's module is
 * resolved first - renderToString cannot suspend, and a preloaded route renders
 * synchronously.
 */

const noop = () => undefined;

const createPrerenderActions = (): WebappRootProps["actions"] => ({
  onAccentChange: noop,
  onCancelConfirmation: noop,
  onCloseSettings: noop,
  onConfirmConfirmation: noop,
  onConfirmPickReset: async () => null,
  onAlternateConfirmation: noop,
  onConfirmExternalNavigation: () => Promise.resolve(true),
  onCreatorModifiedChange: noop,
  onCreatorOriginalChange: noop,
  onCreatorPatchTypeChange: noop,
  onCreatorSettingsChange: noop,
  onDraftChange: noop,
  onDetailedViewEnabledChange: noop,
  onLanguageChange: noop,
  onLogLevelChange: noop,
  onOfflineCopyEnabledChange: noop,
  onOpenSettings: noop,
  onAlwaysPatchAnyway: noop,
  onPatcherWeavePackageChange: noop,
  onPatcherInputsChange: noop,
  onPatcherPatchesChange: noop,
  onPatcherSettingsChange: noop,
  onReloadUpdate: noop,
  onReset: noop,
  onResetView: noop,
  onRestoreDefaults: noop,
  onSelectView: noop,
  onStartGuide: noop,
  onPpfUndoSessionChange: noop,
  onPlaylistSessionChange: noop,
  onCompressSessionChange: noop,
  onConvertSessionChange: noop,
  onSaveEditorSessionChange: noop,
  onTrimOutputFormatChange: noop,
  onTrimSettingsChange: noop,
  onTrimSourceChange: noop,
});

type LandingShellOptions = {
  docsSlug?: string;
  localeCode?: string;
  notFound?: boolean;
  view?: WebappRootProps["state"]["currentView"];
  workflowEntry?: WebappRootProps["workflowEntry"];
};

const renderLandingShellHtml = async ({
  docsSlug = "docs",
  localeCode = DEFAULT_WORKFLOW_LOCALE.code,
  notFound = false,
  view: currentView = "home",
  workflowEntry = null,
}: LandingShellOptions = {}): Promise<string> => {
  if (!notFound) {
    await preloadWorkflowRoute(currentView);
    // The docs article is its own per-guide chunk; renderToString cannot
    // suspend, so the requested guide's HTML resolves up front too.
    if (currentView === "docs") await preloadDocsRouteHtml(docsSlug);
  }
  const locale = readWorkflowLocale(localeCode) ?? DEFAULT_WORKFLOW_LOCALE;
  if (locale.code !== DEFAULT_WORKFLOW_LOCALE.code) await loadCatalog(locale.code);
  setPrerenderToolLocale(locale.code === DEFAULT_WORKFLOW_LOCALE.code ? null : locale.code);
  try {
    const controller = createWebappRootController({
      onApplySettings: noop,
      onCreatorViewRequested: () => true,
      onLocalizationChange: noop,
      storage: undefined,
    });
    const baseState = controller.getState();
    const state = {
      ...baseState,
      currentView,
      draftSettings: { ...baseState.draftSettings, language: locale.code },
      settings: { ...baseState.settings, language: locale.code },
      // Match the state of the client's first painted frame: initializeWebapp
      // runs loading -> ready synchronously before the browser can paint.
      startup: { message: "", status: "ready" as const },
    };
    return renderToString(
      createElement(WebappRoot, {
        actions: createPrerenderActions(),
        confirmationDialog: createEmptyConfirmationDialogState(),
        docsSlug,
        workflowEntry,
        notFound,
        pageUpdate: getPageUpdateState(createEmptyVitePageUpdateState()),
        serviceWorkerCache: createServiceWorkerCacheState(),
        state,
        urlSession: null,
      }),
    );
  } finally {
    setPrerenderToolLocale(null);
  }
};

export { renderLandingShellHtml };
