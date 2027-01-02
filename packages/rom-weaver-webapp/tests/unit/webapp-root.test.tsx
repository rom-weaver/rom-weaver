// @vitest-environment happy-dom
import http from "node:http";
import { CHANNEL_BADGE } from "../../src/webapp/build-channel.ts";
import { APP_VERSION } from "../../src/webapp/build-version.ts";
import {
  createLocalizedWorkflowRoute,
  createSocialImageMetadata,
  WHATS_NEW_ROUTE,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_SEO_ROUTES,
  withChannelBadge,
} from "../../src/webapp/workflow-seo.mjs";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { DOC_PAGE_LOADERS } from "virtual:rom-weaver-docs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { configureLogger } from "../../src/lib/logging.ts";
import { readRemotePlay, requestRemoteChoice, takeRemotePlay } from "../../src/lib/remote/remote-play-request.ts";
import type { LogRecord } from "../../src/types/logging.ts";
import { preloadCatalog } from "../../src/presentation/localization/index.ts";
import { useStagedFiles } from "../../src/public/react/staged-files.ts";
import { createEmptyVitePageUpdateState, getPageUpdateState } from "../../src/webapp/page-update-state.ts";
import { createServiceWorkerCacheState } from "../../src/webapp/pwa/service-worker-cache-state.ts";
import { createWebappRootController } from "../../src/webapp/webapp-controller.ts";
import { createEmptyConfirmationDialogState } from "../../src/webapp/webapp-root-types.ts";
import type { WebappRootProps } from "../../src/webapp/webapp-root-types.ts";
import { resolveThreads, selectViewWithTransition, WebappRoot } from "../../src/webapp/webapp-root.tsx";
import { preloadWorkflowRoute } from "../../src/webapp/workflow-routes.tsx";
import { emptyIdentifyDeployment } from "./empty-identify-deployment.ts";

vi.mock("../../src/platform/browser/identify-packs.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/platform/browser/identify-packs.ts")>()),
  loadIdentifyIndexAndCatalog: vi.fn(async () => emptyIdentifyDeployment),
}));

const appBase = vi.hoisted(() => ({ path: "/" }));
vi.mock("../../src/webapp/app-base.ts", () => ({
  get APP_BASE_PATH() {
    return appBase.path;
  },
}));

const mocks = vi.hoisted(() => ({
  onApplyQuery: undefined as Parameters<
    typeof import("../../src/webapp/components/shell.tsx").Masthead
  >[0]["onApplyQuery"],
  fetchChangelog: vi.fn(),
  mastheadFails: false,
  onRomSearchableChange: undefined as ((searchable: boolean, replaceable: boolean) => void) | undefined,
  romLookupRequest: undefined as unknown,
  queryOfflineReadyState: vi.fn(async () => null),
  requestEmulatorStartFromUserAction: vi.fn(),
  scheduleOfflineWarmup: vi.fn(() => () => undefined),
}));

vi.mock("../../src/public/react/emulator-audio-context.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/public/react/emulator-audio-context.ts")>()),
  requestEmulatorStartFromUserAction: mocks.requestEmulatorStartFromUserAction,
}));

vi.mock("../../src/webapp/pwa/offline-warmup-client.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/webapp/pwa/offline-warmup-client.ts")>();
  return {
    ...actual,
    queryOfflineReadyState: mocks.queryOfflineReadyState,
    scheduleOfflineWarmup: mocks.scheduleOfflineWarmup,
  };
});

// Records each ROM runtime preload a view schedules, and still schedules it.
const runtimePreload = vi.hoisted(() => ({ scheduled: vi.fn() }));
vi.mock("../../src/webapp/browser-runtime-preload.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/webapp/browser-runtime-preload.ts")>();
  return {
    scheduleBrowserRuntimePreload: (preload: () => void) => {
      runtimePreload.scheduled();
      return actual.scheduleBrowserRuntimePreload(preload);
    },
  };
});

// Lets a test fail a part of the page outside the panels, which only the root boundary covers.
vi.mock("../../src/webapp/components/shell.tsx", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/webapp/components/shell.tsx")>();
  return {
    ...actual,
    Masthead: (props: Parameters<typeof actual.Masthead>[0]) => {
      if (mocks.mastheadFails) throw new TypeError("Failed to fetch dynamically imported module");
      mocks.onApplyQuery = props.onApplyQuery;
      return <actual.Masthead {...props} />;
    },
  };
});

// Reports what the Apply form holds, without staging files.
vi.mock("../../src/public/react/apply-patch-form.tsx", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/public/react/apply-patch-form.tsx")>();
  return {
    ...actual,
    ApplyPatchForm: (props: Parameters<typeof actual.ApplyPatchForm>[0]) => {
      if (props.onRomSearchableChange) mocks.onRomSearchableChange = props.onRomSearchableChange;
      mocks.romLookupRequest = props.romLookupRequest;
      return <actual.ApplyPatchForm {...props} />;
    },
  };
});

// Stub the network-backed changelog so this suite can focus on route and dialog state.
vi.mock("../../src/webapp/components/changelog-panel.tsx", () => ({ ChangelogPanel: () => null }));

const noop = () => undefined;

type Actions = WebappRootProps["actions"];

const createActions = () => {
  const calls = new Map<string, ReturnType<typeof vi.fn>>();
  const actions = new Proxy({} as Record<string, unknown>, {
    get: (_target, property: string) => {
      if (property === "onConfirmExternalNavigation") return async () => true;
      let handler = calls.get(property);
      if (!handler) {
        handler = vi.fn();
        calls.set(property, handler);
      }
      return handler;
    },
  }) as unknown as Actions;
  const called = (name: string) => {
    let handler = calls.get(name);
    if (!handler) {
      handler = vi.fn();
      calls.set(name, handler);
    }
    return handler;
  };
  return { actions, called };
};

const baseState = () => {
  const controller = createWebappRootController({
    onApplySettings: noop,
    onCreatorViewRequested: () => true,
    onLocalizationChange: noop,
    storage: undefined,
  });
  return { ...controller.getState(), startup: { message: "", status: "ready" as const } };
};

const renderRoot = async ({
  currentView = "patcher" as WebappRootProps["state"]["currentView"],
  docsSlug,
  workflowEntry,
  notFound = false,
  serviceWorkerStatus = null as WebappRootProps["serviceWorkerCache"]["serviceWorkerStatus"],
  settingsDialogOpen = false,
  detailedViewEnabled = false,
  language,
  updateReady = false,
}: {
  currentView?: WebappRootProps["state"]["currentView"];
  docsSlug?: WebappRootProps["docsSlug"];
  workflowEntry?: WebappRootProps["workflowEntry"];
  notFound?: boolean;
  serviceWorkerStatus?: WebappRootProps["serviceWorkerCache"]["serviceWorkerStatus"];
  settingsDialogOpen?: boolean;
  detailedViewEnabled?: boolean;
  language?: string;
  updateReady?: boolean;
} = {}) => {
  if (!notFound) await preloadWorkflowRoute(currentView);
  const { actions, called } = createActions();
  const state = baseState();
  state.settings.detailedViewEnabled = detailedViewEnabled;
  if (language) state.settings.language = language;
  const root = (confirmationDialog = createEmptyConfirmationDialogState(), view = currentView) => (
    <WebappRoot
      actions={actions}
      docsSlug={docsSlug}
      workflowEntry={workflowEntry}
      confirmationDialog={confirmationDialog}
      notFound={notFound}
      pageUpdate={getPageUpdateState({ ...createEmptyVitePageUpdateState(), ready: updateReady })}
      serviceWorkerCache={{ ...createServiceWorkerCacheState(), serviceWorkerStatus }}
      state={{ ...state, currentView: view, settingsDialogOpen }}
      urlSession={null}
    />
  );
  const view = render(root());
  /** Re-renders as the controller does after `requestConfirmation`. */
  const rerenderWithConfirmation = (confirmationDialog: WebappRootProps["confirmationDialog"]) =>
    view.rerender(root(confirmationDialog));
  /** Re-renders on another view, as the controller does once the visitor navigates. */
  const rerenderOnView = (nextView: WebappRootProps["state"]["currentView"]) =>
    view.rerender(root(createEmptyConfirmationDialogState(), nextView));
  return { ...view, called, rerenderOnView, rerenderWithConfirmation };
};

const fileDragEvent = (type: string, target: EventTarget = document, files: File[] = []) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      dropEffect: "none",
      files,
      items: files.map((file) => ({ getAsFile: () => file, kind: "file" })),
      types: ["Files"],
    },
  });
  Object.defineProperty(event, "target", { value: target });
  return event;
};

const changelogResponse = (version: string, summary: string) => ({
  json: () =>
    Promise.resolve([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: {
          changelogUrl: "https://github.com/rom-weaver/rom-weaver/blob/main/CHANGELOG.md",
          notes: [{ groups: [{ entries: [{ summary }], title: "Highlights" }], version }],
          repositoryUrl: "https://github.com/rom-weaver/rom-weaver",
          truncated: false,
          version,
        },
        subject: "release",
      },
    ]),
  ok: true,
});

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetchChangelog.mockResolvedValue(changelogResponse(APP_VERSION, "Shiny highlight")));
});

