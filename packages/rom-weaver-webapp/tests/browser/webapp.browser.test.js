import indexHtml from "../../index.html?raw";
import { captureShellClicks, replayShellSelections } from "../../src/webapp/shell-click-replay.ts";
import { dispatchSelectionDelivery } from "../../src/lib/input/selection-delivery.ts";
import { createElement, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { getDefaultBrowserThreadCount } from "../../src/platform/shared/compression-options.ts";
import { createEmptyPageUpdateState } from "../../src/webapp/page-update-state.ts";
import { getDefaultSettings } from "../../src/webapp/settings/settings-state.ts";
import { WebappRoot } from "../../src/webapp/webapp-root.tsx";
import { createEmptyConfirmationDialogState } from "../../src/webapp/webapp-root-types.ts";
import "../../src/webapp/design-system/index.css";
// deferred.css ships lazily in production (webapp.ts loads it at boot); the dialog and
// drawer surfaces under test live in it.
import "../../src/webapp/design-system/deferred.css";
import {
  createEmptyCreatorSessionState,
  createEmptyPatcherSessionState,
  createEmptyValidationState,
} from "../../src/webapp/webapp-state-types.ts";

const POSIX_DIRECTORY_PREFIX_REGEX = /^.*\//;
const MULTI_ROM_ZIP = "tests/fixtures/archives/multi-rom.zip";
const ONE_ROM_ZIP = "tests/fixtures/archives/one-rom.zip";
const CRC32_TEXT_REGEX = /^[0-9a-f]{8}$/i;

const fileNameFromPath = (filePath) => filePath.replace(POSIX_DIRECTORY_PREFIX_REGEX, "");

const loadFixtureFile = async (filePath, type = "application/octet-stream") => {
  const response = await fetch(`/${filePath}`);
  if (!response.ok) throw new Error(`Failed to load fixture ${filePath}`);
  const bytes = await response.arrayBuffer();
  return new File([bytes], fileNameFromPath(filePath), { type });
};

const waitForState = async (resolveState, timeout = 60000, intervalMs = 50) => {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    const state = resolveState();
    if (state) return state;
    await new Promise((resolve) => globalThis.setTimeout(resolve, intervalMs));
  }
  return null;
};

const selectCandidateIfPrompted = async (label) => {
  const selectionState = await waitForState(() => {
    const selectedLabel = document.querySelector("#rom-weaver-list-input-stack")?.textContent || "";
    if (selectedLabel.includes(label)) return "selected";
    if (document.querySelector(".rw-modal.select-modal .seltree")) return "dialog";
    return null;
  });
  expect(selectionState).not.toBeNull();
  if (selectionState === "selected") return;
  // The helper accepts either a checklist with confirmation or a clickable single-select tree.
  const checklistRow = Array.from(document.querySelectorAll(".rw-modal.select-modal .seltree .selcheck")).find(
    (entry) => entry.textContent?.includes(label),
  );
  if (checklistRow) {
    const checkbox = checklistRow.querySelector("input[type='checkbox']");
    if (checkbox && !checkbox.checked) checkbox.click();
    document.querySelector(".rw-modal.select-modal .selconfirm")?.click();
    return;
  }
  await page.getByRole("button", { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }).click();
};

const waitForInputStackFile = async (fileName) => {
  const selected = await waitForState(() => {
    const stackText = document.querySelector("#rom-weaver-list-input-stack")?.textContent || "";
    return stackText.includes(fileName) ? true : null;
  });
  expect(selected).toBe(true);
};

const createNoopActions = () => ({
  onCancelConfirmation: () => undefined,
  onCloseSettings: () => undefined,
  onConfirmConfirmation: () => undefined,
  onCreatorModifiedChange: () => undefined,
  onCreatorOriginalChange: () => undefined,
  onCreatorPatchTypeChange: () => undefined,
  onCreatorSettingsChange: () => undefined,
  onDraftChange: () => undefined,
  onOpenSettings: () => undefined,
  onPatcherInputsChange: () => undefined,
  onPatcherPatchesChange: () => undefined,
  onPatcherSettingsChange: () => undefined,
  onReloadUpdate: () => undefined,
  onReset: () => undefined,
  onRestoreDefaults: () => undefined,
  onSaveClose: () => undefined,
  onSelectView: () => undefined,
  onPpfUndoSessionChange: () => undefined,
  onSaveEditorSessionChange: () => undefined,
});

const createServiceWorkerCacheState = () => ({
  label: "Offline cache unavailable",
  serviceWorkerStatus: null,
  title: "",
});

const createWebappState = (settings = getDefaultSettings(), currentView = "patcher", overrides = {}) => ({
  creatorSession: createEmptyCreatorSessionState(),
  currentView,
  draftSettings: settings,
  patcherSession: createEmptyPatcherSessionState(),
  settings,
  settingsDialogOpen: false,
  startup: {
    message: "",
    status: "ready",
  },
  validation: createEmptyValidationState(),
  ...overrides,
});

let selectExternalView;

function WebappRootHarness({
  initialView = "patcher",
  docsSlug,
  settings,
  stateOverrides,
  updateReady = false,
  onCloseSettings = () => undefined,
  onDetailedViewEnabledChange = () => undefined,
  onReloadUpdate,
} = {}) {
  const [currentView, setCurrentView] = useState(initialView);
  selectExternalView = setCurrentView;
  const props = useMemo(
    () => ({
      actions: {
        ...createNoopActions(),
        onCloseSettings,
        onDetailedViewEnabledChange,
        onSelectView: setCurrentView,
        onReloadUpdate,
      },
      confirmationDialog: createEmptyConfirmationDialogState(),
      pageUpdate: { ...createEmptyPageUpdateState(), ready: updateReady },
      serviceWorkerCache: createServiceWorkerCacheState(),
      state: createWebappState(settings, currentView, stateOverrides),
    }),
    [currentView, onCloseSettings, onDetailedViewEnabledChange, settings, stateOverrides, updateReady, onReloadUpdate],
  );
  return createElement(WebappRoot, { ...props, docsSlug });
}

let mountedRoot = null;
let rootElement = null;

const mountWebappRoot = (options = {}) => {
  mountedRoot?.unmount?.();
  mountedRoot = null;
  const root = createRoot(rootElement);
  root.render(createElement(WebappRootHarness, options));
  mountedRoot = root;
};

beforeEach(() => {
  document.documentElement.dataset.offlineLayout = "strip";
  mountedRoot?.unmount?.();
  mountedRoot = null;
  // A console section hash reopens the console on mount, so a test that left
  // it open must not open it for the next one.
  if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  rootElement = document.createElement("div");
  rootElement.id = "webapp-root";
  rootElement.setAttribute("aria-busy", "true");
  document.body.replaceChildren(rootElement);
});

/** A nav row by its visible label, from whichever layout the test names. */
const navRow = (name, scope = ".side-nav") =>
  [...document.querySelectorAll(`${scope} .nav-row, ${scope} .guide-nav a`)].find(
    (row) =>
      !row.hidden && (row.querySelector(".nav-row-label")?.firstChild?.textContent ?? row.textContent)?.trim() === name,
  );
const openMenuSheet = async () => {
  await expect.poll(() => document.querySelector(".dock-menu")).toBeTruthy();
  document.querySelector(".dock-menu").click();
  await expect.poll(() => document.querySelector(".menu-sheet")?.hidden).toBe(false);
  return document.querySelector(".menu-sheet");
};

// The shell adds drag listeners after the first commit, so early drops are lost.
// A page that prevents a file dragover has them.
const waitForPageDrops = () =>
  expect
    .poll(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([], "probe"));
      const dragover = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer });
      document.dispatchEvent(dragover);
      return dragover.defaultPrevented;
    })
    .toBe(true);

const selectionPatch = (name) => new File([new Uint8Array([80, 65, 84, 67, 72, 0, 0, 1, 0, 1, 66, 69, 79, 70])], name);
const sendHomeSelection = (kind, files) => {
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  if (kind === "pick") {
    const input = document.querySelector("#home-file-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  } else document.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
};
const patchNames = () =>
  [...document.querySelectorAll("#rom-weaver-list-patch-stack [data-file-name]")].map((node) => node.dataset.fileName);

test.each(["pick", "drop"])("Home retains separate %s selections through routing to Apply", async (kind) => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  await waitForPageDrops();
  sendHomeSelection(kind, [selectionPatch("first.ips")]);
  sendHomeSelection(kind, [selectionPatch("second.ips")]);
  await expect.poll(() => patchNames().includes("second.ips")).toBe(true);
  expect(patchNames()).toEqual(["first.ips", "second.ips"]);
});

test.each(["pick", "drop"])("Home retains a batch %s selection", async (kind) => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  await waitForPageDrops();
  sendHomeSelection(kind, [selectionPatch("first.ips"), selectionPatch("second.ips")]);
  await expect.poll(() => patchNames()).toEqual(["first.ips", "second.ips"]);
});

test.each(["pick", "drop"])("Home queues newer %s arrivals while the destination transition waits", async (kind) => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  await waitForPageDrops();
  let openDestination;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const transition = vi.spyOn(document, "startViewTransition").mockImplementationOnce((update) => {
    openDestination = update;
    return { ready: Promise.resolve(), finished };
  });
  try {
    sendHomeSelection(kind, [selectionPatch("first.ips")]);
    await expect.poll(() => typeof openDestination).toBe("function");
    sendHomeSelection(kind, [selectionPatch("second.ips")]);
    sendHomeSelection(kind, [selectionPatch("third.ips")]);
    openDestination();
    finish();
    await expect.poll(() => patchNames()).toEqual(["first.ips", "second.ips", "third.ips"]);
  } finally {
    finish();
    transition.mockRestore();
  }
});

test.each(["pick", "drop"])("Home replay waits for routing and includes newer buffered %s selections", async (kind) => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  await waitForPageDrops();
  const source = indexHtml.match(/<script>\s*\/\/ Buffer clicks[\s\S]*?<\/script>/i)[0];
  const script = document.createElement("script");
  script.textContent = source.replace(/^<script>|<\/script>$/gi, "");
  document.head.append(script);
  script.remove();
  captureShellClicks();
  let openDestination;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const transition = vi.spyOn(document, "startViewTransition").mockImplementationOnce((update) => {
    openDestination = update;
    return { ready: Promise.resolve(), finished };
  });
  try {
    sendHomeSelection(kind, [selectionPatch("first.ips")]);
    sendHomeSelection(kind, [selectionPatch("second.ips")]);
    replayShellSelections(rootElement);
    await expect.poll(() => typeof openDestination).toBe("function");
    expect(window.ROM_WEAVER_SHELL_CLICKS.deferSelections).toBe(true);
    sendHomeSelection(kind, [selectionPatch("third.ips")]);
    openDestination();
    finish();
    await expect.poll(() => patchNames()).toEqual(["first.ips", "second.ips", "third.ips"]);
    await expect.poll(() => window.ROM_WEAVER_SHELL_CLICKS.deferSelections).toBe(false);
    expect(window.ROM_WEAVER_SHELL_CLICKS.selections).toEqual([]);
  } finally {
    finish();
    transition.mockRestore();
    window.ROM_WEAVER_SHELL_CLICKS.stop();
    window.ROM_WEAVER_SHELL_CLICKS.stopSelections();
    delete window.ROM_WEAVER_SHELL_CLICKS;
  }
});

