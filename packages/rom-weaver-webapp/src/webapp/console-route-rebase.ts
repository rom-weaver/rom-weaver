const CONSOLE_HASH_PREFIX = "#console-";

/** Old-locale path to new, for the history entries written before the language changed under the console. */
const staleRoutes = new Map<string, { language: string; pathname: string }>();

const deferConsoleRouteRebase = (stalePathname: string, pathname: string, language: string) => {
  const route = { language, pathname };
  for (const [from, to] of staleRoutes) if (to.pathname === stalePathname) staleRoutes.set(from, route);
  staleRoutes.set(stalePathname, route);
  staleRoutes.delete(pathname);
};

/**
 * Moves the entry that Back or Close just landed on to the new locale, if it holds the same page in an old one.
 * A language picked since then, where no path records it, leaves the entry alone.
 */
const rebasePoppedConsoleRoute = (currentLanguage: string) => {
  const url = new URL(window.location.href);
  const route = staleRoutes.get(url.pathname);
  if (route?.language !== currentLanguage) return;
  if (!url.hash.startsWith(CONSOLE_HASH_PREFIX)) staleRoutes.delete(url.pathname);
  url.pathname = route.pathname;
  window.history.replaceState(window.history.state, "", url);
};

export { CONSOLE_HASH_PREFIX, deferConsoleRouteRebase, rebasePoppedConsoleRoute };
