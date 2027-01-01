// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disposeAllEmulatorAudioContexts,
  disposeEmulatorAudioContext,
  prepareEmulatorAudioContext,
  registerEmulatorStartRequestHandler,
  releaseEmulatorAudioContext,
  requestEmulatorStartFromUserAction,
} from "../../src/public/react/emulator-audio-context.ts";

type TestAudioBridge = {
  hasPrepared: (gameName: string) => boolean;
  prepare: (gameName: string) => boolean;
  resume: (context: AudioContext) => void;
  startsUntapped: () => boolean;
  takePrepared: (gameName: string, options?: AudioContextOptions) => AudioContext | null;
};

const contexts: FakeAudioContext[] = [];

class FakeAudioContext {
  readonly close = vi.fn(async () => {
    this.state = "closed";
  });
  readonly resume = vi.fn(async () => {
    this.state = "running";
  });
  readonly suspend = vi.fn(async () => {
    this.state = "suspended";
  });
  readonly sampleRate: number;
  state: AudioContextState = "suspended";

  constructor(options?: AudioContextOptions) {
    this.sampleRate = options?.sampleRate || 44_100;
    contexts.push(this);
  }
}

const bridge = () => (window as typeof window & { __romWeaverEmulatorAudio: TestAudioBridge }).__romWeaverEmulatorAudio;