test("Home cancels a pending file handoff when the user navigates away", async () => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  let openDestination;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const transition = vi.spyOn(document, "startViewTransition").mockImplementationOnce((update) => {
    openDestination = update;
    return { ready: Promise.resolve(), finished };
  });
  try {
    sendHomeSelection("pick", [selectionPatch("cancelled.ips")]);
    await expect.poll(() => typeof openDestination).toBe("function");
    navRow("Home").click();
    openDestination();
    finish();
    await expect.poll(() => document.querySelector("#panel-home")?.closest("[hidden]")).toBeNull();
    navRow("Apply").click();
    await expect.poll(() => document.querySelector("#panel-patcher:not([hidden])")).toBeTruthy();
    expect(patchNames()).toEqual([]);
  } finally {
    finish();
    transition.mockRestore();
  }
});

test.each(["history", "soft-link"])("Home cancels file routing on external %s navigation", async (navigation) => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  await waitForPageDrops();
  let openDestination;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const transition = vi.spyOn(document, "startViewTransition").mockImplementationOnce((update) => {
    openDestination = update;
    return { ready: Promise.resolve(), finished };
  });
  const link = document.createElement("a");
  link.href = "/docs";
  link.textContent = "External Docs route";
  rootElement.append(link);
  const navigate = (event) => {
    if (event.target !== link) return;
    event.preventDefault();
    selectExternalView("docs");
  };
  document.addEventListener("click", navigate);
  try {
    sendHomeSelection("drop", [selectionPatch("cancelled.ips")]);
    await expect.poll(() => typeof openDestination).toBe("function");
    if (navigation === "history") {
      window.dispatchEvent(new PopStateEvent("popstate"));
      selectExternalView("docs");
    } else link.click();
    await expect.poll(() => document.querySelector("#panel-docs:not([hidden])")).toBeTruthy();
    openDestination();
    finish();
    await expect.poll(() => document.querySelector("#column").classList.contains("rw-drop-routing")).toBe(false);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(document.querySelector("#panel-docs:not([hidden])")).toBeTruthy();
    expect(patchNames()).toEqual([]);
  } finally {
    finish();
    transition.mockRestore();
    document.removeEventListener("click", navigate);
    link.remove();
  }
});

const isDropRouting = () => document.querySelector("#column")?.classList.contains("rw-drop-routing");
const dropVeilText = () => document.querySelector(".dropveil-text")?.textContent;

test.each(["pick", "drop"])("Home names the workflow a %s selection opens", async (kind) => {
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector("#home-file-input")).toBeTruthy();
  await waitForPageDrops();
  let openDestination;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const transition = vi.spyOn(document, "startViewTransition").mockImplementationOnce((update) => {
    openDestination = update;
    return { ready: Promise.resolve(), finished };
  });
  try {
    sendHomeSelection(kind, [selectionPatch("named.ips")]);
    await expect.poll(() => typeof openDestination).toBe("function");
    expect(isDropRouting()).toBe(true);
    expect(dropVeilText()).toBe("Opening Apply Patches");
    expect(document.querySelector(".dropveil + [role=status]")?.textContent).toBe("Opening Apply Patches");
    openDestination();
    finish();
    await expect.poll(() => patchNames()).toEqual(["named.ips"]);
    await expect.poll(isDropRouting).toBe(false);
  } finally {
    finish();
    transition.mockRestore();
  }
});

// A dropped folder holding `file` (empty without one) whose listing waits for `release`, standing in
// for a slow directory read.
const slowFolderDrop = (file) => {
  let release;
  const released = new Promise((resolve) => {
    release = resolve;
  });
  let listed = false;
  const fileEntry = file && { file: (resolve) => resolve(file), isDirectory: false, isFile: true, name: file.name };
  const folder = {
    createReader: () => ({
      readEntries: (resolve) => {
        if (listed || !file) void released.then(() => resolve([]));
        else void released.then(() => resolve([fileEntry]));
        listed = true;
      },
    }),
    isDirectory: true,
    isFile: false,
    name: "patches",
  };
  const event = new Event("drop", { bubbles: true, cancelable: true });
  const items = [{ getAsFile: () => null, kind: "file", webkitGetAsEntry: () => folder }];
  Object.defineProperty(event, "dataTransfer", { value: { files: [], items, types: ["Files"] } });
  return { event, release };
};

test("a workflow says it is reading a slow page drop and clears once the files land", async () => {
  mountWebappRoot({ initialView: "patcher" });
  await expect.poll(() => document.querySelector("#panel-patcher:not([hidden])")).toBeTruthy();
  await waitForPageDrops();
  const { event, release } = slowFolderDrop(selectionPatch("folder.ips"));
  document.dispatchEvent(event);
  await expect.poll(isDropRouting).toBe(true);
  const pillOpacity = () => getComputedStyle(document.querySelector(".dropveil-text")).opacity;
  // The reading words wait unseen at first, so a read that ends quickly never flashes them.
  expect(pillOpacity()).toBe("0");
  await expect.poll(pillOpacity).toBe("1");
  expect(dropVeilText()).toBe("Reading files…");
  expect(document.querySelector(".dropveil + [role=status]")?.textContent).toBe("Reading files…");
  release();
  await expect.poll(() => patchNames()).toEqual(["folder.ips"]);
  await expect.poll(isDropRouting).toBe(false);
});

test.each(["home", "patcher"])("%s clears the reading veil when a dropped folder is empty", async (view) => {
  mountWebappRoot({ initialView: view });
  await expect.poll(() => document.querySelector(`#panel-${view}:not([hidden])`)).toBeTruthy();
  await waitForPageDrops();
  const { event, release } = slowFolderDrop();
  document.dispatchEvent(event);
  await expect.poll(isDropRouting).toBe(true);
  release();
  await expect.poll(isDropRouting).toBe(false);
});

test.each([
  ["home", true],
  ["home", false],
  ["patcher", true],
  ["patcher", false],
])("%s keeps feedback while a second slow folder waits (first has files: %s)", async (view, hasFiles) => {
  mountWebappRoot({ initialView: view });
  await expect.poll(() => document.querySelector(`#panel-${view}:not([hidden])`)).toBeTruthy();
  await waitForPageDrops();
  const first = slowFolderDrop(hasFiles ? selectionPatch("first.ips") : undefined);
  const second = slowFolderDrop(selectionPatch("second.ips"));
  const firstDelivery = dispatchSelectionDelivery(document, first.event);
  const secondDelivery = dispatchSelectionDelivery(document, second.event);
  try {
    await expect.poll(() => getComputedStyle(document.querySelector(".dropveil-text")).opacity).toBe("1");
    first.release();
    await firstDelivery;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(isDropRouting()).toBe(true);
    expect(dropVeilText()).toBe("Reading files…");
    expect(document.querySelector(".dropveil + [role=status]")?.textContent).toBe("Reading files…");
    second.release();
    await secondDelivery;
    await expect.poll(() => patchNames()).toEqual(hasFiles ? ["first.ips", "second.ips"] : ["second.ips"]);
    await expect.poll(isDropRouting).toBe(false);
  } finally {
    first.release();
    second.release();
    await Promise.all([firstDelivery, secondDelivery]);
  }
});

test.each([
  ["patcher", "drop", false],
  ["home", "pick", true],
])("a %s fast %s hides reading words (after slow read: %s)", async (view, kind, afterSlowRead) => {
  mountWebappRoot({ initialView: view });
  await expect.poll(() => document.querySelector(`#panel-${view}:not([hidden])`)).toBeTruthy();
  await waitForPageDrops();
  if (afterSlowRead) {
    const first = slowFolderDrop();
    const delivery = dispatchSelectionDelivery(document, first.event);
    try {
      await expect.poll(() => document.querySelector(".dropveil-text").style.animationName).toBe("none");
    } finally {
      first.release();
      await delivery;
    }
    await expect.poll(isDropRouting).toBe(false);
  }
  // Read the pill as the veil goes up: the reading words start unseen, so a read that
  // ends before their delay never shows them.
  const raisedOpacities = [];
  const observer = new MutationObserver(() => {
    const pill = document.querySelector(".dropveil-text");
    if (isDropRouting() && pill) raisedOpacities.push(getComputedStyle(pill).opacity);
  });
  observer.observe(document.querySelector("#column"), { attributeFilter: ["class"] });
  try {
    sendHomeSelection(kind, [selectionPatch("fast.ips")]);
    await expect.poll(() => patchNames()).toEqual(["fast.ips"]);
    await expect.poll(isDropRouting).toBe(false);
    expect(raisedOpacities.length).toBeGreaterThan(0);
    expect(raisedOpacities.every((opacity) => opacity === "0")).toBe(true);
  } finally {
    observer.disconnect();
  }
});

test("a workflow drops the reading veil when navigation cancels a slow page drop", async () => {
  mountWebappRoot({ initialView: "patcher" });
  await expect.poll(() => document.querySelector("#panel-patcher:not([hidden])")).toBeTruthy();
  await waitForPageDrops();
  const { event, release } = slowFolderDrop(selectionPatch("cancelled.ips"));
  document.dispatchEvent(event);
  navRow("Create").click();
  await expect.poll(() => document.querySelector("#panel-creator:not([hidden])")).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 200));
  release();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(isDropRouting()).toBe(false);
});

test.each([
  ["home", "Apply Patches", "Apply & download"],
  ["home", "Weave Patches", "Share weave"],
  ["docs", "Apply Patches", "Apply & download"],
  ["whats-new", "Weave Patches", "Share weave"],
])("%s offers %s for a ZIP containing a weave and its ROM", async (initialView, destination, action) => {
  mountWebappRoot({ initialView });
  await expect.poll(() => document.querySelector(`#panel-${initialView}:not([hidden])`)).toBeTruthy();
  await waitForPageDrops();
  const transfer = new DataTransfer();
  transfer.items.add(await loadFixtureFile("first-weave.zip", "application/zip"));
  document.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));

  await expect.element(page.getByRole("dialog", { name: "What do you want to do with this weave?" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /Emulate/ })).toBeVisible();
  await expect.poll(() => document.querySelector("#column")?.classList.contains("rw-drop-routing")).toBe(false);
  await page.getByRole("button", { name: new RegExp(destination) }).click();

  await waitForInputStackFile("hello-world.nes");
  await expect.poll(() => document.querySelectorAll("#rom-weaver-list-patch-stack .file").length).toBe(2);
  await expect.element(page.getByRole("button", { name: action, exact: true })).toBeVisible();
});

const expectClickableLink = (link) => {
  const rect = link.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  expect(hit?.closest("a")).toBe(link);
};

test("disc conversion and extraction have independent hit targets on mobile", async () => {
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector('.home-tile[href="/convert-files"]')).toBeTruthy();
  const links = ["/convert-files", "/extract-files"].map((href) =>
    document.querySelector(`.home-tile[href="${href}"]`),
  );
  expect(links.map((link) => link.querySelector(".home-tile-head").textContent)).toEqual([
    "Convert a file",
    "Extract files",
  ]);
  for (const link of links) {
    link.scrollIntoView({ block: "center" });
    expectClickableLink(link);
  }
});

