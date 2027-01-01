import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalizer, preloadCatalog } from "../../src/presentation/localization/index.ts";
import { createFindIndex, loadIdentifyFindEntries, searchFind } from "../../src/webapp/find-index.ts";

const identifyMocks = vi.hoisted(() => ({
  lookupExpectedRom: vi.fn(),
  searchExpectedRomTitles: vi.fn(),
}));

vi.mock("../../src/lib/apply/expected-rom-lookup.ts", () => identifyMocks);

const TABS = [
  { href: "apply-patch", icon: null, id: "patcher", label: "Apply Patch" },
  { href: "weave", icon: null, id: "weave", label: "Weaves" },
  { href: "create-rom-patch", icon: null, id: "creator", label: "Create Patch" },
  {
    beta: true,
    group: "tools" as const,
    href: "identify-rom",
    icon: null,
    id: "identify",
    label: "Identify ROM",
    placement: "more" as const,
  },
  { href: "test-rom", icon: null, id: "test", label: "Test ROM" },
  {
    beta: true,
    group: "tools" as const,
    href: "trim-rom",
    icon: null,
    id: "trim",
    label: "Trim ROM",
    placement: "more" as const,
  },
  { beta: true, group: "roms" as const, href: "save-editor", icon: null, id: "save-editor", label: "Save Editor" },
];

const GUIDES = [
  {
    description: "Repair a checksum mismatch",
    label: "Fix checksum errors",
    searchEntries: [{ id: null, label: "Fix checksum errors", text: "A checksum mismatch means the ROM differs" }],
    sections: [],
    slug: "docs/fix-checksum-errors",
    title: "Fix checksum errors",
  },
];

const FLAG_GUIDE = {
  description: "Check the ROM before patching",
  label: "Apply patches from the CLI",
  searchEntries: [
    { id: "verify", label: "Verify the ROM", text: "Pass --expect-in to check the ROM before patching." },
  ],
  sections: [],
  slug: "docs/apply-patches-from-the-cli",
  title: "Apply patches from the CLI",
};

const sources = {
  supportHref: "/docs/support",
  githubHref: "https://example.com/repo",
  localizer: createLocalizer("en"),
  tabs: TABS,
};

beforeEach(() => {
  identifyMocks.lookupExpectedRom.mockReset();
  identifyMocks.searchExpectedRomTitles.mockReset();
});

describe("createFindIndex", () => {
  it("lists tools then app surfaces for browsing, and every setting for search", () => {
    const index = createFindIndex(sources);
    expect(index.browse.map((entry) => entry.id).slice(0, 8)).toEqual([
      "tool:patcher",
      "tool:weave",
      "tool:creator",
      "tool:identify",
      "tool:test",
      "tool:trim",
      "tool:save-editor",
      "app:settings",
    ]);
    expect(index.browse.some((entry) => entry.kind === "setting")).toBe(false);
    expect(index.entries.find((entry) => entry.id === "setting:threads")?.hint).toBe("Settings · Compression");
    expect(index.entries.find((entry) => entry.id === "app:github")?.href).toBe("https://example.com/repo");
  });
});

describe("app screens in Find", () => {
  it("names each screen as the menu does and still answers to its old name", () => {
    const index = createFindIndex(sources);
    const labels = (query: string) => searchFind(index, query).map(({ entry }) => entry.label);

    expect(labels("status")).toContain("Offline app");
    expect(labels("storage")).toContain("Saves & storage");
    expect(labels("diagnostics")).toEqual(expect.arrayContaining(["Offline app", "Saves & storage", "Logs"]));
  });

  it.each([
    ["fr", "stockage"],
    ["id", "penyimpanan"],
  ])("answers in %s to the short name on the phone menu", async (locale, query) => {
    await preloadCatalog(locale);
    const index = createFindIndex({ ...sources, localizer: createLocalizer(locale) });
    expect(searchFind(index, query).map(({ entry }) => entry.id)).toContain("app:storage");
  });
});

