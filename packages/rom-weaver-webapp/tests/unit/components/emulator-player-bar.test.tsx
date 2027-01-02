// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmulatorPlayerState } from "../../../src/public/react/components/emulator-player-controls.ts";
import { changePadPreferences } from "../../../src/public/react/emulator-pad-preferences.ts";
import { EmulatorPlayerBar } from "../../../src/public/react/emulator-player-bar.tsx";
import { PlayerToastView, usePlayerToast } from "../../../src/public/react/emulator-player-toast.tsx";
import { usePlayerMenu } from "../../../src/public/react/use-player-menu.ts";
import {
  clearEmulatorSavePreview,
  readEmulatorSavePreview,
  setEmulatorSavePreview,
} from "../../../src/storage/browser/emulator-saves.ts";
import {
  readCoreOptionsCatalog,
  readEmulatorSettings,
  replaceEmulatorControls,
  setEmulatorAspectRatio,
  setEmulatorControlBinding,
  setEmulatorOption,
} from "../../../src/storage/browser/emulator-settings.ts";
import { EMULATOR_DEFAULT_CONTROLS } from "../../../src/storage/browser/emulator-settings-schema.ts";

const listEmulatorStateSlots = vi.hoisted(() => vi.fn());
const deleteEmulatorStateSlot = vi.hoisted(() => vi.fn(async () => undefined));
const saved = vi.hoisted(() => ({
  add: vi.fn(async () => undefined),
  flush: vi.fn(async () => undefined),
  list: vi.fn(async () => [] as unknown[]),
  remove: vi.fn(async () => undefined),
  replace: vi.fn(async () => ({})),
  saveSlot: vi.fn(async () => undefined),
  slotData: vi.fn(async () => undefined as unknown),
  stopState: vi.fn(async () => undefined as unknown),
  earlierPlace: vi.fn(async () => undefined as unknown),
  keepApart: vi.fn(async () => false),
  release: vi.fn(),
}));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  deleteEmulatorStateSlot,
  listEmulatorStateSlots,
  addEmulatorRecentSave: saved.add,
  deleteEmulatorRecentSave: saved.remove,
  flushEmulatorPlayerSave: saved.flush,
  listEmulatorRecentSaves: saved.list,
  readEmulatorSave: async () => ({ sram: new Uint8Array([1, 9]) }),
  readEmulatorStateSlotData: saved.slotData,
  readEmulatorEarlierPlace: saved.earlierPlace,
  readEmulatorStopState: saved.stopState,
  keepEmulatorPlaceApart: saved.keepApart,
  releaseEmulatorPlace: saved.release,
  replaceEmulatorSaveSram: saved.replace,
  saveEmulatorStateSlot: saved.saveSlot,
}));

// happy-dom does not know `:modal`, by which a confirmation finds the dialog it opens in.
vi.mock("../../../src/presentation/react/overlay-portal.ts", () => ({
  getOverlayPortalTarget: () => document.querySelector("dialog[open]") ?? document.body,
}));

type BarProps = ComponentProps<typeof EmulatorPlayerBar>;
type HostProps = Omit<BarProps, "game" | "menuState"> & { game: Omit<BarProps["game"], "showToast"> };

/** The bar with the menu and message state that the player holds for it. */
const BarHost = ({ game, ...props }: HostProps) => {
  const menuState = usePlayerMenu("player", game.saveId);
  const toast = usePlayerToast("game");
  return (
    <>
      <PlayerToastView onDone={toast.hideToast} toast={toast.toast} />
      <EmulatorPlayerBar {...props} game={{ ...game, showToast: toast.showToast }} menuState={menuState} />
    </>
  );
};

const startBar = (
  props: Partial<HostProps> = {},
  state: Partial<EmulatorPlayerState> = {},
  {
    core = "nes",
    heldPlace,
    started = true,
  }: { core?: string; heldPlace?: { data: Uint8Array }; started?: boolean } = {},
) => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const sent: { command: string; focus?: boolean; value?: unknown }[] = [];
  const frameWindow = { postMessage: (message: { command: string }) => sent.push(message) };
  Object.defineProperty(frame, "contentWindow", { value: frameWindow });
  const frameRef = createRef<HTMLIFrameElement>();
  Object.defineProperty(frameRef, "current", { value: frame });
  const handlers = {
    onBeforeRestartPlayer: vi.fn(),
    onRestartPlayer: vi.fn(),
    onResume: vi.fn(),
    onStop: vi.fn(),
    onToggleFullscreen: vi.fn(),
  };
  const game = {
    checksum: "a".repeat(40),
    core,
    fileName: "game.sfc",
    frameRef,
    heldPlace,
    launchedAspectRatio: "auto" as const,
    onCopySlot: vi.fn(),
    onImportSave: vi.fn(),
    onRestartWithSave: vi.fn(),
    resumeWith: vi.fn(),
    saveId: "game",
    stopKey: "game",
  };
  render(
    <BarHost
      canResume={false}
      frameRef={frameRef}
      fullscreen={false}
      game={game}
      shellRef={createRef<HTMLElement>()}
      stopped={false}
      storageEnabled={true}
      touch={false}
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
  const report = {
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
      stateDownload: false,
      volume: 0.5,
      ...state,
    },
  };
  if (started) receive(report);
  return { ...handlers, commands, frame, game, receive, sent };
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
/** The bar has buttons of the same name as some in the menu. */
const pressInMenu = (name: string) =>
  fireEvent.click(within(screen.getByRole("tabpanel")).getByRole("button", { name }), { detail: 1 });

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  listEmulatorStateSlots.mockReset();
  for (const mock of Object.values(saved)) mock.mockClear();
  saved.list.mockResolvedValue([]);
  saved.slotData.mockResolvedValue(undefined);
  saved.stopState.mockResolvedValue(undefined);
  localStorage.clear();
});

beforeEach(() => {
  listEmulatorStateSlots.mockResolvedValue([]);
});

const openMenu = () => screen.queryByRole("region", { name: "Menu" });