test("WebappRoot mounts the full workflow shell and stages archive inputs", async () => {
  mountWebappRoot();

  // The unified drop surface is the only input now; its label flips once the workflow has files.
  const romInput = page.getByLabelText(/ROMs, patches, weaves, or archives/i);

  await expect.element(romInput).toBeInTheDocument();

  await expect.element(page.getByRole("navigation", { name: "Workflow" }).first()).toBeInTheDocument();
  await expect.poll(() => navRow("Apply")).toBeTruthy();
  await expect.poll(() => navRow("Create")).toBeTruthy();
  // Beta workflows are named in the nav itself, not filed under an overflow.
  await expect.poll(() => navRow("PPF undo")).toBeTruthy();

  await romInput.upload(await loadFixtureFile(ONE_ROM_ZIP, "application/zip"));
  await selectCandidateIfPrompted("game.bin");

  await waitForInputStackFile("game.bin");
  await expect.element(page.getByText(CRC32_TEXT_REGEX)).toBeInTheDocument();
  // The output section (and its apply button) renders once the workflow has files.
  await expect.element(page.getByRole("button", { name: "Apply & download" })).toBeInTheDocument();

  await page.getByRole("button", { name: "Remove ROM" }).click();
  await expect
    .poll(() => document.querySelector("#rom-weaver-list-input-stack")?.textContent || "")
    .not.toContain("game.bin");

  await page
    .getByLabelText(/ROMs, patches, weaves, or archives/i)
    .upload(await loadFixtureFile(MULTI_ROM_ZIP, "application/zip"));

  await selectCandidateIfPrompted("game.bin");

  await waitForInputStackFile("game.bin");
  await expect.element(page.getByText(CRC32_TEXT_REGEX)).toBeInTheDocument();
});

test("WebappRoot lists every workflow in the nav, with Beta on Save Editor", async () => {
  mountWebappRoot();
  // The dock keeps its four workflow slots, then Menu, at every setting.
  await expect
    .poll(() => [...document.querySelectorAll(".dock .dock-tab")].map((tab) => tab.textContent))
    .toEqual(["Apply", "Create", "Identify", "Emulator", "Menu"]);
  expect(navRow("PPF undo")).toBeTruthy();
  expect(navRow("PPF undo").querySelector(".nav-alpha")).toBeNull();
  // Trim and Make playlist are regular workflows: always listed, no chip. Save Editor is listed with a Beta chip.
  expect(navRow("Trim")).toBeTruthy();
  expect(navRow("Trim").querySelector(".nav-alpha")).toBeNull();
  expect(navRow("Save Editor")).toBeTruthy();
  expect(navRow("Save Editor").querySelector(".nav-beta")).not.toBeNull();
  expect(navRow("Save Editor").querySelector(".nav-alpha")).toBeNull();
  expect(navRow("Playlist")).toBeTruthy();
  expect(navRow("Playlist").querySelector(".nav-alpha")).toBeNull();
  // Convert sits beside Compress and Extract, which stay their own pages.
  expect(navRow("Compress")).toBeTruthy();
  expect(navRow("Extract")).toBeTruthy();
  navRow("Convert").click();
  await expect.poll(() => document.querySelector("#convert-input-picker") !== null).toBe(true);
  expect(navRow("Identify")).toBeTruthy();
  navRow("Identify").click();
  await expect.poll(() => document.querySelector("#identify-input-picker") !== null).toBe(true);
  // Tool pages MUST offer one Docs destination, not the full guide tree.
  const docsLink = navRow("Docs");
  expect(docsLink).toBeTruthy();
  expect(docsLink.closest("summary")).toBeNull();
  expect(document.querySelector(".nav-docs-toggle")).toBeNull();
  expect(docsLink.closest("details")).toBeNull();
  expect(document.querySelector(".guide-nav")).toBeNull();
  expect(navRow("Home")).toBeTruthy();
});

test("language links stay clickable after switching guide languages", async () => {
  mountWebappRoot({ initialView: "docs", docsSlug: "docs/extract-chd" });
  await expect.element(page.getByRole("link", { name: "Bahasa Indonesia" })).toBeVisible();
  mountedRoot.render(createElement(WebappRootHarness, { initialView: "docs", docsSlug: "docs/id/extract-chd" }));
  await expect.poll(() => document.querySelector('article[lang="id"] h1')).toBeTruthy();
  const article = document.querySelector('article[lang="id"]');
  await Promise.all(article.getAnimations().map((animation) => animation.finished));
  const links = document.querySelectorAll('nav[aria-label="Languages"] a');
  expect(links).toHaveLength(5);
  for (const link of links) expectClickableLink(link);
});

test("Docs topic headings keep their width and wrapping when expanded", async () => {
  mountWebappRoot({ initialView: "docs" });
  await expect.poll(() => document.querySelector(".side-nav .guide-nav")).toBeTruthy();
  await document.fonts.ready;
  await page.viewport(1280, 1200);
  const nav = document.querySelector(".side-rail .guide-nav");
  expect(nav.querySelectorAll(":scope > .guide-nav-list a")).toHaveLength(2);
  expect(nav.querySelector(".guide-shelf-title")?.textContent).toBe("Tutorials");
  // Shelf names read as sentence case, the same as the phone drawer rows.
  expect(getComputedStyle(nav.querySelector(".guide-shelf-title")).textTransform).toBe("none");
  expect(nav.querySelectorAll(".guide-branch")).toHaveLength(0);
  const headings = [...nav.querySelectorAll(":scope > details > summary")];
  const sizes = () =>
    headings.map((heading) => {
      const bounds = heading.getBoundingClientRect();
      return [bounds.width, bounds.height];
    });
  const before = sizes();
  for (const heading of headings) {
    const wasOpen = heading.parentElement.open;
    heading.click();
    await expect.poll(() => heading.parentElement.open).toBe(!wasOpen);
    expect(sizes()).toEqual(before);
    heading.click();
    await expect.poll(() => heading.parentElement.open).toBe(wasOpen);
  }
  await page.viewport(1280, 900);
});

test("rolling the desktop docs rail back and over keeps the docs list where the reader left it", async () => {
  await page.viewport(1280, 600);
  mountWebappRoot({ initialView: "docs" });
  await expect.poll(() => document.querySelector(".docs-rail .guide-nav")).toBeTruthy();
  const rail = document.querySelector(".docs-rail");
  const docsLevel = rail.querySelector(".rail-level-docs");
  await expect.poll(() => docsLevel.scrollHeight > docsLevel.clientHeight).toBe(true);
  docsLevel.scrollTop = 200;
  const scrolled = docsLevel.scrollTop;
  expect(scrolled).toBeGreaterThan(0);

  rail.querySelector(".docs-rail-back").click();
  expect(rail.dataset.level).toBe("tools");
  expect(document.activeElement?.id).toBe("tools-docs");
  document.querySelector("#tools-docs").click();
  expect(rail.dataset.level).toBe("docs");
  expect(document.activeElement).toBe(rail.querySelector(".docs-rail-back"));
  expect(docsLevel.scrollTop).toBe(scrolled);
  expect(rail.scrollLeft).toBe(0);
  await page.viewport(1280, 900);
});

test("mobile Docs docks one docs bar on the workflow dock and opens everything from it", async () => {
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "docs" });
  await expect.poll(() => document.querySelector(".docs-bar")).toBeTruthy();
  const dock = document.querySelector(".dock");
  const bar = document.querySelector(".docs-bar");
  expect([...dock.querySelectorAll(".dock-tab")].map((tab) => tab.textContent)).toEqual([
    "Apply",
    "Create",
    "Identify",
    "Emulator",
    "Menu",
  ]);
  // Flush on the dock: part of the bottom chrome, never floating over the article.
  expect(getComputedStyle(bar).position).toBe("fixed");
  expect(Math.abs(bar.getBoundingClientRect().bottom - dock.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
  expect(bar.getBoundingClientRect().height).toBeLessThanOrEqual(60);
  expect(document.querySelector(".docs-browse-trigger, .docs-trail, #docs-menu-sheet")).toBeNull();

  const open = bar.querySelector(".docs-bar-open");
  const drawer = document.querySelector("#docs-drawer");
  expect(open.textContent).toBe("Docs");
  open.focus();
  open.click();
  await expect.poll(() => drawer.hidden).toBe(false);
  expect(open.textContent).toBe("Close");
  // Polled: the drawer rises into place.
  await expect
    .poll(() => drawer.getBoundingClientRect().bottom - bar.getBoundingClientRect().top)
    .toBeLessThanOrEqual(1);
  expect(drawer.querySelector(".docs-row").getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(drawer.querySelector('[aria-pressed="true"]')?.textContent).toBe("Browser");
  drawer.querySelector(".docs-row").click();
  await expect.poll(() => drawer.querySelector(".docs-drawer-back")).toBeTruthy();
  drawer.querySelector(".docs-drawer-back").click();
  await expect.poll(() => drawer.querySelector(".docs-drawer-back")).toBeNull();
  // The bar stays above the scrim, so the same button closes the drawer.
  open.click();
  await expect.poll(() => drawer.hidden).toBe(true);
  await expect.poll(() => document.activeElement).toBe(open);

  const where = bar.querySelector(".docs-bar-where");
  if (!where.disabled) {
    const parts = document.querySelector("#docs-parts");
    where.click();
    await expect.poll(() => parts.hidden).toBe(false);
    await expect
      .poll(() => parts.getBoundingClientRect().bottom - bar.getBoundingClientRect().top)
      .toBeLessThanOrEqual(1);
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
    await expect.poll(() => parts.hidden).toBe(true);
    await expect.poll(() => document.activeElement).toBe(where);
  }

  open.click();
  await expect.poll(() => drawer.hidden).toBe(false);
  const menu = document.querySelector(".dock-menu");
  menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  menu.click();
  const globalMenu = document.querySelector("#menu-sheet");
  await expect.poll(() => globalMenu.hidden).toBe(false);
  expect(drawer.hidden).toBe(true);
  expect(navRow("Docs", "#menu-sheet").closest(".nav-group")).toBe(navRow("Home", "#menu-sheet").closest(".nav-group"));
  expect(globalMenu.querySelector(".guide-nav")).toBeNull();
  document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
  await expect.poll(() => globalMenu.hidden).toBe(true);

  await page.viewport(1000, 844);
  // Desktop keeps the rails: the bar's layer leaves the layout entirely.
  await expect.poll(() => bar.getClientRects().length).toBe(0);
  expect(document.querySelector(".side-nav .docs-rail-back")?.getAttribute("aria-label")).toBe("Back to tools");
  await page.viewport(1280, 900);
});

test("the Menu search bar stays clear of the tiles and the dock above the keyboard", async () => {
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "home" });
  const sheet = await openMenuSheet();
  const { style } = document.documentElement;
  const edges = (selector) => sheet.querySelector(selector).getBoundingClientRect();
  const expectClear = () => {
    expect(edges(".menu-sheet-body").bottom).toBeLessThanOrEqual(edges(".find-palette").top + 0.5);
    expect(edges(".find-box").top).toBeGreaterThan(edges(".find-palette").top);
  };
  expectClear();
  try {
    // An iOS pan leaves an inset smaller than the dock.
    style.setProperty("--keyboard-inset", "20px");
    style.setProperty("--keyboard-view-height", "460px");
    expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight - 20, 0);
    expect(sheet.getBoundingClientRect().height).toBeLessThanOrEqual(460.5);
    expectClear();
  } finally {
    style.removeProperty("--keyboard-inset");
    style.removeProperty("--keyboard-view-height");
  }
});