describe("settings that sit beside their lists", () => {
  it("still lists them, under the screen that shows them", () => {
    const { entries } = createFindIndex(sources);
    const entry = (id: string) => entries.find((candidate) => candidate.id === id);
    expect(entry("setting:emulatorSaveStorageEnabled")?.hint).toBe("Settings · Saves & storage");
    expect(entry("setting:keepTestedRomsEnabled")?.hint).toBe("Settings · Saves & storage");
  });
});

describe("createFindIndex in German", () => {
  it("shows localized settings group titles yet still finds them by the English name", async () => {
    await preloadCatalog("de");
    const index = createFindIndex({ ...sources, localizer: createLocalizer("de") });
    const threads = index.entries.find((entry) => entry.id === "setting:threads");
    expect(threads?.hint).toBe("Einstellungen · Komprimierung");
    expect(threads?.keywords).toContain("Compression");
    expect(threads?.keywords).toContain("Komprimierung");
  });
});

describe("searchFind", () => {
  it("returns the browse list for an empty query", () => {
    const index = createFindIndex(sources, GUIDES);
    expect(searchFind(index, "  ").map((result) => result.entry.kind)).not.toContain("guide");
  });

  it("ranks tools before settings before guides", () => {
    const index = createFindIndex(sources, GUIDES);
    const kinds = searchFind(index, "checksum").map((result) => result.entry.kind);
    expect(kinds[0]).toBe("tool");
    expect(kinds.at(-1)).toBe("guide");
    expect(kinds.indexOf("setting")).toBeLessThan(kinds.indexOf("guide"));
    const identify = searchFind(index, "identify");
    expect(identify[0]?.entry).toMatchObject({
      id: "tool:identify",
      kind: "tool",
      hint: "Identify a ROM file or paste a CRC32, MD5, or SHA-1 checksum to search the local ROM database. Find known dump names, regions, and revisions. Find games also searches by name or checksum.",
    });
  });

  it("finds the Save Editor tool by its name and by the keyword saves", () => {
    const index = createFindIndex(sources, GUIDES);
    for (const query of ["save editor", "saves"]) {
      expect(searchFind(index, query)[0]?.entry).toMatchObject({
        id: "tool:save-editor",
        label: "Save Editor",
        kind: "tool",
      });
    }
  });

  it("maps browser and CLI command aliases to the matching tool or guide", () => {
    const index = createFindIndex(sources, GUIDES);
    expect(searchFind(index, "bundle")[0]?.entry).toMatchObject({ id: "tool:weave", href: "weave" });
    expect(searchFind(index, "weave")[0]?.entry).toMatchObject({
      action: { type: "view", view: "weave" },
      hint: "Build patch weaves and optionally apply them.",
      href: "weave",
      id: "tool:weave",
      label: "Weave Patches",
    });
    expect(searchFind(index, "patch create")[0]?.entry).toMatchObject({ id: "tool:creator", href: "create-rom-patch" });
    expect(searchFind(index, "play emulator")[0]?.entry).toMatchObject({ id: "tool:test" });
    expect(searchFind(index, "bsdiff")[0]?.entry).toMatchObject({ id: "tool:patcher" });
    expect(searchFind(index, "untrim")[0]?.entry).toMatchObject({
      hint: "The CLI can also write a revert marker so a later restore is exact.",
      href: "/docs/cli-trim",
    });
    const inspect = searchFind(index, "inspect").find((result) => result.entry.id === "guide:cli-probe--inspect");
    expect(inspect?.entry).toMatchObject({
      hint: "The CLI can inspect files and calculate checksums.",
      href: "/docs/identify-and-hash-files",
    });
    expect(inspect?.entry.action).toMatchObject({ type: "view", view: "docs" });
    expect(searchFind(index, "extract")[0]?.entry).toMatchObject({
      hint: "The CLI can extract and compress archives.",
      href: "/docs/work-with-archives",
    });
    expect(searchFind(index, "completions")[0]?.entry).toMatchObject({
      hint: "The CLI reference lists this command.",
      href: "/docs/cli",
    });
  });

  it("keeps CLI guide routes inside the self-hosted app base", () => {
    const index = createFindIndex({ ...sources, baseHref: "https://example.com/rom-weaver/" });
    expect(searchFind(index, "inspect")[0]?.entry.href).toBe("/rom-weaver/docs/identify-and-hash-files");
  });

  it("keeps a guide hit inside the self-hosted app base", () => {
    const index = createFindIndex({ ...sources, baseHref: "https://example.com/rom-weaver/" }, GUIDES);
    const guide = searchFind(index, "mismatch").find((result) => result.entry.kind === "guide");
    expect(guide?.entry.href).toBe("/rom-weaver/docs/fix-checksum-errors?highlight=mismatch");
  });

  it("puts a guide holding the exact flag above a tool that only shares its words", () => {
    const checksumTab = { href: "checksum", icon: null, id: "checksum", label: "Checksum" };
    const index = createFindIndex({ ...sources, tabs: [...TABS, checksumTab] }, [...GUIDES, FLAG_GUIDE]);
    const [first, ...rest] = searchFind(index, "--expect-in");
    expect(first).toMatchObject({ exact: true, entry: { kind: "guide", label: "Verify the ROM" } });
    expect(rest.some((result) => result.entry.kind === "tool" && !result.exact)).toBe(true);
    expect(searchFind(index, "checksum")[0]?.entry.kind).toBe("tool");
  });

  it("links a guide hit to the guide with the query highlighted", () => {
    const index = createFindIndex(sources, GUIDES);
    const guide = searchFind(index, "mismatch").find((result) => result.entry.kind === "guide");
    expect(guide?.entry.href).toBe("/docs/fix-checksum-errors?highlight=mismatch");
    // The label already is the guide's title, so nothing repeats it.
    expect(guide?.entry.label).toBe("Fix checksum errors");
    expect(guide?.entry.hint).toBe("");
    expect(guide?.entry.excerpt).not.toContain("Fix checksum errors");
  });

  it("finds the tools people name by task", () => {
    const tab = (id: string, label: string) => ({ group: "files" as const, href: id, icon: null, id, label });
    const index = createFindIndex({
      ...sources,
      entryLinks: [
        { href: "/apply-cheats", id: "apply-cheats", label: "Apply cheats" },
        { href: "/convert-save", id: "convert-save", label: "Convert save" },
      ],
      tabs: [...TABS, tab("extract", "Extract files"), tab("playlist", "Make playlist"), tab("ppf-undo", "PPF undo")],
    });
    for (const [query, id] of [
      ["translation patch", "tool:patcher"],
      ["how to open a rar", "tool:extract"],
      ["unzip", "tool:extract"],
      ["multi-disc", "tool:playlist"],
      ["m3u", "tool:playlist"],
      ["undo ppf", "tool:ppf-undo"],
      ["game genie", "tool:apply-cheats"],
      ["dsv", "tool:convert-save"],
    ] as const) {
      expect(searchFind(index, query)[0]?.entry.id, query).toBe(id);
    }
    expect(index.browse.find((entry) => entry.id === "tool:apply-cheats")).toMatchObject({
      action: { type: "link" },
      hint: "Add supported cheat codes to your ROM and download the modified game.",
      href: "/apply-cheats",
    });
  });

  it("keeps CLI flags out of the untyped list", () => {
    const checksumTab = { group: "files" as const, href: "checksum", icon: null, id: "checksum", label: "Checksum" };
    const index = createFindIndex({ ...sources, tabs: [...TABS, checksumTab] });
    expect(searchFind(index, "").some((result) => result.entry.excerpt)).toBe(false);
  });

  it("shows each guide in the reader's language first, else English, and names any other language", async () => {
    const guide = (slug: string, title: string, locale?: string) => ({
      description: "CHD ISO",
      englishSlug: locale ? "docs/extract-chd" : undefined,
      label: title,
      locale,
      searchEntries: [{ id: null, label: title, text: `${title} CHD ISO` }],
      sections: [],
      slug,
      title,
    });
    const guides = [
      guide("docs/extract-chd", "CHD to ISO"),
      guide("docs/pt-br/extract-chd", "CHD em ISO", "pt-BR"),
      guide("docs/es/extract-chd", "CHD a ISO", "es"),
      guide("docs/convert-to-chd", "ISO to CHD"),
    ];
    const guidesIn = (locale: string) =>
      searchFind(createFindIndex({ ...sources, localizer: createLocalizer(locale) }, guides), "CHD ISO")
        .filter((result) => result.entry.id.startsWith("guide:docs/"))
        .map((result) => [result.entry.label, result.entry.hint]);
    await preloadCatalog("es");
    expect(guidesIn("en")).toEqual([
      ["CHD to ISO", ""],
      ["ISO to CHD", ""],
    ]);
    expect(guidesIn("es")).toEqual([
      ["CHD a ISO", ""],
      ["ISO to CHD", "English"],
    ]);
    const onlySpanish = createFindIndex(sources, [guide("docs/es/extract-chd", "CHD a ISO", "es")]);
    expect(searchFind(onlySpanish, "CHD ISO").at(-1)?.entry.hint).toBe("Español");
  });
});

