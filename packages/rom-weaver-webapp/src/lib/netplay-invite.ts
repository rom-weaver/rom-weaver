/**
 * The invite link of a netplay room. The room's ID is in the URL fragment, which browsers do not send to a server. Who
 * has the link can join the room, so the ID is random and long.
 */

const NETPLAY_HASH_PREFIX = "#netplay=";
const ROOM_ID_BYTES = 16;
const ROOM_ID_PATTERN = /^[\w-]{22}$/;

const createNetplayRoomId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_ID_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};

/** The room that a URL fragment names, or `null` when it names none. */
const readNetplayRoomId = (hash: string): string | null => {
  if (!hash.startsWith(NETPLAY_HASH_PREFIX)) return null;
  const roomId = hash.slice(NETPLAY_HASH_PREFIX.length);
  return ROOM_ID_PATTERN.test(roomId) ? roomId : null;
};

/** The link a friend opens: the Emulator page that is open now, without its own query. */
const createNetplayInviteUrl = (roomId: string, pageUrl: string): string => {
  const url = new URL(pageUrl);
  url.search = "";
  url.hash = `${NETPLAY_HASH_PREFIX}${roomId}`;
  return url.href;
};

export { createNetplayInviteUrl, createNetplayRoomId, readNetplayRoomId };
