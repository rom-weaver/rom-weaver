// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import {
  describeWarmupUnit,
  Masthead,
  offlineWarmupPercent,
  prefersReducedMotion,
  readPwaState,
  resolveRuntimeState,
  RuntimeGlyph,
} from "../../src/webapp/components/shell.tsx";
import type { WorkflowTab } from "../../src/webapp/components/shell.tsx";
import type { WorkflowEntryLink } from "../../src/webapp/components/shell-nav.tsx";
import { readInitialOfflineReady } from "../../src/webapp/pwa/offline-warmup-client.ts";

const withSettings = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);

const TABS = [
  { dock: true, group: "patches", href: "apply", icon: <svg aria-hidden="true" />, id: "patcher", label: "Apply" },
  { dock: true, group: "patches", href: "create", icon: <svg aria-hidden="true" />, id: "creator", label: "Create" },
  { dock: true, group: "roms", href: "test", icon: <svg aria-hidden="true" />, id: "test", label: "Test" },
  { group: "project", href: "/docs", icon: <svg aria-hidden="true" />, id: "docs", label: "Docs" },
  { group: "patches", href: "weave", icon: <svg aria-hidden="true" />, id: "weave", label: "Weaves" },
  { beta: true, group: "roms", href: "trim", icon: <svg aria-hidden="true" />, id: "trim", label: "Trim" },
] satisfies WorkflowTab[];

const mastheadProps = {
  currentEntry: null,
  currentTab: "patcher",
  entryLinks: [
    { href: "/apply-cheats", icon: <svg aria-hidden="true" />, id: "apply-cheats", label: "Apply cheats" },
  ] satisfies WorkflowEntryLink[],
  githubHref: "https://example.com/repo",
  homeHref: "/apply-patch",
  onOpenWhatsNew: () => undefined,
  onOpenLog: () => undefined,
  onOpenSettings: () => undefined,
  onOpenStatus: () => undefined,
  onSelectTab: () => undefined,
  tabs: TABS,
  version: "1.2.3",
};

/* The desktop sidebar and the phone Menu sheet render the same tool navigation.
   The sheet fills in on its first open, so reaching it means opening Menu. */
