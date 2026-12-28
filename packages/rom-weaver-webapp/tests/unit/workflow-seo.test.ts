import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createSocialImageMetadata,
  LEGACY_WORKFLOW_ROUTES,
  routeSocialImageUrl,
  SITE_NAME,
  WORKFLOW_SEO_ROUTES,
  withChannelBadge,
} from "../../src/webapp/workflow-seo.mjs";

describe("workflow SEO titles", () => {
  it.each(Object.entries(WORKFLOW_SEO_ROUTES).filter(([id]) => id !== "home"))(
    "%s names the page before the site: 'X | rom-weaver'",
    (_id, route) => {
      expect(route.title.endsWith(` | ${SITE_NAME}`) || route.title === SITE_NAME).toBe(true);
      expect(route.title).not.toContain(`${SITE_NAME}:`);
    },
  );

  // The apex leads with the brand so a search for the bare name matches its title.
  it("home leads with the site name: 'rom-weaver: X'", () => {
    expect(WORKFLOW_SEO_ROUTES.home.title.startsWith(`${SITE_NAME}: `)).toBe(true);
  });
});

describe("withChannelBadge", () => {
  it("marks every title shape with the channel and leaves production alone", () => {
    expect(withChannelBadge("What's new | rom-weaver", "Beta")).toBe("What's new | rom-weaver Beta");
    expect(withChannelBadge("Trim ROM | rom-weaver", "Nightly")).toBe("Trim ROM | rom-weaver Nightly");
    expect(withChannelBadge("rom-weaver", "Beta")).toBe("rom-weaver Beta");
    expect(withChannelBadge("What's new | rom-weaver", "")).toBe("What's new | rom-weaver");
  });

  it("inserts a label with replacement patterns literally", () => {
    expect(withChannelBadge("What's new | rom-weaver", "QA $& $1")).toBe("What's new | rom-weaver QA $& $1");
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
