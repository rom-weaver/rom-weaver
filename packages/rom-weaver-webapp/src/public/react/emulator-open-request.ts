let latestRequest = 0;
let overtakeLatest: (() => void) | undefined;

/** The returned function is false once a game is asked for after this call. */
const watchOpenRequests = (): (() => boolean) => {
  const request = latestRequest;
  return () => request === latestRequest;
};

/**
 * Call this as the visitor asks to open a game. Reading and unpacking one can take minutes. Callers
 * MUST check the returned function before the game enters the Emulator. It is false once a newer
 * game was asked for.
 * `onOvertaken` runs at that moment, even when this request has already ended.
 */
const startOpenRequest = (onOvertaken?: () => void): (() => boolean) => {
  latestRequest += 1;
  const overtake = overtakeLatest;
  overtakeLatest = onOvertaken;
  overtake?.();
  return watchOpenRequests();
};

export { startOpenRequest, watchOpenRequests };