test("an open Find moves to the Menu Find box when the window narrows past the top bar", async () => {
  await page.viewport(1180, 800);
  mountWebappRoot({ initialView: "home" });
  await expect.poll(() => document.querySelector(".topbar-find")).toBeTruthy();
  document.querySelector(".topbar-find").click();
  await expect.poll(() => document.activeElement?.closest(".topbar-find-wrap")).toBeTruthy();
  try {
    await page.viewport(820, 800);
    await expect.poll(() => document.querySelector(".topbar-find").getAttribute("aria-expanded")).toBe("false");
    await expect.poll(() => document.activeElement?.closest("#menu-sheet .find-box")).toBeTruthy();
    expect(document.getElementById("menu-sheet").hidden).toBe(false);
  } finally {
    await page.viewport(1280, 900);
  }
});

const dropOnPage = async (fileName) => {
  await waitForPageDrops();
  const transfer = new DataTransfer();
  transfer.items.add(new File([new Uint8Array([1, 2, 3, 4])], fileName));
  document.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  document.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  await new Promise((resolve) => globalThis.setTimeout(resolve, 120));
};

/**
 * Keep exactly one Identify form mounted so a page drop has one consumer and one activity-store publisher.
 */
test("only one Identify workflow ever consumes a page drop", async () => {
  await page.viewport(1280, 900);
  mountWebappRoot({ initialView: "identify", settings: getDefaultSettings() });
  await expect.poll(() => document.querySelectorAll("#identify-input-picker").length).toBe(1);

  await dropOnPage("first.gba");
  await expect.poll(() => document.querySelector("#identify-container")?.textContent).toContain("first.gba");

  navRow("PPF undo").click();
  await expect.poll(() => document.querySelector("#panel-ppf-undo")?.hidden).toBe(false);
  // The Identify panel stays mounted behind PPF undo, so the count also proves the
  // hidden instance is the SAME one, not a second form.
  expect(document.querySelectorAll("#identify-input-picker")).toHaveLength(1);

  await dropOnPage("second.ppf");
  // Identify can still be inspecting first.gba here, so wait for it to be named again before judging the drop.
  await expect.poll(() => document.querySelector("#identify-container")?.textContent).toContain("first.gba");
  expect(document.querySelector("#identify-container")?.textContent).not.toContain("second.ppf");
});

test("enabled PPF undo and Identify are named in the nav on desktop and phone", async () => {
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ]) {
    await page.viewport(width, height);
    mountWebappRoot({ initialView: "identify", settings: getDefaultSettings() });
    const scope = width >= 1000 ? ".side-nav" : ".menu-sheet";
    if (width < 1000) await openMenuSheet();
    await expect.poll(() => navRow("PPF undo", scope)).toBeTruthy();
    // Each beta tool has its own route and its own named row in both layouts.
    await expect.poll(() => navRow("Identify", scope)).toBeTruthy();
    navRow("PPF undo", scope).click();
    // Only ONE Identify form can exist. PPF undo links nowhere near it, so a page
    // drop has exactly one consumer and the two cannot fight over the activity key.
    expect(document.querySelectorAll("#identify-input-picker")).toHaveLength(1);
    expect(document.querySelector("#ppf-undo-identify-input-picker")).toBeNull();
    // No beta tool takes a dock slot; Identify, not beta, holds one of the four.
    expect(document.querySelector(`.dock-tab[data-mode="identify"]`)).toBeTruthy();
    expect(document.querySelector(`.dock-tab[data-mode="ppf-undo"]`)).toBeNull();
    expect(getComputedStyle(document.querySelector(".panel-view-toggle")).display).not.toBe("none");
    // Desktop top bar owns Support, Settings, and Offline app; phone Menu carries all of them.
    if (width < 1000) await openMenuSheet();
    const expectedRows =
      width < 1000
        ? ["Docs", "Support the project", "Settings", "Offline app", "Saves & storage", "Logs"]
        : ["Docs", "Saves & storage", "Logs"];
    for (const name of expectedRows) {
      expect(navRow(name, scope)).toBeTruthy();
    }
    if (width < 1000) {
      expect(document.querySelector(".phone-runtime .sub-status")).toBeTruthy();
      // Settings lives in Menu; the dock has no slot of its own for it.
      expect(document.querySelector(".dock-app")).toBeNull();
    }
  }
  await page.viewport(1280, 900);
});

