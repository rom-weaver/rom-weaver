// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { askSaveSyncChoice, isSaveSyncEnabled } from "../../../src/lib/remote/save-sync-state.ts";
import { RemoteServerSettings } from "../../../src/public/react/remote-server-settings.tsx";
import { SaveSyncHost } from "../../../src/public/react/save-sync-host.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const syncAllRemoteSaves = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../../src/storage/browser/remote-save-sync.ts", () => ({
  startRemoteSaveSync: vi.fn(),
  syncAllRemoteSaves,
}));

const show = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <RemoteServerSettings />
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

describe("Save sync in Settings", () => {
  it("is offered only with alpha tools", () => {
    delete document.documentElement.dataset.alphaToolsEnabled;
    show();
    expect(syncSwitch()).toBeNull();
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
