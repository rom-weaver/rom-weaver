// A player document replaces `close` on a context that the page lends it, and keeps the real one here.
type LentAudioContext = AudioContext & { romWeaverClose?: () => Promise<void> };

/** Close a context the page owns, including one that a player borrowed. */
const closeLentAudioContext = (context: AudioContext): Promise<void> => {
  const lent = context as LentAudioContext;
  return lent.romWeaverClose ? lent.romWeaverClose.call(context) : context.close();
};

export { closeLentAudioContext };
