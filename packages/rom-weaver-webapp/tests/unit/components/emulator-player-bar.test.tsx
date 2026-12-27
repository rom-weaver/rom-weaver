// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmulatorPlayerState } from "../../../src/public/react/components/emulator-player-controls.ts";
import { EmulatorPlayerBar } from "../../../src/public/react/emulator-player-bar.tsx";

const listEmulatorStateSlots = vi.hoisted(() => vi.fn());
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listEmulatorStateSlots,
}));

// happy-dom does not know `:modal`, by which a confirmation finds the dialog it opens in.
vi.mock("../../../src/presentation/react/overlay-portal.ts", () => ({
  getOverlayPortalTarget: () => document.querySelector("dialog[open]") ?? document.body,
}));

const startBar = (
  props: Partial<ComponentProps<typeof EmulatorPlayerBar>> = {},
  state: Partial<EmulatorPlayerState> = {},
) => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const sent: { command: string; focus?: boolean; value?: unknown }[] = [];
  const frameWindow = { postMessage: (message: { command: string }) => sent.push(message) };
  Object.defineProperty(frame, "contentWindow", { value: frameWindow });
  const frameRef = createRef<HTMLIFrameElement>();
  Object.defineProperty(frameRef, "current", { value: frame });
  const handlers = { onBeforeRestartPlayer: vi.fn(), onExitFullscreen: vi.fn(), onRestartPlayer: vi.fn() };
  render(
    <EmulatorPlayerBar
      fileName="game.sfc"
      frameRef={frameRef}
      fullscreen={false}
      saveId="game"
      storageEnabled={false}
      {...handlers}
      {...props}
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
      ...state,
    },
  });
  return { ...handlers, commands, frame, receive, sent };
};

const menu = {
  binding: null,
  cheats: [],
  controls: [{ canAutofire: true, id: 8, label: "A", players: [{ autofire: false, key: "z", pad: "" }] }],
  gamepads: [],
  sections: [],
  selectedGamepads: ["", "", "", ""],
};