beforeEach(() => {
  appBase.path = "/";
  vi.spyOn(http, "request");
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  expect(http.request).not.toHaveBeenCalled();
  for (const [input] of mocks.fetchChangelog.mock.calls) {
    const url = new URL(String(input));
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toMatch(/\/changelog\.json$/u);
  }
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A nav row by its visible label, from whichever layout the test names. */
const navRow = (container: HTMLElement, name: string, scope = ".side-nav") =>
  Array.from(container.querySelectorAll<HTMLElement>(`${scope} .nav-row, ${scope} .guide-nav a`)).find(
    (row) => (row.querySelector(".nav-row-label")?.firstChild?.textContent ?? row.textContent)?.trim() === name,
  ) as HTMLElement;

describe("resolveThreads", () => {
  it("keeps an explicit count and falls back for anything unusable", () => {
    expect(resolveThreads(6)).toBe(6);
    expect(resolveThreads("6")).toBe(6);
    expect(resolveThreads("auto")).toBeGreaterThanOrEqual(1);
    expect(resolveThreads(0)).toBeGreaterThanOrEqual(1);
    expect(resolveThreads(undefined)).toBeGreaterThanOrEqual(1);
  });
});

describe("selectViewWithTransition", () => {
  it("runs the selection", () => {
    const select = vi.fn();
    selectViewWithTransition(select);
    expect(select).toHaveBeenCalledTimes(1);
  });
});

describe("the workbench shell", () => {
  it.each(["patcher", "home", "docs"] as const)("shows one shared legal footer on %s", async (currentView) => {
    const { container } = await renderRoot({ currentView });
    const footers = container.querySelectorAll("footer.page-footer");
    expect(footers).toHaveLength(1);
    expect(footers[0]?.textContent).toBe("On-device. Offline support. No telemetry.AboutPrivacy");
    expect(footers[0]?.querySelector('a[href="/docs/about"]')?.textContent).toBe("About");
    expect(footers[0]?.querySelector('a[href="/docs/privacy"]')?.textContent).toBe("Privacy");
    expect(footers[0]?.querySelector(".page-footer-links")?.className).toBe("page-footer-links");
    expect(footers[0]?.querySelectorAll(".page-footer-link")).toHaveLength(2);
    expect(container.querySelector("main footer.page-footer")).toBeNull();
    expect(container.querySelector(".hero-privacy")).toBeNull();
  });

  it("mounts the requested workflow panel and names the page for it", async () => {
    const { container } = await renderRoot();

    expect(container.querySelector("#panel-patcher")).not.toBeNull();
    expect(container.querySelector("#panel-patcher")?.hasAttribute("hidden")).toBe(false);
    expect(container.querySelector("#panel-creator")).toBeNull();
    expect(document.title).toContain("ROM Weaver");
    expect(document.documentElement.dataset.alphaToolsEnabled).toBeDefined();
  });

  it.each([
    ["de", "de"],
    ["es", "es"],
    ["en", "en"],
    ["pt-br", "pt-BR"],
    ["id", "id"],
    ["fr", "fr"],
  ])("marks the document language as %s once the locale is active", async (language, expected) => {
    document.documentElement.lang = "en";
    await renderRoot({ language });

    expect(document.documentElement.lang).toBe(expected);
  });

  it("keeps a translated guide's language on the page and the interface language on the app", async () => {
    document.documentElement.lang = "es";
    const { container } = await renderRoot({ currentView: "docs", docsSlug: "docs/es/extract-chd", language: "en" });

    expect(document.documentElement.lang).toBe("es");
    expect(container.querySelector(".rw-app")?.getAttribute("lang")).toBe("en");
  });

  it("names the Save Editor row and page title in full, not Saves", async () => {
    const { container } = await renderRoot({ currentView: "save-editor" });

    expect(navRow(container, "Save Editor")).toBeTruthy();
    expect(navRow(container, "Saves")).toBeUndefined();
    expect(document.title).toContain("Save Editor");
  });

  it("renders the not-found workbench with links out and no workflow panels", async () => {
    const { container } = await renderRoot({ notFound: true });

    expect(container.querySelector(".not-found-page")).not.toBeNull();
    expect(container.querySelector("footer.page-footer")).not.toBeNull();
    expect(container.querySelector(".not-found-home")?.getAttribute("href")).toBe("/apply-rom-patches");
    expect(container.querySelector("#panel-patcher")).toBeNull();
    expect(container.querySelector(".workbench")?.className).toContain("is-not-found");
  });

  it("opens the Emulator for a server game chosen on the not-found page", async () => {
    const { called } = await renderRoot({ notFound: true });
    const entry = {
      etag: null,
      kind: "file" as const,
      modifiedAt: null,
      name: "a.nes",
      path: "a.nes",
      size: 3,
      url: "https://host.example/roms/a.nes",
    };
    onTestFinished(() => {
      takeRemotePlay();
    });

    act(() => requestRemoteChoice(entry));
    fireEvent.click(await within(document.body).findByRole("button", { name: /Emulate/ }));

    // A new page load would drop the request, so the view changes in this one.
    expect(called("onSelectView")).toHaveBeenCalledWith("test");
    expect(readRemotePlay()).toEqual(entry);
  });

  it("links each place once on the not-found page", async () => {
    const { container } = await renderRoot({ notFound: true });

    const hrefs = [...container.querySelectorAll(".not-found-page a")].map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/apply-rom-patches", "/docs", "/rom-emulator", "/docs/faq"]);
    const toolLink = container.querySelector(".not-found-page .related-row-tool");
    expect(toolLink?.textContent).toContain("Emulator");
    expect(toolLink?.getAttribute("href")).toBe("/rom-emulator");
  });

  const pickInFind = async (scope: "apply" | "cheats", leaveFind: () => void) => {
    await act(async () =>
      mocks.onApplyQuery?.(
        {
          checks: { checksums: { crc32: "3610a686" } },
          foundBy: "checksum",
          identification: { matches: [], status: "matched" },
        },
        scope,
        leaveFind,
      ),
    );
  };

  const expectOpened = async (scope: "apply" | "cheats", called: (name: string) => ReturnType<typeof vi.fn>) => {
    if (scope === "apply") expect(called("onSelectView")).toHaveBeenCalledWith("patcher", { leaveEntryPage: true });
    else await waitFor(() => expect(window.location.pathname).toBe("/apply-cheats"));
  };

  it.each(["apply", "cheats"] as const)("opens the %s page for a release Find picked for it", async (scope) => {
    window.history.replaceState({}, "", "/identify-rom");
    const { called } = await renderRoot({ currentView: "identify" });
    const leaveFind = vi.fn();

    await pickInFind(scope, leaveFind);

    expect(called("onConfirmPickReset")).not.toHaveBeenCalled();
    expect(leaveFind).toHaveBeenCalledOnce();
    expect(called("onResetView")).not.toHaveBeenCalled();
    await expectOpened(scope, called);
  });

  it.each(["apply", "cheats"] as const)("asks before a picked game resets the %s page", async (scope) => {
    window.history.replaceState({}, "", "/apply-rom-patches");
    const { called } = await renderRoot();
    await waitFor(() => expect(mocks.onRomSearchableChange).toBeDefined());
    act(() => mocks.onRomSearchableChange?.(false, false));
    const leaveFind = vi.fn();

    called("onConfirmPickReset").mockResolvedValueOnce(null);
    await pickInFind(scope, leaveFind);
    expect(called("onConfirmPickReset")).toHaveBeenCalledWith(scope, false);
    expect(leaveFind).not.toHaveBeenCalled();
    expect(called("onResetView")).not.toHaveBeenCalled();
    expect(called("onSelectView")).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/apply-rom-patches");

    called("onConfirmPickReset").mockResolvedValueOnce("reset");
    await pickInFind(scope, leaveFind);
    expect(leaveFind).toHaveBeenCalledOnce();
    expect(called("onResetView")).toHaveBeenCalledWith("patcher");
    await expectOpened(scope, called);
    // The reset clears a pending lookup, so the pick MUST land after it.
    await waitFor(() => expect(mocks.romLookupRequest).toBeDefined());
  });

  it("keeps the page when the pick only replaces the ROM", async () => {
    window.history.replaceState({}, "", "/apply-rom-patches");
    const { called } = await renderRoot();
    await waitFor(() => expect(mocks.onRomSearchableChange).toBeDefined());
    act(() => mocks.onRomSearchableChange?.(false, true));

    called("onConfirmPickReset").mockResolvedValueOnce("replace");
    await pickInFind("apply", vi.fn());

    expect(called("onConfirmPickReset")).toHaveBeenCalledWith("apply", true);
    expect(called("onResetView")).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.romLookupRequest).toBeDefined());
    // The mounted form already took the one-use replacement.
    const request = mocks.romLookupRequest as { takeReplaceRom: () => boolean };
    expect(request.takeReplaceRom()).toBe(false);
  });

  it("leads with the docs and Find when a docs address is missing", async () => {
    window.history.replaceState({}, "", "/docs/nope-page");
    // The state helper canonicalizes the address to a workflow. A real 404 boot leaves it alone.
    vi.spyOn(window.history, "replaceState").mockImplementation(() => undefined);
    const { container } = await renderRoot({ notFound: true });

    const actions = [...container.querySelectorAll(".not-found-actions > *")].map((action) => action.textContent);
    expect(actions[0]).toBe("Browse docs");
    expect(actions[1]).toBe("Search");
    expect(container.querySelector(".not-found-copy")?.textContent).toContain("This guide may have moved");
    fireEvent.click(container.querySelector(".not-found-search") as HTMLButtonElement);
    expect(container.querySelector(".find-input")).not.toBeNull();
  });

  it("names the docs region by the page's own heading", async () => {
    const { container } = await renderRoot({ currentView: "docs" });

    expect(container.querySelector("#panel-docs")?.getAttribute("aria-labelledby")).toBe("docs-page-title");
    await waitFor(() => expect(container.querySelector("#panel-docs #docs-page-title h1")).not.toBeNull());
  });

  it("links the workflow tabs from a guide page by root-relative path", async () => {
    const { container } = await renderRoot({ currentView: "docs" });

    // A bare slug would resolve under /docs/<guide> and 404.
    for (const href of ["/apply-rom-patches", "/create-rom-patch", "/identify-rom", "/rom-emulator"]) {
      expect(container.querySelector(`a[href="${href}"]`), href).not.toBeNull();
    }
    expect(container.querySelector('a[href="apply-rom-patches"]')).toBeNull();
  });

  it("renders the not-found page in the browser locale", async () => {
    const languages = vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["de"]);
    await preloadCatalog("de");
    try {
      const { container } = await renderRoot({ notFound: true });

      expect(container.querySelector("#not-found-title")?.getAttribute("aria-label")).toBe("404: Seite nicht gefunden");
      expect(container.querySelector(".not-found-docs")?.textContent).toBe("Dokumentation durchsuchen");
    } finally {
      languages.mockRestore();
    }
  });

  it("renders the not-found page in the saved language instead of the browser locale", async () => {
    vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["en"]);
    await preloadCatalog("de");
    const { container } = await renderRoot({ notFound: true, language: "de" });

    expect(container.querySelector("#not-found-title")?.getAttribute("aria-label")).toBe("404: Seite nicht gefunden");
    expect(container.querySelector(".not-found-label")?.textContent).toBe("Diese Seite gibt es hier nicht.");
    expect(container.querySelector(".not-found-copy")?.textContent).toBe(
      "Prüfe die Adresse oder wähle, wohin du als Nächstes möchtest.",
    );
    expect(container.querySelector(".not-found-docs")?.textContent).toBe("Dokumentation durchsuchen");
  });

  // A bare relative href depends on the document URL or <base>, so only a rooted path counts as inside.
  const outsideBase = (container: HTMLElement, base: string) =>
    [...container.querySelectorAll<HTMLAnchorElement>("a[href]")]
      .map((link) => link.getAttribute("href") ?? "")
      .filter((href) => !href.startsWith("#"))
      .filter((href) => {
        if (/^[a-z][a-z0-9+.-]*:/iu.test(href)) {
          const url = new URL(href);
          return url.origin === window.location.origin && !url.pathname.startsWith(base);
        }
        return !href.startsWith(base);
      });

  it.each([
    "patcher",
    "weave",
    "creator",
    "checksum",
    "compress",
    "convert",
    "extract",
    "identify",
    "trim",
    "ppf-undo",
    "save-editor",
    "test",
    "home",
    "docs",
    "whats-new",
  ] as const)("keeps every same-origin link of the %s view inside a sub-path base", async (currentView) => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/");
    const { container } = await renderRoot({ currentView });

    expect(container.querySelectorAll("a[href]").length).toBeGreaterThan(5);
    expect(outsideBase(container, "/rom-weaver/")).toEqual([]);
  });

  // The prerender is written for the origin root: a bare href would resolve against whichever document URL
  // serves it, so every anchor MUST be rooted, a fragment, or carry a scheme.
  it.each([
    ...(
      [
        "patcher",
        "weave",
        "creator",
        "checksum",
        "compress",
        "convert",
        "extract",
        "identify",
        "trim",
        "ppf-undo",
        "save-editor",
        "test",
        "home",
        "whats-new",
        "docs",
      ] as const
    ).map((view) => [view, "docs"] as const),
    ["docs", "docs/faq"],
    ["docs", "docs/apply-rom-patches"],
    ["docs", "docs/use-cheats"],
  ] as const)("prerenders %s (%s) with rooted links only", async (currentView, docsSlug) => {
    await preloadWorkflowRoute(currentView);
    const { actions } = createActions();
    const html = renderToString(
      <WebappRoot
        actions={actions}
        confirmationDialog={createEmptyConfirmationDialogState()}
        docsSlug={docsSlug}
        pageUpdate={getPageUpdateState(createEmptyVitePageUpdateState())}
        serviceWorkerCache={createServiceWorkerCacheState()}
        state={{ ...baseState(), currentView }}
        urlSession={null}
      />,
    );
    const hrefs = [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/gu)].map((match) => match[1] ?? "");
    expect(hrefs.length).toBeGreaterThan(5);
    expect(hrefs.filter((href) => !/^(?:\/(?!\/)|#|[a-z][a-z0-9+.-]*:)/iu.test(href))).toEqual([]);
  });

  it("prerenders the not-found view with rooted links only", () => {
    const { actions } = createActions();
    const html = renderToString(
      <WebappRoot
        actions={actions}
        confirmationDialog={createEmptyConfirmationDialogState()}
        notFound
        pageUpdate={getPageUpdateState(createEmptyVitePageUpdateState())}
        serviceWorkerCache={createServiceWorkerCacheState()}
        state={baseState()}
        urlSession={null}
      />,
    );
    const hrefs = [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/gu)].map((match) => match[1] ?? "");
    expect(hrefs.length).toBeGreaterThan(5);
    expect(hrefs.filter((href) => !/^(?:\/(?!\/)|#|[a-z][a-z0-9+.-]*:)/iu.test(href))).toEqual([]);
  });

  it("keeps every same-origin link of the not-found view inside a sub-path base", async () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/no-such-route");
    const { container } = await renderRoot({ notFound: true });

    expect(container.querySelectorAll("a[href]").length).toBeGreaterThan(5);
    expect(outsideBase(container, "/rom-weaver/")).toEqual([]);
  });

  it("keeps not-found links and tab loads inside a subdirectory deployment", async () => {
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/no-such-route");
    const { container } = await renderRoot({ notFound: true });

    expect(container.querySelector(".not-found-home")?.getAttribute("href")).toBe("/rom-weaver/apply-rom-patches");
    expect(container.querySelector(".not-found-docs")?.getAttribute("href")).toBe("/rom-weaver/docs");
    const tabHrefs = [...container.querySelectorAll(".side-nav a[href^='/']")].map((link) => link.getAttribute("href"));
    expect(tabHrefs).toContain("/rom-weaver/docs");
    expect(tabHrefs.filter((href) => !href?.startsWith("/rom-weaver/"))).toEqual([]);

    fireEvent.click(container.querySelector('.dock-tab[data-mode="creator"]') as HTMLAnchorElement);
    expect(assign).toHaveBeenCalledWith("/rom-weaver/create-rom-patch");
    fireEvent.click(navRow(container, "Docs"));
    expect(assign).toHaveBeenCalledWith("/rom-weaver/docs");
  });

  it("renders the not-found page in the browser locale", async () => {
    const languages = vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["de"]);
    await preloadCatalog("de");
    try {
      const { container } = await renderRoot({ notFound: true });

      expect(container.querySelector("#not-found-title")?.getAttribute("aria-label")).toBe("404: Seite nicht gefunden");
      expect(container.querySelector(".not-found-docs")?.textContent).toBe("Dokumentation durchsuchen");
    } finally {
      languages.mockRestore();
    }
  });

  it("routes a not-found tab click to a full page load", async () => {
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    const { container } = await renderRoot({ notFound: true });

    fireEvent.click(container.querySelector('.dock-tab[data-mode="creator"]') as HTMLAnchorElement);

    expect(assign).toHaveBeenCalledWith("/create-rom-patch");
  });

  it("keeps the not-found Docs link on the site root instead of a protocol-relative URL", async () => {
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    const { container } = await renderRoot({ notFound: true });

    const hrefs = [...container.querySelectorAll("a[href]")].map((link) => link.getAttribute("href"));
    expect(hrefs.filter((href) => href?.startsWith("//"))).toEqual([]);
    expect(hrefs).toContain("/docs");

    fireEvent.click(navRow(container, "Docs"));

    expect(assign).toHaveBeenCalledWith("/docs");
  });
});

