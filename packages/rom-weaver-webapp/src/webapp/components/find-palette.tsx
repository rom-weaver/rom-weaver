import { Search, X } from "lucide-react";
import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { scanRemoteIndex } from "../../lib/remote/remote-index.ts";
import type { ExpectedRomTitle } from "../../lib/apply/expected-rom-lookup.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { RomSearchResultSummary } from "../../public/react/components/ds/rom-search-result-summary.tsx";
import type { RomLookupResult } from "../../public/react/use-rom-lookup.ts";
import { discParts } from "../../lib/identify/disc-set.ts";
import type { FindAction, FindEntry, FindIndex, FindKind, FindResult, FindSources } from "../find-index.ts";
import { createFindIndex, loadGuideRoutes } from "../find-index.ts";
import { FIND_SCOPE_LABELS, type FindScope } from "../find-scope.ts";
import { appPathHref } from "../app-routes.ts";
import { findSearchToken } from "../docs-search.mjs";
import { focusMainLanding } from "../focus-main.ts";
import { type FindSearchRequest, useFindSearch } from "./use-find-search.ts";
import { useKeyboardReturn } from "./use-keyboard-return.ts";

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

/** Text with the query match highlighted, so a reader sees why the result is here. */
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

/** The index an arrow key moves to, wrapping at both ends; null for other keys. */
const getMovedIndex = (key: string, activeIndex: number, count: number): number | null => {
  if (key === "ArrowDown") return (activeIndex + 1) % count;
  if (key === "ArrowUp") return activeIndex <= 0 ? count - 1 : activeIndex - 1;
  return null;
};

/** Rows that change what Find lists, so it stays open and keeps the keyboard up. */
const staysInFind = ({ action }: FindEntry) => action.type === "title" || action.type === "more";

/** Keeps focus, and so the on-screen keyboard, on the box while a control is pressed. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

const GameRow = ({ action, query }: { action: FindAction; query: string }) => {
  if (action.type === "title") return <RomSearchResultSummary kind="title" query={query} title={action.title} />;
  if (action.type !== "release") return null;
  const { checksum, releases } = action;
  const discs = releases.length > 1 ? releases.map((release) => discParts(release.name)?.disc ?? "") : undefined;
  return (
    <RomSearchResultSummary
      kind="version"
      match={releases[0] as (typeof releases)[number]}
      query={query}
      {...(checksum ? { checksum } : {})}
      {...(discs ? { discs } : {})}
    />
  );
};

const isGame = ({ action }: FindEntry) => action.type === "title" || action.type === "release";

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
  if (isGame(entry))
    return (
      <span className="find-identify-result identify-search-result-btn">
        <GameRow action={entry.action} query={query} />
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
    className: `find-option${isGame(entry) ? " is-identify" : ""}${entry.action.type === "more" ? " is-more" : ""}${active ? " is-active" : ""}`,
    id,
    onMouseDown: staysInFind(entry) ? keepFocus : undefined,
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
      {entry.action.type === "more" ? entry.label : inner}
    </button>
  );
};

/** The chosen title above its releases, with the way back to the other games. */
const ReleasesHead = ({
  localizer,
  onBack,
  title,
}: {
  localizer: Localizer;
  onBack: () => void;
  title: ExpectedRomTitle;
}) => (
  <div className="find-head">
    <span>{localizer.message("ui.identify.versionResults", { platform: title.platform, title: title.name })}</span>
    <button className="btn ghost slim" onClick={onBack} onMouseDown={keepFocus} type="button">
      {localizer.message("ui.identify.versionsBack")}
    </button>
  </div>
);

/** Shows Find's empty state, or the problem or progress of a game search. */
const FindMessage = ({
  baseHref,
  error,
  localizer,
  nothingFound,
  note,
  onClose,
}: {
  baseHref: string;
  error: boolean;
  localizer: Localizer;
  nothingFound: boolean;
  note: string;
  onClose: () => void;
}) => {
  if (note)
    return (
      <p className="find-empty" role={error ? "alert" : undefined}>
        {note}
      </p>
    );
  if (!nothingFound) return null;
  return (
    <p className="find-empty">
      {localizer.message("ui.find.empty")}.{" "}
      <a href={appPathHref("docs", baseHref)} onClick={onClose}>
        {localizer.message("ui.notFound.browseDocs")}
      </a>
    </p>
  );
};

/** The page the search delivers its game to; a press removes it. */
const FindChip = ({
  label,
  localizer,
  onRemove,
  scope,
}: {
  label?: FindSearchRequest["label"] | undefined;
  localizer: Localizer;
  onRemove: () => void;
  scope: FindScope;
}) => {
  const page = localizer.message(label ?? FIND_SCOPE_LABELS[scope]);
  return (
    <button
      aria-label={localizer.message("ui.find.removeScope", { page })}
      className="find-chip"
      onClick={onRemove}
      onMouseDown={keepFocus}
      type="button"
    >
      {page}
      <X aria-hidden="true" />
    </button>
  );
};

