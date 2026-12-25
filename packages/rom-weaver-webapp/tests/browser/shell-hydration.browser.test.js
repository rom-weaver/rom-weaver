import { Fragment, act, createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { Masthead } from "../../src/webapp/components/shell.tsx";
import { readInitialOfflineReady } from "../../src/webapp/pwa/offline-warmup-client.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const tabs = [
  {
    dock: true,
    group: "patches",
    href: "apply",
    icon: createElement("svg", { "aria-hidden": true }),
    id: "patcher",
    label: "Apply",
  },
  {
    dock: true,
    group: "patches",
    href: "create",
    icon: createElement("svg", { "aria-hidden": true }),
    id: "creator",
    label: "Create",
  },
  {
    dock: true,
    group: "roms",
    href: "test",
    icon: createElement("svg", { "aria-hidden": true }),
    id: "test",
    label: "Test",
  },
  {
    alpha: true,
    group: "roms",
    href: "trim",
    icon: createElement("svg", { "aria-hidden": true }),
    id: "trim",
    label: "Trim",
  },
  {
    group: "patches",
    href: "ppf-undo",
    icon: createElement("svg", { "aria-hidden": true }),
    id: "ppf-undo",
    label: "PPF undo",
  },
];

const shell = (serviceWorkerStatus, alphaToolsEnabled = false, offlineProgress = null) =>
  createElement(
    RomWeaverSettingsProvider,
    { settings: { alphaToolsEnabled } },
    createElement(
      Fragment,
      null,
      createElement(Masthead, {
        currentTab: "patcher",
        onOpenWhatsNew: () => undefined,
        onOpenLog: () => undefined,
        onOpenSettings: () => undefined,
        onOpenStatus: () => undefined,
        offlineProgress,
        onSelectTab: () => undefined,
        previewVersionStatus: true,
        serviceWorkerStatus,
        tabs,
        version: "1.2.3",
      }),
    ),
  );

let root;

afterEach(async () => {
  if (root) await act(() => root.unmount());
  root = undefined;
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-service-worker-enabled");
  delete document.documentElement.dataset.runtimeState;
  Reflect.deleteProperty(navigator, "serviceWorker");
  window.localStorage.removeItem("rom-weaver-offline-ready");
  vi.restoreAllMocks();
});

test("hydrates parser-resolved runtime nodes in place", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToString(shell(null));
  document.body.append(host);

  // The parser-time resolver writes the runtime state, title, glyph, and label.
  const runtime = [...host.querySelectorAll(".sub-status")];
  for (const slot of runtime) {
    slot.dataset.sw = "disabled";
    slot.setAttribute("aria-label", "Offline support off");
    slot.setAttribute("title", "Offline support off");
    slot.querySelector(".sub-status-text").textContent = slot.closest(".title-build-row")
      ? "Unsupported"
      : "Offline support off";
    slot.querySelector("svg").setAttribute("class", "lucide lucide-monitor-off");
    slot.querySelector("svg").innerHTML =
      '<path d="M12 17v4"></path><path d="M17 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 1.184-1.826"></path><path d="m2 2 20 20"></path><path d="M8 21h8"></path><path d="M8.656 3H20a2 2 0 0 1 2 2v10a2 2 0 0 1-.293 1.042"></path>';
  }

  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const recoverableErrors = [];
  await act(async () => {
    root = hydrateRoot(host, shell("off"), {
      onRecoverableError: (error) => recoverableErrors.push(error),
    });
  });

  expect([...host.querySelectorAll(".sub-status")]).toEqual(runtime);
  expect(recoverableErrors).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
});

test("hydrates the alpha navigation in place when the persisted flag is enabled", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToString(shell(null));
  document.body.append(host);
  document.documentElement.dataset.alphaToolsEnabled = "true";

  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const recoverableErrors = [];
  await act(async () => {
    root = hydrateRoot(host, shell("off", true), {
      onRecoverableError: (error) => recoverableErrors.push(error),
    });
  });

  // The nav names every workflow, alpha ones included. The dock keeps the
  // fixture's three workflow slots, then Menu. Everything else reaches the phone
  // through that sheet.
  // The sheet itself is empty until it is first opened, so the shell ships one
  // copy of the rows rather than two.
  expect(host.querySelectorAll(".side-nav .nav-row").length).toBeGreaterThan(4);
  expect(host.querySelectorAll(".menu-sheet .nav-row").length).toBe(0);
  expect(host.querySelectorAll('.side-nav .nav-row[href="trim"]').length).toBe(1);
  expect(host.querySelectorAll(".dock .dock-tab").length).toBe(4);
  expect(recoverableErrors).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
});