describe("tab selection", () => {
  it("asks the host to change view", async () => {
    const { called, container } = await renderRoot();

    fireEvent.click(container.querySelector('.dock-tab[data-mode="creator"]') as HTMLAnchorElement);

    expect(called("onSelectView")).toHaveBeenCalledWith("creator", { leaveEntryPage: true });
  });

  it("starts the emulator audio context from the Test tab's own click", async () => {
    const { container } = await renderRoot();

    fireEvent.click(container.querySelector('.dock-tab[data-mode="test"]') as HTMLAnchorElement);

    expect(mocks.requestEmulatorStartFromUserAction).toHaveBeenCalledTimes(1);
  });

  it("waits for the lazy Docs route before switching to it", async () => {
    const { called, container } = await renderRoot();

    // Docs MUST stay outside the dock's three workflow slots.
    expect(container.querySelector('.dock-tab[data-mode="docs"]')).toBeNull();
    expect(container.querySelector(".guide-nav")).toBeNull();
    const docs = navRow(container, "Docs");
    expect(docs.closest(".nav-group")?.querySelector(".nav-group-label")?.textContent).toBe("Project");
    fireEvent.click(docs);
    expect(called("onSelectView")).not.toHaveBeenCalled();
    expect(container.querySelector('.side-nav #tab-patcher[aria-current="page"]')).not.toBeNull();
    expect(container.querySelector(".guide-nav")).toBeNull();

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("docs"));
  });
});

