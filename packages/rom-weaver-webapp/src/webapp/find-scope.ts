import type { Localizer } from "../presentation/localization/index.ts";
import type { RomLookupResult } from "../public/react/use-rom-lookup.ts";

/** The page a scoped search delivers its game to. */
type FindScope = "apply" | "cheats" | "identify";

const FIND_SCOPE_LABELS = {
  apply: "ui.nav.short.apply",
  cheats: "ui.nav.groupCheats",
  identify: "ui.nav.short.identify",
} as const;

const FIND_SCOPES = Object.keys(FIND_SCOPE_LABELS) as FindScope[];

/** A page's search field asking Find to open with its chip. */
type ScopedFindRequest = {
  scope: FindScope;
  /** Text the search opens filled with, such as the sample checksum. */
  query?: string;
  /** Hands the picked game to the lookup that asked. */
  deliver: (result: RomLookupResult) => void;
  trigger: HTMLElement;
};

/** A scope's typed keywords and its localized page name, all lower case. */
const scopeNames = (scope: FindScope, localizer: Localizer) => [
  scope,
  localizer.message(FIND_SCOPE_LABELS[scope]).toLowerCase(),
];

/** A leading "apply:" style keyword and the query left after it. */
const splitScopeKeyword = (text: string, localizer: Localizer): { scope: FindScope; rest: string } | null => {
  const typed = text.trimStart();
  const lower = typed.toLowerCase();
  for (const scope of FIND_SCOPES) {
    const keyword = scopeNames(scope, localizer).find((name) => lower.startsWith(`${name}:`));
    if (keyword) return { rest: typed.slice(keyword.length + 1).trimStart(), scope };
  }
  return null;
};

/** The scopes whose page name the query is the start of. One character is too little to guess from. */
const scopesNamed = (query: string, localizer: Localizer): FindScope[] => {
  const typed = query.trim().toLowerCase();
  if (typed.length < 2) return [];
  return FIND_SCOPES.filter((scope) => scopeNames(scope, localizer).some((name) => name.startsWith(typed)));
};

const FIND_REQUEST_EVENT = "rom-weaver:find";

const requestFind = (request: ScopedFindRequest) => {
  document.dispatchEvent(new CustomEvent(FIND_REQUEST_EVENT, { detail: request }));
};

/** Listens for {@link requestFind}; the listener runs inside the tap, so it can raise the keyboard. */
const onFindRequest = (listener: (request: ScopedFindRequest) => void) => {
  const handle = (event: Event) => listener((event as CustomEvent<ScopedFindRequest>).detail);
  document.addEventListener(FIND_REQUEST_EVENT, handle);
  return () => document.removeEventListener(FIND_REQUEST_EVENT, handle);
};

export { FIND_SCOPE_LABELS, onFindRequest, requestFind, scopesNamed, splitScopeKeyword };
export type { FindScope, ScopedFindRequest };
