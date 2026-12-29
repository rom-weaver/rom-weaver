import { Search } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { scanRemoteIndex } from "../../lib/remote/remote-index.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { RomSearchResultSummary } from "../../public/react/components/ds/rom-search-result-summary.tsx";
import type { FindAction, FindEntry, FindIndex, FindKind, FindResult, FindSources } from "../find-index.ts";
import { createFindIndex, loadGuideRoutes, loadIdentifyFindEntries, searchFind } from "../find-index.ts";
import { appPathHref } from "../app-routes.ts";
import { findSearchToken } from "../docs-search.mjs";
import { useServerFindEntries } from "../find-server.ts";
import { focusMainLanding } from "../focus-main.ts";

const KIND_MESSAGE: Record<
  FindKind,
  "ui.find.kindApp" | "ui.find.kindGuide" | "ui.find.kindServer" | "ui.find.kindSetting" | "ui.find.kindTool"
> = {
  app: "ui.find.kindApp",
  guide: "ui.find.kindGuide",
  server: "ui.find.kindServer",
  setting: "ui.find.kindSetting",
  tool: "ui.find.kindTool",
};

/** The key shown beside Find. `/` is the web's search key; ⌘K / Ctrl+K stays a silent alias. */
const FIND_SHORTCUT_HINT = "/";

/** Text with the part that matched the query highlighted, so a reader sees why the result is here. */
const MarkedText = ({ className, query, text }: { className: string; query: string; text: string }) => {
  const match = findSearchToken(text, query);
  return (
    <span className={className}>
      {match ? (
        <>
          {text.slice(0, match.index)}
          <mark className="find-match">{match.text}</mark>
          {text.slice(match.index + match.text.length)}
        </>
      ) : (
        text
      )}
    </span>
  );
};

const isPlainActivation = (event: React.MouseEvent) =>
  event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** A guide or an entry page: its anchor rides the app's soft navigation instead of an action. */
const followsLink = ({ action, kind }: FindEntry) => kind === "guide" || action.type === "link";

const optionId = (listId: string, index: number) => `${listId}-${index}`;

/** Where an arrow key moves the active option, wrapping at both ends; null for any other key. */
const getMovedIndex = (key: string, activeIndex: number, count: number): number | null => {
  if (key === "ArrowDown") return (activeIndex + 1) % count;
  if (key === "ArrowUp") return activeIndex <= 0 ? count - 1 : activeIndex - 1;
  return null;
};

const FindOptionContent = ({
  localizer,
  query,
  result,
}: {
  localizer: Localizer;
  query: string;
  result: FindResult;
}) => {
  const { entry } = result;
  if (entry.action.type === "identify")
    return (
      <span className="find-identify-result identify-search-result-btn">
        {entry.action.selection.kind === "title" ? (
          <RomSearchResultSummary kind="title" title={entry.action.selection.title} />
        ) : (
          <RomSearchResultSummary kind="version" match={entry.action.selection.match} />
        )}
      </span>
    );
  return (
    <>
      <span className={`find-kind is-${entry.kind}`}>{localizer.message(KIND_MESSAGE[entry.kind])}</span>
      <MarkedText className="find-label" query={query} text={entry.label} />
      {entry.hint ? <MarkedText className="find-hint" query={query} text={entry.hint} /> : null}
      {result.exact ? <span className="find-exact">{localizer.message("ui.find.exactMatch")}</span> : null}
      {entry.excerpt ? <MarkedText className="find-excerpt" query={query} text={entry.excerpt} /> : null}
    </>
  );
};