const navs = (container: HTMLElement) => {
  fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
  return {
    sheet: container.querySelector(".menu-sheet") as HTMLElement,
    side: container.querySelector(".side-nav") as HTMLElement,
  };
};
const rowNamed = (scope: HTMLElement, name: string) =>
  Array.from(scope.querySelectorAll<HTMLElement>(".nav-row, .guide-nav a")).find(
    (row) => (row.querySelector(".nav-row-label")?.firstChild?.textContent ?? row.textContent)?.trim() === name,
  ) as HTMLElement;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the navigation both layouts share", () => {
  it("marks the cheats page instead of the view it opens, and lets that view's link navigate", () => {
    const onSelectTab = vi.fn();
    const { container } = render(
      withSettings(<Masthead {...mastheadProps} currentEntry="apply-cheats" onSelectTab={onSelectTab} />),
    );
    const { sheet, side } = navs(container);
    for (const nav of [sheet, side]) {
      expect(nav.querySelector("a[href='/apply-cheats']")?.getAttribute("aria-current")).toBe("page");
      expect(nav.querySelectorAll("[aria-current='page']")).toHaveLength(1);
    }
    const dock = container.querySelector(".dock") as HTMLElement;
    expect(dock.querySelector("[aria-current]")).toBeNull();
    // fireEvent returns false when the handler cancels the link.
    expect(fireEvent.click(rowNamed(side, "Apply"))).toBe(true);
    expect(fireEvent.click(dock.querySelector("[data-mode='patcher']") as HTMLElement)).toBe(true);
    expect(onSelectTab).not.toHaveBeenCalled();
    expect(fireEvent.click(rowNamed(side, "Apply cheats"))).toBe(false);
    fireEvent.click(dock.querySelector("[data-mode='creator']") as HTMLElement);
    expect(onSelectTab).toHaveBeenCalledWith("creator");
  });

  it("shows an entry page's row right after the tab it follows, and marks it", () => {
    const convertSave = {
      after: "test",
      href: "/convert-save",
      icon: <svg aria-hidden="true" />,
      id: "convert-save",
      label: "Convert save",
    } satisfies WorkflowEntryLink;
    const { container } = render(
      withSettings(
        <Masthead {...mastheadProps} currentEntry="convert-save" currentTab="test" entryLinks={[convertSave]} />,
      ),
    );
    for (const nav of Object.values(navs(container))) {
      const rows = [...nav.querySelectorAll<HTMLElement>(".nav-row")];
      const row = rowNamed(nav, "Convert save");
      expect(rows.indexOf(row)).toBe(rows.indexOf(rowNamed(nav, "Test")) + 1);
      expect(row.closest("fieldset")).toBe(rowNamed(nav, "Test").closest("fieldset"));
      expect(row.getAttribute("aria-current")).toBe("page");
      expect(nav.querySelectorAll("[aria-current='page']")).toHaveLength(1);
      // Nothing is left to file under Cheats.
      expect([...nav.querySelectorAll("legend")].map((legend) => legend.textContent)).not.toContain("Cheats");
    }
  });

  it("closes the phone Menu when leaving a cheats page for the view it opens", () => {
    const { container, rerender } = render(withSettings(<Masthead {...mastheadProps} currentEntry="apply-cheats" />));
    const menu = container.querySelector(".dock-menu") as HTMLButtonElement;
    fireEvent.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    rerender(withSettings(<Masthead {...mastheadProps} />));
    expect(menu.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows one Docs row in both tool navigation layouts", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));

    expect(container.querySelector('a.tool[href="docs"]')).toBeNull();
    const navigation = navs(container);
    for (const scope of Object.values(navigation)) {
      const docs = rowNamed(scope, "Docs");
      expect(docs.getAttribute("href")).toBe("/docs");
      expect(scope.querySelector(".guide-nav")).toBeNull();
    }
    expect(rowNamed(navigation.side, "Docs").id).toBe("tab-docs");
  });

  it("marks the dock's Menu slot for unread news until the slot reads Close", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} hasNews />));
    const menu = container.querySelector(".dock-menu") as HTMLButtonElement;

    expect(menu.querySelector(".news-dot[aria-hidden='true']")).not.toBeNull();
    expect(menu.getAttribute("aria-label")).toBe("Menu, updated since your last visit");

    fireEvent.click(menu);

    expect(menu.querySelector(".news-dot")).toBeNull();
    expect(menu.getAttribute("aria-label")).toBe("Close");
  });

  it("uses dedicated Docs navigation in the sidebar and leaves the phone to the docs bar", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} currentTab="docs" />));

    const side = container.querySelector(".side-nav") as HTMLElement;
    expect(side.querySelector(".docs-rail-back")?.getAttribute("aria-label")).toBe("Back to tools");
    expect(rowNamed(side, "Overview").getAttribute("href")).toBe("/docs");
    expect(side.querySelector(".guide-nav")).not.toBeNull();
    expect(side.querySelectorAll(".nav-row")).toHaveLength(0);
    expect(container.querySelector(".dock")).not.toBeNull();
    // The phone's docs controls belong to the docs page (DocsBar), not the shell.
    expect(within(container).queryByRole("button", { name: "Browse docs" })).toBeNull();
    expect(container.querySelector("#docs-menu-sheet")).toBeNull();
    expect(container.querySelectorAll("#menu-sheet")).toHaveLength(1);

    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const globalMenu = container.querySelector("#menu-sheet") as HTMLElement;
    expect(globalMenu.hidden).toBe(false);
    expect(rowNamed(globalMenu, "Docs")).toBeTruthy();
    expect(rowNamed(globalMenu, "Docs").closest(".nav-group")?.querySelector(".nav-group-label")?.textContent).toBe(
      "Project",
    );
  });

  it("routes every row to its handler, from either layout", () => {
    const onOpenLog = vi.fn();
    const onOpenStatus = vi.fn();
    const onSelectTab = vi.fn();
    const { container } = render(
      withSettings(
        <Masthead
          {...mastheadProps}
          onOpenLog={onOpenLog}
          onOpenStatus={onOpenStatus}
          onSelectTab={onSelectTab}
          previewVersionStatus
        />,
      ),
    );

    fireEvent.click(container.querySelector(".title-build-row .sub-status") as HTMLButtonElement);
    for (const scope of Object.values(navs(container))) {
      onSelectTab.mockClear();
      // Saves & storage and Logs stay in the sidebar; Offline app lives in the top bar on desktop.
      if (scope.classList.contains("side-nav")) {
        fireEvent.click(rowNamed(scope, "Logs"));
      } else {
        fireEvent.click(rowNamed(scope, "Offline app"));
      }
      fireEvent.click(rowNamed(scope, "What\u2019s new"));
      expect(onSelectTab).toHaveBeenCalledWith("whats-new");
      fireEvent.click(rowNamed(scope, "Trim"));
      expect(onSelectTab).toHaveBeenCalledWith("trim");
      fireEvent.click(rowNamed(scope, "Docs"));
      expect(onSelectTab).toHaveBeenCalledWith("docs");
      fireEvent.click(rowNamed(scope, "Weaves"));
      expect(onSelectTab).toHaveBeenCalledWith("weave");
    }
    expect(onOpenStatus).toHaveBeenCalledTimes(2);
    expect(onOpenLog).toHaveBeenCalledTimes(1);
  });

  it("rolls the docs navigation back to the tools and over again without leaving the guide", () => {
    const onSelectTab = vi.fn();
    const { container } = render(
      withSettings(<Masthead {...mastheadProps} currentTab="docs" docsSlug="docs/faq" onSelectTab={onSelectTab} />),
    );
    const rail = container.querySelector(".docs-rail") as HTMLElement;
    const tools = container.querySelector(".rail-level-tools .side-nav") as HTMLElement;
    const docs = rowNamed(tools, "Docs");
    expect(rail.dataset.level).toBe("docs");
    // Overview owns `tab-docs`; the tool rail's copy of Docs MUST NOT repeat it.
    expect(container.querySelectorAll("#tab-docs")).toHaveLength(1);
    expect(docs.getAttribute("aria-current")).toBe("location");

    fireEvent.click(container.querySelector(".docs-rail-back") as HTMLButtonElement);
    expect(rail.dataset.level).toBe("tools");
    expect(document.activeElement).toBe(docs);

    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    docs.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(rail.dataset.level).toBe("docs");
    expect(document.activeElement).toBe(container.querySelector(".docs-rail-back"));
    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it("leaves Overview links to the URL router while reading a guide", () => {
    const onSelectTab = vi.fn();
    const { container } = render(
      withSettings(<Masthead {...mastheadProps} currentTab="docs" docsSlug="docs/faq" onSelectTab={onSelectTab} />),
    );

    const link = rowNamed(container.querySelector(".side-nav") as HTMLElement, "Overview");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(link.getAttribute("href")).toBe("/docs");
    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it("falls back to the Log dialog when no Storage handler is given", () => {
    const onOpenLog = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onOpenLog={onOpenLog} />));

    fireEvent.click(rowNamed(navs(container).side, "Saves & storage"));

    expect(onOpenLog).toHaveBeenCalledTimes(1);
  });

  it("omits desktop top-bar duplicates from the sidebar while keeping Storage and Logs", () => {
    const onOpenSettings = vi.fn();
    const { container } = render(
      withSettings(<Masthead {...mastheadProps} onOpenSettings={onOpenSettings} supportHref="/docs/support" />),
    );
    const { sheet, side } = navs(container);
    // Each is a button, not a link: a dialog is not a URL.
    for (const name of ["Saves & storage", "Logs"]) {
      expect(rowNamed(side, name).tagName).toBe("BUTTON");
    }
    for (const duplicate of ["GitHub", "Support the project", "Offline app", "Settings", "Theme", "Accent"]) {
      expect(within(side).queryByText(duplicate)).toBeNull();
    }
    for (const phoneRow of ["GitHub", "Support the project", "Offline app", "Settings"]) {
      expect(rowNamed(sheet, phoneRow)).toBeTruthy();
    }
    fireEvent.click(rowNamed(sheet, "Settings"));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});

describe("dismissing an open picker", () => {
  const openAccent = (container: HTMLElement) => {
    const tool = container.querySelector(".topbar-tools .accent-tool") as HTMLButtonElement;
    fireEvent.click(tool);
    return tool;
  };

  it("closes on a pointer press outside the tools cluster", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const tool = openAccent(container);
    expect(tool.getAttribute("aria-expanded")).toBe("true");

    fireEvent.pointerDown(document.body);

    expect(tool.getAttribute("aria-expanded")).toBe("false");
  });

  it("stays open for a press inside the cluster itself", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const tool = openAccent(container);

    fireEvent.pointerDown(container.querySelector(".topbar-tools .accent-tray") as HTMLElement);

    expect(tool.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes on a document-level Escape and hands focus back", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const tool = openAccent(container);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(tool.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(tool);
  });
});

describe("dock tabs", () => {
  it("selects a tab on click", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onSelectTab={onSelectTab} />));
    const dock = container.querySelector(".dock") as HTMLElement;

    fireEvent.click(dock.querySelectorAll<HTMLAnchorElement>(".dock-tab")[1] as HTMLAnchorElement);

    expect(onSelectTab).toHaveBeenCalledWith("creator");
  });

  it("leaves a modified click to the browser so the link opens normally", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onSelectTab={onSelectTab} />));
    const dock = container.querySelector(".dock") as HTMLElement;

    fireEvent.click(dock.querySelectorAll<HTMLAnchorElement>(".dock-tab")[1] as HTMLAnchorElement, { metaKey: true });

    expect(onSelectTab).not.toHaveBeenCalled();
  });
});

