import { useCallback, useEffect, useRef, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { APP_VERSION, COMMITS_SINCE_VERSION } from "../build-version.ts";
import { isNewRelease, type UpdatedSince } from "../last-seen-version.ts";
import {
  type ChangelogEntry,
  type CompareRange,
  type ReleaseNote,
  commitGroups,
  fetchChangelog,
  parseChangelogData,
  ReleaseDate,
  ReleaseGroups,
  type ReleaseChangelog,
  releaseTagUrl,
  REPOSITORY_URL,
} from "./changelog-source.tsx";
import { ChangelogUpdate } from "./changelog-update.tsx";
import { CHANGELOG_DATA_SCRIPT_ID } from "../workflow-seo.mjs";

/**
 * The changelog page shows releases and unreleased commits from changelog.json, newest first.
 * A waiting deploy adds a ChangelogUpdate section above that history.
 */

const logger = createLogger("changelog-panel");

type FetchState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "loaded"; entries: ChangelogEntry[]; release?: ReleaseChangelog };

const parseEmbeddedChangelog = (raw: unknown): FetchState => {
  try {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    return { ...parseChangelogData(data), status: "loaded" };
  } catch (error) {
    logger.warn("Embedded changelog data is unreadable", { message: String(error) });
    return { status: "loading" };
  }
};

const readInitialChangelog = (): FetchState => {
  if (typeof document !== "undefined") {
    const text = document.getElementById(CHANGELOG_DATA_SCRIPT_ID)?.textContent;
    return text ? parseEmbeddedChangelog(text) : { status: "loading" };
  }
  return globalThis.__ROM_WEAVER_CHANGELOG__ === undefined
    ? { status: "loading" }
    : parseEmbeddedChangelog(globalThis.__ROM_WEAVER_CHANGELOG__);
};

// The build tag's `+N`: commits made after the version this build claims. They
// are the newest N in the log, since the log is newest-first and the release
// commit sits directly under them. The count comes from the build rather than
// from the log's length, which is only where the emitter capped it.
const AHEAD_COUNT = typeof COMMITS_SINCE_VERSION === "number" && COMMITS_SINCE_VERSION > 0 ? COMMITS_SINCE_VERSION : 0;

// The range from the release listed just below this one; the oldest listed release has none.
const previousNoteRange = (notes: ReleaseNote[], index: number): CompareRange | undefined => {
  const previous = notes[index + 1];
  const current = notes[index];
  return previous && current ? { from: previous.version, to: current.version } : undefined;
};

const ReleaseSection = ({
  compare,
  date,
  defaultOpen,
  groups,
  isNew = false,
  locale,
  note,
  repositoryUrl,
  title,
  versionHref,
}: {
  compare?: CompareRange;
  /** The release day, `YYYY-MM-DD`; unreleased sections have none. */
  date?: string;
  defaultOpen: boolean;
  groups: ReturnType<typeof commitGroups>;
  /** Arrived with the update this page load brought a returning visitor. */
  isNew?: boolean;
  locale: string;
  /** Trails the title where it says something the title does not. */
  note?: string;
  repositoryUrl: string;
  title: string;
  versionHref?: string;
}) => (
  <details className={isNew ? "rel is-new" : "rel"} open={defaultOpen}>
    <summary className="rel-summary">
      <h2 className="mono">{title}</h2>
      <ReleaseDate className="rel-date" date={date} locale={locale} />
      {isNew ? <span className="rel-new">New</span> : null}
      {note ? <span className="rel-summary-count">{note}</span> : null}
    </summary>
    <div className="rel-body">
      <ReleaseGroups compare={compare} groups={groups} keyPrefix={title} repositoryUrl={repositoryUrl} />
      {versionHref ? (
        <a className="rel-link" href={versionHref} rel="noreferrer" target="_blank">
          View release ↗
        </a>
      ) : null}
    </div>
  </details>
);

