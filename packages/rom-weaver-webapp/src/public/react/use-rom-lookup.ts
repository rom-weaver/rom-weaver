import { useCallback, useEffect, useRef, useState } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import {
  type ExpectedRomTitle,
  lookupExpectedRom,
  searchExpectedRomByName,
  searchExpectedRomTitles,
} from "../../lib/apply/expected-rom-lookup.ts";
import { discParts, discSetOf, type RomDisc } from "../../lib/identify/disc-set.ts";
import { identifyRecordChecks } from "../../lib/identify/identify-record-checks.ts";
import { createLogger } from "../../lib/logging.ts";
import { baseTitle, normalizeTitle } from "../../lib/identify/title-index.mjs";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import type { ParsedIdentifyResolution, ParsedIdentifyTitleMatch } from "../../types/identify.ts";
import { identifyHashAlgorithm } from "../../types/identify.ts";

const logger = createLogger("rom-lookup");

/** Smallest name the search accepts; one character matches most of the index. */
export const MIN_QUERY_LENGTH = 2;

const SEARCH_DELAY_MS = 300;
const COMPOSING_SEARCH_DELAY_MS = 1500;

/**
 * How many pack records a title's release lookup reads before the exact-title
 * filter. The pack search ranks every superstring too ("Sonic the Hedgehog 2"
 * for "Sonic the Hedgehog"), and shorter names score higher, so the releases
 * of a much-sequelled title can sit well past the first fifty hits.
 */
const VERSIONS_LIMIT = 200;

/**
 * Records of exactly the chosen title; the pack search also returns every superstring. A title
 * found by game ID keeps only the releases that carry the ID. If the pack names none, it keeps all.
 */
const releasesOf = (title: ExpectedRomTitle, matches: ParsedIdentifyTitleMatch[]) => {
  const wanted = normalizeTitle(title.name);
  const releases = matches.filter((match) => normalizeTitle(baseTitle(match.name)) === wanted);
  const carriers = new Set(title.releases);
  const carrying = releases.filter((match) =>
    [match.name, ...(match.alternateNames ?? [])].some((name) => carriers.has(name)),
  );
  return carrying.length ? carrying : releases;
};

/**
 * Hex text this long or longer is a checksum somebody meant to paste, so a
 * wrong length is reported instead of searched as a name. Shorter hex text
 * ("dead", "cafe") is a plausible game name and searches as one.
 */
const MIN_HASH_LENGTH = 8;

/** The ROM the user settled on, shaped the same whichever route found it. */
type RomLookupResult = {
  checks: ParsedWeaveChecks;
  /** Which route answered; the card's meta line names it. */
  foundBy: "checksum" | "name";
  identification: ParsedIdentifyResolution;
  /** The releases that the checksum or game ID named. Absent when a name found the game. */
  matchedReleases?: string[];
  /** Every disc of a multi-disc game, filled in after the choice; empty for one disc. */
  discs?: RomDisc[];
};

type RomLookupResultRequest = {
  id: number;
  result: RomLookupResult | undefined;
  /** True once, when the staged ROM has to go before the result can be used. */
  takeReplaceRom?: () => boolean;
};

type RomLookupMessages = {
  failed: string;
  hashInvalid: string;
  hashNoMatch: string;
  hashUnavailable: string;
  nameNoMatch: string;
  nameUnavailable: string;
  tooShort: string;
  versionsNoMatch: string;
};

type RomLookupState = {
  busy: boolean;
  checksum: ParsedWeaveChecks | undefined;
  error: string;
  /** A typed query is waiting out the pause, or its IME composition, before it searches. */
  pending: boolean;
  result: RomLookupResult | undefined;
  stage: string;
  text: string;
  /** Titles a name search found across every platform. */
  titles: ExpectedRomTitle[];
  /** The title selected for a release lookup; absent for checksum matches. */
  title: ExpectedRomTitle | undefined;
  /** Release choices from the selected title or a checksum lookup. */
  versions: ParsedIdentifyTitleMatch[];
};