describe("a guide that fails to load", () => {
  const StagedTool = () => {
    useStagedFiles(true);
    return null;
  };

  it("keeps the page while a tool the unload guard leaves out holds files", async () => {
    const slug = "docs/trim-roms-browser";
    const original = DOC_PAGE_LOADERS[slug];
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
    DOC_PAGE_LOADERS[slug] = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
    onTestFinished(() => {
      DOC_PAGE_LOADERS[slug] = original;
    });
    render(<StagedTool />);
    window.history.replaceState({}, "", `/${slug}`);

    const { container } = await renderRoot({ currentView: "docs", docsSlug: slug });

    await waitFor(() =>
      expect(container.querySelector('#panel-docs [role="alert"]')?.textContent).toContain("This guide didn’t load."),
    );
    expect(container.querySelector('#panel-docs [role="alert"] button[aria-label="Copy details"]')).not.toBeNull();
    expect(container.querySelector("#panel-docs .docs-article h1")).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("the unified dialog", () => {
  // The dialog is a lazy chunk too. Opening it once here keeps its load out of the first case's 1s waitFor.
  beforeAll(async () => {
    const { container } = await renderRoot();
    fireEvent.click(container.querySelector(".desktop-runtime .sub-status") as HTMLButtonElement);
    await waitFor(() => expect(container.querySelector("dialog.log-dlg")).not.toBeNull(), { timeout: 30000 });
    cleanup();
  }, 30000);

  const openFromMore = (container: HTMLElement, name: string) => {
    fireEvent.click(navRow(container, name));
  };

  it("opens on Offline app from the top bar", async () => {
    const { container } = await renderRoot();

    fireEvent.click(container.querySelector(".desktop-runtime .sub-status") as HTMLButtonElement);

    await waitFor(() => expect(container.querySelector("dialog.log-dlg")).not.toBeNull());
    expect(container.querySelector('[data-logtab="offline"]')?.getAttribute("aria-selected")).toBe("true");
  });

  it("opens on Offline app while an update is waiting", async () => {
    const { container } = await renderRoot({ updateReady: true });

    fireEvent.click(container.querySelector(".desktop-runtime .sub-status") as HTMLButtonElement);

    await waitFor(() => expect(container.querySelector("dialog.log-dlg")).not.toBeNull());
    expect(container.querySelector('[data-logtab="offline"]')?.getAttribute("aria-selected")).toBe("true");
  });

  it("opens on Storage and on Logs", async () => {
    const { container } = await renderRoot();

    openFromMore(container, "Saves & storage");
    await waitFor(() =>
      expect(container.querySelector('[data-logtab="storage"]')?.getAttribute("aria-selected")).toBe("true"),
    );

    openFromMore(container, "Logs");
    await waitFor(() =>
      expect(container.querySelector('[data-logtab="logs"]')?.getAttribute("aria-selected")).toBe("true"),
    );
  });

  it.each([false, true])("labels the active view when detailed is %s", async (detailedViewEnabled) => {
    const { called, container } = await renderRoot({ detailedViewEnabled });

    const toggle = container.querySelector(".workflow-panel-head .panel-view-toggle input") as HTMLInputElement;
    const words = Array.from(toggle.closest("label")?.querySelectorAll("span") ?? []);
    expect(words.map((word) => word.textContent)).toEqual(["Simple", "Detailed"]);
    expect(words.filter((word) => word.hasAttribute("data-current")).map((word) => word.textContent)).toEqual([
      detailedViewEnabled ? "Detailed" : "Simple",
    ]);
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.checked).toBe(detailedViewEnabled);
    expect(toggle.getAttribute("aria-checked")).toBe(String(detailedViewEnabled));
    expect(toggle.getAttribute("aria-label")).toBe("Simple / Detailed");
    fireEvent.click(toggle);

    expect(called("onDetailedViewEnabledChange")).toHaveBeenCalledWith(!detailedViewEnabled);
    expect(called("onOpenSettings")).not.toHaveBeenCalled();
  });

  it.each(["en", "de", "es", "pt-br"])("names each home tile as the menu does in %s", async (language) => {
    await preloadCatalog(language);
    const { container } = await renderRoot({ currentView: "home", language });
    const tiles = [...container.querySelectorAll<HTMLAnchorElement>(".home-tile")];
    expect(tiles.length).toBeGreaterThan(10);
    for (const tile of tiles) {
      const row = container.querySelector(`.side-nav a[href="${tile.getAttribute("href")}"]`);
      const full = row?.getAttribute("aria-label") ?? row?.querySelector(".nav-row-label")?.textContent;
      expect(tile.querySelector(".home-tile-head")?.firstChild?.nextSibling?.textContent).toBe(full);
    }
  });

  it.each(["en", "de", "es", "fr", "id", "pt-br"])(
    "lists the same tools as the menu on Home, in the same groups and order, in %s",
    async (language) => {
      await preloadCatalog(language);
      const { container } = await renderRoot({ currentView: "home", language });
      const hrefs = (group: Element, selector: string) =>
        Array.from(group.querySelectorAll(selector), (link) => link.getAttribute("href"));
      const home = Array.from(container.querySelectorAll(".home-tool-groups > div"), (group) => ({
        beta: hrefs(group, ".home-tile:has(.home-tile-beta)"),
        title: group.querySelector("h3")?.textContent,
        tools: hrefs(group, ".home-tile"),
      }));
      const menu = Array.from(container.querySelectorAll(".side-nav .nav-group"), (group) => ({
        beta: hrefs(group, "a:has(.nav-beta)"),
        title: group.querySelector(".nav-group-label")?.textContent,
        tools: hrefs(group, "a"),
      }));
      // The menu's first and last groups hold the project links and the app's own pages, not tools.
      expect(home.length).toBe(4);
      expect(home.flatMap((group) => group.tools)).toHaveLength(16);
      const firstTools = menu.findIndex((group) => group.title === home[0]?.title);
      expect(home).toEqual(menu.slice(firstTools, firstTools + home.length));
      const toolsElsewhere = [...menu.slice(0, firstTools), ...menu.slice(firstTools + home.length)];
      expect(toolsElsewhere.flatMap((group) => group.beta)).toEqual([]);
    },
  );

  it.each(["compress", "convert", "extract", "playlist", "ppf-undo"] as const)(
    "leaves the view toggle off %s, where both views are the same",
    async (view) => {
      const { container } = await renderRoot({ currentView: view });
      expect(container.querySelector(`#panel-${view} .reset-btn`)).not.toBeNull();
      expect(container.querySelector(`#panel-${view} .panel-view-toggle`)).toBeNull();
    },
  );

  it.each(["patcher", "creator", "trim"] as const)(
    "shows the thread setting beside the view toggle on %s",
    async (view) => {
      const { container } = await renderRoot({ currentView: view });
      const button = container.querySelector(`#panel-${view} .panel-threads-btn`) as HTMLButtonElement | null;
      expect(button?.textContent).toMatch(/^\d+ threads?$/);
      expect(container.querySelector(".masthead-threads")).toBeNull();
    },
  );

  it.each([false, true])("shows the thread count only in Detailed view (detailed: %s)", async (detailedViewEnabled) => {
    const { container } = await renderRoot({ currentView: "patcher", detailedViewEnabled });
    const button = container.querySelector("#panel-patcher .panel-threads-btn") as HTMLButtonElement;
    expect(button.hidden).toBe(!detailedViewEnabled);
  });

  it.each(["identify", "test", "ppf-undo", "save-editor"] as const)(
    "does not show the thread setting on %s",
    async (view) => {
      const { container } = await renderRoot({ currentView: view });
      expect(container.querySelector(`#panel-${view} .panel-threads-btn`)).toBeNull();
    },
  );

  it("resets the workflow from the panel head", async () => {
    const { called, container } = await renderRoot();

    fireEvent.click(container.querySelector(".workflow-panel-head .reset-btn") as HTMLButtonElement);

    expect(called("onReset")).toHaveBeenCalledTimes(1);
  });
});

describe("the full-page load notice", () => {
  afterEach(() => {
    mocks.mastheadFails = false;
  });

  it("still shows the reload confirmation the full-page notice asks for", async () => {
    // React reports the caught error to the console; the assertion is on what stays rendered.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.mastheadFails = true;
    const { called, container, rerenderWithConfirmation } = await renderRoot({ updateReady: true });

    await waitFor(() => expect(container.querySelector("main.workbench.is-not-found [role=alert]")).not.toBeNull());
    fireEvent.click(within(container).getByRole("button", { name: "Reload" }));
    expect(called("onReloadUpdate")).toHaveBeenCalledTimes(1);
    // With staged work, applying the update asks first (webapp.ts `confirmReloadUpdate`).
    rerenderWithConfirmation({
      ...createEmptyConfirmationDialogState(),
      cancelLabel: "Stay here",
      confirmLabel: "Reload now",
      message: "Staged files will be lost.",
      open: true,
      title: "Reload and lose changes?",
    });

    // The dialog may portal out of the root container.
    expect(within(document.body).getByRole("button", { name: "Reload now" })).toBeTruthy();
    expect(document.body.textContent).toContain("Reload and lose changes?");
  });
});

describe("the update banner", () => {
  const LAST_SEEN_KEY = "rom-weaver-last-seen-version";
  const readyBanner = (container: HTMLElement) =>
    container.querySelector(".reveal.is-open .update-banner.update-ready");
  // Lets the lazy banner and its changelog fetch settle before asserting it stayed shut.
  const settleBanner = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  const INCOMING = `${Number.parseInt(APP_VERSION, 10) + 1}.0.0`;
  const RELOADING_INTO_KEY = "rom-weaver-reloading-into-version";
  const reloadIntoWaitingDeploy = async () => {
    mocks.fetchChangelog.mockResolvedValue(changelogResponse(INCOMING, "Incoming"));
    const { called, container } = await renderRoot({ updateReady: true });
    await waitFor(() => expect(readyBanner(container)?.textContent).toContain(`v${INCOMING} is ready`));
    fireEvent.click(within(container).getByRole("button", { name: "Reload" }));
    expect(called("onReloadUpdate")).toHaveBeenCalledTimes(1);
  };

  describe("with a deploy waiting", () => {
    it("remembers a dismissal for this build", async () => {
      const { container } = await renderRoot({ updateReady: true });
      await waitFor(() => expect(readyBanner(container)).not.toBeNull());

      fireEvent.click(readyBanner(container)?.querySelector(".banner-x") as HTMLButtonElement);

      expect(readyBanner(container)).toBeNull();
      expect(window.localStorage.getItem("rom-weaver-update-dismissed-build")).toBeTruthy();
    });

    it("stays dismissed on the next mount of the same build", async () => {
      const first = await renderRoot({ updateReady: true });
      await waitFor(() => expect(readyBanner(first.container)).not.toBeNull());
      fireEvent.click(readyBanner(first.container)?.querySelector(".banner-x") as HTMLButtonElement);
      cleanup();

      const second = await renderRoot({ updateReady: true });
      await settleBanner();

      expect(readyBanner(second.container)).toBeNull();
    });

    it("records the incoming release when reloading, so the next load needs no second announcement", async () => {
      await reloadIntoWaitingDeploy();

      expect(window.localStorage.getItem(RELOADING_INTO_KEY)).toBe(INCOMING);
    });

    it("sends See what's new to the whats-new route", async () => {
      const { called, container } = await renderRoot({ updateReady: true });
      await waitFor(() => expect(readyBanner(container)).not.toBeNull());

      fireEvent.click(within(container).getByRole("button", { name: "See what’s new" }));

      await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("whats-new"));
    });
  });

  describe("after an update", () => {
    beforeEach(() => {
      window.localStorage.setItem(LAST_SEEN_KEY, "0.0.1");
    });

    it("leaves the unread update to mark the next load when reloading into a waiting deploy", async () => {
      await reloadIntoWaitingDeploy();

      expect(window.localStorage.getItem(RELOADING_INTO_KEY)).toBeNull();
    });

    it("keeps a waiting deploy's dismissal from clearing the news", async () => {
      const { container } = await renderRoot({ updateReady: true });
      await waitFor(() => expect(readyBanner(container)).not.toBeNull());

      fireEvent.click(readyBanner(container)?.querySelector(".banner-x") as HTMLButtonElement);

      await settleBanner();
      expect(readyBanner(container)).toBeNull();
      expect(container.querySelector(".news-dot")).not.toBeNull();
      expect(window.localStorage.getItem(LAST_SEEN_KEY)).toBe("0.0.1");
    });
  });
});

describe("the news dot", () => {
  const LAST_SEEN_KEY = "rom-weaver-last-seen-version";
  // The sidebar and the phone Menu each render the dotted chip and What's new entry.
  const dotOwners = (container: HTMLElement) =>
    Array.from(container.querySelectorAll(".news-dot")).map((dot) => dot.parentElement as HTMLElement);
  const isChip = (element: HTMLElement) => element.matches(".build-tag button");
  const isDockMenu = (element: HTMLElement) => element.matches(".dock-menu");
  const isWhatsNewEntry = (element: HTMLElement) =>
    element.matches(".nav-row") && (element.dataset.nav === "whats-new" || element.id === "tab-whats-new");

  it("marks the version chip, the What's new entry and the phone Menu for a returning visitor on a newer release", async () => {
    window.localStorage.setItem(LAST_SEEN_KEY, "0.0.1");
    const { container } = await renderRoot();

    await waitFor(() => expect(container.querySelector(".news-dot")).not.toBeNull());

    const owners = dotOwners(container);
    expect(owners.length).toBeGreaterThanOrEqual(3);
    expect(owners.every((owner) => isChip(owner) || isWhatsNewEntry(owner) || isDockMenu(owner))).toBe(true);
    expect(owners.some(isChip)).toBe(true);
    expect(owners.some(isWhatsNewEntry)).toBe(true);
    expect(owners.some(isDockMenu)).toBe(true);
    expect(container.querySelector(".update-banner")).toBeNull();
    expect(container.querySelector(".news-dot[aria-hidden='true']")).not.toBeNull();
  });

  it("says the news in the names of the chip and the entry, not through the dot", async () => {
    window.localStorage.setItem(LAST_SEEN_KEY, "0.0.1");
    const { container } = await renderRoot();
    await waitFor(() => expect(container.querySelector(".news-dot")).not.toBeNull());

    const chip = container.querySelector(".build-tag button") as HTMLElement;
    const entry = navRow(container, "What’s new");

    expect(chip.getAttribute("aria-label")).toMatch(/, updated since your last visit$/);
    expect(chip.getAttribute("aria-label")).toContain(chip.textContent ?? "");
    expect(entry.getAttribute("aria-label")).toBe("What’s new, updated since your last visit");
    expect(container.querySelectorAll(".news-dot").length).toBe(
      container.querySelectorAll(".news-dot[aria-hidden]").length,
    );
  });

  it("is gone once What's new is open, and the visit is recorded", async () => {
    window.localStorage.setItem(LAST_SEEN_KEY, "0.0.1");
    const { container, rerenderOnView } = await renderRoot();
    await waitFor(() => expect(container.querySelector(".news-dot")).not.toBeNull());

    rerenderOnView("whats-new");

    await waitFor(() => expect(container.querySelector(".news-dot")).toBeNull());
    expect(window.localStorage.getItem(LAST_SEEN_KEY)).toBe(APP_VERSION);
    expect(navRow(container, "What’s new").getAttribute("aria-label")).toBeNull();

    rerenderOnView("patcher");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.querySelector(".news-dot")).toBeNull();
  });

  it("shows nothing on a first visit", async () => {
    const { container } = await renderRoot();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(container.querySelector(".news-dot")).toBeNull();
    expect(container.querySelector(".update-banner")).toBeNull();
    expect(navRow(container, "What’s new").getAttribute("aria-label")).toBeNull();
  });
});

describe("the What's new route", () => {
  it("mounts the changelog panel with no panel-head gear", async () => {
    const { container } = await renderRoot({ currentView: "whats-new" });

    const panel = container.querySelector("#panel-whats-new");
    expect(panel).not.toBeNull();
    expect(panel?.hasAttribute("hidden")).toBe(false);
    expect(panel?.querySelector(".workflow-panel-head")).toBeNull();
    expect(document.title).toBe(withChannelBadge("What's new | ROM Weaver", CHANNEL_BADGE));
  });

  it("reaches the route from the version chip", async () => {
    const { called, container } = await renderRoot();

    // A dev/nightly checkout wears the channel badge instead of the plain
    // version chip; either button opens What's new.
    fireEvent.click(container.querySelector(".build-tag button") as HTMLButtonElement);

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("whats-new"));
  });

  it("reaches the route from the nav's Project group", async () => {
    const { called, container } = await renderRoot();

    fireEvent.click(navRow(container, "What’s new"));

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("whats-new", { leaveEntryPage: true }));
  });
});

