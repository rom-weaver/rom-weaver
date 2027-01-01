// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { askSaveSyncChoice, isSaveSyncEnabled, setSaveSyncEnabled } from "../../../src/lib/remote/save-sync-state.ts";
import { useRemoteLaunchSync } from "../../../src/public/react/remote-launch-sync.ts";
import { RemoteServerSettings } from "../../../src/public/react/remote-server-settings.tsx";
import { SaveSyncSettings } from "../../../src/public/react/save-sync-settings.tsx";
import { SaveSyncHost } from "../../../src/public/react/save-sync-host.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const syncAllRemoteSaves = vi.hoisted(() => vi.fn(async () => undefined));
const syncRemoteSavesOnLaunch = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../../src/storage/browser/remote-save-sync.ts", () => ({
  startRemoteSaveSync: vi.fn(),
  syncAllRemoteSaves,
  syncRemoteSavesOnLaunch,
}));

const show = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <SaveSyncSettings />
      <SaveSyncHost />
    </RomWeaverSettingsProvider>,
  );
const syncSwitch = () => screen.queryByRole("checkbox", { name: "Sync saves and emulator settings" });

beforeEach(() => {
  document.documentElement.dataset.alphaToolsEnabled = "true";
  saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/dav/", username: "me" }, "secret");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  delete document.documentElement.dataset.alphaToolsEnabled;
});

describe("Save sync in Saves & storage", () => {
  it("is offered only with alpha tools", () => {
    delete document.documentElement.dataset.alphaToolsEnabled;
    show();
    expect(syncSwitch()).toBeNull();
  });

  it("is offered only once a WebDAV server is set up", () => {
    saveRemoteServer({ kind: "s3", rootUrl: "https://bucket.example/", username: "" });
    show();
    expect(syncSwitch()).toBeNull();
  });

  it("is named from the server's own settings", () => {
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <RemoteServerSettings />
      </RomWeaverSettingsProvider>,
    );
    expect(screen.getByText(/open Saves & storage/)).toBeTruthy();
  });

  it("starts off, and syncs when turned on", async () => {
    show();
    const box = syncSwitch() as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => fireEvent.click(box));
    expect(isSaveSyncEnabled()).toBe(true);
    await vi.waitFor(() => expect(syncAllRemoteSaves).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Sync now" })).toBeTruthy();
  });
});

describe("Choosing between two copies", () => {
  it.each([
    ["Keep this device's", "device"],
    ["Use the server's", "server"],
    ["Not now", "later"],
  ])("answers %s", async (button, choice) => {
    show();
    let answer: Promise<string> | undefined;
    act(() => {
      answer = askSaveSyncChoice([
        { key: "a/save.srm", name: "Game.gb", part: "sram", saveId: "a", serverChangedAt: null },
      ]);
    });
    expect(await screen.findByText("In-game save: Game.gb")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: button }));
    await expect(answer).resolves.toBe(choice);
  });
});

describe("Launch sync", () => {
  const game = { core: "gb", entryId: "one", fileName: "Game.gb", saveId: "a".repeat(40) };

  it("holds each newly current game once, until its saves are in step", async () => {
    setSaveSyncEnabled(true);
    const { result, rerender } = renderHook((props) => useRemoteLaunchSync(props), { initialProps: game });
    expect(result.current.syncing).toBe(true);
    await vi.waitFor(() => expect(result.current.syncing).toBe(false));
    rerender({ ...game });
    expect(syncRemoteSavesOnLaunch).toHaveBeenCalledTimes(1);
    rerender({ ...game, entryId: "two" });
    expect(result.current.syncing).toBe(true);
    await vi.waitFor(() => expect(result.current.syncing).toBe(false));
  });

  it("does not repeat the sync of a load that made it", () => {
    setSaveSyncEnabled(true);
    const { result, rerender } = renderHook((props) => useRemoteLaunchSync(props), {
      initialProps: { ...game, entryId: undefined as string | undefined },
    });
    act(() => result.current.markSynced("one"));
    rerender(game);
    expect(result.current.syncing).toBe(false);
    expect(syncRemoteSavesOnLaunch).not.toHaveBeenCalled();
  });
});
