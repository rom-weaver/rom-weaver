import { useEffect, useMemo, useRef, useState } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import { ROM_LOOKUP_MESSAGES, useRomLookup } from "../../public/react/use-rom-lookup.ts";
import { type FindEntry, type FindIndex, type FindResult, gameEntries, searchFind } from "../find-index.ts";
import { FIND_SCOPE_LABELS, type FindScope, scopesNamed, splitScopeKeyword } from "../find-scope.ts";
import { useServerFindEntries } from "../find-server.ts";

/** Games Find lists beside the tools, settings and guides. */
const UNSCOPED_GAME_LIMIT = 4;
/** Games a chip lists at first, and how many "Show more" adds. */
const SCOPED_GAME_PAGE = 10;
const NO_ENTRIES: readonly FindEntry[] = [];

type FindSearchRequest = { id: number; scope: FindScope; query?: string };

const asResults = (entries: readonly FindEntry[]): FindResult[] =>
  entries.map((entry) => ({ entry, score: Number.MAX_SAFE_INTEGER }));

const appEntry = (action: FindEntry["action"], id: string, label: string): FindEntry => ({
  action,
  hint: "",
  id,
  keywords: "",
  kind: "app",
  label,
});

const scopeOffers = (query: string, localizer: Localizer): FindEntry[] =>
  scopesNamed(query, localizer).map((scope) => ({
    ...appEntry(
      { scope, type: "scope" },
      `scope:${scope}`,
      localizer.message("ui.find.searchGamesFor", { page: localizer.message(FIND_SCOPE_LABELS[scope]) }),
    ),
    hint: localizer.message("ui.find.scopeHint", { keyword: `${scope}:` }),
  }));

/** The shown games, then "Show more" while some are left. */
const gameRows = (games: readonly FindEntry[], count: number, localizer: Localizer): FindEntry[] => {
  const next = games[count];
  const shown = games.slice(0, count);
  if (!next) return shown;
  return [...shown, appEntry({ nextId: next.id, type: "more" }, "game:more", localizer.message("ui.find.showMore"))];
};

/** What stands where the games would be, or above them: the search's progress or its problem. */
const gameNote = (lookup: ReturnType<typeof useRomLookup>, query: string, count: number, localizer: Localizer) => {
  if (lookup.error) return lookup.error;
  if (lookup.incompleteHash) return localizer.message("ui.identify.hashInvalid");
  if (lookup.busy || lookup.pending) return lookup.stage || localizer.message("ui.identify.searching");
  if (count) return "";
  const length = query.trim().length;
  if (!length) return localizer.message("ui.find.typeGame");
  return localizer.message(length < 2 ? "ui.identify.nameTooShort" : "ui.identify.nameNoMatch");
};

/** The box's text, chip and page of games, over the ROM lookup that answers them. */
const useFindQuery = (localizer: Localizer, open: boolean, request: FindSearchRequest | undefined) => {
  const [query, setQuery] = useState("");
  const [scope, setScopeState] = useState<FindScope | null>(null);
  const [shown, setShown] = useState(SCOPED_GAME_PAGE);
  const lookup = useRomLookup(ROM_LOOKUP_MESSAGES(localizer), { includeHackLinks: true });

  const search = (text: string, composing = false) => {
    setQuery(text);
    setShown(SCOPED_GAME_PAGE);
    lookup.setText(text, composing);
  };
  /** Typed text, where a leading page keyword becomes the chip. */
  const type = (text: string, composing: boolean) => {
    const keyword = composing ? null : splitScopeKeyword(text, localizer);
    if (!keyword) return search(text, composing);
    setScopeState(keyword.scope);
    search(keyword.rest);
  };
  const setScope = (next: FindScope | null) => {
    setScopeState(next);
    setShown(SCOPED_GAME_PAGE);
    // Only a title's releases are left: leaving no title would cancel a search still waiting to run.
    if (lookup.title) lookup.leaveTitle();
  };
  const showMore = () => setShown((count) => count + SCOPED_GAME_PAGE);

  const latestRef = useRef({ clear: lookup.clear, request, search });
  latestRef.current = { clear: lookup.clear, request, search };
  const requestId = request?.id;
  useEffect(() => {
    const latest = latestRef.current;
    if (!open) {
      latest.clear();
      setQuery("");
      setScopeState(null);
      return;
    }
    if (!(latest.request && latest.request.id === requestId)) return;
    setScopeState(latest.request.scope);
    latest.search(latest.request.query ?? "");
  }, [open, requestId]);

  return { lookup, query, scope, search, setScope, showMore, shown, type };
};

/** Every row the lookup has for the query, before any limit. */
const useGameEntries = (lookup: ReturnType<typeof useRomLookup>, index: FindIndex) => {
  const identifyLabel = index.entries.find((entry) => entry.id === "tool:identify")?.label ?? "Identify ROM";
  const { checksum, title, titles, versions } = lookup;
  return useMemo(
    () => gameEntries({ checksum, title, titles, versions }, identifyLabel),
    [checksum, identifyLabel, title, titles, versions],
  );
};

/** Find's query, chip and results. A chip, or a title whose releases are listed, leaves only games. */
const useFindSearch = ({
  embedded,
  index,
  localizer,
  open,
  request,
}: {
  embedded: boolean;
  index: FindIndex;
  localizer: Localizer;
  open: boolean;
  request: FindSearchRequest | undefined;
}) => {
  const find = useFindQuery(localizer, open, request);
  const { lookup, query, scope, shown } = find;
  const hasQuery = query.trim().length > 0;
  const drilled = !!lookup.title;
  const gamesOnly = !!scope || drilled;
  // An empty embedded box with no chip lists nothing: the sheet's own nav stands in, so the
  // combobox MUST NOT announce or point at options that are not on screen.
  const showResults = gamesOnly || hasQuery || !embedded;
  const games = useGameEntries(lookup, index);
  let limit = scope ? shown : UNSCOPED_GAME_LIMIT;
  // A title's releases are all listed: "Show more" adds games, not releases.
  if (drilled) limit = games.length;
  const visibleGames = useMemo(() => games.slice(0, limit), [games, limit]);
  const serverEntries = useServerFindEntries({
    identified: gamesOnly ? NO_ENTRIES : visibleGames,
    localizer,
    open,
    query: gamesOnly ? "" : query,
  });

  // The guide text search is too slow to repeat on every hover, arrow key or progress tick.
  const results = useMemo((): FindResult[] => {
    if (gamesOnly) return asResults(gameRows(games, limit, localizer));
    if (!showResults) return [];
    return [
      ...asResults(scopeOffers(query, localizer)),
      ...searchFind(index, query),
      ...asResults([...serverEntries, ...visibleGames]),
    ];
  }, [games, gamesOnly, index, limit, localizer, query, serverEntries, showResults, visibleGames]);
  const note = gamesOnly ? gameNote(lookup, query, visibleGames.length, localizer) : "";

  return { ...find, drilled, hasQuery, note, results, showResults };
};

export type { FindSearchRequest };
export { useFindSearch };
