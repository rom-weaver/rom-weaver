// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { NetplayInvite } from "../../../src/public/react/netplay-guest.tsx";
import { NetplayHostPanel } from "../../../src/public/react/netplay-host-panel.tsx";
import { hostNetplay, joinNetplay } from "../../../src/public/react/netplay-session.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { useNetplayHost } from "../../../src/public/react/use-netplay-host.ts";
import { createFakeNetwork } from "../netplay-fake-room.ts";

const rooms = vi.hoisted(() => ({ network: undefined as ReturnType<typeof createFakeNetwork> | undefined }));
vi.mock("trystero", () => ({ joinRoom: (...room: [never, never]) => rooms.network?.openRoom(...room) }));

const roomId = "a".repeat(22);
const stream = {} as MediaStream;
const play = vi.fn(async () => undefined);
const button = (name: string) => screen.getByRole("button", { name });
const reads = (text: string) => waitFor(() => expect(screen.getByRole("status").textContent).toBe(text));

const startHost = () => {
  const onInput = vi.fn();
  const onStatus = vi.fn();
  const { end } = hostNetplay({ game: { core: "snes", wii: false }, onInput, onStatus, roomId, stream });
  return { end, onInput, onStatus };
};
const openInvite = (touch = false) => {
  window.history.replaceState({}, "", `/rom-emulator#netplay=${roomId}`);
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <NetplayInvite active={true} touch={touch} />
    </RomWeaverSettingsProvider>,
  );
};

beforeEach(() => {
  rooms.network = createFakeNetwork();
  play.mockReset();
  play.mockResolvedValue(undefined);
  Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: play });
  // happy-dom accepts only its own streams here.
  Object.defineProperty(HTMLMediaElement.prototype, "srcObject", { configurable: true, value: null, writable: true });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLMediaElement.prototype, "play");
  Reflect.deleteProperty(HTMLMediaElement.prototype, "srcObject");
  window.history.replaceState({}, "", "/");
});

