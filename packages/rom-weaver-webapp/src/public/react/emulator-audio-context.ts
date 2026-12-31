import { createLogger } from "../../lib/logging.ts";
import { isAppleMobileWebKit } from "../../platform/shared/webkit-runtime.ts";
import { closeLentAudioContext, restoreLentAudioContextClose } from "./lent-audio-context.ts";

const EMULATOR_AUDIO_SAMPLE_RATE = 48_000;
const logger = createLogger("emulator-audio-context");

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;
type PreparedAudioContext = {
  context: AudioContext;
  gameName?: string;
};
type EmulatorAudioBridge = {
  hasPrepared: (gameName: string) => boolean;
  prepare: (gameName: string) => boolean;
  resume: (context: AudioContext) => void;
  startsUntapped: () => boolean;
  takePrepared: (gameName: string, options?: AudioContextOptions) => AudioContext | null;
};
type EmulatorAudioWindow = Window &
  typeof globalThis & {
    __romWeaverEmulatorAudio?: EmulatorAudioBridge;
    webkitAudioContext?: AudioContextConstructor;
  };
type NavigatorWithAudioSession = Navigator & {
  audioSession?: { type: string };
};

let activeContexts = new Map<string, AudioContext>();
let pendingContext: PreparedAudioContext | null = null;
let startRequestHandler: ((gameName?: string) => boolean) | null = null;
// Contexts that were created or resumed during a user action, which WebKit lets run.
const unlockedContexts = new WeakSet<AudioContext>();

const closeContext = (context: AudioContext, gameName?: string) => {
  if (context.state === "closed") return;
  void closeLentAudioContext(context).catch((error) => {
    logger.warn("Emulator audio context cleanup failed", {
      gameName,
      message: error instanceof Error ? error.message : String(error || ""),
    });
  });
};

const closePendingContext = () => {
  if (!pendingContext) return;
  closeContext(pendingContext.context, pendingContext.gameName);
  pendingContext = null;
};

const isAppleMobileRuntime = (windowObject: Window) =>
  isAppleMobileWebKit({
    maxTouchPoints: windowObject.navigator.maxTouchPoints,
    platform: windowObject.navigator.platform,
    userAgent: windowObject.navigator.userAgent,
  });

// WebKit keeps a tap's activation for a few seconds. A slow ROM read can outlive it.
// A browser without `userActivation` cannot say, so it is trusted.
const noteUserAction = (context: AudioContext, windowObject: Window) => {
  if (windowObject.navigator.userActivation?.isActive ?? true) unlockedContexts.add(context);
};

const getAudioContextConstructor = (windowObject: Window): AudioContextConstructor | null => {
  const audioWindow = windowObject as EmulatorAudioWindow;
  return audioWindow.AudioContext || audioWindow.webkitAudioContext || null;
};