describe("loadIdentifyFindEntries", () => {
  it("searches titles and opens Identify with the selected title", async () => {
    identifyMocks.searchExpectedRomTitles.mockResolvedValueOnce({
      status: "ok",
      titles: [{ name: "Sonic the Hedgehog", platform: "Sega Genesis", slug: "sega-genesis" }],
    });

    await expect(loadIdentifyFindEntries("sonic", "Identify ROM")).resolves.toEqual([
      expect.objectContaining({
        action: {
          type: "identify",
          selection: {
            kind: "title",
            query: "sonic",
            title: { name: "Sonic the Hedgehog", platform: "Sega Genesis", slug: "sega-genesis" },
          },
        },
        hint: "Identify ROM",
        label: "Sonic the Hedgehog",
      }),
    ]);
    expect(identifyMocks.searchExpectedRomTitles).toHaveBeenCalledWith("sonic", {
      limit: 4,
      signal: undefined,
    });
  });

  it("routes an exact checksum and does not search it as a title", async () => {
    identifyMocks.lookupExpectedRom.mockResolvedValueOnce({
      matches: [{ name: "Super Mario Bros. (World)", platform: "Nintendo - NES" }],
      status: "matched",
    });

    await expect(loadIdentifyFindEntries("3337ec46", "Identify ROM")).resolves.toEqual([
      expect.objectContaining({
        action: {
          type: "identify",
          selection: {
            foundBy: "checksum",
            kind: "version",
            match: { name: "Super Mario Bros. (World)", platform: "Nintendo - NES" },
            query: "3337ec46",
          },
        },
        hint: "Identify ROM",
        label: "Super Mario Bros. (World)",
      }),
    ]);
    expect(identifyMocks.lookupExpectedRom).toHaveBeenCalledWith(
      { checksums: { crc32: "3337ec46" } },
      { includeHackLinks: true, signal: undefined },
    );
    expect(identifyMocks.searchExpectedRomTitles).not.toHaveBeenCalled();
  });

  it("does not treat an incomplete checksum as a title", async () => {
    await expect(loadIdentifyFindEntries("3337ec460", "Identify ROM")).resolves.toEqual([]);
    expect(identifyMocks.lookupExpectedRom).not.toHaveBeenCalled();
    expect(identifyMocks.searchExpectedRomTitles).not.toHaveBeenCalled();
  });
});

describe("Compress tool search", () => {
  it('is named Compress but still found by the "convert" keyword', () => {
    const compress = { href: "compress", icon: null, id: "compress", label: "Compress" };
    const index = createFindIndex({ ...sources, tabs: [...TABS, compress] });
    expect(searchFind(index, "convert")[0]?.entry).toMatchObject({ id: "tool:compress", label: "Compress" });
  });
});
