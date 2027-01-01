// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { Masthead } from "../../../src/webapp/components/shell.tsx";
import type { WorkflowTab } from "../../../src/webapp/components/shell.tsx";

const identifyMocks = vi.hoisted(() => ({
  lookupExpectedRom: vi.fn(),
  searchExpectedRomTitles: vi.fn(),
}));

vi.mock("../../../src/lib/apply/expected-rom-lookup.ts", () => identifyMocks);

// Find imports the guide index on the first search, which under load takes longer than `waitFor` allows.
beforeAll(() => Promise.all([import("virtual:rom-weaver-docs"), import("virtual:rom-weaver-docs-search")]));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  identifyMocks.lookupExpectedRom.mockReset();
  identifyMocks.searchExpectedRomTitles.mockReset();
});

const withSettings = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);

const TABS = [
  {
    dock: true,
    group: "patches",
    href: "apply-patch",
    icon: <svg aria-hidden="true" />,
    id: "patcher",
    label: "Apply Patch",
  },
  { group: "patches", href: "weave", icon: <svg aria-hidden="true" />, id: "weave", label: "Weaves" },
  {
    dock: true,
    group: "patches",
    href: "create-rom-patch",
    icon: <svg aria-hidden="true" />,
    id: "creator",
    label: "Create Patch",
  },
  { dock: true, group: "roms", href: "test-rom", icon: <svg aria-hidden="true" />, id: "test", label: "Test ROM" },
] satisfies WorkflowTab[];

const props = {
  currentTab: "patcher",
  githubHref: "https://example.com/repo",
  homeHref: "/apply",
  onOpenWhatsNew: () => undefined,
  onOpenLog: () => undefined,
  onOpenSettings: () => undefined,
  onOpenStatus: () => undefined,
  onSelectTab: () => undefined,
  tabs: TABS,
  version: "1.2.3",
};

const findInput = (container: HTMLElement) => container.querySelector(".find-input") as HTMLInputElement;