const configurePlaybackAudioSession = (navigatorObject: Navigator) => {
  try {
    const audioSession = (navigatorObject as NavigatorWithAudioSession).audioSession;
    if (!audioSession || audioSession.type === "playback") return;
    // WebKit defaults Web Audio to ambient, which silent mode mutes. Emulator audio MUST use playback.
    // https://bugs.webkit.org/show_bug.cgi?id=237322
    audioSession.type = "playback";
    logger.trace("Configured the iOS audio session for EmulatorJS playback");
  } catch (error) {
    logger.warn("Emulator audio session configuration failed", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
  }
};

const resumeContext = (context: AudioContext, gameName?: string) => {
  if (context.state === "closed" || context.state === "running") return;
  const resume = () =>
    context.resume().catch((error) => {
      logger.warn("Emulator audio context resume failed", {
        gameName,
        message: error instanceof Error ? error.message : String(error || ""),
      });
    });
  if (context.state === "interrupted") {
    // WebKit can leave a context interrupted after iOS loses focus. The context MUST suspend before it resumes.
    // https://bugs.webkit.org/show_bug.cgi?id=276016
    void context
      .suspend()
      .catch((error) => {
        logger.warn("Interrupted emulator audio context suspend failed", {
          gameName,
          message: error instanceof Error ? error.message : String(error || ""),
        });
      })
      .then(resume);
    return;
  }
  void resume();
};

/** Resume the context the game already plays through. A different game's context is closed instead. */
const resumeActiveContext = (gameName: string): boolean => {
  const active = activeContexts.get(gameName);
  if (active && active.state !== "closed") {
    closePendingContext();
    noteUserAction(active, window);
    resumeContext(active, gameName);
    return true;
  }
  for (const [activeGameName, context] of activeContexts) {
    closeContext(context, activeGameName);
    activeContexts.delete(activeGameName);
  }
  return false;
};

/** Reuse the prepared context for this game, or when either side names no game. */
const reusePendingContext = (gameName: string | undefined): boolean => {
  if (!pendingContext) return false;
  const isForAnotherGame = !!gameName && !!pendingContext.gameName && pendingContext.gameName !== gameName;
  if (isForAnotherGame) return false;
  if (gameName) pendingContext.gameName = gameName;
  noteUserAction(pendingContext.context, window);
  resumeContext(pendingContext.context, pendingContext.gameName);
  return true;
};

const prepareEmulatorAudioContext = (gameName?: string): boolean => {
  if (typeof window === "undefined" || !isAppleMobileRuntime(window)) return false;
  configurePlaybackAudioSession(window.navigator);

  if ((gameName && resumeActiveContext(gameName)) || reusePendingContext(gameName)) return true;

  closePendingContext();
  const AudioContextClass = getAudioContextConstructor(window);
  if (!AudioContextClass) return false;

  try {
    // WebKit authorizes Web Audio for the AudioContext document. The parent MUST create it during the user action.
    // https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/webaudio/AudioContext.cpp
    const context = new AudioContextClass({ latencyHint: "interactive", sampleRate: EMULATOR_AUDIO_SAMPLE_RATE });
    pendingContext = { context, gameName };
    noteUserAction(context, window);
    resumeContext(context, gameName);
    logger.trace("Prepared parent-owned EmulatorJS audio context", {
      gameName,
      sampleRate: context.sampleRate,
      state: context.state,
    });
    return true;
  } catch (error) {
    logger.warn("Emulator audio context preparation failed", {
      gameName,
      message: error instanceof Error ? error.message : String(error || ""),
    });
    return false;
  }
};

/** True when the game can start by itself with sound. Otherwise the player MUST wait for a tap on its start button. */
const hasPreparedEmulatorAudioContext = (gameName: string): boolean => {
  if (!pendingContext || (pendingContext.gameName && pendingContext.gameName !== gameName)) return false;
  const { context } = pendingContext;
  return context.state === "running" || unlockedContexts.has(context);
};

/**
 * True when the browser lets a new player sound without a tap of its own. Only WebKit on iPhone and iPad wants one for
 * each audio context. Elsewhere, a tap anywhere on the page since it loaded is enough.
 */
const startsUntapped = (): boolean =>
  !isAppleMobileRuntime(window) && window.navigator.userActivation?.hasBeenActive === true;

const takePreparedEmulatorAudioContext = (gameName: string, options?: AudioContextOptions): AudioContext | null => {
  // A player asks more than once. EmulatorJS first makes a context only to read its sample rate, and a core can
  // restart its audio. A context made then, long after the tap, stays suspended on WebKit.
  const active = activeContexts.get(gameName);
  if (active && active.state !== "closed") {
    return !options?.sampleRate || active.sampleRate === options.sampleRate ? active : null;
  }
  if (!pendingContext || (pendingContext.gameName && pendingContext.gameName !== gameName)) return null;
  const { context } = pendingContext;
  if (options?.sampleRate && context.sampleRate !== options.sampleRate) {
    logger.warn("Prepared EmulatorJS audio context has an incompatible sample rate", {
      actualSampleRate: context.sampleRate,
      gameName,
      requestedSampleRate: options.sampleRate,
    });
    closePendingContext();
    return null;
  }

  pendingContext = null;
  activeContexts.set(gameName, context);
  // The last player of this game can have suspended it while hidden, and a restart needs no tap.
  resumeContext(context, gameName);
  logger.trace("EmulatorJS claimed the parent-owned audio context", {
    gameName,
    sampleRate: context.sampleRate,
  });
  return context;
};

/** Take the context back from a player being removed. The next player of that game can use it. */
const releaseEmulatorAudioContext = (gameName: string) => {
  const active = activeContexts.get(gameName);
  if (!active) return;
  activeContexts.delete(gameName);
  if (active.state === "closed") return;
  restoreLentAudioContextClose(active);
  // A newer pending context came from a later user action, so it wins.
  if (pendingContext) closeContext(active, gameName);
  else pendingContext = { context: active, gameName };
};

const disposeEmulatorAudioContext = (gameName: string) => {
  const active = activeContexts.get(gameName);
  if (active) {
    closeContext(active, gameName);
    activeContexts.delete(gameName);
  }
  if (pendingContext?.gameName === gameName) closePendingContext();
};

const disposeAllEmulatorAudioContexts = () => {
  closePendingContext();
  for (const [gameName, context] of activeContexts) closeContext(context, gameName);
  activeContexts = new Map();
};

const registerEmulatorStartRequestHandler = (handler: (gameName?: string) => boolean) => {
  startRequestHandler = handler;
  return () => {
    if (startRequestHandler === handler) startRequestHandler = null;
  };
};

const requestEmulatorStartFromUserAction = (gameName?: string): boolean => startRequestHandler?.(gameName) ?? false;

if (typeof window !== "undefined") {
  const audioWindow = window as EmulatorAudioWindow;
  audioWindow.__romWeaverEmulatorAudio = {
    hasPrepared: hasPreparedEmulatorAudioContext,
    prepare: prepareEmulatorAudioContext,
    resume: resumeContext,
    startsUntapped,
    takePrepared: takePreparedEmulatorAudioContext,
  };
  window.addEventListener("pagehide", disposeAllEmulatorAudioContexts, { once: true });
}

export {
  disposeAllEmulatorAudioContexts,
  disposeEmulatorAudioContext,
  prepareEmulatorAudioContext,
  registerEmulatorStartRequestHandler,
  releaseEmulatorAudioContext,
  requestEmulatorStartFromUserAction,
};