/** What a screen reader hears about the list. A lookup error is announced by its own alert. */
const findStatus = (
  {
    error,
    note,
    results,
    showResults,
    nothingFound,
  }: { error: boolean; note: string; results: FindResult[]; showResults: boolean; nothingFound: boolean },
  localizer: Localizer,
) => {
  if (note) return error ? "" : note;
  if (nothingFound) return localizer.message("ui.find.empty");
  if (!showResults) return "";
  const count = results.filter((result) => result.entry.action.type !== "more").length;
  return localizer.messageCount("ui.find.resultCount", count);
};

/** The static index, rebuilt when the entries it derives from change. */
const useFindIndex = (sources: Omit<FindSources, "localizer">, localizer: Localizer) => {
  const [index, setIndex] = useState<FindIndex>(() => createFindIndex({ ...sources, localizer }));
  useEffect(() => {
    setIndex((current) => createFindIndex({ ...sources, localizer }, current.guides));
  }, [localizer, sources]);
  return [index, setIndex] as const;
};

/** The guides join the index once their chunks land, which the first search triggers. */
const useGuideRoutes = (wanted: boolean, setIndex: Dispatch<SetStateAction<FindIndex>>) => {
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    void loadGuideRoutes().then((guides) => {
      if (live && guides.length > 0) setIndex((current) => ({ ...current, guides }));
    });
    return () => {
      live = false;
    };
  }, [setIndex, wanted]);
};

/** A choice made by the lookup is the pick: hand it on and close. */
const usePickDelivery = (
  picked: RomLookupResult | undefined,
  target: {
    onClose: () => void;
    onPick: (scope: FindScope | null, result: RomLookupResult) => void;
    scope: FindScope | null;
  },
) => {
  const targetRef = useRef(target);
  targetRef.current = target;
  useEffect(() => {
    if (!picked) return;
    const { onClose, onPick, scope } = targetRef.current;
    onClose();
    onPick(scope, picked);
  }, [picked]);
};

/** The row the arrow keys are on, kept scrolled into view. */
const useActiveRow = (results: FindResult[], listId: string, open: boolean) => {
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const selectedResultIndex = activeEntryId ? results.findIndex((result) => result.entry.id === activeEntryId) : -1;
  const activeIndex = Math.max(0, selectedResultIndex);
  useEffect(() => {
    if (!open) setActiveEntryId(null);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(listId, activeIndex))?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId, open]);
  return { activeIndex, setActiveEntryId };
};

