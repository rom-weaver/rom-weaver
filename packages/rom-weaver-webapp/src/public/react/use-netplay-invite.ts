import { useSyncExternalStore } from "react";
import { readNetplayRoomId } from "../../lib/netplay-invite.ts";
import { CONSOLE_HASH_PREFIX } from "../../webapp/console-route-rebase.ts";

/** Changing the address from a script tells nobody, so this does. */
const INVITE_CHANGED_EVENT = "rom-weaver:netplay-invite";
const ADDRESS_EVENTS = ["hashchange", "popstate", INVITE_CHANGED_EVENT] as const;

const subscribe = (onChange: () => void) => {
  for (const name of ADDRESS_EVENTS) window.addEventListener(name, onChange);
  return () => {
    for (const name of ADDRESS_EVENTS) window.removeEventListener(name, onChange);
  };
};

let openInvite: string | null = null;

/** Settings and the other dialogs put their own name in the address while they are open. The game goes on under them. */
const readOpenInvite = () => {
  const { hash } = window.location;
  if (!hash.startsWith(CONSOLE_HASH_PREFIX)) openInvite = readNetplayRoomId(hash);
  return openInvite;
};

/** The room that the page's address invites to. A reload keeps it, so a friend can come back. */
const useNetplayInvite = (): string | null => useSyncExternalStore(subscribe, readOpenInvite, () => null);

/** Takes the invite out of the address, when the friend turns it down or leaves. */
const dropNetplayInvite = (): void => {
  const url = new URL(window.location.href);
  url.hash = "";
  window.history.replaceState(window.history.state, "", url);
  window.dispatchEvent(new Event(INVITE_CHANGED_EVENT));
};

export { dropNetplayInvite, useNetplayInvite };