/** One result: a real link when its entry has an address, else a button. */
const FindOption = ({
  active,
  id,
  localizer,
  onActivate,
  onHighlight,
  query,
  result,
}: {
  active: boolean;
  id: string;
  localizer: Localizer;
  onActivate: () => void;
  onHighlight: () => void;
  query: string;
  result: FindResult;
}) => {
  const { entry } = result;
  const shared = {
    "aria-selected": active,
    className: `find-option${entry.action.type === "identify" ? " is-identify" : ""}${active ? " is-active" : ""}`,
    id,
    onPointerEnter: onHighlight,
    role: "option",
    tabIndex: -1,
  } as const;
  const inner = <FindOptionContent localizer={localizer} query={query} result={result} />;
  if (entry.href)
    return (
      <a
        {...shared}
        href={entry.href}
        onClick={(event) => {
          if (!isPlainActivation(event)) return;
          if (!followsLink(entry)) event.preventDefault();
          onActivate();
        }}
        rel={entry.action.type === "external" ? "noreferrer" : undefined}
        target={entry.action.type === "external" ? "_blank" : undefined}
      >
        {inner}
      </a>
    );
  return (
    <button {...shared} onClick={onActivate} type="button">
      {inner}
    </button>
  );
};

/**
 * Find: one box that reaches every tool, setting, app surface and guide.
 * Desktop drops it under the masthead; the phone layout pins it above the
 * dock with the input at the bottom edge and the best match right above it
 * (see find.css). The result list is a listbox driven from the input, so
 * focus never leaves the box: arrows move the active option, Enter opens it.
 * `embedded` renders the same box inside the phone's Menu sheet: the sheet
 * owns dismissal, and an empty box shows the sheet's own nav instead of results.
 */
