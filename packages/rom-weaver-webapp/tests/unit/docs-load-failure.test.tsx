// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DOC_PAGE_LOADERS } from "virtual:rom-weaver-docs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocsPage, preloadDocsHtml } from "../../src/webapp/docs-page.tsx";

const FIRST = "docs/faq";
const loaders = DOC_PAGE_LOADERS as Record<string, () => Promise<{ html: string }>>;
const originals = { ...loaders };
let reload: ReturnType<typeof vi.fn>;

/** Opens a guide, then moves to one whose HTML chunk is gone from the host. */
const openMissingGuide = async (slug: string, holdsWork: () => boolean, onReload?: () => void) => {
  await preloadDocsHtml(FIRST);
  loaders[slug] = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
  const page = (current: string) => <DocsPage active holdsWork={holdsWork} onReload={onReload} slug={current} />;
  window.history.replaceState({}, "", `/${FIRST}`);
  const view = render(page(FIRST));
  window.history.replaceState({}, "", `/${slug}`);
  view.rerender(page(slug));
  return view;
};

beforeEach(() => {
  reload = vi.fn();
  vi.spyOn(window.location, "reload").mockImplementation(reload as () => void);
});

afterEach(() => {
  cleanup();
  Object.assign(loaders, originals);
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
});

describe("a guide that fails to load", () => {
  it("shows a message with Retry instead of a reload while files are staged", async () => {
    const slug = "docs/extract-chd";
    const onReload = vi.fn();
    const { container } = await openMissingGuide(slug, () => true, onReload);

    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("This guide didn’t load.");
    expect(container.querySelectorAll(".docs-article h1")).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledTimes(1);

    loaders[slug] = originals[slug] as (typeof loaders)[string];
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(container.querySelector(".docs-article [data-docs-markdown]")).not.toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("marks the failure notice with the interface language inside a translated guide", async () => {
    const { container } = await openMissingGuide("docs/es/extract-chd", () => true);

    const notice = await screen.findByRole("alert");
    expect(container.querySelector(".docs-article")?.getAttribute("lang")).toBe("es");
    expect(notice.closest("[lang]")?.getAttribute("lang")).toBe("en-us");
  });

  it("reloads to recover from a replaced build when nothing is staged", async () => {
    await openMissingGuide("docs/trim-roms-browser", () => false);

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not reload while offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await openMissingGuide("docs/pt-br/extract-chd", () => false);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});
