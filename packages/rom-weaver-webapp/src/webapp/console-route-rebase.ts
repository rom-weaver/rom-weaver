const CONSOLE_HASH_PREFIX = "#console-";

/** The localized path picked while the console was open. The history entries under it still hold the old one. */
let pendingPathname: string | null = null;

const deferConsoleRouteRebase = (pathname: string) => {
  pendingPathname = pathname;
};

/** Gives the entry that Back or Close just landed on that path, until the page under the console is reached. */
const rebasePoppedConsoleRoute = () => {
  if (pendingPathname === null) return;
  const url = new URL(window.location.href);
  url.pathname = pendingPathname;
  if (!url.hash.startsWith(CONSOLE_HASH_PREFIX)) pendingPathname = null;
  window.history.replaceState(window.history.state, "", url);
};

export { CONSOLE_HASH_PREFIX, deferConsoleRouteRebase, rebasePoppedConsoleRoute };
