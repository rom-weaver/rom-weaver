import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createDocsSeoMetadata,
  DOC_LANGUAGE_NAMES,
  DOC_SOURCES,
  docGroupTitle,
  docLanguageAlternates,
  docsRobotsContent,
  ENGLISH_DOC_SOURCES,
  groupDocNavigationRoutes,
  groupDocRoutes,
  isLegalDocRoute,
  readDocsSlugFromPathname,
  SITE_ORIGIN,
} from "../../src/webapp/docs-routing.mjs";

describe("readDocsSlugFromPathname", () => {
  it("resolves a known slug", () => {
    expect(readDocsSlugFromPathname("/docs/faq")).toBe("docs/faq");
  });

  it("resolves the docs root itself", () => {
    expect(readDocsSlugFromPathname("/docs")).toBe("docs");
  });

  it("is case-insensitive", () => {
    expect(readDocsSlugFromPathname("/DOCS/FAQ")).toBe("docs/faq");
  });

  it("is null for an unknown slug", () => {
    expect(readDocsSlugFromPathname("/docs/not-a-real-page")).toBeNull();
  });

  it("is null when there is no docs segment", () => {
    expect(readDocsSlugFromPathname("/apply-patch")).toBeNull();
  });

  it("is null for an empty pathname", () => {
    expect(readDocsSlugFromPathname("")).toBeNull();
    expect(readDocsSlugFromPathname(undefined)).toBeNull();
  });

  it("strips a trailing index.html", () => {
    expect(readDocsSlugFromPathname("/docs/faq/index.html")).toBe("docs/faq");
  });

  it("strips a trailing .html extension", () => {
    expect(readDocsSlugFromPathname("/docs/faq.html")).toBe("docs/faq");
  });

  it("ignores a trailing slash", () => {
    expect(readDocsSlugFromPathname("/docs/faq/")).toBe("docs/faq");
  });

  it("reads the slug below the app base only", () => {
    expect(readDocsSlugFromPathname("/rom-weaver/docs/faq", "/rom-weaver/")).toBe("docs/faq");
    expect(readDocsSlugFromPathname("/rom-weaver/docs/faq", "/")).toBeNull();
    expect(readDocsSlugFromPathname("/docs/docs/faq", "/docs/")).toBe("docs/faq");
    expect(readDocsSlugFromPathname("/docs/docs/faq", "/")).toBeNull();
  });
});

describe("groupDocRoutes", () => {
  it("buckets routes by group, in first-seen order", () => {
    const routes = [
      { group: "How-to guides", slug: "docs/a" },
      { group: "Start here", slug: "docs/b" },
      { group: "How-to guides", slug: "docs/c" },
    ];
    const shelves = groupDocRoutes(routes);
    expect(shelves.map((shelf) => shelf.title)).toEqual(["How-to guides", "Start here"]);
    expect(shelves[0]?.routes.map((route) => route.slug)).toEqual(["docs/a", "docs/c"]);
    expect(shelves[1]?.routes.map((route) => route.slug)).toEqual(["docs/b"]);
  });

  it("returns an empty list for no routes", () => {
    expect(groupDocRoutes([])).toEqual([]);
  });

  it("puts every route in exactly one shelf", () => {
    const shelves = groupDocRoutes(DOC_SOURCES.map((source) => ({ ...source, group: docGroupTitle(source.file) })));
    const total = shelves.reduce((sum, shelf) => sum + shelf.routes.length, 0);
    expect(total).toBe(DOC_SOURCES.length);
  });
});

