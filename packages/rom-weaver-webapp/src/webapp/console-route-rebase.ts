const CONSOLE_HASH_PREFIX = "#console-";

/** Maps old-locale paths to new ones, for history entries written before a language change. */
const staleRoutes = new Map<string, { language: string; pathname: string }>();

const deferConsoleRouteRebase = (stalePathname: string, pathname: string, language: string) => {
  const route = { language, pathname };
  for (const [from, to] of staleRoutes) if (to.pathname === stalePathname) staleRoutes.set(from, route);
  staleRoutes.set(stalePathname, route);
  staleRoutes.delete(pathname);
};

/** Moves the entry Back or Close landed on to the new locale.
 * It applies only when an old locale held the same page.
 * A language picked since then, with no recorded path, leaves the entry alone. */
const rebasePoppedConsoleRoute = (currentLanguage: string) => {
  const url = new URL(window.location.href);
  const route = staleRoutes.get(url.pathname);
  if (route?.language !== currentLanguage) return;
  if (!url.hash.startsWith(CONSOLE_HASH_PREFIX)) staleRoutes.delete(url.pathname);
  url.pathname = route.pathname;
  window.history.replaceState(window.history.state, "", url);
};

export { CONSOLE_HASH_PREFIX, deferConsoleRouteRebase, rebasePoppedConsoleRoute };