beforeEach(() => {
  contexts.length = 0;
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone) AppleWebKit Safari");
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue("iPhone");
  vi.spyOn(window.navigator, "maxTouchPoints", "get").mockReturnValue(5);
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  disposeAllEmulatorAudioContexts();
  Reflect.deleteProperty(window.navigator, "audioSession");
  Reflect.deleteProperty(window.navigator, "userActivation");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("emulator audio context", () => {
  it("prepares a 48 kHz parent context for an iOS game", () => {
    expect(prepareEmulatorAudioContext("game-a")).toBe(true);

    expect(contexts).toHaveLength(1);
    expect(contexts[0].sampleRate).toBe(48_000);
    expect(contexts[0].resume).toHaveBeenCalledOnce();
    expect(bridge().hasPrepared("game-a")).toBe(true);
    expect(bridge().hasPrepared("game-b")).toBe(false);
  });

  it("uses the playback audio session so iOS silent mode does not mute the game", () => {
    const audioSession = { type: "ambient" };
    Object.defineProperty(window.navigator, "audioSession", { configurable: true, value: audioSession });

    expect(prepareEmulatorAudioContext("game-a")).toBe(true);

    expect(audioSession.type).toBe("playback");
  });

  it("lends the prepared context to EmulatorJS and closes it with the game", () => {
    prepareEmulatorAudioContext("game-a");

    const claimed = bridge().takePrepared("game-a", { sampleRate: 48_000 });

    expect(claimed).toBe(contexts[0]);
    expect(bridge().hasPrepared("game-a")).toBe(false);
    disposeEmulatorAudioContext("game-a");
    expect(contexts[0].close).toHaveBeenCalledOnce();
  });

  it("rejects a context with the wrong sample rate", () => {
    prepareEmulatorAudioContext("game-a");

    expect(bridge().takePrepared("game-a", { sampleRate: 44_100 })).toBeNull();
    expect(contexts[0].close).toHaveBeenCalledOnce();
  });

  it("suspends and resumes an interrupted context", async () => {
    prepareEmulatorAudioContext("game-a");
    bridge().takePrepared("game-a", { sampleRate: 48_000 });
    contexts[0].state = "interrupted";
    contexts[0].resume.mockClear();

    expect(prepareEmulatorAudioContext("game-a")).toBe(true);

    await vi.waitFor(() => {
      expect(contexts[0].suspend).toHaveBeenCalledOnce();
      expect(contexts[0].resume).toHaveBeenCalledOnce();
      expect(contexts[0].state).toBe("running");
    });
  });

  it("does not create a context outside Apple mobile WebKit", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 X11 Chrome Safari");
    vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Linux x86_64");
    vi.spyOn(window.navigator, "maxTouchPoints", "get").mockReturnValue(0);

    expect(prepareEmulatorAudioContext("game-a")).toBe(false);
    expect(contexts).toHaveLength(0);
  });

  it("waits for the start button when the context was made outside a user action", () => {
    const userActivation = { isActive: false };
    Object.defineProperty(window.navigator, "userActivation", { configurable: true, value: userActivation });
    vi.stubGlobal(
      "AudioContext",
      class extends FakeAudioContext {
        // WebKit leaves such a context suspended.
        override readonly resume = vi.fn(async () => undefined);
      },
    );

    expect(prepareEmulatorAudioContext("game-a")).toBe(true);
    expect(bridge().hasPrepared("game-a")).toBe(false);

    // The tap on the player's start button.
    userActivation.isActive = true;
    expect(bridge().prepare("game-a")).toBe(true);
    userActivation.isActive = false;

    expect(bridge().hasPrepared("game-a")).toBe(true);
    expect(contexts).toHaveLength(1);
    expect(bridge().takePrepared("game-a")).toBe(contexts[0]);
  });

  it("starts a game without a tap after any tap on the page, but not on an iPhone", () => {
    const userActivation = { hasBeenActive: false };
    Object.defineProperty(window.navigator, "userActivation", { configurable: true, value: userActivation });
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 16) Chrome/150");
    vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Linux armv81");
    expect(bridge().startsUntapped()).toBe(false);
    userActivation.hasBeenActive = true;
    expect(bridge().startsUntapped()).toBe(true);

    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone) AppleWebKit Safari");
    vi.spyOn(window.navigator, "platform", "get").mockReturnValue("iPhone");
    expect(bridge().startsUntapped()).toBe(false);
  });

  it("hands the audio to the next player of the same game", () => {
    prepareEmulatorAudioContext("game-a");
    bridge().takePrepared("game-a");

    releaseEmulatorAudioContext("game-a");

    expect(bridge().hasPrepared("game-a")).toBe(true);
    expect(bridge().takePrepared("game-a")).toBe(contexts[0]);
    expect(contexts[0].close).not.toHaveBeenCalled();
  });

  it("resumes audio that the last player suspended while hidden", () => {
    prepareEmulatorAudioContext("game-a");
    bridge().takePrepared("game-a");
    contexts[0].state = "suspended";
    contexts[0].resume.mockClear();

    // A restart from the Save editor replaces the player with no tap.
    releaseEmulatorAudioContext("game-a");
    bridge().takePrepared("game-a");

    expect(contexts[0].resume).toHaveBeenCalledOnce();
    expect(contexts[0].state).toBe("running");
  });

  it("closes the released audio when a newer context is waiting", () => {
    prepareEmulatorAudioContext("game-a");
    bridge().takePrepared("game-a");
    prepareEmulatorAudioContext();

    releaseEmulatorAudioContext("game-a");

    expect(contexts[0].close).toHaveBeenCalledOnce();
    expect(bridge().takePrepared("game-a")).toBe(contexts[1]);
  });

  it("gives the same context to each request from one player", () => {
    prepareEmulatorAudioContext("game-a");

    const probe = bridge().takePrepared("game-a");
    const core = bridge().takePrepared("game-a", { sampleRate: 48_000 });

    expect(core).toBe(probe);
    expect(bridge().takePrepared("game-a", { sampleRate: 44_100 })).toBeNull();
    expect(bridge().takePrepared("game-b")).toBeNull();
    expect(contexts).toHaveLength(1);
  });

  it("closes a borrowed context whose close the player replaced", () => {
    prepareEmulatorAudioContext("game-a");
    const lent = bridge().takePrepared("game-a") as AudioContext & { romWeaverClose?: () => Promise<void> };
    const romWeaverClose = vi.fn(async () => undefined);
    lent.romWeaverClose = romWeaverClose;

    disposeEmulatorAudioContext("game-a");

    expect(romWeaverClose).toHaveBeenCalledOnce();
    expect(contexts[0].close).not.toHaveBeenCalled();
  });

  it("drops a removed player's close before the next player takes the context", () => {
    prepareEmulatorAudioContext("game-a");
    const lent = bridge().takePrepared("game-a") as AudioContext & { romWeaverClose?: () => Promise<void> };
    const ownClose = vi.fn(async () => undefined);
    lent.romWeaverClose = ownClose;
    lent.close = () => Promise.resolve();

    releaseEmulatorAudioContext("game-a");

    expect(lent.romWeaverClose).toBeUndefined();
    // The player's replacement is gone, so this reaches the context's own close.
    void lent.close();
    expect(ownClose).toHaveBeenCalledOnce();
    expect(bridge().takePrepared("game-a")).toBe(lent);
    disposeEmulatorAudioContext("game-a");
    expect(ownClose).toHaveBeenCalledTimes(2);
  });

  it("routes a Test gesture to the mounted emulator", () => {
    const handler = vi.fn(() => true);
    const unregister = registerEmulatorStartRequestHandler(handler);

    expect(requestEmulatorStartFromUserAction("game-a")).toBe(true);
    expect(handler).toHaveBeenCalledWith("game-a");
    unregister();
    expect(requestEmulatorStartFromUserAction("game-a")).toBe(false);
  });
});
