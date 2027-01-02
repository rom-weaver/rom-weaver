import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NETPLAY_SCRIPT, type NetplayFrame } from "../../src/public/react/components/emulator-netplay-script.ts";

const createSource = () => ({ gain: { connect: vi.fn(), disconnect: vi.fn() } });

/** Runs the script beside the parts of the player controls that it reads. */
const startFrame = ({ area = [10, 0, 1920, 1440], canCapture = true, context = undefined as unknown } = {}) => {
  const frames: (() => void)[] = [];
  const videoTrack = { stop: vi.fn() };
  const tracks: unknown[] = [videoTrack];
  const stream = { addTrack: (track: unknown) => tracks.push(track), getTracks: () => tracks };
  const drawImage = vi.fn();
  const canvas = {
    getContext: () => ({ drawImage }),
    height: 150,
    width: 300,
    ...(canCapture ? { captureStream: vi.fn(() => stream) } : {}),
  };
  const gameCanvas = {};
  const simulate = vi.fn();
  const emulator = {
    frontend: { canvas: gameCanvas },
    Module: context ? { AL: { currentCtx: context } } : undefined,
    paused: false,
  };
  const window: { __romWeaverHoldsPicture?: boolean; __romWeaverNetplay?: NetplayFrame } = {};
  runInNewContext(NETPLAY_SCRIPT, {
    console,
    document: { createElement: () => canvas },
    emulator,
    gameArea: () => area,
    requestAnimationFrame: (draw: () => void) => frames.push(draw),
    setTimeout: (next: () => void) => next(),
    simulate,
    window,
  });
  const netplay = window.__romWeaverNetplay;
  if (!netplay) throw new Error("The script left nothing on the window");
  return {
    canvas,
    drawImage,
    emulator,
    /** Draws one frame. Returns whether another one follows. */
    drawFrame: () => {
      frames.shift()?.();
      return frames.length > 0;
    },
    gameCanvas,
    netplay,
    simulate,
    stream,
    tracks,
    videoTrack,
    window,
  };
};

afterEach(() => vi.restoreAllMocks());

describe("netplay frame script", () => {
  it("sends the game alone, no taller than 720 lines", () => {
    const { canvas, drawFrame, drawImage, gameCanvas, netplay, stream } = startFrame();
    expect(netplay.start()).toBe(stream);
    expect(drawFrame()).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([960, 720]);
    expect(drawImage).toHaveBeenLastCalledWith(gameCanvas, 10, 0, 1920, 1440, 0, 0, 960, 720);
  });

  it("does not enlarge a small picture", () => {
    const { canvas, drawFrame, netplay } = startFrame({ area: [0, 0, 320, 240] });
    netplay.start();
    drawFrame();
    expect([canvas.width, canvas.height]).toEqual([320, 240]);
  });

  it("waits while the player has no size", () => {
    const { drawFrame, drawImage, netplay } = startFrame({ area: [0, 0, 0, 0] });
    netplay.start();
    expect(drawFrame()).toBe(true);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it("repeats the last picture of a paused game", () => {
    const { canvas, drawFrame, drawImage, emulator, netplay } = startFrame();
    netplay.start();
    drawFrame();
    emulator.paused = true;
    drawFrame();
    expect(drawImage).toHaveBeenLastCalledWith(canvas, 0, 0);
  });

  it("repeats the last picture while a Stop runs the game on", () => {
    const { canvas, drawFrame, drawImage, gameCanvas, netplay, window } = startFrame();
    netplay.start();
    drawFrame();
    window.__romWeaverHoldsPicture = true;
    drawFrame();
    expect(drawImage).toHaveBeenLastCalledWith(canvas, 0, 0);
    window.__romWeaverHoldsPicture = false;
    drawFrame();
    expect(drawImage).toHaveBeenLastCalledWith(gameCanvas, 10, 0, 1920, 1440, 0, 0, 960, 720);
  });

  it("presses as player two, and only while the game is shared", () => {
    const { netplay, simulate } = startFrame();
    netplay.input(8, 1);
    expect(simulate).not.toHaveBeenCalled();
    netplay.start();
    netplay.input(8, 1);
    expect(simulate).toHaveBeenCalledExactlyOnceWith(1, 8, 1);
    netplay.stop();
    netplay.input(8, 0);
    expect(simulate).toHaveBeenCalledOnce();
  });

  it("adds the game's sound, and takes it back at the end", () => {
    const sources = [createSource(), createSource()];
    const soundTrack = { stop: vi.fn() };
    const output = { stream: { getAudioTracks: () => [soundTrack] } };
    const { drawFrame, netplay, tracks, videoTrack } = startFrame({
      context: {
        audioCtx: { createMediaStreamDestination: () => output },
        sources: { 1: sources[0], 2: sources[1], 3: null },
      },
    });
    netplay.start();
    for (const { gain } of sources) expect(gain.connect).toHaveBeenCalledExactlyOnceWith(output);
    expect(tracks).toEqual([videoTrack, soundTrack]);

    netplay.stop();
    for (const { gain } of sources) expect(gain.disconnect).toHaveBeenCalledExactlyOnceWith(output);
    expect(videoTrack.stop).toHaveBeenCalledOnce();
    expect(soundTrack.stop).toHaveBeenCalledOnce();
    drawFrame();
    expect(drawFrame()).toBe(false);
  });

  it("shares a game whose sound cannot be read", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const createMediaStreamDestination = () => {
      throw new Error("closed");
    };
    const { netplay, stream } = startFrame({ context: { audioCtx: { createMediaStreamDestination } } });
    expect(netplay.start()).toBe(stream);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("gives nothing where the browser cannot capture a canvas", () => {
    expect(startFrame({ canCapture: false }).netplay.start()).toBeNull();
  });
});