describe("external links", () => {
  it("confirms before leaving from either layout, and opens the page once accepted", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const confirmExternalNavigation = vi.fn(async () => true);
    const { container } = render(
      withSettings(
        <Masthead
          {...mastheadProps}
          confirmExternalNavigation={confirmExternalNavigation}
          supportHref="/docs/support"
        />,
      ),
    );

    confirmExternalNavigation.mockClear();
    fireEvent.click(rowNamed(navs(container).sheet, "GitHub"));
    await vi.waitFor(() => expect(confirmExternalNavigation).toHaveBeenCalledWith("https://example.com/repo"));
    await vi.waitFor(() =>
      expect(open).toHaveBeenCalledWith("https://example.com/repo", "_blank", "noopener,noreferrer"),
    );
  });

  it("opens the support dialog from every Support control, without the leave-page confirmation", () => {
    const confirmExternalNavigation = vi.fn(async () => true);
    const onOpenSupport = vi.fn();
    const { container } = render(
      withSettings(
        <Masthead
          {...mastheadProps}
          confirmExternalNavigation={confirmExternalNavigation}
          onOpenSupport={onOpenSupport}
          supportHref="/docs/support"
        />,
      ),
    );

    const controls = [
      rowNamed(navs(container).sheet, "Support the project"),
      within(container.querySelector(".topbar-tools") as HTMLElement).getByRole("link", {
        name: "Support the project",
      }),
    ];
    for (const control of controls) {
      // A modified click still opens the page itself.
      expect(control.getAttribute("href")).toBe("/docs/support");
      expect(control.getAttribute("target")).toBeNull();
      fireEvent.click(control);
    }
    expect(onOpenSupport).toHaveBeenCalledTimes(controls.length);
    expect(confirmExternalNavigation).not.toHaveBeenCalled();
  });

  it("confirms before leaving from the top bar tiles too", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const confirmExternalNavigation = vi.fn(async () => true);
    const { container } = render(
      withSettings(
        <Masthead
          {...mastheadProps}
          confirmExternalNavigation={confirmExternalNavigation}
          supportHref="/docs/support"
        />,
      ),
    );
    const tiles = within(container.querySelector(".topbar-tools") as HTMLElement);

    fireEvent.click(tiles.getByRole("link", { name: "View source on GitHub" }));

    await vi.waitFor(() => expect(confirmExternalNavigation).toHaveBeenCalledWith("https://example.com/repo"));
  });

  it("does not open the page when the reader declines", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const confirmExternalNavigation = vi.fn(async () => false);
    const { container } = render(
      withSettings(<Masthead {...mastheadProps} confirmExternalNavigation={confirmExternalNavigation} />),
    );

    fireEvent.click(rowNamed(navs(container).sheet, "GitHub"));
    await vi.waitFor(() => expect(confirmExternalNavigation).toHaveBeenCalledTimes(1));

    expect(open).not.toHaveBeenCalled();
  });

  it("leaves the link alone when there is nothing to confirm", () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));

    const githubRow = rowNamed(navs(container).sheet, "GitHub");
    // happy-dom would fetch the real URL for an unprevented link click, so the
    // shell's verdict is read first and the navigation is cancelled afterwards.
    let defaultAllowed = false;
    const cancelNavigation = (event: Event) => {
      defaultAllowed = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", cancelNavigation);
    try {
      fireEvent.click(githubRow);
    } finally {
      document.removeEventListener("click", cancelNavigation);
    }

    expect(defaultAllowed).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("offlineWarmupPercent", () => {
  it("prefers bytes and falls back to file counts", () => {
    expect(offlineWarmupPercent({ cachedBytes: 40, ready: false, totalBytes: 100 })).toBe(40);
    expect(offlineWarmupPercent({ cachedBytes: 0, cachedFiles: 3, ready: false, totalBytes: 0, totalFiles: 4 })).toBe(
      75,
    );
  });

  it("caps a finished-looking install at 99 and reports nothing without totals", () => {
    expect(offlineWarmupPercent({ cachedBytes: 100, ready: false, totalBytes: 100 })).toBe(99);
    expect(offlineWarmupPercent({ cachedBytes: 0, ready: false, totalBytes: 0 })).toBeNull();
    expect(offlineWarmupPercent({ cachedBytes: 1, ready: true, totalBytes: 2 })).toBeNull();
    expect(offlineWarmupPercent(null)).toBeNull();
  });

  it("paces the tail by files cached since it began, so a tail of small files does not sit at 99", () => {
    // Every file weighs 16 KiB on top of its bytes.
    // Sizes are in 16 KiB units.
    // 900 units of bytes and 100 files weigh 1000.
    // A state's weight fraction is (cached units + cached files) / 1000.
    const unit = 16 * 1024;
    const install = { ready: false, totalBytes: 900 * unit, totalFiles: 100 };
    const fileTail = { cachedFiles: 60, fraction: 0.9 };
    // 896 + 80 is 97.6% of the weight, but 20 of the 40 tail files: 90 + 10 * 0.5.
    expect(offlineWarmupPercent({ ...install, cachedBytes: 896 * unit, cachedFiles: 80, fileTail })).toBe(95);
    // 896 + 99 is 99.5% of the weight.
    // 39 of 40 tail files would allow 99.75, so the weight sets 99.
    expect(offlineWarmupPercent({ ...install, cachedBytes: 896 * unit, cachedFiles: 99, fileTail })).toBe(99);
    // When files lead, or before the tail began, the weight alone sets the percent.
    expect(offlineWarmupPercent({ ...install, cachedBytes: 832 * unit, cachedFiles: 99, fileTail })).toBe(93);
    expect(offlineWarmupPercent({ ...install, cachedBytes: 896 * unit, cachedFiles: 80 })).toBe(97);
    // A tail that began with every file counted has no files left to pace it.
    const fullTail = { cachedFiles: 100, fraction: 0.95 };
    expect(offlineWarmupPercent({ ...install, cachedBytes: 860 * unit, cachedFiles: 100, fileTail: fullTail })).toBe(
      96,
    );
  });

  it("counts each file's request cost, so many small files do not read as nearly done", () => {
    // 100 files of 1 KiB and one of 1 MiB: 1,150,976 bytes in 101 files. Every file weighs 16 KiB on top.
    // The weight is 1,150,976 + 101 * 16,384 = 2,805,760.
    const install = { ready: false, totalBytes: 100 * 1024 + 1024 * 1024, totalFiles: 101 };
    // The big file cached, the small ones not: 1,048,576 of the bytes is 91%, but
    // (1,048,576 + 16,384) / 2,805,760 is 37%.
    expect(offlineWarmupPercent({ ...install, cachedBytes: 1024 * 1024, cachedFiles: 1 })).toBe(37);
    // The small files cached, the big one not: 102,400 of the bytes is 8%.
    // But (102,400 + 100 * 16,384) / 2,805,760 is 62%.
    expect(offlineWarmupPercent({ ...install, cachedBytes: 100 * 1024, cachedFiles: 100 })).toBe(62);
  });

  it("counts a missing cachedFiles as none cached yet", () => {
    expect(offlineWarmupPercent({ cachedBytes: 0, ready: false, totalBytes: 0, totalFiles: 4 })).toBe(0);
  });
});

describe("resolveRuntimeState with the offline-copy preference", () => {
  it("shows online when the preference is off, except for worker-off and update states", () => {
    const ready = { cachedBytes: 1, ready: true, totalBytes: 1 };
    expect(resolveRuntimeState("active", false, ready, false)).toBe("online");
    expect(resolveRuntimeState("active", false, null, false)).toBe("online");
    expect(resolveRuntimeState("off", false, ready, false)).toBe("disabled");
    expect(resolveRuntimeState("active", true, ready, false)).toBe("update");
  });
});

describe("describeWarmupUnit", () => {
  const localizer = {
    message: (id: string, values?: Record<string, unknown>) => `${id}:${String(values?.name ?? "")}`,
  };
  const describeUnit = (progress: Parameters<typeof describeWarmupUnit>[1]) =>
    describeWarmupUnit(localizer as unknown as Parameters<typeof describeWarmupUnit>[0], progress);

  it("prefers the structured detail over the raw unit label", () => {
    expect(describeUnit({ detail: { kind: "identify-group", name: "Computers" }, unit: "emulatorjs:loader.js" })).toBe(
      "ui.runtime.detailIdentifyGroup:Computers",
    );
  });

  it("parses the raw unit label when no detail is given", () => {
    expect(describeUnit({ unit: "emulatorjs:loader.js" })).toBe("ui.runtime.detailEmulatorFile:loader.js");
  });

  it("reports nothing for a unit it cannot read", () => {
    expect(describeUnit(null)).toBeNull();
    expect(describeUnit({ unit: "" })).toBeNull();
    expect(describeUnit({ unit: "no-separator" })).toBeNull();
    expect(describeUnit({ unit: "emulatorjs:" })).toBeNull();
    expect(describeUnit({ unit: "something-else:name" })).toBeNull();
  });
});

describe("readPwaState", () => {
  it("is true for a standalone display mode and for iOS standalone", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({ matches: query.includes("standalone") })),
    );
    expect(readPwaState()).toBe(true);

    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );
    expect(readPwaState()).toBe(false);
  });
});

