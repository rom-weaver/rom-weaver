import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createLocalizedWorkflowRoute,
  createSocialImageMetadata,
  hasRouteSocialCard,
  LEGACY_WORKFLOW_ROUTES,
  localizedWorkflowSlug,
  readWorkflowEntryFromPathname,
  readWorkflowLocaleFromPathname,
  routeSocialImageUrl,
  SITE_NAME,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_LOCALES,
  WORKFLOW_SEO_ROUTES,
  workflowHtmlLang,
  workflowLanguageAlternates,
  workflowOgLocales,
  withChannelBadge,
} from "../../src/webapp/workflow-seo.mjs";

describe("workflow SEO titles", () => {
  it.each(Object.entries(WORKFLOW_SEO_ROUTES).filter(([id]) => id !== "home"))(
    "%s names the page before the site: 'X | ROM Weaver'",
    (_id, route) => {
      expect(route.title.endsWith(` | ${SITE_NAME}`) || route.title === SITE_NAME).toBe(true);
      expect(route.title).not.toContain(`${SITE_NAME}:`);
    },
  );

  // The apex leads with the brand so a search for the bare name matches its title.
  it("home leads with the site name: 'ROM Weaver: X'", () => {
    expect(WORKFLOW_SEO_ROUTES.home.title.startsWith(`${SITE_NAME}: `)).toBe(true);
  });
});

describe("withChannelBadge", () => {
  it("marks every title shape with the channel and leaves production alone", () => {
    expect(withChannelBadge("What's new | ROM Weaver", "Beta")).toBe("What's new | ROM Weaver Beta");
    expect(withChannelBadge("Trim ROM | ROM Weaver", "Nightly")).toBe("Trim ROM | ROM Weaver Nightly");
    expect(withChannelBadge("ROM Weaver", "Beta")).toBe("ROM Weaver Beta");
    expect(withChannelBadge("What's new | ROM Weaver", "")).toBe("What's new | ROM Weaver");
  });

  it("inserts a label with replacement patterns literally", () => {
    expect(withChannelBadge("What's new | ROM Weaver", "QA $& $1")).toBe("What's new | ROM Weaver QA $& $1");
  });
});

describe("createSocialImageMetadata", () => {
  const readAlt = (slug: string) =>
    createSocialImageMetadata(slug, "Page title").find(([, name]) => name === "og:image:alt")?.[2];

  it("describes the shared image as index.html does, and a page's own card by its title", () => {
    const indexHtml = fs.readFileSync(path.resolve(import.meta.dirname, "../../index.html"), "utf8");
    expect(indexHtml).toContain(`content="${readAlt("")}"`);
    expect(readAlt("apply-rom-patches")).toBe("Page title");
  });

  it("returns each page's own card URL and the shared card for home", () => {
    expect(routeSocialImageUrl("")).toBe("https://rom-weaver.com/social-preview.png");
    expect(routeSocialImageUrl("apply-rom-patches")).toBe("https://rom-weaver.com/social/apply-rom-patches.png");
  });

  it("emits the default Open Graph locale in index.html", () => {
    const indexHtml = fs.readFileSync(path.resolve(import.meta.dirname, "../../index.html"), "utf8");
    expect(indexHtml).toContain('<meta property="og:locale" content="en_US" />');
  });
});

describe("legacy workflow aliases", () => {
  it("redirects the retired /tools route to PPF undo", () => {
    expect(LEGACY_WORKFLOW_ROUTES.tools).toBe("ppf-undo");
  });
});

