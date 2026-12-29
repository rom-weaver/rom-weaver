// A player document replaces `close` on a borrowed context. It keeps the real one as `romWeaverClose`.
type LentAudioContext = AudioContext & { romWeaverClose?: () => Promise<void> };

/** Close a context the page owns, including one that a player borrowed. */
const closeLentAudioContext = (context: AudioContext): Promise<void> => {
  const lent = context as LentAudioContext;
  return lent.romWeaverClose ? lent.romWeaverClose.call(context) : context.close();
};

/** Undo the player's replacement. It is a function of the player's window, which it would keep in memory. */
const restoreLentAudioContextClose = (context: AudioContext) => {
  const lent = context as LentAudioContext;
  if (!lent.romWeaverClose) return;
  context.close = lent.romWeaverClose;
  delete lent.romWeaverClose;
};

export { closeLentAudioContext, restoreLentAudioContextClose };
