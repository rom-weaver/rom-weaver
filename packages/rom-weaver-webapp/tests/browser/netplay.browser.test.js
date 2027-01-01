import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { expect, onTestFinished, test } from "vitest";
import { addEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
// Turns the alpha tools on, gives the player a size, and closes each game.
import "./emulator-core-controls.js";

// A real game goes to a second browser realm over a real WebRTC connection. Only the public relays are made up, so the
// test needs no internet.

const BOOT_TIMEOUT_MS = 45_000;
const CONNECT_TIMEOUT_MS = 30_000;
const RIGHT = 7;

/** A Nostr relay in the page: it confirms each event and passes it to everyone who asked for its topic. */
const startRelay = () => {
  const sockets = new Set();
  class RelaySocket {
    readyState = 0;
    subscriptions = new Map();

    constructor(url) {
      this.url = url;
      sockets.add(this);
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }

    reply(message) {
      setTimeout(() => this.onmessage?.({ data: JSON.stringify(message) }));
    }

    send(text) {
      const [type, value, filter] = JSON.parse(text);
      if (type === "REQ") {
        this.subscriptions.set(value, filter);
        this.reply(["EOSE", value]);
      }
      if (type === "CLOSE") this.subscriptions.delete(value);
      if (type !== "EVENT") return;
      this.reply(["OK", value.id, true, ""]);
      const topics = value.tags.filter(([name]) => name === "x").map(([, topic]) => topic);
      for (const socket of sockets) {
        if (socket.url !== this.url) continue;
        for (const [id, wanted] of socket.subscriptions) {
          if (topics.some((topic) => wanted["#x"].includes(topic))) socket.reply(["EVENT", id, value]);
        }
      }
    }

    close() {
      this.readyState = 3;
      sockets.delete(this);
    }
  }
  const BrowserSocket = window.WebSocket;
  // The test runner keeps its own connection to this computer.
  window.WebSocket = new Proxy(BrowserSocket, {
    construct: (target, [url, ...rest]) =>
      new URL(url).hostname === window.location.hostname ? new target(url, ...rest) : new RelaySocket(url),
  });
  onTestFinished(() => {
    window.WebSocket = BrowserSocket;
  });
};

/** The friend's half, in a frame of its own, because one realm cannot be in a room twice. */
const joinAsFriend = async (roomId) => {
  const sessionUrl = new URL("/src/public/react/netplay-session.ts", window.location.href).href;
  const frame = document.createElement("iframe");
  frame.srcdoc = `<video autoplay muted playsinline></video>
    <script>
      globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (load) => load() };
      globalThis.WebSocket = parent.WebSocket;
    </script>
    <script type="module">
      import { joinNetplay } from ${JSON.stringify(sessionUrl)};
      const friend = { statuses: [] };
      friend.session = joinNetplay({
        onGame: (stream, game) => {
          friend.game = game;
          friend.stream = stream;
          document.querySelector("video").srcObject = stream;
        },
        onStatus: (status) => friend.statuses.push(status),
        roomId: ${JSON.stringify(roomId)},
      });
      window.friend = friend;
    </script>`;
  document.body.append(frame);
  onTestFinished(() => frame.remove());
  await expect.poll(() => frame.contentWindow?.friend, { timeout: CONNECT_TIMEOUT_MS }).toBeTruthy();
  return { friend: frame.contentWindow.friend, video: frame.contentDocument.querySelector("video") };
};

/** How many different colors the friend sees. A blank picture has one. */
const countColors = (video) => {
  if (!video.videoWidth) return 0;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  context.drawImage(video, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return new Set(new Uint32Array(data.buffer)).size;
};

/** Temporary: says what the host's side holds when the friend sees nothing. */
const watchHost = () => {
  const frame = player();
  const errors = [];
  frame.addEventListener("error", (event) => errors.push(String(event.message)));
  let sent;
  const { prototype } = frame.HTMLCanvasElement;
  const capture = prototype.captureStream;
  prototype.captureStream = function (...rest) {
    sent = this;
    return capture.apply(this, rest);
  };
  const colors = (source, width, height) => {
    const copy = frame.document.createElement("canvas");
    copy.width = width;
    copy.height = height;
    const context = copy.getContext("2d");
    context.drawImage(source, 0, 0, width, height);
    return new Set(new Uint32Array(context.getImageData(0, 0, width, height).data.buffer)).size;
  };
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  return async (video) => {
    const { EJS_emulator: emulator } = frame;
    const canvas = emulator.frontend.canvas;
    const nextFrame = () => new Promise((resolve) => frame.requestAnimationFrame(() => resolve(colors(canvas, 320, 240))));
    const samples = [];
    for (let index = 0; index < 8; index += 1) {
      samples.push(await nextFrame());
      await pause(index < 4 ? 0 : 7);
    }
    const before = emulator.gameManager.getFrameNum();
    await pause(500);
    const gl = canvas.getContext("webgl2");
    return JSON.stringify({
      attributes: gl?.getContextAttributes(),
      canvas: [canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight],
      errors,
      frames: [before, emulator.gameManager.getFrameNum()],
      paused: emulator.paused,
      samples,
      aspect: emulator.gameManager.getVideoDimensions("aspect"),
      sent: sent && [sent.width, sent.height, colors(sent, sent.width, sent.height)],
      video: [video.videoWidth, video.videoHeight, video.currentTime, video.paused],
    });
  };
};

const player = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const button = (name) => screen.getByRole("button", { hidden: true, name });

test(
  "a friend sees the host's game and presses as player two",
  async () => {
    startRelay();
    const rom = await (await fetch("/hello-world.nes")).blob();
    addEntry({
      blob: rom,
      checksum: "2f".repeat(20),
      core: "nes",
      fileName: "hello.nes",
      id: "netplay",
      sizeBytes: rom.size,
      source: "local",
    });
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
    await expect.poll(() => player()?.__romWeaverGameStarted, { timeout: BOOT_TIMEOUT_MS }).toBe(true);
    await expect.poll(() => button("Menu").disabled, { timeout: 10_000 }).toBe(false);
    const describeHost = watchHost();
    fireEvent.click(button("Menu"));
    fireEvent.click(button("Invite"));
    const { value: invite } = await screen.findByRole("textbox", { hidden: true, name: "Invite link" });

    const { friend, video } = await joinAsFriend(new URL(invite).hash.replace("#netplay=", ""));
    await expect.poll(() => friend.statuses.at(-1), { timeout: CONNECT_TIMEOUT_MS }).toBe("connected");
    await screen.findByText("Your friend is connected as player 2.");
    expect(friend.game).toEqual({ core: "nes", wii: false });
    for (let tries = 0; tries < 20 && countColors(video) < 2; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (countColors(video) < 2) throw new Error(await describeHost(video));

    const pressed = [];
    const { functions } = player().EJS_emulator.gameManager;
    const simulateInput = functions.simulateInput;
    functions.simulateInput = (...input) => {
      pressed.push(input);
      return simulateInput(...input);
    };
    friend.session.hold(new Map([[RIGHT, 1]]));
    await expect.poll(() => pressed, { timeout: 10_000 }).toContainEqual([1, RIGHT, 1]);

    // A friend who closes the page cannot let go of a button first.
    friend.session.end();
    await screen.findByText("Your friend left. They can come back with the same link.", {}, { timeout: 10_000 });
    expect(pressed.at(-1)).toEqual([1, RIGHT, 0]);

    fireEvent.click(button("Stop sharing"));
    expect(screen.queryByRole("textbox", { hidden: true, name: "Invite link" })).toBeNull();
  },
  BOOT_TIMEOUT_MS + 4 * CONNECT_TIMEOUT_MS,
);