describe("page-level drag and drop", () => {
  // The route dialog is a lazy chunk, and React holds a first Suspense reveal back by up to 300ms. Opening it
  // once here keeps that cost out of the first case's 1s waitFor.
  beforeAll(async () => {
    const { container } = await renderRoot({ currentView: "docs" });
    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["rom"], "warmup.sfc")]));
    });
    await waitFor(() => expect(within(container).queryByRole("button", { name: /Emulate/ })).toBeTruthy(), {
      timeout: 30000,
    });
    cleanup();
  });

  it.each([
    { currentView: "docs" as const },
    { currentView: "whats-new" as const },
    { currentView: "save-editor" as const },
    { currentView: "patcher" as const, notFound: true },
  ])("offers ROM routing from $currentView (notFound=$notFound)", async (options) => {
    const { called, container } = await renderRoot(options);
    const drag = fileDragEvent("dragover");
    act(() => {
      document.dispatchEvent(drag);
    });
    expect(drag.defaultPrevented).toBe(true);
    expect(container.querySelector("#column")?.className).toContain("rw-page-dragging");
    expect(container.querySelector(".dropveil-text")?.textContent).toBe("Release to add files");

    const drop = fileDragEvent("drop", document.body, [new File(["rom"], "game.sfc")]);
    act(() => {
      document.dispatchEvent(drop);
    });
    expect(drop.defaultPrevented).toBe(true);
    await waitFor(() => expect(within(container).queryByRole("button", { name: /Emulate/ })).toBeTruthy());
    expect(called("onSelectView")).not.toHaveBeenCalled();
    fireEvent.click(within(container).getByRole("button", { name: /^Patch it/ }));
    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("patcher"));
    expect(container.querySelector(".is-not-found")).toBeNull();
  });

  it("arms the page while a file is dragged over it", async () => {
    const { container } = await renderRoot();

    act(() => {
      document.dispatchEvent(fileDragEvent("dragover"));
    });

    expect(container.querySelector("#column")?.className).toContain("rw-page-dragging");
  });

  const dropWeave = (files: File[] = []) =>
    act(() => {
      const weave = new File(["{}"], "rom-weaver-weave.json");
      document.dispatchEvent(fileDragEvent("drop", document.body, [weave, ...files]));
    });

  it("names a save dropped with a weave on the Emulator", async () => {
    const { called, container } = await renderRoot({ currentView: "test" });
    await waitFor(() => expect(container.querySelector("#panel-test h1")).toBeTruthy(), { timeout: 5000 });

    dropWeave([new File(["save"], "release.srm")]);

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("patcher"));
    await waitFor(() =>
      expect(container.querySelector("#emulator-test-weave-saves")?.textContent).toContain("release.srm"),
    );
  });

  it.each([
    { next: "another weave", drop: () => dropWeave() },
    {
      next: "the save on its own",
      drop: (container: HTMLElement) =>
        fireEvent.change(container.querySelector("#emulator-test-file-input") as HTMLInputElement, {
          target: { files: [new File(["save"], "release.srm")] },
        }),
    },
  ])("clears the skipped save notice after $next", async ({ drop }) => {
    const { container } = await renderRoot({ currentView: "test" });
    await waitFor(() => expect(container.querySelector("#panel-test h1")).toBeTruthy(), { timeout: 5000 });
    dropWeave([new File(["save"], "release.srm")]);
    await waitFor(() => expect(container.querySelector("#emulator-test-weave-saves")).toBeTruthy());

    drop(container);

    await waitFor(() => expect(container.querySelector("#emulator-test-weave-saves")).toBeNull());
  });

  it("drops a requested weave play once the visitor leaves Apply", async () => {
    const { called, container, rerenderOnView } = await renderRoot({ currentView: "test" });
    await preloadWorkflowRoute("patcher");
    await waitFor(() => expect(container.querySelector("#panel-test h1")).toBeTruthy(), { timeout: 5000 });
    const notice = "The game starts once the weave is applied.";

    dropWeave();
    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("patcher"));
    rerenderOnView("patcher");
    await waitFor(() => expect(container.querySelector("#panel-patcher")?.textContent).toContain(notice), {
      timeout: 5000,
    });
    rerenderOnView("test");

    // Checked at once: a weave that fails to read would drop the notice later on its own.
    expect(container.querySelector("#panel-patcher")?.textContent).not.toContain(notice);
  });

  it("ignores a drag that carries no files", async () => {
    const { container } = await renderRoot();
    const event = new Event("dragover", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { items: [], types: ["text/plain"] } });

    act(() => {
      document.dispatchEvent(event);
    });

    expect(container.querySelector("#column")?.className).not.toContain("rw-page-dragging");
  });

  it("claims a page drop and clears the armed state", async () => {
    const { container } = await renderRoot();
    const dropped = fileDragEvent("drop", document.body, [new File(["rom"], "game.sfc")]);

    act(() => {
      document.dispatchEvent(fileDragEvent("dragover"));
      document.dispatchEvent(dropped);
    });

    expect(dropped.defaultPrevented).toBe(true);
    await waitFor(() => expect(container.querySelector("#column")?.className).not.toContain("rw-page-dragging"));
  });

  it.each([
    ["docs/extract-chd", "game.chd"],
    ["docs/es/extract-chd", "game.chd"],
    ["docs/pt-br/extract-z3ds", "game.zcci"],
  ])("opens Extract for a file dropped on %s", async (docsSlug, fileName) => {
    const { called } = await renderRoot({ currentView: "docs", docsSlug });
    await preloadWorkflowRoute("extract");

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["disc"], fileName)]));
    });

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("extract"), { timeout: 5000 });
    expect(document.body.textContent).not.toContain("What do you want to do with this disc?");
  });

  it("opens Trim for a ROM dropped on the Trim guide", async () => {
    const { called } = await renderRoot({ currentView: "docs", docsSlug: "docs/trim-roms-browser" });
    await preloadWorkflowRoute("trim");

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["rom"], "game.nds")]));
    });

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("trim"), { timeout: 5000 });
  });

  it("opens Trim for a ROM chosen with the Trim guide picker", async () => {
    const { called, container } = await renderRoot({ currentView: "docs", docsSlug: "docs/trim-roms-browser" });
    const input = await waitFor(() => {
      const found = container.querySelector<HTMLInputElement>(".docs-convert-pick input[type=file]");
      if (!found) throw new Error("The guide rendered no picker");
      return found;
    });
    await preloadWorkflowRoute("trim");

    fireEvent.change(input, { target: { files: [new File(["rom"], "game.nds")] } });

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("trim"), { timeout: 5000 });
  });

  it("asks where a CHD dropped on a page without a conversion guide goes", async () => {
    const { called } = await renderRoot({ currentView: "docs", docsSlug: "docs/faq" });

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["disc"], "game.chd")]));
    });

    await waitFor(() => expect(document.body.textContent).toContain("What do you want to do with this disc?"));
    expect(called("onSelectView")).not.toHaveBeenCalledWith("extract");
  });

  it("opens Extract for a CHD chosen with the Extract CHD guide picker", async () => {
    const { called, container } = await renderRoot({ currentView: "docs", docsSlug: "docs/extract-chd" });
    const input = await waitFor(() => {
      const found = container.querySelector<HTMLInputElement>(".docs-convert-pick input[type=file]");
      if (!found) throw new Error("The guide rendered no picker");
      return found;
    });

    await preloadWorkflowRoute("extract");

    fireEvent.change(input, { target: { files: [new File(["disc"], "game.chd")] } });

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("extract"), { timeout: 5000 });
  });

  it("opens Compress for an ISO chosen with a translated Convert to CHD guide picker", async () => {
    const { called, container } = await renderRoot({ currentView: "docs", docsSlug: "docs/es/convert-to-chd" });
    const input = await waitFor(() => {
      const found = container.querySelector<HTMLInputElement>(".docs-convert-pick input[type=file]");
      if (!found) throw new Error("The guide rendered no picker");
      return found;
    });
    await preloadWorkflowRoute("compress");

    fireEvent.change(input, { target: { files: [new File(["disc"], "game.iso")] } });

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("compress"), { timeout: 5000 });
  });

  it("leaves a drop inside a workflow drop zone to that zone", async () => {
    const { container } = await renderRoot();
    const zone = container.querySelector(".rw-app .drop");
    if (!zone) throw new Error("The apply workflow rendered no drop zone");
    const dropped = fileDragEvent("drop", zone, [new File(["rom"], "game.sfc")]);

    act(() => {
      document.dispatchEvent(dropped);
    });

    expect(dropped.defaultPrevented).toBe(false);
  });

  it("names the workflow a landing-page drop opens, then lets the veil go", async () => {
    const { called, container } = await renderRoot({ currentView: "home" });
    const column = () => container.querySelector("#column")?.className ?? "";

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["patch"], "hack.bps")]));
    });

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("patcher"));
    expect(column()).toContain("rw-drop-routing");
    expect(container.querySelector(".dropveil-text")?.textContent).toBe("Opening Apply Patches");
    expect(container.querySelector('p[role="status"].sr-only')?.textContent).toBe("Opening Apply Patches");
    await waitFor(() => expect(column()).not.toContain("rw-drop-routing"), { timeout: 2000 });
  });

  it("raises the drop veil for a file picked on the landing page", async () => {
    const { called, container } = await renderRoot({ currentView: "home" });
    const input = container.querySelector<HTMLInputElement>("#home-file-input");
    if (!input) throw new Error("The landing page rendered no file input");
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(container.querySelector("#column")?.className ?? ""));
    observer.observe(container.querySelector("#column") as Element, { attributeFilter: ["class"] });

    Object.defineProperty(input, "files", { value: [new File(["patch"], "hack.bps")] });
    fireEvent.change(input);

    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("patcher"));
    observer.disconnect();
    expect(seen.some((className) => className.includes("rw-drop-routing"))).toBe(true);
  });

  it("opens a save dropped on the landing page in the save converter", async () => {
    const { container, rerenderOnView } = await renderRoot({ currentView: "home" });
    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["save"], "game.sav")]));
    });
    fireEvent.click(await within(container).findByRole("button", { name: /^Convert the save/ }));
    rerenderOnView("convert");
    await waitFor(() => {
      const converter = container.querySelector("#save-converter-input-picker")?.closest(".convert-tool > div");
      expect(converter?.textContent).toContain("game.sav");
    });
    expect(container.querySelector("#convert-run")).toBeNull();
  });

  it("opens the save converter for a landing-page save after the visitor picked ROMs and files", async () => {
    const { container, rerenderOnView } = await renderRoot({ currentView: "convert" });
    fireEvent.click(await within(container).findByRole("button", { name: "ROMs and files" }));
    rerenderOnView("home");
    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["save"], "game.sav")]));
    });
    fireEvent.click(await within(container).findByRole("button", { name: /^Convert the save/ }));
    rerenderOnView("convert");
    await waitFor(() => {
      const converter = container.querySelector("#save-converter-input-picker")?.closest(".convert-tool > div");
      expect(converter?.textContent).toContain("game.sav");
    });
    expect(container.querySelector("#convert-run")).toBeNull();
  });

  it("opens the ROM converter for a landing-page ROM after the visitor picked Saves", async () => {
    const { container, rerenderOnView } = await renderRoot({ currentView: "convert" });
    fireEvent.click(await within(container).findByRole("button", { name: "Saves" }));
    rerenderOnView("home");
    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["rom"], "game.iso")]));
    });
    fireEvent.click(await within(container).findByRole("button", { name: /^Convert/ }));
    rerenderOnView("convert");
    await waitFor(() => {
      const converter = container.querySelector("#save-converter-input-picker")?.closest(".convert-tool > div");
      expect(converter?.textContent).not.toContain("game.iso");
      expect(container.querySelector(".convert-tool")?.textContent).toContain("game.iso");
    });
  });

  it("asks whether to edit or play a save dropped alone on the landing page", async () => {
    const { called, container } = await renderRoot({ currentView: "home" });

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["save"], "game.sav")]));
    });

    await waitFor(() => expect(within(container).queryByRole("button", { name: /^Edit the save/ })).toBeTruthy());
    expect(called("onSelectView")).not.toHaveBeenCalled();
    fireEvent.click(within(container).getByRole("button", { name: /^Edit the save/ }));
    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("save-editor"));
  });

  it("opens Saves & storage for a save backup dropped on the landing page", async () => {
    const { called, container } = await renderRoot({ currentView: "home" });

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["{}"], "game.rw-emulator-save.json")]));
    });

    await waitFor(() =>
      expect(container.querySelector('[data-logtab="storage"]')?.getAttribute("aria-selected")).toBe("true"),
    );
    expect(called("onSelectView")).not.toHaveBeenCalled();
    await waitFor(() => expect(container.querySelector("#column")?.className).not.toContain("rw-drop-routing"));
  });

  it("opens Saves & storage for a save backup dropped on another workflow", async () => {
    const { called, container } = await renderRoot({ currentView: "test" });

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["{}"], "game.rw-emulator-save.json")]));
    });

    await waitFor(() =>
      expect(container.querySelector('[data-logtab="storage"]')?.getAttribute("aria-selected")).toBe("true"),
    );
    expect(called("onSelectView")).not.toHaveBeenCalled();
  });

  const pick = (container: HTMLElement, name: string) => {
    const input = container.querySelector<HTMLInputElement>("#panel-extract #extract-input-picker");
    if (!input) throw new Error("Extract rendered no file input");
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["file"], name)] });
    fireEvent.change(input);
  };

  it("asks where a picked file goes when the page can't use it, and can keep it there", async () => {
    const { called, container } = await renderRoot({ currentView: "extract" });
    await waitFor(() => expect(container.querySelector("#extract-input-picker")).toBeTruthy(), { timeout: 5000 });

    pick(container, "game.gba");

    await waitFor(() => expect(within(container).queryByRole("button", { name: /^Stay on Extract/ })).toBeTruthy());
    expect(document.body.textContent).toContain("This page can't use this file.");
    expect(container.querySelector("#panel-extract")?.textContent).not.toContain("game.gba");
    fireEvent.click(within(container).getByRole("button", { name: /^Stay on Extract/ }));
    await waitFor(() => expect(container.querySelector("#panel-extract")?.textContent).toContain("game.gba"));
    expect(called("onSelectView")).not.toHaveBeenCalled();
  });

  it("leaves an empty Apply as it was when the question about picked files is closed", async () => {
    const { container } = await renderRoot({ currentView: "patcher" });
    await waitFor(() => expect(container.querySelector("#rom-weaver-input-file-unified")).toBeTruthy(), {
      timeout: 5000,
    });
    const input = container.querySelector("#rom-weaver-input-file-unified") as HTMLInputElement;
    expect(container.querySelector("#panel-patcher .drop.hero")).toBeTruthy();

    Object.defineProperty(input, "files", { value: [new File(["save"], "game.sav")] });
    fireEvent.change(input);

    await waitFor(() => expect(container.querySelector(".route-modal")).toBeTruthy());
    fireEvent.click(container.querySelector(".route-modal .dlg-x") as HTMLButtonElement);
    await waitFor(() => expect(container.querySelector(".route-modal")).toBeNull());
    expect(container.querySelector("#panel-patcher .drop.hero")).toBeTruthy();
  });

  it("hands a picked file straight to a page that can use it", async () => {
    const { container } = await renderRoot({ currentView: "extract" });
    await waitFor(() => expect(container.querySelector("#extract-input-picker")).toBeTruthy(), { timeout: 5000 });

    pick(container, "game.zip");

    await waitFor(() => expect(container.querySelector("#panel-extract")?.textContent).toContain("game.zip"));
    expect(within(container).queryByRole("button", { name: /^Stay on Extract/ })).toBeNull();
  });

  it("asks before leaving a tool for the only one that takes a dropped patch", async () => {
    const { called, container } = await renderRoot({ currentView: "identify" });

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["patch"], "hack.bps")]));
    });

    await waitFor(() => expect(within(container).queryByRole("button", { name: /^Apply Patches Open/ })).toBeTruthy());
    expect(called("onSelectView")).not.toHaveBeenCalled();
    fireEvent.click(within(container).getByRole("button", { name: /^Apply Patches Open/ }));
    await waitFor(() => expect(called("onSelectView")).toHaveBeenCalledWith("patcher"));
  });

  it("lets the veil go without naming a workflow when a landing-page drop needs a choice", async () => {
    const { called, container } = await renderRoot({ currentView: "home" });

    act(() => {
      document.dispatchEvent(fileDragEvent("drop", document.body, [new File(["rom"], "game.sfc")]));
    });

    await waitFor(() => expect(container.querySelector("#column")?.className).not.toContain("rw-drop-routing"));
    expect(called("onSelectView")).not.toHaveBeenCalled();
    expect(container.querySelector(".dropveil-text")?.textContent).not.toContain("Opening");
  });
});