const FindPalette = ({
  embedded = false,
  localizer,
  onAction,
  onClose,
  open,
  sources,
  triggerRef,
}: {
  embedded?: boolean;
  localizer: Localizer;
  onAction: (action: FindAction, entry: FindEntry) => void;
  onClose: () => void;
  open: boolean;
  sources: Omit<FindSources, "localizer">;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) => {
  const inputId = useId();
  const listId = `${inputId}-options`;
  const statusId = `${inputId}-status`;
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [index, setIndex] = useState<FindIndex>(() => createFindIndex({ ...sources, localizer }));
  const [identifyEntries, setIdentifyEntries] = useState<FindEntry[]>([]);
  const hasQuery = query.trim().length > 0;
  // An empty embedded box lists nothing: the sheet's own nav stands in, so the
  // combobox MUST NOT announce or point at options that are not on screen.
  const showResults = hasQuery || !embedded;
  const serverEntries = useServerFindEntries({ identified: identifyEntries, localizer, open, query });
  const results: FindResult[] = useMemo(
    () =>
      showResults
        ? [
            ...searchFind(index, query),
            ...[...serverEntries, ...identifyEntries].map((entry) => ({ entry, score: Number.MAX_SAFE_INTEGER })),
          ]
        : [],
    [identifyEntries, index, query, serverEntries, showResults],
  );
  const selectedResultIndex = activeEntryId ? results.findIndex((result) => result.entry.id === activeEntryId) : -1;
  const activeIndex = Math.max(0, selectedResultIndex);

  // The static index is rebuilt when the entries it derives from change; the
  // guides join it once their chunks land, which the first search triggers.
  useEffect(() => {
    setIndex((current) => createFindIndex({ ...sources, localizer }, current.guides));
  }, [localizer, sources]);
  useEffect(() => {
    if (!(open && hasQuery) || index.guides.length > 0) return undefined;
    let live = true;
    void loadGuideRoutes().then((guides) => {
      if (live && guides.length > 0) setIndex((current) => ({ ...current, guides }));
    });
    return () => {
      live = false;
    };
  }, [hasQuery, index.guides.length, open]);

  useEffect(() => {
    setIdentifyEntries([]);
    if (!(open && hasQuery)) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const identifyLabel = index.entries.find((entry) => entry.id === "tool:identify")?.label ?? "Identify ROM";
      void loadIdentifyFindEntries(query, identifyLabel, controller.signal).then(
        (entries) => {
          if (!controller.signal.aborted) setIdentifyEntries(entries);
        },
        () => undefined,
      );
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [hasQuery, index.entries, open, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setIdentifyEntries([]);
      setActiveEntryId(null);
      return undefined;
    }
    // Menu opens for browsing; its Find box takes focus only when the opener asks.
    if (embedded) return undefined;
    inputRef.current?.focus();
    const dismiss = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (paletteRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [embedded, onClose, open, triggerRef]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(listId, activeIndex))?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId, open]);

  const close = () => {
    onClose();
    triggerRef.current?.focus();
  };
  const activate = (result: FindResult) => {
    // The server's matches show here, so Find stays open while the folders are read.
    if (result.entry.action.type === "server-search") {
      void scanRemoteIndex();
      inputRef.current?.focus();
      return;
    }
    onClose();
    // A guide row is a real link and the document's soft navigation opens it;
    // dispatching a view switch as well would double-route (and on the 404
    // shell would drop the slug).
    if (!followsLink(result.entry)) onAction(result.entry.action, result.entry);
    // The activated row is gone, so focus would fall to BODY. Dialog openers
    // restore focus themselves and external links leave the page.
    const { type } = result.entry.action;
    const changesPage = type === "view" || type === "identify" || type === "changelog";
    if (changesPage || followsLink(result.entry)) focusMainLanding();
    // The dialog about the file hands focus back where it found it.
    else if (type === "server-file") triggerRef.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (!results.length) return;
    const movedIndex = getMovedIndex(event.key, activeIndex, results.length);
    if (movedIndex !== null) {
      event.preventDefault();
      setActiveEntryId(results[movedIndex]?.entry.id ?? null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[activeIndex]) document.getElementById(optionId(listId, activeIndex))?.click();
    }
  };

  if (!open) return null;
  const label = localizer.message("ui.find.label");
  let status = "";
  if (showResults && results.length === 0) status = localizer.message("ui.find.empty");
  else if (showResults) status = localizer.messageCount("ui.find.resultCount", results.length);
  // Inside the sheet the box is a search landmark; on its own it is the dialog.
  const frame = embedded
    ? ({ "aria-label": label, role: "search" } as const)
    : ({ "aria-label": label, id: "find-palette", role: "dialog" } as const);
  return (
    <div
      {...frame}
      className={embedded ? "find-palette is-embedded" : "find-palette"}
      data-has-query={hasQuery || undefined}
      ref={paletteRef}
    >
      <div className="find-box">
        <Search aria-hidden="true" />
        <input
          aria-activedescendant={results.length ? optionId(listId, activeIndex) : undefined}
          aria-autocomplete="list"
          aria-controls={results.length ? listId : undefined}
          aria-describedby={statusId}
          aria-expanded={results.length > 0}
          aria-label={label}
          autoComplete="off"
          className="find-input"
          id={inputId}
          onChange={(event) => {
            setActiveEntryId(null);
            setQuery(event.currentTarget.value);
          }}
          onKeyDown={onKeyDown}
          placeholder={localizer.message("ui.find.placeholder")}
          ref={inputRef}
          role="combobox"
          type="search"
          value={query}
        />
        <span aria-hidden="true" className="find-key">
          {FIND_SHORTCUT_HINT}
        </span>
      </div>
      <p aria-live="polite" className="sr-only" id={statusId} role="status">
        {status}
      </p>
      {showResults && results.length === 0 ? (
        <p className="find-empty">
          {localizer.message("ui.find.empty")}.{" "}
          <a href={appPathHref("docs", index.baseHref)} onClick={onClose}>
            {localizer.message("ui.notFound.browseDocs")}
          </a>
        </p>
      ) : null}
      {showResults && results.length > 0 ? (
        <div aria-label={label} className="find-results" id={listId} role="listbox">
          {results.map((result, resultIndex) => {
            const { entry } = result;
            return (
              <FindOption
                active={resultIndex === activeIndex}
                id={optionId(listId, resultIndex)}
                key={entry.id}
                localizer={localizer}
                onActivate={() => activate(result)}
                onHighlight={() => setActiveEntryId(entry.id)}
                query={query}
                result={result}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
};

export { FIND_SHORTCUT_HINT, FindPalette };