describe("player menu", () => {
  it("holds the game while it is open and lets it go on closing", () => {
    const bar = startBar();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(bar.commands()).toContain("menu-open");
    expect(openMenu()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(bar.commands().at(-1)).toBe("menu-close");
    expect(openMenu()).toBeNull();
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

  it("opens on Play and moves between sections with the arrow keys or the dropdown", () => {
    startBar();
    press("button", "Menu");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Play",
      "Save states",
      "In-game save",
      "Picture",
      "Capture",
      "Controls",
      "Cheats",
      "Core options",
    ]);
    expect(screen.getByRole("tab", { name: "Play" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowUp" });
    expect(screen.getByRole("tab", { name: "Core options" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Core options" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Menu section" }), { target: { value: "picture" } });
    expect(screen.getByRole("tabpanel", { name: "Picture" })).toBeTruthy();
  });

  it("leaves out the save states of a core that has none", () => {
    startBar({}, { canSaveState: false });
    expect(screen.queryByRole("button", { name: "Load a save state" })).toBeNull();
    press("button", "Menu");
    expect(screen.queryByRole("tab", { name: "Save states" })).toBeNull();
  });

  it("leaves out the speed controls of a core that has none", () => {
    startBar({}, { canChangeSpeed: false });
    expect(screen.queryByRole("button", { name: "Fast forward" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Slow motion" })).toBeNull();
    press("button", "Menu");
    expect(screen.queryByRole("switch", { name: "Rewind" })).toBeNull();
  });

  it("leaves out only rewind for a core that can't rewind", () => {
    startBar({}, { canRewind: false });
    expect(screen.queryByRole("button", { name: "Fast forward" })).not.toBeNull();
    press("button", "Menu");
    expect(screen.queryByRole("switch", { name: /^Rewind/ })).toBeNull();
  });

  it("closes on Escape, and on a second press of its button", () => {
    const bar = startBar();
    press("button", "Menu");
    fireEvent.keyDown(openMenu() as HTMLElement, { key: "Escape" });
    expect(openMenu()).toBeNull();
    expect(bar.commands().at(-1)).toBe("menu-close");
    press("button", "Menu");
    press("button", "Menu");
    expect(openMenu()).toBeNull();
  });
});

describe("player bar", () => {
  const pressed = () =>
    [...document.querySelectorAll<HTMLButtonElement>('.emulator-bar [aria-pressed="true"]')].map(
      (button) => button.dataset.barId,
    );

  it("highlights only the button that opened the menu, and none once it is closed", () => {
    startBar();
    expect(pressed()).toEqual([]);
    press("button", "Controls");
    expect(pressed()).toEqual(["controls"]);
    fireEvent.click(screen.getByRole("tab", { name: "Cheats" }));
    expect(pressed()).toEqual(["menu"]);
    press("button", "Resume");
    expect(pressed()).toEqual([]);
    press("button", "Load a save state");
    expect(pressed()).toEqual(["load"]);
  });

  it("restarts at once, and Undo puts the game back where it was", () => {
    const bar = startBar();
    const state = new Uint8Array([4]);
    (bar.frame.contentWindow as Window & Record<string, unknown>).__romWeaverTakeStopState = () => ({ data: state });
    press("button", "Restart");
    expect(bar.commands().at(-1)).toBe("restart");
    press("button", "Undo");
    expect(bar.sent.at(-1)).toMatchObject({ data: state, kind: "load-state" });
  });

  it("starts a stopped game again where Undo leads", () => {
    const bar = startBar();
    const state = new Uint8Array([4]);
    (bar.frame.contentWindow as Window & Record<string, unknown>).__romWeaverTakeStopState = () => ({ data: state });
    press("button", "Restart");
    // Stop takes the player's frame away.
    Object.defineProperty(bar.game.frameRef, "current", { value: null });
    press("button", "Undo");
    expect(bar.game.resumeWith).toHaveBeenCalledExactlyOnceWith(state);
  });

  it("saves to the free slot, and Undo takes that save away again", async () => {
    listEmulatorStateSlots.mockResolvedValue([{ savedAt: 1, size: 1, slot: 1 }]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Save state to slot 1");
    await waitFor(() => expect(bar.sent.at(-1)).toMatchObject({ command: "save-state", value: 2 }));
    act(() => {
      window.dispatchEvent(
        new CustomEvent("rom-weaver-emulator-states-changed", { detail: { gameId: "game", ok: true, slot: 2 } }),
      );
    });
    expect(screen.getByText("Saved to slot 2")).toBeTruthy();
    press("button", "Undo");
    await waitFor(() => expect(deleteEmulatorStateSlot).toHaveBeenCalledWith("game", 2));
  });

  const announceStored = (detail: { slot?: number }) =>
    act(() => {
      window.dispatchEvent(
        new CustomEvent("rom-weaver-emulator-states-changed", { detail: { gameId: "game", ok: true, ...detail } }),
      );
    });

  it.each([
    { kept: false, slot: 2 },
    { kept: true, slot: 3 },
  ])("after a hotkey save to slot $slot, keeps the Undo of a save to slot 2: $kept", async ({ kept, slot }) => {
    listEmulatorStateSlots.mockResolvedValue([{ savedAt: 1, size: 1, slot: 1 }]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Save state to slot 1");
    await waitFor(() => expect(bar.sent.at(-1)).toMatchObject({ command: "save-state", value: 2 }));
    announceStored({ slot: 2 });
    vi.useFakeTimers();
    try {
      announceStored({ slot });
      expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(Boolean(screen.queryByRole("button", { name: "Undo" }))).toBe(kept);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists the slots again when another player bar changed them", async () => {
    startBar({ storageEnabled: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save state to slot 1" })).toBeTruthy());
    listEmulatorStateSlots.mockResolvedValue([{ savedAt: 1, size: 1, slot: 1 }]);
    announceStored({});
    expect(await screen.findByRole("button", { name: "Save state to slot 2" })).toBeTruthy();
  });

  it("says nothing about the state that Stop keeps outside the slots", () => {
    startBar({ storageEnabled: true });
    act(() => {
      window.dispatchEvent(
        new CustomEvent("rom-weaver-emulator-states-changed", { detail: { gameId: "game", ok: true } }),
      );
    });
    expect(screen.queryByText(/Saved to slot/)).toBeNull();
  });

  it("opens the menu while stopped, with what needs a running game disabled", () => {
    const bar = startBar({ canResume: true, stopped: true });
    const enabled = [...document.querySelectorAll<HTMLButtonElement>(".emulator-bar button:not(:disabled)")];
    expect(enabled.map((button) => button.dataset.barId)).toEqual([
      "stop",
      "play",
      "load",
      "controls",
      "cheats",
      "menu",
      "full",
    ]);
    press("button", "Resume");
    expect(bar.onResume).toHaveBeenCalledOnce();
    press("button", "Menu");
    expect(screen.getByText("Start the game to use these.")).toBeTruthy();
    const panel = within(screen.getByRole("tabpanel"));
    expect((panel.getByRole("button", { name: "Restart" }) as HTMLButtonElement).disabled).toBe(true);
    expect((panel.getByRole("button", { name: "Enter" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

const setting = (name: string, label: string, choices: [string, string][], value: string, restart = false) => ({
  choices: choices.map(([choice, text]) => ({ label: text, value: choice })),
  id: `Core Options/${label}`,
  info: "",
  label,
  name,
  restart,
  value,
});

const ON_OFF: [string, string][] = [
  ["enabled", "Enabled"],
  ["disabled", "Disabled"],
];

const menuWith = (...settings: ReturnType<typeof setting>[]) => ({
  ...menu,
  sections: [{ settings, title: "Core Options" }],
});

const openTab = (tab: string) => {
  press("button", "Menu");
  press("tab", tab);
};

describe("player recording", () => {
  it("leaves out recording and its settings in a browser that cannot record", () => {
    const bar = startBar({}, { canRecord: false });
    expect(screen.queryByRole("button", { name: /record/i })).toBeNull();
    openTab("Capture");
    bar.receive({ kind: "menu-data", menu: menuWith(setting("screenRecordFPS", "Frame rate", ON_OFF, "enabled")) });
    const panel = () => within(screen.getByRole("tabpanel"));
    expect(panel().getByRole("button", { name: "Take" })).toBeTruthy();
    expect(panel().queryByRole("switch")).toBeNull();
    press("tab", "Core options");
    expect(panel().queryByRole("switch")).toBeNull();
  });
});

describe("player menu play section", () => {
  it("restarts at once from the menu, with Undo", () => {
    const bar = startBar();
    const state = new Uint8Array([4]);
    (bar.frame.contentWindow as Window & Record<string, unknown>).__romWeaverTakeStopState = () => ({ data: state });
    press("button", "Menu");
    pressInMenu("Restart");
    expect(bar.commands().slice(-2)).toEqual(["restart", "menu-close"]);
    expect(openMenu()).toBeNull();
    press("button", "Undo");
    expect(bar.sent.at(-1)).toMatchObject({ data: state, kind: "load-state" });
  });

  it("offers the restart that rewind needs, and takes the offer back with the switch", () => {
    const bar = startBar();
    press("button", "Menu");
    const rewind = screen.getByRole<HTMLInputElement>("switch", { name: /^Rewind/ });
    fireEvent.click(rewind);
    expect(bar.sent.at(-1)).toMatchObject({ command: "rewind-setting", value: true });
    expect(screen.getByRole("button", { name: "Restart to apply" })).toBeTruthy();
    fireEvent.click(rewind);
    expect(screen.queryByRole("button", { name: "Restart to apply" })).toBeNull();
  });

  it("runs the game for as long as the rewind button in the menu is held", () => {
    const bar = startBar({}, { rewind: true });
    press("button", "Menu");
    const hold = within(screen.getByRole("tabpanel")).getByRole("button", { name: "Rewind" });
    fireEvent.pointerDown(hold);
    fireEvent.pointerUp(hold);
    expect(bar.sent.slice(-4).map(({ command, value }) => [command, value])).toEqual([
      ["play", undefined],
      ["rewind", true],
      ["rewind", false],
      ["pause", undefined],
    ]);
  });

  it("sends the other actions, and leaves fullscreen from the menu", () => {
    const bar = startBar({ fullscreen: true });
    press("button", "Menu");
    const actions = within(screen.getByRole("tabpanel"));
    fireEvent.click(actions.getByRole("switch", { name: "Mute" }));
    fireEvent.change(actions.getByRole("slider", { name: "Volume" }), { target: { value: "20" } });
    expect(bar.sent.slice(-2).map(({ command, value }) => [command, value])).toEqual([
      ["mute", true],
      ["volume", 0.2],
    ]);
    press("tab", "Capture");
    press("button", "Take");
    fireEvent.click(screen.getByRole("switch", { name: /record/i }));
    expect(bar.sent.slice(-2).map(({ command, value }) => [command, value])).toEqual([
      ["screenshot", undefined],
      ["record", true],
    ]);
    press("tab", "Play");
    fireEvent.click(within(screen.getByRole("tabpanel")).getByRole("button", { name: "Exit" }));
    expect(bar.onToggleFullscreen).toHaveBeenCalledTimes(1);
    expect(openMenu()).toBeNull();
  });
});

describe("player menu settings", () => {
  const openSettings = () => {
    const bar = startBar();
    openTab("Core options");
    bar.receive({
      kind: "menu-data",
      menu: menuWith(
        setting("brand_new_setting", "Smoothing", ON_OFF, "enabled"),
        setting(
          "",
          "Region",
          [
            ["ntsc", "NTSC"],
            ["pal", "PAL"],
          ],
          "ntsc",
          true,
        ),
        setting("shader", "Shaders", [["off", "None"]], "off"),
      ),
    });
    return bar;
  };

  it("puts a setting it does not know under Core options, and a known one in its section", () => {
    openSettings();
    const panel = () => within(screen.getByRole("tabpanel"));
    expect(panel().getByRole("switch", { name: "Smoothing" })).toBeTruthy();
    expect(panel().getByRole("combobox", { name: "Region" })).toBeTruthy();
    expect(panel().queryByRole("combobox", { name: "Screen filter" })).toBeNull();
    press("tab", "Picture");
    expect(panel().getByRole("combobox", { name: "Screen filter" })).toBeTruthy();
    expect(panel().queryByRole("switch", { name: "Smoothing" })).toBeNull();
  });

  it("finds a setting of any section, by its name or EmulatorJS's", () => {
    openSettings();
    const search = screen.getByRole("searchbox", { name: "Find a setting" });
    const panel = () => within(screen.getByRole("tabpanel"));
    fireEvent.change(search, { target: { value: "shaders" } });
    expect(panel().getByRole("combobox", { name: "Screen filter" })).toBeTruthy();
    expect(panel().queryByRole("switch", { name: "Smoothing" })).toBeNull();
    fireEvent.change(search, { target: { value: "cheat" } });
    fireEvent.click(panel().getAllByRole("button", { name: "Open" })[0] as HTMLElement);
    expect(screen.getByRole("tab", { name: "Cheats" }).getAttribute("aria-selected")).toBe("true");
    expect((search as HTMLInputElement).value).toBe("");
    fireEvent.change(search, { target: { value: "nothing at all" } });
    expect(panel().getByText('Nothing matches "nothing at all". Try a shorter word.')).toBeTruthy();
  });

  it("shows a setting that is on or off as a switch, and any other as a list", () => {
    const bar = openSettings();
    const smoothing = screen.getByRole<HTMLInputElement>("switch", { name: "Smoothing" });
    expect(smoothing.checked).toBe(true);
    fireEvent.click(smoothing);
    expect(bar.sent.at(-1)).toMatchObject({
      command: "setting",
      value: { id: "Core Options/Smoothing", value: "disabled" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Region" }), { target: { value: "pal" } });
    expect(bar.sent.at(-1)).toMatchObject({ command: "setting", value: { id: "Core Options/Region", value: "pal" } });
  });

  it.each([
    {
      label: "Fast forward",
      name: "fastForward",
      off: ["disabled", "Deaktiviert"],
      on: ["enabled", "Aktiviert"],
      tab: "Play",
    },
    { label: "Show frame rate", name: "fps", off: ["hide", "verbergen"], on: ["show", "anzeigen"], tab: "Picture" },
    {
      label: "Menu button on touch screens",
      name: "menu-bar-button",
      off: ["hidden", "versteckt"],
      on: ["visible", "sichtbar"],
      tab: "Controls",
    },
  ])("shows $name as a switch whatever language its choices are in", ({ name, label, tab, on, off }) => {
    const bar = startBar({ storageEnabled: true });
    openTab(tab);
    const choices = [off, on] as [string, string][];
    bar.receive({ kind: "menu-data", menu: menuWith(setting(name, label, choices, off[0])) });
    fireEvent.click(screen.getByRole("switch", { name: label }));
    expect(bar.sent.at(-1)).toMatchObject({ command: "setting", value: { value: on[0] } });
  });

  it("puts the autofire interval and the port devices under Controls, with EmulatorJS's headings", () => {
    const bar = startBar({ storageEnabled: true });
    openTab("Controls");
    const speeds: [string, string][] = [
      ["100", "100ms"],
      ["200", "200ms"],
    ];
    const ports = {
      ...setting("controller-port-device-p1", "Port 1", speeds, "100"),
      id: "Controller Port Devices/Port 1",
    };
    bar.receive({
      kind: "menu-data",
      menu: {
        ...menu,
        sections: [
          { settings: [setting("autofireInterval", "Autofire Interval", speeds, "100")], title: "Input Options" },
          { settings: [ports], title: "Controller Port Devices" },
        ],
      },
    });
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByRole("heading", { name: "Input Options" })).toBeTruthy();
    expect(panel.getByRole("heading", { name: "Controller Port Devices" })).toBeTruthy();
    expect(panel.getByRole("combobox", { name: "Autofire Interval" })).toBeTruthy();
    expect(panel.getByRole("combobox", { name: "Port 1" })).toBeTruthy();
  });

  it("offers the restart a setting needs, and keeps the offer while the menu moves on", () => {
    const bar = openSettings();
    fireEvent.click(screen.getByRole("switch", { name: "Smoothing" }));
    expect(screen.queryByRole("button", { name: "Restart to apply" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Region" }), { target: { value: "pal" } });
    press("tab", "Play");
    press("button", "Resume");
    press("button", "Menu");
    press("button", "Restart to apply");
    expect(bar.onBeforeRestartPlayer).toHaveBeenCalledTimes(1);
    expect(bar.onRestartPlayer).toHaveBeenCalledTimes(1);
  });
});

describe("player menu save states", () => {
  const stored = { savedAt: Date.parse("2026-01-02T03:04:00Z"), size: 10, slot: 2 };
  const tile = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

  it("shows nine slots, saves to an empty one and loads a stored one", async () => {
    listEmulatorStateSlots.mockResolvedValue([stored]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Load a save state");
    await waitFor(() => expect(tile("Load slot 2")).toBeTruthy());
    expect(document.querySelectorAll(".emulator-tile")).toHaveLength(9);
    press("button", "Save to slot 9");
    await waitFor(() => expect(bar.sent.at(-1)).toMatchObject({ command: "save-state", value: 9 }));
    fireEvent.click(tile("Load slot 2"), { detail: 1 });
    expect(bar.sent.slice(-2)).toMatchObject([{ command: "load-state", value: 2 }, { command: "menu-close" }]);
    expect(screen.getByText("Loaded slot 2")).toBeTruthy();
  });

  it("outlines one next slot, which Save here next moves", async () => {
    listEmulatorStateSlots.mockResolvedValue([stored]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Load a save state");
    const marked = () => [...document.querySelectorAll(".emulator-tile.is-marked b")].map((name) => name.textContent);
    await waitFor(() => expect(tile("Load slot 2")).toBeTruthy());
    expect(marked()).toEqual(["Slot 1"]);
    fireEvent.click(screen.getByRole("button", { name: /^Slot 5/ }));
    press("button", "Save here next: Slot 5");
    expect(marked()).toEqual(["Slot 5"]);
    press("button", "Save state to slot 5");
    await waitFor(() => expect(bar.sent.at(-1)).toMatchObject({ command: "save-state", value: 5 }));
  });

  it("deletes a slot, and Undo puts it back", async () => {
    listEmulatorStateSlots.mockResolvedValue([stored]);
    saved.slotData.mockResolvedValue({ data: new Uint8Array([7]), savedAt: stored.savedAt });
    startBar({ storageEnabled: true });
    press("button", "Load a save state");
    await waitFor(() => expect(tile("Load slot 2")).toBeTruthy());
    fireEvent.click(document.querySelector("button.emulator-tile-name") as HTMLElement);
    press("button", "Delete: Slot 2");
    await waitFor(() => expect(deleteEmulatorStateSlot).toHaveBeenCalledWith("game", 2));
    press("button", "Undo");
    await waitFor(() =>
      expect(saved.saveSlot).toHaveBeenCalledWith(
        expect.objectContaining({ data: new Uint8Array([7]), savedAt: stored.savedAt, slot: 2 }),
      ),
    );
  });

  it("starts a stopped game with the slot that is picked", async () => {
    listEmulatorStateSlots.mockResolvedValue([stored]);
    saved.slotData.mockResolvedValue({ data: new Uint8Array([7]) });
    const bar = startBar({ stopped: true, storageEnabled: true });
    press("button", "Load a save state");
    await waitFor(() => expect(tile("Load slot 2")).toBeTruthy());
    expect(tile("Save to slot 9").disabled).toBe(true);
    press("button", "Load slot 2");
    await waitFor(() => expect(bar.game.resumeWith).toHaveBeenCalledWith(new Uint8Array([7])));
  });

  it("offers the place where the game was stopped", async () => {
    saved.stopState.mockResolvedValue({ data: new Uint8Array([3]), savedAt: stored.savedAt });
    const bar = startBar({ storageEnabled: true });
    press("button", "Load a save state");
    await waitFor(() => expect(screen.getByText("Auto save", { selector: "b" })).toBeTruthy());
    press("button", "Load");
    await waitFor(() =>
      expect(bar.sent.find((message) => (message as { kind?: string }).kind === "load-state")).toMatchObject({
        data: new Uint8Array([3]),
      }),
    );
  });

  it("names the last auto save, and the one from before a fresh start", async () => {
    saved.stopState.mockResolvedValue({ data: new Uint8Array([3]), isAuto: true, savedAt: stored.savedAt });
    saved.earlierPlace.mockResolvedValueOnce({ data: new Uint8Array([2]), savedAt: stored.savedAt });
    const bar = startBar({ stopped: true, storageEnabled: true });
    press("button", "Load a save state");
    await waitFor(() => expect(screen.getByText("Earlier auto save")).toBeTruthy());
    expect(screen.getByText("Auto save", { selector: "b" })).toBeTruthy();
    expect(screen.getAllByText(/^Saved /)).toHaveLength(2);
    fireEvent.click(document.querySelectorAll(".emulator-stop-row button")[1] as HTMLElement);
    await waitFor(() => expect(bar.game.resumeWith).toHaveBeenCalledWith(new Uint8Array([2])));
  });

  it("turns auto saves off and on, and sets their interval and what Stop does", () => {
    startBar({ storageEnabled: true });
    press("button", "Load a save state");
    const choices = () => readEmulatorSettings().global.player;
    const keep = screen.getByRole<HTMLInputElement>("switch", { name: /Auto save as you play/ });
    const interval = () => screen.queryByRole<HTMLSelectElement>("combobox", { name: /Auto save every/ });
    const onStop = screen.getByRole<HTMLSelectElement>("combobox", { name: /Auto save on Stop/ });
    expect([keep.checked, interval()?.value, onStop.value]).toEqual([true, "1", "yes"]);
    fireEvent.click(keep);
    expect(choices().autoSave).toBe(false);
    expect(interval()).toBeNull();
    fireEvent.click(keep);
    expect(choices().autoSave).toBeUndefined();
    fireEvent.change(interval() as HTMLSelectElement, { target: { value: "10" } });
    fireEvent.change(onStop, { target: { value: "ask" } });
    expect(choices()).toMatchObject({ autoSaveMinutes: 10, stopSave: "ask" });
  });

  it.each([
    ["was seen to work", true, 0],
    ["could not be checked", false, 1],
  ])("keeps the place of a Resume that %s only when its next auto save could lose it", (_case, isSure, releases) => {
    const bar = startBar({ storageEnabled: true });
    saved.release.mockClear();
    bar.receive({ isSure, kind: "resumed" });
    expect(saved.release).toHaveBeenCalledTimes(releases);
    expect(screen.getByText("Back where you stopped")).toBeTruthy();
  });

  it("offers no Undo after it loads a place older than the stored save", async () => {
    saved.stopState.mockResolvedValue({ data: new Uint8Array([3]), savedAt: stored.savedAt });
    saved.keepApart.mockResolvedValueOnce(true);
    saved.release.mockClear();
    const bar = startBar({ storageEnabled: true });
    (bar.frame.contentWindow as Window & Record<string, unknown>).__romWeaverTakeStopState = () => ({
      data: new Uint8Array([4]),
    });
    press("button", "Load a save state");
    await waitFor(() => expect(screen.getByText("Auto save", { selector: "b" })).toBeTruthy());
    press("button", "Load");
    await waitFor(() =>
      expect(bar.sent.some((message) => (message as { kind?: string }).kind === "load-state")).toBe(true),
    );
    expect(saved.keepApart).toHaveBeenCalled();
    // The game still leaves the stored place, so its next auto save keeps it.
    await waitFor(() => expect(saved.release).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("offers the place from the last Stop, not an older one that is still stored", async () => {
    saved.stopState.mockResolvedValue({ data: new Uint8Array([3]), savedAt: stored.savedAt });
    const bar = startBar({ stopped: true, storageEnabled: true }, {}, { heldPlace: { data: new Uint8Array([4]) } });
    press("button", "Load a save state");
    await waitFor(() => expect(saved.stopState).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Auto save", { selector: "b" })).toBeTruthy());
    fireEvent.click(document.querySelector(".emulator-stop-row button") as HTMLElement);
    await waitFor(() => expect(bar.game.resumeWith).toHaveBeenCalledWith(new Uint8Array([4])));
  });

  it("downloads a state instead of storing it when the setting asks for a file", () => {
    const bar = startBar({}, { stateDownload: true });
    press("button", "Save state to slot 1");
    expect(bar.commands().at(-1)).toBe("download-state");
    expect(listEmulatorStateSlots).toHaveBeenCalledTimes(1);
  });

  it("says that save storage is off instead of offering the slots", () => {
    startBar({ storageEnabled: false });
    press("button", "Load a save state");
    expect((openMenu() as HTMLElement).textContent).toContain("Save storage is off");
    expect(document.querySelectorAll(".emulator-tile")).toHaveLength(0);
  });

  it("says when a save could not be stored", async () => {
    listEmulatorStateSlots.mockResolvedValue([]);
    const bar = startBar({ storageEnabled: true });
    press("button", "Load a save state");
    bar.receive({ kind: "state-failed" });
    await waitFor(() => expect(screen.getByText(/could not be stored/)).toBeTruthy());
  });

  it.each([
    ["slot-loaded", true, "Loaded slot 2"],
    ["slot-empty", true, "Slot 2 is empty"],
    ["slot-chosen", true, "Slot 2"],
    ["slot-load-failed", true, "Slot 2 could not be loaded."],
    ["save-state", false, "Saved to slot 2"],
  ])("says what a state hotkey did: %s", async (kind, storageEnabled, text) => {
    const bar = startBar({ storageEnabled });
    bar.receive({ kind, slot: 2 });
    await waitFor(() => expect(screen.getByText(text)).toBeTruthy());
  });

  it("leaves a state that is being stored to the message that follows", () => {
    const bar = startBar({ storageEnabled: true });
    bar.receive({ kind: "save-state", slot: 2 });
    expect(screen.queryByText("Saved to slot 2")).toBeNull();
  });
});

describe("bar fit", () => {
  it("gives every shown button the widest width, and drops the least needed ones", () => {
    let barWidth = 0;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => barWidth);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.textContent === "Full" ? 66 : 26;
    });
    const shown = (width: number) => {
      barWidth = width;
      cleanup();
      startBar();
      return [...document.querySelectorAll<HTMLElement>("[data-bar-id]:not([data-overflow])")].map(
        (button) => button.dataset.barId,
      );
    };
    // A bar that is not laid out yet hides nothing.
    const all = shown(0);
    // Four narrow buttons fit 279px. The fourth is wide and makes each of them 70px.
    expect(shown(279)).toEqual(["stop", "play", "menu"]);
    expect(shown(280)).toEqual(["stop", "play", "menu", "full"]);
    // Each target is at least 44 pixels wide.
    expect(shown(131)).toHaveLength(2);
    expect(all.length).toBeGreaterThan(4);
    vi.restoreAllMocks();
  });
});

describe("player menu in-game saves", () => {
  const save = (key: string, bytes: number, inUse = false) => ({
    data: new Uint8Array([bytes, 9]),
    inUse,
    key,
    savedAt: Date.parse("2026-01-02T03:04:00Z"),
  });

  const openSaves = async (core = "nes") => {
    saved.list.mockResolvedValue([save("new", 1, true), save("old", 2)]);
    const bar = startBar({}, {}, { core });
    openTab("In-game save");
    if (core === "nes") await waitFor(() => expect(screen.getByText("In use")).toBeTruthy());
    return bar;
  };
  const tools = () => {
    const names = document.querySelectorAll<HTMLElement>("button.emulator-tile-name");
    fireEvent.click(names[1] as HTMLElement);
    return [...document.querySelectorAll<HTMLElement>(".emulator-tile-row button")];
  };

  it("restarts the game from an older save, and Undo goes back with the state from before", async () => {
    const bar = await openSaves();
    const state = new Uint8Array([4]);
    (bar.frame.contentWindow as Window & Record<string, unknown>).__romWeaverTakeStopState = () => ({ data: state });
    fireEvent.click(document.querySelectorAll(".emulator-tile-picture")[1] as HTMLElement);
    await waitFor(() => expect(bar.game.onRestartWithSave).toHaveBeenCalledTimes(1));
    expect(saved.replace).toHaveBeenLastCalledWith("game", new Uint8Array([2, 9]));
    expect(bar.game.resumeWith).toHaveBeenLastCalledWith(undefined, { restarts: true });
    expect(openMenu()).toBeNull();
    press("button", "Undo");
    await waitFor(() => expect(bar.game.onRestartWithSave).toHaveBeenCalledTimes(2));
    expect(saved.replace).toHaveBeenLastCalledWith("game", new Uint8Array([1, 9]));
    expect(bar.game.resumeWith).toHaveBeenLastCalledWith(state, { restarts: true });
  });

  it("deletes an older save, and Undo lists it again", async () => {
    await openSaves();
    const buttons = tools();
    expect(buttons.map((button) => button.textContent)).toEqual(["Export", "Delete"]);
    fireEvent.click(buttons[1] as HTMLElement);
    await waitFor(() => expect(saved.remove).toHaveBeenCalledWith("game", "old"));
    press("button", "Undo");
    expect(saved.add).toHaveBeenLastCalledWith(
      "game",
      { copied: undefined, data: new Uint8Array([2, 9]), savedAt: Date.parse("2026-01-02T03:04:00Z") },
      { emptied: undefined },
    );
  });

  it("keeps as many saves as picked, from then on", async () => {
    await openSaves();
    fireEvent.change(screen.getByRole("combobox", { name: /Saves to keep/ }), { target: { value: "3" } });
    expect(JSON.parse(localStorage.getItem("rom-weaver-emulator-settings") ?? "{}")).toMatchObject({
      global: { player: { savesKept: 3 } },
    });
    // The save in use is listed again. That drops the oldest over the new limit at once.
    expect(saved.add).toHaveBeenLastCalledWith("game", expect.objectContaining({ key: "new" }), { onlyInUse: true });
  });

  it("leaves an uploaded preview when a save is picked, and Undo returns to it", async () => {
    const upload = new Uint8Array([7, 7]);
    setEmulatorSavePreview("game", upload);
    const bar = await openSaves();
    fireEvent.click(document.querySelectorAll(".emulator-tile-picture")[1] as HTMLElement);
    await waitFor(() => expect(bar.game.onRestartWithSave).toHaveBeenCalledTimes(1));
    expect(readEmulatorSavePreview("game")).toBeUndefined();
    press("button", "Undo");
    await waitFor(() => expect(bar.game.onRestartWithSave).toHaveBeenCalledTimes(2));
    expect(readEmulatorSavePreview("game")).toEqual(upload);
    clearEmulatorSavePreview("game");
  });

  it("still lists the stored saves when the running game's save cannot be stored, and says why", async () => {
    saved.flush.mockRejectedValueOnce(new Error("The disk is full"));
    await openSaves();
    expect(screen.getByText("The disk is full")).toBeTruthy();
  });

  it("offers no stored save and no limit while save storage is off", async () => {
    saved.list.mockResolvedValue([save("new", 1, true), save("old", 2)]);
    const bar = startBar({ storageEnabled: false });
    openTab("In-game save");
    await act(async () => undefined);
    expect(screen.getByText(/Save storage is off/)).toBeTruthy();
    expect(document.querySelectorAll(".emulator-tile")).toHaveLength(0);
    expect(screen.queryByRole("combobox", { name: /Saves to keep/ })).toBeNull();
    expect(bar.game.onCopySlot).not.toHaveBeenCalled();
    expect(saved.replace).not.toHaveBeenCalled();
    expect(saved.add).not.toHaveBeenCalled();
  });

  it("says that a system with a shared card has no list", async () => {
    await openSaves("psp");
    expect(screen.getByText(/there is no list of earlier saves/)).toBeTruthy();
    expect(document.querySelectorAll(".emulator-tile")).toHaveLength(0);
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
    expect(openMenu() as HTMLElement).toBeTruthy();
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

describe("player settings bridge", () => {
  const checksum = "a".repeat(40);

  it("saves UI options globally and core options to the game by default", () => {
    const bar = startBar();
    press("button", "Menu");
    const scope = () => within(document.querySelector<HTMLElement>(".emulator-menu-scope") as HTMLElement);
    expect(scope().getByRole("button", { name: "All games" }).getAttribute("aria-pressed")).toBe("true");
    bar.receive({ change: { kind: "option", name: "fps", value: "hide" }, kind: "settings-changed" });
    expect(readEmulatorSettings().global.options.fps).toBe("hide");
    press("tab", "Core options");
    expect(scope().getByRole("button", { name: "This game" }).getAttribute("aria-pressed")).toBe("true");
    bar.receive({
      change: { kind: "option", name: "fceumm_ramstate", value: "fill $00" },
      kind: "settings-changed",
    });
    expect(readEmulatorSettings().games[checksum]?.options?.fceumm_ramstate).toBe("fill $00");
    press("tab", "Cheats");
    expect(scope().getByRole("button", { name: "This game" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("saves the PS2 save interval to the ps2 system from the default global scope", () => {
    const bar = startBar({}, {}, { core: "tabstationtoo" });
    press("button", "Menu");
    bar.receive({
      change: { kind: "option", name: "save-save-interval", value: "30" },
      kind: "settings-changed",
    });
    expect(readEmulatorSettings().systems.ps2?.options?.["save-save-interval"]).toBe("30");
    expect(readEmulatorSettings().global.options).not.toHaveProperty("save-save-interval");
  });

  it("uses the scope picker for system and game overrides", () => {
    const bar = startBar();
    press("button", "Menu");
    const scope = () => within(document.querySelector<HTMLElement>(".emulator-menu-scope") as HTMLElement);
    fireEvent.click(scope().getByRole("button", { name: "This game" }));
    bar.receive({ change: { kind: "option", name: "fps", value: "0" }, kind: "settings-changed" });
    expect(readEmulatorSettings().games[checksum]?.options?.fps).toBe("0");
    fireEvent.click(scope().getByRole("button", { name: "Nintendo Entertainment System" }));
    bar.receive({ change: { kind: "option", name: "shader", value: "bicubic" }, kind: "settings-changed" });
    expect(readEmulatorSettings().systems.nes?.options?.shader).toBe("bicubic");
    fireEvent.click(scope().getByRole("button", { name: "All games" }));
    bar.receive({ change: { kind: "option", name: "shader", value: "crt-geom.glslp" }, kind: "settings-changed" });
    expect(readEmulatorSettings().global.options.shader).toBe("crt-geom.glslp");
    expect(bar.sent.at(-1)).toMatchObject({
      command: "sync-settings",
      value: { options: { shader: "bicubic" } },
    });
  });

  it("adds an aspect ratio row to Picture that writes the selected scope and asks for a restart", () => {
    startBar();
    press("button", "Menu");
    press("tab", "Picture");
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "Aspect ratio" });
    expect(select.value).toBe("auto");
    fireEvent.change(select, { target: { value: "16:9" } });
    expect(readEmulatorSettings().global.aspectRatio).toBe("16:9");
    expect(screen.getByRole("button", { name: "Restart to apply" })).toBeTruthy();
    fireEvent.change(select, { target: { value: "auto" } });
    expect(screen.queryByRole("button", { name: "Restart to apply" })).toBeNull();
  });

  it("saves audio globally, preserving unmuted volume when dragged to zero, and cheats per game", () => {
    const bar = startBar();
    bar.receive({ change: { kind: "audio", muted: false, volume: 0.3 }, kind: "settings-changed" });
    expect(readEmulatorSettings().global).toMatchObject({ muted: false, volume: 0.3 });
    bar.receive({ change: { kind: "audio", muted: true, volume: 0 }, kind: "settings-changed" });
    expect(readEmulatorSettings().global).toMatchObject({ muted: true, volume: 0.3 });
    bar.receive({
      change: {
        cheats: [
          { checked: true, code: "AAAA", desc: "Lives" },
          { checked: false, code: "BBBB", desc: "Speed" },
        ],
        kind: "cheats",
      },
      kind: "settings-changed",
    });
    expect(readEmulatorSettings().games[checksum]?.cheats).toEqual([
      { checked: true, code: "AAAA", desc: "Lives" },
      { checked: false, code: "BBBB", desc: "Speed" },
    ]);
  });

  it("saves control edits and clears the scope before restoring inherited controls on reset", () => {
    const bar = startBar();
    bar.receive({
      change: {
        controls: { 0: { 8: { keyCode: 65 } } },
        kind: "controls",
        previousControls: EMULATOR_DEFAULT_CONTROLS,
      },
      kind: "settings-changed",
    });
    expect(readEmulatorSettings().global.controls).toEqual({ 0: { 8: { keyCode: 65 } } });
    expect(bar.commands()).not.toContain("bind-reset-to");
    bar.receive({
      change: { controls: {}, kind: "controls", reset: true },
      kind: "settings-changed",
    });
    expect(readEmulatorSettings().global.controls).toEqual({});
    const last = bar.sent.at(-1);
    expect(last).toMatchObject({ command: "bind-reset-to" });
    expect(last?.value).toEqual(EMULATOR_DEFAULT_CONTROLS);
  });

  it("saves only the changed binding and restores the running game's system binding when shadowed", () => {
    replaceEmulatorControls({ kind: "global" }, { 0: { 8: { keyCode: 75 }, 9: { keyCode: 76 } } });
    replaceEmulatorControls({ kind: "system", system: "nes" }, { 0: { 8: { keyCode: 81 }, 9: { keyCode: 82 } } });
    setEmulatorControlBinding(
      { kind: "global" },
      { binding: { gamepad: "BUTTON_2", keyCode: 88 }, buttonId: 0, player: 0 },
    );
    const bar = startBar();
    bar.receive({
      change: {
        controls: { 0: { 8: { keyCode: 81 }, 9: { keyCode: 83 } } },
        kind: "controls",
        previousControls: { 0: { 8: { keyCode: 81 }, 9: { keyCode: 82 } } },
      },
      kind: "settings-changed",
    });
    const store = readEmulatorSettings();
    expect(store.global.controls).toEqual({
      0: { 0: { gamepad: "BUTTON_2", keyCode: 88 }, 8: { keyCode: 75 }, 9: { keyCode: 83 } },
    });
    expect(store.systems.nes?.controls).toEqual({ 0: { 8: { keyCode: 81 }, 9: { keyCode: 82 } } });
    expect(bar.sent.at(-1)).toMatchObject({
      command: "bind-reset-to",
      value: { 0: { 8: { keyCode: 81 }, 9: { keyCode: 82 } } },
    });
  });

  it("keeps a system controls override when resetting the global controls of the running game", () => {
    replaceEmulatorControls({ kind: "global" }, { 0: { 8: { keyCode: 75 } } });
    replaceEmulatorControls({ kind: "system", system: "nes" }, { 0: { 8: { keyCode: 81 } } });
    const bar = startBar();
    bar.receive({
      change: { controls: {}, kind: "controls", reset: true },
      kind: "settings-changed",
    });
    const store = readEmulatorSettings();
    expect(store.global.controls).toEqual({});
    expect(store.systems.nes?.controls?.[0]?.[8]?.keyCode).toBe(81);
    expect(bar.sent.at(-1)).toMatchObject({
      command: "bind-reset-to",
      value: { 0: { 8: { keyCode: 81 } } },
    });
  });

  it("caches discovered core options from menu data", () => {
    const bar = startBar();
    bar.receive({
      kind: "menu-data",
      menu: {
        ...menu,
        sections: [
          {
            settings: [
              setting("fceumm_chip", "Chip", ON_OFF, "enabled"),
              setting("shader", "Screen filter", ON_OFF, "enabled"),
              setting("", "Unnamed", ON_OFF, "enabled"),
            ],
            title: "Core Options",
          },
        ],
      },
    });
    expect(readCoreOptionsCatalog().nes).toMatchObject({
      locale: expect.any(String),
      options: [
        {
          choices: [
            { label: "Enabled", value: "enabled" },
            { label: "Disabled", value: "disabled" },
          ],
          defaultValue: "enabled",
          key: "fceumm_chip",
          label: "Chip",
          restart: false,
        },
      ],
    });
  });

  it("asks for no restart when Rewind changes under a Nintendo 3DS game", () => {
    startBar({}, {}, { core: "3ds" });
    act(() => {
      setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: "enabled" });
    });
    press("button", "Menu");
    expect(screen.queryByRole("button", { name: "Restart to apply" })).toBeNull();
  });

  it("pushes live setting deltas from external changes and marks aspect or rewind restarts", () => {
    const bar = startBar();
    act(() => {
      setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom.glslp" });
    });
    expect(bar.sent.some((message) => message.command === "sync-settings")).toBe(true);
    const sync = bar.sent.filter((message) => message.command === "sync-settings").at(-1);
    expect(sync?.value).toEqual({ options: { shader: "crt-geom.glslp" } });
    press("button", "Menu");
    act(() => {
      setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: "enabled" });
    });
    expect(screen.getByRole("button", { name: "Restart to apply" })).toBeTruthy();
    act(() => {
      setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: "disabled" });
      setEmulatorAspectRatio({ kind: "global" }, "4:3");
    });
    expect(screen.getByRole("button", { name: "Restart to apply" })).toBeTruthy();
  });
});

describe("save states before the game has started", () => {
  const openStates = async () => {
    listEmulatorStateSlots.mockResolvedValue([{ slot: 2 }]);
    saved.slotData.mockResolvedValue({ data: new Uint8Array([8]) });
    const bar = startBar({}, {}, { started: false });
    bar.receive({ kind: "menu-request" });
    fireEvent.click(screen.getByRole("tab", { name: "Save states" }));
    await screen.findByRole("button", { name: "Load slot 2" });
    return bar;
  };

  it("takes no Save", async () => {
    await openStates();
    const panel = within(screen.getByRole("tabpanel"));
    expect((panel.getByRole("button", { name: "Save to slot 1" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("hands a picked slot to the game's start instead of saying it loaded", async () => {
    const bar = await openStates();
    press("button", "Load slot 2");
    await waitFor(() => expect(bar.game.resumeWith).toHaveBeenCalledWith(new Uint8Array([8])));
    expect(bar.commands()).not.toContain("load-state");
    expect(screen.queryByText(/Loaded/)).toBeNull();
  });
});

describe("Virtual Boy on-screen pad key labels", () => {
  it("maps EmulatorJS's Right D-Pad bindings onto Beetle VB's Right D-Pad", () => {
    changePadPreferences({ mode: "on" });
    const padHost = document.createElement("div");
    Object.defineProperty(padHost, "clientWidth", { value: 800 });
    Object.defineProperty(padHost, "clientHeight", { value: 480 });
    document.body.append(padHost);
    try {
      const bar = startBar({ padHost }, {}, { core: "vb" });
      bar.receive({
        kind: "menu-data",
        menu: {
          cheats: [],
          controls: [
            { canAutofire: false, id: 19, label: "RIGHT D-PAD UP", players: [{ autofire: false, key: "t", pad: "" }] },
            {
              canAutofire: false,
              id: 18,
              label: "RIGHT D-PAD DOWN",
              players: [{ autofire: false, key: "g", pad: "" }],
            },
            {
              canAutofire: false,
              id: 17,
              label: "RIGHT D-PAD LEFT",
              players: [{ autofire: false, key: "f", pad: "" }],
            },
            {
              canAutofire: false,
              id: 16,
              label: "RIGHT D-PAD RIGHT",
              players: [{ autofire: false, key: "h", pad: "" }],
            },
          ],
          gamepads: [],
          sections: [],
          selectedGamepads: [],
        },
      });
      const labels = [...padHost.querySelectorAll(".emulator-pad-dpad .emulator-pad-key")].map(
        (node) => node.textContent,
      );
      expect(labels).toContain("T G F H");
    } finally {
      padHost.remove();
      changePadPreferences({ mode: "auto" });
    }
  });
});

it("hands the keyboard back to the game after a click on the disc button", () => {
  const bar = startBar({}, { discCount: 2 }, { core: "psx" });
  press("button", "Disc 1 of 2, switch disc");
  expect(bar.sent.at(-1)).toMatchObject({ command: "disc", focus: true, value: 1 });
  press("button", "Disc 1 of 2, switch disc", 0);
  expect(bar.sent.at(-1)).toMatchObject({ command: "disc", focus: false });
});
