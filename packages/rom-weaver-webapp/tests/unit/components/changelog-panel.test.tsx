// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { act, type ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider, useUiLocalizer } from "../../../src/public/react/settings-context.tsx";
import { APP_BUILD_VERSION, APP_VERSION, COMMIT_HASH } from "../../../src/webapp/build-version.ts";
import releasePleaseConfig from "../../../../../release-please-config.json";
import { ChangelogPanel } from "../../../src/webapp/components/changelog-panel.tsx";
import { COMMIT_SECTIONS } from "../../../src/webapp/components/changelog-source.tsx";
import { CHANGELOG_DATA_SCRIPT_ID } from "../../../src/webapp/workflow-seo.mjs";

/**
 * Scope update assertions to the pending-deploy section because the changelog history can repeat the same entries.
 */

const REPOSITORY_URL = "https://github.com/rom-weaver/rom-weaver";
const CHANGELOG_URL = `${REPOSITORY_URL}/blob/main/CHANGELOG.md`;
// The commit view shows raw commits, which never reach CHANGELOG.md.
const COMMIT_LOG_URL = `${REPOSITORY_URL}/commits/main`;

const releaseOf = (version: string, notes: unknown[], truncated = false) => ({
  changelogUrl: CHANGELOG_URL,
  notes,
  repositoryUrl: REPOSITORY_URL,
  truncated,
  version,
});

const noteOf = (version: string, entries: unknown[], title = "Features") => ({
  groups: [{ entries, title }],
  version,
});

const UpdatingPanel = () => <ChangelogPanel active localizer={useUiLocalizer()} onReload={vi.fn()} updateReady />;
const SettledPanel = () => <ChangelogPanel active localizer={useUiLocalizer()} />;
const ControlledPanel = ({ updateReady }: { updateReady: boolean }) => (
  <ChangelogPanel active localizer={useUiLocalizer()} updateReady={updateReady} />
);

const withSettings = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);

const mockChangelog = (entries: unknown[]) => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      json: () => Promise.resolve(entries),
      ok: true,
    }),
  );
};

// The update section is the scope every assertion below belongs to.
const renderUpdate = async () => {
  const { container } = render(withSettings(<UpdatingPanel />));
  await waitFor(() => expect(container.querySelector(".changelog-update")).toBeTruthy());
  return within(container.querySelector(".changelog-update") as HTMLElement);
};

const setEmbeddedChangelog = (data: unknown) => {
  const script = document.createElement("script");
  script.id = CHANGELOG_DATA_SCRIPT_ID;
  script.type = "application/json";
  script.textContent = JSON.stringify(data);
  document.head.append(script);
  return script;
};

afterEach(() => {
  document.getElementById(CHANGELOG_DATA_SCRIPT_ID)?.remove();
  delete globalThis.__ROM_WEAVER_CHANGELOG__;
  vi.unstubAllGlobals();
});

