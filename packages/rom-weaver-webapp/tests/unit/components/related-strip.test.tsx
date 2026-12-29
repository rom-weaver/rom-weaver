// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { ALPHA_WORKFLOW_VIEWS } from "../../../src/webapp/app-routes.ts";
import { RelatedStrip } from "../../../src/webapp/components/related-strip.tsx";

/**
 * RelatedStrip contract: up to two tool rows plus one guide row, each kind
 * styled distinctly ("Tool" filled/thread-colored, "Guide" outlined). Every
 * row is a real `<a href>`; plain tool rows also call the caller's own
 * `onSelectTab` on unmodified clicks so they can carry a selection forward.
 * An alpha tool row is always in the markup, marked `data-alpha` for the CSS
 * gate. The prerendered document cannot branch on a per-user setting.
 */

afterEach(cleanup);

const withSettings = (children: ReactNode, settings: Record<string, unknown> = {}) => (
  <RomWeaverSettingsProvider settings={settings}>{children}</RomWeaverSettingsProvider>
);

describe("RelatedStrip", () => {
  it("renders nothing for an entry key with no related links", () => {
    const { container } = render(withSettings(<RelatedStrip entryKey="unknown-key" onSelectTab={vi.fn()} />));
    expect(container.querySelector("nav.related-strip")).toBeNull();
  });

  it("renders nothing for completed Apply, Create, and Trim tools", () => {
    const { container } = render(withSettings(<RelatedStrip entryKey="patcher" onSelectTab={vi.fn()} />));
    expect(container.querySelector("nav.related-strip")).toBeNull();
    expect(
      render(withSettings(<RelatedStrip entryKey="creator" onSelectTab={vi.fn()} />)).container.querySelector(
        "nav.related-strip",
      ),
    ).toBeNull();
    expect(
      render(withSettings(<RelatedStrip entryKey="trim" onSelectTab={vi.fn()} />)).container.querySelector(
        "nav.related-strip",
      ),
    ).toBeNull();
  });

  it("explains that Identify carries its ROM selection into Apply", () => {
    const onSelectTab = vi.fn();
    const { container } = render(withSettings(<RelatedStrip entryKey="identify" onSelectTab={onSelectTab} />));

    expect(container.querySelector(".related-label")?.textContent).toBe("Use this ROM in Apply");
    expect(container.querySelector(".related-hint")?.textContent).toBe("Keeps this selection");
    expect(container.querySelector(".related-row-guide")).toBeNull();
    const toolLink = container.querySelector(".related-row-tool") as HTMLAnchorElement;
    expect(toolLink.tagName).toBe("A");
    expect(toolLink.getAttribute("href")).toBe("/apply-rom-patches");
    fireEvent.click(toolLink);
    expect(onSelectTab).toHaveBeenCalledWith("patcher");
  });

  it("renders a guide row as a plain link to the docs slug", () => {
    const { container } = render(withSettings(<RelatedStrip entryKey="not-found" onSelectTab={vi.fn()} />));
    const guideLink = container.querySelector(".related-row-guide") as HTMLAnchorElement;
    expect(guideLink.tagName).toBe("A");
    expect(guideLink.getAttribute("href")).toBe("/docs/faq");
  });

  it("renders only the docs-page tool row for a docs slug key, with no guide row", () => {
    const { container } = render(withSettings(<RelatedStrip entryKey="docs/cli-trim" onSelectTab={vi.fn()} />, {}));
    expect(container.querySelectorAll(".related-row-guide")).toHaveLength(0);
    const labels = [...container.querySelectorAll(".related-row-tool .related-label")].map((el) => el.textContent);
    expect(labels).toEqual(["Trim ROMs"]);
  });

  it("keeps an alpha-only strip in the markup for the CSS gate to hide", () => {
    // No view is alpha right now, so mark one for the duration of the test.
    (ALPHA_WORKFLOW_VIEWS as Set<string>).add("save-editor");
    onTestFinished(() => (ALPHA_WORKFLOW_VIEWS as Set<string>).delete("save-editor"));
    const { container } = render(
      withSettings(<RelatedStrip entryKey="docs/edit-game-saves" onSelectTab={vi.fn()} />, {
        alphaToolsEnabled: false,
      }),
    );
    // The strip stays. The `:root[data-alpha-tools-enabled="false"]` rule hides the row,
    // and with no unmarked sibling, the whole nav.
    expect(container.querySelector("nav.related-strip")).not.toBeNull();
    expect(container.querySelectorAll("li:not([data-alpha])")).toHaveLength(0);
  });
});