test("WebappRoot reports the configured thread count before the workflow view toggle", async () => {
  mountWebappRoot({ settings: { ...getDefaultSettings(), threads: 1 } });
  await expect
    .poll(() => document.querySelector("#panel-patcher .panel-threads-btn")?.textContent || "")
    .toContain("1 thread");
  expect(document.querySelector(".masthead-threads")).toBeNull();
  const threadButton = document.querySelector("#panel-patcher .panel-threads-btn");
  const viewToggle = document.querySelector("#panel-patcher .panel-view-toggle");
  expect(threadButton.compareDocumentPosition(viewToggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("the workflow heading sheds labels only when they would cover the step title", async () => {
  // The heading is drawn over the first step's title row; its room depends on
  // the locale and the switch state, so fixed breakpoints let labels land on it.
  const clearance = () => {
    const head = document.querySelector("#panel-patcher .workflow-panel-head");
    const title = document.querySelector("#panel-patcher .step > .step-head > .step-title");
    const range = document.createRange();
    range.selectNodeContents(title);
    const marks = [range.getBoundingClientRect(), title.nextElementSibling?.getBoundingClientRect()];
    return head.getBoundingClientRect().left - Math.max(...marks.filter(Boolean).map((rect) => rect.right));
  };
  for (const [language, detailedViewEnabled] of [
    ["de", true],
    ["de", false],
    ["es", true],
  ]) {
    mountWebappRoot({ settings: { ...getDefaultSettings(), detailedViewEnabled, language, threads: 16 } });
    for (const width of [320, 360, 390, 430, 480, 600]) {
      await page.viewport(width, 844);
      await expect.poll(clearance, { timeout: 2000 }).toBeGreaterThanOrEqual(8);
    }
  }
  // English fits both switch words at a common phone width, so it keeps them.
  mountWebappRoot({ settings: { ...getDefaultSettings(), language: "en", threads: 16 } });
  await page.viewport(390, 844);
  await expect.poll(clearance, { timeout: 2000 }).toBeGreaterThanOrEqual(8);
  const toggleLabels = [...document.querySelectorAll("#panel-patcher .panel-view-toggle span")];
  expect(toggleLabels.map((label) => label.textContent)).toEqual(["Simple", "Detailed"]);
  for (const label of toggleLabels) expect(getComputedStyle(label).display).not.toBe("none");
  // A count without its word shows an icon, and stays wide enough to press.
  const threads = document.querySelector("#panel-patcher .panel-threads-btn");
  expect(threads.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
  await page.viewport(1280, 900);
});

test("each view word picks its own view, and pressing the current word changes nothing", async () => {
  await page.viewport(1280, 900);
  const onDetailedViewEnabledChange = vi.fn();
  mountWebappRoot({
    onDetailedViewEnabledChange,
    settings: { ...getDefaultSettings(), detailedViewEnabled: false, language: "en" },
  });
  await expect.poll(() => document.querySelector("#panel-patcher .view-switch")).toBeTruthy();
  const word = (name) =>
    [...document.querySelectorAll("#panel-patcher .view-switch span")].find((span) => span.textContent === name);
  const press = (name) => {
    const rect = word(name).getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    document
      .elementFromPoint(x, y)
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 }));
  };
  // The replaced input takes no room, so the words fill the control edge to edge.
  const control = document.querySelector("#panel-patcher .view-switch").getBoundingClientRect();
  expect(word("Simple").getBoundingClientRect().left - control.left).toBeLessThanOrEqual(3);
  expect(control.right - word("Detailed").getBoundingClientRect().right).toBeLessThanOrEqual(3);
  press("Simple");
  expect(onDetailedViewEnabledChange).not.toHaveBeenCalled();
  press("Detailed");
  expect(onDetailedViewEnabledChange).toHaveBeenCalledExactlyOnceWith(true);
});

test("Reset shows only while the tool holds files", async () => {
  mountWebappRoot();
  await expect.poll(() => document.querySelector("#panel-patcher .step.is-input.is-empty")).toBeTruthy();
  const reset = () => document.querySelector("#panel-patcher .workflow-panel-head .reset-btn");
  expect(getComputedStyle(reset()).display).toBe("none");
  const transfer = new DataTransfer();
  transfer.items.add(selectionPatch("change.ips"));
  const input = document.querySelector("#rom-weaver-input-file-unified");
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect.poll(patchNames).toEqual(["change.ips"]);
  expect(reset().getBoundingClientRect().height).toBeGreaterThan(0);
});

test("the practice link sits in the drop panel, joined to the search below it", async () => {
  for (const [width, height] of [
    [390, 844],
    [1280, 900],
  ]) {
    await page.viewport(width, height);
    mountWebappRoot();
    await expect.poll(() => document.querySelector("#panel-patcher .first-weave-demo")).toBeTruthy();
    const box = (selector) => document.querySelector(`#panel-patcher ${selector}`).getBoundingClientRect();
    const band = box(".first-weave-demo");
    const hero = box(".drop.hero");
    expect(Math.abs(band.top - hero.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(band.left - hero.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(band.right - hero.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(box(".identify-search--hero").top - band.bottom)).toBeLessThanOrEqual(1);
  }
  await page.viewport(1280, 900);
});

test("the hero help links wrap instead of overflowing in a long locale", async () => {
  mountWebappRoot({ settings: { ...getDefaultSettings(), language: "es", threads: 16 } });
  await expect.poll(() => document.querySelector(".simple-hero .hero-help-links .hero-guide")).toBeTruthy();
  for (const width of [320, 360, 390]) {
    await page.viewport(width, 844);
    await expect
      .poll(() => {
        const row = document.querySelector(".simple-hero .hero-help-links");
        const overflow = [...row.children].map(
          (child) => child.getBoundingClientRect().right - row.getBoundingClientRect().right,
        );
        return Math.max(...overflow);
      })
      .toBeLessThanOrEqual(1);
  }
  await page.viewport(1280, 900);
});

test("the wordmark keeps its version while persistent status sits beside navigation", async () => {
  await page.viewport(1280, 900);
  mountWebappRoot({ settings: { ...getDefaultSettings(), threads: 10 } });
  await expect
    .poll(() => document.querySelector(".desktop-runtime .sub-status")?.getAttribute("aria-label") || "")
    .not.toBe("");
  expect(document.querySelector(".masthead-threads")).toBeNull();
  expect(document.querySelector(".brand-copy .build-facts")).toBeTruthy();
  expect(document.querySelector(".brand .sub-status")).toBeNull();
  await expect
    .poll(() => document.querySelector("#panel-patcher .panel-threads-btn")?.textContent || "")
    .toContain("10 threads");

  for (const [width, height] of [
    [1280, 900],
    [1100, 900],
    [320, 844],
    [390, 844],
  ]) {
    await page.viewport(width, height);
    const slot = width >= 1000 ? ".desktop-runtime" : ".phone-runtime";
    const status = document.querySelector(`${slot} .sub-status`);
    expect(status.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(status.querySelector(".sub-status-text")?.textContent?.trim()).not.toBe("");
    const version = document.querySelector(".brand .build-tag .sub-chip");
    expect(version.scrollWidth).toBeLessThanOrEqual(version.clientWidth);
    if (width >= 1000) {
      expect(document.querySelector(".topbar .sub-status")).toBe(status);
      expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        document.querySelector(".side-nav").getBoundingClientRect().top,
      );
    } else {
      expect(document.querySelector(".dock-menu")?.getAttribute("aria-label")).toBe("Menu");
      expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        document.querySelector(".dock-tab").getBoundingClientRect().top,
      );
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      const brand = document.querySelector(".brand").getBoundingClientRect();
      const tools = document.querySelector(".shell-head-tools").getBoundingClientRect();
      expect(brand.right).toBeLessThanOrEqual(tools.left);
      expect(tools.height).toBe(44);
    }
    // The wordmark still leads the block it heads.
    const titleSize = Number.parseFloat(getComputedStyle(document.querySelector(".brand-word")).fontSize);
    const factsSize = Number.parseFloat(getComputedStyle(document.querySelector(".build-facts")).fontSize);
    expect(titleSize).toBeGreaterThan(factsSize * 1.4);
    expect(document.querySelector(".brand-mark").getBoundingClientRect().top).toBeLessThanOrEqual(
      document.querySelector(".brand-word").getBoundingClientRect().top + 2,
    );
  }
  await page.viewport(1280, 900);
});

test("the phone dock lands inside the first phone screen with an empty bench", async () => {
  // The empty hero is sized as `100svh - --hero-chrome`, so every band the page
  // spends outside the hero has to be in that budget. The dock is fixed to the
  // bottom edge, so it is always on screen - what has to hold is that the hero
  // does not grow behind it.
  //
  // Only viewports tall enough to clear the hero's 260px min-height are checked.
  // Below roughly 575px of svh that floor wins over the budget on purpose - a
  // hero sized to the leftover space there would be too small to aim at - and
  // the page is meant to scroll.
  let heroBudgetReduced = false;
  for (const [width, height] of [
    [320, 640],
    [360, 640],
    [390, 844],
    [430, 932],
  ]) {
    await page.viewport(width, height);
    mountWebappRoot();
    await expect.poll(() => document.querySelector(".step.is-input.is-empty .drop.hero")).toBeTruthy();
    const heroBeforeGap = document.querySelector(".step.is-input.is-empty .drop.hero").getBoundingClientRect().height;
    const simulatedPwaGap = document.createElement("style");
    simulatedPwaGap.textContent = ".rw-app { --pwa-top-gap: 4px; }";
    document.head.append(simulatedPwaGap);
    const heroAfterGap = document.querySelector(".step.is-input.is-empty .drop.hero").getBoundingClientRect().height;
    expect(heroAfterGap).toBeLessThanOrEqual(heroBeforeGap);
    heroBudgetReduced ||= heroAfterGap <= heroBeforeGap - 3.9;
    await expect
      .poll(() => document.querySelector(".dock")?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY)
      .toBeLessThanOrEqual(height + 1);
    await expect.poll(() => document.querySelector(".dock")?.getBoundingClientRect().top ?? 0).toBeGreaterThan(0);
    simulatedPwaGap.remove();
  }
  expect(heroBudgetReduced).toBe(true);
  await page.viewport(1280, 900);
});

test("PWA side insets move dock content without shifting the shell", async () => {
  const safeLeft = 18;
  const safeRight = 18;
  const height = 852;
  await page.viewport(393, height);
  mountWebappRoot();
  await expect.poll(() => document.querySelector(".dock")).toBeTruthy();
  const readLayout = () => {
    const masthead = document.querySelector(".shell-head")?.getBoundingClientRect();
    const dock = document.querySelector(".dock")?.getBoundingClientRect();
    const controls = [...document.querySelectorAll(".dock-tab")].filter(
      (control) => getComputedStyle(control).display !== "none",
    );
    return {
      dockBottom: dock?.bottom ?? 0,
      dockTop: dock?.top ?? 0,
      firstControlLeft: controls[0]?.getBoundingClientRect().left ?? 0,
      lastControlRight: controls.at(-1)?.getBoundingClientRect().right ?? 0,
      mastheadTop: masthead?.top ?? 0,
    };
  };
  const before = readLayout();
  const simulatedSafeArea = document.createElement("style");
  simulatedSafeArea.textContent = `.rw-app { --safe-l: ${safeLeft}px; --safe-r: ${safeRight}px; }`;
  document.head.append(simulatedSafeArea);
  try {
    const after = readLayout();
    expect(after.mastheadTop).toBe(before.mastheadTop);
    expect(after.dockTop).toBe(before.dockTop);
    expect(after.dockBottom).toBe(before.dockBottom);
    expect(after.firstControlLeft).toBeGreaterThan(before.firstControlLeft);
    expect(after.lastControlRight).toBeLessThan(before.lastControlRight);
  } finally {
    simulatedSafeArea.remove();
  }
  await page.viewport(1280, 900);
});

test("PWA vertical insets keep the dock clear of the home indicator", async () => {
  const safeTop = 59;
  const safeBottom = 34;
  const topGap = 4;
  const height = 852;
  await page.viewport(393, height);
  mountWebappRoot();
  await expect.poll(() => document.querySelector(".dock")).toBeTruthy();
  const simulatedSafeArea = document.createElement("style");
  simulatedSafeArea.textContent = `.rw-app { --safe-t: ${safeTop}px; --safe-b: ${safeBottom}px; --pwa-top-gap: ${topGap}px; }`;
  document.head.append(simulatedSafeArea);
  try {
    await expect
      .poll(() => document.querySelector(".shell-head")?.getBoundingClientRect().top ?? -1)
      .toBeGreaterThanOrEqual(safeTop + topGap);
    await expect
      .poll(() => document.querySelector(".dock")?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY)
      .toBeLessThanOrEqual(height + 1);
    // the last dock tab sits above the home indicator, not under it
    await expect
      .poll(() => document.querySelector(".dock-tab")?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY)
      .toBeLessThanOrEqual(height - safeBottom + 1);
  } finally {
    simulatedSafeArea.remove();
  }
  await page.viewport(1280, 900);
});

test("the mobile scroll reserve returns once the bench holds a card", async () => {
  // The reserve keeps the last card clear of the phone browser's collapsing
  // bottom toolbar. It is only suppressed while the bench is empty; dropping
  // the suppression on a staged bench would hide the run/download slot again.
  await page.viewport(390, 844);
  mountWebappRoot();
  const workflowBody = await waitForState(() => document.querySelector(".workflow-body"));
  expect(workflowBody).not.toBeNull();
  // The harness mounts the prerender shell with its boot flag still set; clear
  // it before checking the settled, non-empty workflow's scroll reserve.
  document.querySelector("#webapp-root")?.removeAttribute("aria-busy");
  expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("0px");

  document.querySelector(".step.is-input.is-empty").classList.remove("is-empty");
  expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("96px");
  await page.viewport(1280, 900);
});

test("a settled landing panel keeps the mobile scroll reserve once the bench holds a card", async () => {
  // Hydration marks the prerendered landing panel settled for good, so only its
  // entry animation may stay off; the reserve must still return.
  await page.viewport(390, 844);
  try {
    mountWebappRoot({ initialView: "creator" });
    const emptyStep = await waitForState(() => document.querySelector("#panel-creator .step.is-input.is-empty"));
    expect(emptyStep).not.toBeNull();
    const workflowBody = document.querySelector("#panel-creator .workflow-body");
    const root = document.querySelector("#webapp-root");
    root.dataset.shellSettled = "true";
    document.querySelector("#panel-creator").setAttribute("data-shell-panel", "");
    root.removeAttribute("aria-busy");
    expect(getComputedStyle(workflowBody).animationName).toBe("none");

    emptyStep.classList.remove("is-empty");
    expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("96px");
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a settled Apply bench keeps no mobile scroll reserve until it holds a card", async () => {
  // The settled shell never clears, so the empty-bench padding fallback must
  // release once a card is staged or the card sits under the browser toolbar.
  await page.viewport(390, 844);
  try {
    mountWebappRoot({ initialView: "patcher" });
    const emptyStep = await waitForState(() => document.querySelector("#panel-patcher .step.is-input.is-empty"));
    expect(emptyStep).not.toBeNull();
    const workflowBody = document.querySelector("#panel-patcher .workflow-body");
    const root = document.querySelector("#webapp-root");
    root.dataset.shellSettled = "true";
    root.removeAttribute("aria-busy");
    expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("0px");

    emptyStep.classList.remove("is-empty");
    expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("96px");

    // Desktop has no mobile reserve rule, so the empty bench's 0px comes from
    // the settled fallback alone, and a staged bench gets the normal padding.
    await page.viewport(1280, 900);
    emptyStep.classList.add("is-empty");
    expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("0px");
    emptyStep.classList.remove("is-empty");
    expect(getComputedStyle(workflowBody).paddingBlockEnd).toBe("28px");
  } finally {
    await page.viewport(1280, 900);
  }
});

test.each([
  ["patcher", "/apply-rom-patches?guide=apply", "/docs/apply-rom-patches"],
  ["creator", "/create-rom-patch?guide=create", "/docs/create-rom-patches"],
  ["weave", "/weave-rom-patches?guide=weave", "/docs/create-bundles"],
])("the %s sample link carries its own guide and the download", async (initialView, guideHref, docsPath) => {
  await page.viewport(1024, 900);
  mountWebappRoot({ initialView });

  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  const chip = document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip");
  // Measure the settled layout: mid panel-in, the body's sub-pixel translate
  // rounds the chip's box to 43.9999px.
  await Promise.allSettled(
    document
      .querySelector(".workflow-body")
      .getAnimations()
      .map((animation) => animation.finished),
  );
  const chipBox = chip.getBoundingClientRect();
  expect(chipBox.height).toBeGreaterThanOrEqual(44);
  expect(chipBox.height).toBeLessThanOrEqual(48);
  const hero = document.querySelector(".drop.hero").getBoundingClientRect();
  expect(chipBox.top).toBeGreaterThanOrEqual(hero.bottom);
  // Closed popover is not mounted at all - it must stay out of the prerendered shell.
  expect(document.querySelector(".sample-tutorial-start-pop")).toBeNull();

  chip.click();
  const secondaryHrefs = {
    patcher: "/apply-rom-patches?guide=apply-cheats",
    creator: "/create-rom-patch?guide=create-cheats",
  };
  const secondaryHref = secondaryHrefs[initialView] || null;
  await expect
    .poll(() => document.querySelectorAll(".sample-tutorial-start-action").length)
    .toBe(secondaryHref ? (initialView === "patcher" ? 6 : 5) : 4);
  expect(document.querySelector(".sample-tutorial-start-instant")?.getAttribute("href") ?? null).toBe(
    initialView === "patcher" ? "/apply-rom-patches?guide=apply-sample" : null,
  );
  expect(document.querySelector(".sample-tutorial-start-primary")?.getAttribute("href")).toBe(guideHref);
  expect(document.querySelector(".sample-tutorial-start-secondary")?.getAttribute("href") ?? null).toBe(secondaryHref);
  expect(document.querySelector(".sample-tutorial-start-guide")?.pathname).toBe(docsPath);
  expect(document.querySelector(".hero-guide")?.pathname).toBe(docsPath);
  expect(document.querySelector(".sample-tutorial-start-download").hasAttribute("download")).toBe(true);
  expect(document.querySelector(".sample-tutorial-start-dismiss")).toBeTruthy();
  const pop = document.querySelector(".sample-tutorial-start-pop").getBoundingClientRect();
  expect(pop.right).toBeLessThanOrEqual(document.documentElement.clientWidth);
  expect(pop.top).toBeGreaterThanOrEqual(0);

  await page.viewport(360, 740);
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start-pop").getBoundingClientRect().right)
    .toBeLessThanOrEqual(document.documentElement.clientWidth);
  expect(document.querySelector(".sample-tutorial-start-pop").getBoundingClientRect().left).toBeGreaterThanOrEqual(0);

  // Dismissal hides the beacon in place.
  document.querySelector(".sample-tutorial-start-dismiss").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip")).toBeNull();

  // The persisted form of the same choice: onboardingEnabled=false renders no beacon.
  mountWebappRoot({ initialView, settings: { ...getDefaultSettings(), onboardingEnabled: false } });
  await expect.poll(() => document.querySelector(".drop.hero")).toBeTruthy();
  expect(document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip")).toBeNull();
});

test("guided Apply scrolls its first card clear of the dock on a phone", async () => {
  // The phone drop zone is taller than the screen, and the first card hangs
  // below it rather than covering its Add files button.
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "patcher" });
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start-primary")).toBeInstanceOf(HTMLAnchorElement);
  document.querySelector(".sample-tutorial-start-primary").click();

  await expect
    .poll(() => document.querySelector('.sample-tutorial-dialog[data-step="1"]')?.dataset.anchored)
    .toBe("true");
  const guide = document.querySelector(".sample-tutorial-dialog");
  const dock = document.querySelector(".rw-app .dock-pad").getBoundingClientRect();
  expect(dock.height).toBeGreaterThan(0);
  await expect.poll(() => guide.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - dock.height);
  expect(guide.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  await page.viewport(1280, 900);
});

test("guided Apply scrolls its first card back on screen when More opens the rest on a phone", async () => {
  // The hanging card grows down from its row, so without a fresh reveal Less
  // and Continue would end up below the dock.
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "patcher" });
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start-primary")).toBeInstanceOf(HTMLAnchorElement);
  document.querySelector(".sample-tutorial-start-primary").click();

  await expect
    .poll(() => document.querySelector('.sample-tutorial-dialog[data-step="1"]')?.dataset.anchored)
    .toBe("true");
  const guide = document.querySelector(".sample-tutorial-dialog");
  const dock = document.querySelector(".rw-app .dock-pad").getBoundingClientRect();
  await expect.poll(() => guide.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - dock.height);
  const folded = guide.getBoundingClientRect().height;

  // Scrolling first retires the row's re-reveals; More still earns one.
  window.dispatchEvent(new WheelEvent("wheel"));
  guide.querySelector(".sample-tutorial-more").click();
  await expect.poll(() => guide.getBoundingClientRect().height).toBeGreaterThan(folded);
  await expect
    .poll(() => guide.getBoundingClientRect().bottom, { timeout: 3000 })
    .toBeLessThanOrEqual(window.innerHeight - dock.height);
  expect(guide.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  await page.viewport(1280, 900);
});

test("guided Apply scrolls its first card clear of the dock again when the first reveal scroll is cut short", async () => {
  // The browser can drop a smooth scroll and still send scrollend, with the page
  // where it started. That MUST NOT count as the reveal landing.
  await page.viewport(390, 844);
  const scrollBy = vi.spyOn(window, "scrollBy").mockImplementationOnce(() => {
    window.setTimeout(() => window.dispatchEvent(new Event("scrollend")), 5);
  });
  mountWebappRoot({ initialView: "patcher" });
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start-primary")).toBeInstanceOf(HTMLAnchorElement);
  window.scrollTo({ behavior: "instant", top: 0 });
  document.querySelector(".sample-tutorial-start-primary").click();

  await expect
    .poll(() => document.querySelector('.sample-tutorial-dialog[data-step="1"]')?.dataset.anchored)
    .toBe("true");
  const guide = document.querySelector(".sample-tutorial-dialog");
  const dock = document.querySelector(".rw-app .dock-pad").getBoundingClientRect();
  await expect.poll(() => guide.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - dock.height);
  expect(scrollBy.mock.calls.length).toBeGreaterThan(1);
  scrollBy.mockRestore();
  await page.viewport(1280, 900);
});

test("guided Apply scrolls its card clear of the dock again when the More reveal scroll is cut short", async () => {
  // Scrolling first spends the row's re-reveals, so More's reveal has no budget
  // left to retry with.
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "patcher" });
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start-primary")).toBeInstanceOf(HTMLAnchorElement);
  document.querySelector(".sample-tutorial-start-primary").click();

  await expect
    .poll(() => document.querySelector('.sample-tutorial-dialog[data-step="1"]')?.dataset.anchored)
    .toBe("true");
  const guide = document.querySelector(".sample-tutorial-dialog");
  const dock = document.querySelector(".rw-app .dock-pad").getBoundingClientRect();
  await expect.poll(() => guide.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - dock.height);
  const folded = guide.getBoundingClientRect().height;

  const scrollBy = vi.spyOn(window, "scrollBy").mockImplementationOnce(() => {
    window.setTimeout(() => window.dispatchEvent(new Event("scrollend")), 5);
  });
  window.dispatchEvent(new WheelEvent("wheel"));
  guide.querySelector(".sample-tutorial-more").click();
  await expect.poll(() => guide.getBoundingClientRect().height).toBeGreaterThan(folded);
  await expect
    .poll(() => guide.getBoundingClientRect().bottom, { timeout: 3000 })
    .toBeLessThanOrEqual(window.innerHeight - dock.height);
  expect(scrollBy.mock.calls.length).toBeGreaterThan(1);
  scrollBy.mockRestore();
  await page.viewport(1280, 900);
});

test("guided Apply opens no drawers on desktop and keeps its last row and Apply button on screen", async () => {
  // The step before ends at the page bottom. A reveal measured from that row,
  // still in state while the new one connects, scrolled the page back up and
  // left the Apply button below the screen. Opened drawers - the optional
  // download jobs on the last step - used to hide that by stretching the row.
  await page.viewport(1280, 900);
  mountWebappRoot({ initialView: "patcher" });
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start-primary")).toBeInstanceOf(HTMLAnchorElement);
  document.querySelector(".sample-tutorial-start-primary").click();
  await expect.poll(() => document.querySelector('.sample-tutorial-dialog[data-step="1"]')).toBeTruthy();
  const guide = document.querySelector(".sample-tutorial-dialog");
  for (const step of ["2", "3", "4", "5"]) {
    await expect.poll(() => guide.dataset.moving).toBeUndefined();
    guide.querySelector(".sample-tutorial-next").click();
    await expect.poll(() => guide.dataset.step, { timeout: 15000 }).toBe(step);
    // The step number renders before the step's row connects, so the last
    // step's row can still be the target here; wait for the card to land on
    // the new one.
    await expect.poll(() => guide.dataset.moving).toBeUndefined();
    await expect.poll(() => document.querySelector(".sample-tutorial-target")).toBeTruthy();
    // Identify is the other way in, so it frames its search before any files.
    expect(document.querySelector(".sample-tutorial-target").matches(".identify-search")).toBe(step === "2");
    // The ROM's Checks opens by itself when the practice weave supplies them.
    const opened = [...document.querySelectorAll(".sample-tutorial-target .cks > .cks-head")].filter(
      (head) =>
        head.getAttribute("aria-expanded") === "true" &&
        !(head.closest("#rom-weaver-row-file-rom") && head.textContent.startsWith("Checks")),
    );
    expect(opened.map((head) => head.textContent)).toEqual([]);
  }
  await expect.poll(() => document.querySelector("[data-guide-cta]")).toBeTruthy();
  // Long enough for a smooth reveal to land either way.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(document.querySelector("[data-guide-cta]").getBoundingClientRect().bottom).toBeLessThanOrEqual(
    window.innerHeight,
  );
  expect(document.querySelector(".sample-tutorial-ring").getBoundingClientRect().bottom).toBeLessThanOrEqual(
    window.innerHeight,
  );
});

test("guided Apply opens no drawers on a phone and shows Identify on its search before any files", async () => {
  // A phone card folds to its Try it, so no two steps may fold to the same
  // line; Identify frames the search it explains, which only the empty bench
  // shows; and an opened drawer - the optional weave job on the last step -
  // would stretch its row past the screen.
  await page.viewport(390, 844);
  mountWebappRoot({ initialView: "patcher" });
  await expect
    .poll(() => document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip"))
    .toBeInstanceOf(HTMLButtonElement);
  document.querySelector(".sample-tutorial-start .sample-tutorial-start-chip").click();
  await expect.poll(() => document.querySelector(".sample-tutorial-start-primary")).toBeInstanceOf(HTMLAnchorElement);
  document.querySelector(".sample-tutorial-start-primary").click();
  await expect.poll(() => document.querySelector('.sample-tutorial-dialog[data-step="1"]')).toBeTruthy();
  const guide = document.querySelector(".sample-tutorial-dialog");
  await expect.poll(() => guide.dataset.moving).toBeUndefined();
  const tryIts = [];
  for (const step of ["2", "3", "4", "5"]) {
    guide.querySelector(".sample-tutorial-next").click();
    await expect.poll(() => guide.dataset.step, { timeout: 15000 }).toBe(step);
    // Continue ignores presses until the card has landed.
    await expect.poll(() => guide.dataset.moving).toBeUndefined();
    await expect.poll(() => document.querySelector(".sample-tutorial-target")).toBeTruthy();
    tryIts.push(guide.querySelector(".sample-tutorial-try")?.textContent);
    expect(document.querySelector(".sample-tutorial-target").matches(".identify-search")).toBe(step === "2");
    expect(guide.querySelector(".sample-tutorial-compare") !== null).toBe(step === "3");
    // The ROM's Checks opens by itself when the practice weave supplies them.
    const opened = [...document.querySelectorAll(".sample-tutorial-target .cks > .cks-head")].filter(
      (head) =>
        head.getAttribute("aria-expanded") === "true" &&
        !(head.closest("#rom-weaver-row-file-rom") && head.textContent.startsWith("Checks")),
    );
    expect(opened.map((head) => head.textContent)).toEqual([]);
  }
  expect(new Set(tryIts).size).toBe(4);
  expect(document.querySelector("#rom-weaver-weave-job .cks-head")?.getAttribute("aria-expanded")).toBe("false");
  await page.viewport(1280, 900);
});

test("WebappRoot resolves an auto thread count the same way the Threads setting does", async () => {
  const hardwareConcurrency = Object.getOwnPropertyDescriptor(Navigator.prototype, "hardwareConcurrency");
  Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, value: 2 });
  try {
    const expected = getDefaultBrowserThreadCount();
    expect(expected).not.toBe(2);
    mountWebappRoot({ settings: { ...getDefaultSettings(), threads: "auto" } });
    await expect
      .poll(() => document.querySelector("#panel-patcher .panel-threads-btn")?.textContent || "")
      .toContain(`${expected} threads`);
  } finally {
    Reflect.deleteProperty(navigator, "hardwareConcurrency");
    if (hardwareConcurrency) Object.defineProperty(Navigator.prototype, "hardwareConcurrency", hardwareConcurrency);
  }
});