/** A standalone Find takes focus when it opens and closes on a press outside it. */
const useStandaloneDismiss = ({
  embedded,
  inputRef,
  onClose,
  open,
  paletteRef,
  triggerRef,
}: {
  embedded: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onClose: () => void;
  open: boolean;
  paletteRef: RefObject<HTMLDivElement | null>;
  triggerRef: RefObject<HTMLElement | null>;
}) => {
  useEffect(() => {
    // Menu opens for browsing; its Find box takes focus only when the opener asks.
    if (!open || embedded) return undefined;
    inputRef.current?.focus();
    const dismiss = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (paletteRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      // The top bar button toggles Find itself, also when a page's button opened it.
      if (target instanceof Element && target.closest(".topbar-find")) return;
      onClose();
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [embedded, inputRef, onClose, open, paletteRef, triggerRef]);
};

type FindSearch = ReturnType<typeof useFindSearch>;

type ActivationContext = {
  find: FindSearch;
  inputRef: RefObject<HTMLInputElement | null>;
  onAction: (action: FindAction, entry: FindEntry) => void;
  onClose: () => void;
  setActiveEntryId: (id: string | null) => void;
  triggerRef: RefObject<HTMLElement | null>;
};

/** Acts on a row that changes what Find lists. */
const refineList = (action: FindAction, { find, inputRef, setActiveEntryId }: ActivationContext) => {
  setActiveEntryId(action.type === "more" ? action.nextId : null);
  if (action.type === "title") void find.lookup.chooseTitle(action.title);
  else if (action.type === "more") find.showMore();
  inputRef.current?.focus();
};

/** Closes Find and opens what the row names. */
const leaveForEntry = (entry: FindEntry, { onAction, onClose, triggerRef }: ActivationContext) => {
  const { action } = entry;
  onClose();
  // A guide row is a real link, so the document's soft navigation opens it. A view switch would
  // route it twice, and drop the slug on the 404 shell.
  if (!followsLink(entry)) onAction(action, entry);
  // The activated row is gone, so focus would fall to BODY. Dialog openers
  // restore focus themselves and external links leave the page.
  const changesPage = action.type === "view" || action.type === "changelog";
  if (changesPage || followsLink(entry)) focusMainLanding();
  // The dialog about the file hands focus back where it found it.
  else if (action.type === "server-file") triggerRef.current?.focus();
};

const activateResult = ({ entry }: FindResult, context: ActivationContext) => {
  const { action } = entry;
  if (staysInFind(entry)) return refineList(action, context);
  // The lookup settles the release, and usePickDelivery delivers it.
  if (action.type === "release")
    return context.find.lookup.choose(action.releases[0] as (typeof action.releases)[number]);
  // The server's matches show here, so Find stays open while the folders are read.
  if (action.type === "server-search") {
    void scanRemoteIndex();
    context.inputRef.current?.focus();
    return;
  }
  leaveForEntry(entry, context);
};

/** The search input with its chip and clear button. */
const FindBox = ({
  activeIndex,
  chipLabel,
  find,
  inputId,
  inputRef,
  listId,
  localizer,
  onDismiss,
  setActiveEntryId,
  showClose,
  statusId,
}: {
  activeIndex: number;
  chipLabel: FindSearchRequest["label"] | undefined;
  find: FindSearch;
  inputId: string;
  inputRef: RefObject<HTMLInputElement | null>;
  listId: string;
  localizer: Localizer;
  onDismiss: () => void;
  setActiveEntryId: (id: string | null) => void;
  /** Keeps the close button while the box has neither text nor chip. */
  showClose: boolean;
  statusId: string;
}) => {
  const { hasQuery, lookup, query, results, scope } = find;
  const clearOrClose = () => {
    if (!query) return onDismiss();
    setActiveEntryId(null);
    find.search("");
    inputRef.current?.focus();
  };
  const removeScope = () => {
    setActiveEntryId(null);
    find.setScope(null);
    inputRef.current?.focus();
  };
  const onResultKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const movedIndex = getMovedIndex(event.key, activeIndex, results.length);
    if (movedIndex !== null) {
      event.preventDefault();
      setActiveEntryId(results[movedIndex]?.entry.id ?? null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[activeIndex]) document.getElementById(optionId(listId, activeIndex))?.click();
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onDismiss();
      return;
    }
    if (event.key === "Backspace" && scope && !query) {
      event.preventDefault();
      removeScope();
      return;
    }
    // The Enter that commits IME text belongs to the input method.
    // Safari sends that Enter after composition ends, marked only by key code 229.
    if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) return;
    if (results.length) onResultKey(event);
    // Enter retries a game search that failed.
    else if (event.key === "Enter" && scope && !lookup.busy) void lookup.search();
  };
  return (
    <div className="find-box">
      <Search aria-hidden="true" />
      {scope ? <FindChip label={chipLabel} localizer={localizer} onRemove={removeScope} scope={scope} /> : null}
      <input
        aria-activedescendant={results.length ? optionId(listId, activeIndex) : undefined}
        aria-autocomplete="list"
        aria-controls={results.length ? listId : undefined}
        aria-describedby={statusId}
        aria-expanded={results.length > 0}
        aria-label={localizer.message("ui.find.label")}
        autoComplete="off"
        className="find-input"
        enterKeyHint="search"
        id={inputId}
        onChange={(event) => {
          setActiveEntryId(null);
          find.type(event.currentTarget.value, !!(event.nativeEvent as InputEvent).isComposing);
        }}
        onCompositionEnd={(event) => find.type(event.currentTarget.value, false)}
        onKeyDown={onKeyDown}
        placeholder={localizer.message(scope ? "ui.identify.searchPlaceholder" : "ui.find.placeholder")}
        ref={inputRef}
        role="combobox"
        spellCheck={false}
        type="search"
        value={query}
      />
      <span aria-hidden="true" className="find-key">
        {FIND_SHORTCUT_HINT}
      </span>
      {showClose || hasQuery || scope ? (
        <button
          aria-label={localizer.message("ui.find.clearOrClose")}
          className="find-close"
          onClick={clearOrClose}
          onMouseDown={keepFocus}
          type="button"
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
};

/** The listbox of rows. Focus stays on the input, where arrows move the option and Enter opens it. */
const FindResults = ({
  activeIndex,
  label,
  listId,
  localizer,
  onActivate,
  onHighlight,
  query,
  results,
}: {
  activeIndex: number;
  label: string;
  listId: string;
  localizer: Localizer;
  onActivate: (result: FindResult) => void;
  onHighlight: (id: string) => void;
  query: string;
  results: FindResult[];
}) => (
  <div aria-label={label} className="find-results" id={listId} role="listbox">
    {results.map((result, resultIndex) => (
      <FindOption
        active={resultIndex === activeIndex}
        id={optionId(listId, resultIndex)}
        key={result.entry.id}
        localizer={localizer}
        onActivate={() => onActivate(result)}
        onHighlight={() => onHighlight(result.entry.id)}
        query={query}
        result={result}
      />
    ))}
  </div>
);

/**
 * Find: one box for every tool, setting, app surface, guide and game, laid out in find.css. A page
 * chip limits it to games for that page.
 */
const FindPalette = ({
  embedded = false,
  localizer,
  onAction,
  onClose,
  onLeave,
  onPick,
  open,
  request,
  showClose = !embedded,
  sources,
  triggerRef,
}: {
  /** Renders inside a dismissing container: the Menu sheet or a dialog over another dialog. An empty
   * box in the sheet shows the sheet's nav instead of results. */
  embedded?: boolean;
  localizer: Localizer;
  onAction: (action: FindAction, entry: FindEntry) => void;
  onClose: () => void;
  /** Also called when a row or link closes Find to open something else. */
  onLeave?: () => void;
  /** Takes a chosen game; `scope` is the chip it was chosen under. */
  onPick: (scope: FindScope | null, result: RomLookupResult) => void;
  open: boolean;
  /** A page's search button asking for its chip, and maybe a filled box. */
  request?: FindSearchRequest | undefined;
  /** A container with no close control of its own MUST set this. */
  showClose?: boolean;
  sources: Omit<FindSources, "localizer">;
  triggerRef: RefObject<HTMLElement | null>;
}) => {
  const inputId = useId();
  const listId = `${inputId}-options`;
  const statusId = `${inputId}-status`;
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [index, setIndex] = useFindIndex(sources, localizer);
  const find = useFindSearch({ embedded, index, localizer, open, request });
  const { hasQuery, lookup, note, query, results, scope, showResults } = find;
  const { activeIndex, setActiveEntryId } = useActiveRow(results, listId, open);
  useKeyboardReturn(inputRef, open);
  useGuideRoutes(open && hasQuery && index.guides.length === 0, setIndex);
  useStandaloneDismiss({ embedded, inputRef, onClose, open, paletteRef, triggerRef });

  const close = () => {
    onClose();
    const focusTrigger = () => triggerRef.current?.focus();
    focusTrigger();
    // A field behind the Menu sheet takes no focus until the closed sheet commits.
    queueMicrotask(focusTrigger);
  };
  // Closing with focus on the opener lets a prompt about the pick hand focus back there.
  usePickDelivery(lookup.result, { onClose: close, onPick, scope });

  const leave = () => {
    onClose();
    onLeave?.();
  };
  const activate = (result: FindResult) =>
    activateResult(result, { find, inputRef, onAction, onClose: leave, setActiveEntryId, triggerRef });

  if (!open) return null;
  const label = localizer.message("ui.find.label");
  const nothingFound = showResults && !scope && !find.drilled && results.length === 0;
  const status = findStatus({ error: !!lookup.error, note, nothingFound, results, showResults }, localizer);
  // Inside a container the box is a search landmark; on its own it is the dialog.
  const frame = embedded
    ? ({ "aria-label": label, role: "search" } as const)
    : ({ "aria-label": label, id: "find-palette", role: "dialog" } as const);
  return (
    <div
      {...frame}
      className={embedded ? "find-palette is-embedded" : "find-palette"}
      data-has-query={hasQuery || !!scope || undefined}
      ref={paletteRef}
    >
      <FindBox
        activeIndex={activeIndex}
        chipLabel={request?.scope === scope ? request?.label : undefined}
        find={find}
        inputId={inputId}
        inputRef={inputRef}
        listId={listId}
        localizer={localizer}
        onDismiss={close}
        setActiveEntryId={setActiveEntryId}
        showClose={showClose}
        statusId={statusId}
      />
      <p aria-live="polite" className="sr-only" id={statusId} role="status">
        {status}
      </p>
      {lookup.title ? <ReleasesHead localizer={localizer} onBack={lookup.leaveTitle} title={lookup.title} /> : null}
      <FindMessage
        baseHref={index.baseHref}
        error={!!lookup.error}
        localizer={localizer}
        nothingFound={nothingFound}
        note={note}
        onClose={leave}
      />
      {showResults && results.length > 0 ? (
        <FindResults
          activeIndex={activeIndex}
          label={label}
          listId={listId}
          localizer={localizer}
          onActivate={activate}
          onHighlight={setActiveEntryId}
          query={query}
          results={results}
        />
      ) : null}
    </div>
  );
};

export { FIND_SHORTCUT_HINT, FindPalette };
