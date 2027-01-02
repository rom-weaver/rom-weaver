// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { GUIDED_SAMPLE_START_EVENT } from "../../src/public/react/guided-sample-start.ts";
import type { ServiceWorkerCacheState } from "../../src/webapp/pwa/service-worker-cache-state.ts";
import {
  getDefaultSettings,
  LOCAL_STORAGE_SETTINGS_ID,
  serializeSettingsForStorage,
  SETTINGS_FIELD_METADATA,
} from "../../src/webapp/settings/settings-state.ts";
import type { WebappRootProps } from "../../src/webapp/webapp-root-types.ts";

type ServiceWorkerClientOptions = {
  isPageIdle: () => boolean;
  onStateChange: () => void;
};

const mocks = vi.hoisted(() => ({
  collectBrowserInfo: vi.fn(() => ({ userAgent: "test-agent" })),
  getBrowserStorageEstimateState: vi.fn(() => Promise.resolve({ quota: 1, usage: 0 })),
  markRomWeaverRunnerStale: vi.fn(),
  preloadDocsRouteHtml: vi.fn(() => Promise.resolve()),
  preloadWorkflowRoute: vi.fn(() => Promise.resolve()),
  readPwaState: vi.fn(() => false),
  bootGated: false,
  renderDuringHydration: false,
  renders: [] as WebappRootProps[],
  resetBrowserTransientOpfs: vi.fn(() => Promise.resolve()),
  resetRomWeaverRunner: vi.fn(() => Promise.resolve()),
  serviceWorkerCache: {
    label: "cache dev",
    serviceWorkerStatus: "off",
    title: "Loaded service worker cache version",
  } as ServiceWorkerCacheState,
  serviceWorkerClient: {
    forceCacheAndReload: vi.fn(() => Promise.resolve(true)),
    getState: vi.fn((): ServiceWorkerCacheState => mocks.serviceWorkerCache),
    hasUpdateTakenOver: vi.fn(() => false),
    initialize: vi.fn(),
    refreshCacheVersion: vi.fn(),
  },
  serviceWorkerOptions: null as ServiceWorkerClientOptions | null,
  startBrowserOpfsBootCleanup: vi.fn(() => Promise.resolve()),
}));

vi.mock("../../src/lib/browser-info.ts", () => ({ collectBrowserInfo: mocks.collectBrowserInfo }));
vi.mock("../../src/storage/browser/browser-storage-estimate.ts", () => ({
  getBrowserStorageEstimateState: mocks.getBrowserStorageEstimateState,
}));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  resetBrowserTransientOpfs: mocks.resetBrowserTransientOpfs,
  startBrowserOpfsBootCleanup: mocks.startBrowserOpfsBootCleanup,
}));
vi.mock("../../src/workers/rom-weaver/runner-control.ts", () => ({
  markRomWeaverRunnerStale: mocks.markRomWeaverRunnerStale,
  resetRomWeaverRunner: mocks.resetRomWeaverRunner,
}));
vi.mock("../../src/webapp/pwa/pwa-service-worker-client.ts", () => ({
  createPwaServiceWorkerClient: (options: ServiceWorkerClientOptions) => {
    mocks.serviceWorkerOptions = options;
    return mocks.serviceWorkerClient;
  },
}));
vi.mock("../../src/webapp/pwa/service-worker-boot-gate.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/webapp/pwa/service-worker-boot-gate.ts")>();
  return {
    createServiceWorkerBootGate: (...args: Parameters<typeof actual.createServiceWorkerBootGate>) => {
      const gate = actual.createServiceWorkerBootGate(...args);
      return { ...gate, isGated: () => mocks.bootGated || gate.isGated() };
    },
  };
});
vi.mock("../../src/webapp/components/shell.tsx", () => ({ readPwaState: mocks.readPwaState }));
vi.mock("../../src/webapp/workflow-routes.tsx", () => ({
  preloadDocsRouteHtml: mocks.preloadDocsRouteHtml,
  preloadWorkflowRoute: mocks.preloadWorkflowRoute,
}));
vi.mock("../../src/webapp/webapp-root.tsx", () => ({
  resolveThreads: (threads: unknown) => threads,
  selectViewWithTransition: (apply: () => void) => {
    apply();
  },
  WebappRoot: (props: WebappRootProps) => {
    mocks.renders.push(props);
    // A layout effect on the child runs before the entry's own mount effect, so
    // this is the only place a render can be queued while hydration is open.
    useLayoutEffect(() => {
      if (!mocks.renderDuringHydration) return;
      mocks.renderDuringHydration = false;
      props.actions.onOpenSettings();
    }, [props.actions]);
    return createElement("div", { id: "shell" });
  },
}));