const IDLE: RomLookupState = {
  busy: false,
  checksum: undefined,
  error: "",
  pending: false,
  result: undefined,
  stage: "",
  text: "",
  title: undefined,
  titles: [],
  versions: [],
};

/** The expectation a chosen release asserts: the record's own checksums and size. */
const checksForMatch = (match: ParsedIdentifyTitleMatch): ParsedWeaveChecks => {
  const record = identifyRecordChecks({ matches: [match], status: "matched" });
  if (!record) return { checksums: {} };
  return { checksums: record.checksums, ...(record.size === undefined ? {} : { size: record.size }) };
};

const matchedBy = (names: string[] | undefined) => (names ? { matchedReleases: names } : {});

/* Every message the lookup reports - one catalog entry per wording, so the
   pages and Find cannot drift apart. */
const ROM_LOOKUP_MESSAGES = (localizer: Localizer): RomLookupMessages => ({
  failed: localizer.message("ui.identify.searchFailed"),
  hashInvalid: localizer.message("ui.identify.hashInvalid"),
  hashNoMatch: localizer.message("ui.identify.hashNoMatch"),
  hashUnavailable: localizer.message("ui.identify.hashUnavailable"),
  nameNoMatch: localizer.message("ui.identify.nameNoMatch"),
  nameUnavailable: localizer.message("ui.identify.nameUnavailable"),
  tooShort: localizer.message("ui.identify.nameTooShort"),
  versionsNoMatch: localizer.message("ui.identify.versionsNoMatch"),
});

/** Look up the other discs when the settled release is one disc of a game. */
const useDiscSet = (
  result: RomLookupResult | undefined,
  onDiscs: (from: RomLookupResult, discs: RomDisc[]) => void,
) => {
  useEffect(() => {
    const match = result?.identification.matches[0];
    if (!result || result.discs || !match || !discParts(match.name)) return;
    const controller = new AbortController();
    searchExpectedRomByName(match.platform, baseTitle(match.name), { limit: VERSIONS_LIMIT, signal: controller.signal })
      .then((found) => {
        if (controller.signal.aborted || !found || found.status === "unavailable") return;
        onDiscs(result, discSetOf(match, found.matches));
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) logger.warn("could not look up the other discs", { error: String(error) });
      });
    return () => controller.abort();
  }, [onDiscs, result]);
};

const describeError = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/**
 * The file-free way to answer "which ROM do I need": one text box that takes a
 * checksum or a game name. The text decides the route - 8, 32, or 40 hex
 * characters is a checksum the router sends to its packs; anything else is a
 * name the title index answers across every platform, and choosing a title
 * lists its releases from that platform's pack. Either route ends in the same
 * expected-ROM result. Typing waits for a pause before searching. Releases
 * MUST remain choices until the user selects their expected checksums.
 */
