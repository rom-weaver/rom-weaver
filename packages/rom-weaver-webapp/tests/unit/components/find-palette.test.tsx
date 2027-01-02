// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { Masthead } from "../../../src/webapp/components/shell.tsx";
import type { WorkflowTab } from "../../../src/webapp/components/shell.tsx";
import * as findIndex from "../../../src/webapp/find-index.ts";
import { requestFind } from "../../../src/webapp/find-scope.ts";

const identifyMocks = vi.hoisted(() => ({
  lookupExpectedRom: vi.fn(),
  searchExpectedRomByName: vi.fn(),
  searchExpectedRomTitles: vi.fn(),
}));

vi.mock("../../../src/lib/apply/expected-rom-lookup.ts", () => identifyMocks);

// Find imports the guide index on the first search, which under load takes longer than `waitFor` allows.
beforeAll(() => Promise.all([import("virtual:rom-weaver-docs"), import("virtual:rom-weaver-docs-search")]));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  identifyMocks.lookupExpectedRom.mockReset();
  identifyMocks.searchExpectedRomByName.mockReset();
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

  it("leaves the Enter that commits composed text to the input method", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<Masthead {...props} onSelectTab={onSelectTab} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "crea" } });
    fireEvent.keyDown(findInput(container), { isComposing: true, key: "Enter" });
    fireEvent.keyDown(findInput(container), { key: "Enter", keyCode: 229 });

    expect(onSelectTab).not.toHaveBeenCalled();
    expect(container.querySelector(".find-palette")).not.toBeNull();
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
    const { container } = render(withSettings(<Masthead {...props} onIdentifyQuery={onIdentifyQuery} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "sonic" } });
    await act(() => vi.advanceTimersByTimeAsync(300));

    const result = gameOption(container, "Sonic the Hedgehog");
    expect(result.querySelector(".find-identify-result")?.classList.contains("identify-search-result-btn")).toBe(true);
    identifyMocks.searchExpectedRomByName.mockResolvedValueOnce({ matches: [release("Sonic the Hedgehog (USA)")] });
    await act(async () => fireEvent.click(result));
    expect(onIdentifyQuery).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(gameOption(container, "Sonic the Hedgehog (USA)")));

    expect(onIdentifyQuery).toHaveBeenCalledWith(
      expect.objectContaining({ foundBy: "name", identification: expect.objectContaining({ status: "matched" }) }),
    );
    expect(container.querySelector(".find-palette")).toBeNull();
  });

  it("lists only a title's releases once one is opened from global search", async () => {
    vi.useFakeTimers();
    identifyMocks.searchExpectedRomTitles.mockResolvedValueOnce({
      status: "ok",
      titles: [{ name: "Patch Quest", platform: "Sega Genesis", slug: "sega-genesis" }],
    });
    identifyMocks.searchExpectedRomByName.mockResolvedValueOnce({ matches: [release("Patch Quest (USA)")] });
    const { container } = render(withSettings(<Masthead {...props} />));
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: "patch" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    // The word also names app pages, so there are other rows to drop.
    expect(container.querySelectorAll(".find-option:not(.is-identify)").length).toBeGreaterThan(0);

    await act(async () => fireEvent.click(gameOption(container, "Patch Quest")));

    expect(container.querySelectorAll(".find-option:not(.is-identify)")).toHaveLength(0);
    expect(container.querySelectorAll(".find-option.is-identify")).toHaveLength(1);
  });

  it("does not search again while the arrows move the selection", async () => {
    const searchFind = vi.spyOn(findIndex, "searchFind");
    const { container } = render(withSettings(<Masthead {...props} />));
    fireEvent.keyDown(document, { key: "/" });
    fireEvent.change(findInput(container), { target: { value: "apply" } });
    // Server and identify entries and the guides settle first. Each is a reason to search again.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1000)));
    const searches = searchFind.mock.calls.length;
    expect(searches).toBeGreaterThan(0);
    fireEvent.keyDown(findInput(container), { key: "ArrowDown" });
    fireEvent.keyDown(findInput(container), { key: "ArrowDown" });
    expect(searchFind.mock.calls.length).toBe(searches);
    searchFind.mockRestore();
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

  it.each([
    ["apply", "patcher"],
    ["appl", "patcher"],
    ["identify", "identify"],
    ["ident", "identify"],
    ["cheats", "apply-cheats"],
    ["chea", "apply-cheats"],
  ])("opens the page on Enter for the typed name %s", (typed, page) => {
    const onSelectTab = vi.fn();
    const tabs = [
      ...TABS,
      { group: "roms" as const, href: "identify-rom", icon: <svg />, id: "identify", label: "Identify ROM" },
    ];
    const entryLinks = [{ href: "apply-cheats", icon: <svg />, id: "apply-cheats", label: "Apply cheats" }];
    const { container } = render(
      withSettings(<Masthead {...props} entryLinks={entryLinks} onSelectTab={onSelectTab} tabs={tabs} />),
    );
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    fireEvent.change(findInput(container), { target: { value: typed } });
    expect(container.querySelector(".find-chip")).toBeNull();
    const first = container.querySelector('[role="option"]') as HTMLElement;
    fireEvent.keyDown(findInput(container), { key: "Enter" });

    expect(container.querySelector(".find-chip")).toBeNull();
    expect([onSelectTab.mock.calls[0]?.[0], first.getAttribute("href")]).toContain(page);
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
    // The sheet closes the box. So an empty one offers no close button of its own.
    expect(embedded.querySelector(".find-close")).toBeNull();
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

const release = (name: string, expectedComponents: object[] = [{ crc32: "3337ec46" }]) => ({
  database: "No-Intro",
  expectedComponents,
  name,
  platform: "Test System",
  variant: "raw",
});

const titles = (count: number) => ({
  status: "ok",
  titles: Array.from({ length: count }, (_, index) => ({
    name: `Super Game ${index + 1}`,
    platform: "Test System",
    slug: "test-system",
  })),
});

const gameOption = (container: HTMLElement, name: string) => {
  const option = [...container.querySelectorAll<HTMLElement>('.find-results [role="option"]')].find(
    (row) => row.querySelector(".identify-search-result-name")?.textContent === name,
  );
  if (!option) throw new Error(`no game row named ${name}`);
  return option;
};

const games = (container: HTMLElement) => container.querySelectorAll(".find-option.is-identify");
const chip = (container: HTMLElement) => container.querySelector<HTMLButtonElement>(".find-chip");
const showMore = (container: HTMLElement) => container.querySelector<HTMLButtonElement>(".find-option.is-more");

describe("Find with a page chip", () => {
  const openFind = (extra: Partial<Parameters<typeof Masthead>[0]> = {}) => {
    vi.useFakeTimers();
    const view = render(withSettings(<Masthead {...props} {...extra} />));
    fireEvent.click(view.container.querySelector(".topbar-find") as HTMLButtonElement);
    return view.container;
  };
  const typeQuery = async (container: HTMLElement, value: string) => {
    fireEvent.change(findInput(container), { target: { value } });
    await act(() => vi.advanceTimersByTimeAsync(300));
  };
  /** A page's search field: a button that asks for Find with its chip. */
  const askFromPage = async (scope: "apply" | "cheats", options: { dialog?: boolean; query?: string } = {}) => {
    vi.useFakeTimers();
    const deliver = vi.fn();
    const onApplyQuery = vi.fn();
    const view = render(withSettings(<Masthead {...props} onApplyQuery={onApplyQuery} />));
    const host = document.createElement("div");
    if (options.dialog) host.setAttribute("role", "dialog");
    const trigger = document.createElement("button");
    host.append(trigger);
    document.body.append(host);
    const { query } = options;
    await act(async () => {
      requestFind({ deliver, scope, trigger, ...(query ? { query } : {}) });
      await vi.advanceTimersByTimeAsync(300);
    });
    return { container: view.container, deliver, host, onApplyQuery, trigger };
  };

  it.each([
    ["identify:zelda", "Identify", "zelda"],
    ["APPLY:  zelda", "Apply", "zelda"],
    ["Cheats:", "Cheats", ""],
    ["games:zelda", "Games", "zelda"],
  ])("turns a leading %s keyword into the chip", async (typed, label, rest) => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(0));
    const container = openFind();
    await typeQuery(container, typed);
    expect(chip(container)?.textContent).toBe(label);
    expect(findInput(container).value).toBe(rest);
  });

  it("replaces the chip on a new keyword and reads one inside the text as written", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(0));
    const container = openFind();
    await typeQuery(container, "apply:");
    await typeQuery(container, "cheats:mario");
    expect(container.querySelectorAll(".find-chip")).toHaveLength(1);
    expect(chip(container)?.textContent).toBe("Cheats");
    await typeQuery(container, "mario identify:");
    expect(chip(container)?.textContent).toBe("Cheats");
    expect(findInput(container).value).toBe("mario identify:");
  });

  it("removes the chip with Backspace on an empty box or a press on the chip", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(0));
    const container = openFind();
    await typeQuery(container, "apply:z");
    fireEvent.keyDown(findInput(container), { key: "Backspace" });
    expect(chip(container)).not.toBeNull();
    await typeQuery(container, "");
    fireEvent.keyDown(findInput(container), { key: "Backspace" });
    expect(chip(container)).toBeNull();

    await typeQuery(container, "apply:");
    fireEvent.click(chip(container) as HTMLButtonElement);
    expect(chip(container)).toBeNull();
    expect(document.activeElement).toBe(findInput(container));
  });

  it("leaves focus on Find's opener when the page declines a picked game", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue([]);
    identifyMocks.lookupExpectedRom.mockResolvedValue({ matches: [release("Game (USA)")], status: "matched" });
    const onApplyQuery = vi.fn();
    const container = openFind({ onApplyQuery });
    await typeQuery(container, "apply:3337ec46");
    await act(async () => fireEvent.click(gameOption(container, "Game (USA)")));

    expect(onApplyQuery).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(container.querySelector(".topbar-find"));
  });

  it("lists only games, ten at a time, with every searched word marked", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(25));
    const container = openFind();
    await typeQuery(container, "apply:super game");
    expect(games(container)).toHaveLength(10);
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(11);
    const marked = [...(games(container)[0] as Element).querySelectorAll(".find-match")].map(
      (mark) => mark.textContent,
    );
    expect(marked).toEqual(["Super", "Game"]);

    fireEvent.click(showMore(container) as HTMLButtonElement);
    expect(games(container)).toHaveLength(20);
    expect(container.querySelector('[aria-selected="true"]')?.textContent).toContain("Super Game 11");
    fireEvent.click(showMore(container) as HTMLButtonElement);
    expect(games(container)).toHaveLength(25);
    expect(showMore(container)).toBeNull();

    await typeQuery(container, "super");
    expect(games(container)).toHaveLength(10);
  });

  it("lists a title's releases, goes back, and hands the picked release to the page that asked", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(2));
    identifyMocks.searchExpectedRomByName.mockResolvedValue({ matches: [release("Super Game 1 (USA)")] });
    const { container, deliver, onApplyQuery } = await askFromPage("apply", { query: "super" });

    await act(async () => fireEvent.click(gameOption(container, "Super Game 1")));
    expect(games(container)).toHaveLength(1);
    fireEvent.click(container.querySelector(".find-head button") as HTMLButtonElement);
    expect(games(container)).toHaveLength(2);

    await act(async () => fireEvent.click(gameOption(container, "Super Game 1")));
    await act(async () => fireEvent.click(gameOption(container, "Super Game 1 (USA)")));
    expect(deliver).toHaveBeenCalledWith(expect.objectContaining({ foundBy: "name" }));
    expect(onApplyQuery).not.toHaveBeenCalled();
    expect(container.querySelector(".find-palette")).toBeNull();
  });

  it("sends a game picked under a typed chip to that page", async () => {
    identifyMocks.lookupExpectedRom.mockResolvedValue({ matches: [release("Game (USA)")], status: "matched" });
    const onApplyQuery = vi.fn();
    const onIdentifyQuery = vi.fn();
    const container = openFind({ onApplyQuery, onIdentifyQuery });
    await typeQuery(container, "cheats:3337ec46");
    await act(async () => fireEvent.click(gameOption(container, "Game (USA)")));
    expect(onApplyQuery).toHaveBeenCalledWith(
      expect.objectContaining({ foundBy: "checksum" }),
      "cheats",
      expect.any(Function),
    );
    expect(onIdentifyQuery).not.toHaveBeenCalled();
  });

  it("asks where a game goes when its chip names no page", async () => {
    vi.useFakeTimers();
    identifyMocks.lookupExpectedRom.mockResolvedValue({ matches: [release("Game (USA)")], status: "matched" });
    const handlers = { onApplyQuery: vi.fn(), onGameQuery: vi.fn(), onIdentifyQuery: vi.fn() };
    const { container } = render(withSettings(<Masthead {...props} {...handlers} />));
    const trigger = document.createElement("button");
    document.body.append(trigger);
    await act(async () => {
      requestFind({ scope: "games", trigger });
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(chip(container)?.textContent).toBe("Games");
    // Only games: an empty box lists none of the app's own pages.
    expect(container.querySelectorAll(".find-option")).toHaveLength(0);

    await typeQuery(container, "CRC32: 0x3337EC46");
    expect(identifyMocks.lookupExpectedRom).toHaveBeenCalledWith(
      { checksums: { crc32: "3337ec46" } },
      expect.anything(),
    );
    await act(async () => fireEvent.click(gameOption(container, "Game (USA)")));

    expect(handlers.onGameQuery).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ foundBy: "checksum" }),
      expect.any(Function),
    );
    expect(handlers.onApplyQuery).not.toHaveBeenCalled();
    expect(handlers.onIdentifyQuery).not.toHaveBeenCalled();
    expect(container.querySelector(".find-palette")).toBeNull();
    // The question opens over the button that asked, so closing it can return there.
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("shows only the searched checksum and the variant that carries it", async () => {
    const components = [
      { crc32: "3337ec46", filename: "Game.nes", md5: "1".repeat(32), ordinal: 0, role: "rom" },
      { crc32: "d445f698", filename: "Game.unh", md5: "2".repeat(32), ordinal: 0, role: "rom" },
    ];
    identifyMocks.lookupExpectedRom.mockResolvedValue({
      matches: [release("Game (USA)", components)],
      status: "matched",
    });
    const container = openFind();
    await typeQuery(container, "apply:D445F698");
    const row = games(container)[0] as Element;
    expect(row.querySelector(".identify-search-result-checksum")?.textContent).toBe("CRC32 d445f698");
    expect(row.querySelector(".identify-search-result-checksum mark")?.textContent).toBe("d445f698");
    expect(row.querySelector(".identify-search-result-component-name")?.textContent).toBe("Unheadered ROM");
    expect(row.textContent).not.toContain("3337ec46");
    expect(row.textContent).not.toContain("MD5");

    await typeQuery(container, "d445f69");
    expect(games(container)).toHaveLength(0);
    expect(identifyMocks.lookupExpectedRom).toHaveBeenCalledTimes(1);
  });

  it("clears the query on the first press of the close button and goes back on the second", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(1));
    const { container, trigger } = await askFromPage("apply", { query: "super" });
    const close = () => container.querySelector<HTMLButtonElement>(".find-close") as HTMLButtonElement;

    fireEvent.click(close());
    expect(findInput(container).value).toBe("");
    expect(chip(container)?.textContent).toBe("Apply");
    expect(document.activeElement).toBe(findInput(container));

    fireEvent.click(close());
    expect(container.querySelector(".find-palette")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("takes focus again on the first tap after an app switch, so the keyboard comes back", async () => {
    const { container } = await askFromPage("apply");
    const input = findInput(container);
    const tap = (target: Element) => {
      const touches = [{ clientX: 1, clientY: 1 }];
      fireEvent.touchStart(target, { touches });
      fireEvent.touchEnd(target);
    };
    let refocused = 0;
    input.addEventListener("focus", () => {
      refocused += 1;
    });

    tap(document.body);
    expect(refocused).toBe(0);

    fireEvent(window, new Event("pagehide"));
    expect(document.activeElement).toBe(input);
    tap(container.querySelector(".find-chip") as Element);
    expect(refocused).toBe(0);
    tap(document.body);
    expect(refocused).toBe(1);
    expect(document.activeElement).toBe(input);
  });

  it("forgets a page's chip once it closes", async () => {
    const { container } = await askFromPage("cheats");
    expect(chip(container)?.textContent).toBe("Cheats");
    fireEvent.keyDown(findInput(container), { key: "Escape" });
    fireEvent.click(container.querySelector(".topbar-find") as HTMLButtonElement);
    expect(chip(container)).toBeNull();
  });

  it("opens over a dialog for a search field inside one", async () => {
    const { host } = await askFromPage("cheats", { dialog: true });
    const box = document.querySelector<HTMLInputElement>(".find-modal .find-input");
    expect(box).not.toBeNull();
    expect(document.activeElement).toBe(box);
    expect(document.querySelector("#find-palette")).toBeNull();
    fireEvent.keyDown(box as HTMLInputElement, { key: "Escape" });
    expect(document.querySelector(".find-modal")).toBeNull();
    host.remove();
  });

  it("asks for only the four games it lists without a chip, and for all of them with one", async () => {
    identifyMocks.searchExpectedRomTitles.mockImplementation(async (_query: string, { limit }: { limit: number }) =>
      titles(Math.min(25, limit)),
    );
    const container = openFind();
    const askedLimit = () => identifyMocks.searchExpectedRomTitles.mock.lastCall?.[1].limit;
    await typeQuery(container, "super game");
    expect(askedLimit()).toBe(4);
    expect(games(container)).toHaveLength(4);

    await typeQuery(container, "apply:super game");
    expect(askedLimit()).toBe(Number.POSITIVE_INFINITY);
    expect(games(container)).toHaveLength(10);
    expect(showMore(container)).not.toBeNull();

    await act(async () => fireEvent.click(chip(container) as HTMLButtonElement));
    expect(games(container)).toHaveLength(4);
    expect(showMore(container)).toBeNull();
  });

  it("does not report a missing game while an input method is still composing", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(0));
    const container = openFind();
    await typeQuery(container, "apply:");
    fireEvent.input(findInput(container), { isComposing: true, target: { value: "zelda" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(identifyMocks.searchExpectedRomTitles).not.toHaveBeenCalled();
    const heard = () => container.querySelector('.find-palette [role="status"]')?.textContent;
    expect(container.querySelector(".find-empty")?.textContent).toBe("Searching…");
    expect(heard()).toBe("Searching…");

    fireEvent.compositionEnd(findInput(container));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(identifyMocks.searchExpectedRomTitles).toHaveBeenCalledOnce();
    expect(heard()).not.toBe("Searching…");
  });

  it("keeps the results of a composing search when the composition ends", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(2));
    const container = openFind();
    await typeQuery(container, "apply:");
    fireEvent.input(findInput(container), { isComposing: true, target: { value: "super game" } });
    await act(() => vi.advanceTimersByTimeAsync(1500));
    fireEvent.compositionEnd(findInput(container));
    expect(gameOption(container, "Super Game 1")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(identifyMocks.searchExpectedRomTitles).toHaveBeenCalledOnce();
  });

  it("keeps a title's loading releases when Enter is pressed", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValue(titles(2));
    identifyMocks.searchExpectedRomByName.mockReturnValue(new Promise(() => undefined));
    const container = openFind();
    await typeQuery(container, "apply:super game");
    await act(async () => fireEvent.click(gameOption(container, "Super Game 1")));
    await act(async () => fireEvent.keyDown(findInput(container), { key: "Enter" }));

    expect(identifyMocks.searchExpectedRomTitles).toHaveBeenCalledOnce();
    expect(container.querySelector(".find-head")?.textContent).toContain("Super Game 1");
  });

  it("names a dialog's Find and keeps its close button once the chip and text are gone", async () => {
    const { host } = await askFromPage("cheats", { dialog: true });
    const modal = document.querySelector(".find-modal") as HTMLElement;
    const named = modal.closest("[aria-labelledby]") ?? modal.querySelector("[aria-labelledby]");
    expect(document.getElementById(named?.getAttribute("aria-labelledby") ?? "")?.textContent).toBe("Find");

    fireEvent.click(modal.querySelector(".find-chip") as HTMLButtonElement);
    fireEvent.click(modal.querySelector(".find-close") as HTMLButtonElement);
    expect(document.querySelector(".find-modal")).toBeNull();
    host.remove();
  });

  it.each(["apply", "cheats"] as const)(
    "sends a pick for an %s field that has left the page to Apply, which confirms before a reset",
    async (scope) => {
      identifyMocks.lookupExpectedRom.mockResolvedValue({ matches: [release("Game (USA)")], status: "matched" });
      const { container, deliver, onApplyQuery, trigger } = await askFromPage(scope);
      // A ROM dropped on the page while Find is open takes the search field away.
      trigger.remove();
      await typeQuery(container, "3337ec46");
      await act(async () => fireEvent.click(gameOption(container, "Game (USA)")));

      expect(deliver).not.toHaveBeenCalled();
      expect(onApplyQuery).toHaveBeenCalledWith(expect.anything(), scope, expect.any(Function));
    },
  );
});
