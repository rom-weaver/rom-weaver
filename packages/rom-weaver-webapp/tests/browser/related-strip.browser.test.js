import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { createLocalizer, preloadCatalog } from "../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { RelatedStrip } from "../../src/webapp/components/related-strip.tsx";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";

const LANGUAGES = ["de", "en", "es"];
const CASES = LANGUAGES.flatMap((language) => [320, 393, 1280].map((width) => ({ language, width })));

test.each(CASES)("related labels do not overlap in $language at $width pixels", async ({ language, width }) => {
  await page.viewport(width, 852);
  await preloadCatalog(language);
  const host = document.createElement("div");
  host.className = "rw-app";
  host.style.padding = "16px";
  document.body.replaceChildren(host);
  const root = createRoot(host);
  try {
    root.render(
      createElement(
        RomWeaverSettingsProvider,
        { settings: { language } },
        createElement(RelatedStrip, { entryKey: "not-found", onSelectTab: vi.fn() }),
      ),
    );
    const hint = createLocalizer(language).message("ui.related.hintGuide");
    await expect.poll(() => host.querySelector(".related-row-guide .related-hint")?.textContent).toBe(hint);
    for (const row of host.querySelectorAll(".related-row")) {
      const label = row.querySelector(".related-label");
      const hintLine = row.querySelector(".related-hint");
      const range = document.createRange();
      range.selectNodeContents(label);
      expect(range.getBoundingClientRect().bottom).toBeLessThanOrEqual(hintLine.getBoundingClientRect().bottom);
      expect(label.getBoundingClientRect().bottom).toBeLessThanOrEqual(hintLine.getBoundingClientRect().top + 1);
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    }
  } finally {
    root.unmount();
    await page.viewport(1280, 900);
  }
});