describe("page metadata per view", () => {
  it.each(Object.keys(WORKFLOW_ENTRY_ROUTES) as (keyof typeof WORKFLOW_ENTRY_ROUTES)[])(
    "uses task-specific metadata for %s",
    async (workflowEntry) => {
      const canonical = document.createElement("link");
      canonical.rel = "canonical";
      const description = document.createElement("meta");
      description.name = "description";
      document.head.append(canonical, description);
      const route = WORKFLOW_ENTRY_ROUTES[workflowEntry];
      try {
        const { container } = await renderRoot({ currentView: route.view, workflowEntry });
        const currentLink = container.querySelector(".side-nav [aria-current='page']");
        expect(currentLink?.getAttribute("href")).toContain(route.slug);
        expect(canonical.href).toBe(`https://rom-weaver.com/${route.slug}`);
        expect(description.content).toBe(route.description);
        expect(document.title).toBe(withChannelBadge(route.title, CHANNEL_BADGE));
      } finally {
        canonical.remove();
        description.remove();
      }
    },
  );

  it("gives every indexed tool page an introduction of its own", async () => {
    const pages: {
      currentView: WebappRootProps["state"]["currentView"];
      workflowEntry?: keyof typeof WORKFLOW_ENTRY_ROUTES;
    }[] = [
      ...(Object.keys(WORKFLOW_SEO_ROUTES) as (keyof typeof WORKFLOW_SEO_ROUTES)[])
        .filter((view) => view !== "home")
        .map((view) => ({ currentView: view })),
      ...(Object.keys(WORKFLOW_ENTRY_ROUTES) as (keyof typeof WORKFLOW_ENTRY_ROUTES)[]).map((workflowEntry) => ({
        currentView: WORKFLOW_ENTRY_ROUTES[workflowEntry].view,
        workflowEntry,
      })),
    ];
    // Playlist folder renames change the originals, so that page omits the overwrite answer.
    const questionCounts: Record<string, number> = { patcher: 4, playlist: 1 };
    const headings = [];
    for (const page of pages) {
      const root = await renderRoot(page);
      const about = await waitFor(() => {
        const introduction = root.container.querySelector(`#panel-${page.currentView} section.workflow-about`);
        expect(introduction).not.toBeNull();
        return introduction;
      });
      expect(about?.querySelectorAll("p:not(:has(a))")).toHaveLength(3);
      const key = page.workflowEntry ?? page.currentView;
      expect(about?.querySelectorAll("dt"), key).toHaveLength(questionCounts[key] ?? 3);
      expect(about?.querySelector("a[href$='docs/supported-formats']"), key).not.toBeNull();
      headings.push(about?.querySelector("h2")?.textContent);
      root.unmount();
    }

    expect(headings.every(Boolean)).toBe(true);
    expect(new Set(headings).size).toBe(pages.length);
  });

  it("updates PPF undo metadata after navigating from Apply", async () => {
    const canonical = document.createElement("link");
    canonical.rel = "canonical";
    const description = document.createElement("meta");
    description.name = "description";
    document.head.append(canonical, description);
    try {
      const root = await renderRoot({ currentView: "patcher" });
      expect(canonical.href).toBe("https://rom-weaver.com/apply-rom-patches");
      root.unmount();
      await renderRoot({ currentView: "ppf-undo" });
      expect(canonical.href).toBe("https://rom-weaver.com/ppf-undo");
      expect(description.content).toContain("Undo a PPF3 patch");
      expect(document.title).toContain("Undo PPF patches online");
    } finally {
      canonical.remove();
      description.remove();
    }
  });

  it("updates canonical and social metadata when soft-navigating to What's new", async () => {
    for (const selector of [
      'meta[property="og:locale"]',
      'meta[property="og:locale:alternate"]',
      'meta[property="article:modified_time"]',
    ]) {
      for (const element of document.querySelectorAll(selector)) element.remove();
    }
    const title = withChannelBadge(WHATS_NEW_ROUTE.title, CHANNEL_BADGE);
    const canonical = document.createElement("link");
    canonical.rel = "canonical";
    const metaElements = new Map<string, HTMLMetaElement>();
    const addMeta = (attribute: string, name: string) => {
      const meta = document.createElement("meta");
      meta.setAttribute(attribute, name);
      document.head.append(meta);
      metaElements.set(`${attribute}:${name}`, meta);
      return meta;
    };
    for (const name of ["description", "twitter:title", "twitter:description"]) addMeta("name", name);
    for (const name of ["og:title", "og:description", "og:type", "og:url"]) addMeta("property", name);
    const localeMeta = addMeta("property", "og:locale");
    localeMeta.content = "es_ES";
    const alternate = addMeta("property", "og:locale:alternate");
    alternate.content = "pt_BR";
    const modified = addMeta("property", "article:modified_time");
    modified.content = "2026-01-01";
    for (const [attribute, name] of createSocialImageMetadata(WHATS_NEW_ROUTE.slug, title)) addMeta(attribute, name);
    document.head.append(canonical);
    await preloadWorkflowRoute("whats-new");
    try {
      const root = await renderRoot({ currentView: "patcher" });
      expect(canonical.href).toBe("https://rom-weaver.com/apply-rom-patches");
      expect(metaElements.get("property:og:locale")?.content).toBe("en_US");
      expect(
        [...document.querySelectorAll('meta[property="og:locale:alternate"]')].map((meta) =>
          meta.getAttribute("content"),
        ),
      ).toEqual(["es_ES", "de_DE", "pt_BR", "id_ID", "fr_FR"]);
      expect(document.querySelector('meta[property="article:modified_time"]')).toBeNull();
      root.rerenderOnView("whats-new");
      await waitFor(() => expect(document.title).toBe(title));

      expect(canonical.href).toBe("https://rom-weaver.com/whats-new");
      expect(metaElements.get("property:og:locale")?.content).toBe("en_US");
      expect(metaElements.get("name:description")?.content).toBe(WHATS_NEW_ROUTE.description);
      expect(metaElements.get("property:og:type")?.content).toBe("website");
      expect(metaElements.get("property:og:url")?.content).toBe("https://rom-weaver.com/whats-new");
      expect(metaElements.get("property:og:title")?.content).toBe(title);
      expect(metaElements.get("property:og:description")?.content).toBe(WHATS_NEW_ROUTE.description);
      expect(metaElements.get("name:twitter:title")?.content).toBe(title);
      expect(metaElements.get("name:twitter:description")?.content).toBe(WHATS_NEW_ROUTE.description);
      expect(metaElements.get("property:og:image")?.content).toBe("https://rom-weaver.com/social/whats-new.png");
      expect(metaElements.get("property:og:image:width")?.content).toBe("1200");
      expect(metaElements.get("property:og:image:height")?.content).toBe("630");
      expect(metaElements.get("property:og:image:alt")?.content).toBe(title);
      expect(metaElements.get("name:twitter:image")?.content).toBe("https://rom-weaver.com/social/whats-new.png");
      expect(metaElements.get("name:twitter:image:alt")?.content).toBe(title);
    } finally {
      canonical.remove();
      for (const meta of metaElements.values()) meta.remove();
    }
  });

  it("syncs localized metadata, alternates, and the localized social card on a localized route", async () => {
    const route = createLocalizedWorkflowRoute(WORKFLOW_SEO_ROUTES.patcher, "es");
    const title = withChannelBadge(route.title, CHANNEL_BADGE);
    const canonical = document.createElement("link");
    canonical.rel = "canonical";
    const metaElements = new Map<string, HTMLMetaElement>();
    const addMeta = (attribute: string, name: string) => {
      const meta = document.createElement("meta");
      meta.setAttribute(attribute, name);
      document.head.append(meta);
      metaElements.set(`${attribute}:${name}`, meta);
      return meta;
    };
    for (const name of ["description", "twitter:title", "twitter:description"]) addMeta("name", name);
    for (const name of ["og:title", "og:description", "og:type", "og:url"]) addMeta("property", name);
    const localeMeta = addMeta("property", "og:locale");
    localeMeta.content = "en_US";
    for (const [attribute, name] of createSocialImageMetadata(route.slug, title)) addMeta(attribute, name);
    document.head.append(canonical);
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    try {
      await renderRoot({ currentView: "patcher" });
      await waitFor(() => expect(document.title).toBe(title));

      expect(metaElements.get("property:og:locale")?.content).toBe("es_ES");
      expect(
        [...document.querySelectorAll('meta[property="og:locale:alternate"]')].map((meta) =>
          meta.getAttribute("content"),
        ),
      ).toEqual(["en_US", "de_DE", "pt_BR", "id_ID", "fr_FR"]);
      expect(metaElements.get("name:description")?.content).toBe(route.description);
      expect(metaElements.get("property:og:url")?.content).toBe("https://rom-weaver.com/es/apply-rom-patches");
      expect(canonical.href).toBe("https://rom-weaver.com/es/apply-rom-patches");
      expect(metaElements.get("property:og:image")?.content).toBe(
        "https://rom-weaver.com/social/es-apply-rom-patches.png",
      );
      expect(metaElements.get("name:twitter:image")?.content).toBe(
        "https://rom-weaver.com/social/es-apply-rom-patches.png",
      );
    } finally {
      window.history.replaceState({}, "", "/");
      canonical.remove();
      for (const meta of metaElements.values()) meta.remove();
      for (const alternate of document.querySelectorAll('meta[property="og:locale:alternate"]')) alternate.remove();
    }
  });

  it("rewrites hreflang links, Markdown discovery, and JSON-LD for a localized route", async () => {
    const route = createLocalizedWorkflowRoute(WORKFLOW_SEO_ROUTES.patcher, "es");
    const canonical = document.createElement("link");
    canonical.rel = "canonical";
    const oldAlternate = document.createElement("link");
    oldAlternate.rel = "alternate";
    oldAlternate.hreflang = "es";
    oldAlternate.href = "https://rom-weaver.com/es/apply-rom-patches";
    const oldMarkdown = document.createElement("link");
    oldMarkdown.rel = "alternate";
    oldMarkdown.type = "text/markdown";
    oldMarkdown.href = "/apply-rom-patches.md";
    const oldStructuredData = document.createElement("script");
    oldStructuredData.type = "application/ld+json";
    oldStructuredData.textContent = "{}";
    document.head.append(canonical, oldAlternate, oldMarkdown, oldStructuredData);
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    try {
      await renderRoot({ currentView: "patcher" });
      await waitFor(() => expect(document.title).toBe(withChannelBadge(route.title, CHANNEL_BADGE)));

      expect(
        [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((link) => [
          link.getAttribute("hreflang"),
          link.getAttribute("href"),
        ]),
      ).toEqual([
        ["en", "https://rom-weaver.com/apply-rom-patches"],
        ["es", "https://rom-weaver.com/es/apply-rom-patches"],
        ["de", "https://rom-weaver.com/de/apply-rom-patches"],
        ["pt-BR", "https://rom-weaver.com/pt-br/apply-rom-patches"],
        ["id", "https://rom-weaver.com/id/apply-rom-patches"],
        ["fr", "https://rom-weaver.com/fr/apply-rom-patches"],
        ["x-default", "https://rom-weaver.com/apply-rom-patches"],
      ]);
      expect(document.querySelector('link[rel="alternate"][type="text/markdown"]')).toBeNull();
      const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? "null")[
        "@graph"
      ];
      const application = graph.find((entry: { "@type": string }) => entry["@type"] === "SoftwareApplication");
      expect(application).toMatchObject({
        description: route.description,
        inLanguage: "es",
        url: "https://rom-weaver.com/es/apply-rom-patches",
      });
      expect(canonical.href).toBe("https://rom-weaver.com/es/apply-rom-patches");
    } finally {
      window.history.replaceState({}, "", "/");
      canonical.remove();
      for (const link of document.querySelectorAll('link[rel="alternate"]')) link.remove();
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) script.remove();
    }
  });

  it("updates hreflang, JSON-LD, and masthead links when localized routes or locales change", async () => {
    const patcherRoute = createLocalizedWorkflowRoute(WORKFLOW_SEO_ROUTES.patcher, "es");
    const creatorRoute = createLocalizedWorkflowRoute(WORKFLOW_SEO_ROUTES.creator, "es");
    const germanCreatorRoute = createLocalizedWorkflowRoute(WORKFLOW_SEO_ROUTES.creator, "de");
    const canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.append(canonical);
    const readApplication = () => {
      const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? "null")[
        "@graph"
      ];
      return graph.find((entry: { "@type": string }) => entry["@type"] === "SoftwareApplication");
    };
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    try {
      const { container, rerenderOnView } = await renderRoot({ currentView: "patcher" });
      await waitFor(() => expect(document.title).toBe(withChannelBadge(patcherRoute.title, CHANNEL_BADGE)));

      window.history.replaceState({}, "", "/es/create-rom-patch");
      rerenderOnView("creator");
      await waitFor(() => expect(document.title).toBe(withChannelBadge(creatorRoute.title, CHANNEL_BADGE)));
      expect(
        [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((link) => [
          link.getAttribute("hreflang"),
          link.getAttribute("href"),
        ]),
      ).toContainEqual(["es", "https://rom-weaver.com/es/create-rom-patch"]);
      expect(readApplication()).toMatchObject({
        description: creatorRoute.description,
        inLanguage: "es",
        url: "https://rom-weaver.com/es/create-rom-patch",
      });
      expect(container.querySelector('a[href="/es/apply-cheats"]')).not.toBeNull();

      window.history.replaceState({}, "", "/de/create-rom-patch");
      rerenderOnView("creator");
      await waitFor(() => expect(document.title).toBe(withChannelBadge(germanCreatorRoute.title, CHANNEL_BADGE)));
      expect(readApplication()).toMatchObject({
        description: germanCreatorRoute.description,
        inLanguage: "de",
        url: "https://rom-weaver.com/de/create-rom-patch",
      });
      expect(canonical.href).toBe("https://rom-weaver.com/de/create-rom-patch");
      expect(container.querySelector('a[href="/de/apply-cheats"]')).not.toBeNull();
    } finally {
      window.history.replaceState({}, "", "/");
      canonical.remove();
      for (const link of document.querySelectorAll('link[rel="alternate"]')) link.remove();
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) script.remove();
    }
  });

  it("titles the Save Editor from its indexed SEO route", async () => {
    await renderRoot({ currentView: "save-editor" });

    expect(document.title).toBe(withChannelBadge(WORKFLOW_SEO_ROUTES["save-editor"].title, CHANNEL_BADGE));
  });

  it("titles Trim from its indexed SEO route", async () => {
    await renderRoot({ currentView: "trim" });

    expect(document.title).toBe(withChannelBadge("Trim ROMs online: NDS, GBA, 3DS & Xbox | ROM Weaver", CHANNEL_BADGE));
  });

  it("uses the marketing title for a view that has one", async () => {
    await renderRoot({ currentView: "test" });

    expect(document.title).not.toBe("Test | ROM Weaver");
    expect(document.title).toContain("ROM Weaver");
  });
});