describe("ChangelogPanel pending update", () => {
  it("renders the release notes as text and links the changelog", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [
          noteOf("9.9.9", [{ pr: "3", scope: "webapp", summary: "Shiny release feature" }]),
        ]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();

    // Each side of the header transition links to its release on GitHub.
    expect(
      (await update.findByRole("link", { name: `currently running version ${APP_VERSION}` })).getAttribute("href"),
    ).toBe(`${REPOSITORY_URL}/releases/tag/v${APP_VERSION}`);
    expect(update.getByRole("link", { name: "updating to version 9.9.9" }).getAttribute("href")).toBe(
      `${REPOSITORY_URL}/releases/tag/v9.9.9`,
    );
    expect(update.getByRole("heading", { name: "Features" })).toBeTruthy();
    expect(update.getByText("Shiny release feature")).toBeTruthy();
    expect(update.getByText("webapp:")).toBeTruthy();
    expect(update.getByRole("link", { name: "#3" }).getAttribute("href")).toBe(`${REPOSITORY_URL}/pull/3`);
    expect(update.getByRole("link", { name: "Full changelog" }).getAttribute("href")).toBe(CHANGELOG_URL);
  });

  it("shows only the highlights and collapses the other groups under All changes", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [
          {
            groups: [
              { entries: [{ pr: "7", summary: "Headline change" }], title: "Highlights" },
              { entries: [{ pr: "8", summary: "Small fix" }], title: "Bug Fixes" },
            ],
            version: "9.9.9",
          },
        ]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();
    const allChanges = (await update.findByText("All changes")).closest("details") as HTMLDetailsElement;

    expect(allChanges.open).toBe(false);
    expect(allChanges.contains(update.getByText("Small fix"))).toBe(true);
    expect(allChanges.contains(update.getByText("Headline change"))).toBe(false);
    expect(update.queryByRole("heading", { name: "Highlights" })).toBeNull();
  });

  it("renders highlight subsections above collapsed generated changes", async () => {
    mockChangelog([
      {
        date: "",
        hash: "release",
        release: releaseOf("9.9.9", [
          {
            groups: [
              {
                entries: [
                  { summary: "Legacy headline" },
                  { pr: "7", scope: "webapp", summary: "New workflow" },
                  { summary: "Fixed workflow" },
                ],
                sections: [
                  { title: "", entries: [{ summary: "Legacy headline" }] },
                  { title: "New features", entries: [{ pr: "7", scope: "webapp", summary: "New workflow" }] },
                  { title: "Fixes", entries: [{ summary: "Fixed workflow" }] },
                ],
                title: "Highlights",
              },
              { entries: [{ summary: "Rename the flag" }], title: "⚠ BREAKING CHANGES" },
              { entries: [{ summary: "Generated fix" }], title: "Bug Fixes" },
            ],
            version: "9.9.9",
          },
        ]),
        subject: "release",
      },
    ]);
    const update = await renderUpdate();
    const allChanges = (await update.findByText("All changes")).closest("details") as HTMLDetailsElement;
    expect(update.queryByRole("heading", { name: "Highlights" })).toBeNull();
    expect(update.getByRole("heading", { level: 3, name: "New features" })).toBeTruthy();
    expect(update.getByRole("heading", { level: 3, name: "Fixes" })).toBeTruthy();
    expect(update.getByRole("link", { name: "#7" }).getAttribute("href")).toBe(`${REPOSITORY_URL}/pull/7`);
    expect(allChanges.open).toBe(false);
    expect(update.queryAllByRole("heading", { level: 4 })).toHaveLength(0);
    for (const text of ["Legacy headline", "New workflow", "Fixed workflow", "Rename the flag"]) {
      expect(allChanges.contains(update.getByText(text))).toBe(false);
    }
    expect(allChanges.contains(update.getByText("Generated fix"))).toBe(true);
  });

  it("keeps the breaking-changes group visible next to the highlights", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [
          {
            groups: [
              { entries: [{ pr: "7", summary: "Headline change" }], title: "Highlights" },
              { entries: [{ summary: "Rename the flag" }], title: "⚠ BREAKING CHANGES" },
              { entries: [{ pr: "8", summary: "Small fix" }], title: "Bug Fixes" },
            ],
            version: "9.9.9",
          },
        ]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();
    const allChanges = (await update.findByText("All changes")).closest("details") as HTMLDetailsElement;

    expect(allChanges.contains(update.getByText("Rename the flag"))).toBe(false);
    expect(allChanges.contains(update.getByText("Small fix"))).toBe(true);
  });

  it("links the commit range from All changes to the previous release", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [
          noteOf("9.9.9", [{ pr: "3", summary: "Newest entry" }]),
          noteOf("9.9.8", [{ pr: "2", summary: "Older entry" }]),
        ]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();
    const compare = await update.findByRole("link", { name: /Compare v9\.9\.8…v9\.9\.9/ });

    expect(compare.getAttribute("href")).toBe(`${REPOSITORY_URL}/compare/v9.9.8...v9.9.9`);
    expect(compare.closest("details")?.open).toBe(false);
  });

  it("collapses every group when a release has no highlights", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ pr: "3", summary: "Only entry" }])]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();
    const allChanges = (await update.findByText("All changes")).closest("details") as HTMLDetailsElement;

    expect(allChanges.open).toBe(false);
    expect(allChanges.contains(update.getByText("Only entry"))).toBe(true);
  });

  it("offers the reload the update asks for", async () => {
    mockChangelog([{ date: "", hash: "a", subject: "feat(cli): add a flag" }]);

    const update = await renderUpdate();

    expect(await update.findByRole("button", { name: "Reload now" })).toBeTruthy();
  });

  it("records the incoming release on reload, since the notes above describe it", async () => {
    window.localStorage.clear();
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ summary: "Shiny release feature" }])]),
        subject: "release",
      },
    ]);
    const update = await renderUpdate();

    fireEvent.click(await update.findByRole("button", { name: "Reload now" }));

    expect(window.localStorage.getItem("rom-weaver-reloading-into-version")).toBe("9.9.9");
    expect(window.localStorage.getItem("rom-weaver-last-seen-version")).toBeNull();
  });

  it("stays out of the way when no update is waiting", async () => {
    mockChangelog([{ date: "", hash: "a", subject: "feat(cli): add a flag" }]);

    const { container } = render(withSettings(<SettledPanel />));

    await screen.findByText("add a flag");
    expect(container.querySelector(".changelog-update")).toBeNull();
  });

  it("treats markup in a summary as text, never as HTML", async () => {
    const summary = '<img src=x onerror="alert(1)"> markup';
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ pr: "3", summary }])]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();

    expect(await update.findByText(summary)).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("links the commit when an entry has no pull request", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ commit: "abc1234", summary: "No PR here" }])]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();

    expect((await update.findByRole("link", { name: "abc1234" })).getAttribute("href")).toBe(
      `${REPOSITORY_URL}/commit/abc1234`,
    );
  });

  it("renders every release the running build skipped, newest first", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [
          noteOf("9.9.9", [{ summary: "newest" }]),
          noteOf("9.8.0", [{ summary: "skipped" }]),
          noteOf(APP_VERSION, [{ summary: "already running" }]),
        ]),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();

    expect(await update.findByText("newest")).toBeTruthy();
    expect(update.getByText("skipped")).toBeTruthy();
    // The running version's own notes are not "what you're about to get".
    expect(update.queryByText("already running")).toBeNull();
    expect(update.getByRole("link", { name: "v9.8.0" }).getAttribute("href")).toBe(
      `${REPOSITORY_URL}/releases/tag/v9.8.0`,
    );
  });

  it.each([
    ["a release with no notes", releaseOf("9.9.9", [])],
    ["a note whose entries lack a summary", releaseOf("9.9.9", [noteOf("9.9.9", [{ pr: "3" }])])],
    ["a note with no groups array", releaseOf("9.9.9", [{ version: "9.9.9" }])],
    ["a release missing its repository url", { changelogUrl: CHANGELOG_URL, notes: [noteOf("9.9.9", [])] }],
    [
      "invalid highlight subsections",
      releaseOf("9.9.9", [
        {
          version: "9.9.9",
          groups: [{ title: "Highlights", entries: [], sections: [{ title: "Fixes", entries: [{}] }] }],
        },
      ]),
    ],
    ["a non-object release", "release notes"],
  ])("ignores %s and shows commits instead", async (_label, release) => {
    mockChangelog([
      { date: "2026-07-29T00:00:00Z", hash: "a", release, subject: "Some change" },
      { date: "2026-07-28T00:00:00Z", hash: "dev", subject: "Current build" },
    ]);

    const update = await renderUpdate();

    expect(await update.findByText("Some change")).toBeTruthy();
    // The commit view, not the release view: no version transition to 9.9.9.
    expect(update.queryByText(`v${APP_VERSION} → v9.9.9`)).toBeNull();
    // It still gets a header, pointing at the commit log.
    expect(update.getByRole("link", { name: "Full changelog" }).getAttribute("href")).toBe(COMMIT_LOG_URL);
  });

  it("keeps showing commits when the incoming build has the same version", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "nightly",
        release: releaseOf(APP_VERSION, [noteOf(APP_VERSION, [{ summary: "Previous release" }])]),
        subject: "Nightly change",
      },
      { date: "2026-07-28T00:00:00Z", hash: "dev", subject: "Current build" },
    ]);

    const update = await renderUpdate();

    expect(await update.findByText("Nightly change")).toBeTruthy();
    expect(update.queryByText("Previous release")).toBeNull();
    // No version bump, so each side of the header is a build, linking its commit.
    expect(update.getByRole("link", { name: "currently running build dev" }).getAttribute("href")).toBe(
      `${REPOSITORY_URL}/commit/dev`,
    );
    expect(update.getByRole("link", { name: "updating to build nightly" }).getAttribute("href")).toBe(
      `${REPOSITORY_URL}/commit/nightly`,
    );
    expect(update.getByRole("link", { name: "Full changelog" }).getAttribute("href")).toBe(COMMIT_LOG_URL);
  });

  it("does not present the running release commit as an incoming build", async () => {
    mockChangelog([
      {
        date: "2026-09-07T00:00:00Z",
        hash: COMMIT_HASH,
        release: releaseOf(APP_VERSION, [noteOf(APP_VERSION, [{ summary: "Already running" }])]),
        subject: "chore(main): release",
      },
    ]);

    const update = await renderUpdate();

    expect(update.queryByRole("link", { name: `updating to build ${COMMIT_HASH}` })).toBeNull();
    expect(update.getByText(APP_BUILD_VERSION)).toBeTruthy();
    expect(update.queryByText("Already running")).toBeNull();
  });

  it("repeats the full-changelog link at the end of a truncated release", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ summary: "newest" }])], true),
        subject: "release",
      },
    ]);

    const update = await renderUpdate();

    // One in the header, one where the entries run out. Both reach CHANGELOG.md.
    const links = await update.findAllByRole("link", { name: "Full changelog" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([CHANGELOG_URL, CHANGELOG_URL]);
  });

  it("repeats the commit-log link at the end of a truncated commit list", async () => {
    // No entry matches the running build, so the window itself is truncated.
    mockChangelog([{ date: "", hash: "a", subject: "feat(cli): add a flag" }]);

    const update = await renderUpdate();

    const links = await update.findAllByRole("link", { name: "Full changelog" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([COMMIT_LOG_URL, COMMIT_LOG_URL]);
  });

  it("renders commits as changelog groups, in release-please's order", async () => {
    mockChangelog([
      { date: "", hash: "a", subject: "fix(webapp): center the swap control (#253)" },
      { date: "", hash: "b", subject: "feat(cli): add a flag" },
      { date: "", hash: "c", subject: "not a conventional commit" },
      { date: "2026-07-28T00:00:00Z", hash: "dev", subject: "Current build" },
    ]);

    const update = await renderUpdate();

    const headings = await update.findAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Features", "Bug Fixes", "Other Changes"]);
    expect(update.getByText("center the swap control")).toBeTruthy();
    expect(update.getByText("webapp:")).toBeTruthy();
    // The squash-merge PR reference becomes the entry link.
    expect(update.getByRole("link", { name: "#253" }).getAttribute("href")).toBe(`${REPOSITORY_URL}/pull/253`);
    // No PR in the subject, so the commit itself is the link.
    expect(update.getByRole("link", { name: "b" }).getAttribute("href")).toBe(`${REPOSITORY_URL}/commit/b`);
    expect(update.getByText("not a conventional commit")).toBeTruthy();
  });

  it("lists the same changelog sections as release-please", () => {
    const sections = releasePleaseConfig.packages["."]["changelog-sections"];
    expect(COMMIT_SECTIONS.map(([type, section]) => ({ section, type }))).toEqual(sections);
  });

  it("puts types that share a release-please section in one group", async () => {
    mockChangelog([
      { date: "", hash: "a", subject: "ci: cache compiler output" },
      { date: "", hash: "b", subject: "ux(webapp): shorten the download label" },
      { date: "", hash: "c", subject: "refactor(cli): split the runner" },
      { date: "", hash: "d", subject: "style: an old retired type" },
      { date: "", hash: "e", subject: "a11y(webapp): label the swap control" },
      { date: "", hash: "f", subject: "i18n: add French" },
    ]);

    const update = await renderUpdate();

    const headings = await update.findAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "User Experience",
      "Accessibility",
      "Localization",
      "Internal",
      "Other Changes",
    ]);
    expect(update.getByText("label the swap control")).toBeTruthy();
    expect(update.getByText("cache compiler output")).toBeTruthy();
    expect(update.getByText("split the runner")).toBeTruthy();
  });

  it("skips the subject-less placeholder a git-less build uses to carry the notes", async () => {
    mockChangelog([
      {
        date: "",
        hash: "v9.9.9",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ summary: "docker release" }])]),
        subject: "",
      },
    ]);

    const update = await renderUpdate();

    expect(await update.findByText("docker release")).toBeTruthy();
    // The placeholder's hash is not a commit, so nothing links it as one.
    expect(update.queryByRole("link", { name: "v9.9.9" })?.getAttribute("href")).toBe(
      `${REPOSITORY_URL}/releases/tag/v9.9.9`,
    );
    expect(document.querySelector(`a[href="${REPOSITORY_URL}/commit/v9.9.9"]`)).toBeNull();
  });
});