// React 19 schedules hydration and passive work on macrotasks, so microtask
// draining alone never reaches the first commit.
const flush = async () => {
  for (let round = 0; round < 6; round += 1) {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

/** Dispatches the event Vite's preload helper sends when a lazy chunk fails to load. */
const failLazyFileLoad = async () => {
  const failure = new Event("vite:preloadError", { cancelable: true });
  window.dispatchEvent(Object.assign(failure, { payload: new Error("Failed to fetch dynamically imported module") }));
  await flush();
};

const nextFrame = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

let consoleSpies: Array<ReturnType<typeof vi.spyOn>> = [];

const consoleText = () =>
  consoleSpies
    .flatMap((spy) => spy.mock.calls)
    .map((args) => args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "))
    .join("\n");

type TrackedListener = { listener: EventListenerOrEventListenerObject; target: EventTarget; type: string };

let trackedListeners: TrackedListener[] = [];

/**
 * The entry registers window and document listeners at module scope. happy-dom
 * keeps one document for the whole file, so every reloaded module instance would
 * otherwise stack another copy of them on the same targets.
 */
const withListenerTracking = async (load: () => Promise<void>) => {
  for (const entry of trackedListeners) entry.target.removeEventListener(entry.type, entry.listener);
  trackedListeners = [];
  const targets: EventTarget[] = [window, document];
  const originals = targets.map((target) => target.addEventListener.bind(target));
  targets.forEach((target, index) => {
    target.addEventListener = (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      trackedListeners.push({ listener, target, type });
      originals[index]?.(type, listener, options);
    };
  });
  try {
    await load();
  } finally {
    targets.forEach((target, index) => {
      target.addEventListener = originals[index] as EventTarget["addEventListener"];
    });
  }
};

const loadWebapp = async (options?: {
  alphaTools?: boolean;
  offlineCopy?: boolean;
  notFound?: boolean;
  prerendered?: boolean;
  servedView?: string;
  url?: string;
}) => {
  vi.resetModules();
  mocks.renders.length = 0;
  window.history.replaceState({}, "", options?.url ?? "/apply-rom-patches");
  document.documentElement.dataset.page = options?.notFound ? "not-found" : "app";
  if (options?.servedView) document.documentElement.dataset.view = options.servedView;
  else delete document.documentElement.dataset.view;
  document.documentElement.dataset.alphaToolsEnabled = options?.alphaTools ? "true" : "false";
  document.documentElement.dataset.offlineCopyEnabled = options?.offlineCopy === false ? "false" : "true";
  document.body.innerHTML = `<div id="webapp-root" aria-busy="true">${
    options?.prerendered ? '<div id="shell"></div>' : ""
  }</div>`;
  await withListenerTracking(async () => {
    await import("../../src/webapp/webapp.ts");
    await flush();
  });
};

const latest = () => {
  const props = mocks.renders.at(-1);
  if (!props) throw new Error("the webapp root never rendered");
  return props;
};

const otherOptionValue = (field: "accent" | "weavePackage" | "language" | "logLevel") => {
  const current = String(getDefaultSettings()[field]);
  const metadata = SETTINGS_FIELD_METADATA[field];
  const values = metadata.options
    ? metadata.options.map((entry) => entry.value)
    : ((metadata.validValues ?? []) as string[]);
  const value = values.find((entry) => entry !== current);
  if (!value) throw new Error(`no alternative ${field} value to pick`);
  return value;
};

const clickAnchor = (href: string) => {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.textContent = "go";
  document.body.append(anchor);
  // Window is the last hop of the bubble path, so the entry's document listener
  // still sees an unprevented event while happy-dom never actually navigates.
  const blockNavigation = (event: Event) => event.preventDefault();
  window.addEventListener("click", blockNavigation);
  anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }));
  window.removeEventListener("click", blockNavigation);
  return anchor;
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.renderDuringHydration = false;
  mocks.serviceWorkerCache = {
    label: "cache dev",
    serviceWorkerStatus: "off",
    title: "Loaded service worker cache version",
  };
  consoleSpies = (["debug", "error", "info", "log", "warn"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  // Writes a settings save that the throttle still holds. Otherwise it lands in the next test.
  window.dispatchEvent(new Event("pagehide"));
  vi.restoreAllMocks();
});

describe("boot", () => {
  it("mounts a client root over an empty shell and reports the app ready", async () => {
    await loadWebapp();

    expect(mocks.startBrowserOpfsBootCleanup).toHaveBeenCalledTimes(1);
    expect(mocks.preloadWorkflowRoute).toHaveBeenCalledWith("patcher");
    expect(mocks.preloadDocsRouteHtml).not.toHaveBeenCalled();
    expect(mocks.serviceWorkerClient.initialize).toHaveBeenCalledTimes(1);
    expect(mocks.serviceWorkerClient.refreshCacheVersion).toHaveBeenCalledTimes(1);
    expect(latest().state.startup).toEqual({ message: "", status: "ready" });
    expect(latest().state.currentView).toBe("patcher");
    expect(latest().notFound).toBe(false);
    const appRoot = document.getElementById("webapp-root");
    expect(appRoot?.hasAttribute("aria-busy")).toBe(false);
    expect(appRoot?.dataset.shellSettled).toBeUndefined();
    // Boot info records wait for the first idle moment; happy-dom has no idle callback, so deliver them here.
    const { flushDeferredLogs } = await import("../../src/lib/logging.ts");
    flushDeferredLogs();
    expect(consoleText()).toContain("Initializing webapp");
    expect(consoleText()).toContain("Browser environment");
  });

  it("hydrates the prerendered shell with the served document's view and settings", async () => {
    await loadWebapp({ alphaTools: true, prerendered: true, url: "/create-rom-patch" });

    const hydrationProps = mocks.renders[0];
    expect(hydrationProps?.state.currentView).toBe("creator");
    expect(hydrationProps?.state.settings.alphaToolsEnabled).toBe(true);
    expect(hydrationProps?.state.startup).toEqual({ message: "", status: "ready" });
    expect(hydrationProps?.urlSession).toBeNull();
    expect(hydrationProps?.pageUpdate.ready).toBe(false);
    expect(document.getElementById("webapp-root")?.dataset.shellSettled).toBe("true");
  });

  it("hydrates with the offline copy off when the served document's chip was resolved as off", async () => {
    await loadWebapp({ offlineCopy: false, prerendered: true });

    expect(mocks.renders[0]?.state.settings.offlineCopyEnabled).toBe(false);
    expect(mocks.renders[0]?.state.draftSettings.offlineCopyEnabled).toBe(false);
  });

  it("hydrates with the offline copy on when the served document's chip was resolved as on", async () => {
    await loadWebapp({ offlineCopy: true, prerendered: true });

    expect(mocks.renders[0]?.state.settings.offlineCopyEnabled).toBe(true);
  });

  it("hydrates the What's new document instead of falling back to the patcher", async () => {
    await loadWebapp({ prerendered: true, url: "/whats-new" });

    expect(mocks.preloadWorkflowRoute).toHaveBeenCalledWith("whats-new");
    expect(latest().state.currentView).toBe("whats-new");
    expect(document.getElementById("webapp-root")?.dataset.shellSettled).toBe("true");
  });

  it.each([
    ["/identify-rom", "identify"],
    ["/trim-rom", "trim"],
    ["/ppf-undo", "ppf-undo"],
    ["/rom-save-editor", "save-editor"],
  ] as const)("hydrates %s with its own prerendered shell", async (url, view) => {
    await loadWebapp({ prerendered: true, url });

    expect(mocks.preloadWorkflowRoute).toHaveBeenCalledWith(view);
    expect(mocks.renders[0]?.state.currentView).toBe(view);
  });

  it("hydrates in the document language before applying the saved language", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE"]);
    const stored = serializeSettingsForStorage({ ...getDefaultSettings(), language: "es" });
    if (!stored) throw new Error("the saved language must produce settings to persist");
    localStorage.setItem(LOCAL_STORAGE_SETTINGS_ID, stored);
    await loadWebapp({ prerendered: true });

    await vi.waitFor(() => expect(mocks.renders.at(-1)?.state.settings.language).toBe("es"));
    expect(mocks.renders[0]?.state.settings.language).toBe("en");
  });

  it("hydrates a translated guide in the shell language, not the guide's", async () => {
    const root = document.documentElement;
    const servedLang = root.lang;
    root.lang = "es";
    root.dataset.shellLanguage = "en";
    try {
      await loadWebapp({ prerendered: true, url: "/docs/es/extract-chd" });

      expect(mocks.renders[0]?.state.settings.language).toBe("en");
    } finally {
      root.lang = servedLang;
      delete root.dataset.shellLanguage;
    }
  });

  it("hydrates a localized route in the shell language from the document", async () => {
    const root = document.documentElement;
    const servedLang = root.lang;
    root.lang = "pt-BR";
    root.dataset.shellLanguage = "pt-br";
    try {
      await loadWebapp({ prerendered: true, url: "/pt-br/apply-rom-patches" });
      await vi.waitFor(() => expect(mocks.renders.length).toBeGreaterThan(0));

      expect(mocks.renders[0]?.state.currentView).toBe("patcher");
      expect(mocks.renders[0]?.state.settings.language).toBe("pt-br");
      expect(latest().state.settings.language).toBe("pt-br");
    } finally {
      root.lang = servedLang;
      delete root.dataset.shellLanguage;
    }
  });

  it("updates a localized workflow URL when the UI language changes", async () => {
    await loadWebapp({ prerendered: true, url: "/es/apply-rom-patches" });

    latest().actions.onLanguageChange("de");
    await flush();

    expect(window.location.pathname).toBe("/de/apply-rom-patches");
    expect(latest().state.settings.language).toBe("de");
  });

  it("migrates localized legacy routes without doubling the locale prefix", async () => {
    await loadWebapp({ url: "/es/apply-patches?guide=apply" });
    expect(window.location.pathname).toBe("/es/apply-rom-patches");
    expect(window.location.search).toBe("?guide=apply");
    expect(latest().state.currentView).toBe("patcher");

    await loadWebapp({ url: "/es/weave" });
    expect(window.location.pathname).toBe("/es/weave-rom-patches");
    expect(latest().state.currentView).toBe("weave");
  });

  it("leaves a served not-found URL alone when the UI language changes", async () => {
    await loadWebapp({ notFound: true, url: "/playlist?x=1" });

    latest().actions.onLanguageChange("de");
    await flush();

    expect(window.location.pathname).toBe("/playlist");
    expect(window.location.search).toBe("?x=1");
    expect(latest().state.settings.language).toBe("de");
    expect(latest().notFound).toBe(true);
  });

  it("adopts the URL language on popstate without overwriting the saved preference", async () => {
    const stored = serializeSettingsForStorage({ ...getDefaultSettings(), language: "de" });
    if (!stored) throw new Error("the saved language must produce settings to persist");
    localStorage.setItem(LOCAL_STORAGE_SETTINGS_ID, stored);
    await loadWebapp({ prerendered: true, url: "/es/apply-rom-patches" });
    expect(latest().state.settings.language).toBe("es");

    window.history.pushState({}, "", "/docs/faq");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();
    expect(latest().state.currentView).toBe("docs");
    expect(latest().state.settings.language).toBe("de");

    latest().actions.onLanguageChange("pt-br");
    await flush();
    expect(window.location.pathname).toBe("/docs/faq");
    expect(latest().state.settings.language).toBe("pt-br");

    window.history.pushState({}, "", "/es/apply-rom-patches");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();
    expect(latest().state.currentView).toBe("patcher");
    expect(latest().state.settings.language).toBe("es");
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("pt-br");
  });

  it("writes a held settings save when the page goes away", async () => {
    await loadWebapp();
    const savedAccent = () => JSON.parse(localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.accent;

    latest().actions.onAccentChange("woad");
    latest().actions.onAccentChange("plum");
    expect(savedAccent()).toBe("woad");
    window.dispatchEvent(new Event("pagehide"));

    expect(savedAccent()).toBe("plum");
  });

  it("flushes a render that was queued while hydration was still open", async () => {
    mocks.renderDuringHydration = true;

    await loadWebapp({ prerendered: true });

    expect(latest().state.settingsDialogOpen).toBe(true);
    expect(mocks.renders.length).toBeGreaterThan(1);
  });

  it("waits for the docs route html on a docs document", async () => {
    await loadWebapp({ url: "/docs/get-started" });

    expect(mocks.preloadWorkflowRoute).toHaveBeenCalledWith("docs");
    expect(mocks.preloadDocsRouteHtml).toHaveBeenCalledTimes(1);
    expect(latest().docsSlug).toBeTruthy();
  });

  it("hydrates the view the served document was prerendered as, not the one its path names", async () => {
    await loadWebapp({ prerendered: true, servedView: "home", url: "/create-rom-patch" });

    expect(mocks.renders[0]?.state.currentView).toBe("home");
  });

  it("renders an unmatched path as not-found where it stands, without adopting the served shell", async () => {
    await loadWebapp({ offlineCopy: false, prerendered: true, servedView: "home", url: "/no-such-route" });

    expect(latest().notFound).toBe(true);
    expect(window.location.pathname).toBe("/no-such-route");
    // Hydration would read the shell's offline-copy chip (off); a fresh client root loads the saved settings.
    expect(mocks.renders[0]?.state.settings.offlineCopyEnabled).toBe(true);
  });

  it("skips the route preload and the history rewrite on the not-found document", async () => {
    await loadWebapp({ notFound: true, url: "/nope" });

    expect(mocks.preloadWorkflowRoute).not.toHaveBeenCalled();
    expect(latest().notFound).toBe(true);
    expect(window.location.pathname).toBe("/nope");
  });

  it("logs a failed initial OPFS cleanup without blocking the boot", async () => {
    mocks.startBrowserOpfsBootCleanup.mockRejectedValue(new Error("opfs unavailable"));

    await loadWebapp();

    expect(consoleText()).toContain("Initial OPFS cleanup failed");
    expect(latest().state.startup.status).toBe("ready");
  });

  it("logs the url session warnings it parsed at boot", async () => {
    await loadWebapp({ url: "/apply-patch?weave=notaurl&rom=/rom.sfc" });

    expect(consoleText()).toContain("url session: weave= takes precedence; rom=/patch= params are ignored");
    expect(latest().urlSession?.warnings).toContain("weave= takes precedence; rom=/patch= params are ignored");
  });

  it("hands a parsed url session request to the root", async () => {
    await loadWebapp({ url: "/apply-patch?rom=/roms/rom.sfc&patch=/patches/a.ips" });

    expect(latest().urlSession?.request).toMatchObject({ kind: "direct" });
    expect(latest().state.currentView).toBe("patcher");
    expect(window.location.pathname).toBe("/apply-rom-patches");
  });

  it("replaces the retired Weave route", async () => {
    await loadWebapp({ url: "/weave?guide=weave" });

    expect(window.location.pathname).toBe("/weave-rom-patches");
    expect(window.location.search).toBe("?guide=weave");
    expect(latest().state.currentView).toBe("weave");
  });

  it.each(["hosting/webapp-integration.md", "how-to/create-bundles.md"])(
    "boots the published recipient links in %s with the expected weave",
    async (file) => {
      const markdown = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../../docs", file), "utf8");
      const links = markdown.match(/https:\/\/rom-weaver\.com\/[a-z-]+\?weave=[^\s"<>)]*/g) ?? [];
      expect(links.length).toBeGreaterThan(0);
      for (const href of links) {
        const url = new URL(href);
        expect(url.pathname).toBe("/weave-rom-patches");
        await loadWebapp({ url: `${url.pathname}${url.search}` });
        expect(latest().urlSession?.request).toEqual({
          kind: "weave",
          weaveUrl: "https://example.com/release.zip",
        });
        expect(latest().state.currentView).toBe("weave");
        expect(window.location.pathname).toBe("/weave-rom-patches");
      }
    },
  );

  it.each(["/rom-emulator", "/es/rom-emulator"])("keeps a weave link on %s, which plays it", async (route) => {
    await loadWebapp({ url: `${route}?weave=https://example.com/release.zip` });

    expect(window.location.pathname).toBe(route);
    expect(latest().state.currentView).toBe("test");
    expect(latest().urlSession?.request).toEqual({ kind: "weave", weaveUrl: "https://example.com/release.zip" });
  });

  it.each(["/apply-patch", "/apply-rom-patches"])("moves weave sessions from %s to the Weave route", async (route) => {
    await loadWebapp({ url: `${route}?weave=/weaves/first-weave.zip` });

    expect(window.location.pathname).toBe("/weave-rom-patches");
    expect(window.location.search).toBe("?weave=/weaves/first-weave.zip");
    expect(latest().state.currentView).toBe("weave");
  });

  it("moves the legacy weave guide to Weave and keeps its guide query", async () => {
    await loadWebapp({ url: "/apply-patch?guide=weave" });

    expect(window.location.pathname).toBe("/weave-rom-patches");
    expect(window.location.search).toBe("?guide=weave");
    expect(latest().state.currentView).toBe("weave");
  });

  it("reports the browser storage estimate it could not read", async () => {
    mocks.getBrowserStorageEstimateState.mockRejectedValue(new Error("estimate blocked"));

    await loadWebapp();

    expect(mocks.getBrowserStorageEstimateState).toHaveBeenCalledTimes(1);
  });
});

describe("service worker bridge", () => {
  it("exposes the service worker controls on window", async () => {
    await loadWebapp();
    const bridge = window.ROM_WEAVER_SERVICE_WORKER;
    if (!bridge) throw new Error("the service worker bridge was not installed");

    expect(bridge.getState()).toBe(mocks.serviceWorkerCache);
    bridge.refreshCacheVersion();
    await bridge.forceCacheAndReload();

    expect(mocks.serviceWorkerClient.refreshCacheVersion).toHaveBeenCalledTimes(2);
    expect(mocks.serviceWorkerClient.forceCacheAndReload).toHaveBeenCalledTimes(1);
  });

  it("re-renders when the service worker state changes", async () => {
    await loadWebapp();
    const rendersBefore = mocks.renders.length;

    mocks.serviceWorkerOptions?.onStateChange();
    mocks.serviceWorkerOptions?.onStateChange();
    await flush();

    expect(mocks.renders.length).toBeGreaterThan(rendersBefore);
  });

  it.each([
    { tookOver: false, reloads: 0 },
    { tookOver: true, reloads: 1 },
  ])(
    "offers a reload for a lazy file that fails to load when an update took over: $tookOver",
    async ({ tookOver, reloads }) => {
      mocks.serviceWorkerClient.hasUpdateTakenOver.mockReturnValue(tookOver);
      const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
      await loadWebapp();

      await failLazyFileLoad();
      latest().actions.onReloadUpdate();
      await flush();

      expect(latest().pageUpdate.ready).toBe(tookOver);
      expect(reload).toHaveBeenCalledTimes(reloads);
    },
  );

  describe("a missing file that raises no import error", () => {
    let container: EventTarget;
    const workerMessage = (data: unknown) => () => container.dispatchEvent(new MessageEvent("message", { data }));
    const pageshow = (persisted: boolean) => () =>
      window.dispatchEvent(Object.defineProperty(new Event("pageshow"), "persisted", { value: persisted }));

    beforeEach(() => {
      container = new EventTarget();
      Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
    });

    afterEach(() => {
      Reflect.deleteProperty(navigator, "serviceWorker");
    });

    it.each([
      {
        label: "the worker reports a missing file",
        ready: true,
        signal: workerMessage({ action: "build-file-missing", url: "/assets/runner.js" }),
        tookOver: true,
      },
      {
        label: "the worker reports a missing file before any takeover",
        ready: false,
        signal: workerMessage({ action: "build-file-missing", url: "/assets/runner.js" }),
        tookOver: false,
      },
      {
        label: "the worker sends another message",
        ready: false,
        signal: workerMessage({ action: "service-worker-log" }),
        tookOver: true,
      },
      { label: "the page returns from the back/forward cache", ready: true, signal: pageshow(true), tookOver: true },
      {
        label: "the page returns from the back/forward cache before any takeover",
        ready: false,
        signal: pageshow(true),
        tookOver: false,
      },
      { label: "the page loads normally", ready: false, signal: pageshow(false), tookOver: true },
    ])("offers a reload when $label: $ready", async ({ ready, signal, tookOver }) => {
      mocks.serviceWorkerClient.hasUpdateTakenOver.mockReturnValue(tookOver);
      await loadWebapp();

      signal();
      await flush();

      expect(latest().pageUpdate.ready).toBe(ready);
    });
  });

  it("asks before that reload discards staged work", async () => {
    mocks.serviceWorkerClient.hasUpdateTakenOver.mockReturnValue(true);
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
    await loadWebapp();
    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await failLazyFileLoad();

    latest().actions.onReloadUpdate();
    await flush();
    expect(latest().confirmationDialog).toMatchObject({
      confirmLabel: "Reload now",
      message: "This removes the files, changes, and results you have open. Your saved settings are kept.",
      open: true,
      title: "Reload and lose changes?",
    });
    expect(reload).not.toHaveBeenCalled();

    latest().actions.onConfirmConfirmation();
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("hidden tab reload readiness", () => {
  const isPageIdle = () => {
    if (!mocks.serviceWorkerOptions) throw new Error("the entry never created the service worker client");
    return mocks.serviceWorkerOptions.isPageIdle();
  };

  it("is idle when nothing is staged, loaded, running or open", async () => {
    await loadWebapp();

    expect(isPageIdle()).toBe(true);
  });

  it("is not idle while a ROM is staged", async () => {
    await loadWebapp();

    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();

    expect(isPageIdle()).toBe(false);
  });

  it("is not idle while a game is loaded in the emulator, and is again once it is closed", async () => {
    await loadWebapp();
    const { addEntry, disposeEntry } = await import("../../src/public/react/emulator-session-store.ts");

    addEntry({ fileName: "game.sfc", id: "game", sizeBytes: 1024, source: "local" });
    expect(isPageIdle()).toBe(false);
    disposeEntry("game");

    expect(isPageIdle()).toBe(true);
  });

  it.each(["staging", "ready", "running", "done", "failed"] as const)(
    "is not idle while a workflow reports %s, and is again once it reports idle",
    async (state) => {
      await loadWebapp();
      const { setWorkbenchActivity } = await import("../../src/lib/activity-store.ts");

      setWorkbenchActivity("identify", { state });
      try {
        expect(isPageIdle()).toBe(false);
      } finally {
        setWorkbenchActivity("identify", { state: "idle" });
      }
      expect(isPageIdle()).toBe(true);
    },
  );

  it.each(["change", "cancel"])(
    "is not idle while a file input's picker is open, and is again after its %s event",
    async (closing) => {
      await loadWebapp();
      const input = document.createElement("input");
      input.type = "file";
      document.body.append(input);

      input.click();
      expect(isPageIdle()).toBe(false);
      input.dispatchEvent(new Event(closing, { bubbles: true }));

      expect(isPageIdle()).toBe(true);
    },
  );

  it("stays idle after a click on an input that opens no picker", async () => {
    await loadWebapp();
    const input = document.createElement("input");
    document.body.append(input);

    input.click();

    expect(isPageIdle()).toBe(true);
  });

  it.each([
    ["a native dialog, as the settings and log console is", "<dialog open></dialog>", false],
    [
      "a modal, as the confirmation and agent approval dialogs are",
      '<div role="dialog" aria-modal="true"></div>',
      false,
    ],
    ["a dialog that is not modal", '<div role="dialog" aria-modal="false"></div>', true],
    ["a closed native dialog", "<dialog></dialog>", true],
  ])("reports a page with %s as idle: %s", async (_label, markup, expected) => {
    await loadWebapp();

    document.body.insertAdjacentHTML("beforeend", markup);

    expect(isPageIdle()).toBe(expected);
  });
});

describe("confirmation dialog", () => {
  it("resolves the pending confirmation as declined and closes", async () => {
    await loadWebapp();
    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();

    const confirmed = latest().actions.onConfirmExternalNavigation();
    await flush();
    expect(latest().confirmationDialog).toMatchObject({
      confirmLabel: "Open link",
      message: "Leaving the app may lose your added files and finished output. Open the link anyway?",
      open: true,
      title: "Leave and lose work?",
    });

    latest().actions.onCancelConfirmation();
    await expect(confirmed).resolves.toBe(false);
  });

  it("asks before a picked game resets the page, naming it", async () => {
    await loadWebapp();

    const confirmed = latest().actions.onConfirmPickReset("cheats", false);
    await flush();
    expect(latest().confirmationDialog).toMatchObject({
      cancelLabel: "Keep what I have",
      confirmLabel: "Reset and use it",
      message:
        "Cheats already has a ROM, or a patch or weave that says which ROM it needs. Resetting clears the files on the page, then uses the game you picked.",
      open: true,
      title: "Reset and use this game?",
    });

    latest().actions.onConfirmConfirmation();
    await expect(confirmed).resolves.toBe("reset");
  });

  it.each([
    ["onConfirmConfirmation", "replace"],
    ["onAlternateConfirmation", "reset"],
    ["onCancelConfirmation", null],
  ] as const)("answers a replaceable pick through %s", async (action, choice) => {
    await loadWebapp();

    const chosen = latest().actions.onConfirmPickReset("apply", true);
    await flush();
    expect(latest().confirmationDialog).toMatchObject({
      alternateLabel: "Reset and use it",
      confirmLabel: "Replace the ROM",
      title: "Use this game?",
    });

    latest().actions[action]();
    await expect(chosen).resolves.toBe(choice);
  });

  it("lets an external navigation through when nothing is staged", async () => {
    await loadWebapp();

    await expect(latest().actions.onConfirmExternalNavigation()).resolves.toBe(true);
    expect(latest().confirmationDialog.open).toBe(false);
  });

  it("declines an outstanding confirmation when a second one opens", async () => {
    await loadWebapp();
    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();

    latest().actions.onReset();
    await flush();
    expect(latest().confirmationDialog.title).toBe("Clear everything?");

    const navigation = latest().actions.onConfirmExternalNavigation();
    await flush();
    expect(latest().confirmationDialog.title).toBe("Leave and lose work?");
    expect(mocks.resetRomWeaverRunner).not.toHaveBeenCalled();

    latest().actions.onCancelConfirmation();
    await expect(navigation).resolves.toBe(false);
  });
});

describe("settings actions", () => {
  it("closes the settings panel directly when the draft is unchanged", async () => {
    await loadWebapp();

    latest().actions.onOpenSettings();
    await flush();
    expect(latest().state.settingsDialogOpen).toBe(true);

    latest().actions.onCloseSettings();
    await flush();
    expect(latest().state.settingsDialogOpen).toBe(false);
    expect(latest().confirmationDialog.open).toBe(false);
  });

  it("saves an edit at once and closes without asking", async () => {
    await loadWebapp();
    const weavePackage = otherOptionValue("weavePackage");

    latest().actions.onOpenSettings();
    latest().actions.onDraftChange("weavePackage", weavePackage);
    await flush();
    expect(latest().state.settings.weavePackage).toBe(weavePackage);
    expect(localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID)).toContain(`"weavePackage":"${weavePackage}"`);

    latest().actions.onCloseSettings();
    await flush();
    expect(latest().state.settingsDialogOpen).toBe(false);
    expect(latest().confirmationDialog.open).toBe(false);
    expect(latest().state.settings.weavePackage).toBe(weavePackage);
  });

  it("asks before resetting the settings, in the language the user picked", async () => {
    await loadWebapp();
    const { preloadCatalog } = await import("../../src/presentation/localization/index.ts");
    await preloadCatalog("de");
    latest().actions.onLanguageChange("de");
    latest().actions.onOpenSettings();

    latest().actions.onRestoreDefaults();
    await flush();
    expect(latest().confirmationDialog).toMatchObject({
      cancelLabel: "Abbrechen",
      confirmLabel: "Einstellungen zurücksetzen",
      open: true,
    });
  });

  it("keeps the settings when the reset is declined", async () => {
    await loadWebapp();
    const accent = otherOptionValue("accent");

    latest().actions.onOpenSettings();
    latest().actions.onAccentChange(accent);
    latest().actions.onRestoreDefaults();
    await flush();
    latest().actions.onCancelConfirmation();
    await flush();

    expect(latest().state.settings.accent).toBe(accent);
    expect(latest().state.settingsDialogOpen).toBe(true);
  });

  it("commits accent, language, log level, and weave package changes", async () => {
    await loadWebapp();
    const accent = otherOptionValue("accent");
    const language = otherOptionValue("language");
    const logLevel = otherOptionValue("logLevel");
    const weavePackage = otherOptionValue("weavePackage");

    latest().actions.onAccentChange(accent);
    latest().actions.onLanguageChange(language);
    latest().actions.onLogLevelChange(logLevel);
    latest().actions.onPatcherWeavePackageChange(weavePackage);
    await flush();

    expect(latest().state.settings).toMatchObject({ accent, weavePackage, language, logLevel });
  });

  it("turns off the checksum-match setting when always patching anyway", async () => {
    await loadWebapp();
    expect(latest().state.settings.requireInputChecksumMatch).toBe(true);
    latest().actions.onAlwaysPatchAnyway();
    await flush();
    expect(latest().state.settings.requireInputChecksumMatch).toBe(false);
    expect(latest().state.draftSettings.requireInputChecksumMatch).toBe(false);
    expect(localStorage.getItem("rom-weaver-settings")).toContain('"requireInputChecksumMatch":false');
  });

  it("marks a value that is not valid without saving it, and drops it on close", async () => {
    await loadWebapp();
    const { threads } = latest().state.settings;

    latest().actions.onOpenSettings();
    latest().actions.onDraftChange("threads", "not-a-number");
    await flush();
    expect(latest().state.draftSettings.threads).toBe("not-a-number");
    expect(latest().state.validation.invalidFields).toHaveLength(1);
    expect(latest().state.settings.threads).toBe(threads);

    latest().actions.onCloseSettings();
    await flush();
    expect(latest().confirmationDialog.open).toBe(false);
    expect(latest().state.draftSettings.threads).toBe(threads);
    expect(latest().state.validation.invalidFields).toEqual([]);
  });

  it("resets the settings once the question is confirmed", async () => {
    await loadWebapp();

    latest().actions.onOpenSettings();
    latest().actions.onAccentChange(otherOptionValue("accent"));
    latest().actions.onDraftChange("weavePackage", otherOptionValue("weavePackage"));
    latest().actions.onRestoreDefaults();
    await flush();
    latest().actions.onConfirmConfirmation();
    await flush();

    const { accent, weavePackage } = getDefaultSettings();
    expect(latest().state.settings).toMatchObject({ accent, weavePackage });
    expect(latest().state.draftSettings).toMatchObject({ accent, weavePackage });
    expect(latest().state.settingsDialogOpen).toBe(true);
  });

  it("reloads the persisted settings when another tab writes them", async () => {
    await loadWebapp();
    const accent = otherOptionValue("accent");
    const stored = localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID);

    window.dispatchEvent(new StorageEvent("storage", { key: "unrelated" }));
    await flush();
    expect(latest().state.settings.accent).toBe(getDefaultSettings().accent);

    latest().actions.onAccentChange(accent);
    await flush();
    expect(latest().state.settings.accent).toBe(accent);

    if (stored === null) localStorage.removeItem(LOCAL_STORAGE_SETTINGS_ID);
    else localStorage.setItem(LOCAL_STORAGE_SETTINGS_ID, stored);
    window.dispatchEvent(new StorageEvent("storage", { key: LOCAL_STORAGE_SETTINGS_ID, storageArea: localStorage }));
    await flush();

    expect(latest().state.settings.accent).toBe(getDefaultSettings().accent);
  });

  it("turns onboarding off when the beacon is dismissed", async () => {
    await loadWebapp();

    window.dispatchEvent(new CustomEvent("rom-weaver:onboarding-dismiss"));
    await flush();

    expect(latest().state.settings.onboardingEnabled).toBe(false);
  });

  it("turns the support prompt off when it is told not to ask", async () => {
    await loadWebapp();
    expect(latest().state.settings.supportPromptEnabled).toBe(true);

    window.dispatchEvent(new CustomEvent("rom-weaver:support-prompt-off"));
    await flush();

    expect(latest().state.settings.supportPromptEnabled).toBe(false);
  });
});

describe("session actions", () => {
  it("tracks the creator, patcher, trim, and ppf-undo sessions", async () => {
    await loadWebapp();

    latest().actions.onCreatorModifiedChange({ name: "modified.sfc" });
    latest().actions.onCreatorOriginalChange({ name: "original.sfc" });
    latest().actions.onCreatorPatchTypeChange("ips");
    latest().actions.onCreatorSettingsChange({ outputName: "patch.ips" });
    latest().actions.onPatcherPatchesChange([{}, {}]);
    latest().actions.onPatcherSettingsChange({ outputName: "out.sfc", outputCompression: "zip" });
    latest().actions.onPpfUndoSessionChange(true);
    latest().actions.onTrimOutputFormatChange("iso");
    latest().actions.onTrimSettingsChange({ outputName: "trimmed.iso" });
    latest().actions.onTrimSourceChange({ name: "disc.iso" });
    await flush();

    expect(latest().state.creatorSession).toMatchObject({
      modifiedFilePresent: true,
      originalFilePresent: true,
      patchType: "ips",
    });
    expect(latest().state.patcherSession.patchCount).toBe(2);
    expect(latest().state.ppfUndoSession.active).toBe(true);
    expect(latest().state.trimSession).toMatchObject({ outputFormat: "iso", sourceFilePresent: true });
  });

  it("applies form session flags after the calling effect returns", async () => {
    await loadWebapp();

    latest().actions.onSaveEditorSessionChange(true);
    latest().actions.onCompressSessionChange(true);
    latest().actions.onPpfUndoSessionChange(true);

    // Forms report from passive effects, where a synchronous re-render is a React error.
    expect(latest().state.saveEditorSession.active).toBe(false);
    expect(latest().state.compressSession.active).toBe(false);
    expect(latest().state.ppfUndoSession.active).toBe(false);
    await flush();
    expect(latest().state.saveEditorSession.active).toBe(true);
    expect(latest().state.compressSession.active).toBe(true);
    expect(latest().state.ppfUndoSession.active).toBe(true);
  });

  it("warns before unload only once work is staged", async () => {
    await loadWebapp();
    const guarded = new Event("beforeunload", { cancelable: true });

    expect(window.dispatchEvent(guarded)).toBe(true);

    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();
    const blocked = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(blocked)).toBe(false);
  });
});

describe("page reset", () => {
  it("resets the runner, the controller, and the transient OPFS after confirmation", async () => {
    await loadWebapp();
    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();

    latest().actions.onReset();
    await flush();
    expect(latest().confirmationDialog).toMatchObject({
      confirmLabel: "Clear and start over",
      message: "This removes the files and results in every tool. Your saved settings are kept.",
      open: true,
    });

    latest().actions.onConfirmConfirmation();
    await flush();

    expect(mocks.resetRomWeaverRunner).toHaveBeenCalledWith({ terminate: true });
    expect(mocks.resetBrowserTransientOpfs).toHaveBeenCalledTimes(1);
    expect(latest().state.patcherSession.romFilePresent).toBe(false);
    expect(latest().urlSession).toBeNull();
  });

  it("closes loaded games before the storage sweep", async () => {
    await loadWebapp();
    const { addEntry, getEmulatorSessionState } = await import("../../src/public/react/emulator-session-store.ts");
    addEntry({ fileName: "game.sfc", id: "game", sizeBytes: 1024, source: "local" });
    let entriesAtSweep: number | undefined;
    mocks.resetBrowserTransientOpfs.mockImplementationOnce(() => {
      entriesAtSweep = getEmulatorSessionState().entries.length;
      return Promise.resolve();
    });

    latest().actions.onReset();
    await flush();
    latest().actions.onConfirmConfirmation();
    await flush();

    expect(entriesAtSweep).toBe(0);
  });

  it("still clears the page after a job failed to close a file", async () => {
    mocks.resetRomWeaverRunner.mockRejectedValue(new Error("OPFS proxy failed to close its owned resources"));
    onTestFinished(() => void mocks.resetRomWeaverRunner.mockImplementation(() => Promise.resolve()));
    await loadWebapp();
    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();

    latest().actions.onReset();
    await flush();
    latest().actions.onConfirmConfirmation();
    await flush();

    expect(latest().state.patcherSession.romFilePresent).toBe(false);
    expect(mocks.resetBrowserTransientOpfs).toHaveBeenCalledTimes(1);
    expect(consoleText()).toContain("Reset could not close every file");
  });

  it("keeps a used output link spent and applies a new one", async () => {
    await loadWebapp({ url: "/compress-files?output=chd" });

    latest().actions.onReset();
    await flush();
    latest().actions.onConfirmConfirmation();
    await flush();
    expect(latest().requestedOutput).toBeNull();

    clickAnchor("/compress-files?output=chd");
    await flush();
    expect(latest().requestedOutput).toBe("chd");
  });

  it("forgets the linked creator mode on reset", async () => {
    await loadWebapp({ url: "/create-rom-patch?mode=cheats" });
    expect(latest().creatorMode).toBe("cheats");

    latest().actions.onReset();
    await flush();
    latest().actions.onConfirmConfirmation();
    await flush();
    expect(latest().creatorMode).toBeNull();
  });

  it("does nothing when the reset prompt is declined", async () => {
    await loadWebapp();

    latest().actions.onReset();
    await flush();
    latest().actions.onCancelConfirmation();
    await flush();

    expect(mocks.resetRomWeaverRunner).not.toHaveBeenCalled();
  });

  it("logs a failed transient OPFS reset", async () => {
    mocks.resetBrowserTransientOpfs.mockRejectedValue(new Error("opfs locked"));
    await loadWebapp();

    latest().actions.onReset();
    await flush();
    latest().actions.onConfirmConfirmation();
    await flush();

    expect(consoleText()).toContain("Reset OPFS cleanup failed");
  });
});

describe("routing", () => {
  it("selects a view and asks the creator gate first", async () => {
    await loadWebapp();

    latest().actions.onSelectView("creator");
    await flush();

    expect(latest().state.currentView).toBe("creator");
    expect(window.location.pathname).toBe("/create-rom-patch");
  });

  it("starts a guided sample on its own view", async () => {
    await loadWebapp();
    const started: string[] = [];
    window.addEventListener(GUIDED_SAMPLE_START_EVENT, (event) => {
      started.push(String((event as CustomEvent<string>).detail));
    });

    latest().actions.onStartGuide("create");
    await flush();

    expect(latest().state.currentView).toBe("creator");
    expect(window.location.search).toBe("?guide=create");
    expect(started).toEqual(["create"]);
  });

  it("hands a Create mode request to the root once and takes it out of the address bar", async () => {
    await loadWebapp({ url: "/create-rom-patch?mode=cheats&ref=a%20b" });

    expect(latest().creatorMode).toBe("cheats");
    expect(window.location.search).toBe("?ref=a%20b");

    latest().actions.onSelectView("patcher");
    await flush();
    expect(latest().creatorMode).toBeNull();

    latest().actions.onSelectView("creator");
    await flush();
    expect(latest().creatorMode).toBeNull();
  });

  it("hands a requested output to the root once and takes it out of the address bar", async () => {
    await loadWebapp({ url: "/compress-files?output=chd" });

    expect(latest().requestedOutput).toBe("chd");
    expect(window.location.search).toBe("");

    latest().actions.onSelectView("patcher");
    await flush();
    latest().actions.onSelectView("compress");
    await flush();
    expect(latest().requestedOutput).toBeNull();
  });

  it("keeps a Create mode in the address bar while the boot gate holds rendering", async () => {
    mocks.bootGated = true;
    try {
      await loadWebapp({ url: "/create-rom-patch?mode=cheats" });
    } finally {
      mocks.bootGated = false;
    }

    // A reload for cross-origin isolation reuses this URL, so the request must survive it.
    expect(mocks.renders).toHaveLength(0);
    expect(window.location.search).toBe("?mode=cheats");
  });

  it("applies the Create mode only after hydrating the prerendered shell", async () => {
    await loadWebapp({ prerendered: true, url: "/create-rom-patch?mode=rom" });

    expect(mocks.renders[0]?.creatorMode).toBeNull();
    latest().actions.onSelectView("creator");
    await flush();
    expect(latest().creatorMode).toBe("rom");
  });

  it("takes a Create mode from a followed link but not from Back or Forward", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    await loadWebapp();

    clickAnchor("/create-rom-patch?mode=rom");
    await flush();
    await nextFrame();
    expect(latest().state.currentView).toBe("creator");
    expect(latest().creatorMode).toBe("rom");
    expect(window.location.search).toBe("");

    latest().actions.onSelectView("patcher");
    await flush();
    window.history.replaceState({}, "", "/create-rom-patch?mode=rom");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();
    await nextFrame();
    expect(latest().state.currentView).toBe("creator");
    expect(latest().creatorMode).toBeNull();
  });

  it("soft-navigates a same-origin workflow link and scrolls to the top", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    await loadWebapp();

    clickAnchor("/create-rom-patch");
    await flush();
    await nextFrame();

    expect(latest().state.currentView).toBe("creator");
    expect(window.location.pathname).toBe("/create-rom-patch");
    expect(scrollTo).toHaveBeenCalledWith({ behavior: "auto", left: 0, top: 0 });
  });

  it("scrolls to the anchor when one docs page links to another", async () => {
    await loadWebapp({ url: "/docs/get-started" });
    const target = document.createElement("h2");
    target.id = "install";
    document.body.append(target);
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;

    clickAnchor("/docs/faq#install");
    await flush();

    expect(window.location.pathname).toBe("/docs/faq");
    expect(latest().state.currentView).toBe("docs");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("ignores a link that leaves the workflow routes", async () => {
    await loadWebapp();

    const anchor = clickAnchor("/not-a-route");
    await flush();

    expect(window.location.pathname).toBe("/apply-rom-patches");
    expect(anchor.isConnected).toBe(true);
  });

  it("follows back and forward navigation", async () => {
    await loadWebapp();

    window.history.pushState({}, "", "/create-rom-patch");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    expect(latest().state.currentView).toBe("creator");
  });

  it("rewrites the address bar when the requested view is unavailable", async () => {
    await loadWebapp();
    // No view is alpha right now, so gate one for the duration of the test.
    const { ALPHA_WORKFLOW_VIEWS } = await import("../../src/webapp/app-routes.ts");
    (ALPHA_WORKFLOW_VIEWS as Set<string>).add("save-editor");
    onTestFinished(() => (ALPHA_WORKFLOW_VIEWS as Set<string>).delete("save-editor"));

    window.history.pushState({}, "", "/rom-save-editor");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    expect(latest().state.currentView).toBe("patcher");
    expect(window.location.pathname).toBe("/apply-rom-patches");
  });

  it("starts the guide named in the address bar after a navigation", async () => {
    await loadWebapp();
    const started: string[] = [];
    window.addEventListener(GUIDED_SAMPLE_START_EVENT, (event) => {
      started.push(String((event as CustomEvent<string>).detail));
    });

    window.history.pushState({}, "", "/apply-patch?guide=weave");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    expect(started).toEqual(["weave"]);
  });

  it("does not soft-navigate from the not-found document", async () => {
    await loadWebapp({ notFound: true, url: "/nope" });

    clickAnchor("/create-rom-patch");
    await flush();

    expect(window.location.pathname).toBe("/nope");
  });

  it("restores navigation and unload protection after a missing-page drop selects a workflow", async () => {
    await loadWebapp({ notFound: true, url: "/nope" });
    latest().actions.onSelectView("patcher");
    latest().actions.onPatcherInputsChange([{ name: "rom.sfc" }]);
    await flush();
    expect(latest().notFound).toBe(false);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);

    latest().actions.onSelectView("compress");
    window.history.replaceState(null, "", "/apply-rom-patches");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();
    await nextFrame();
    expect(latest().state.currentView).toBe("patcher");

    clickAnchor("/docs");
    await flush();
    await nextFrame();
    expect(latest().state.currentView).toBe("docs");
  });
});
