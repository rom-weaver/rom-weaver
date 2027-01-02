// @vitest-environment happy-dom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { DOC_PAGE_LOADERS, DOC_ROUTES } from "virtual:rom-weaver-docs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocRoute } from "../../src/webapp/docs-content.mjs";
import { DocsArticleContent, DocsPage, preloadDocsHtml } from "../../src/webapp/docs-page.tsx";
import { Masthead } from "../../src/webapp/components/shell.tsx";
import { preloadWorkflowRoute } from "../../src/webapp/workflow-routes.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { DocsNavigation } from "../../src/webapp/docs-navigation.tsx";
import { SITE_ORIGIN, ENGLISH_DOC_SOURCES } from "../../src/webapp/docs-routing.mjs";
import { navigatorWith } from "./navigator-test-utils.ts";
import { createLocalizer, preloadCatalog } from "../../src/presentation/localization/index.ts";

const appBase = vi.hoisted(() => ({ path: "/" }));
vi.mock("../../src/webapp/app-base.ts", () => ({
  get APP_BASE_PATH() {
    return appBase.path;
  },
}));

// Guide HTML ships as one lazy chunk per page; rendering a guide synchronously
// requires its HTML resolved first, exactly as the app preloads before mount.
beforeAll(async () => {
  await Promise.all([preloadCatalog("es"), preloadCatalog("de")]);
  await preloadWorkflowRoute("docs");
  await Promise.all(DOC_ROUTES.map((route) => preloadDocsHtml(route.slug)));
  // Find imports the search text on the first search, which under load takes longer than `waitFor` allows.
  await import("virtual:rom-weaver-docs-search");
});

const docsShell = (slug: string, currentTab = "docs", language = "en") => (
  <RomWeaverSettingsProvider settings={{ language }}>
    <Masthead
      currentTab={currentTab}
      docsSlug={slug}
      homeHref="/"
      onSelectTab={() => undefined}
      onOpenWhatsNew={() => undefined}
      onOpenLog={() => undefined}
      onOpenSettings={() => undefined}
      onOpenStatus={() => undefined}
      tabs={[{ id: "docs", group: "project", label: "Docs", href: "/docs", icon: <svg /> }]}
    />
    <DocsPage active slug={slug} />
  </RomWeaverSettingsProvider>
);

const renderDocsShell = (slug: string) => render(docsShell(slug));

const WEAVE_GUIDE_ANCHORS = [
  "choose-what-to-include",
  "build-the-patch-recipe",
  "turn-on-weave-output-and-download-it",
  "include-an-msu-1-audio-pack",
  "test-the-finished-download",
  "publish-a-useful-release",
  "open-a-hosted-weave",
];

const routeFor = (slug: string) => {
  const route = DOC_ROUTES.find((entry) => entry.slug === slug);
  if (!route) throw new Error(`no docs route for ${slug}`);
  return route;
};

// Translations are reached from their English guide, not listed on shelves or the hub.
const ENGLISH_DOC_ROUTES = DOC_ROUTES.filter((route) => !route.locale);
const shelfTitles = [...new Set(ENGLISH_DOC_ROUTES.map((route) => route.group))];
const navShelfTitles = [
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
];
/** The rail lists one audience's task guides at a time, plus every shared page. */
const routesForAudience = (audience: "browser" | "cli") =>
  ENGLISH_DOC_SOURCES.filter((source) => !source.audience || source.audience === audience);
const defaultShelfTitle = ENGLISH_DOC_ROUTES[0]?.group;
const shelfFor = (shelves: HTMLDetailsElement[], title: string) =>
  shelves.find((shelf) => shelf.querySelector(".guide-shelf-title, .docs-index-title")?.textContent === title);

const setSeoMetadata = (title: string, description: string, canonicalUrl: string) => {
  document.title = title;
  document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute("content", description);
  document.querySelector<HTMLMetaElement>('meta[property="og:type"]')?.setAttribute("content", "website");
  document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.setAttribute("href", canonicalUrl);
};

