import { readAppBaseUrl } from "../app-routes.ts";
import { GITHUB_URL } from "../project-links.ts";

/**
 * Shared rendering for the build-generated changelog.json, which contains recent commits and optional release notes.
 * The changelog page and its pending-update section use the same release groups.
 */

const REPOSITORY_URL = GITHUB_URL.replace(/\/$/, "");

type ReleaseEntry = { commit?: string; pr?: string; scope?: string; summary: string };
type ReleaseSection = { entries: ReleaseEntry[]; title: string };
type ReleaseGroup = ReleaseSection & { sections?: ReleaseSection[] };
/** `date` is the CHANGELOG heading's `YYYY-MM-DD`; assets built before it was read carry none. */
type ReleaseNote = { date?: string; groups: ReleaseGroup[]; version: string };
type ReleaseChangelog = {
  changelogUrl: string;
  notes: ReleaseNote[];
  repositoryUrl: string;
  truncated: boolean;
  version: string;
};
type ChangelogEntry = { hash: string; subject: string; date: string; release?: unknown };

const releaseTagUrl = (repositoryUrl: string, version: string) => `${repositoryUrl}/releases/tag/v${version}`;

// The commit range between two releases, which the version heading no longer links to.
type CompareRange = { from: string; to: string };
const compareUrl = (repositoryUrl: string, { from, to }: CompareRange) => `${repositoryUrl}/compare/v${from}...v${to}`;

// A calendar date with no time of day, so it is formatted in UTC: a local zone
// west of UTC would otherwise show the day before.
const RELEASE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ReleaseDate = ({ className, date, locale }: { className: string; date?: string; locale: string }) => {
  const day = date && RELEASE_DATE_REGEX.test(date) ? new Date(`${date}T00:00:00Z`) : undefined;
  if (!day || Number.isNaN(day.getTime())) return null;
  return (
    <time className={className} dateTime={date}>
      {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(day)}
    </time>
  );
};

const isReleaseSection = (value: unknown): value is ReleaseSection => {
  if (!value || typeof value !== "object") return false;
  const group = value as ReleaseSection;
  if (typeof group.title !== "string" || !Array.isArray(group.entries)) return false;
  return group.entries.every((entry) => entry && typeof entry.summary === "string");
};

const isReleaseGroup = (value: unknown): value is ReleaseGroup => {
  if (!isReleaseSection(value)) return false;
  const group = value as ReleaseGroup;
  return group.sections === undefined || (Array.isArray(group.sections) && group.sections.every(isReleaseSection));
};

const isReleaseNote = (value: unknown): value is ReleaseNote => {
  if (!value || typeof value !== "object") return false;
  const note = value as ReleaseNote;
  return typeof note.version === "string" && Array.isArray(note.groups) && note.groups.every(isReleaseGroup);
};

const readReleaseChangelog = (value: unknown): ReleaseChangelog | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const release = value as ReleaseChangelog;
  const hasNotes = Array.isArray(release.notes) && release.notes.length > 0 && release.notes.every(isReleaseNote);
  const hasMeta = [release.version, release.changelogUrl, release.repositoryUrl].every(
    (field) => typeof field === "string",
  );
  return hasNotes && hasMeta ? release : undefined;
};

const parseChangelogData = (data: unknown): { entries: ChangelogEntry[]; release?: ReleaseChangelog } => {
  if (!Array.isArray(data)) throw new Error("changelog is not an array");
  const entries = data.filter(
    (entry): entry is ChangelogEntry =>
      typeof entry === "object" && entry !== null && typeof (entry as ChangelogEntry).hash === "string",
  );
  // A subject-less entry is the placeholder a git-less build uses to carry the
  // release notes; it is not a commit, so keep it out of the commit list.
  return { entries: entries.filter((entry) => entry.subject), release: readReleaseChangelog(entries[0]?.release) };
};

const fetchChangelog = async (): Promise<{ entries: ChangelogEntry[]; release?: ReleaseChangelog }> => {
  // The update banner fetches from any route, and soft navigation moves the
  // document's base into it (`/docs/about` has no changelog), so resolve
  // against the app base.
  const response = await fetch(new URL(`changelog.json?t=${Date.now()}`, readAppBaseUrl()), { cache: "no-store" });
  if (!response.ok) throw new Error(`changelog fetch failed: ${response.status}`);
  return parseChangelogData(await response.json());
};