describe("ChangelogPanel embedded data", () => {
  const embedded = [{ date: "2026-07-29T00:00:00Z", hash: "embedded", subject: "Embedded change" }];

  it("renders build-time data on first paint and refreshes without flashing loading", async () => {
    setEmbeddedChangelog(embedded);
    let resolveFetch: (value: unknown) => void = () => undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(withSettings(<SettledPanel />));

    expect(within(container).getByText("Embedded change")).toBeTruthy();
    expect(container.textContent).not.toContain("…");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" });
    await act(async () => {
      resolveFetch({
        json: () => Promise.resolve([{ date: "2026-07-29T00:00:00Z", hash: "fresh", subject: "Fresh change" }]),
        ok: true,
      });
    });
    expect(await screen.findByText("Fresh change")).toBeTruthy();
    expect(container.querySelector(".changelog-list")).toBeTruthy();
  });

  it("keeps the embedded data when the background refresh fails", async () => {
    setEmbeddedChangelog(embedded);
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(withSettings(<SettledPanel />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });

    expect(within(container).getByText("Embedded change")).toBeTruthy();
    expect(container.querySelector(".changelog-list")).toBeTruthy();
    expect(container.querySelector(".changelog-note button")).toBeNull();
  });

  it("adds the pending-update section only once the refresh has fetched the incoming changelog", async () => {
    setEmbeddedChangelog(embedded);
    let resolveFetch: (value: unknown) => void = () => undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(withSettings(<UpdatingPanel />));

    expect(within(container).getByText("Embedded change")).toBeTruthy();
    expect(container.querySelector(".changelog-update")).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      resolveFetch({
        json: () => Promise.resolve([{ date: "2026-07-29T00:00:00Z", hash: "fresh", subject: "Fresh change" }]),
        ok: true,
      });
    });
    await waitFor(() => expect(container.querySelector(".changelog-update")).toBeTruthy());
  });

  it("leaves the pending-update section out when the refresh fails", async () => {
    setEmbeddedChangelog(embedded);
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(withSettings(<UpdatingPanel />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });

    expect(within(container).getByText("Embedded change")).toBeTruthy();
    expect(container.querySelector(".changelog-update")).toBeNull();
  });

  it("holds the update section until a fetch made after the update was detected lands", async () => {
    const running = { date: "2026-07-29T00:00:00Z", hash: COMMIT_HASH, subject: "Running build" };
    let resolveSecond: (value: unknown) => void = () => undefined;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ json: () => Promise.resolve([running]), ok: true })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { container, rerender } = render(withSettings(<ControlledPanel updateReady={false} />));
    await waitFor(() => expect(within(container).getByText("Running build")).toBeTruthy());
    rerender(withSettings(<ControlledPanel updateReady />));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(container.querySelector(".changelog-update")).toBeNull();
    await act(async () => {
      resolveSecond({
        json: () =>
          Promise.resolve([{ date: "2026-07-30T00:00:00Z", hash: "incoming", subject: "Incoming change" }, running]),
        ok: true,
      });
    });
    await waitFor(() => expect(container.querySelector(".changelog-update")).toBeTruthy());
  });

  it("leaves the update section out when the fetch made after the update was detected fails", async () => {
    const running = { date: "2026-07-29T00:00:00Z", hash: COMMIT_HASH, subject: "Running build" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ json: () => Promise.resolve([running]), ok: true })
      .mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    const { container, rerender } = render(withSettings(<ControlledPanel updateReady={false} />));
    await waitFor(() => expect(within(container).getByText("Running build")).toBeTruthy());
    rerender(withSettings(<ControlledPanel updateReady />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => {
      await Promise.resolve();
    });

    expect(within(container).getByText("Running build")).toBeTruthy();
    expect(container.querySelector(".changelog-update")).toBeNull();
  });

  it("prerenders release notes from build-time data and hydrates them in place", async () => {
    const data = [
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [noteOf("9.9.9", [{ summary: "Headline" }], "Highlights")]),
        subject: "release",
      },
    ];
    globalThis.__ROM_WEAVER_CHANGELOG__ = data;
    vi.stubGlobal("document", undefined);
    let serverHtml = "";
    try {
      serverHtml = renderToString(withSettings(<SettledPanel />));
    } finally {
      vi.unstubAllGlobals();
      delete globalThis.__ROM_WEAVER_CHANGELOG__;
    }
    expect(serverHtml).toContain("Headline");
    expect(serverHtml).toContain('class="changelog-list"');
    expect(serverHtml).not.toContain("…");

    const script = setEmbeddedChangelog(data);
    const host = document.createElement("div");
    host.innerHTML = serverHtml;
    document.body.append(host);
    const fetchMock = vi.fn().mockResolvedValue({ json: () => Promise.resolve(data), ok: true });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const recoverableErrors: unknown[] = [];
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, withSettings(<SettledPanel />), {
        onRecoverableError: (error) => recoverableErrors.push(error),
      });
    });

    expect(recoverableErrors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
    expect(within(host).getByText("Headline")).toBeTruthy();
    await act(async () => root?.unmount());
    consoleError.mockRestore();
    host.remove();
    script.remove();
  });
});