describe("localized tool routes", () => {
  it("uses the shipped UI locales as URL prefixes and BCP-47 language tags", () => {
    expect(
      WORKFLOW_LOCALES.map(({ code, hreflang, htmlLang, ogLocale, prefix }) => ({
        code,
        hreflang,
        htmlLang,
        ogLocale,
        prefix,
      })),
    ).toEqual([
      { code: "es", hreflang: "es", htmlLang: "es", ogLocale: "es_ES", prefix: "es" },
      { code: "de", hreflang: "de", htmlLang: "de", ogLocale: "de_DE", prefix: "de" },
      { code: "pt-br", hreflang: "pt-BR", htmlLang: "pt-BR", ogLocale: "pt_BR", prefix: "pt-br" },
      { code: "id", hreflang: "id", htmlLang: "id", ogLocale: "id_ID", prefix: "id" },
      { code: "fr", hreflang: "fr", htmlLang: "fr", ogLocale: "fr_FR", prefix: "fr" },
    ]);
    expect(workflowHtmlLang("pt-br")).toBe("pt-BR");
    expect(workflowHtmlLang("en")).toBe("en");
  });

  it("builds localized slugs, entry lookups, and locale lookups", () => {
    expect(localizedWorkflowSlug("", "es")).toBe("es");
    expect(localizedWorkflowSlug("apply-rom-patches", "pt-br")).toBe("pt-br/apply-rom-patches");
    expect(localizedWorkflowSlug("apply-rom-patches", "en")).toBe("apply-rom-patches");
    expect(readWorkflowLocaleFromPathname("/es")).toBe("es");
    expect(readWorkflowLocaleFromPathname("/de/apply-rom-patches.html")).toBe("de");
    expect(readWorkflowLocaleFromPathname("/rom-weaver/pt-br/apply-cheats", "/rom-weaver/")).toBe("pt-br");
    expect(readWorkflowLocaleFromPathname("/apply-rom-patches")).toBeNull();
    expect(readWorkflowLocaleFromPathname("/es/apply-patches")).toBeNull();
    expect(readWorkflowLocaleFromPathname("/es/apply-patch")).toBeNull();
    expect(readWorkflowLocaleFromPathname("/es/missing")).toBeNull();
    expect(readWorkflowLocaleFromPathname("/de/docs/faq")).toBeNull();
    expect(readWorkflowEntryFromPathname("/es/apply-cheats")).toBe("apply-cheats");
    expect(readWorkflowEntryFromPathname("/pt-br/apply-cheats/index.html")).toBe("apply-cheats");
    expect(readWorkflowEntryFromPathname("/rom-weaver/de/convert-save.html", "/rom-weaver/")).toBe("convert-save");
    expect(readWorkflowEntryFromPathname("/es/apply-rom-patches")).toBeNull();
  });

  it("builds bidirectional language alternates and Open Graph locales", () => {
    expect(workflowLanguageAlternates("")).toEqual([
      { hreflang: "en", slug: "" },
      { hreflang: "es", slug: "es" },
      { hreflang: "de", slug: "de" },
      { hreflang: "pt-BR", slug: "pt-br" },
      { hreflang: "id", slug: "id" },
      { hreflang: "fr", slug: "fr" },
      { hreflang: "x-default", slug: "" },
    ]);
    expect(workflowLanguageAlternates("apply-rom-patches").map(({ slug }) => slug)).toEqual([
      "apply-rom-patches",
      "es/apply-rom-patches",
      "de/apply-rom-patches",
      "pt-br/apply-rom-patches",
      "id/apply-rom-patches",
      "fr/apply-rom-patches",
      "apply-rom-patches",
    ]);
    expect(workflowOgLocales("en")).toEqual({
      alternates: ["es_ES", "de_DE", "pt_BR", "id_ID", "fr_FR"],
      current: "en_US",
    });
    expect(workflowOgLocales("pt-br")).toEqual({
      alternates: ["en_US", "es_ES", "de_DE", "id_ID", "fr_FR"],
      current: "pt_BR",
    });
  });

  it("creates localized route objects with localized social cards but shared home cards", () => {
    for (const locale of WORKFLOW_LOCALES) {
      for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
        const localized = createLocalizedWorkflowRoute(route, locale.code);
        expect(localized.locale).toBe(locale);
        expect(localized.slug).toBe(localizedWorkflowSlug(route.slug, locale.code));
        expect(localized.title.length).toBeLessThanOrEqual(60);
        expect(localized.description.length).toBeGreaterThanOrEqual(100);
        expect(localized.description.length).toBeLessThanOrEqual(155);
        if (route.slug) {
          expect(hasRouteSocialCard(localized.slug)).toBe(true);
          expect(routeSocialImageUrl(localized.slug)).toBe(
            `https://rom-weaver.com/social/${locale.code}-${route.slug}.png`,
          );
        } else {
          expect(hasRouteSocialCard(localized.slug)).toBe(false);
          expect(routeSocialImageUrl(localized.slug)).toBe("https://rom-weaver.com/social-preview.png");
        }
      }
    }
    expect(createLocalizedWorkflowRoute(WORKFLOW_SEO_ROUTES.home, "en").slug).toBe("");
  });
});
