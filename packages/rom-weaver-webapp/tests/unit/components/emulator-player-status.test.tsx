// @vitest-environment happy-dom
/** What the Emulator page shows over a player that loads, waits for a tap, fails to start or crashes. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard } from "../../../src/lib/clipboard.ts";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

vi.mock("../../../src/lib/clipboard.ts", () => ({ copyToClipboard: vi.fn(async () => undefined) }));
const urls = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => {
    urls.count += 1;
    return `blob:game-${urls.count}`;
  },
  revokeEmulatorGameUrl: () => undefined,
}));
const saved = vi.hoisted(() => ({ sram: undefined as Uint8Array | undefined }));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  readEmulatorSave: async () => (saved.sram ? { sram: saved.sram } : undefined),
  readPendingTestSaves: async () => [],
}));

const SHA1 = "c".repeat(40);
const findFrame = async () => (await screen.findByTitle("EmulatorJS test for my-hack.nes")) as HTMLIFrameElement;
const button = (name: string) => screen.getByRole("button", { hidden: true, name });
const status = () => document.querySelector(".emulator-status");
const card = () => document.querySelector(".emulator-stopped-card");

/** Opens the page with a game, and speaks for the script in its player's frame. */
const openGame = async () => {
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
  await act(async () =>
    addEntry({
      blob: new Blob(["game"]),
      checksum: SHA1,
      core: "nes",
      fileName: "my-hack.nes",
      id: "my-hack",
      sizeBytes: 4,
      source: "local",
    }),
  );
  const frame = await findFrame();
  const tell = async (kind: string, details: Record<string, unknown> = {}) => {
    const source = (await findFrame()).contentWindow;
    const data = { ...details, gameId: SHA1, kind, source: "rom-weaver-emulator" };
    await act(async () => void window.dispatchEvent(new MessageEvent("message", { data, source })));
  };
  /** Ends every start that the page makes by itself. */
  const endEveryStart = async (kind: string, details: Record<string, unknown> = {}) => {
    for (let retry = 1; retry <= 2; retry += 1) {
      const ended = await findFrame();
      await tell(kind, details);
      await waitFor(async () => expect(await findFrame()).not.toBe(ended));
    }
    await tell(kind, details);
  };
  return { endEveryStart, frame, tell };
};

