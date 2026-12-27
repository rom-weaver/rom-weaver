// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { DOC_PAGE_LOADERS, DOC_ROUTES } from "virtual:rom-weaver-docs";
import { createDocRoute } from "../../src/webapp/docs-content.mjs";
import {
  createDocsSearchIndex,
  findSearchLiteral,
  findSearchToken,
  searchDocs,
  searchTokens,
} from "../../src/webapp/docs-search.mjs";

const route = createDocRoute(
  { file: "how-to/fixture.md", label: "Checksum guide", slug: "docs/fixture" },
  `# Checksum guide

Find the right checksum workflow here.

## Repair checksum errors

Use the checksum tool when a file does not match.

## Browser storage

The browser keeps large files in OPFS storage.
`,
);
const [indexedRoute] = createDocsSearchIndex([route]);
const faqRoute = createDocRoute(
  { file: "faq.md", label: "FAQ", slug: "docs/faq" },
  `# Frequently asked questions

This page answers common questions.

<!-- START doctoc -->
## Table of contents

- [Files and privacy](#files-and-privacy)
- [CLI and support](#cli-and-support)

<!-- END doctoc -->

## Files and privacy

Privacy stays local.

## CLI and support

Report bugs through the security policy.
`,
);
const [indexedFaqRoute] = createDocsSearchIndex([faqRoute]);
const cliRoute = createDocRoute(
  { file: "how-to/cli-fixture.md", label: "Apply with the CLI", slug: "docs/cli-fixture" },
  `# Apply with the CLI

Apply patches from a terminal. Expect a checksum report in every run.

## Check the output

Pass \`--expect\` to compare the output checksum. The expected value comes from a hash database.

## Verify the input

Pass \`--expect-in\` to check the ROM before patching, and \`--expect\` for the result.

## Recover from errors

Errors explain what went wrong.

### Browser storage is full

The app says "Couldn't save the result. Free up storage, or choose a folder the browser can write to."
Delete kept Test ROMs, then try again.

### There wasn't enough memory to finish this

Close other tabs, or use the native CLI for very large files.
`,
);
const [indexedCliRoute] = createDocsSearchIndex([cliRoute]);
const anchorOf = (result: ReturnType<typeof searchDocs>[number] | undefined) => result?.heading?.id ?? result?.entry.id;
const publishedIndex = async () =>
  createDocsSearchIndex(
    await Promise.all(
      DOC_ROUTES.map(async (docRoute) => ({ ...docRoute, html: (await DOC_PAGE_LOADERS[docRoute.slug]()).html })),
    ),
  );

