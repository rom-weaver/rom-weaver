import { describe, expect, it } from "vitest";
import { createDocRoute } from "../../src/webapp/docs-content.mjs";
import { createDocsRouteHtml, DOC_ROUTES, withDocsBase } from "../../src/webapp/docs-pages.mjs";
import { createDocsSeoMetadata } from "../../src/webapp/docs-routing.mjs";

const SHELL = [
  "<!doctype html>",
  "<html><head>",
  "<title>placeholder</title>",
  '<link rel="canonical" href="" />',
  '<meta property="og:type" content="website" />',
  '<meta name="description" content="" />',
  "</head><body></body></html>",
].join("\n");

const route = (overrides: Record<string, string | true> = {}) => ({
  description: "How to apply a patch.",
  slug: "docs/faq",
  title: "FAQ",
  ...overrides,
});

/** Read the JSON-LD payload the way the browser's HTML parser would. */
const readStructuredData = (html: string) => {
  const opening = '<script type="application/ld+json">';
  const start = html.indexOf(opening) + opening.length;
  return JSON.parse(html.slice(start, html.indexOf("</script>", start)));
};

const findGraphEntity = (html: string, type: string) =>
  readStructuredData(html)["@graph"].find((entry: { "@type": string }) => entry["@type"] === type);

describe("createDocsRouteHtml", () => {
  it("stamps the route's article and breadcrumb structured data into the shell", () => {
    const html = createDocsRouteHtml(SHELL, route(), "prod", "");
    expect(findGraphEntity(html, "TechArticle")).toMatchObject({
      "@type": "TechArticle",
      headline: "FAQ",
      image: "https://rom-weaver.com/social/docs-faq.png",
      mainEntityOfPage: { "@type": "WebPage", "@id": "https://rom-weaver.com/docs/faq" },
      publisher: { "@id": "https://rom-weaver.com/#organization" },
    });
    expect(findGraphEntity(html, "Organization")).toEqual({
      "@type": "Organization",
      "@id": "https://rom-weaver.com/#organization",
      logo: "https://rom-weaver.com/icon-512.png",
      name: "ROM Weaver",
      sameAs: ["https://github.com/rom-weaver/rom-weaver", "https://www.npmjs.com/package/rom-weaver"],
      url: "https://rom-weaver.com/",
    });
    expect(findGraphEntity(html, "BreadcrumbList")).toEqual({
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", item: "https://rom-weaver.com/", name: "ROM Weaver", position: 1 },
        { "@type": "ListItem", item: "https://rom-weaver.com/docs", name: "Documentation", position: 2 },
        { "@type": "ListItem", item: "https://rom-weaver.com/docs/faq", name: "FAQ", position: 3 },
      ],
    });
    const hubHtml = createDocsRouteHtml(SHELL, route({ slug: "docs", title: "Documentation" }), "prod", "");
    expect(findGraphEntity(hubHtml, "CollectionPage")).toMatchObject({ "@type": "CollectionPage" });
    expect(findGraphEntity(hubHtml, "BreadcrumbList").itemListElement).toHaveLength(2);
    const legalHtml = createDocsRouteHtml(SHELL, route({ slug: "docs/privacy", title: "Privacy" }), "prod", "");
    expect(findGraphEntity(legalHtml, "WebPage")).toMatchObject({ "@type": "WebPage" });
  });

  it("uses the shared social preview image for Notices", () => {
    const html = createDocsRouteHtml(SHELL, route({ slug: "docs/notices", title: "Notices" }), "prod", "");
    expect(findGraphEntity(html, "WebPage").image).toBe("https://rom-weaver.com/social-preview.png");
  });

  it("emits Open Graph locale tags and localized breadcrumbs for translations", () => {
    const english = createDocsRouteHtml(SHELL, route({ slug: "docs/extract-chd", title: "Extract CHD" }), "prod", "");
    expect(english).toContain('<meta property="og:locale" content="en_US" />');
    for (const locale of ["pt_BR", "es_ES", "id_ID", "de_DE", "fr_FR"]) {
      expect(english).toContain(`<meta property="og:locale:alternate" content="${locale}" />`);
    }
    expect(english).not.toContain('content="en_US" />\n  <meta property="og:locale:alternate"');

    for (const [locale, ogLocale, breadcrumb] of [
      ["es", "es_ES", "Documentación"],
      ["pt-BR", "pt_BR", "Documentação"],
      ["id", "id_ID", "Dokumentasi"],
      ["de", "de_DE", "Dokumentation"],
      ["fr", "fr_FR", "Documentation"],
    ] as const) {
      const html = createDocsRouteHtml(
        SHELL,
        route({ locale, slug: `docs/${locale}/extract-chd`, title: "Extract CHD" }),
        "prod",
        "",
      );
      expect(html).toContain(`<meta property="og:locale" content="${ogLocale}" />`);
      const breadcrumbEntity = findGraphEntity(html, "BreadcrumbList");
      expect(breadcrumbEntity.itemListElement[1]).toEqual({
        "@type": "ListItem",
        item: "https://rom-weaver.com/docs",
        name: breadcrumb,
        position: 2,
      });
    }
  });

  it("marks noindex guides noindex, follow in production and keeps other guides indexable", () => {
    const indexed = createDocsRouteHtml(SHELL, route(), "prod", "");
    expect(indexed).toContain('<meta name="robots" content="index, follow" />');
    const noindex = createDocsRouteHtml(SHELL, route({ noindex: true }), "prod", "");
    expect(noindex).toContain('<meta name="robots" content="noindex, follow" />');
    expect(createDocsRouteHtml(SHELL, route({ noindex: true }), "beta", "Beta")).toContain(
      '<meta name="robots" content="noindex, nofollow" />',
    );
  });

  it("publishes the modification time in article metadata when known", () => {
    const html = createDocsRouteHtml(SHELL, route(), "prod", "", "2026-10-01T12:00:00.000Z");
    expect(html).toContain('<meta property="article:modified_time" content="2026-10-01T12:00:00.000Z" />');
    expect(createDocsRouteHtml(SHELL, route(), "prod", "", null)).not.toContain("article:modified_time");
  });

  it("points the Markdown alternate at the app root through the page base", () => {
    const html = createDocsRouteHtml(SHELL, route(), "prod", "");
    expect(html).toContain('type="text/markdown" href="docs/faq.md"');
  });

  it("publishes the same language links on every version of a guide", () => {
    const expected = [
      '<link rel="alternate" hreflang="en" href="https://rom-weaver.com/docs/extract-chd" />',
      '<link rel="alternate" hreflang="pt-BR" href="https://rom-weaver.com/docs/pt-br/extract-chd" />',
      '<link rel="alternate" hreflang="es" href="https://rom-weaver.com/docs/es/extract-chd" />',
      '<link rel="alternate" hreflang="id" href="https://rom-weaver.com/docs/id/extract-chd" />',
      '<link rel="alternate" hreflang="de" href="https://rom-weaver.com/docs/de/extract-chd" />',
      '<link rel="alternate" hreflang="fr" href="https://rom-weaver.com/docs/fr/extract-chd" />',
      '<link rel="alternate" hreflang="x-default" href="https://rom-weaver.com/docs/extract-chd" />',
    ];
    for (const slug of [
      "docs/extract-chd",
      "docs/pt-br/extract-chd",
      "docs/es/extract-chd",
      "docs/id/extract-chd",
      "docs/de/extract-chd",
      "docs/fr/extract-chd",
    ]) {
      const html = createDocsRouteHtml(SHELL, route({ slug }), "prod", "");
      for (const link of expected) expect(html).toContain(link);
    }
    expect(createDocsRouteHtml(SHELL, route(), "prod", "")).not.toContain("hreflang");
  });

  const translatedSlugs = [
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

  it("publishes every translated guide under its language path", () => {
    for (const [locale, prefix] of [
      ["pt-BR", "pt-br"],
      ["es", "es"],
      ["id", "id"],
      ["de", "de"],
      ["fr", "fr"],
    ] as const) {
      expect(DOC_ROUTES.filter((doc) => doc.locale === locale).map((doc) => doc.slug)).toEqual(
        translatedSlugs.map((slug) => slug.replace("docs/", `docs/${prefix}/`)),
      );
    }
  });

  it.each([
    [
      "pt-BR",
      "pt-br",
      [
        "Converter CHD em ISO, BIN/CUE ou GDI online",
        "Converter ISO ou BIN/CUE em CHD online",
        "Converter RVZ em ISO online",
        "Patch em ROM online: BPS, IPS, UPS e xdelta",
        "Converter Z3DS ou ZCCI em CCI online",
        "Converter ISO em RVZ online",
        "Converter 3DS em Z3DS e ZCCI online",
        "Converter CIA em CCI online",
        "Aplicar um patch BPS em uma ROM online",
        "Aplicar um patch IPS em uma ROM online",
        "Aplicar patch xdelta em ROM ou disco online",
        "Corrigir erros de checksum de uma ROM",
        "Editar saves de Pokémon online",
        "Jogar e testar ROMs no navegador",
      ],
    ],
    [
      "de",
      "de",
      [
        "CHD in ISO, BIN/CUE oder GDI umwandeln",
        "ISO oder BIN/CUE in CHD umwandeln",
        "RVZ in ISO umwandeln",
        "ROMs patchen: BPS, IPS, UPS und xdelta",
        "Z3DS oder ZCCI in CCI umwandeln",
        "ISO in RVZ umwandeln",
        "3DS zu Z3DS und ZCCI komprimieren",
        "CIA in CCI umwandeln",
        "BPS-Patch auf eine ROM anwenden",
        "IPS-Patch auf eine ROM anwenden",
        "xdelta-Patch auf ROM oder Disc anwenden",
        "Prüfsummenfehler einer ROM beheben",
        "Pokémon-Spielstände online bearbeiten",
        "ROMs im Browser spielen und testen",
      ],
    ],
    [
      "fr",
      "fr",
      [
        "Convertir CHD en ISO, BIN/CUE ou GDI en ligne",
        "Convertir ISO ou BIN/CUE en CHD en ligne",
        "Convertir RVZ en ISO en ligne",
        "Patcher une ROM : BPS, IPS, UPS ou xdelta",
        "Décompresser Z3DS ou ZCCI en CCI en ligne",
        "Convertir ISO en RVZ en ligne",
        "Compresser 3DS en Z3DS et ZCCI en ligne",
        "Convertir CIA en CCI : fichiers 3DS en ligne",
        "Appliquer un patch BPS à une ROM en ligne",
        "Appliquer un patch IPS à une ROM en ligne",
        "Appliquer un patch xdelta sur ROM ou disque",
        "Corriger une erreur de somme de contrôle",
        "Modifier des sauvegardes Pokémon en ligne",
        "Jouer et tester des ROM en ligne",
      ],
    ],
  ])("publishes each %s guide with localized titles", (locale, prefix, titles) => {
    const docs = DOC_ROUTES.filter((doc) => doc.locale === locale);
    expect(docs.map((doc) => doc.slug)).toEqual(
      translatedSlugs.map((slug) => slug.replace("docs/", `docs/${prefix}/`)),
    );
    expect(docs.map((doc) => doc.title)).toEqual(titles);
  });

  it("marks a translated guide's page language and keeps the shell's language apart", () => {
    const shell = SHELL.replace("<html>", '<html data-channel="prod" lang="en" translate="no">');
    const spanish = createDocsRouteHtml(shell, route({ locale: "es", slug: "docs/es/extract-chd" }), "prod", "");
    expect(spanish).toContain('<html data-channel="prod" lang="es" data-shell-language="en" translate="no">');
    expect(findGraphEntity(spanish, "TechArticle").inLanguage).toBe("es");

    const english = createDocsRouteHtml(shell, route(), "prod", "");
    expect(english).toContain('<html data-channel="prod" lang="en" translate="no">');
    expect(findGraphEntity(english, "TechArticle").inLanguage).toBe("en");
  });

  it("dates the page only when its last change is known", () => {
    const dated = createDocsRouteHtml(SHELL, route(), "prod", "", "2026-10-01T12:00:00.000Z");
    expect(findGraphEntity(dated, "TechArticle").dateModified).toBe("2026-10-01T12:00:00.000Z");
    expect(findGraphEntity(createDocsRouteHtml(SHELL, route(), "prod", "", null), "TechArticle")).not.toHaveProperty(
      "dateModified",
    );
  });

  it("keeps guide text from closing the inline script", () => {
    const title = "FAQ</script><script>alert(1)</script>";
    const html = createDocsRouteHtml(SHELL, route({ title }), "prod", "");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(findGraphEntity(html, "TechArticle").headline).toBe(title);
  });
});

