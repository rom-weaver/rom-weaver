// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { Masthead, Reveal } from "../../../src/webapp/components/shell.tsx";
import type { WorkflowTab } from "../../../src/webapp/components/shell.tsx";

/**
 * App-shell contract: one description of the navigation rendered as the desktop
 * sidebar and as the phone Menu sheet, the dock's three workflow slots plus
 * Menu and Controls, the identity block's build/runtime controls, the top bar's
 * appearance and project tiles, and the update banner.
 */

// The suite runs without vitest globals, so RTL cannot auto-clean between tests.
afterEach(cleanup);

const withSettings = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);

const TABS = [
  {
    dock: true,
    group: "patches",
    href: "apply",
    icon: <svg aria-hidden="true" />,
    id: "patcher",
    label: "Apply Patch",
    railLabel: "Apply",
  },
  {
    dock: true,
    group: "patches",
    href: "create",
    icon: <svg aria-hidden="true" />,
    id: "creator",
    label: "Create Patch",
    railLabel: "Create",
  },
  {
    dock: true,
    group: "roms",
    href: "test",
    icon: <svg aria-hidden="true" />,
    id: "test",
    label: "Test ROM",
    railLabel: "Test",
  },
  { group: "project", href: "/docs", icon: <svg aria-hidden="true" />, id: "docs", label: "Docs" },
  {
    alpha: true,
    group: "roms",
    href: "trim",
    icon: <svg aria-hidden="true" />,
    id: "trim",
    label: "Trim ROM",
    railLabel: "Trim",
  },
  {
    group: "patches",
    href: "ppf-undo",
    icon: <svg aria-hidden="true" />,
    id: "ppf-undo",
    label: "PPF undo",
  },
  {
    alpha: true,
    group: "roms",
    href: "save-editor",
    icon: <svg aria-hidden="true" />,
    id: "save-editor",
    label: "Save Editor",
  },
  {
    group: "roms",
    href: "short-name",
    icon: <svg aria-hidden="true" />,
    id: "short-name",
    label: "Long workflow name",
    railLabel: "Quick",
  },
] satisfies WorkflowTab[];

const mastheadProps = {
  currentTab: "patcher",
  homeHref: "/",
  supportHref: "/docs/support",
  githubHref: "https://example.com/repo",
  onOpenWhatsNew: () => undefined,
  onOpenLog: () => undefined,
  onOpenSettings: () => undefined,
  onOpenStatus: () => undefined,
  onOpenStorage: () => undefined,
  onSelectTab: () => undefined,
  tabs: TABS,
  version: "1.2.3",
};

/** Labels of the rows one nav actually shows, in order. */
const rowsOf = (nav: Element | null) =>
  Array.from(nav?.querySelectorAll<HTMLElement>(".nav-row") ?? [])
    .filter((row) => !row.hidden)
    .map((row) => row.querySelector(".nav-row-label")?.textContent ?? "");