describe("docs search", () => {
  it("indexes the page title once and keeps it searchable", () => {
    const titled = createDocRoute(
      { file: "how-to/fixture.md", label: "Needle", slug: "docs/fixture" },
      "# Unique needle\n\nUse the tool for this task.",
    );
    const [indexed] = createDocsSearchIndex([titled]);
    expect(indexed.searchEntries[0].text.match(/Unique needle/g)).toHaveLength(1);
    expect(indexed.searchEntries[0].text).toContain("Use the tool for this task.");
    expect(searchDocs([indexed], "unique needle")[0]?.route.slug).toBe("docs/fixture");
  });

  it("does not index copy control labels", () => {
    const commands = createDocRoute(
      { file: "how-to/fixture.md", label: "Commands", slug: "docs/fixture" },
      "# Commands\n\nRun `rom-weaver setup`.\n\n```sh\nrom-weaver formats\n```",
    );
    const [indexed] = createDocsSearchIndex([commands]);
    expect(indexed.searchEntries[0].text).not.toContain("Copy");
    expect(indexed.searchEntries[0].text).toContain("rom-weaver setup");
    expect(indexed.searchEntries[0].text).toContain("rom-weaver formats");
  });

  it("normalizes punctuation and diacritics into searchable tokens", () => {
    expect(searchTokens("Éxtract, checksum-errors!")).toEqual(["extract", "checksum", "errors"]);
  });

  it("finds a typo in a section body and preserves its anchor", () => {
    const [result] = searchDocs([indexedRoute], "checksumm tool");

    expect(result?.entry.id).toBe("repair-checksum-errors");
    expect(result?.route.slug).toBe("docs/fixture");
    expect(result?.snippet).toContain("checksum tool");
  });

  it("returns the closest source word to highlight after a fuzzy match", () => {
    expect(findSearchToken("Use the checksum tool here.", "checksumm")?.text).toBe("checksum");
  });

  it("does not highlight a short word once the query has a longer one", () => {
    expect(findSearchToken("Download the playlist", "choose a folder the browser can write to")).toBeNull();
    expect(findSearchToken("Go to the end", "to")?.text).toBe("to");
  });

  it("highlights a long query word over a short one", () => {
    expect(
      findSearchToken("Save the playlist to a folder the browser can write to.", "free up storage in a folder")?.text,
    ).toBe("folder");
  });

  it("searches body text and returns a page-relative result when needed", () => {
    const [result] = searchDocs([indexedRoute], "OPFS");

    expect(result?.entry.id).toBe("browser-storage");
    expect(result?.entry.label).toBe("Browser storage");
  });

  it("keeps search text aligned when a page has an extra h2 contents block", () => {
    const [result] = searchDocs([indexedFaqRoute], "security policy");

    expect(result?.entry.id).toBe("cli-and-support");
  });

  it("does not match words nearly every guide holds, or guess at a short word", () => {
    expect(searchDocs([indexedRoute], "how to use the checksum tool")[0]?.entry.id).toBe("repair-checksum-errors");
    expect(searchDocs([indexedRoute], "how to use the playlist")).toEqual([]);
    expect(searchDocs([indexedRoute], "OPFX")[0]?.entry.id).toBe("browser-storage");
    // One letter from "not", but another word.
    expect(searchDocs([indexedRoute], "nat")).toEqual([]);
  });

  it("starts a page's excerpt after its title", () => {
    expect(searchDocs([indexedRoute], "workflow")[0]?.snippet).toMatch(/^…?Find the right checksum workflow/);
  });

  it("requires every query token and limits results", () => {
    expect(searchDocs([indexedRoute], "checksum missing-token")).toEqual([]);
    expect(
      searchDocs(
        Array.from({ length: 12 }, () => indexedRoute),
        "checksum",
        8,
      ),
    ).toHaveLength(8);
    expect(searchDocs([indexedRoute], "   ")).toEqual([]);
  });

  it("keeps generated search entries aligned with published section anchors", async () => {
    // Guide HTML ships as one lazy chunk per page; join it back onto the
    // metadata routes to index the published guides the way the build does.
    const publishedRoutes = await Promise.all(
      DOC_ROUTES.map(async (docRoute) => ({ ...docRoute, html: (await DOC_PAGE_LOADERS[docRoute.slug]()).html })),
    );
    for (const publishedRoute of createDocsSearchIndex(publishedRoutes)) {
      expect(publishedRoute.searchEntries.map((entry) => entry.id)).toEqual([
        null,
        ...publishedRoute.sections.map((section) => section.id),
      ]);
      expect(publishedRoute.searchEntries.every((entry) => entry.text.length > 0)).toBe(true);
    }
  });
  it("ranks the section with the complete flag first and excerpts it", () => {
    const [first] = searchDocs([indexedCliRoute], "--expect-in");

    expect(first?.entry.id).toBe("verify-the-input");
    expect(first?.snippet).toContain("--expect-in");
    expect(anchorOf(searchDocs([indexedCliRoute], "--expect")[0])).toBe("check-the-output");
  });

  it("marks only a result that holds the flag as written as exact", () => {
    expect(searchDocs([indexedCliRoute], "--expect-in").map((match) => match.exact)).toContain(true);
    expect(searchDocs([indexedCliRoute], "--expect-o").every((match) => !match.exact)).toBe(true);
  });

  it("finds a flag or quoted phrase as one literal, ignoring curly quotes and trailing punctuation", () => {
    expect(findSearchLiteral("Pass --expect-in first", "--expect-in")).toMatchObject({ index: 5, text: "--expect-in" });
    expect(findSearchLiteral("Pass --expect first", "--expect-in")).toBeNull();
    expect(findSearchLiteral("It said “couldn't save the result”", "Couldn't save the result.")).toMatchObject({
      index: 9,
    });
    expect(findSearchLiteral("checksum", "checksum")).toBeNull();
  });

  it("opens the h3 a heading query or a pasted error message matches", () => {
    for (const query of [
      "Browser storage is full",
      "Couldn't save the result. Free up storage, or choose a folder the browser can write to.",
    ]) {
      const [first] = searchDocs([indexedCliRoute], query);
      expect(first?.entry.id).toBe("recover-from-errors");
      expect(first?.heading).toMatchObject({ id: "browser-storage-is-full", label: "Browser storage is full" });
      expect(first?.snippet).not.toContain("storage is full");
    }
    const [memory] = searchDocs([indexedCliRoute], "There wasn't enough memory to finish this.");
    expect(memory?.heading?.id).toBe("there-wasnt-enough-memory-to-finish-this");
    expect(memory?.snippet).toMatch(/^…?Close other tabs/);
  });

  it("tolerates a missing word in a long pasted message", () => {
    const [first] = searchDocs([indexedCliRoute], "Could not save the result. Free up storage, or choose a folder");

    expect(first?.heading?.id).toBe("browser-storage-is-full");
  });

  it.each(["--expect-in", "--no-compress", "--patch-select"])(
    "opens the published section that documents %s first",
    async (flag) => {
      const [first] = searchDocs(await publishedIndex(), flag);

      expect(first?.snippet).toContain(flag);
      expect(anchorOf(first)).toBeTruthy();
      expect(findSearchLiteral(first?.entry.text ?? "", flag)).not.toBeNull();
    },
  );

  it.each([
    [
      "Couldn't save the result. Free up storage, or choose a folder the browser can write to.",
      "browser-storage-is-full",
    ],
    ["There wasn't enough memory to finish this.", "there-wasnt-enough-memory-to-finish-this"],
    ["Browser storage is full", "browser-storage-is-full"],
    ["Save won't load", "a-save-wont-load-or-doesnt-appear"],
    [
      "This archive is damaged or unsupported. Choose another archive or extract it on your device first.",
      "this-archive-is-damaged-or-unsupported",
    ],
  ])("opens the published recovery steps for %s", async (query, anchor) => {
    const [first] = searchDocs(await publishedIndex(), query);

    expect(first?.route.slug).toBe("docs/browser-settings");
    expect(anchorOf(first)).toBe(anchor);
  });
});
