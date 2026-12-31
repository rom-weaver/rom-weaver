const CONSOLE_HASH_PREFIX = "#console-";

/** Old-locale path to new, for the history entries written before the language changed under the console. */
const staleRoutes = new Map<string, string>();

const deferConsoleRouteRebase = (stalePathname: string, pathname: string) => {
  for (const [from, to] of staleRoutes) if (to === stalePathname) staleRoutes.set(from, pathname);
  staleRoutes.set(stalePathname, pathname);
  staleRoutes.delete(pathname);
};

/** Moves the entry that Back or Close just landed on to the new locale, if it holds the same page in an old one. */
const rebasePoppedConsoleRoute = () => {
  const url = new URL(window.location.href);
  const pathname = staleRoutes.get(url.pathname);
  if (pathname === undefined) return;
  if (!url.hash.startsWith(CONSOLE_HASH_PREFIX)) staleRoutes.delete(url.pathname);
  url.pathname = pathname;
  window.history.replaceState(window.history.state, "", url);
};

export { CONSOLE_HASH_PREFIX, deferConsoleRouteRebase, rebasePoppedConsoleRoute };