describe("DocsPage", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    document.head.innerHTML = `
      <meta name="description" content="">
      <meta property="og:title" content="">
      <meta property="og:description" content="">
      <meta property="og:type" content="website">
      <meta property="og:url" content="">
      <meta name="twitter:title" content="">
      <meta name="twitter:description" content="">
      <link rel="canonical" href="">
    `;
  });
  afterEach(() => {
    appBase.path = "/";
    window.history.replaceState({}, "", "/");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("restores docs metadata when its kept-alive panel becomes active again", () => {
    const { rerender } = render(<DocsPage active slug="docs" />);
    const docsTitle = document.title;
    const docsDescription = document.querySelector('meta[name="description"]')?.getAttribute("content");
    expect(docsTitle).toMatch(new RegExp(`^${routeFor("docs").title} \\| ROM Weaver`));
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://rom-weaver.com/docs");

    rerender(<DocsPage active={false} slug="docs" />);
    setSeoMetadata(
      "Create ROM patches online | ROM Weaver",
      "Create ROM patches locally in your browser.",
      "https://rom-weaver.com/create-rom-patch",
    );
    rerender(<DocsPage active slug="docs" />);

    expect(document.title).toBe(docsTitle);
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(docsDescription);
    expect(document.querySelector('meta[property="og:type"]')?.getAttribute("content")).toBe("article");
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://rom-weaver.com/docs");
  });

  it("does not render the guided sample CTA", async () => {
    render(<DocsPage active slug="docs" />);
    await vi.waitFor(() => expect(document.querySelector(".docs-article h1")).toBeTruthy());

    expect(document.querySelector(".docs-cta")).toBeNull();
    // The removed call to action was a "Try ROM Weaver" block of guided-run buttons.
    expect(screen.queryByRole("heading", { name: "Try ROM Weaver" })).toBeNull();
    expect(document.querySelector('a.btn[href*="guide="]')).toBeNull();
    expect(screen.queryByRole("link", { name: "Guided Apply" })).toBeNull();
  });

  it("shows one file picker on a conversion guide", () => {
    const { container } = render(<DocsPage active slug="docs/extract-chd" />);
    expect(container.querySelectorAll('.docs-article input[type="file"]')).toHaveLength(1);
  });

  it("builds the section rail from the guide's own headings and drops the generated outline", () => {
    render(<DocsPage active slug="docs/apply-rom-patches" />);

    const rail = screen.getByRole("navigation", { name: "On this page" });
    const [introduction, ...railLinks] = [...rail.querySelectorAll("a")];
    // The introduction counts as the first part, the same way the phone docs bar counts it.
    expect(introduction?.textContent).toBe("Introduction");
    expect(introduction?.getAttribute("href")).toBe("/docs/apply-rom-patches");
    expect(rail.querySelector(".warp-rail-title")?.textContent).toMatch(
      new RegExp(`^Patching & weaves\\d+ of ${routeFor("docs/apply-rom-patches").sections.length + 1}$`),
    );
    expect(railLinks.length).toBeGreaterThan(0);
    for (const link of railLinks) {
      const id = link.getAttribute("href")?.replace("/docs/apply-rom-patches#", "") ?? "";
      expect(document.querySelector(`h2[id="${id}"]`)).toBeTruthy();
    }
    // doctoc's in-file table of contents is for GitHub; the rail replaces it here.
    expect(screen.queryByRole("heading", { name: "Table of contents" })).toBeNull();
  });

  it.each(["docs/fix-permission-errors", "docs/rom-cheats"])(
    "uses the whole article column for sectionless %s",
    (slug) => {
      render(<DocsPage active slug={slug} />);
      expect(document.querySelector(".docs-layout-full")).toBeTruthy();
      expect(document.querySelector(".docs-rails")).toBeNull();
      expect(document.querySelector(".docs-trail")).toBeNull();
    },
  );

  it("marks the final section current when the document reaches its scroll limit", async () => {
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1_000);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(1_600);
    render(<DocsPage active slug="docs/create-rom-patches" />);

    const links = [...screen.getByRole("navigation", { name: "On this page" }).querySelectorAll("a")];
    await vi.waitFor(() => expect(links.at(-1)?.getAttribute("aria-current")).toBe("true"));
  });

  it("rewrites guide links to routes, including ones carrying an anchor", () => {
    render(<DocsPage active slug="docs/apply-rom-patches" />);

    const article = document.querySelector(".docs-article");
    const unrewritten = [...(article?.querySelectorAll("a[href]") ?? [])]
      .map((link) => link.getAttribute("href") ?? "")
      .filter((href) => !/^https?:/.test(href) && href.includes(".md"));
    expect(unrewritten).toEqual([]);
  });

  it("keeps links between published guide sections pointed at real anchors", async () => {
    const routes = new Map(DOC_ROUTES.map((route) => [`/${route.slug}`, route]));
    const htmlOf = new Map(
      await Promise.all(
        DOC_ROUTES.map(async (route) => [route.slug, (await DOC_PAGE_LOADERS[route.slug]()).html] as const),
      ),
    );
    const idsOf = new Map<string, string[]>();
    const idsFor = (slug: string) => {
      let ids = idsOf.get(slug);
      if (!ids) {
        const target = document.createElement("template");
        target.innerHTML = htmlOf.get(slug) ?? "";
        ids = [...target.content.querySelectorAll<HTMLElement>("[id]")].map((element) => element.id);
        idsOf.set(slug, ids);
      }
      return ids;
    };
    for (const route of DOC_ROUTES) {
      const source = document.createElement("template");
      source.innerHTML = htmlOf.get(route.slug) ?? "";
      for (const link of source.content.querySelectorAll<HTMLAnchorElement>("a[href*='#']")) {
        const targetUrl = new URL(link.getAttribute("href") ?? "", SITE_ORIGIN);
        const targetRoute = routes.get(targetUrl.pathname);
        if (!(targetRoute && targetUrl.hash)) continue;

        expect(
          idsFor(targetRoute.slug),
          `${route.slug} links to missing ${targetUrl.pathname}${targetUrl.hash}`,
        ).toContain(decodeURIComponent(targetUrl.hash.slice(1)));
      }
    }
  });

  // Guides name the production origin so the Markdown reads on GitHub. A page
  // served from beta, nightly, or a PR preview must keep the reader on that
  // deployment, so every in-app link has to come out root-relative.
  it.each(DOC_ROUTES.map((route) => route.slug))("links within the deployment serving %s", (slug) => {
    render(<DocsPage active slug={slug} />);

    const article = document.querySelector(".docs-article");
    const offsite = [...(article?.querySelectorAll("a[href]") ?? [])]
      .map((link) => link.getAttribute("href") ?? "")
      .filter((href) => URL.canParse(href) && new URL(href).origin === SITE_ORIGIN);
    expect(offsite).toEqual([]);
  });

  it("renders headings, links, and code through parser hooks", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## A &amp; \`B\`

[Formats](../explanation/patch-formats.md#ips) and [this section](#a-and-b).

## A &amp; \`B\`

\`\`\`sh
echo hi
\`\`\`

\`\`\`sh
echo one
echo two
\`\`\`
`,
    );

    expect(route.sections).toEqual([
      { id: "a-and-b", label: "A and B" },
      { id: "a-and-b-1", label: "A and B" },
    ]);
    expect(route.html).toContain('href="/docs/patch-formats#ips"');
    expect(route.html).toContain('href="/docs/fixture#a-and-b"');
    expect(route.html).toContain('<pre tabindex="0"><code class="language-sh">');
    expect(route.html).toContain('class="docs-code-block" data-docs-copy-container data-docs-copy-lines="single"');
    expect(route.html).toContain('<h2 id="a-and-b"><a class="docs-section-link" href="/docs/fixture#a-and-b">');
    expect(route.html).toContain('<h2 id="a-and-b-1"><a class="docs-section-link" href="/docs/fixture#a-and-b-1">');
    expect(route.html).toContain('<span class="docs-section-title">A &amp; <code>B</code></span></a></h2>');
    expect(route.html).toContain('class="docs-section-link-icon"');
    expect(route.html).toContain(
      '<div class="docs-code-block" data-docs-copy-container data-docs-copy-lines="single">',
    );
    const rendered = document.createElement("template");
    rendered.innerHTML = route.html;
    const codeBlocks = [...rendered.content.querySelectorAll<HTMLElement>(".docs-code-block")];
    expect(codeBlocks).toHaveLength(2);
    expect(codeBlocks[1]?.dataset.docsCopyLines).toBeUndefined();
  });

  it("copies a guide code block and shows transient feedback", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", navigatorWith({ clipboard: { writeText } }));
    render(<DocsPage active slug="docs/cli" />);

    const button = document.querySelector<HTMLButtonElement>(".docs-code-block [data-docs-copy]");
    if (!button) throw new Error("Missing block copy button");
    const code = button.closest(".docs-code-block")?.querySelector("code");
    const text = code?.textContent ?? "";
    fireEvent.click(button);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(text));
    await vi.waitFor(() => expect(button.getAttribute("aria-label")).toBe("Copied"));
  });

  it("does not add copy controls to inline commands", () => {
    render(<DocsPage active slug="docs/cli" />);

    const command = [...document.querySelectorAll(".docs-article p code")].find((code) =>
      code.textContent?.startsWith("rom-weaver "),
    );
    expect(command).toBeTruthy();
    expect(command?.closest("p")?.querySelector("[data-docs-copy]")).toBeNull();
  });

  it("keeps linked inline code without a copy control", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      "# Fixture\n\nRun [`rom-weaver setup`](https://example.com).",
    );
    const container = document.createElement("div");
    container.innerHTML = route.html;
    expect(container.querySelector("a button")).toBeNull();
    expect(container.querySelector("a > code")?.textContent).toBe("rom-weaver setup");
  });

  // A markdown link inside a section heading would nest an <a> inside the
  // heading's own self-link, and the HTML parser splits nested anchors.
  it("unwraps markdown links inside section headings to their label text", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## See [chd](../explanation/compression-formats.md) details
`,
    );

    expect(route.sections).toEqual([{ id: "see-chd-details", label: "See chd details" }]);
    expect(route.html).toContain('<span class="docs-section-title">See chd details</span>');
    expect(route.html.slice(route.html.indexOf("<h2"))).not.toContain("compression-formats");
  });

  it("wraps tables in a focusable scroll container", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## Table

| A | B |
| --- | --- |
| 1 | 2 |
`,
    );

    // The panel clips its corners, so a table wider than the column is
    // unreachable unless something around it scrolls.
    expect(route.html).toContain('<div aria-label="Table" class="docs-table-scroll" role="group" tabindex="0"><table>');
    // The wrapper owns scrolling so the table can keep its native layout and semantics.
    expect(route.html).not.toContain("<table tabindex");
  });

  it("promotes standalone superscripts to note markers, leaving exponents and code alone", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## Notes

Cell ¹ and run ¹⁰ and exponent GF(2⁸).

- item with \`²x\` code and marker ¹
`,
    );

    expect(route.html).toContain('Cell <sup class="docs-note-ref">1</sup>');
    // A multi-digit marker is one reference, not two.
    expect(route.html).toContain('run <sup class="docs-note-ref">10</sup>');
    // Attached to a character it is an exponent, not a marker.
    expect(route.html).toContain("GF(2⁸)");
    // A block-level text token arrives as finished markup; rewriting it would
    // reach inside the code span.
    expect(route.html).toContain("<code>²x</code>");
    expect(route.html).toContain('marker <sup class="docs-note-ref">1</sup>');
  });

  it("drops raw HTML from headings before rendering them", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## **Safe <script>alert(1)</script>**
`,
    );

    expect(route.sections).toEqual([{ id: "safe-alert1", label: "Safe alert(1)" }]);
    expect(route.html).toContain("<strong>Safe alert(1)</strong>");
    expect(route.html).not.toContain("<script>");
  });

  // Text inside a raw block is handed back verbatim on the assumption that the
  // tags around it survive. They do not in a heading, so it has to be escaped.
  it("escapes heading text that a dropped raw block would pass through", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## <script>1 & 2 "3"</script>
`,
    );

    expect(route.sections).toEqual([{ id: "1-2-3", label: '1 & 2 "3"' }]);
    expect(route.html).toContain('<span class="docs-section-title">1 &amp; 2 &quot;3&quot;</span>');
  });

  // Section ids are the anchor URLs the published guides link to and that
  // readers bookmark, so a change to how headings are parsed must not move them.
  it.each(DOC_ROUTES.map((route) => route.slug))("derives usable section anchors for %s", (slug) => {
    const { sections } = routeFor(slug);
    const ids = sections.map((section) => section.id);

    expect(ids.filter((id) => !/^[\p{Letter}\p{Number}][\p{Letter}\p{Number}-]*$/u.test(id))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(sections.filter((section) => !section.label.trim())).toEqual([]);
  });

  it("exposes canonical weave sections and preserves published bundle anchors", () => {
    const route = routeFor("docs/create-bundles");
    expect(route.sections.map((section) => section.id)).toEqual(WEAVE_GUIDE_ANCHORS);
    render(<DocsPage active slug="docs/create-bundles" />);
    for (const legacy of [
      "create-and-share-a-patch-bundle-in-the-browser",
      "turn-on-bundle-output-and-download-it",
      "open-a-hosted-bundle-in-apply",
      "open-a-hosted-weave-in-apply",
    ]) {
      expect(document.getElementById(legacy)).not.toBeNull();
    }
  });

  it("publishes the browser weave guide as one topic with self-linked sections", () => {
    render(<DocsPage active slug="docs/create-bundles" />);

    expect(screen.getByRole("heading", { level: 1, name: "Share multiple ROM patches as one weave" })).toBeTruthy();
    expect(document.querySelectorAll(".docs-article h2 > .docs-section-link")).toHaveLength(
      routeFor("docs/create-bundles").sections.length,
    );
    expect(document.querySelectorAll(".docs-article details.docs-disclosure")).toHaveLength(0);
  });

  it.each([
    ["docs/apply-rom-patches", 4],
    ["docs/create-rom-patches", 4],
    // quality-reason: Obsolete Bundle-labeled screenshots are intentionally omitted until refreshed.
    ["docs/create-bundles", 0],
  ])("renders the intended screenshot set with responsive WebP fallbacks on %s", (slug, expectedPictures) => {
    render(<DocsPage active slug={slug} />);

    const pictures = [...document.querySelectorAll<HTMLPictureElement>("picture[data-docs-screenshot-theme]")];
    expect(pictures).toHaveLength(expectedPictures);
    for (const picture of pictures) {
      const image = picture.querySelector("img");
      const sources = [...picture.querySelectorAll("source")];
      expect(image?.getAttribute("src")).toMatch(/\.webp$/);
      expect(image?.getAttribute("loading")).toBe("lazy");
      expect(image?.getAttribute("decoding")).toBe("async");
      expect(Number(image?.getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(image?.getAttribute("height"))).toBeGreaterThan(0);
      expect(sources.map((source) => source.getAttribute("type"))).toContain("image/avif");
      expect(sources.map((source) => source.getAttribute("type"))).toContain("image/webp");
      for (const source of sources) {
        expect(Number(source.getAttribute("width"))).toBeGreaterThan(0);
        expect(Number(source.getAttribute("height"))).toBeGreaterThan(0);
      }
    }
  });

  it("loads the tutorial screenshots before they enter the viewport", () => {
    render(<DocsPage active slug="docs/get-started" />);

    const images = [...document.querySelectorAll<HTMLImageElement>(".docs-article img")];
    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(image.getAttribute("loading")).toBeNull();
      expect(image.getAttribute("decoding")).toBeNull();
      expect(Number(image.getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(image.getAttribute("height"))).toBeGreaterThan(0);
    }
  });

  it("resolves hosted documents, repository-only documents, and published images from their source file", () => {
    const route = createDocRoute(
      { file: "how-to/fixture.md", label: "Fixture", slug: "docs/fixture" },
      `# Fixture

Fixture description.

## Resources

[Install](../reference/cli.md#install)
[Maintainer notes](../development/mobile-safari-verification.md)
[Source](../../crates/rom-weaver-patches/src/lib.rs)
[Schema](../rom-weaver-weave-v2.schema.json)
![Sample](../screenshots/first-sample-rom-world.webp)
`,
    );

    expect(route.html).toContain('href="/docs/cli#install"');
    expect(route.html).toContain(
      'href="https://github.com/rom-weaver/rom-weaver/blob/main/docs/development/mobile-safari-verification.md"',
    );
    expect(route.html).toContain(
      'href="https://github.com/rom-weaver/rom-weaver/blob/main/crates/rom-weaver-patches/src/lib.rs"',
    );
    expect(route.html).toContain('href="/rom-weaver-weave-v2.schema.json"');
    expect(route.html).toContain('src="/docs/screenshots/first-sample-rom-world.webp"');
  });

  it.each([
    ["docs/notices", "Notices"],
    ["docs/privacy", "Privacy"],
  ])("renders the %s page in the shared docs route", (slug, title) => {
    render(<DocsPage active slug={slug} />);

    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      `https://rom-weaver.com/${slug}`,
    );
  });

  it("expands each topic independently below always-visible Overview and FAQ links", () => {
    render(<DocsNavigation currentSlug="docs" />);

    const shelves = [...document.querySelectorAll<HTMLDetailsElement>(".guide-shelf")];
    expect(document.querySelectorAll(".guide-nav .guide-shelf")).toHaveLength(navShelfTitles.length);
    expect(shelves.every((shelf) => !shelf.open)).toBe(true);
    for (const shelf of shelves) {
      const summary = shelf.querySelector("summary") as HTMLElement;
      expect(summary.querySelector(".guide-shelf-title")?.textContent).toBeTruthy();
      expect(summary.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
      const wasOpen = shelf.open;
      fireEvent.click(summary);
      expect(shelf.open).toBe(!wasOpen);
    }
    expect(document.querySelector(".guide-nav h1, .guide-nav h2, .guide-nav h3")).toBeNull();
    expect(shelves.every((shelf) => shelf.open)).toBe(true);
  });

  it("switches every task shelf between browser and CLI guides", async () => {
    render(<DocsNavigation currentSlug="docs/cli-apply" />);
    const nav = document.querySelector(".guide-nav") as HTMLElement;
    const terminal = screen.getByRole("button", { name: "CLI" });
    const browser = screen.getByRole("button", { name: "Browser" });
    // Opening a CLI guide moves the switch to it. The current page stays listed.
    await vi.waitFor(() => expect(terminal.getAttribute("aria-pressed")).toBe("true"));
    const hrefs = () =>
      [...nav.querySelectorAll(".guide-nav-list a")].map((link) => link.getAttribute("href") ?? "").sort();
    expect(hrefs()).toEqual(
      routesForAudience("cli")
        .map((source) => `/${source.slug}`)
        .sort(),
    );
    const cliLink = nav.querySelector('a[href="/docs/cli-apply"]');
    expect(cliLink?.textContent).toBe("Apply patches");
    expect(cliLink?.getAttribute("aria-label")).toBe("Apply patches (CLI)");
    expect(cliLink?.getAttribute("aria-current")).toBe("page");
    await vi.waitFor(() => expect(cliLink?.closest<HTMLDetailsElement>("details")?.open).toBe(true));

    fireEvent.click(browser);
    expect(browser.getAttribute("aria-pressed")).toBe("true");
    expect(hrefs()).toEqual(
      routesForAudience("browser")
        .map((source) => `/${source.slug}`)
        .sort(),
    );
    expect(nav.querySelector('a[href="/docs/cli-apply"]')).toBeNull();
  });

  it("remembers the audience choice between pages", async () => {
    const { unmount } = render(<DocsNavigation currentSlug="docs" />);
    expect(screen.getByRole("button", { name: "Browser" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "CLI" }));
    unmount();
    render(<DocsNavigation currentSlug="docs/faq" />);
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "CLI" }).getAttribute("aria-pressed")).toBe("true"),
    );
    expect(document.querySelector('a[href="/docs/cli-apply"]')).toBeTruthy();
  });

  it("reveals the active guide through its scrolling rail level", async () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.matches('a[aria-current="page"]')) return { top: 800, bottom: 830, height: 30 } as DOMRect;
      return { top: 0, bottom: 400, height: 400 } as DOMRect;
    });
    const { container } = render(
      <div className="rail-level">
        <DocsNavigation currentSlug="docs/privacy" />
      </div>,
    );

    await vi.waitFor(() => expect(container.firstElementChild?.scrollTop).toBe(615));
    expect(container.querySelector(".guide-nav")?.scrollTop).toBe(0);
  });

  it("shelves every route and keeps disclosure choices between pages", async () => {
    const { unmount } = render(<DocsNavigation currentSlug="docs/cli" />);

    const nav = document.querySelector(".guide-nav");
    expect(defaultShelfTitle).toBe("Start here");
    expect(
      [...(nav?.querySelectorAll(".guide-shelf > summary > .guide-shelf-title") ?? [])].map(
        (shelf) => shelf.textContent,
      ),
    ).toEqual(navShelfTitles);
    // Every published route reaches the nav for its audience, so a new guide
    // can never be stranded off the shelves.
    expect(nav?.querySelectorAll(".guide-nav-list a")).toHaveLength(routesForAudience("browser").length);
    expect(nav?.querySelector('a[aria-current="page"]')?.textContent).toBe("CLI reference");
    const shelves = [...(nav?.querySelectorAll<HTMLDetailsElement>(".guide-shelf") ?? [])];
    await vi.waitFor(() => expect(shelfFor(shelves, routeFor("docs/cli").group)?.open).toBe(true));
    const hostingShelf = shelfFor(shelves, routeFor("docs/self-hosting").group);
    fireEvent.click(hostingShelf?.querySelector("summary") as HTMLElement);
    expect(hostingShelf?.open).toBe(true);

    unmount();
    render(<DocsNavigation currentSlug="docs/privacy" />);
    await vi.waitFor(() => {
      const currentShelves = [...document.querySelectorAll<HTMLDetailsElement>(".guide-shelf")];
      const openTitles = new Set(
        currentShelves
          .filter((shelf) => shelf.open)
          .map((shelf) => shelf.querySelector(".guide-shelf-title")?.textContent),
      );
      expect(openTitles).toEqual(
        new Set([routeFor("docs/cli").group, routeFor("docs/privacy").group, routeFor("docs/self-hosting").group]),
      );
    });
  });

  it("sends the reader back to the top of a guide from the end of it", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    render(<DocsPage active slug="docs/apply-rom-patches" />);

    fireEvent.click(screen.getByRole("button", { name: "Back to top" }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    vi.unstubAllGlobals();
  });

  it("lists browser, CLI, installation, and self-hosting paths, and previews the FAQ", () => {
    render(<DocsPage active slug="docs" />);

    const index = document.querySelector(".docs-index");
    expect(screen.queryByRole("combobox", { name: "Search documentation" })).toBeNull();
    expect(index?.querySelector('a[href="/docs/get-started"]')?.textContent).toContain(
      "Apply your first patch (browser)",
    );
    expect(index?.querySelector('a[href="/docs/cli-get-started"]')?.textContent).toContain(
      "Apply your first patch (CLI)",
    );
    expect(index?.querySelector('a[href="/docs/cli"]')?.textContent).toContain("CLI reference");
    expect(index?.querySelector('a[href="/docs/install"]')?.textContent).toContain("Install the CLI");
    expect(index?.querySelector('a[href="/docs/self-hosting"]')?.textContent).toContain("Self-hosting");
    expect(screen.getByRole("link", { name: "Read the full FAQ" }).getAttribute("href")).toBe("/docs/faq");
    expect(screen.getByText("Do my files get uploaded?")).toBeTruthy();
    expect(document.querySelectorAll(".docs-faq-preview details")).toHaveLength(0);
    expect(document.querySelectorAll(".docs-faq-preview .docs-faq-item")).toHaveLength(3);
  });

  it("lays out FAQ answers as headings and links every question from its contents", () => {
    render(<DocsPage active slug="docs/faq" />);

    const contents = screen.getByRole("heading", { name: "Table of contents" });
    const contentsLinks = [...(contents.nextElementSibling?.querySelectorAll("a") ?? [])];
    expect(contentsLinks.length).toBeGreaterThan(routeFor("docs/faq").sections.length);
    expect(document.querySelectorAll(".docs-article h3").length).toBeGreaterThan(0);
    for (const link of contentsLinks) {
      const id = link.getAttribute("href")?.split("#")[1] ?? "";
      expect(document.getElementById(id)).toBeTruthy();
    }
  });

  it("searches guide text through Find and links to the matching section", async () => {
    renderDocsShell("docs");
    expect(document.querySelector(".docs-rails .guide-nav")).toBeNull();
    expect(document.querySelectorAll(".side-nav .guide-nav-list a")).toHaveLength(routesForAudience("browser").length);
    fireEvent.click(document.querySelector(".topbar-find") as HTMLElement);
    const input = document.querySelector(".find-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "checksumm warning" } });
    await vi.waitFor(() =>
      expect(
        document.querySelector(
          '.find-results a[href^="/docs/fix-checksum-errors?highlight="][href$="#what-does-the-warning-mean"]',
        ),
      ).toBeTruthy(),
    );
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.querySelector(".find-palette")).toBeNull();
  });

  it("plays the page turn only after the reader changes guide", () => {
    // The first article is the prerendered document, so fading it in would push
    // the largest paint back by the length of the animation.
    const { rerender } = render(<DocsPage active slug="docs/cli" />);
    expect(document.querySelector(".docs-article")?.getAttribute("data-page-turn")).toBeNull();

    rerender(<DocsPage active slug="docs/faq" />);
    expect(document.querySelector(".docs-article")?.getAttribute("data-page-turn")).toBe("true");
  });

  it("opens this guide's parts and the docs drawer from the phone docs bar", () => {
    render(<DocsPage active slug="docs/cli" />);
    const where = document.querySelector(".docs-bar-where") as HTMLButtonElement;
    const parts = document.querySelector("#docs-parts") as HTMLElement;
    const drawer = document.querySelector("#docs-drawer") as HTMLElement;
    const open = document.querySelector(".docs-bar-open") as HTMLButtonElement;
    expect(where.textContent).toContain("Reference");
    expect(where.textContent).toMatch(new RegExp(`\\d+ of ${routeFor("docs/cli").sections.length + 1}`));
    expect(parts.hidden).toBe(true);

    fireEvent.click(where);
    expect(parts.hidden).toBe(false);
    expect(where.getAttribute("aria-expanded")).toBe("true");
    expect([...parts.querySelectorAll("a")].map((link) => link.textContent)).toEqual([
      "Introduction",
      ...routeFor("docs/cli").sections.map((section) => section.label),
    ]);
    fireEvent.click(where);
    expect(parts.hidden).toBe(true);
    fireEvent.click(where);
    fireEvent.click(parts.querySelector("a") as HTMLElement);
    expect(parts.hidden).toBe(true);

    // The Docs button turns into Close in the same spot, so one thumb position opens and shuts the drawer.
    fireEvent.click(open);
    expect(drawer.hidden).toBe(false);
    expect(open.textContent).toBe("Close");
    expect(drawer.querySelector(".docs-row.is-here")?.textContent).toContain("Reference");
    fireEvent.click(drawer.querySelector(".docs-row.is-here") as HTMLElement);
    expect(drawer.querySelector(".docs-drawer-title")?.textContent).toBe("Reference");
    expect(drawer.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
    expect(drawer.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/docs/cli");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(drawer.querySelector(".docs-drawer-head")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(drawer.hidden).toBe(true);
    fireEvent.click(open);
    fireEvent.click(open);
    expect(drawer.hidden).toBe(true);
    expect(open.textContent).toBe("Docs");
  });

  it.each(["home", "patcher", "identify", "whats-new"])(
    "shows a single Docs link on %s without mounting guide navigation",
    async (currentTab) => {
      render(docsShell("docs", currentTab));
      expect(document.querySelector(".side-nav .guide-nav")).toBeNull();
      expect(document.querySelector('.side-nav a[href="/docs"]')?.textContent).toBe("Docs");
      fireEvent.click(document.querySelector(".dock-menu") as HTMLElement);
      expect(document.querySelector("#menu-sheet .guide-nav")).toBeNull();
      expect(document.querySelector('#menu-sheet a[href="/docs"]')?.textContent).toBe("Docs");
      expect(document.querySelector('#menu-sheet a[href="/docs"]')?.closest(".nav-group")?.textContent).toContain(
        "Home",
      );
    },
  );

  it("keeps Overview and FAQ as direct links in both layouts", () => {
    renderDocsShell("docs");
    fireEvent.click(document.querySelector(".docs-bar-open") as HTMLElement);
    const side = document.querySelector(".side-nav") as HTMLElement;
    const links = side.querySelectorAll('a[href="/docs"]');
    expect(links).toHaveLength(1);
    expect(links[0]?.closest("details")).toBeNull();
    expect(side.querySelector('a[href="/docs/faq"]')?.closest("details")).toBeNull();
    expect(side.querySelector(".guide-nav > .guide-nav-list")?.querySelectorAll("a")).toHaveLength(2);
    const drawer = document.querySelector("#docs-drawer") as HTMLElement;
    expect(drawer.querySelectorAll('a.docs-row[href="/docs"], a.docs-row[href="/docs/faq"]')).toHaveLength(2);
  });

  it.each([
    ["es", "Volver a herramientas", "Buscar"],
    ["de", "Zurück zu den Werkzeugen", "Suchen"],
  ])("localizes the Docs navigation controls in %s", (language, back, find) => {
    render(docsShell("docs", "docs", language));
    expect(document.querySelector(".side-nav .docs-rail-back")?.getAttribute("aria-label")).toBe(back);
    fireEvent.click(document.querySelector(".dock-menu") as HTMLElement);
    expect(document.querySelector("#menu-sheet .find-input")?.getAttribute("aria-label")).toBe(find);
  });

  it("opens the active topic when the current guide changes", async () => {
    const { rerender } = renderDocsShell("docs/cli");
    rerender(docsShell("docs/apply-rom-patches"));
    const currentLink = document.querySelector('.side-nav .guide-nav a[aria-current="page"]');
    expect(currentLink?.getAttribute("href")).toBe("/docs/apply-rom-patches");
    await vi.waitFor(() => expect(currentLink?.closest<HTMLDetailsElement>(".guide-shelf")?.open).toBe(true));
    expect(currentLink?.closest("details")?.querySelector(".guide-shelf-title")?.textContent).toBe("Patching & weaves");
  });

  it("keeps Find in the global Menu sheet beside the separate docs drawer", async () => {
    renderDocsShell("docs/cli");
    expect(document.querySelector(".dock")).not.toBeNull();
    expect(document.querySelector(".side-nav .docs-rail-back")?.getAttribute("aria-label")).toBe("Back to tools");
    expect(document.querySelector(".rail-level-docs .nav-row")).toBeNull();
    const drawer = document.querySelector("#docs-drawer") as HTMLElement;
    fireEvent.click(document.querySelector(".docs-bar-open") as HTMLElement);
    expect(drawer.hidden).toBe(false);
    // A dock press closes the drawer, so Menu never opens over a stale docs layer.
    fireEvent.pointerDown(document.querySelector(".dock-menu") as HTMLElement);
    fireEvent.click(document.querySelector(".dock-menu") as HTMLElement);
    expect(drawer.hidden).toBe(true);
    expect((document.querySelector("#menu-sheet") as HTMLElement).hidden).toBe(false);
    const input = document.querySelector("#menu-sheet .find-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "OPFS" } });
    await vi.waitFor(() =>
      expect(document.querySelector('#menu-sheet .find-results a[href*="highlight=OPFS"]')).toBeTruthy(),
    );
    expect(document.querySelector("#menu-sheet .guide-nav")).toBeNull();
    expect(document.querySelector('#menu-sheet a[href="/docs"]')?.closest(".nav-group")?.textContent).toContain("Home");
    expect(document.querySelectorAll("#menu-sheet")).toHaveLength(1);
  });

  it("highlights and centers a Find result in its section", async () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const slug = "docs/fix-checksum-errors";
    const { rerender } = render(<DocsPage active slug={slug} />);
    window.history.replaceState({}, "", `/${slug}?highlight=header#cartridge-header-differences`);
    rerender(<DocsPage active slug={slug} />);
    await vi.waitFor(() => expect(document.querySelector("mark.docs-search-highlight")?.textContent).toBe("header"));
    const heading = document.getElementById("cartridge-header-differences");
    expect(heading).toBeTruthy();
    expect(
      heading?.compareDocumentPosition(document.querySelector("mark.docs-search-highlight") as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" }));
  });

  it("scrolls to a guide anchor after its article is ready", async () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const sectionId = routeFor("docs/patch-formats").sections[0]?.id;
    window.history.replaceState({}, "", `/docs/patch-formats#${sectionId}`);

    render(<DocsPage active slug="docs/patch-formats" />);

    await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" }));
  });

  it("ends a guide with the steps either side of it, and the way back up", () => {
    render(<DocsPage active slug="docs/apply-rom-patches" />);

    const onward = document.querySelector(".docs-onward");
    const steps = Array.from(onward?.querySelectorAll<HTMLAnchorElement>(".docs-step") ?? []);
    // The guide before it in route order is a CLI tutorial. The browser sidebar does not list it.
    expect(steps.map((step) => step.getAttribute("href"))).toEqual([
      "/docs/patch-compressed-disc",
      "/docs/apply-bps-patch",
    ]);
    expect(onward?.querySelector(".docs-to-top")).toBeTruthy();
  });

  it.each([
    ["docs/cli-get-started", ["/docs/faq", "/docs/cli-apply"]],
    ["docs/create-game-saves-browser", ["/docs/snes-save-editor", "/docs/convert-game-saves-browser"]],
  ])("follows the sidebar's order for one audience from %s", (slug, hrefs) => {
    render(<DocsPage active slug={slug} />);
    const steps = [...document.querySelectorAll<HTMLAnchorElement>(".docs-onward .docs-step")];
    expect(steps.map((step) => step.getAttribute("href"))).toEqual(hrefs);
  });

  it("names the page's heading for its region and labels the language links in view", () => {
    render(<DocsPage active slug="docs/extract-chd" />);
    expect(document.getElementById("docs-page-title")?.textContent).toBe(
      document.querySelector(".docs-article h1")?.textContent,
    );
    expect(screen.getByRole("navigation", { name: "Languages" }).textContent).toMatch(/^Languages:/);
  });

  it("marks the English guide in the sidebar while a translation is open", () => {
    render(<DocsNavigation currentSlug="docs/es/extract-chd" />);
    const current = [...document.querySelectorAll(".guide-nav a[aria-current]")];
    expect(current.map((link) => [link.getAttribute("href"), link.getAttribute("aria-current")])).toEqual([
      ["/docs/extract-chd", "true"],
    ]);
  });

  it("takes the docs furniture from the chosen language's catalog", () => {
    render(docsShell("docs/es/extract-chd", "docs", "es"));
    const spanish = createLocalizer("es");
    expect(document.querySelector(".docs-to-top")?.textContent).toBe(spanish.message("ui.docs.backToTop"));
    expect(document.querySelector(".docs-source-link")?.textContent).toBe(spanish.message("ui.docs.suggestChanges"));
    expect(document.querySelector(".warp-rail a")?.textContent).toBe(spanish.message("ui.docs.introduction"));
    expect(document.querySelector(".guide-shelf-title")?.textContent).toBe(spanish.message("ui.docs.shelf.tutorials"));
  });

  it("links an English guide to its Portuguese translation and back, marking the article language", () => {
    const english = render(<DocsPage active slug="docs/extract-chd" />);
    const toPortuguese = english.getByRole("link", { name: "Português (Brasil)" });
    expect(toPortuguese.getAttribute("href")).toBe("/docs/pt-br/extract-chd");
    expect(toPortuguese.getAttribute("hreflang")).toBe("pt-BR");
    const toSpanish = english.getByRole("link", { name: "Español" });
    expect(toSpanish.getAttribute("href")).toBe("/docs/es/extract-chd");
    expect(toSpanish.getAttribute("hreflang")).toBe("es");
    const toIndonesian = english.getByRole("link", { name: "Bahasa Indonesia" });
    expect(toIndonesian.getAttribute("href")).toBe("/docs/id/extract-chd");
    expect(toIndonesian.getAttribute("hreflang")).toBe("id");
    const toFrench = english.getByRole("link", { name: "Français" });
    expect(toFrench.getAttribute("href")).toBe("/docs/fr/extract-chd");
    expect(toFrench.getAttribute("hreflang")).toBe("fr");
    expect(document.querySelector(".docs-article")?.hasAttribute("lang")).toBe(false);
    expect(document.querySelector(".docs-article")?.getAttribute("translate")).toBe("yes");
    english.unmount();

    const portuguese = render(<DocsPage active slug="docs/pt-br/extract-chd" />);
    expect(document.querySelector(".docs-article")?.getAttribute("lang")).toBe("pt-BR");
    expect(document.querySelector(".docs-article")?.getAttribute("translate")).toBe("yes");
    expect(document.querySelector(".docs-tools")?.getAttribute("lang")).toMatch(/^en(?:-|$)/i);
    expect(portuguese.getByRole("heading", { level: 1 }).textContent).toContain("Converter CHD em ISO");
    expect(portuguese.getByRole("link", { name: "English" }).getAttribute("href")).toBe("/docs/extract-chd");
    expect(document.title).toContain("Converter CHD em ISO");
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://rom-weaver.com/docs/pt-br/extract-chd",
    );
    expect(portuguese.container.querySelector(".docs-onward .docs-step")).toBeNull();
  });

  it("offers no language links on a guide without a translation", () => {
    const view = render(<DocsPage active slug="docs/faq" />);
    expect(view.queryByRole("navigation", { name: "Languages" })).toBeNull();
  });

  it("updates locale tags and drops stale guide metadata when soft-navigating", async () => {
    document.head.insertAdjacentHTML(
      "beforeend",
      '<meta property="og:locale" content="en_US" /><meta property="og:locale:alternate" content="pt_BR" /><meta property="og:locale:alternate" content="es_ES" /><meta property="og:locale:alternate" content="id_ID" /><meta property="og:locale:alternate" content="de_DE" /><meta property="og:locale:alternate" content="fr_FR" /><meta property="article:modified_time" content="2026-01-01" />',
    );
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) throw new Error("test head has no canonical link");
    canonical.href = "https://rom-weaver.com/docs/extract-chd";
    const { rerender } = render(<DocsPage active slug="docs/extract-chd" />);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe("en_US"),
    );
    expect(
      [...document.querySelectorAll<HTMLMetaElement>('meta[property="og:locale:alternate"]')].map(
        (element) => element.content,
      ),
    ).toEqual(["pt_BR", "es_ES", "id_ID", "de_DE", "fr_FR"]);
    expect(document.querySelector('meta[property="article:modified_time"]')).not.toBeNull();

    rerender(<DocsPage active slug="docs/es/extract-chd" />);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe("es_ES"),
    );
    expect(
      [...document.querySelectorAll<HTMLMetaElement>('meta[property="og:locale:alternate"]')].map(
        (element) => element.content,
      ),
    ).toEqual(["en_US", "pt_BR", "id_ID", "de_DE", "fr_FR"]);
    expect(document.querySelector('meta[property="article:modified_time"]')).toBeNull();
  });

  it("moves focus to the main landmark when a pager link is followed", async () => {
    const main = document.createElement("main");
    main.id = "main-content";
    main.tabIndex = -1;
    document.body.append(main);
    try {
      render(<DocsPage active slug="docs/apply-rom-patches" />);
      const step = document.querySelector<HTMLAnchorElement>(".docs-onward .docs-step[data-direction='next']");
      step?.focus();
      fireEvent.click(step as HTMLAnchorElement);

      await vi.waitFor(() => expect(document.activeElement).toBe(main));
    } finally {
      main.remove();
    }
  });

  it("links each guide footer to its editable GitHub source", () => {
    render(<DocsPage active slug="docs/apply-rom-patches" />);

    const sourceLink = screen.getByRole("link", { name: "Suggest changes on GitHub" });
    expect(sourceLink.getAttribute("href")).toBe(
      "https://github.com/rom-weaver/rom-weaver/edit/main/docs/how-to/apply-rom-patches.md",
    );
  });

  it("hides the edit link for a generated page that GitHub does not track", () => {
    render(<DocsPage active slug="docs/notices" />);

    expect(screen.queryByRole("link", { name: "Suggest changes on GitHub" })).toBeNull();
  });

  it("holds the previous step's place on the first page rather than sliding next into it", () => {
    // The hub is route zero, so it has no previous. The empty span keeps Next
    // where Next belongs instead of letting it take the left-hand slot.
    render(<DocsPage active slug="docs" />);

    const onward = document.querySelector(".docs-onward");
    expect(onward?.firstElementChild?.className).toBe("docs-step-gap");
    const steps = Array.from(onward?.querySelectorAll<HTMLAnchorElement>(".docs-step") ?? []);
    expect(steps.map((step) => step.getAttribute("href"))).toEqual([`/${ENGLISH_DOC_ROUTES[1]?.slug}`]);
  });

  it("tracks the reading position as the reader scrolls", () => {
    // happy-dom lays nothing out, so the geometry the hook reads is supplied
    // here: headings every 500px down a 5000px article.
    const SPACING = 500;
    let scrollTop = 0;
    const sections = routeFor("docs/apply-rom-patches").sections;
    vi.spyOn(window, "scrollY", "get").mockImplementation(() => scrollTop);
    // Stubbed by id, which is how the hook finds them.
    const layOutHeadings = () => {
      sections.forEach((section, index) => {
        const heading = document.getElementById(section.id);
        if (heading)
          heading.getBoundingClientRect = () => ({ bottom: 0, top: (index + 1) * SPACING - scrollTop }) as DOMRect;
      });
      const article = document.querySelector(".docs-article");
      if (article) article.getBoundingClientRect = () => ({ bottom: 5000 - scrollTop, top: 0 }) as DOMRect;
    };
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(5400);
    window.innerHeight = 800;
    // The hook reads inside an animation frame; run them inline so a scroll is
    // observable in the same tick. The handle must be 0: the callback runs
    // before the hook stores it, so a truthy one would latch its coalescing
    // guard and swallow every later scroll.
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);

    render(<DocsPage active slug="docs/apply-rom-patches" />);
    layOutHeadings();

    const readAt = (scrollY: number) => {
      scrollTop = scrollY;
      layOutHeadings();
      fireEvent(window, new Event("resize"));
      return document.querySelectorAll('.warp-rail-list a[aria-current="true"]');
    };

    // Reading line is 108px, so the second heading (1000px) becomes current
    // once the page has scrolled just past 892.
    // The last section stays reachable at the scroll limit even though its
    // heading never crosses the reading line.
    const atLimit = readAt(4600);
    expect(atLimit).toHaveLength(1);
    expect([...atLimit].every((link) => link.getAttribute("href")?.endsWith(`#${sections.at(-1)?.id}`))).toBe(true);
  });

  it("indexes every other page on the hub, and no page on a guide", () => {
    const { unmount } = render(<DocsPage active slug="docs" />);

    const index = document.querySelector(".docs-index");
    const shelves = [...(index?.querySelectorAll<HTMLDetailsElement>(".docs-index-shelf") ?? [])];
    expect(shelves.map((shelf) => shelf.querySelector(".docs-index-title")?.textContent)).toEqual(shelfTitles);
    expect(shelves.map((shelf) => shelf.open)).toEqual(shelfTitles.map((title) => title === defaultShelfTitle));
    const cliShelf = shelfFor(shelves, routeFor("docs/cli").group);
    fireEvent.click(cliShelf?.querySelector("summary") as HTMLElement);
    expect(cliShelf?.open).toBe(true);
    // Everything but the hub itself, so the landing page never links to itself.
    expect(index?.querySelectorAll("a")).toHaveLength(ENGLISH_DOC_ROUTES.length - 1);
    // Every card carries its own page's opening sentence, matched by the page it
    // links to rather than by position - the index order is not this test's point,
    // and asserting on "the first card" let a page ship someone else's blurb.
    for (const card of index?.querySelectorAll("a") ?? []) {
      const slug = card.getAttribute("href")?.slice(1) ?? "";
      expect(card.querySelector(".docs-index-blurb")?.textContent).toBe(routeFor(slug).description);
    }

    unmount();
    render(<DocsPage active slug="docs/cli" />);
    expect(document.querySelector(".docs-index")).toBeNull();
  });

  it("gives the index and the guide it points at their own descriptions", () => {
    // Distinct pages need distinct descriptions in their metadata.
    const descriptions = DOC_ROUTES.map((route) => route.description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it("mounts the related-links strip in the article footer, resolving its tool row through onSelectTab", () => {
    const onSelectTab = vi.fn();
    render(<DocsPage active onSelectTab={onSelectTab} slug="docs/cli-trim" />);
    const footer = document.querySelector(".docs-footer");
    const strip = footer?.querySelector("nav.related-strip");
    expect(strip).not.toBeNull();
    const toolLink = strip?.querySelector(".related-row-tool") as HTMLAnchorElement;
    expect(toolLink.tagName).toBe("A");
    expect(toolLink.getAttribute("href")).toBe("/trim-rom");
    expect(toolLink.textContent).toContain("Trim ROMs");
    fireEvent.click(toolLink);
    expect(onSelectTab).toHaveBeenCalledWith("trim");
  });

  it("keeps the CHD request on the footer's Compress row of the Convert to CHD guide", () => {
    render(<DocsPage active onSelectTab={vi.fn()} slug="docs/convert-to-chd" />);
    const footerTool = document.querySelector(".docs-footer .related-row-tool");
    expect(footerTool?.getAttribute("href")).toBe("/compress-files?output=chd");
  });

  it.each([
    ["docs/apply-rom-patches", "patcher", "/apply-rom-patches", "Apply ROM patches"],
    ["docs/create-rom-patches", "creator", "/create-rom-patch?mode=rom", "Create ROM patches"],
    ["docs/create-bundles", "weave", "/weave-rom-patches", "Weave ROM patches"],
    ["docs/identify-roms-browser", "identify", "/identify-rom", "Identify ROMs"],
    ["docs/search-rom-checksums", "identify", "/identify-rom", "Identify ROMs"],
    ["docs/checksum-roms-browser", "checksum", "/file-checksum", "Calculate ROM checksums"],
    ["docs/convert-to-chd", "compress", "/compress-files?output=chd", "Compress files"],
    ["docs/convert-rvz-to-iso", "extract", "/extract-files", "Extract files"],
    ["docs/id/convert-to-chd", "compress", "/id/compress-files?output=chd", "Compress files"],
    ["docs/id/extract-chd", "extract", "/id/extract-files", "Extract files"],
    ["docs/fr/extract-chd", "extract", "/fr/extract-files", "Extract files"],
    ["docs/pt-br/convert-rvz-to-iso", "extract", "/pt-br/extract-files", "Extract files"],
    ["docs/es/extract-chd", "extract", "/es/extract-files", "Extract files"],
    ["docs/de/convert-to-chd", "compress", "/de/compress-files?output=chd", "Compress files"],
    ["docs/convert-files-browser", "convert", "/convert-files", "Convert ROMs and disc images"],
    ["docs/convert-game-saves-browser", "convert", "/convert-save", "Convert a game save"],
    ["docs/convert-cia-to-cci", "convert", "/convert-files", "Convert ROMs and disc images"],
    ["docs/play-roms", "test", "/rom-emulator", "Play ROMs"],
    ["docs/play-ps2-games", "test", "/rom-emulator", "Play ROMs"],
    ["docs/play-gamecube-wii-games", "test", "/rom-emulator", "Play ROMs"],
    ["docs/play-3ds-roms", "test", "/rom-emulator", "Play ROMs"],
    ["docs/emulator-support", "test", "/rom-emulator", "Play ROMs"],
    ["docs/emulator-saves", "test", "/rom-emulator", "Play ROMs"],
    ["docs/play-from-folder-or-server", "test", "/rom-emulator", "Play ROMs"],
    ["docs/test-patched-roms", "patcher", "/apply-rom-patches", "Apply ROM patches"],
    ["docs/trim-roms-browser", "trim", "/trim-rom", "Trim ROMs"],
    ["docs/edit-game-saves", "save-editor", "/rom-save-editor", "Edit game saves"],
    ["docs/undo-ppf-browser", "ppf-undo", "/ppf-undo", "Undo PPF patches"],
    ["docs/make-playlist-browser", "playlist", "/create-m3u-playlist", "Make disc playlists"],
    ["docs/get-started", "patcher", "/apply-rom-patches", "Apply ROM patches"],
  ])("links to the matching tool below the heading and footer of %s", (slug, view, href, label) => {
    const onSelectTab = vi.fn();
    render(<DocsPage active onSelectTab={onSelectTab} slug={slug} />);
    const nav = screen.getByRole("navigation", { name: "Tools for this guide" });
    const article = document.querySelector(".docs-article") as HTMLElement;
    const heading = article.querySelector("h1") as HTMLElement;
    const link = nav.querySelector("a") as HTMLAnchorElement;
    expect(article.contains(nav)).toBe(true);
    expect(heading.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(nav.nextElementSibling?.matches(".docs-markdown")).toBe(true);
    expect(link.getAttribute("href")).toBe(href);
    expect(link.textContent).toBe(label);
    expect(document.querySelector(".docs-footer .related-strip")?.getAttribute("aria-label")).toBe("Related");
    const footerTool = document.querySelector(".docs-footer .related-row-tool") as HTMLElement;
    if (footerTool instanceof HTMLAnchorElement) {
      expect(footerTool.getAttribute("href")).toBe(href);
    } else {
      fireEvent.click(footerTool);
      expect(onSelectTab).toHaveBeenCalledWith(view);
    }
  });

  it.each([
    ["docs/extract-z3ds", "/docs/convert-cia-to-cci"],
    ["docs/es/extract-z3ds", "/docs/es/convert-cia-to-cci"],
    ["docs/pt-br/extract-z3ds", "/docs/pt-br/convert-cia-to-cci"],
    ["docs/id/extract-z3ds", "/docs/id/convert-cia-to-cci"],
    ["docs/de/extract-z3ds", "/docs/de/convert-cia-to-cci"],
  ])("explains which 3DS files need conversion before the picker on %s", (slug, conversionHref) => {
    render(<DocsPage active slug={slug} />);
    const article = screen.getByRole("article");
    const intro = article.querySelector("p");
    if (!intro) throw new Error(`Missing introduction on ${slug}`);
    const picker = within(article).getByLabelText("Choose a Z3DS file");
    const fragments = article.querySelectorAll("[data-docs-markdown]");
    expect(fragments[1]?.hasAttribute("data-docs-standfirst")).toBe(true);
    expect(fragments[2]?.hasAttribute("data-docs-standfirst")).toBe(false);
    expect(intro.querySelector(`a[href="${conversionHref}"]`)).toBeTruthy();
    expect(intro.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["has no introduction paragraph", '<h1>Z3DS guide</h1>\n<ul aria-label="Steps">\n<li>Step one</li>\n</ul>'],
    [
      "introduces the list before its paragraph",
      '<h1>Z3DS guide</h1>\n<ul aria-label="Steps">\n<li>Step one</li>\n</ul>\n<p>Later paragraph</p>',
    ],
  ])("keeps the 3DS picker below the heading when the guide %s", (_label, html) => {
    const { container } = render(<DocsArticleContent html={html} slug="docs/extract-z3ds" />);
    const heading = screen.getByRole("heading", { level: 1, name: "Z3DS guide" });
    const picker = screen.getByLabelText("Choose a Z3DS file");
    const list = screen.getByRole("list", { name: "Steps" });
    expect(heading.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(picker.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent?.match(/Z3DS guide/g)).toHaveLength(1);
    const fragments = container.querySelectorAll("[data-docs-markdown]");
    expect(fragments[0]?.hasAttribute("data-docs-standfirst")).toBe(false);
    expect(fragments[1]?.hasAttribute("data-docs-standfirst")).toBe(true);
  });

  it("keeps the standfirst on the content fragment of a normal guide", () => {
    const { container } = render(<DocsArticleContent html="<h1>Title</h1><p>Introduction</p>" slug="docs/other" />);
    const fragments = container.querySelectorAll("[data-docs-markdown]");
    expect(fragments).toHaveLength(2);
    expect(fragments[0]?.hasAttribute("data-docs-standfirst")).toBe(false);
    expect(fragments[1]?.hasAttribute("data-docs-standfirst")).toBe(true);
  });

  it("offers the sample files link right after the Apply link on the patching guide only", () => {
    const { rerender } = render(<DocsPage active slug="docs/apply-rom-patches" />);
    const links = [...document.querySelectorAll(".docs-tools a")];
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/apply-rom-patches",
      "/apply-rom-patches?guide=apply-sample",
    ]);
    expect(links.map((link) => link.textContent)).toEqual(["Apply ROM patches", "Try with sample files"]);

    rerender(<DocsPage active slug="docs/apply-bps-patch" />);
    expect(screen.queryByRole("link", { name: "Try with sample files" })).toBeNull();
  });

  it("localizes the sample practice link on a translated Apply guide", () => {
    render(<DocsPage active slug="docs/es/apply-rom-patches" />);
    expect(document.querySelector(".docs-tools .docs-tool-sample")?.getAttribute("href")).toBe(
      "/es/apply-rom-patches?guide=apply-sample",
    );
  });

  it("points both cheat guide shortcuts and footer links to task pages", () => {
    render(<DocsPage active onSelectTab={vi.fn()} slug="docs/use-cheats" />);
    for (const selector of [".docs-tools", ".docs-footer .related-strip"]) {
      const links = [...document.querySelectorAll(`${selector} a`)];
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/apply-cheats", "/create-rom-cheat-patch"]);
      expect(links.map((link) => link.textContent)).toEqual([
        expect.stringContaining("Apply cheat codes"),
        expect.stringContaining("Create a patch from cheat codes"),
      ]);
    }
  });

  it("updates the tool links when navigating between guides", () => {
    const { rerender } = render(<DocsPage active slug="docs/use-cheats" />);
    const toolPaths = () => [...document.querySelectorAll(".docs-tools a")].map((link) => link.getAttribute("href"));
    expect(toolPaths()).toEqual(["/apply-cheats", "/create-rom-cheat-patch"]);

    rerender(<DocsPage active slug="docs/create-bundles" />);
    expect(toolPaths()).toEqual(["/weave-rom-patches"]);

    rerender(<DocsPage active slug="docs/privacy" />);
    expect(document.querySelector(".docs-tools")).toBeNull();
    expect(document.querySelectorAll(".docs-article h1")).toHaveLength(1);
  });

  it("keeps native tool links available without an onSelectTab handler", () => {
    render(<DocsPage active slug="docs/cli-trim" />);
    expect(document.querySelector(".docs-footer nav.related-strip")).toBeNull();
    expect(screen.getByRole("link", { name: "Trim ROMs" }).getAttribute("href")).toBe("/trim-rom");
    // Trim left alpha: its tool link is not gated behind the alpha-tools setting.
    expect(document.querySelector(".docs-tools li")?.getAttribute("data-alpha")).toBeNull();
  });

  it("preserves the deployment subpath in tool links", () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/docs/use-cheats");
    render(<DocsPage active slug="docs/use-cheats" />);
    expect(
      within(screen.getByRole("navigation", { name: "Tools for this guide" }))
        .getByRole("link", { name: "Apply cheat codes" })
        .getAttribute("href"),
    ).toBe("/rom-weaver/apply-cheats");
  });

  it.each([
    ["es", "Aplicar códigos de trucos", "Crear un parche a partir de códigos de trucos"],
    ["de", "Cheat-Codes anwenden", "Einen Patch aus Cheat-Codes erstellen"],
  ])("uses descriptive tool names in %s", (language, applyLabel, createLabel) => {
    render(
      <RomWeaverSettingsProvider settings={{ language }}>
        <DocsPage active slug="docs/use-cheats" />
      </RomWeaverSettingsProvider>,
    );
    expect(screen.getByRole("link", { name: applyLabel }).getAttribute("href")).toBe("/apply-cheats");
    expect(screen.getByRole("link", { name: createLabel }).getAttribute("href")).toBe("/create-rom-cheat-patch");
  });

  // The prerendered pages are written against "/"; on a sub-path deployment every
  // in-app link must pick up the prefix once the app knows where it is served.
  it.each(["docs", "docs/faq", "docs/apply-rom-patches"])(
    "keeps every in-app link on /rom-weaver/ for %s on a sub-path deployment",
    (slug) => {
      appBase.path = "/rom-weaver/";
      window.history.replaceState({}, "", `/rom-weaver/${slug}`);
      render(
        <RomWeaverSettingsProvider settings={{ language: "en" }}>
          <Masthead
            currentTab="docs"
            docsSlug={slug}
            homeHref="/rom-weaver/"
            onSelectTab={() => undefined}
            onOpenWhatsNew={() => undefined}
            onOpenLog={() => undefined}
            onOpenSettings={() => undefined}
            onOpenStatus={() => undefined}
            tabs={[{ id: "docs", group: "project", label: "Docs", href: "/rom-weaver/docs", icon: <svg /> }]}
          />
          <DocsPage active slug={slug} />
        </RomWeaverSettingsProvider>,
      );

      const rooted = [...document.querySelectorAll("a[href]")]
        .map((link) => link.getAttribute("href") ?? "")
        .filter((href) => href.startsWith("/") && !href.startsWith("//"));
      expect(rooted.length).toBeGreaterThan(20);
      expect(rooted.filter((href) => !href.startsWith("/rom-weaver/"))).toEqual([]);

      const rootedImages = [...document.querySelectorAll("img[src], source[srcset]")]
        .flatMap((element) => (element.getAttribute("src") ?? element.getAttribute("srcset") ?? "").split(","))
        .map((candidate) => candidate.trim().split(/\s+/)[0] ?? "")
        .filter((url) => url.startsWith("/") && !url.startsWith("//"));
      expect(rootedImages.filter((url) => !url.startsWith("/rom-weaver/"))).toEqual([]);
    },
  );
});