describe("withDocsBase", () => {
  const baseOf = (html: string) => html.match(/<base href="([^"]*)" \/>/)?.[1] ?? null;

  // Both copies resolve ./assets/ to the app root wherever the app is served, so no
  // copy may carry a root-absolute base that would escape a sub-path deployment.
  it.each([
    ["docs", false, "./"],
    ["docs", true, "../"],
    ["docs/faq", false, "../"],
    ["docs/faq", true, "../../"],
  ])("resolves %s (directory index: %s) to the app root", (slug, directoryIndex, expected) => {
    expect(baseOf(withDocsBase(SHELL, slug, directoryIndex))).toBe(expected);
  });

  it("never emits a root-absolute base for any published guide", () => {
    for (const { slug } of DOC_ROUTES) {
      for (const directoryIndex of [false, true]) {
        expect(baseOf(withDocsBase(SHELL, slug, directoryIndex)) ?? "").not.toBe("/");
      }
    }
  });

  it("writes screenshot paths relative so the base resolves them on any deployment", () => {
    const html = SHELL.replace(
      "</body>",
      '<picture><source srcset="/docs/screenshots/a.avif 1x, /docs/screenshots/a@2x.avif 2x"><img src="/docs/screenshots/a.webp"></picture><img src="//cdn.example/b.png"></body>',
    );
    for (const directoryIndex of [false, true]) {
      const out = withDocsBase(html, "docs/faq", directoryIndex);
      expect(out).toContain('srcset="docs/screenshots/a.avif 1x, docs/screenshots/a@2x.avif 2x"');
      expect(out).toContain('<img src="docs/screenshots/a.webp">');
      expect(out).toContain('<img src="//cdn.example/b.png">');
    }
  });

  it("leaves the route metadata pass free of a base", () => {
    expect(createDocsRouteHtml(SHELL, route(), "prod", "")).not.toContain("<base");
  });
});