const ChangelogPanel = ({
  active,
  localizer,
  onReload,
  since = null,
  updateReady = false,
}: {
  active: boolean;
  localizer: Localizer;
  /** Reloads into the waiting deploy; only offered while one is waiting. */
  onReload?: () => void;
  /** The update this page load brought; its releases stand open and are marked new. */
  since?: UpdatedSince | null;
  updateReady?: boolean;
}) => {
  const [state, setState] = useState<FetchState>(readInitialChangelog);
  // The newest request is the only one allowed to land - a slow first fetch
  // cannot overwrite a fast retry.
  const requestRef = useRef(0);
  const hasDataRef = useRef(state.status === "loaded");

  const requestChangelog = useCallback(() => {
    requestRef.current += 1;
    const request = requestRef.current;
    fetchChangelog()
      .then(({ entries, release }) => {
        if (request !== requestRef.current) return;
        hasDataRef.current = true;
        logger.trace("changelog tab loaded", { entries: entries.length, releases: release?.notes.length ?? 0 });
        setState({ entries, release, status: "loaded" });
      })
      .catch((error) => {
        if (request !== requestRef.current) return;
        logger.warn("Changelog tab load failed", { message: String(error) });
        // A background refresh keeps the content already shown instead of flashing an error.
        if (!hasDataRef.current) setState({ status: "error" });
      });
  }, []);

  const load = useCallback(() => {
    setState({ status: "loading" });
    requestChangelog();
  }, [requestChangelog]);

  useEffect(() => {
    if (!active) return;
    // Re-open and background refresh leave the shown release notes in place.
    if (hasDataRef.current) requestChangelog();
    else load();
  }, [active, load, requestChangelog]);

  if (state.status === "loading") return <div className="changelog-note">…</div>;
  if (state.status === "error") {
    return (
      <div className="changelog-note">
        <button className="btn slim ghost" onClick={load} type="button">
          {localizer.message("ui.common.retry")}
        </button>
      </div>
    );
  }

  const repositoryUrl = state.release?.repositoryUrl ?? REPOSITORY_URL;
  const unreleased = state.entries.slice(0, AHEAD_COUNT);
  // Commits older than the ahead window belong to versions already released. A
  // release build describes those properly in its notes; a build without them
  // would otherwise drop the rest of the fetched log on the floor, so it keeps
  // them under one honest heading instead.
  const earlier = state.release ? [] : state.entries.slice(AHEAD_COUNT);
  const notes = state.release?.notes ?? [];
  const moreUrl = state.release?.changelogUrl ?? `${repositoryUrl}/commits/main`;

  return (
    <div className="changelog-list">
      {updateReady ? (
        <ChangelogUpdate entries={state.entries} localizer={localizer} onReload={onReload} release={state.release} />
      ) : null}
      {unreleased.length ? (
        <ReleaseSection
          defaultOpen
          groups={commitGroups(unreleased)}
          locale={localizer.locale}
          note={`since v${APP_VERSION}`}
          repositoryUrl={repositoryUrl}
          title={`Unreleased · +${AHEAD_COUNT}`}
        />
      ) : null}
      {notes.map((note, index) => {
        const isNew = since !== null && isNewRelease(note.version, since);
        return (
          <ReleaseSection
            compare={previousNoteRange(notes, index)}
            date={note.date}
            defaultOpen={isNew || (!unreleased.length && index === 0)}
            groups={note.groups}
            isNew={isNew}
            key={note.version}
            locale={localizer.locale}
            note={note.version === APP_VERSION ? "running" : undefined}
            repositoryUrl={repositoryUrl}
            title={`v${note.version}`}
            versionHref={releaseTagUrl(repositoryUrl, note.version)}
          />
        );
      })}
      {earlier.length ? (
        <ReleaseSection
          defaultOpen={false}
          groups={commitGroups(earlier)}
          locale={localizer.locale}
          note="already released"
          repositoryUrl={repositoryUrl}
          title="Earlier"
        />
      ) : null}
      {unreleased.length || notes.length || earlier.length ? null : (
        <div className="changelog-note">No changes recorded.</div>
      )}
      <div className="changelog-note">
        <a className="changelog-more" href={moreUrl} rel="noreferrer" target="_blank">
          Full changelog ↗
        </a>
      </div>
    </div>
  );
};

export { ChangelogPanel };
