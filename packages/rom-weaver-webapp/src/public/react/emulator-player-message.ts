type PlayerMessage = {
  gameId?: unknown;
  kind?: unknown;
  loadingText?: unknown;
  message?: unknown;
  percent?: unknown;
  preview?: unknown;
  reason?: unknown;
  refused?: unknown;
  source?: unknown;
  step?: unknown;
};

/** What this view's player says about its own game. Any other message gives undefined. */
const readPlayerMessage = (
  event: MessageEvent<unknown>,
  frame: HTMLIFrameElement | null,
  saveId: string,
): PlayerMessage | undefined => {
  if (event.source !== frame?.contentWindow) return undefined;
  const data = event.data as PlayerMessage | null;
  return data?.source === "rom-weaver-emulator" && data.gameId === saveId ? data : undefined;
};

export { type PlayerMessage, readPlayerMessage };