describe("documentation image paths", () => {
  const render = (body: string) =>
    createDocRoute(
      { file: "how-to/apply-patches.md", label: "Apply patches", slug: "docs/apply-patches" },
      `# Apply patches\n\nApply a patch to a ROM.\n\n${body}`,
    ).html;

  it("publishes relative raw HTML picture sources under the docs screenshot route", () => {
    const html = render(
      '<picture><source srcset="../screenshots/patch-form.webp 1x, ../screenshots/patch-form@2x.webp 2x"><img src="../screenshots/patch-form.png"></picture>',
    );

    expect(html).toContain(
      '<source srcset="/docs/screenshots/patch-form.webp 1x, /docs/screenshots/patch-form@2x.webp 2x">',
    );
    expect(html).toContain('<img src="/docs/screenshots/patch-form.png">');
  });

  it("lazy-loads Markdown images after rewriting their paths", () => {
    expect(render("![Patch form](../screenshots/patch-form.png)")).toContain(
      '<img loading="lazy" decoding="async" src="/docs/screenshots/patch-form.png" alt="Patch form">',
    );
  });

  it("does not rewrite external raw HTML image paths", () => {
    const html = render(
      '<picture><source srcset="https://example.com/patch.webp 1x"><img src="https://example.com/patch.png"></picture><script src="../screenshots/example.js"></script>',
    );

    expect(html).toContain('srcset="https://example.com/patch.webp 1x"');
    expect(html).toContain('src="https://example.com/patch.png"');
    expect(html).toContain('src="../screenshots/example.js"');
  });
});

