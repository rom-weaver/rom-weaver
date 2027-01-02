/**
 * The frame half of netplay. The page calls `window.__romWeaverNetplay` itself, because a media stream cannot go
 * through a message. The script reads `emulator`, `simulate` and `gameArea` from the player controls around it.
 */

/** What the page finds on a running game's window. */
type NetplayFrame = {
  /** The game's picture and sound, or null when this browser cannot capture them. */
  start: () => MediaStream | null;
  stop: () => void;
  /** A press by player two. */
  input: (input: number, value: number) => void;
};

/** Larger pictures cost the host more than the friend can see. */
const MAX_PICTURE_HEIGHT = 720;
const FRAME_RATE = 60;

const NETPLAY_SCRIPT = `
        let netplay = null;
        const connectNetplaySound = (stream) => {
          const al = emulator.Module && emulator.Module.AL;
          const context = al && al.currentCtx;
          const audio = context && context.audioCtx;
          if (!audio) return () => {};
          const output = audio.createMediaStreamDestination();
          const gains = Object.values(context.sources || {}).map((source) => source && source.gain).filter(Boolean);
          for (const gain of gains) gain.connect(output);
          for (const track of output.stream.getAudioTracks()) stream.addTrack(track);
          return () => {
            for (const gain of gains) gain.disconnect(output);
          };
        };
        const drawNetplayFrame = (canvas, context) => {
          // A paused game may draw nothing. Its last picture is sent again, so a friend who joins now sees it.
          // A Stop can run the game on for some seconds, and the host sees a still picture then. So does the friend.
          if (emulator.paused || window.__romWeaverHoldsPicture) return context.drawImage(canvas, 0, 0);
          const [left, top, width, height] = gameArea();
          if (!(width > 0 && height > 0)) return;
          const scale = Math.min(1, ${MAX_PICTURE_HEIGHT} / height);
          const size = { height: Math.round(height * scale), width: Math.round(width * scale) };
          // Setting a size clears the canvas, even when it stays the same.
          if (canvas.width !== size.width) canvas.width = size.width;
          if (canvas.height !== size.height) canvas.height = size.height;
          context.drawImage(emulator.frontend.canvas, left, top, width, height, 0, 0, size.width, size.height);
        };
        const stopNetplay = () => {
          if (!netplay) return;
          const ending = netplay;
          netplay = null;
          ending.disconnectSound();
          for (const track of ending.stream.getTracks()) track.stop();
        };
        const startNetplay = () => {
          stopNetplay();
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d", { alpha: false });
          if (!context || typeof canvas.captureStream !== "function") return null;
          const session = { disconnectSound: () => {}, stream: canvas.captureStream(${FRAME_RATE}) };
          netplay = session;
          try {
            session.disconnectSound = connectNetplaySound(session.stream);
          } catch (error) {
            // A game without its sound can still be played.
            console.warn("Could not send the game's sound", error);
          }
          // The game's canvas is blank from the moment a frame is shown until the game draws again. Frame callbacks run
          // in the order they were asked for, and a timer runs after those of this frame. So each copy is asked for
          // after the game has asked for its own next frame, and comes right behind it.
          const draw = () => {
            if (netplay !== session) return;
            drawNetplayFrame(canvas, context);
            setTimeout(() => requestAnimationFrame(draw));
          };
          requestAnimationFrame(draw);
          return session.stream;
        };
        window.__romWeaverNetplay = {
          input: (index, value) => {
            if (netplay && simulate) simulate(1, index, value);
          },
          start: () => (emulator ? startNetplay() : null),
          stop: stopNetplay,
        };`;

export type { NetplayFrame };
export { NETPLAY_SCRIPT };