// Conventional-commit subject, the same shape release-please reads when it
// writes CHANGELOG.md. The trailing `(#123)` is the squash-merge PR reference
// GitHub appends, which becomes the entry's link.
const COMMIT_SUBJECT_REGEX = /^(?<type>[a-z][a-z0-9]*)(?:\((?<scope>[^)]+)\))?!?: +(?<summary>.+?)$/;
const COMMIT_PR_REGEX = / +\(#(\d+)\)$/;
// release-please's changelog-sections, in its order, so a nightly's groups are
// titled and sorted exactly like the release notes they turn into. Types that
// share a section share one group. A unit test keeps this list equal to
// release-please-config.json. An unknown type goes to the catch-all, because a
// nightly has nothing else to show.
const COMMIT_SECTIONS: readonly (readonly [type: string, title: string])[] = [
  ["feat", "Features"],
  ["ux", "User Experience"],
  ["fix", "Bug Fixes"],
  ["security", "Security"],
  ["a11y", "Accessibility"],
  ["i18n", "Localization"],
  ["perf", "Performance Improvements"],
  ["revert", "Reverts"],
  ["docs", "Documentation"],
  ["dx", "Developer Experience"],
  ["deps", "Dependencies"],
  ["chore", "Internal"],
  ["refactor", "Internal"],
  ["test", "Internal"],
  ["build", "Internal"],
  ["ci", "Internal"],
];
const COMMIT_GROUP_TITLES = new Map(COMMIT_SECTIONS);
const COMMIT_GROUP_ORDER = [...new Set(COMMIT_SECTIONS.map(([, title]) => title))];
const OTHER_GROUP_KEY = "";
const OTHER_GROUP_TITLE = "Other Changes";

// One commit subject as a CHANGELOG-style entry. A subject that is not a
// conventional commit still gets shown verbatim under the catch-all group -
// dropping it would silently hide a change from the list.
const parseCommitEntry = (entry: ChangelogEntry): { entry: ReleaseEntry; title: string } => {
  const prMatch = COMMIT_PR_REGEX.exec(entry.subject);
  const subject = prMatch ? entry.subject.slice(0, prMatch.index) : entry.subject;
  const match = COMMIT_SUBJECT_REGEX.exec(subject);
  const reference = prMatch ? { pr: prMatch[1] } : { commit: entry.hash };
  if (!match?.groups) return { entry: { ...reference, summary: subject }, title: OTHER_GROUP_KEY };
  const { scope, summary, type } = match.groups;
  if (!(summary && type)) return { entry: { ...reference, summary: subject }, title: OTHER_GROUP_KEY };
  return {
    entry: { ...reference, ...(scope ? { scope } : {}), summary },
    title: COMMIT_GROUP_TITLES.get(type) ?? OTHER_GROUP_KEY,
  };
};

const commitGroups = (entries: ChangelogEntry[]): ReleaseGroup[] => {
  const byTitle = new Map<string, ReleaseEntry[]>();
  for (const entry of entries) {
    const { entry: parsed, title } = parseCommitEntry(entry);
    const bucket = byTitle.get(title);
    if (bucket) bucket.push(parsed);
    else byTitle.set(title, [parsed]);
  }
  // Known sections in release-please's order, then the catch-all last.
  const titles = [
    ...COMMIT_GROUP_ORDER.filter((title) => byTitle.has(title)),
    ...(byTitle.has(OTHER_GROUP_KEY) ? [OTHER_GROUP_KEY] : []),
  ];
  return titles.map((title) => ({
    entries: byTitle.get(title) ?? [],
    title: title || OTHER_GROUP_TITLE,
  }));
};

const EntryRef = ({ entry, repositoryUrl }: { entry: ReleaseEntry; repositoryUrl: string }) => {
  const ref = entry.pr
    ? { href: `${repositoryUrl}/pull/${entry.pr}`, label: `#${entry.pr}` }
    : entry.commit && { href: `${repositoryUrl}/commit/${entry.commit}`, label: entry.commit.slice(0, 7) };
  if (!ref) return null;
  return (
    <>
      {" "}
      <a className="release-changelog-ref mono" href={ref.href} rel="noreferrer" target="_blank">
        {ref.label}
      </a>
    </>
  );
};

const EntryList = ({ entries, repositoryUrl }: { entries: ReleaseEntry[]; repositoryUrl: string }) => (
  <ul className="release-changelog-entries">
    {entries.map((entry) => (
      <li key={`${entry.pr || entry.commit || ""}:${entry.summary}`}>
        {entry.scope ? <strong>{entry.scope}: </strong> : null}
        {entry.summary}
        {/* Fall back to the commit when an entry has no pull request. */}
        <EntryRef entry={entry} repositoryUrl={repositoryUrl} />
      </li>
    ))}
  </ul>
);

// The shared body of every view: `### type` group headings over
// `**scope:** summary #ref` lines, mirroring CHANGELOG.md.
const EntryGroups = ({
  groups,
  keyPrefix,
  repositoryUrl,
}: {
  groups: ReleaseGroup[];
  keyPrefix: string;
  repositoryUrl: string;
}) => (
  <>
    {groups.map((group) => (
      <div className="release-changelog" key={`${keyPrefix}:${group.title}`}>
        {group.title && group.title !== HIGHLIGHTS_TITLE ? (
          <h3 className="release-changelog-group">{group.title}</h3>
        ) : null}
        {group.sections?.length ? (
          group.sections.map((section) => {
            const Heading = group.title === HIGHLIGHTS_TITLE ? "h3" : "h4";
            return (
              <div className="release-changelog-subsection" key={section.title}>
                {section.title ? <Heading className="release-changelog-subheading">{section.title}</Heading> : null}
                <EntryList entries={section.entries} repositoryUrl={repositoryUrl} />
              </div>
            );
          })
        ) : (
          <EntryList entries={group.entries} repositoryUrl={repositoryUrl} />
        )}
      </div>
    ))}
  </>
);

// A release leads with its hand-written `Highlights` group (see the release
// skill). That group and any breaking-change group are shown up front, as on
// the GitHub release; every other generated group sits in a collapsed
// "All changes" block. A release or nightly with no highlights shows
// just the collapsed block.
const HIGHLIGHTS_TITLE = "Highlights";
const isVisibleGroup = (group: ReleaseGroup) =>
  group.title === HIGHLIGHTS_TITLE || /BREAKING CHANGES/.test(group.title);

const ReleaseGroups = ({
  compare,
  groups,
  keyPrefix,
  repositoryUrl,
}: {
  /** The release's commit range, linked first inside All changes. */
  compare?: CompareRange;
  groups: ReleaseGroup[];
  keyPrefix: string;
  repositoryUrl: string;
}) => {
  const highlights = groups.filter(isVisibleGroup);
  const rest = groups.filter((group) => !isVisibleGroup(group));
  return (
    <>
      {highlights.length ? (
        <EntryGroups groups={highlights} keyPrefix={`${keyPrefix}:highlights`} repositoryUrl={repositoryUrl} />
      ) : null}
      {rest.length ? (
        <details className="release-all-changes">
          <summary className="release-all-changes-summary">All changes</summary>
          {compare ? (
            <a
              className="release-compare-link"
              href={compareUrl(repositoryUrl, compare)}
              rel="noreferrer"
              target="_blank"
            >
              Compare v{compare.from}…v{compare.to} ↗
            </a>
          ) : null}
          <EntryGroups groups={rest} keyPrefix={keyPrefix} repositoryUrl={repositoryUrl} />
        </details>
      ) : null}
    </>
  );
};

export {
  COMMIT_SECTIONS,
  commitGroups,
  fetchChangelog,
  HIGHLIGHTS_TITLE,
  parseChangelogData,
  ReleaseDate,
  ReleaseGroups,
  releaseTagUrl,
  REPOSITORY_URL,
};
export type { ChangelogEntry, CompareRange, ReleaseChangelog, ReleaseNote };