describe("documentation descriptions", () => {
  const source = { file: "reference/example.md", label: "Example", slug: "docs/example" };

  it("uses prose instead of a Markdown table for the search description", () => {
    const result = createDocRoute(
      source,
      "# Example\n\n| System | Decoder |\n| --- | --- |\n| NES | Game Genie |\n\nSupported **cheat codes** for [ROMs](./roms.md).",
    );
    expect(result.description).toBe("Supported cheat codes for ROMs.");
  });

  it("rejects documents without a descriptive paragraph", () => {
    expect(() =>
      createDocRoute(source, "# Example\n\n| System | Decoder |\n| --- | --- |\n| NES | Game Genie |"),
    ).toThrow("must start with a descriptive paragraph");
  });
});

describe("documentation sample links", () => {
  const source = { file: "tutorials/example.md", label: "Example", slug: "docs/example" };

  it("serves repository practice files from the site at the same path", () => {
    const { html } = createDocRoute(
      source,
      "# Example\n\nIntro.\n\n[disc](../samples/compressed-disc/practice-disc.chd)\n[other](../samples/compressed-disc/missing.chd)\n",
    );
    expect(html).toContain('href="/docs/samples/compressed-disc/practice-disc.chd"');
    expect(html).toContain("/blob/main/docs/samples/compressed-disc/missing.chd");
  });

  it("keeps generated practice files and app routes on the current deployment", () => {
    const { html } = createDocRoute(
      source,
      "# Example\n\nIntro.\n\n[zip](https://rom-weaver.com/first-weave.zip)\n[app](https://rom-weaver.com/compress-files)\n",
    );
    expect(html).toContain('href="/first-weave.zip"');
    expect(html).toContain('href="/compress-files"');
    expect(html).not.toContain("https://rom-weaver.com");
  });

  it("points translated guides at localized tool routes and keeps docs and sample links unchanged", () => {
    const markdown =
      "# Example\n\nIntro.\n\n[tool](https://rom-weaver.com/apply-rom-patches?x=1#top)\n[home](https://rom-weaver.com/)\n[docs](https://rom-weaver.com/docs/faq)\n[sample](https://rom-weaver.com/hello-world.nes)\n[archive](https://rom-weaver.com/first-weave.zip)\n";
    for (const [locale, prefix] of [
      ["es", "es"],
      ["de", "de"],
      ["pt-BR", "pt-br"],
      ["id", "id"],
      ["fr", "fr"],
    ]) {
      const { html } = createDocRoute({ ...source, locale, slug: `docs/${prefix}/example` }, markdown);
      const toolPrefix = `/${prefix}`;
      const homeHref = `/${prefix}`;
      expect(html).toContain(`href="${toolPrefix}/apply-rom-patches?x=1#top"`);
      expect(html).toContain(`href="${homeHref}"`);
      expect(html).toContain('href="/docs/faq"');
      expect(html).toContain('href="/hello-world.nes"');
      expect(html).toContain('href="/first-weave.zip"');
    }
  });
});