describe("Find", () => {
  it("hides alpha tools while the alpha-tools setting is off, and ignores the shortcut behind a modal", () => {
    const tabs = [
      ...TABS,
      {
        alpha: true,
        group: "roms" as const,
        href: "trim-rom",
        icon: <svg aria-hidden="true" />,
        id: "trim",
        label: "Trim ROM",
      },
    ];
    const { container, getByRole } = render(
      <RomWeaverSettingsProvider settings={{ alphaToolsEnabled: false }}>
        <Masthead {...props} tabs={tabs} />
      </RomWeaverSettingsProvider>,
    );
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    const labels = Array.from(getByRole("listbox", { name: "Find" }).querySelectorAll(".find-label")).map(
      (label) => label.textContent,
    );
    expect(labels).not.toContain("Trim ROM");
    fireEvent.keyDown(findInput(container), { key: "Escape" });

    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    fireEvent.keyDown(document, { key: "/" });
    expect(container.querySelector(".find-palette")).toBeNull();
    dialog.remove();
  });

  it("opens from the top bar field with the browse list and focus in the box", () => {
    const { container, getByRole } = render(withSettings(<Masthead {...props} />));
    expect(container.querySelector(".find-palette")).toBeNull();
    // Find is a search field in the top bar, never a destination in the nav.
    expect(container.querySelector('.side-nav [aria-haspopup="dialog"]')).toBeNull();
    expect(container.querySelector(".topbar .topbar-find")).not.toBeNull();

    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);

    expect(document.activeElement).toBe(findInput(container));
    const options = getByRole("listbox", { name: "Find" }).querySelectorAll('[role="option"]');
    expect(options[0]?.textContent).toContain("Apply Patch");
    expect(Array.from(options).map((option) => option.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("Offline app"), expect.stringContaining("Settings")]),
    );
  });

  it("opens with / or Ctrl+K and closes on Escape, returning focus to the trigger", () => {
    const { container } = render(withSettings(<Masthead {...props} />));
    // A slash typed into a field is text, not the shortcut.
    const field = document.createElement("input");
    document.body.append(field);
    fireEvent.keyDown(field, { key: "/" });
    expect(container.querySelector(".find-palette")).toBeNull();
    field.remove();

    fireEvent.keyDown(document, { key: "/" });
    expect(container.querySelector(".find-palette")).not.toBeNull();
    fireEvent.keyDown(findInput(container), { key: "Escape" });
    expect(container.querySelector(".find-palette")).toBeNull();

    fireEvent.keyDown(document, { ctrlKey: true, key: "k" });
    expect(container.querySelector(".find-palette")).not.toBeNull();

    fireEvent.keyDown(findInput(container), { key: "Escape" });

    expect(container.querySelector(".find-palette")).toBeNull();
    expect(document.activeElement?.classList.contains("topbar-find")).toBe(true);
  });

  it("resets the selected result when reopened after a search", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<Masthead {...props} onSelectTab={onSelectTab} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "threads" } });
    fireEvent.keyDown(findInput(container), { key: "ArrowDown" });
    fireEvent.keyDown(findInput(container), { key: "Escape" });
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    expect(findInput(container).value).toBe("");
    expect(container.querySelector(".find-option.is-active")?.textContent).toContain("Apply Patch");
    fireEvent.keyDown(findInput(container), { key: "Enter" });
    expect(onSelectTab).toHaveBeenCalledWith("patcher");
  });

  it("filters as you type and opens a tool with Enter", () => {
    const onSelectTab = vi.fn();
    const { container, getByRole } = render(withSettings(<Masthead {...props} onSelectTab={onSelectTab} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "crea" } });

    const first = getByRole("listbox", { name: "Find" }).querySelector('[role="option"]');
    expect(first?.textContent).toContain("Create Patch");
    expect(first?.querySelector(".find-kind")?.textContent).toBe("Tool");
    fireEvent.keyDown(findInput(container), { key: "Enter" });

    expect(onSelectTab).toHaveBeenCalledWith("creator");
    expect(container.querySelector(".find-palette")).toBeNull();
  });

  it("offers the docs when nothing matches", () => {
    const { container } = render(withSettings(<Masthead {...props} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "zzqqxx" } });
    const link = container.querySelector(".find-empty a");
    expect(link?.textContent).toBe("Browse docs");
    expect(link?.getAttribute("href")).toBe("/docs");
    fireEvent.click(link as HTMLAnchorElement);
    expect(container.querySelector(".find-palette")).toBeNull();
  });

  it("opens an entry page such as Apply cheats by its own link", () => {
    const onSelectTab = vi.fn();
    const { container } = render(
      withSettings(
        <Masthead
          {...props}
          entryLinks={[
            { href: "/apply-cheats", icon: <svg aria-hidden="true" />, id: "apply-cheats", label: "Apply cheats" },
          ]}
          onSelectTab={onSelectTab}
        />,
      ),
    );
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "game genie" } });
    const option = container.querySelector('.find-results a[role="option"]') as HTMLAnchorElement;
    expect(option.getAttribute("href")).toBe("/apply-cheats");
    fireEvent.click(option);
    expect(onSelectTab).not.toHaveBeenCalled();
    expect(container.querySelector(".find-palette")).toBeNull();
  });

  it("highlights the matched text in a result", () => {
    const { container, getByRole } = render(withSettings(<Masthead {...props} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "crea" } });

    const first = getByRole("listbox", { name: "Find" }).querySelector('[role="option"]');
    expect(first?.querySelector(".find-label mark.find-match")?.textContent).toBe("Create");
    expect(first?.querySelector(".find-exact")).toBeNull();
  });

  it("labels a guide that holds the exact flag and puts it first", async () => {
    const { container, getByRole } = render(withSettings(<Masthead {...props} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "--expect-in" } });

    await vi.waitFor(() => {
      const first = getByRole("listbox", { name: "Find" }).querySelector('[role="option"]');
      expect(first?.querySelector(".find-exact")?.textContent).toBe("Exact match");
      expect(first?.querySelector(".find-excerpt mark.find-match")?.textContent).toBe("--expect-in");
    });
  });

  it("moves focus to the main landmark after activating a result", async () => {
    const main = document.createElement("main");
    main.id = "main-content";
    main.tabIndex = -1;
    document.body.append(main);
    try {
      const { container } = render(withSettings(<Masthead {...props} />));
      fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
      fireEvent.change(findInput(container), { target: { value: "crea" } });
      fireEvent.keyDown(findInput(container), { key: "Enter" });

      await vi.waitFor(() => expect(document.activeElement).toBe(main));
    } finally {
      main.remove();
    }
  });

  it("shows a title result and sends it to Identify", async () => {
    vi.useFakeTimers();
    identifyMocks.searchExpectedRomTitles.mockResolvedValueOnce({
      status: "ok",
      titles: [{ name: "Sonic the Hedgehog", platform: "Sega Genesis", slug: "sega-genesis" }],
    });
    const onIdentifyQuery = vi.fn();
    const { container, getByText } = render(withSettings(<Masthead {...props} onIdentifyQuery={onIdentifyQuery} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "sonic" } });
    await act(() => vi.advanceTimersByTimeAsync(300));

    const result = getByText("Sonic the Hedgehog");
    fireEvent.click(result.closest('[role="option"]') as HTMLElement);

    expect(onIdentifyQuery).toHaveBeenCalledWith({
      kind: "title",
      query: "sonic",
      title: { name: "Sonic the Hedgehog", platform: "Sega Genesis", slug: "sega-genesis" },
    });
    expect(result.closest(".find-identify-result")?.classList.contains("identify-search-result-btn")).toBe(true);
    expect(container.querySelector(".find-palette")).toBeNull();
  });

  it("keeps a keyboard selection when identify results arrive", async () => {
    vi.useFakeTimers();
    identifyMocks.searchExpectedRomTitles.mockResolvedValueOnce({
      status: "ok",
      titles: [{ name: "Checksum Hero", platform: "Test System", slug: "test-system" }],
    });
    const { container } = render(withSettings(<Masthead {...props} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "checksum" } });
    fireEvent.keyDown(findInput(container), { key: "ArrowDown" });
    const selectedBefore = container.querySelector('[role="option"][aria-selected="true"]')?.textContent;

    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(container.querySelector('[role="option"][aria-selected="true"]')?.textContent).toBe(selectedBefore);
    expect(container.querySelector(".find-results")?.textContent).toContain("Checksum Hero");
    const options = [...container.querySelectorAll('[role="option"]')];
    expect(options.length).toBeGreaterThan(1);
    expect(options.at(-1)?.textContent).toContain("Checksum Hero");
    expect(options.slice(0, -1).every((option) => !option.classList.contains("is-identify"))).toBe(true);
  });

  it("opens the weave page", () => {
    const onSelectTab = vi.fn();
    const { container, getByRole } = render(withSettings(<Masthead {...props} onSelectTab={onSelectTab} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "weave" } });

    const first = getByRole("listbox", { name: "Find" }).querySelector('[role="option"]');
    expect(first?.textContent).toContain("Weave Patches");
    fireEvent.keyDown(findInput(container), { key: "Enter" });

    expect(onSelectTab).toHaveBeenCalledWith("weave");
  });

  it("uses the guide link for a CLI-only command", () => {
    const onSelectTab = vi.fn();
    const { container, getByRole } = render(withSettings(<Masthead {...props} onSelectTab={onSelectTab} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "inspect" } });

    const guide = getByRole("listbox", { name: "Find" }).querySelector('a[role="option"]') as HTMLAnchorElement;
    expect(guide.getAttribute("href")).toBe("/docs/identify-and-hash-files");
    fireEvent.click(guide);

    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it("deep-links a setting through the field handler", () => {
    const onOpenSettingsField = vi.fn();
    const { container, getByRole } = render(
      withSettings(<Masthead {...props} onOpenSettingsField={onOpenSettingsField} />),
    );
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "threads" } });

    const option = getByRole("listbox", { name: "Find" }).querySelector('button[role="option"]') as HTMLElement;
    expect(option.querySelector(".find-kind")?.textContent).toBe("Setting");
    fireEvent.click(option);

    expect(onOpenSettingsField).toHaveBeenCalledWith("settings-worker-threads");
  });

  it("lives at the foot of the phone Tools sheet, replacing the floating palette", () => {
    const { container } = render(withSettings(<Masthead {...props} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    expect(container.querySelector("#find-palette")).not.toBeNull();

    // Opening Menu closes the floating palette; its own box waits for a tap, so the keyboard stays down.
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    expect(container.querySelector("#find-palette")).toBeNull();
    const embedded = container.querySelector("#menu-sheet .find-palette.is-embedded") as HTMLElement;
    expect(embedded.getAttribute("role")).toBe("search");
    expect(document.activeElement).not.toBe(embedded.querySelector(".find-input"));
    expect(container.querySelector(".dock-find")).toBeNull();

    // Empty, the box shows the sheet's nav and points at no options.
    const input = embedded.querySelector(".find-input") as HTMLInputElement;
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.hasAttribute("aria-activedescendant")).toBe(false);
    expect(input.hasAttribute("aria-controls")).toBe(false);
    expect(embedded.querySelector('[role="status"]')?.textContent).toBe("");
    // Whitespace is not a query, so the nav stays.
    fireEvent.change(input, { target: { value: "  " } });
    expect(embedded.hasAttribute("data-has-query")).toBe(false);
    fireEvent.change(input, { target: { value: "apply" } });
    expect(embedded.hasAttribute("data-has-query")).toBe(true);
    expect(input.getAttribute("aria-expanded")).toBe("true");

    // Closing the sheet takes its Find box with it.
    fireEvent.click(container.querySelector(".dock-menu") as HTMLButtonElement);
    expect(container.querySelector("#menu-sheet .find-palette")).toBeNull();
  });
});