describe("entry animations", () => {
  it("locks an entry animation once it has played", async () => {
    const { container } = await renderRoot();
    const panel = container.querySelector("#panel-patcher") as HTMLElement;

    act(() => {
      const event = new Event("animationend", { bubbles: true });
      Object.defineProperty(event, "animationName", { value: "card-in" });
      panel.dispatchEvent(event);
    });

    expect(panel.style.animation).toBe("none");
  });

  it("leaves an animation it does not own alone", async () => {
    const { container } = await renderRoot();
    const panel = container.querySelector("#panel-patcher") as HTMLElement;

    act(() => {
      const event = new Event("animationend", { bubbles: true });
      Object.defineProperty(event, "animationName", { value: "spin" });
      panel.dispatchEvent(event);
    });

    expect(panel.style.animation).toBe("");
  });
});

describe("offline warm-up progress", () => {
  it.each([false, true])("shows offline progress and saves readiness with notFound=%s", async (notFound) => {
    const { container } = await renderRoot({ notFound, serviceWorkerStatus: "active" });
    const onProgress = mocks.scheduleOfflineWarmup.mock.calls.at(-1)?.[0]?.onProgress;
    if (!onProgress) throw new Error("The root scheduled no warm-up");

    act(() => {
      onProgress({ cachedBytes: 1, ready: true, totalBytes: 1 });
    });

    await waitFor(() => expect(container.querySelector(".sub-status")?.getAttribute("data-sw")).toBe("active"));
    expect(window.localStorage.getItem("rom-weaver-offline-ready")).toBe("true");
  });
});