/**
 * The prerendered shell is built in Node, where no `document` exists, so the
 * runtime state always resolves to "installing" whatever the visitor's real
 * state is. The parser-time resolver in index.html rewrites the identity
 * block's chip to the true state before React loads; anything ELSE in the
 * shell that renders from that state still says "installing" and mismatches
 * React's first client render, which throws the whole prerendered page away.
 *
 * The test above cannot catch that: it builds its "server" HTML inside the
 * browser, where `readResolvedServiceWorkerStatus` already answers, so its
 * markup is never the Node prerender's. This one reproduces the real sequence.
 */
/** A finished warm-up, so a controlling worker resolves past "installing". */
const READY_WARMUP = { cachedBytes: 1, ready: true, totalBytes: 1 };

const resolvedShellMarkup = () => {
  // Node's answer: the flag is on and a worker exists, but nothing controls the
  // page yet, so the status resolves to null and the shell renders "installing".
  document.documentElement.dataset.serviceWorkerEnabled = "true";
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: null } });
  window.localStorage.removeItem("rom-weaver-offline-ready");
  return renderToString(shell(8, null, false, READY_WARMUP));
};

/** What the resolver leaves behind: the status chips and the Offline app nav glyph made current. */
const applyResolver = (host, resolvedState) => {
  const target = document.createElement("div");
  target.innerHTML = renderToString(shell(8, resolvedState, false, READY_WARMUP));
  const from = [...target.querySelectorAll(".sub-status, .nav-runtime")];
  const into = [...host.querySelectorAll(".sub-status, .nav-runtime")];
  for (const [index, slot] of into.entries()) {
    for (const { name, value } of from[index].attributes) slot.setAttribute(name, value);
    slot.innerHTML = from[index].innerHTML;
  }
};

test.each([
  ["a returning visitor whose offline copy is working", { controller: {}, ready: true, status: "active" }],
  ["a browser with no service worker at all", { controller: null, ready: false, status: "off" }],
])("hydrates the prerendered shell in place for %s", async (_label, { controller, ready, status }) => {
  const host = document.createElement("div");
  host.innerHTML = resolvedShellMarkup();
  document.body.append(host);

  // The client's own answer, which the resolver has already written into the chip.
  if (ready) window.localStorage.setItem("rom-weaver-offline-ready", "true");
  if (status === "off") document.documentElement.dataset.serviceWorkerEnabled = "false";
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: controller ? { controller } : null });
  applyResolver(host, status);

  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const recoverableErrors = [];
  await act(async () => {
    root = hydrateRoot(host, shell(8, status, false, READY_WARMUP), {
      onRecoverableError: (error) => recoverableErrors.push(error),
    });
  });

  // Nothing outside the runtime button and Menu indicator may render from the runtime state, or the shell
  // the visitor already sees is discarded and rebuilt.
  expect(recoverableErrors.map((error) => error.message)).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
});

test("hydrates in place when another tab finishes the offline copy after the shell is drawn", async () => {
  document.documentElement.dataset.serviceWorkerEnabled = "true";
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: {} } });
  const host = document.createElement("div");
  host.innerHTML = renderToString(shell(null));
  document.body.append(host);
  // index.html drew "installing"; the other tab then marks the copy finished.
  document.documentElement.dataset.runtimeState = "installing";
  window.localStorage.setItem("rom-weaver-offline-ready", "true");

  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const recoverableErrors = [];
  await act(async () => {
    root = hydrateRoot(host, shell("active", false, readInitialOfflineReady() ? READY_WARMUP : null), {
      onRecoverableError: (error) => recoverableErrors.push(error),
    });
  });

  expect(recoverableErrors.map((error) => error.message)).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
});
