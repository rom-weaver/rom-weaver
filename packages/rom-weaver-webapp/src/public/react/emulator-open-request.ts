let latestRequest = 0;

/**
 * Call this as the visitor asks to open a game. Reading and unpacking one can take minutes, so MUST check the
 * returned function before the game goes into the Emulator: it is false once a newer game was asked for.
 */
const startOpenRequest = (): (() => boolean) => {
  latestRequest += 1;
  const request = latestRequest;
  return () => request === latestRequest;
};

export { startOpenRequest };