describe("the Emulator page over its player", () => {
  beforeEach(() => {
    saved.sram = undefined;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
  });
  afterEach(() => {
    cleanup();
    for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
    vi.restoreAllMocks();
  });

  it("shows the load with the app's own progress until the game runs", async () => {
    const { tell } = await openGame();
    await tell("player-progress", { step: "start" });
    expect(status()?.textContent).toContain("Starting the game");
    await tell("player-progress", { percent: 43, step: "download" });
    expect(status()?.textContent).toContain("Downloading the NES emulator");
    expect(status()?.textContent).toContain("43%");
    await tell("player-progress", { percent: 5, step: "unpack" });
    expect(status()?.textContent).toContain("Unpacking the NES emulator");
    await tell("player-running");
    expect(status()).toBeNull();
  });

  it("presses EmulatorJS's hidden start button from its own Play button", async () => {
    const { frame, tell } = await openGame();
    const start = frame.contentDocument?.createElement("div") as HTMLElement;
    start.className = "ejs_start_button";
    frame.contentDocument?.body.append(start);
    const pressed = vi.fn();
    start.addEventListener("click", pressed);
    await tell("player-waiting");
    fireEvent.click(status()?.querySelector("button") as HTMLButtonElement);
    expect(status()?.textContent).toBe("Play");
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("offers another ROM for a game that the core refused", async () => {
    const { tell } = await openGame();
    await tell("player-failed", { reason: "game", refused: true });
    expect(card()?.textContent).toContain("This game didn't start");
    expect(card()?.textContent).toContain("The NES emulator can't read my-hack.nes.");
    expect(screen.getByRole("alert").textContent).toContain("This game didn't start The NES emulator can't read");
    const browse = vi.spyOn(document.getElementById("emulator-test-file-input") as HTMLElement, "click");
    fireEvent.click(card()?.querySelector("button") as HTMLButtonElement);
    expect(browse).toHaveBeenCalledOnce();
  });

  it("keeps the progress up while a failed start is tried again", async () => {
    const { frame, tell } = await openGame();
    await tell("player-progress", { percent: 43, step: "download" });
    await tell("player-failed", { reason: "download" });
    expect(card()).toBeNull();
    expect(status()?.textContent).toContain("Starting the game");
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(async () => expect(await findFrame()).not.toBe(frame));
    await tell("player-running");
    expect(status()).toBeNull();
  });

  it("tries again once when two scripts report the same failure", async () => {
    const { frame, tell } = await openGame();
    const { contentWindow } = frame;
    await act(async () => {
      for (const kind of ["player-failed", "startup-failed"]) {
        const data = { gameId: SHA1, kind, source: "rom-weaver-emulator" };
        window.dispatchEvent(new MessageEvent("message", { data, source: contentWindow }));
      }
    });
    await waitFor(async () => expect((await findFrame()).dataset.startAttempt).toBe("1"));
    await tell("player-running");
    expect((await findFrame()).dataset.startAttempt).toBe("1");
  });

  it.each([
    ["player-failed", { reason: "game", refused: true }],
    ["core-error", { message: "The ROM format is not supported." }],
    ["player-crashed", {}],
  ])("does not try again after %s %j, whatever the dead player says next", async (kind, details) => {
    const { frame, tell } = await openGame();
    await tell(kind, details);
    const shown = card()?.textContent;
    expect(shown).toBeTruthy();
    await tell("startup-failed", { reason: "stalled" });
    expect(await findFrame()).toBe(frame);
    expect(card()?.textContent).toBe(shown);
  });

  it("takes its last word back when a start that took too long still ends well", async () => {
    const { endEveryStart, tell } = await openGame();
    await endEveryStart("startup-failed", { reason: "stalled" });
    expect(card()?.textContent).toContain("This game didn't start");
    // The card says it all.
    expect(document.querySelector(".emulator-toast-card")).toBeNull();
    await tell("player-running");
    expect(status()).toBeNull();
  });

  it.each([
    ["player-failed", { reason: "download" }, "The emulator didn't download", "Try again"],
    ["player-load-failed", {}, "The emulator could not be loaded.", "Try again"],
    ["player-failed", { reason: "start" }, "This game didn't start", "Try again"],
    ["player-crashed", {}, "The game stopped working", "Start again"],
  ])("starts a fresh player after %s %j", async (kind, details, title, action) => {
    const { endEveryStart, tell } = await openGame();
    if (kind === "player-crashed") await tell(kind, details);
    else await endEveryStart(kind, details);
    const frame = await findFrame();
    expect(card()?.textContent).toContain(title);
    // The first end is the cause, so what a dead player says later changes nothing.
    await tell("player-running");
    await act(async () => void fireEvent.click(button(action)));
    expect(card()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    const next = await findFrame();
    expect(next).not.toBe(frame);
    expect(frame.isConnected).toBe(false);
  });

  it("copies the reason of a failed start for a bug report", async () => {
    const { tell } = await openGame();
    await tell("core-error", { message: "The ROM format is not supported." });
    await act(async () => void fireEvent.click(button("Copy details")));
    expect(String(vi.mocked(copyToClipboard).mock.calls[0]?.[0])).toContain(
      "\n\nError: The emulator could not start this game. The ROM format is not supported.",
    );
  });

  it("gives the core's own reason when it has one", async () => {
    const { tell } = await openGame();
    await tell("core-error", { message: "The ROM format is not supported." });
    expect(card()?.textContent).toContain("The emulator could not start this game.");
    expect(card()?.textContent).toContain("The ROM format is not supported.");
  });

  it("says that the in-game save is kept only when there is one, and takes no more commands", async () => {
    const { tell } = await openGame();
    await tell("player-running");
    await tell("player-state", {
      state: { canSaveState: true, disc: 0, discCount: 1, fastForwardRatio: "3.0", paused: false, volume: 0.5 },
    });
    expect(button("Pause")).toHaveProperty("disabled", false);
    await tell("player-crashed");
    expect(card()?.textContent).not.toContain("in-game save");
    expect(button("Pause")).toHaveProperty("disabled", true);
    expect(button("Stop")).toHaveProperty("disabled", false);

    await act(async () => void fireEvent.click(button("Start again")));
    saved.sram = new Uint8Array([1, 2, 3, 4]);
    await tell("player-crashed");
    expect(await screen.findByText("Your last in-game save is kept.")).toBeTruthy();
  });
});