const press = (role: string, name: string, detail = 1) => fireEvent.click(screen.getByRole(role, { name }), { detail });
const confirmation = () => document.querySelector<HTMLElement>(".confirm-card");

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  listEmulatorStateSlots.mockReset();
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
    fireEvent.click(screen.getByRole("tab", { name: "Controls" }));
    bar.receive({ kind: "menu-data", menu });
    fireEvent.click(screen.getByRole("button", { name: "Set: A" }));
    expect(bar.sent.at(-1)).toMatchObject({ command: "bind-start", value: { id: 8, player: 0 } });
    bar.receive({ kind: "menu-data", menu: { ...menu, binding: { id: 8, player: 0 } } });
    fireEvent.keyDown(window, { keyCode: 65 });
    expect(bar.sent.at(-1)).toMatchObject({ command: "bind-key", value: 65 });
  });

  it("gives the keyboard to the game after a pointer press, and back to the bar after a key press", () => {
    const bar = startBar();
    const opener = screen.getByRole("button", { name: "Menu" });
    opener.focus();
    fireEvent.click(opener);
    press("button", "Resume", 0);
    expect(document.activeElement).toBe(opener);
    expect(bar.sent.at(-1)).toMatchObject({ command: "menu-close", focus: false });
    fireEvent.click(opener);
    press("button", "Resume");
    expect(document.activeElement).toBe(bar.frame);
    expect(bar.sent.at(-1)).toMatchObject({ command: "menu-close", focus: true });
  });

  it("opens on the game's actions and moves between sections with the arrow keys", () => {
    startBar();
    press("button", "Menu");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Game",
      "Saves",
      "Settings",
      "Controls",
      "Cheats",
    ]);
    expect(screen.getByRole("tab", { name: "Game" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowUp" });
    expect(screen.getByRole("tab", { name: "Cheats" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Cheats" }));
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowDown" });
    expect(screen.getByRole("heading", { name: "Game" })).toBeTruthy();
    // The phone's dock opens the same sections.
    fireEvent.click(within(screen.getByRole("navigation", { name: "Menu" })).getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  });

  it("leaves out the save states of a core that has none", () => {
    startBar({}, { canSaveState: false });
    expect(screen.queryByRole("button", { name: "Saves" })).toBeNull();
    press("button", "Menu");
    expect(screen.queryByRole("tab", { name: "Saves" })).toBeNull();
  });

  it("closes on Escape", () => {
    const bar = startBar();
    press("button", "Menu");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bar.commands().at(-1)).toBe("menu-close");
  });

  it("closes when a phone's page is dragged off by its left edge", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const bar = startBar();
    press("button", "Menu");
    const edge = document.querySelector(".console-edge") as HTMLElement;
    const page = edge.closest(".dlg-frame") as HTMLElement;
    page.setPointerCapture = vi.fn();
    fireEvent.pointerDown(edge, { button: 0, clientX: 4, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(page, { clientX: 160, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(page, { clientX: 300, clientY: 200, pointerId: 1 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bar.commands().at(-1)).toBe("menu-close");
  });
});

describe("player menu game section", () => {
  it("restarts the game only after a confirmation", () => {
    const bar = startBar();
    press("button", "Menu");
    press("button", "Restart");
    expect(confirmation()?.textContent).toContain("Restart now?");
    fireEvent.click(within(confirmation() as HTMLElement).getByRole("button", { name: "Cancel" }));
    expect(confirmation()).toBeNull();
    expect(bar.commands()).not.toContain("restart");
    press("button", "Restart");
    fireEvent.click(within(confirmation() as HTMLElement).getByRole("button", { name: "Restart" }));
    expect(bar.commands().slice(-2)).toEqual(["restart", "menu-close"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives Escape to an open confirmation before the menu", () => {
    const bar = startBar();
    press("button", "Menu");
    press("button", "Restart");
    expect(confirmation()?.closest("dialog")).toBe(document.querySelector(".emulator-menu"));
    fireEvent.keyDown(confirmation() as HTMLElement, { key: "Escape" });
    expect(confirmation()).toBeNull();
    expect(screen.getByRole("dialog", { name: "Menu" })).toBeTruthy();
    expect(bar.commands()).not.toContain("menu-close");
  });

  it("confirms a rewind change too, because it starts the player again", () => {
    const bar = startBar({}, { rewind: true });
    press("button", "Menu");
    press("button", "Turn rewind off (restarts the game)");
    expect(bar.commands()).not.toContain("rewind-setting");
    fireEvent.click(within(confirmation() as HTMLElement).getByRole("button", { name: "Restart" }));
    expect(bar.onBeforeRestartPlayer).toHaveBeenCalledTimes(1);
    expect(bar.sent.at(-1)).toMatchObject({ command: "rewind-setting", value: false });
  });

  it("sends the other actions, and leaves fullscreen from the menu", () => {
    const bar = startBar({ fullscreen: true }, { disc: 1, discCount: 3 });
    press("button", "Menu");
    const actions = within(screen.getByRole("tabpanel"));
    fireEvent.click(actions.getByRole("button", { name: "Screenshot" }));
    fireEvent.click(actions.getByRole("button", { name: "Start recording" }));
    fireEvent.click(actions.getByRole("button", { name: "Store in-game save now" }));
    fireEvent.click(actions.getByRole("button", { name: "Disc 2 of 3, switch disc" }));
    fireEvent.click(actions.getByRole("checkbox", { name: "Mute" }));
    fireEvent.change(actions.getByRole("slider", { name: "Volume" }), { target: { value: "20" } });
    expect(bar.sent.slice(-6).map(({ command, value }) => [command, value])).toEqual([
      ["screenshot", undefined],
      ["record", true],
      ["store-save", undefined],
      ["disc", 2],
      ["mute", true],
      ["volume", 0.2],
    ]);
    fireEvent.click(actions.getByRole("button", { name: "Exit fullscreen" }));
    expect(bar.onExitFullscreen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("player menu save states", () => {
  it("lists nine slots, saves to any of them and loads a stored one", async () => {
    listEmulatorStateSlots.mockResolvedValue([{ savedAt: "2026-01-02T03:04:00Z", size: 10, slot: 2 }]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Saves");
    const load = (slot: number) => screen.getByRole<HTMLButtonElement>("button", { name: `Load: Slot ${slot}` });
    await waitFor(() => expect(load(2).disabled).toBe(false));
    expect(screen.getAllByRole("listitem")).toHaveLength(9);
    expect(load(1).disabled).toBe(true);
    press("button", "Save: Slot 9");
    expect(bar.sent.at(-1)).toMatchObject({ command: "save-state", value: 9 });
    fireEvent.click(load(2), { detail: 1 });
    expect(bar.sent.slice(-2)).toMatchObject([{ command: "load-state", value: 2 }, { command: "menu-close" }]);
  });

  it("says that save storage is off instead of offering the slots", () => {
    startBar();
    press("button", "Saves");
    expect(screen.getByRole("dialog").textContent).toContain("Save storage is off");
    expect(screen.queryByRole("button", { name: "Save: Slot 1" })).toBeNull();
  });

  it("keeps a failed save in view", async () => {
    listEmulatorStateSlots.mockResolvedValue([]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Saves");
    bar.receive({ kind: "state-failed" });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("could not be stored"));
  });
});

describe("player menu settings", () => {
  const setting = (label: string, choices: [string, string][], value: string, restart = false) => ({
    choices: choices.map(([choice, text]) => ({ label: text, value: choice })),
    id: `Core Options/${label}`,
    info: "",
    label,
    restart,
    value,
  });
  const openSettings = () => {
    const bar = startBar();
    press("button", "Menu");
    press("tab", "Settings");
    bar.receive({
      kind: "menu-data",
      menu: {
        ...menu,
        sections: [
          {
            settings: [
              setting(
                "Smoothing",
                [
                  ["1", "Enabled"],
                  ["0", "Disabled"],
                ],
                "1",
              ),
              setting(
                "Region",
                [
                  ["ntsc", "NTSC"],
                  ["pal", "PAL"],
                ],
                "ntsc",
                true,
              ),
            ],
            title: "Core Options",
          },
        ],
      },
    });
    return bar;
  };

  it("shows a setting that is on or off as a switch, and any other as a list", () => {
    const bar = openSettings();
    const smoothing = screen.getByRole<HTMLInputElement>("checkbox", { name: "Smoothing" });
    expect(smoothing.checked).toBe(true);
    fireEvent.click(smoothing);
    expect(bar.sent.at(-1)).toMatchObject({ command: "setting", value: { id: "Core Options/Smoothing", value: "0" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Region" }), { target: { value: "pal" } });
    expect(bar.sent.at(-1)).toMatchObject({ command: "setting", value: { id: "Core Options/Region", value: "pal" } });
  });

  it("offers the restart a setting needs, and keeps the offer while the menu moves on", () => {
    const bar = openSettings();
    fireEvent.click(screen.getByRole("checkbox", { name: "Smoothing" }));
    expect(screen.queryByRole("button", { name: "Restart to apply" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Region" }), { target: { value: "pal" } });
    press("tab", "Game");
    press("button", "Resume");
    press("button", "Menu");
    press("button", "Restart to apply");
    expect(bar.onBeforeRestartPlayer).toHaveBeenCalledTimes(1);
    expect(bar.onRestartPlayer).toHaveBeenCalledTimes(1);
  });
});

describe("player menu controls and cheats", () => {
  it("changes a binding for the chosen player", () => {
    const bar = startBar();
    press("button", "Menu");
    press("tab", "Controls");
    const players = Array.from({ length: 4 }, () => ({ autofire: false, key: "z", pad: "BUTTON_1" }));
    bar.receive({
      kind: "menu-data",
      menu: { ...menu, controls: [{ canAutofire: true, id: 8, label: "A", players }], gamepads: ["Pad_0"] },
    });
    press("button", "Player 3");
    const set = screen.getByRole("button", { name: "Set: A" });
    expect(document.getElementById(set.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "KeyboardZGamepadButton 1",
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Autofire: A" }));
    press("button", "Clear: A");
    fireEvent.change(screen.getByRole("combobox", { name: "Gamepad" }), { target: { value: "Pad_0" } });
    press("button", "Reset to defaults");
    press("button", "Clear all");
    expect(bar.sent.slice(-5).map(({ command, value }) => [command, value])).toEqual([
      ["autofire", { id: 8, player: 2, value: true }],
      ["bind-clear", { id: 8, player: 2 }],
      ["gamepad", { name: "Pad_0", player: 2 }],
      ["bind-reset", undefined],
      ["bind-clear-all", undefined],
    ]);
  });

  it("keeps the focus on a control while it waits, and cancels it there", () => {
    const bar = startBar();
    press("button", "Menu");
    press("tab", "Controls");
    bar.receive({ kind: "menu-data", menu });
    const set = screen.getByRole("button", { name: "Set: A" });
    set.focus();
    bar.receive({ kind: "menu-data", menu: { ...menu, binding: { id: 8, player: 0 } } });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel: A" }));
    press("button", "Cancel: A");
    expect(bar.commands().at(-1)).toBe("bind-cancel");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(bar.commands().at(-1)).toBe("bind-cancel");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("adds, switches and removes cheats", () => {
    const bar = startBar();
    press("button", "Menu");
    press("tab", "Cheats");
    bar.receive({
      kind: "menu-data",
      menu: {
        ...menu,
        cheats: [
          { code: "AAAA", enabled: false, name: "Built in", removable: false },
          { code: "BBBB", enabled: true, name: "Lives", removable: true },
        ],
      },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /Built in/ }));
    expect(bar.sent.at(-1)).toMatchObject({ command: "cheat-toggle", value: { index: 0, value: true } });
    expect(screen.queryByRole("button", { name: "Remove Built in" })).toBeNull();
    press("button", "Remove Lives");
    expect(bar.sent.at(-1)).toMatchObject({ command: "cheat-remove", value: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: " Speed " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Code" }), { target: { value: "CCCC" } });
    press("button", "Add cheat");
    expect(bar.sent.at(-1)).toMatchObject({ command: "cheat-add", value: { code: "CCCC", name: "Speed" } });
  });
});