describe("groupDocNavigationRoutes", () => {
  const sourceRoutes = ENGLISH_DOC_SOURCES.map((source) => ({
    ...source,
    group: source.group ?? docGroupTitle(source.file),
  }));
  const shelves = groupDocNavigationRoutes(sourceRoutes);

  it("uses a bounded, coherent set of sidebar shelves", () => {
    expect(shelves.map((shelf) => shelf.title)).toEqual([
      "Start here",
      "Tutorials",
      "Patching & weaves",
      "Patch by console",
      "ROM checks",
      "Play & test",
      "Conversion & files",
      "Disc images & playlists",
      "Edit saves",
      "Create & convert saves",
      "Cheats",
      "Setup & offline",
      "Troubleshooting",
      "Reference",
      "Explanation",
      "Hosting",
      "Development",
      "Legal",
    ]);
    const largeShelfLimits: Record<string, number> = { "Patching & weaves": 14, "Edit saves": 12 };
    expect(shelves.slice(2, 13).every((shelf) => shelf.routes.length <= (largeShelfLimits[shelf.title] ?? 9))).toBe(
      true,
    );
    expect(shelves.some((shelf) => shelf.title === "How-to guides")).toBe(false);
  });

  it("assigns every how-to route to one topic", () => {
    const howToSlugs = sourceRoutes.filter((route) => route.group === "How-to guides").map((route) => route.slug);
    const topicSlugs = shelves
      .filter((shelf) =>
        [
          "Patching & weaves",
          "Patch by console",
          "ROM checks",
          "Play & test",
          "Conversion & files",
          "Disc images & playlists",
          "Edit saves",
          "Create & convert saves",
          "Cheats",
          "Setup & offline",
          "Troubleshooting",
        ].includes(shelf.title),
      )
      .flatMap((shelf) => shelf.routes.map((route) => route.slug));
    expect(topicSlugs).toHaveLength(howToSlugs.length);
    expect(new Set(topicSlugs)).toEqual(new Set(howToSlugs));
  });

  it("shelves the console patch and save editor guides together and save conversion with saves", () => {
    const slugsOn = (title: string) =>
      shelves.find((shelf) => shelf.title === title)?.routes.map((route) => route.slug);
    expect(slugsOn("Patch by console")).toEqual([
      "docs/patch-gamecube-wii-games",
      "docs/patch-ps2-games",
      "docs/patch-3ds-roms",
      "docs/patch-gba-roms",
      "docs/patch-snes-roms",
      "docs/patch-nes-roms",
      "docs/patch-ds-roms",
      "docs/patch-ps1-games",
    ]);
    expect(slugsOn("Play & test")).toEqual([
      "docs/play-roms",
      "docs/play-ps2-games",
      "docs/play-gamecube-wii-games",
      "docs/play-3ds-roms",
      "docs/emulator-saves",
      "docs/play-from-folder-or-server",
      "docs/test-patched-roms",
      "docs/test-roms-cli",
    ]);
    expect(slugsOn("Edit saves")).toEqual([
      "docs/edit-game-saves",
      "docs/pokemon-save-editor",
      "docs/zelda-save-editor",
      "docs/gba-save-editor",
      "docs/mario-save-editor",
      "docs/ps1-save-editor",
      "docs/gamecube-save-editor",
      "docs/ds-save-editor",
      "docs/n64-save-editor",
      "docs/ps2-save-editor",
      "docs/snes-save-editor",
      "docs/cli-save",
    ]);
    expect(slugsOn("Create & convert saves")).toEqual([
      "docs/create-game-saves-browser",
      "docs/convert-game-saves-browser",
      "docs/create-game-saves-cli",
      "docs/convert-game-saves-cli",
    ]);
  });

  it("keeps tutorials separate from the source-folder grouping", () => {
    const practice = shelves.find((shelf) => shelf.title === "Tutorials");
    expect(practice?.routes.map((route) => route.slug)).toEqual([
      "docs/get-started",
      "docs/patch-compressed-disc",
      "docs/cli-get-started",
    ]);
    expect(docGroupTitle("tutorials/first-patch.md")).toBe("Tutorials");
  });

  it("preserves every published slug exactly once", () => {
    const sourceSlugs = ENGLISH_DOC_SOURCES.map((source) => source.slug);
    const navigationSlugs = shelves.flatMap((shelf) => shelf.routes.map((route) => route.slug));
    expect(navigationSlugs).toHaveLength(sourceSlugs.length);
    expect(new Set(navigationSlugs)).toEqual(new Set(sourceSlugs));
  });

  it("identifies the interface for each walkthrough and task guide", () => {
    for (const source of DOC_SOURCES) {
      if (!/^(how-to|tutorials)\//.test(source.file)) continue;
      expect(["browser", "cli"]).toContain(source.audience);
      if (source.label.endsWith("(browser)")) expect(source.audience).toBe("browser");
      if (source.label.endsWith("(CLI)")) expect(source.audience).toBe("cli");
    }
    expect(DOC_SOURCES.find((source) => source.slug === "docs/fix-checksum-errors")?.audience).toBe("browser");
    expect(DOC_SOURCES.find((source) => source.slug === "docs/fix-permission-errors")?.audience).toBe("cli");
  });

  it("keeps the generic route fields and shelf shape", () => {
    const customRoutes = [{ group: "Reference", slug: "docs/custom", marker: 1 }];
    expect(groupDocNavigationRoutes(customRoutes)).toEqual([
      { title: "Reference", routes: [{ group: "Reference", slug: "docs/custom", marker: 1 }] },
    ]);
  });
});

describe("translated guides", () => {
  const englishGuides = [
    "docs/extract-chd",
    "docs/convert-to-chd",
    "docs/convert-rvz-to-iso",
    "docs/apply-rom-patches",
    "docs/extract-z3ds",
    "docs/convert-to-rvz",
    "docs/convert-to-z3ds",
    "docs/convert-cia-to-cci",
    "docs/apply-bps-patch",
    "docs/apply-ips-patch",
    "docs/apply-xdelta-patch",
    "docs/fix-checksum-errors",
    "docs/pokemon-save-editor",
    "docs/play-roms",
  ];
  const languages = [
    { locale: "pt-BR", prefix: "pt-br" },
    { locale: "es", prefix: "es" },
    { locale: "id", prefix: "id" },
    { locale: "de", prefix: "de" },
    { locale: "fr", prefix: "fr" },
  ];

  it("names every translated guide language in its own words", () => {
    expect(DOC_LANGUAGE_NAMES).toEqual({
      en: "English",
      de: "Deutsch",
      "pt-BR": "Português (Brasil)",
      es: "Español",
      id: "Bahasa Indonesia",
      fr: "Français",
    });
  });

  it.each(languages)("translates all $locale guides under docs/$prefix/", ({ locale, prefix }) => {
    const translations = DOC_SOURCES.filter((source) => source.locale === locale);
    expect(translations.map((source) => source.englishSlug)).toEqual(englishGuides);
    expect(translations.map((source) => source.slug)).toEqual(
      englishGuides.map((slug) => slug.replace("docs/", `docs/${prefix}/`)),
    );
  });

  it("points every translation at an English guide", () => {
    for (const source of DOC_SOURCES.filter((source) => source.locale)) {
      expect(ENGLISH_DOC_SOURCES.some((english) => english.slug === source.englishSlug)).toBe(true);
    }
  });

  it("keeps translations out of the English-only list and resolves them as direct visits", () => {
    expect(ENGLISH_DOC_SOURCES.some((source) => source.locale)).toBe(false);
    expect(readDocsSlugFromPathname("/docs/pt-br/extract-chd")).toBe("docs/pt-br/extract-chd");
    expect(readDocsSlugFromPathname("/docs/de/extract-chd")).toBe("docs/de/extract-chd");
    expect(readDocsSlugFromPathname("/docs/extract-chd")).toBe("docs/extract-chd");
  });

  it("links every translated page from the docs index", () => {
    const docsIndex = readFileSync(path.resolve(import.meta.dirname, "../../../../docs/README.md"), "utf8");
    const translatedFiles = DOC_SOURCES.filter((source) => source.locale).map((source) => source.file);
    expect(translatedFiles.length).toBeGreaterThan(0);
    for (const file of translatedFiles) {
      expect(docsIndex, `docs/README.md should link ${file}`).toContain(`](${file})`);
    }
  });

  it.each(englishGuides)("links all translations of %s to one another", (slug) => {
    const expected = [
      { hreflang: "en", slug },
      ...languages.map(({ locale, prefix }) => ({
        hreflang: locale,
        slug: slug.replace("docs/", `docs/${prefix}/`),
      })),
    ];
    for (const page of expected) {
      expect(readDocsSlugFromPathname(`/${page.slug}`)).toBe(page.slug);
      expect(docLanguageAlternates(page.slug)).toEqual(expected);
    }
  });

  it("omits language links for untranslated guides", () => {
    expect(docLanguageAlternates("docs/faq")).toEqual([]);
  });

  it("canonicalizes a translation to itself, leaving the English canonical unchanged", () => {
    const route = { description: "d", slug: "docs/pt-br/extract-chd", title: "t" };
    expect(createDocsSeoMetadata(route).canonicalUrl).toBe(`${SITE_ORIGIN}/docs/pt-br/extract-chd`);
    expect(createDocsSeoMetadata({ ...route, slug: "docs/extract-chd" }).canonicalUrl).toBe(
      `${SITE_ORIGIN}/docs/extract-chd`,
    );
  });
});

describe("docsRobotsContent", () => {
  it("marks indexed and noindex docs for production while keeping other channels noindex", () => {
    expect(docsRobotsContent(false, "prod")).toBe("index, follow");
    expect(docsRobotsContent(true, "prod")).toBe("noindex, follow");
    for (const channel of ["beta", "nightly", "preview", "dev"]) {
      expect(docsRobotsContent(false, channel)).toBe("noindex, nofollow");
      expect(docsRobotsContent(true, channel)).toBe("noindex, nofollow");
    }
  });
});

describe("createDocsSeoMetadata", () => {
  const route = { description: "A description.", slug: "docs/faq", title: "FAQ" };

  it("builds a canonical url and page title", () => {
    const meta = createDocsSeoMetadata(route);
    expect(meta.canonicalUrl).toBe(`${SITE_ORIGIN}/docs/faq`);
    expect(meta.title).toBe("FAQ | ROM Weaver");
  });

  it("appends a channel label to the site name when given", () => {
    const meta = createDocsSeoMetadata(route, "Beta");
    expect(meta.title).toBe("FAQ | ROM Weaver Beta");
  });

  it("includes description and og/twitter metadata tags", () => {
    const meta = createDocsSeoMetadata(route);
    expect(meta.metadata).toContainEqual(["name", "description", route.description]);
    expect(meta.metadata).toContainEqual(["property", "og:url", meta.canonicalUrl]);
    expect(meta.metadata).toContainEqual(["property", "og:title", meta.title]);
    expect(meta.metadata).toContainEqual(["name", "twitter:title", meta.title]);
  });
});

describe("isLegalDocRoute", () => {
  it("flags the known legal routes", () => {
    expect(isLegalDocRoute("docs/about")).toBe(true);
    expect(isLegalDocRoute("docs/notices")).toBe(true);
    expect(isLegalDocRoute("docs/privacy")).toBe(true);
    expect(isLegalDocRoute("docs/support")).toBe(true);
  });

  it("does not flag other routes", () => {
    expect(isLegalDocRoute("docs/faq")).toBe(false);
    expect(isLegalDocRoute("docs")).toBe(false);
    expect(isLegalDocRoute("")).toBe(false);
  });
});

describe("docGroupTitle", () => {
  it("maps the root folder to 'Start here'", () => {
    expect(docGroupTitle("README.md")).toBe("Start here");
  });

  it("maps how-to to 'How-to guides'", () => {
    expect(docGroupTitle("how-to/apply-rom-patches.md")).toBe("How-to guides");
  });

  it("capitalizes an unmapped folder name", () => {
    expect(docGroupTitle("tutorials/first-patch.md")).toBe("Tutorials");
    expect(docGroupTitle("explanation/local-first.md")).toBe("Explanation");
  });

  it("capitalizes only the first character of a longer folder name", () => {
    expect(docGroupTitle("hosting/self-hosting.md")).toBe("Hosting");
  });
});

describe("DOC_SOURCES editability", () => {
  it("marks every source that git does not track as non-editable", () => {
    const docsDirectory = path.resolve(import.meta.dirname, "../../../../docs");
    const tracked = new Set(
      execFileSync("git", ["ls-files", "--", "."], { cwd: docsDirectory, encoding: "utf8" }).split("\n"),
    );
    const untrackedEditable = DOC_SOURCES.filter(
      (source) => source.editable !== false && !tracked.has(source.file),
    ).map((source) => source.file);
    expect(untrackedEditable).toEqual([]);
  });

  it("does not mark a tracked source as non-editable", () => {
    const docsDirectory = path.resolve(import.meta.dirname, "../../../../docs");
    const tracked = new Set(
      execFileSync("git", ["ls-files", "--", "."], { cwd: docsDirectory, encoding: "utf8" }).split("\n"),
    );
    expect(DOC_SOURCES.filter((source) => source.editable === false && tracked.has(source.file))).toEqual([]);
  });
});