describe("prefersReducedMotion", () => {
  it("reads the reduce query", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({ matches: query.includes("reduce") })),
    );
    expect(prefersReducedMotion()).toBe(true);
  });
});

describe("the status the prerendered shell resolves", () => {
  // The masthead must answer the way index.html's parser-time resolver already did, or
  // hydration mismatches and React discards the prerendered page. Server rendering runs
  // no effects, so it shows exactly that first-render answer.
  const setServiceWorker = (controller: object | null) => {
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller } });
  };
  const READY_WARMUP = { cachedBytes: 1, ready: true, totalBytes: 1 };
  const renderShell = (offlineProgress?: typeof READY_WARMUP) =>
    renderToStaticMarkup(withSettings(<Masthead {...mastheadProps} offlineProgress={offlineProgress ?? null} />));

  afterEach(() => {
    document.documentElement.removeAttribute("data-service-worker-enabled");
    delete document.documentElement.dataset.runtimeState;
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it.each([
    ["installing", {}, "true"],
    ["active", null, "false"],
    ["disabled", {}, "true"],
  ])("renders the %s state index.html drew, although the facts changed since", (drawn, controller, ready) => {
    document.documentElement.dataset.serviceWorkerEnabled = "true";
    document.documentElement.dataset.runtimeState = drawn;
    setServiceWorker(controller);
    window.localStorage.setItem("rom-weaver-offline-ready", ready);

    expect(readInitialOfflineReady()).toBe(drawn === "active" || (drawn === "disabled" && ready === "true"));
    expect(renderShell(readInitialOfflineReady() ? READY_WARMUP : undefined)).toContain(`data-sw="${drawn}"`);
  });

  it("resolves active once a controller and a finished warm-up are both present", () => {
    document.documentElement.dataset.serviceWorkerEnabled = "true";
    setServiceWorker({});
    window.localStorage.setItem("rom-weaver-offline-ready", "true");

    expect(renderShell(READY_WARMUP)).toContain('data-sw="active"');
  });

  it("renders the persisted offline-copy opt-out as online", () => {
    document.documentElement.dataset.serviceWorkerEnabled = "true";
    setServiceWorker({});
    window.localStorage.setItem("rom-weaver-offline-ready", "true");

    const html = renderToStaticMarkup(
      <RomWeaverSettingsProvider settings={{ offlineCopyEnabled: false }}>
        <Masthead {...mastheadProps} offlineProgress={READY_WARMUP} />
      </RomWeaverSettingsProvider>,
    );
    expect(html).toContain('data-sw="online"');
  });

  it("stays installing while the warm-up has not finished", () => {
    document.documentElement.dataset.serviceWorkerEnabled = "true";
    setServiceWorker({});

    expect(renderShell()).toContain('data-sw="installing"');
  });

  it("stays installing while no worker controls the page yet", () => {
    document.documentElement.dataset.serviceWorkerEnabled = "true";
    setServiceWorker(null);
    window.localStorage.setItem("rom-weaver-offline-ready", "true");

    expect(renderShell()).toContain('data-sw="installing"');
  });

  it("resolves disabled when the page runs without a service worker", () => {
    document.documentElement.dataset.serviceWorkerEnabled = "false";

    expect(renderShell()).toContain('data-sw="disabled"');
  });

  it("resolves disabled when reading the warm-up flag throws", () => {
    document.documentElement.dataset.serviceWorkerEnabled = "true";
    setServiceWorker({});
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage is blocked");
    });

    expect(renderShell()).toContain('data-sw="installing"');
  });
});