describe("ChangelogPanel after an update", () => {
  const mockReleases = () =>
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf(APP_VERSION, [
          noteOf(APP_VERSION, [{ summary: "running release" }], "Highlights"),
          noteOf("0.0.2", [{ summary: "skipped release" }], "Highlights"),
          noteOf("0.0.1", [{ summary: "last seen release" }], "Highlights"),
        ]),
        subject: "release",
      },
    ]);
  const releaseSections = async (since?: { from?: string }) => {
    const Panel = () => <ChangelogPanel active localizer={useUiLocalizer()} since={since} />;
    const { container } = render(withSettings(<Panel />));
    await waitFor(() => expect(container.querySelectorAll(".rel")).toHaveLength(3));
    return [...container.querySelectorAll<HTMLDetailsElement>(".rel")].map((section) => ({
      marked: section.classList.contains("is-new") && within(section).queryByText("New") !== null,
      open: section.open,
    }));
  };

  it("marks and opens every release since the one last seen", async () => {
    mockReleases();

    expect(await releaseSections({ from: "0.0.1" })).toEqual([
      { marked: true, open: true },
      { marked: true, open: true },
      { marked: false, open: false },
    ]);
  });

  it("marks only the running release when no earlier version was recorded", async () => {
    mockReleases();

    expect(await releaseSections({})).toEqual([
      { marked: true, open: true },
      { marked: false, open: false },
      { marked: false, open: false },
    ]);
  });

  it("dates each release from its changelog heading, skipping a missing or malformed date", async () => {
    mockChangelog([
      {
        date: "2026-07-29T00:00:00Z",
        hash: "release",
        release: releaseOf("9.9.9", [
          { ...noteOf("9.9.9", [{ summary: "dated" }]), date: "2026-10-18" },
          { ...noteOf("9.8.0", [{ summary: "malformed" }]), date: "October" },
          noteOf("9.7.0", [{ summary: "undated" }]),
        ]),
        subject: "release",
      },
    ]);
    // A calendar day, so no time zone may move it to the 17th. CI runs in UTC,
    // where that cannot happen, so render west of UTC.
    const timeZone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const { container } = render(withSettings(<UpdatingPanel />));
      await waitFor(() => expect(container.querySelectorAll(".rel")).toHaveLength(3));

      const dates = [...container.querySelectorAll(".rel")].map((section) => section.querySelector("time.rel-date"));
      expect(dates.map((time) => time?.getAttribute("datetime") ?? null)).toEqual(["2026-10-18", null, null]);
      expect(dates[0]?.textContent).toMatch(/18.*2026|2026.*18/);
      const update = container.querySelector(".changelog-update") as HTMLElement;
      expect(update.querySelector("time.release-changelog-date")?.getAttribute("datetime")).toBe("2026-10-18");
    } finally {
      if (timeZone === undefined) delete process.env.TZ;
      else process.env.TZ = timeZone;
    }
  });

  it("marks nothing without an update", async () => {
    mockReleases();

    expect(await releaseSections()).toEqual([
      { marked: false, open: true },
      { marked: false, open: false },
      { marked: false, open: false },
    ]);
  });
});