describe("the settings flow", () => {
  const openSettings = (container: HTMLElement) => {
    fireEvent.click(container.querySelector(".topbar-tools .settings-tool") as HTMLButtonElement);
    return waitFor(() => {
      const dialog = container.querySelector("dialog.log-dlg");
      if (!dialog) throw new Error("The settings dialog never opened");
      return dialog as HTMLDialogElement;
    });
  };

  it("opens the Convert page ready for saves from its own navigation row", async () => {
    const { container } = await renderRoot({ currentView: "convert", workflowEntry: "convert-save" });
    await waitFor(() => expect(container.querySelector("#save-converter-input-picker")).not.toBeNull());
    const row = container.querySelector("#tab-convert-save") as HTMLAnchorElement;
    expect(row.getAttribute("href")).toBe("/convert-save");
    expect(row.getAttribute("aria-current")).toBe("page");
    expect(document.title).toContain("Convert game saves online");
  });

  it("leaves a cheats page from the settings page's own bottom bar", async () => {
    const { called, container } = await renderRoot({ settingsDialogOpen: true, workflowEntry: "apply-cheats" });
    const settings = await openSettings(container);

    fireEvent.click(settings.querySelector('.dock-tab[data-mode="patcher"]') as HTMLAnchorElement);

    expect(called("onSelectView")).toHaveBeenCalledWith("patcher", { leaveEntryPage: true });
  });

  it("refreshes the fields when the dialog's own Settings tab is chosen", async () => {
    const { called, container } = await renderRoot({ settingsDialogOpen: true });
    await openSettings(container);
    const before = called("onOpenSettings").mock.calls.length;

    fireEvent.click(container.querySelector('[data-logtab="logs"]') as HTMLButtonElement);
    fireEvent.click(container.querySelector('[data-logtab="settings"]') as HTMLButtonElement);

    expect(called("onOpenSettings").mock.calls.length).toBe(before + 1);
  });

  it("closes through the settings controller rather than outright", async () => {
    const { called, container } = await renderRoot({ settingsDialogOpen: true });
    const dialog = await openSettings(container);

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(called("onCloseSettings")).toHaveBeenCalledTimes(1);
    // The dialog stays up until the controller actually closes the settings.
    expect(container.querySelector("dialog.log-dlg")).not.toBeNull();
  });

  it("closes the dialog straight away when the settings are not open", async () => {
    const { called, container } = await renderRoot();
    fireEvent.click(container.querySelector(".desktop-runtime .sub-status") as HTMLButtonElement);
    const dialog = await waitFor(() => container.querySelector("dialog.log-dlg") as HTMLDialogElement);

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(called("onCloseSettings")).not.toHaveBeenCalled();
    await waitFor(() => expect(container.querySelector("dialog.log-dlg")).toBeNull());
  });

  it("sends an accent chosen in the dialog to its own action and other fields as edits", async () => {
    const { called, container } = await renderRoot({ settingsDialogOpen: true });
    await openSettings(container);
    const chip = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>('.accent-picker input[type="radio"]:not(:checked)');
      if (!input) throw new Error("The settings tab rendered no accent chip");
      return input;
    });

    fireEvent.click(chip);

    expect(called("onAccentChange")).toHaveBeenCalledWith(chip.value);
    expect(called("onDraftChange")).not.toHaveBeenCalled();

    const checkbox = container.querySelector<HTMLInputElement>("#settings-alpha-tools-enabled");
    if (!checkbox) throw new Error("The settings tab rendered no alpha tools field");
    fireEvent.click(checkbox);

    expect(called("onDraftChange")).toHaveBeenCalledTimes(1);
    expect(called("onDraftChange").mock.calls[0]?.[0]).toBe("alphaToolsEnabled");
    expect(called("onAccentChange")).toHaveBeenCalledTimes(1);
  });

  it("deep links the page thread count into the Threads setting", async () => {
    const { called, container } = await renderRoot();

    fireEvent.click(container.querySelector("#panel-patcher .panel-threads-btn") as HTMLButtonElement);

    expect(called("onOpenSettings")).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(container.querySelector('[data-logtab="settings"]')?.getAttribute("aria-selected")).toBe("true"),
    );
  });
});

describe("idle preloading", () => {
  it("warms the dialogs without the ROM runtime on a guide page", async () => {
    const idle = vi.fn();
    vi.stubGlobal("requestIdleCallback", idle);
    runtimePreload.scheduled.mockClear();

    await renderRoot({ currentView: "docs" });

    expect(runtimePreload.scheduled).not.toHaveBeenCalled();
    expect(idle).toHaveBeenCalledTimes(1);
    expect(idle.mock.calls[0]?.[1]).toEqual({ timeout: 2000 });
    const scheduled = idle.mock.calls[0]?.[0];
    if (!scheduled) throw new Error("requestIdleCallback must have been scheduled");
    act(() => {
      (scheduled as () => void)();
    });
    vi.unstubAllGlobals();

    cleanup();
    await renderRoot({ currentView: "patcher" });
    expect(runtimePreload.scheduled).toHaveBeenCalled();
  });

  it("falls back to a timeout when the browser has no idle callback", async () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");

    await renderRoot({ currentView: "docs" });

    expect(setTimeoutSpy.mock.calls.some(([, delay]) => delay === 0)).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("host ingest", () => {
  it("logs a path it cannot resolve instead of throwing", async () => {
    const { ingest } = await import("../../src/webapp/host-ingest.ts");
    await renderRoot();
    const records: LogRecord[] = [];
    configureLogger({ sink: (record) => records.push(record) });
    onTestFinished(() => configureLogger({ sink: null }));

    expect(() => ingest(["/work/rom-weaver-imports/missing.sfc"])).not.toThrow();
    await waitFor(() =>
      expect(records).toContainEqual(expect.objectContaining({ level: "error", message: "host OPFS ingest failed" })),
    );
  });
});

describe("console history", () => {
  it("puts each section in history so Back walks through them and then closes", async () => {
    window.history.replaceState(null, "", "/");
    const { container } = await renderRoot();

    fireEvent.click(container.querySelector(".desktop-runtime .sub-status") as HTMLButtonElement);
    await waitFor(() => expect(window.location.hash).toBe("#console-offline"));
    fireEvent.click(container.querySelector('[data-logtab="logs"]') as HTMLButtonElement);
    expect(window.location.hash).toBe("#console-logs");

    window.history.back();
    await waitFor(() =>
      expect(container.querySelector('[data-logtab="offline"]')?.getAttribute("aria-selected")).toBe("true"),
    );
    window.history.back();
    await waitFor(() => {
      expect(container.querySelector("dialog.log-dlg")).toBeNull();
      expect(window.location.hash).toBe("");
    });
  });

  it("drops its entries when the console closes from inside", async () => {
    window.history.replaceState(null, "", "/");
    const { container } = await renderRoot();
    const before = window.history.length;

    fireEvent.click(container.querySelector(".desktop-runtime .sub-status") as HTMLButtonElement);
    fireEvent.click(container.querySelector('[data-logtab="about"]') as HTMLButtonElement);
    await waitFor(() => expect(window.location.hash).toBe("#console-about"));
    fireEvent.keyDown(container.querySelector("dialog.log-dlg") as HTMLDialogElement, { key: "Escape" });

    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(container.querySelector("dialog.log-dlg")).toBeNull();
    expect(window.history.length).toBe(before + 2);
  });
});

describe("the phone dock", () => {
  it("opens the settings console from Menu, and the console's own dock reads Close", async () => {
    const { called, container } = await renderRoot();

    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    fireEvent.click(container.querySelector('#menu-sheet [data-nav="settings"]') as HTMLButtonElement);

    expect(called("onOpenSettings")).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(container.querySelector('[data-logtab="settings"]')?.getAttribute("aria-selected")).toBe("true"),
    );
    // The modal makes the page's dock inert, so the console repeats it with Menu reading Close.
    const consoleDock = container.querySelector(".log-dlg .dock") as HTMLElement;
    const slots = Array.from(consoleDock.querySelectorAll(".dock-tab")).map((slot) => slot.textContent);
    expect(slots).toEqual(["Apply", "Create", "Identify", "Emulator", "Close"]);
    fireEvent.click(consoleDock.querySelector(".dock-menu") as HTMLButtonElement);
    await waitFor(() => expect(container.querySelector(".log-dlg")).toBeNull());
  });
});

describe("development offline status", () => {
  it("forces every display state and restores the actual status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.stubEnv("DEV", true);
    vi.stubEnv("MODE", "development");
    window.history.replaceState(null, "", "/?offline-layout=title&offline-state=disabled");
    const { container, called } = await renderRoot({ settingsDialogOpen: true });
    fireEvent.click(container.querySelector(".topbar-tools .settings-tool") as HTMLButtonElement);
    fireEvent.click(container.querySelector('[data-logtab="offline"]') as HTMLButtonElement);
    await waitFor(() => expect(container.querySelector("#dev-offline-state")).not.toBeNull());
    const select = container.querySelector("#dev-offline-state") as HTMLSelectElement;
    const actual = container.querySelector(".header-runtime .sub-status")?.getAttribute("data-sw");
    expect(select.value).toBe("actual");
    expect(container.querySelector(".header-runtime .sub-status")?.getAttribute("data-sw")).toBe(actual);
    for (const value of ["active", "ready", "update", "installing", "online", "disabled"]) {
      fireEvent.change(select, { target: { value } });
      expect(container.querySelector(".header-runtime .sub-status")?.getAttribute("data-sw")).toBe(value);
      if (value === "update") {
        await waitFor(() => expect(container.querySelector(".reveal.is-open .update-ready")).not.toBeNull());
        fireEvent.click(container.querySelector(".update-banner .banner-x") as HTMLButtonElement);
        expect(container.querySelector(".reveal.is-open .update-ready")).toBeNull();
        expect(window.localStorage.getItem("rom-weaver-update-dismissed-build")).toBeNull();
      } else {
        expect(container.querySelector(".reveal.is-open .update-ready")).toBeNull();
      }
    }
    fireEvent.change(select, { target: { value: "actual" } });
    expect(container.querySelector(".header-runtime .sub-status")?.getAttribute("data-sw")).toBe(actual);
    expect(window.location.search).toBe("?offline-layout=title&offline-state=disabled");
    expect(called("onOfflineCopyEnabledChange")).not.toHaveBeenCalled();
    fireEvent.click(container.querySelector('[data-logtab="offline"]') as HTMLButtonElement);
    fireEvent.click(navRow(container, "What’s new"));
    expect(called("onSelectView")).toHaveBeenCalledWith("whats-new", { leaveEntryPage: true });
  });

  it("hides overrides and ignores their URL parameters in production", async () => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("MODE", "production");
    window.history.replaceState(null, "", "/?offline-layout=strip&offline-state=disabled");
    const { container } = await renderRoot({ settingsDialogOpen: true, updateReady: true });
    fireEvent.click(container.querySelector(".topbar-tools .settings-tool") as HTMLButtonElement);
    await waitFor(() => expect(container.querySelector(".settings-panel")).not.toBeNull());
    expect(container.querySelector("#dev-offline-state")).toBeNull();
    expect(container.querySelector(".header-runtime .sub-status")?.getAttribute("data-sw")).toBe("update");
  });
});

it("keeps a safety confirmation open when agent approval finishes", () => {
  const { actions, called } = createActions();
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  const confirmationDialog = {
    ...createEmptyConfirmationDialogState(),
    open: true,
    title: "Reset page?",
    message: "Discard staged work?",
    confirmLabel: "Reset page",
  };
  const props = {
    actions,
    confirmationDialog,
    notFound: true,
    pageUpdate: getPageUpdateState(createEmptyVitePageUpdateState()),
    serviceWorkerCache: createServiceWorkerCacheState(),
    state: baseState(),
  };
  const approval = {
    ...createEmptyConfirmationDialogState(),
    open: true,
    title: "Approve agent action?",
    confirmLabel: "Approve action",
  };
  const view = render(<WebappRoot {...props} />);
  view.rerender(<WebappRoot {...props} agentApprovalDialog={{ state: approval, onCancel, onConfirm }} />);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onCancel).toHaveBeenCalledOnce();
  expect(called("onCancelConfirmation")).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("Approve action"));
  expect(onConfirm).toHaveBeenCalledOnce();
  expect(called("onCancelConfirmation")).not.toHaveBeenCalled();
  expect(called("onConfirmConfirmation")).not.toHaveBeenCalled();
  view.rerender(
    <WebappRoot {...props} agentApprovalDialog={{ state: { ...approval, open: false }, onCancel, onConfirm }} />,
  );
  fireEvent.click(view.getByText("Reset page"));
  expect(called("onConfirmConfirmation")).toHaveBeenCalledOnce();
});