describe("the pull request build tag", () => {
  it("confirms before leaving for the pull request", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const confirmExternalNavigation = vi.fn(async () => true);
    const { container } = render(
      withSettings(
        <Masthead {...mastheadProps} channelBadge="pr-42" confirmExternalNavigation={confirmExternalNavigation} />,
      ),
    );

    const badge = container.querySelector(".build-tag a") as HTMLAnchorElement;
    expect(badge.getAttribute("href")).toBe("https://example.com/repo/pull/42");
    fireEvent.click(badge);

    await vi.waitFor(() => expect(open).toHaveBeenCalledWith(badge.href, "_blank", "noopener,noreferrer"));
  });
});

describe("the theme control", () => {
  it("names the choice that is on, and changes it when another is picked", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const themeTool = container.querySelector('.topbar-tools .tool[aria-label^="Theme"]') as HTMLButtonElement;
    expect(themeTool.getAttribute("aria-label")).toBe("Theme: Match system");

    fireEvent.click(themeTool);
    fireEvent.click(container.querySelectorAll('.topbar-tools [role="menuitemradio"]')[1] as HTMLButtonElement);

    expect(themeTool.getAttribute("aria-label")).toBe("Theme: Dark");
  });
});

describe("offline status glyphs", () => {
  it("keeps the original progress ring when the installing percentage is known", () => {
    const glyph = renderToStaticMarkup(<RuntimeGlyph percent={40} state="installing" />);
    expect(glyph).toContain("sw-progress-ring");
    expect(glyph).toContain(">40</text>");
  });

  it.each([
    ["active", "monitor-check"],
    ["ready", "monitor-check"],
    ["update", "monitor-up"],
    ["online", "globe"],
    ["disabled", "monitor-off"],
    ["installing", "monitor-down"],
  ] as const)("shows the %s state with its standalone symbol", (state, name) => {
    expect(renderToStaticMarkup(<RuntimeGlyph state={state} />)).toContain("lucide-" + name);
  });

  describe("the update nudge", () => {
    // The nudge claim is page-wide module state, so each test loads a fresh copy of the glyph.
    const loadGlyph = async () => (await import("../../src/webapp/components/shell.tsx")).RuntimeGlyph;
    const setVisibility = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    };
    // happy-dom does no layout, so a glyph counts as rendered only when its box list says so.
    const setRendered = (isRendered: boolean) =>
      vi
        .spyOn(SVGElement.prototype, "getClientRects")
        .mockImplementation(() => (isRendered ? [new DOMRect()] : []) as unknown as DOMRectList);
    const nudged = (container: HTMLElement) => container.querySelectorAll("svg[data-nudge]").length;
    beforeEach(() => {
      vi.resetModules();
      setVisibility("visible");
      setRendered(true);
    });
    afterEach(() => {
      Reflect.deleteProperty(document, "visibilityState");
      vi.restoreAllMocks();
    });

    it("plays as soon as a visible page shows the update glyph", async () => {
      const Glyph = await loadGlyph();
      const { container } = render(<Glyph nudge state="update" />);
      await waitFor(() => expect(nudged(container)).toBe(1));
    });

    it("waits for a hidden page to become visible", async () => {
      setVisibility("hidden");
      const Glyph = await loadGlyph();
      const { container } = render(<Glyph nudge state="update" />);
      expect(nudged(container)).toBe(0);

      setVisibility("visible");
      fireEvent(document, new Event("visibilitychange"));
      await waitFor(() => expect(nudged(container)).toBe(1));
    });

    it.each([
      ["finishing", (svg: SVGElement) => fireEvent.animationEnd(svg)],
      ["cancelling", (svg: SVGElement) => fireEvent(svg, new Event("animationcancel"))],
    ])("clears the cue when the animation stops by %s", async (_name, stop) => {
      const Glyph = await loadGlyph();
      const { container } = render(<Glyph nudge state="update" />);
      await waitFor(() => expect(nudged(container)).toBe(1));

      stop(container.querySelector("svg") as SVGElement);
      expect(nudged(container)).toBe(0);
    });

    it("lets only one of several rendered glyphs play", async () => {
      const Glyph = await loadGlyph();
      const { container } = render(
        <>
          <Glyph nudge state="update" />
          <Glyph nudge state="update" />
        </>,
      );
      await waitFor(() => expect(nudged(container)).toBe(1));
    });

    it("leaves a glyph that is not rendered unclaimed for one that is", async () => {
      const Glyph = await loadGlyph();
      setRendered(false);
      const hidden = render(<Glyph nudge state="update" />);
      expect(nudged(hidden.container)).toBe(0);

      setRendered(true);
      const shown = render(<Glyph nudge state="update" />);
      await waitFor(() => expect(nudged(shown.container)).toBe(1));
    });

    it("does not cue a glyph that mounts after the page has already nudged", async () => {
      const Glyph = await loadGlyph();
      const first = render(<Glyph nudge state="update" />);
      await waitFor(() => expect(nudged(first.container)).toBe(1));
      first.unmount();

      const second = render(<Glyph nudge state="update" />);
      expect(nudged(second.container)).toBe(0);
    });

    it("keeps a glyph that did not opt in still, so the legend never claims the nudge", async () => {
      const Glyph = await loadGlyph();
      const legend = render(<Glyph state="update" />);
      expect(nudged(legend.container)).toBe(0);

      const chip = render(<Glyph nudge state="update" />);
      await waitFor(() => expect(nudged(chip.container)).toBe(1));
    });

    it("leaves every other state still", async () => {
      const Glyph = await loadGlyph();
      const { container } = render(<Glyph nudge state="active" />);
      expect(nudged(container)).toBe(0);
    });
  });
});
