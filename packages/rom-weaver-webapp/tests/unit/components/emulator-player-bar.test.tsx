// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmulatorPlayerBar } from "../../../src/public/react/emulator-player-bar.tsx";

const startBar = () => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const sent: { command: string; value?: unknown }[] = [];
  const frameWindow = { postMessage: (message: { command: string }) => sent.push(message) };
  Object.defineProperty(frame, "contentWindow", { value: frameWindow });
  const frameRef = createRef<HTMLIFrameElement>();
  Object.defineProperty(frameRef, "current", { value: frame });
  render(
    <EmulatorPlayerBar
      fileName="game.sfc"
      frameRef={frameRef}
      fullscreen={false}
      onBeforeRestartPlayer={vi.fn()}
      onExitFullscreen={vi.fn()}
      onRestartPlayer={vi.fn()}
      saveId="game"
      storageEnabled={false}
    />,
  );
  /** What the frame would post back. */
  const receive = (data: Record<string, unknown>) =>
    act(() => {
      const event = new MessageEvent("message", { data: { gameId: "game", source: "rom-weaver-emulator", ...data } });
      Object.defineProperty(event, "source", { value: frameWindow });
      window.dispatchEvent(event);
    });
  const commands = () => sent.map((message) => message.command);
  receive({
    kind: "player-state",
    state: {
      canSaveState: true,
      disc: 0,
      discCount: 1,
      fastForward: false,
      fastForwardRatio: "3.0",
      muted: false,
      paused: false,
      recording: false,
      rewind: false,
      volume: 0.5,
    },
  });
  return { commands, receive, sent };
};

const menu = {
  binding: null,
  cheats: [],
  controls: [{ canAutofire: true, id: 8, label: "A", players: [{ autofire: false, key: "z", pad: "" }] }],
  gamepads: [],
  sections: [],
  selectedGamepads: ["", "", "", ""],
};

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("player menu", () => {
  it("holds the game while it is open and lets it go on closing", () => {
    const bar = startBar();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(bar.commands()).toContain("menu-open");
    expect(screen.getByRole("dialog", { name: "Menu" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(bar.commands().at(-1)).toBe("menu-close");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("draws the frame's controls and passes a key on while one waits", () => {
    const bar = startBar();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Controls" }));
    bar.receive({ kind: "menu-data", menu });
    fireEvent.click(screen.getByRole("button", { name: "Set: A" }));
    expect(bar.sent.at(-1)).toMatchObject({ command: "bind-start", value: { id: 8, player: 0 } });
    bar.receive({ kind: "menu-data", menu: { ...menu, binding: { id: 8, player: 0 } } });
    fireEvent.keyDown(window, { keyCode: 65 });
    expect(bar.sent.at(-1)).toMatchObject({ command: "bind-key", value: 65 });
  });
});