describe("Masthead", () => {
  it("names every destination in the sidebar, under the group that supplies its noun", () => {
    const onSelectTab = vi.fn();
    const { container, getAllByRole, getByRole } = render(
      withSettings(<Masthead {...mastheadProps} onSelectTab={onSelectTab} />),
    );
    const nav = container.querySelector(".side-nav") as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe("Workflow");
    // Every navigation group MUST have a name, and every workflow appears once.
    expect(Array.from(nav.querySelectorAll(".nav-group-label")).map((h) => h.textContent)).toEqual([
      "Project",
      "Patches",
      "ROMs",
      "Files",
      "App",
    ]);
    expect(rowsOf(nav)).toEqual([
      "Home",
      "Docs",
      "What\u2019s new",
      "Apply",
      "Create",
      "PPF undo",
      "Test",
      "Trim",
      "Save Editor",
      "Quick",
      "Saves & storage",
      "Logs",
    ]);
    const project = nav.querySelector("#tab-home")?.closest(".nav-group");
    expect(Array.from(project?.querySelectorAll(".nav-row-label") ?? []).map((label) => label.textContent)).toEqual([
      "Home",
      "Docs",
      "What\u2019s new",
    ]);

    // The brand and Home row both reach the app's base route.
    // Exactly one labelled, focusable home link; the mark link is a hidden duplicate.
    const logoHome = getByRole("link", { name: "rom-weaver home" });
    expect(logoHome.getAttribute("href")).toBe("/");
    expect(logoHome.classList.contains("brand-word-link")).toBe(true);
    expect(getAllByRole("link", { name: "rom-weaver home" })).toHaveLength(1);
    const markLink = container.querySelector(".brand-mark-link") as HTMLAnchorElement;
    expect(markLink.getAttribute("href")).toBe("/");
    expect(markLink.closest("[aria-hidden='true']")).not.toBeNull();
    expect(markLink.getAttribute("tabindex")).toBe("-1");
    expect(markLink.querySelector(".brand-mark")).toBeTruthy();
    const home = nav.querySelector("#tab-home") as HTMLAnchorElement;
    expect(home.getAttribute("href")).toBe("/");
    fireEvent.click(home);
    expect(onSelectTab).toHaveBeenCalledWith("home");
    // The workflow owns its heading; the shared brand is not a page title.
    expect(container.querySelectorAll("h1").length).toBe(0);
    expect(container.querySelectorAll(".brand").length).toBe(1);
    expect(container.querySelectorAll(".masthead-threads").length).toBe(0);
    expect(container.querySelectorAll(".sub-status").length).toBe(2);
    expect(container.querySelector(".brand-copy .build-facts")).toBeTruthy();
    expect(container.querySelector(".dock-state-dot")).toBeNull();

    const apply = nav.querySelector('[aria-current="page"]') as HTMLAnchorElement;
    expect(apply.textContent).toBe("Apply");
    expect(apply.id).toBe("tab-patcher");
    expect(apply.getAttribute("aria-label")).toBe("Apply Patch");
    fireEvent.click(nav.querySelector("#tab-creator") as HTMLAnchorElement);
    expect(onSelectTab).toHaveBeenCalledWith("creator");
  });

  it("lists every sidebar destination in the phone Menu sheet, Controls last, with Find at its foot", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const sheet = container.querySelector(".menu-sheet") as HTMLElement;
    expect(sheet.getAttribute("aria-label")).toBe("Menu");
    expect(sheet.hasAttribute("hidden")).toBe(true);
    expect(rowsOf(sheet)).toEqual([]);

    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);

    expect(rowsOf(sheet).toSorted()).toEqual(
      [
        ...rowsOf(container.querySelector(".side-nav")),
        "GitHub",
        "Support the project",
        "Settings",
        "Offline app",
        "Theme",
        "Accent",
      ].toSorted(),
    );
    expect(Array.from(sheet.querySelectorAll(".nav-group-label")).map((heading) => heading.textContent)).toEqual([
      "Patches",
      "ROMs",
      "Files",
      "Project",
      "App",
    ]);
    // Menu opens for browsing: the cursor stays out of its Find box, so the keyboard stays down.
    const find = sheet.querySelector(".find-palette.is-embedded .find-input");
    expect(find).toBeTruthy();
    expect(document.activeElement).not.toBe(find);
    // A tile too narrow for its full label shows the short one and keeps the full one as its name.
    const offline = sheet.querySelector('[data-nav="status"]') as HTMLElement;
    expect(offline.querySelector(".nav-row-short")?.textContent).toBe("Offline");
    expect(offline.getAttribute("aria-label")).toBe("Offline app");
    expect(sheet.querySelector(".find-empty")).toBeNull();
    expect(sheet.querySelector(".sub-status")).toBeNull();
    expect(container.querySelector(".phone-runtime .sub-status-text")?.textContent).toBe(
      container.querySelector(".desktop-runtime .sub-status-text")?.textContent,
    );
  });

  it("docks the workflows, then Menu, which reads Close while its sheet is open", () => {
    const onSelectTab = vi.fn();
    const onOpenSettings = vi.fn();
    const { container } = render(
      withSettings(<Masthead {...mastheadProps} onOpenSettings={onOpenSettings} onSelectTab={onSelectTab} />),
    );
    const dockNav = container.querySelector(".dock") as HTMLElement;
    const slots = Array.from(dockNav.querySelectorAll(".dock-tab"));
    expect(slots.map((slot) => slot.textContent)).toEqual(["Apply", "Create", "Test", "Menu"]);
    expect(slots[0]?.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector(".phone-runtime .sub-status")).toBeTruthy();
    expect(container.querySelector(".dock-find")).toBeNull();

    const menu = container.querySelector(".dock-menu") as HTMLButtonElement;
    const sheet = container.querySelector(".menu-sheet") as HTMLElement;
    expect(menu.getAttribute("aria-label")).toBe("Menu");
    expect(menu.getAttribute("aria-controls")).toBe(sheet.id);
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(sheet.hidden).toBe(false);
    // The way out sits where the way in was.
    expect(menu.textContent).toBe("Close");
    expect(menu.getAttribute("aria-label")).toBe("Close");
    // Clicking it again closes the sheet; so does Escape.
    fireEvent.click(menu);
    expect(sheet.hidden).toBe(true);
    fireEvent.click(menu);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(sheet.hidden).toBe(true);

    fireEvent.click(dockNav.querySelector('[data-mode="test"]') as HTMLAnchorElement);
    expect(onSelectTab).toHaveBeenCalledWith("test");

    // Settings in the sheet closes it and opens the console; the dock has no slot of its own for it.
    expect(dockNav.querySelector(".dock-app")).toBeNull();
    fireEvent.click(menu);
    fireEvent.click(sheet.querySelector('[data-nav="settings"]') as HTMLButtonElement);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(sheet.hidden).toBe(true);
    expect(menu.textContent).toBe("Menu");
  });

  it("closes a header popover when the sheet opens, so Escape goes to the sheet", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    // Keyboard activation fires click with no pointerdown. Nothing else closes
    // the popover, which would paint over the sheet.
    fireEvent.click(container.querySelector('.shell-head-tools .tool[aria-label^="Theme"]') as HTMLButtonElement);
    expect(container.querySelector('.shell-head-tools [role="menuitemradio"]')).toBeTruthy();
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const sheet = container.querySelector(".menu-sheet") as HTMLElement;
    expect(sheet.hidden).toBe(false);
    expect(container.querySelector('.shell-head-tools [role="menuitemradio"]')).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(sheet.hidden).toBe(true);
  });

  it("spends Escape on the sheet's own popover before closing the sheet", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const sheet = container.querySelector(".menu-sheet") as HTMLElement;
    fireEvent.click(sheet.querySelector('.tool[aria-label^="Theme"]') as HTMLButtonElement);
    expect(sheet.querySelector('[role="menuitemradio"]')).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(sheet.querySelector('[role="menuitemradio"]')).toBeNull();
    expect(sheet.hidden).toBe(false);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(sheet.hidden).toBe(true);
  });

  it("places the Menu sheet by the visible area only while the keyboard is up", () => {
    const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    vi.stubGlobal("innerHeight", 800);
    const { style } = document.documentElement;
    const resize = (next: Partial<typeof viewport>) => {
      Object.assign(viewport, next);
      viewport.dispatchEvent(new Event("resize"));
    };
    try {
      const { container } = render(withSettings(<Masthead {...mastheadProps} />));
      const menu = container.querySelector(".dock-menu") as HTMLButtonElement;
      fireEvent.click(menu);
      expect(style.getPropertyValue("--keyboard-inset")).toBe("");
      // iOS pans the page, so only 20px of the layout viewport stays covered.
      resize({ height: 460, offsetTop: 320 });
      expect(style.getPropertyValue("--keyboard-inset")).toBe("20px");
      expect(style.getPropertyValue("--keyboard-view-height")).toBe("460px");
      // Pinch zoom shrinks the visual viewport without a keyboard.
      resize({ height: 400, offsetTop: 0, scale: 2 });
      expect(style.getPropertyValue("--keyboard-inset")).toBe("");
      resize({ height: 460, offsetTop: 320, scale: 1 });
      fireEvent.click(menu);
      expect(style.getPropertyValue("--keyboard-inset")).toBe("");
      expect(style.getPropertyValue("--keyboard-view-height")).toBe("");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("closes the Menu sheet when a row inside it routes", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onSelectTab={onSelectTab} />));
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const sheet = container.querySelector(".menu-sheet") as HTMLElement;
    fireEvent.click(sheet.querySelector('.nav-row[href="trim"]') as HTMLAnchorElement);
    expect(onSelectTab).toHaveBeenCalledWith("trim");
    expect(sheet.hidden).toBe(true);
  });

  it("omits alpha workflows from both layouts while the setting is off unless currently active", () => {
    const { container, unmount } = render(
      <RomWeaverSettingsProvider settings={{ alphaToolsEnabled: false }}>
        <Masthead {...mastheadProps} />
      </RomWeaverSettingsProvider>,
    );
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    for (const nav of [".side-nav", ".menu-sheet"]) {
      const labels = rowsOf(container.querySelector(nav));
      expect(labels).not.toContain("Trim");
      expect(labels).toContain("PPF undo");
      expect(labels).not.toContain("Save Editor");
      expect(labels).toContain("Apply");
      expect(container.querySelector(`${nav} .nav-row[href="trim"]`)).toBeNull();
      expect(container.querySelector(`${nav} h1, ${nav} h2, ${nav} h3`)).toBeNull();
    }
    unmount();
    const { container: activeAlpha } = render(
      <RomWeaverSettingsProvider settings={{ alphaToolsEnabled: false }}>
        <Masthead {...mastheadProps} currentTab="trim" />
      </RomWeaverSettingsProvider>,
    );
    expect(activeAlpha.querySelector('.side-nav .nav-row[href="trim"]')).not.toBeNull();
  });

  it("wears a ALPHA chip beside the name it qualifies", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const trim = container.querySelector('.side-nav .nav-row[href="trim"]') as HTMLElement;
    expect(trim.querySelector(".nav-alpha")?.getAttribute("data-label")).toBe("Alpha");
    // The chip follows the label rather than being pushed to the row's edge.
    expect(trim.querySelector(".nav-row-label")?.nextElementSibling?.classList.contains("nav-alpha")).toBe(true);
  });

  it("roots the What's new link on every page", () => {
    for (const currentTab of ["docs", "", "patcher"]) {
      const { container, unmount } = render(withSettings(<Masthead {...mastheadProps} currentTab={currentTab} />));
      fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
      expect(container.querySelector('.menu-sheet a[href="/whats-new"]'), currentTab).not.toBeNull();
      expect(container.querySelector('.menu-sheet a[href="whats-new"]'), currentTab).toBeNull();
      unmount();
    }
  });

  it("keeps every workflow row a real link so a modified click opens it normally", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onSelectTab={onSelectTab} />));
    const row = container.querySelector('.side-nav .nav-row[href="/whats-new"]') as HTMLAnchorElement;
    expect(row.getAttribute("href")).toBe("/whats-new");
    fireEvent.click(row, { ctrlKey: true });
    expect(onSelectTab).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(onSelectTab).toHaveBeenCalledWith("whats-new");
  });

  it("marks the current tool page in the nav, including a view with no dock slot", () => {
    for (const [view, label] of [
      ["trim", "Trim"],
      ["whats-new", "What\u2019s new"],
    ] as const) {
      const { container, unmount } = render(withSettings(<Masthead {...mastheadProps} currentTab={view} />));
      const current = container.querySelector('.side-nav [aria-current="page"]') as HTMLElement;
      expect(current.querySelector(".nav-row-label")?.textContent ?? current.textContent).toBe(label);
      // No dock slot claims to be the current page when the view is not docked.
      expect(container.querySelector('.dock [aria-current="page"]')).toBeNull();
      unmount();
    }
  });

  it("marks Overview in the dedicated Docs navigation", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} currentTab="docs" />));
    const side = container.querySelector(".side-nav") as HTMLElement;
    expect(side.querySelector('.guide-nav [aria-current="page"]')?.textContent).toBe("Overview");
    expect(side.querySelector(".docs-rail-back")?.getAttribute("aria-label")).toBe("Back to tools");
    expect(container.querySelector(".dock")).not.toBeNull();
    expect(container.querySelector(".guide-nav")).not.toBeNull();
  });

  it("puts project links before the separator and device controls after it in the top bar and the phone header", () => {
    const onOpenSettings = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onOpenSettings={onOpenSettings} />));
    const names = (scope: string) =>
      Array.from(container.querySelectorAll(`${scope} .tool`)).map((tool) => tool.getAttribute("aria-label"));
    const expected = [
      "View source on GitHub",
      "Support the project",
      "Saving an offline copy",
      "Theme: Match system",
      "Accent: Madder",
      "Settings",
    ];
    expect(names(".topbar-tools")).toEqual(expected);
    expect(names(".shell-head-tools")).toEqual(expected);
    for (const scope of [".topbar-tools", ".shell-head-tools"]) {
      const tools = container.querySelector(scope) as HTMLElement;
      const separator = tools.querySelector(".tool-separator");
      const previous = separator?.previousElementSibling;
      const previousTools = previous?.matches(".tool")
        ? [previous]
        : Array.from(previous?.querySelectorAll(".tool") ?? []);
      const previousTool = previousTools.at(-1);
      expect(previousTool?.getAttribute("aria-label")).toBe("Support the project");
      expect(separator?.nextElementSibling?.querySelector(".tool")?.getAttribute("aria-label")).toBe(
        "Saving an offline copy",
      );
      const docs = tools.querySelector('[aria-label="Docs"]');
      expect(docs).toBeNull();
    }
    fireEvent.click(container.querySelector('.topbar-tools .tool[aria-label="Settings"]') as HTMLButtonElement);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    // Find belongs to the top bar, and no destination is listed twice there.
    expect(container.querySelector(".topbar .topbar-find")).toBeTruthy();
    expect(container.querySelector(".topbar .nav-row")).toBeNull();
  });

  it("offers theme as three named choices rather than a cycle", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    const theme = container.querySelector('.topbar-tools .tool[aria-label^="Theme"]') as HTMLButtonElement;
    expect(theme.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(theme);
    const items = Array.from(container.querySelectorAll('.topbar-tools [role="menuitemradio"]'));
    expect(items.map((item) => item.firstChild?.nextSibling?.textContent)).toEqual(["Light", "Dark", "Match system"]);
    // "Match system" says which theme that currently resolves to.
    expect(items[2]?.querySelector(".tool-pop-note")?.textContent).toBeTruthy();
    fireEvent.click(items[0] as HTMLButtonElement);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(container.querySelector('.topbar-tools [role="menu"]')).toBeNull();
  });

  it("opens only the accent picker that was pressed", () => {
    const onAccentChange = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onAccentChange={onAccentChange} />));
    const button = container.querySelector(".topbar-tools .accent-tool") as HTMLButtonElement;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".accent-tray")).toBeNull();
    fireEvent.click(button);
    const swatches = Array.from(container.querySelectorAll<HTMLInputElement>(".topbar-tools .accent-tray input"));
    expect(swatches.length).toBe(6);
    // Four copies of the pair are on the page: the chrome copy and the nav copy
    // of each layout. A key of "accent" alone opened every one of them at once.
    expect(container.querySelectorAll(".accent-tray").length).toBe(1);
    expect(swatches.filter((swatch) => swatch.checked).map((swatch) => swatch.value)).toEqual(["madder"]);
    fireEvent.click(swatches[1] as HTMLInputElement);
    expect(onAccentChange).toHaveBeenCalledWith("woad");
    // stays open so a second lot can be compared without reopening
    expect(container.querySelector(".accent-tray")).toBeTruthy();
  });

  it("gives every accent picker its own radio group, so the copies never join", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const names = Array.from(container.querySelectorAll<HTMLButtonElement>(".accent-tool")).map((button) => {
      fireEvent.click(button);
      const input = container.querySelector<HTMLInputElement>(".accent-tray input");
      fireEvent.click(button);
      return input?.name;
    });
    // One shared name would make the pickers one radio group and leave only one
    // of them able to show a choice.
    // The top bar, phone header and Menu sheet each carry one; the sidebar does not.
    expect(names.length).toBe(3);
    expect(new Set(names).size).toBe(3);
  });

  it("keeps top-bar controls out of the sidebar App group and puts them in the phone Menu sheet", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    expect(container.querySelector(".nav-appearance")).toBeNull();
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const device = Array.from(container.querySelectorAll(".side-nav .nav-group")).find(
      (group) => group.querySelector(".nav-group-label")?.textContent === "App",
    );
    expect(Array.from(device?.querySelectorAll(".nav-row-label") ?? []).map((label) => label.textContent)).toEqual([
      "Saves & storage",
      "Logs",
    ]);
    const sheetDevice = Array.from(container.querySelectorAll(".menu-sheet .nav-group")).find(
      (group) => group.querySelector(".nav-group-label")?.textContent === "App",
    );
    expect(Array.from(sheetDevice?.querySelectorAll(".nav-row-label") ?? []).map((label) => label.textContent)).toEqual(
      ["Settings", "Offline app", "Saves & storage", "Logs", "Theme", "Accent"],
    );
    expect(container.querySelector(".menu-sheet .accent-tool")).not.toBeNull();
    expect(container.querySelector(".shell-head-tools .accent-tool")).not.toBeNull();
    expect(container.querySelector(".menu-sheet .sub-status")).toBeNull();
    expect(container.querySelector(".phone-runtime .sub-status-text")?.textContent).toBe(
      container.querySelector(".desktop-runtime .sub-status-text")?.textContent,
    );
  });

  it("ends the Controls group with About when the console can open it", () => {
    const onOpenAbout = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onOpenAbout={onOpenAbout} />));
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const app = Array.from(container.querySelectorAll("#menu-sheet .nav-group")).find(
      (group) => group.querySelector(".nav-group-label")?.textContent === "App",
    );
    expect(rowsOf(app ?? null)).toEqual([
      "Settings",
      "Offline app",
      "Saves & storage",
      "Logs",
      "About",
      "Theme",
      "Accent",
    ]);
    fireEvent.click(
      Array.from(app?.querySelectorAll<HTMLElement>(".nav-row") ?? []).find(
        (row) => row.textContent === "About",
      ) as HTMLElement,
    );
    expect(onOpenAbout).toHaveBeenCalledTimes(1);
  });

  it("commits an appearance choice from the phone Menu sheet copy too", () => {
    const onAccentChange = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onAccentChange={onAccentChange} />));
    // A press inside the copy the phone layout shows must not count as an
    // outside press: that closed the popover on pointerdown, so the click
    // never reached the choice and nothing was ever committed.
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const tile = container.querySelector(".menu-sheet .accent-tool") as HTMLButtonElement;
    fireEvent.click(tile);
    const swatch = container.querySelectorAll<HTMLInputElement>(".menu-sheet .accent-tray input")[1];
    fireEvent.pointerDown(swatch as HTMLInputElement);
    expect(container.querySelector(".menu-sheet .accent-tray")).toBeTruthy();
    fireEvent.click(swatch as HTMLInputElement);
    expect(onAccentChange).toHaveBeenCalledWith("woad");
  });

  it("keeps a row's accessible name containing the label it shows", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    for (const row of container.querySelectorAll<HTMLElement>(".side-nav .nav-row")) {
      const visible = row.querySelector(".nav-row-label")?.textContent ?? "";
      // WCAG 2.5.3: a speech user says what they can read, so the accessible
      // name has to contain it. A rail label that is not part of the full
      // label ("Quick" in "Long workflow name") keeps its visible text.
      expect((row.getAttribute("aria-label") ?? visible).toLowerCase()).toContain(visible.toLowerCase());
    }
    expect(container.querySelector('.nav-row[href="save-editor"]')?.getAttribute("aria-label")).toBeNull();
    expect(container.querySelector('.nav-row[href="short-name"]')?.getAttribute("aria-label")).toBeNull();
  });

  it("closes an open picker on Escape", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));
    fireEvent.click(container.querySelector(".topbar-tools .accent-tool") as HTMLButtonElement);
    expect(container.querySelector(".accent-tray")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(container.querySelector(".accent-tray")).toBeNull();
  });

  it("carries the build and runtime state in the identity block", () => {
    const onOpenWhatsNew = vi.fn();
    const onOpenStatus = vi.fn();
    const { container, rerender } = render(
      withSettings(
        <Masthead
          {...mastheadProps}
          commitsSinceVersion={3}
          dirty
          onOpenWhatsNew={onOpenWhatsNew}
          offlineProgress={{ cachedBytes: 1, ready: true, totalBytes: 1 }}
          onOpenStatus={onOpenStatus}
          serviceWorkerStatus="active"
        />,
      ),
    );
    const buildTag = container.querySelector(".build-tag .sub-link") as HTMLButtonElement;
    expect(buildTag.textContent).toBe("v1.2.3+3*");
    // It navigates to the What's new page; it opens no dialog.
    expect(buildTag.hasAttribute("aria-haspopup")).toBe(false);
    fireEvent.click(buildTag);
    expect(onOpenWhatsNew).toHaveBeenCalledTimes(1);

    const desktopStatus = container.querySelector(".desktop-runtime .sub-status") as HTMLElement;
    expect(desktopStatus.tagName).toBe("BUTTON");
    expect(desktopStatus.getAttribute("aria-haspopup")).toBe("dialog");
    expect(desktopStatus.hasAttribute("tabindex")).toBe(false);
    const status = container.querySelector(".phone-runtime .sub-status") as HTMLButtonElement;
    // a service worker controlling this page is `active`; `ready` is the cache
    // that is only standing by for the next load
    expect(status.dataset.sw).toBe("active");
    expect(status.getAttribute("aria-label")).toBe("Offline active");
    // The state is a word, not a lone glyph.
    expect(status.querySelector(".sub-status-text")?.textContent).toBe("Offline active");
    expect(container.querySelector(".dock-menu")?.getAttribute("aria-label")).toBe("Menu");
    fireEvent.click(status);
    expect(onOpenStatus).toHaveBeenCalledTimes(1);

    rerender(
      withSettings(
        <Masthead
          {...mastheadProps}
          offlineProgress={{ cachedBytes: 25, ready: false, totalBytes: 100 }}
          serviceWorkerStatus="active"
        />,
      ),
    );
    expect(container.querySelector(".sub-status-percent")?.textContent).toBe("25%");
    expect(container.querySelector(".header-runtime .sw-progress-ring-text")?.textContent).toBe("25");
    // The chip owns the percent; the wording beside it MUST NOT repeat it.
    expect(container.querySelector(".sub-status-text")?.textContent).toBe("Saving an offline copy");
    // The accessible name replaces the chip rather than adding to it, so it is
    // the one place that still has to carry the number.
    expect(container.querySelector(".sub-status")?.getAttribute("aria-label")).toBe("Saving an offline copy: 25%");
    expect(container.querySelector(".install-rule")).toBeNull();

    rerender(withSettings(<Masthead {...mastheadProps} serviceWorkerStatus="off" />));
    expect(container.querySelector(".sub-status")?.getAttribute("data-sw")).toBe("disabled");
    // an available update outranks every other runtime state
    rerender(
      withSettings(
        <Masthead {...mastheadProps} onOpenStatus={onOpenStatus} serviceWorkerStatus="active" updateReady />,
      ),
    );
    expect(container.querySelector(".sub-status")?.getAttribute("data-sw")).toBe("update");
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    const statusRow = Array.from(container.querySelectorAll<HTMLButtonElement>(".menu-sheet button.nav-row")).find(
      (row) => row.querySelector(".nav-row-label")?.firstChild?.textContent === "Offline app",
    ) as HTMLButtonElement;
    expect(statusRow.querySelector(".nav-row-label")?.firstChild?.textContent).toBe("Offline app");
    expect(statusRow.querySelector(".nav-row-state")).toBeNull();
    fireEvent.click(statusRow);
    expect(onOpenStatus).toHaveBeenCalledTimes(2);
  });

  it("shows the offline-copy opt-out in the masthead status", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ offlineCopyEnabled: false }}>
        <Masthead
          {...mastheadProps}
          offlineProgress={{ cachedBytes: 1, ready: true, totalBytes: 1 }}
          serviceWorkerStatus="active"
        />
      </RomWeaverSettingsProvider>,
    );
    const status = container.querySelector(".sub-status");
    expect(status?.getAttribute("data-sw")).toBe("online");
    expect(status?.getAttribute("aria-label")).toBe("Offline copy disabled");
  });

  it.each([
    ["disabled", "Unsupported"],
    ["online", "Disabled"],
    ["installing", "Downloading"],
    ["update", "Update"],
    ["ready", "Ready"],
    ["active", "Ready"],
  ] as const)("shows %s as %s beside the version", (state, label) => {
    const { container } = render(
      withSettings(
        <Masthead
          {...mastheadProps}
          offlineProgress={{ cachedBytes: 40, ready: false, totalBytes: 100 }}
          previewRuntimeState={state}
          previewVersionStatus
        />,
      ),
    );
    const row = container.querySelector(".title-build-row") as HTMLElement;
    expect(row.querySelector(".build-tag")?.textContent).toBe("v1.2.3");
    expect(row.querySelector(".sub-status-text")?.textContent).toBe(label);
    expect(row.querySelector(".sub-status")?.getAttribute("data-sw")).toBe(state);
    expect(container.querySelector(".brand-copy .build-facts")).toBeNull();
  });

  it.each([
    ["stable", undefined, "v1.2.3"],
    ["channel", "Nightly", "v1.2.3n"],
  ])(
    "prerenders the %s build tag without its version, then shows it once hydrated",
    async (_name, channelBadge, text) => {
      const masthead = withSettings(<Masthead {...mastheadProps} channelBadge={channelBadge} />);
      const container = document.createElement("div");
      container.innerHTML = renderToString(masthead);
      document.body.append(container);
      expect(container.innerHTML).not.toContain("1.2.3");
      expect(container.querySelector(".build-tag")).not.toBeNull();
      const recover = vi.fn();
      let root: ReturnType<typeof hydrateRoot>;
      await act(async () => {
        root = hydrateRoot(container, masthead, { onRecoverableError: recover });
      });
      expect(container.querySelector(".build-tag")?.textContent).toContain(text);
      expect(recover).not.toHaveBeenCalled();
      await act(async () => root.unmount());
      container.remove();
    },
  );

  it("links pull request build tags to their pull request and channels to What's new", () => {
    const { container, getByRole, rerender } = render(
      withSettings(<Masthead {...mastheadProps} channelBadge="pr-123" />),
    );
    const badge = getByRole("link", { name: "Pull request preview, PR #123, v1.2.3" });
    expect(badge.classList.contains("channel-badge")).toBe(true);
    expect(badge.getAttribute("data-channel")).toBe("pr");
    expect(badge.getAttribute("href")).toBe("https://example.com/repo/pull/123");
    expect(badge.getAttribute("target")).toBe("_blank");
    expect(badge.querySelector(".tag-extra")?.textContent).toBe(" / v1.2.3");

    rerender(withSettings(<Masthead {...mastheadProps} channelBadge="nightly" />));
    const channel = container.querySelector(".channel-badge") as HTMLButtonElement;
    expect(channel.tagName).toBe("BUTTON");
    expect(channel.getAttribute("data-channel")).toBe("nightly");
    expect(channel.getAttribute("aria-label")).toBe("Nightly build, v1.2.3n");
    expect(channel.querySelector(".tag-channel")).toBeNull();
    expect(channel.textContent).toBe("v1.2.3n");

    rerender(withSettings(<Masthead {...mastheadProps} channelBadge="beta" />));
    const beta = container.querySelector(".channel-badge") as HTMLButtonElement;
    expect(beta.querySelector(".tag-channel")).toBeNull();
    expect(beta.textContent).toBe("v1.2.3b");

    rerender(withSettings(<Masthead {...mastheadProps} channelBadge="dev" />));
    const dev = container.querySelector(".channel-badge") as HTMLButtonElement;
    expect(dev.querySelector(".tag-channel")).toBeNull();
    expect(dev.textContent).toBe("v1.2.3d");

    rerender(withSettings(<Masthead {...mastheadProps} channelBadge="dev" commitsSinceVersion={3} dirty />));
    expect((container.querySelector(".channel-badge") as HTMLButtonElement).textContent).toBe("v1.2.3d+3*");
  });

  it("preloads the Log dialog when Menu is about to open", () => {
    const onPreloadLog = vi.fn();
    const { container } = render(withSettings(<Masthead {...mastheadProps} onPreloadLog={onPreloadLog} />));
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    expect(onPreloadLog).toHaveBeenCalledTimes(1);
  });
  it("gives the one update nudge to a displayed header chip, never to a rail glyph", async () => {
    // The phone chip has no box on desktop, and a rail glyph in a visibility:hidden level still has one, as on docs pages.
    const rects = vi.spyOn(SVGElement.prototype, "getClientRects").mockImplementation(function (this: SVGElement) {
      return (this.closest(".phone-runtime") ? [] : [new DOMRect()]) as unknown as DOMRectList;
    });
    try {
      vi.resetModules();
      const { Masthead: FreshMasthead } = await import("../../../src/webapp/components/shell.tsx");
      const { container } = render(
        withSettings(<FreshMasthead {...mastheadProps} serviceWorkerStatus="active" updateReady />),
      );
      await waitFor(() => expect(container.querySelectorAll("svg[data-nudge]").length).toBe(1));
      expect(container.querySelector(".nav-runtime svg[data-nudge]")).toBeNull();
      expect(container.querySelector(".desktop-runtime .sub-status svg[data-nudge]")).not.toBeNull();
    } finally {
      rects.mockRestore();
    }
  });
});

