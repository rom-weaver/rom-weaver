// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../../src/webapp/build-channel.ts", () => ({
  CHANNEL_BADGE: "",
  DEFAULT_CHANNEL_ACCENT: "madder",
  IS_PRODUCTION_CHANNEL: true,
}));

import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { DocsPage, preloadDocsHtml } from "../../src/webapp/docs-page.tsx";

const page = (slug: string, active = true) => (
  <RomWeaverSettingsProvider settings={{ language: "en" }}>
    <DocsPage active={active} slug={slug} />
  </RomWeaverSettingsProvider>
);

beforeAll(async () => {
  await Promise.all(["docs/faq", "docs/game-save-development"].map((slug) => preloadDocsHtml(slug)));
});

afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
});

describe("DocsPage robots metadata", () => {
  it("updates robots metadata when moving between indexed and noindex guides", () => {
    document.head.innerHTML = '<meta name="robots" content="noindex, follow" />';
    const robots = () => document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content;

    const view = render(page("docs/faq"));
    expect(robots()).toBe("index, follow");

    view.rerender(page("docs/game-save-development"));
    expect(robots()).toBe("noindex, follow");

    view.rerender(page("docs/faq"));
    expect(robots()).toBe("index, follow");

    view.rerender(page("docs/game-save-development"));
    expect(robots()).toBe("noindex, follow");

    view.rerender(page("docs/game-save-development", false));
    expect(robots()).toBe("index, follow");
  });
});