const useRomLookup = (
  messages: RomLookupMessages,
  { includeHackLinks, titleLimit = Infinity }: { includeHackLinks?: boolean; titleLimit?: number } = {},
) => {
  const [state, setState] = useState<RomLookupState>(IDLE);
  // Read when the search runs: the typing that changes the limit also starts the pause before it.
  const titleLimitRef = useRef(titleLimit);
  titleLimitRef.current = titleLimit;
  const abortRef = useRef<AbortController | undefined>(undefined);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The query a composing pause already searched. Its composition ending MUST NOT search it again. */
  const composedQueryRef = useRef<string | undefined>(undefined);
  // A late answer from a superseded lookup must not overwrite a newer one.
  const runRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const cancel = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    runRef.current += 1;
    abortRef.current?.abort();
  }, []);

  const begin = useCallback(() => {
    cancel();
    const controller = new AbortController();
    abortRef.current = controller;
    // The previous answer stays up while the next one loads: a card the user
    // is refining MUST NOT vanish and flip the bench back to the hero.
    setState((current) => ({ ...current, busy: true, error: "", pending: false, stage: "" }));
    return { controller, run: runRef.current };
  }, [cancel]);

  const stale = useCallback(
    (run: number, controller: AbortController) =>
      runRef.current !== run || controller.signal.aborted || !mountedRef.current,
    [],
  );

  const onProgress = useCallback(
    (run: number) => (progress: { label?: string; message?: string }) => {
      if (runRef.current !== run) return;
      setState((current) => ({ ...current, stage: progress.message || progress.label || "" }));
    },
    [],
  );

  const fail = useCallback((error: string) => {
    composedQueryRef.current = undefined;
    setState((current) => ({ ...current, busy: false, error, stage: "" }));
  }, []);

  const clear = useCallback(() => {
    cancel();
    composedQueryRef.current = undefined;
    setState(IDLE);
  }, [cancel]);

  const searchHash = useCallback(
    async (hash: string) => {
      const algorithm = identifyHashAlgorithm(hash);
      if (!algorithm) {
        setState((current) => ({ ...current, error: messages.hashInvalid }));
        return;
      }
      const { controller, run } = begin();
      try {
        const checks = { checksums: { [algorithm]: hash } };
        const found = await lookupExpectedRom(checks, {
          includeHackLinks,
          onProgress: onProgress(run),
          signal: controller.signal,
        });
        if (stale(run, controller)) return;
        if (!found) return fail(messages.hashNoMatch);
        if (found.status === "unavailable") {
          return fail([messages.hashUnavailable, found.unavailableReason].filter(Boolean).join(" "));
        }
        setState((current) => ({
          ...current,
          busy: false,
          checksum: checks,
          stage: "",
          title: undefined,
          titles: [],
          versions: found.matches,
        }));
      } catch (error) {
        if (stale(run, controller)) return;
        fail(describeError(error, messages.failed));
      }
    },
    [begin, fail, includeHackLinks, messages, onProgress, stale],
  );

  const searchName = useCallback(
    async (query: string) => {
      if (query.length < MIN_QUERY_LENGTH) {
        setState((current) => ({ ...current, error: messages.tooShort }));
        return;
      }
      const { controller, run } = begin();
      try {
        const found = await searchExpectedRomTitles(query, {
          limit: titleLimitRef.current,
          onProgress: onProgress(run),
          signal: controller.signal,
        });
        if (stale(run, controller)) return;
        if (found.status === "unavailable") {
          setState((current) => ({ ...current, title: undefined, titles: [], versions: [] }));
          return fail([messages.nameUnavailable, found.unavailableReason].filter(Boolean).join(" "));
        }
        if (!found.titles.length) {
          setState((current) => ({ ...current, title: undefined, titles: [], versions: [] }));
          return fail(messages.nameNoMatch);
        }
        setState((current) => ({
          ...current,
          busy: false,
          stage: "",
          title: undefined,
          checksum: undefined,
          titles: found.titles,
          versions: [],
        }));
      } catch (error) {
        if (stale(run, controller)) return;
        fail(describeError(error, messages.failed));
      }
    },
    [begin, fail, messages, onProgress, stale],
  );

  const setText = useCallback(
    (text: string, composing = false) => {
      const query = text.trim();
      // A new search would drop the rows on screen, and a tap on one ends the composition first.
      const composedKey = `${titleLimitRef.current}:${query}`;
      if (composedKey === composedQueryRef.current) {
        setState((current) => ({ ...current, text }));
        return;
      }
      composedQueryRef.current = undefined;
      cancel();
      setState((current) => ({
        ...current,
        busy: false,
        checksum: undefined,
        error: "",
        pending: false,
        stage: "",
        text,
        title: undefined,
        titles: [],
        versions: [],
      }));
      if (query.length < MIN_QUERY_LENGTH) return;
      const hex = query.toLowerCase();
      const isHash = /^[0-9a-f]+$/u.test(hex) && hex.length >= MIN_HASH_LENGTH;
      if (isHash && !identifyHashAlgorithm(hex)) return;
      // Composing text stays pending with no timer: nothing has searched it, so nothing failed to match.
      // Android keyboards compose a Latin word until a space, so composing ASCII text searches after a pause.
      if (!composing || /^[ -~]+$/u.test(query)) {
        const delay = composing ? COMPOSING_SEARCH_DELAY_MS : SEARCH_DELAY_MS;
        timerRef.current = setTimeout(() => {
          if (composing) composedQueryRef.current = composedKey;
          void (isHash ? searchHash(hex) : searchName(query));
        }, delay);
      }
      setState((current) => ({ ...current, pending: true }));
    },
    [cancel, searchHash, searchName],
  );

  const search = useCallback(async () => {
    cancel();
    setState((current) => ({ ...current, pending: false }));
    const text = state.text.trim();
    if (!text) return;
    const hex = text.toLowerCase();
    if (/^[0-9a-f]+$/u.test(hex) && hex.length >= MIN_HASH_LENGTH) return searchHash(hex);
    return searchName(text);
  }, [cancel, searchHash, searchName, state.text]);

  const choose = useCallback(
    (match: ParsedIdentifyTitleMatch) => {
      cancel();
      setState((current) => {
        const record = checksForMatch(match);
        return {
          ...current,
          busy: false,
          error: "",
          pending: false,
          stage: "",
          result: {
            checks: {
              ...record,
              checksums: { ...record.checksums, ...current.checksum?.checksums },
            },
            foundBy: current.checksum ? "checksum" : "name",
            identification: { matches: [match], status: "matched" },
            ...matchedBy(current.checksum ? [match.name] : current.title?.releases),
          },
          checksum: undefined,
          title: undefined,
          titles: [],
          versions: [],
        };
      });
    },
    [cancel],
  );

  const chooseTitle = useCallback(
    async (title: ExpectedRomTitle) => {
      const { controller, run } = begin();
      setState((current) => ({ ...current, checksum: undefined, title, versions: [] }));
      try {
        const found = await searchExpectedRomByName(title.slug, title.name, {
          includeHackLinks,
          limit: VERSIONS_LIMIT,
          onProgress: onProgress(run),
          signal: controller.signal,
        });
        if (stale(run, controller)) return;
        if (found?.status === "unavailable") {
          return fail([messages.nameUnavailable, found.unavailableReason].filter(Boolean).join(" "));
        }
        const releases = found ? releasesOf(title, found.matches) : [];
        if (!releases.length) return fail(messages.versionsNoMatch);
        setState((current) => ({ ...current, busy: false, stage: "", versions: releases }));
      } catch (error) {
        if (stale(run, controller)) return;
        fail(describeError(error, messages.failed));
      }
    },
    [begin, fail, includeHackLinks, messages, onProgress, stale],
  );

  /** Carry a settled expected ROM between workflows without reading identification data again. */
  const selectResult = useCallback(
    (result: RomLookupResult) => {
      cancel();
      setState({
        ...IDLE,
        result,
        text: result.identification.matches[0]?.name || "",
      });
    },
    [cancel],
  );

  /** Back from a title's releases to the title list, which is kept. */
  const leaveTitle = useCallback(() => {
    cancel();
    setState((current) => ({
      ...current,
      busy: false,
      error: "",
      pending: false,
      stage: "",
      title: undefined,
      versions: [],
    }));
  }, [cancel]);

  const addDiscs = useCallback((from: RomLookupResult, discs: RomDisc[]) => {
    setState((current) => (current.result === from ? { ...current, result: { ...from, discs } } : current));
  }, []);
  useDiscSet(state.result, addDiscs);

  // Hex text of a wrong length is a checksum still being typed (or pasted
  // short), which the typed path deliberately leaves unsearched; the box MUST
  // say so instead of promising results.
  const hex = state.text.trim().toLowerCase();
  const incompleteHash = /^[0-9a-f]+$/u.test(hex) && hex.length >= MIN_HASH_LENGTH && !identifyHashAlgorithm(hex);
  return { ...state, choose, chooseTitle, clear, incompleteHash, leaveTitle, search, selectResult, setText };
};

export { checksForMatch, ROM_LOOKUP_MESSAGES, useRomLookup, type RomLookupResult, type RomLookupResultRequest };