describe("Masthead with unread news", () => {
  const dotOwners = (container: HTMLElement) =>
    Array.from(container.querySelectorAll(".news-dot")).map((dot) => dot.parentElement as HTMLElement);

  it.each([
    ["the plain version chip", undefined, ".build-tag .sub-link", "1.2.3, updated since your last visit"],
    ["the channel chip", "nightly", ".build-tag .channel-badge", ", updated since your last visit"],
  ])("marks %s and names the news", (_name, channelBadge, selector, nameEnd) => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} channelBadge={channelBadge} hasNews />));

    const chip = container.querySelector(selector) as HTMLElement;
    expect(chip.querySelector(".news-dot[aria-hidden='true']")).not.toBeNull();
    expect(chip.getAttribute("aria-label")?.endsWith(nameEnd)).toBe(true);
    expect(chip.getAttribute("aria-label")).toContain(chip.textContent ?? "");
  });

  it("marks the What's new entry in the sidebar and the phone Menu, and nothing else", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} hasNews />));
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);

    for (const nav of [".side-nav", ".menu-sheet"]) {
      const entry = container.querySelector(`${nav} [data-nav="whats-new"], ${nav} #tab-whats-new`) as HTMLElement;
      expect(entry.querySelector(".news-dot[aria-hidden='true']"), nav).not.toBeNull();
      expect(entry.getAttribute("aria-label"), nav).toBe("What\u2019s new, updated since your last visit");
    }
    // The chip, plus the entry in each of the two layouts.
    expect(dotOwners(container)).toHaveLength(3);
  });

  it("leaves the PR preview tag alone, since it links to the pull request", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} channelBadge="pr-123" hasNews />));

    expect(container.querySelector(".build-tag .news-dot")).toBeNull();
  });

  it("marks and renames nothing without news", () => {
    const { container } = render(withSettings(<Masthead {...mastheadProps} />));

    expect(container.querySelector(".news-dot")).toBeNull();
    expect(container.querySelector("#tab-whats-new")?.getAttribute("aria-label")).toBeNull();
    expect(container.querySelector(".build-tag .sub-link")?.getAttribute("aria-label")).toBeNull();
  });
});

describe("Reveal", () => {
  it("drives the CSS slide via hidden + is-open", () => {
    const { container, rerender } = render(<Reveal open={false}>banner</Reveal>);
    const reveal = container.querySelector(".reveal") as HTMLElement;
    expect(reveal.hidden).toBe(true);
    expect(reveal.classList.contains("is-open")).toBe(false);
    rerender(<Reveal open>banner</Reveal>);
    expect(reveal.hidden).toBe(false);
    expect(reveal.classList.contains("is-open")).toBe(true);
  });
});