describe("a netplay friend", () => {
  it("connects to nobody before Join", async () => {
    openInvite();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(rooms.network?.members).toHaveLength(0);
    fireEvent.click(button("Join"));
    await waitFor(() => expect(rooms.network?.members).toHaveLength(1));
    await reads("Looking for your friend. Their game has to be open on their screen.");
  });

  it("sees the game and plays it with the keyboard", async () => {
    const { onInput } = startHost();
    openInvite();
    fireEvent.click(button("Join"));
    await reads("You are player 2.");
    const game = screen.getByRole("application", { name: "Your friend's game" });
    expect(game.querySelector("video")?.srcObject).toBe(stream);
    expect(document.activeElement).toBe(game);

    fireEvent.keyDown(game, { code: "KeyZ" });
    fireEvent.keyDown(game, { code: "KeyZ", repeat: true });
    fireEvent.keyUp(game, { code: "KeyZ" });
    // The browser's own shortcut, not a press.
    fireEvent.keyDown(game, { code: "KeyR", ctrlKey: true });
    await waitFor(() =>
      expect(onInput.mock.calls).toEqual([
        [8, 1],
        [8, 0],
      ]),
    );
    fireEvent.keyDown(game, { code: "ArrowUp" });
    fireEvent.blur(game);
    await waitFor(() =>
      expect(onInput.mock.calls.slice(2)).toEqual([
        [4, 1],
        [4, 0],
      ]),
    );
  });

  it("gets the on-screen pad of the host's system on a touch screen", async () => {
    startHost();
    openInvite(true);
    fireEvent.click(button("Join"));
    await reads("You are player 2.");
    expect(document.querySelector(".emulator-pad-host")?.childElementCount).toBeGreaterThan(0);
  });

  it("is asked to turn the sound on where the browser keeps it off", async () => {
    startHost();
    openInvite();
    play.mockRejectedValue(new Error("NotAllowedError"));
    fireEvent.click(button("Join"));
    await waitFor(() => expect(button("Turn on sound")).toBeTruthy());
    play.mockResolvedValue(undefined);
    fireEvent.click(button("Turn on sound"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Turn on sound" })).toBeNull());
  });

  it("finds the invite on the Emulator page and takes it out of the address", async () => {
    window.history.replaceState({}, "", `/rom-emulator?a=1#netplay=${roomId}`);
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    expect(screen.getByText("Your friend invites you to play")).toBeTruthy();
    // Settings takes over the address while it is open.
    window.history.pushState({}, "", "/rom-emulator?a=1#console-settings");
    fireEvent.popState(window);
    expect(screen.getByText("Your friend invites you to play")).toBeTruthy();
    window.history.replaceState({}, "", `/rom-emulator?a=1#netplay=${roomId}`);
    fireEvent.click(button("Not now"));
    expect(screen.queryByText("Your friend invites you to play")).toBeNull();
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/rom-emulator?a=1");
    await act(async () => undefined);
  });
});

describe("a netplay host", () => {
  const frame = { input: vi.fn(), start: vi.fn((): MediaStream | null => stream), stop: vi.fn() };
  const showToast = vi.fn();
  const frameRef = { current: { contentWindow: { __romWeaverNetplay: frame } } as unknown as HTMLIFrameElement };
  const Host = ({ isMounted = true, launchKey = "first" }: { isMounted?: boolean; launchKey?: string }) => {
    const { end, hosting, start } = useNetplayHost({
      core: "snes",
      frameRef,
      isMounted,
      launchKey,
      showToast,
      wii: false,
    });
    return hosting ? (
      <NetplayHostPanel hosting={hosting} onEnd={end} />
    ) : (
      <button onClick={start} type="button">
        Share
      </button>
    );
  };
  const page = (player: Parameters<typeof Host>[0] = {}) => (
    <RomWeaverSettingsProvider settings={{}}>
      <Host {...player} />
    </RomWeaverSettingsProvider>
  );

  beforeEach(() => {
    for (const mock of [frame.input, frame.stop, showToast]) mock.mockReset();
    frame.start.mockReset();
    frame.start.mockReturnValue(stream);
  });

  it("gives a link, lets the friend press, and closes the room", async () => {
    render(page());
    fireEvent.click(button("Share"));
    const link = screen.getByRole("textbox", { name: "Invite link" }) as HTMLInputElement;
    expect(new URL(link.value).hash).toMatch(/^#netplay=[\w-]{22}$/);
    await waitFor(() => expect(rooms.network?.members).toHaveLength(1));

    const friend = joinNetplay({ onGame: vi.fn(), onStatus: vi.fn(), roomId });
    await reads("Your friend is connected as player 2.");
    expect(showToast).toHaveBeenLastCalledWith("Your friend joined");
    expect(screen.queryByRole("textbox", { name: "Invite link" })).toBeNull();
    friend.hold(new Map([[8, 1]]));
    await waitFor(() => expect(frame.input).toHaveBeenLastCalledWith(8, 1));

    friend.end();
    await reads("Your friend left. They can come back with the same link.");
    expect(frame.input).toHaveBeenLastCalledWith(8, 0);

    fireEvent.click(button("Stop sharing"));
    expect(frame.stop).toHaveBeenCalledOnce();
    await waitFor(() => expect(rooms.network?.members).toHaveLength(0));
  });

  it.each([
    ["restarts", { launchKey: "second" }],
    ["stops", { isMounted: false }],
  ])("closes the room of a game that %s", async (_name, player) => {
    const view = render(page());
    fireEvent.click(button("Share"));
    await waitFor(() => expect(rooms.network?.members).toHaveLength(1));
    view.rerender(page(player));
    expect(frame.stop).toHaveBeenCalledOnce();
    expect(button("Share")).toBeTruthy();
    await waitFor(() => expect(rooms.network?.members).toHaveLength(0));
  });

  it("says so when the browser cannot share the game", () => {
    frame.start.mockReturnValue(null);
    render(page());
    fireEvent.click(button("Share"));
    expect(showToast).toHaveBeenCalledExactlyOnceWith("This browser could not share the game.");
    expect(button("Share")).toBeTruthy();
  });
});