describe("translated guide metadata", () => {
  it("keeps every translated guide's production title at most 60 characters", () => {
    const tooLong = DOC_ROUTES.filter((doc) => doc.locale)
      .map((doc) => ({ slug: doc.slug, title: createDocsSeoMetadata(doc).title }))
      .filter(({ title }) => title.length > 60);
    expect(tooLong).toEqual([]);
  });

  it("keeps every translated guide's search description between 100 and 160 characters", () => {
    const outOfRange = DOC_ROUTES.filter((doc) => doc.locale)
      .filter((doc) => doc.description.length < 100 || doc.description.length > 160)
      .map((doc) => ({ slug: doc.slug, length: doc.description.length }));
    expect(outOfRange).toEqual([]);
  });
});

describe("published doc titles", () => {
  // Search results truncate titles past 60 characters.
  it("keeps every indexed production page title at most 60 characters", () => {
    const tooLong = DOC_ROUTES.filter((doc) => !doc.noindex)
      .map((doc) => ({ slug: doc.slug, title: createDocsSeoMetadata(doc).title }))
      .filter(({ title }) => title.length > 60);
    expect(tooLong).toEqual([]);
  });

  it("includes .3ds and .cci in the Z3DS extract title", () => {
    const doc = DOC_ROUTES.find((route) => route.slug === "docs/extract-z3ds");
    if (!doc) throw new Error("docs/extract-z3ds is missing");
    const title = createDocsSeoMetadata(doc).title;
    expect(title).toContain(".3ds");
    expect(title).toContain(".cci");
    expect(title.length).toBeLessThanOrEqual(60);
  });
});