test("WebappRoot names diagnostics in the nav - the settings console owns them", async () => {
  // Saves & storage and Logs are sidebar rows and Offline app sits in the top bar;
  // the console they open is still the one place the detail lives.
  mountWebappRoot();
  await expect.poll(() => navRow("Logs")).toBeTruthy();
  expect(document.querySelector(".desktop-runtime .sub-status")).toBeTruthy();
  expect(navRow("Saves & storage")).toBeTruthy();
  await expect.element(page.getByRole("button", { name: "Copy console logs" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Mobile dev tools" })).not.toBeInTheDocument();
});

test("navigation Offline app keeps a plain label and opens the current offline view", async () => {
  await page.viewport(390, 844);
  mountWebappRoot({ updateReady: true });
  await openMenuSheet();
  await expect.poll(() => navRow("Offline app", ".menu-sheet")).toBeTruthy();
  expect(navRow("Offline app", ".menu-sheet").querySelector(".nav-row-label").textContent).toBe("Offline app");
  expect(navRow("Offline app", ".menu-sheet").querySelector(".nav-row-state")).toBeNull();
  navRow("Offline app", ".menu-sheet").click();
  await expect
    .poll(() => document.querySelector(".log-dlg[open] #logpanel-offline .offline-group > [data-current]"))
    .toBeTruthy();
  expect(
    document.querySelector(".log-dlg #logpanel-offline .offline-group > [data-current] .sw-legend-label")?.textContent,
  ).toContain("Update available");
  await page.viewport(1280, 900);
});

test("workflow help stays outside unrelated Settings across scroll and resize", async () => {
  await page.viewport(1280, 700);
  try {
    mountWebappRoot();
    const workflowTrigger = page.getByRole("button", { name: "How files are opened", exact: true });
    await workflowTrigger.click();
    await expect.element(workflowTrigger).toHaveAttribute("aria-expanded", "true");
    const workflowPanelId = workflowTrigger.element().getAttribute("aria-controls");
    const app = workflowTrigger.element().closest(".rw-app");
    expect(document.getElementById(workflowPanelId).parentElement).toBe(app);

    await page.elementLocator(document.querySelector(".topbar-tools .settings-tool")).click();
    await expect.poll(() => document.querySelector(".log-dlg:modal .settings-body")).toBeTruthy();
    const dialog = document.querySelector(".log-dlg:modal");
    const body = dialog.querySelector(".settings-body");
    await expect.element(page.elementLocator(body)).toBeVisible();
    // A replaced hover transition rejects `finished`, which would fail `Promise.all`.
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
    await expect.poll(() => body.scrollHeight - body.clientHeight).toBeGreaterThanOrEqual(120);
    body.scrollTop = 120;
    await expect.poll(() => body.scrollTop).toBe(120);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await expect.poll(() => document.getElementById(workflowPanelId).parentElement).toBe(app);
    expect(dialog.contains(workflowTrigger.element())).toBe(false);
    expect(dialog.contains(document.getElementById(workflowPanelId))).toBe(false);

    await page.viewport(1000, 900);
    await expect.poll(() => document.getElementById(workflowPanelId).parentElement).toBe(app);
    const settingsTrigger = page.getByRole("button", { name: "About File size units", exact: true });
    await settingsTrigger.click();
    await expect.element(settingsTrigger).toHaveAttribute("aria-expanded", "true");
    const settingsPanelId = settingsTrigger.element().getAttribute("aria-controls");
    expect(document.getElementById(settingsPanelId).closest("dialog:modal")).toBe(dialog);
    await page.elementLocator(document.getElementById(settingsPanelId)).click();
    expect(document.querySelector(".log-dlg:modal")).toBe(dialog);
    await settingsTrigger.click();
    expect(document.getElementById(settingsPanelId)).toBeNull();
    await page.elementLocator(dialog.querySelector(".dlg-x")).click();
    await expect.poll(() => document.querySelector(".log-dlg")).toBeNull();
    await expect.element(workflowTrigger).toHaveAttribute("aria-expanded", "true");
    await workflowTrigger.click();
    expect(document.getElementById(workflowPanelId)).toBeNull();
    await workflowTrigger.click();
    expect(document.getElementById(workflowPanelId).parentElement).toBe(app);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("Settings help above the phone dock remains readable and interactive", async () => {
  await page.viewport(320, 800);
  try {
    mountWebappRoot();
    await openMenuSheet();
    navRow("Settings", ".menu-sheet").click();
    await expect.poll(() => document.querySelector(".log-dlg[open] .settings-body")).toBeTruthy();
    const dialog = document.querySelector(".log-dlg[open]");
    const body = dialog.querySelector(".settings-body");
    const dock = dialog.querySelector(".dock");
    const trigger = page.getByRole("button", { name: "About Download after patching", exact: true });
    await expect.element(trigger).toBeVisible();
    trigger.element().scrollIntoView({ block: "center" });
    const triggerDockGapPx = 20;
    const triggerBottom = dock.getBoundingClientRect().top - triggerDockGapPx;
    body.scrollTop += trigger.element().getBoundingClientRect().bottom - triggerBottom;
    await expect.poll(() => Math.abs(trigger.element().getBoundingClientRect().bottom - triggerBottom)).toBeLessThan(1);
    trigger.element().click();
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(trigger.element().getAttribute("aria-controls"));
    await expect.element(page.elementLocator(panel)).toBeVisible();
    // A replaced hover transition rejects `finished`, which would fail `Promise.all`.
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
    expect(panel.getBoundingClientRect().bottom).toBeGreaterThan(dock.getBoundingClientRect().top);
    await expect
      .poll(() => {
        const rect = panel.getBoundingClientRect();
        return [0.1, 0.5, 0.9].every((fraction) =>
          panel.contains(document.elementFromPoint(rect.left + rect.width * fraction, rect.top + rect.height / 2)),
        );
      })
      .toBe(true);
    const checked = [...dialog.querySelectorAll('input[type="checkbox"]')].map((input) => input.checked);
    await page.elementLocator(panel).click();
    expect(document.querySelector(".log-dlg[open]")).toBe(dialog);
    expect([...dialog.querySelectorAll('input[type="checkbox"]')].map((input) => input.checked)).toEqual(checked);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("the phone console opens one section from Menu, with the dock at its foot reading Close", async () => {
  const height = 844;
  await page.viewport(393, height);
  mountWebappRoot();

  // Menu's Settings row opens the console on that section alone.
  let sheet = await openMenuSheet();
  navRow("Settings", ".menu-sheet").click();
  await expect.poll(() => document.querySelector(".log-dlg[open] .console-pane")).toBeTruthy();
  expect(getComputedStyle(document.querySelector(".log-dlg .console-nav")).display).toBe("none");
  expect(document.querySelector("#console-pane-title")?.textContent).toBe("Settings");

  // The dock again, its Menu slot reading Close in the bottom-right corner.
  const dock = document.querySelector(".log-dlg .dock");
  const slots = [...dock.querySelectorAll(".dock-tab")];
  expect(slots.map((slot) => slot.textContent)).toEqual(["Apply", "Create", "Identify", "Emulator", "Close"]);
  const close = dock.querySelector(".dock-menu");
  expect(close.getAttribute("aria-expanded")).toBe("true");
  expect(close.getBoundingClientRect().right).toBeGreaterThan(window.innerWidth - 90);
  expect(new Set(slots.map((slot) => Math.round(slot.getBoundingClientRect().top))).size).toBe(1);
  expect(dock.getBoundingClientRect().bottom).toBeGreaterThan(height - 100);

  // Close shuts the console, not just back to Menu.
  close.click();
  await expect.poll(() => document.querySelector(".log-dlg")).toBeNull();
  expect(document.querySelector(".menu-sheet").hidden).toBe(true);

  // Storage shows the saves; the raw OPFS listing waits for Advanced.
  sheet = await openMenuSheet();
  navRow("Saves & storage", ".menu-sheet").click();
  await expect.poll(() => document.querySelector("#logpanel-storage .emulator-saves-panel")).toBeTruthy();
  expect(document.querySelector("#logpanel-storage .opfs-inspector")).toBeNull();
  document.querySelector("#console-advanced-phone").click();
  await expect.poll(() => document.querySelector("#logpanel-storage .opfs-inspector")).toBeTruthy();
  expect(document.querySelector("#storage-opfs-title")?.textContent).toBe("OPFS");
  const refreshBounds = document.querySelector(".log-dlg .log-refresh").getBoundingClientRect();
  expect(refreshBounds.width).toBe(44);
  expect(refreshBounds.height).toBe(44);
  document.querySelector("#console-advanced-phone").click();

  document.querySelector(".log-dlg .dock-menu").click();
  await expect.poll(() => document.querySelector(".log-dlg")).toBeNull();
  expect(sheet.hidden).toBe(true);
  await page.viewport(1280, 900);
});

// 860 is the widest phone layout and 861 the narrowest desktop one, so both sides of that switch run;
// the last two are landscape phones, where even the empty storage tab barely fits.
for (const [width, height] of [
  [860, 520],
  [861, 520],
  [800, 300],
  [667, 290],
]) {
  test(`the OPFS filter, Refresh, Copy and Download controls stay clickable in a ${width}x${height} console`, async () => {
    await page.viewport(width, height);
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#console-storage`);
      mountWebappRoot();
      await expect.poll(() => document.querySelector(".log-dlg[open] .console-pane")).toBeTruthy();
      const advancedSwitch = () =>
        [...document.querySelectorAll(".log-dlg .console-advanced")].find(
          (button) => button.getClientRects().length > 0,
        );
      await expect.poll(advancedSwitch).toBeTruthy();
      if (advancedSwitch().getAttribute("aria-checked") !== "true") advancedSwitch().click();
      await expect.poll(() => document.querySelector("#logpanel-storage .opfs-inspector")).toBeTruthy();
      // A frame still sliding in has no settled centre to hit.
      // A replaced hover transition rejects `finished`, which would fail `Promise.all`.
      await Promise.allSettled(
        document
          .querySelector(".log-dlg")
          .getAnimations({ subtree: true })
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished),
      );

      const dialog = document.querySelector(".log-dlg");
      const actions = [...dialog.querySelectorAll(".log-actions")].find((row) => row.getClientRects().length > 0);
      const buttons = {
        Filter: dialog.querySelector(".log-filter"),
        Refresh: dialog.querySelector(".log-refresh"),
        Copy: actions.querySelectorAll("button")[0],
        Download: actions.querySelectorAll("button")[1],
      };
      for (const [name, button] of Object.entries(buttons)) {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        expect(button.contains(hit), `${name} is hit by ${hit?.getAttribute("class")}`).toBe(true);
      }
    } finally {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      await page.viewport(1280, 900);
    }
  });
}

test("a phone console swipe closes past a quarter of the width and springs back after a hold", async () => {
  await page.viewport(393, 844);
  mountWebappRoot();
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const openConsole = async () => {
    await openMenuSheet();
    navRow("Settings", ".menu-sheet").click();
    await expect.poll(() => document.querySelector(".log-dlg[open] .console-edge")).toBeTruthy();
    // The page MUST finish sliding in, or the swipe starts from a moving frame.
    await pause(400);
  };
  const swipe = async (points, holdMs) => {
    // The left edge starts the swipe back.
    const edge = document.querySelector(".log-dlg .console-edge");
    const { top, height } = edge.getBoundingClientRect();
    const send = (type, clientX) =>
      edge.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          cancelable: true,
          clientX,
          clientY: top + height / 2,
          isPrimary: true,
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
    send("pointerdown", points[0]);
    for (const x of points.slice(1)) {
      await pause(30);
      send("pointermove", x);
    }
    await pause(holdMs);
    send("pointerup", points.at(-1));
  };

  await openConsole();
  // A quick 80px (about 20%) drag that stops before release is no flick.
  await swipe([40, 80, 120], 200);
  await pause(400);
  expect(document.querySelector(".log-dlg[open]")).toBeTruthy();

  // A slow drag past a quarter of the width (about 28%) closes.
  await swipe([40, 60, 80, 100, 120, 140, 150], 200);
  await expect.poll(() => document.querySelector(".log-dlg")).toBeNull();
  await page.viewport(1280, 900);
});

test("a phone console Close that opens the discard prompt keeps the page in place", async () => {
  await page.viewport(393, 844);
  const settings = getDefaultSettings();
  const onCloseSettings = vi.fn();
  mountWebappRoot({
    onCloseSettings,
    settings,
    stateOverrides: {
      draftSettings: { ...settings, keepTestedRomsEnabled: !settings.keepTestedRomsEnabled },
      settingsDialogOpen: true,
    },
  });
  await openMenuSheet();
  navRow("Settings", ".menu-sheet").click();
  await expect.poll(() => document.querySelector(".log-dlg[open] .dock-menu")).toBeTruthy();
  const frame = document.querySelector(".log-dlg .dlg-frame");

  document.querySelector(".log-dlg .dock-menu").click();
  expect(onCloseSettings).toHaveBeenCalledTimes(1);
  expect(frame.style.transform).toBe("");
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(document.querySelector(".log-dlg[open]")).toBeTruthy();
  await page.viewport(1280, 900);
});

test("Support and its Find result open the support dialog with three new-tab links", async () => {
  await page.viewport(1280, 900);
  mountWebappRoot();
  await expect.poll(() => document.querySelector(".topbar-tools .tool-support")).toBeTruthy();

  const supportLinks = async () => {
    const dialog = page.getByRole("dialog", { name: "Support rom-weaver" });
    await expect.element(dialog).toBeInTheDocument();
    return [...dialog.element().querySelectorAll("a")].map((link) => [link.href, link.target]);
  };
  const closeDialog = async () => {
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector(".support-modal")).toBeNull();
  };
  const expected = [
    ["https://ko-fi.com/brandonocasey", "_blank"],
    ["https://github.com/sponsors/brandonocasey", "_blank"],
    ["https://github.com/rom-weaver/rom-weaver/", "_blank"],
  ];

  const location = window.location.href;
  document.querySelector(".topbar-tools .tool-support").click();
  expect(await supportLinks()).toEqual(expected);
  expect(window.location.href).toBe(location);
  await closeDialog();

  await userEvent.keyboard("/");
  await expect.poll(() => document.activeElement?.classList.contains("find-input")).toBe(true);
  await userEvent.keyboard("support");
  const supportResult = () =>
    [...document.querySelectorAll(".find-results [role=option]")].find((option) =>
      option.textContent.includes("Support the project"),
    );
  await expect.poll(supportResult).toBeTruthy();
  supportResult().click();
  expect(await supportLinks()).toEqual(expected);
  await closeDialog();
});

test("the phone header carries the desktop tools", async () => {
  await page.viewport(390, 844);
  mountWebappRoot();

  await expect.poll(() => document.querySelector(".shell-head-tools")).toBeTruthy();
  // The footer is gone.
  expect(document.querySelector(".site-footer")).toBeNull();
  const tiles = [...document.querySelectorAll(".shell-head-tools .tool")];
  expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual([
    "View source on GitHub",
    "Support the project",
    document.querySelector(".desktop-runtime .sub-status").getAttribute("aria-label"),
    "Theme: Match system",
    "Accent: Madder",
    "Settings",
  ]);
  for (const tile of tiles) expect(getComputedStyle(tile).display).not.toBe("none");
  for (const [label, href] of [
    ["View source on GitHub", "https://github.com/rom-weaver/rom-weaver/"],
    ["Support the project", "/docs/support"],
  ]) {
    expect(tiles.find((tile) => tile.getAttribute("aria-label") === label).getAttribute("href")).toBe(href);
  }

  await page.viewport(1280, 900);
});

test("the phone Menu carries every destination, the project links, and the appearance tools", async () => {
  await page.viewport(390, 844);
  mountWebappRoot();
  await expect.poll(() => document.querySelector(".shell-head-tools")).toBeTruthy();

  await openMenuSheet();
  for (const name of [
    "Home",
    "Docs",
    "GitHub",
    "Support the project",
    "Settings",
    "Offline app",
    "Saves & storage",
    "Logs",
  ]) {
    expect(navRow(name, ".menu-sheet")).toBeTruthy();
  }
  for (const name of ["Theme", "Accent"]) expect(navRow(name, ".menu-sheet")).toBeTruthy();
  expect(document.querySelector(".phone-runtime .sub-status-text").textContent).toBe(
    document.querySelector(".desktop-runtime .sub-status-text").textContent,
  );
  expect(document.querySelector(".menu-sheet .sub-status")).toBeNull();
  expect(navRow("GitHub", ".menu-sheet").getAttribute("href")).toBe("https://github.com/rom-weaver/rom-weaver/");
  expect(navRow("Support the project", ".menu-sheet").getAttribute("href")).toBe("/docs/support");
  // Support is neutral at rest like every other inactive row, so the active route leads.
  const support = navRow("Support the project", ".menu-sheet");
  const neutral = getComputedStyle(navRow("Docs", ".menu-sheet")).color;
  expect(getComputedStyle(support).color).toBe(neutral);
  expect(getComputedStyle(support.querySelector("svg")).color).toBe(neutral);
  for (const row of document.querySelectorAll(".menu-sheet .nav-row")) {
    if (row.hasAttribute("aria-current")) continue;
    expect(getComputedStyle(row).color).toBe(neutral);
  }

  document.querySelector(".menu-sheet .accent-tool").click();
  await expect.element(page.getByRole("radiogroup", { name: "Accent" })).toBeInTheDocument();

  const buildTag = document.querySelector(".build-tag");
  expect(buildTag?.textContent).toMatch(/v\d/);
  const badge = buildTag?.querySelector(".channel-badge");
  if (badge) {
    expect(getComputedStyle(badge).display).not.toBe("none");
    expect(badge.textContent).toMatch(/v\d/);
  }
  const previewVersion = buildTag?.querySelector(".tag-extra");
  if (previewVersion) expect(getComputedStyle(previewVersion).display).not.toBe("none");

  await page.viewport(1280, 900);
});

test("the Menu sheet stays on screen and scrolls on a short screen", async () => {
  // Five tiles across fit every row at 320x480, so the overflow case needs a shorter screen.
  await page.viewport(320, 400);
  mountWebappRoot({ settings: getDefaultSettings() });

  const sheet = await openMenuSheet();
  expect(sheet.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(sheet.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
  // The sheet overlaps the dock edge, and its body is what scrolls.
  const dock = document.querySelector(".dock").getBoundingClientRect();
  expect(sheet.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(dock.top);
  expect(getComputedStyle(document.documentElement).overflow).toBe("hidden");
  const body = sheet.querySelector(".menu-sheet-body");
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  expect(navRow("PPF undo", ".menu-sheet")).toBeTruthy();
  const bodyTop = body.getBoundingClientRect().top;
  body.scrollTop = 150;
  expect(body.getBoundingClientRect().top).toBe(bodyTop);
  expect(document.querySelector(".phone-runtime .sub-status-text")?.textContent?.trim()).not.toBe("");
  expect(sheet.querySelector(".find-palette.is-embedded")).toBeTruthy();

  navRow("Settings", ".menu-sheet").click();
  await expect.element(page.getByRole("dialog")).toBeInTheDocument();
  await page.viewport(1280, 900);
});

test("Theme and Accent float above the phone menu without moving its rows", async () => {
  // Desktop keeps Theme and Accent in the top bar; the phone menu sheet carries them as rows.
  for (const [width, height] of [[390, 844]]) {
    await page.viewport(width, height);
    mountWebappRoot();
    const scope = ".menu-sheet";
    await openMenuSheet();
    await expect.poll(() => document.querySelector(`${scope} .nav-group`)).toBeTruthy();
    const nav = document.querySelector(scope);
    const project = navRow("Home", scope).closest(".nav-group");
    const projectTop = project.offsetTop;
    const navHeight = nav.scrollHeight;

    for (const name of ["Theme", "Accent"]) {
      navRow(name, scope).click();
      await expect.poll(() => nav.querySelector(".nav-tool-pop:popover-open")).toBeTruthy();
      const panel = nav.querySelector(".nav-tool-pop:popover-open");
      const bounds = panel.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(width);
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeLessThanOrEqual(height);
      expect(project.offsetTop).toBe(projectTop);
      expect(nav.scrollHeight).toBe(navHeight);
      navRow(name, scope).click();
    }
  }
  await page.viewport(1280, 900);
});

// The sheet's bottom and the dock's top come from separate layout boxes, so the browser can
// snap them to adjacent device pixels: a 1px gap or overlap is rounding, not a lift.
const expectSheetOnDock = (sheet, dock) =>
  expect(Math.abs(sheet.getBoundingClientRect().bottom - dock.getBoundingClientRect().top)).toBeLessThanOrEqual(1);

test("the Tools sheet uses its content height and stays above the dock", async () => {
  await page.viewport(390, 1200);
  mountWebappRoot();

  const sheet = await openMenuSheet();
  const project = navRow("Home", ".menu-sheet").closest(".nav-group");
  expect(project).not.toBeNull();
  const body = sheet.querySelector(".menu-sheet-body");
  const dock = document.querySelector(".dock");
  expect(sheet.getBoundingClientRect().top).toBeGreaterThan(100);
  expect(
    sheet.querySelector(".nav-group").getBoundingClientRect().top - sheet.getBoundingClientRect().top,
  ).toBeLessThan(24);
  expect(body.scrollHeight).toBe(body.clientHeight);
  expectSheetOnDock(sheet, dock);
  const start = {
    sheetHeight: sheet.getBoundingClientRect().height,
    projectTop: project.getBoundingClientRect().top,
  };

  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(sheet.getBoundingClientRect().height).toBeCloseTo(start.sheetHeight, 1);
  expect(project.getBoundingClientRect().top).toBeCloseTo(start.projectTop, 1);
  expect(sheet.querySelector(".guide-nav")).toBeNull();
  await page.viewport(390, 844);
  expect(sheet.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(body.scrollHeight).toBe(body.clientHeight);
  expectSheetOnDock(sheet, dock);
  await page.viewport(390, 420);
  expect(sheet.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  expectSheetOnDock(sheet, dock);
  await page.viewport(1280, 900);
});

test.each([320, 1280])("update prompt stays above page content at %ipx", async (width) => {
  const key = "rom-weaver-update-dismissed-build";
  const dismissed = localStorage.getItem(key);
  localStorage.removeItem(key);
  const onReloadUpdate = vi.fn();
  try {
    await page.viewport(width, 900);
    mountWebappRoot({ updateReady: true, onReloadUpdate });
    await expect.poll(() => document.querySelector(".app > .reveal.is-open > .update-ready")).toBeTruthy();
    const prompt = document.querySelector(".app > .reveal.is-open > .update-ready");
    expect(document.querySelector(".dock-runtime .updates, .desktop-runtime .updates")).toBeNull();
    expect(document.querySelector(".brand .sub-status")).toBeNull();
    expect(prompt.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(prompt.scrollWidth).toBeLessThanOrEqual(prompt.clientWidth);
    await page.getByRole("button", { name: "Reload", exact: true }).click();
    expect(onReloadUpdate).toHaveBeenCalledTimes(1);
    await page.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect
      .poll(
        () => document.querySelector(`${width < 1000 ? ".phone-runtime" : ".desktop-runtime"} .sub-status`)?.dataset.sw,
      )
      .toBe("update");
    await expect.poll(() => document.querySelector(".app > .reveal.is-open > .update-ready")).toBeNull();
  } finally {
    if (dismissed === null) localStorage.removeItem(key);
    else localStorage.setItem(key, dismissed);
  }
});
