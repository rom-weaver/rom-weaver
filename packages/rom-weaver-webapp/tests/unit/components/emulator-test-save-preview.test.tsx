// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalizer } from "../../../src/presentation/localization/index.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { publishSaveSyncNotice } from "../../../src/lib/remote/save-sync-state.ts";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../../src/public/react/emulator-session-store.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  configureEmulatorSaveStorage,
  PSP_MEMORY_STICK_ID,
  registerEmulatorSaveBridge,
} from "../../../src/storage/browser/emulator-saves.ts";

vi.mock("../../../src/public/react/emulator-audio-context.ts", () => ({
  disposeEmulatorAudioContext: vi.fn(),
  prepareEmulatorAudioContext: vi.fn(() => true),
  registerEmulatorStartRequestHandler: vi.fn(() => () => undefined),
  releaseEmulatorAudioContext: vi.fn(),
  requestEmulatorStartFromUserAction: vi.fn(() => true),
}));

const loadRomMock = vi.hoisted(() => vi.fn());
const convertSaves = vi.hoisted(() => vi.fn());
vi.mock("../../../src/platform/browser/browser-save-convert-api.ts", () => ({ convertSaves }));
const planPack = vi.hoisted(() => vi.fn());
vi.mock("../../../src/platform/browser/browser-msu1-api.ts", () => ({ planBrowserMsu1Pack: planPack }));
const pending = vi.hoisted(() => ({ clear: vi.fn(), read: vi.fn() }));

vi.mock("../../../src/public/react/components/emulator-load-rom.ts", () => ({
  loadEmulatorRom: loadRomMock,
  releaseLoadedEmulatorRom: (loaded?: { release?: () => Promise<void> }) => void loaded?.release?.(),
}));

vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  clearPendingTestSave: pending.clear,
  readPendingTestSaves: pending.read,
}));

vi.mock("../../../src/public/react/components/emulator-document.ts", () => ({
  createEmulatorDocument: () => "<!doctype html><html><body></body></html>",
  createEmulatorGameIdentity: ({ checksum }: { checksum: string }) => ({
    checksum,
    gameId: 1,
    gameName: checksum,
    saveId: checksum,
  }),
}));

const SHA1 = "b".repeat(40);
const NativeURL = URL;

const withStorageOff = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{ emulatorSaveStorageEnabled: false }}>{children}</RomWeaverSettingsProvider>
);

const addCurrentGame = (core = "nes") =>
  addEntry({
    blob: new Blob(["rom"]),
    checksum: SHA1,
    core,
    fileName: `game.${core}`,
    id: "current",
    sizeBytes: 3,
    source: "local",
  });

/** Asks the save bridge for SRAM the way the player frame does after a restart. */
const requestSram = () => {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  const origin = "https://app.test";
  const host = {
    addEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) => listeners.add(listener),
    origin,
    removeEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) =>
      listeners.delete(listener),
  };
  const source = { postMessage: vi.fn() };
  const frame = {
    contentWindow: source,
    hasAttribute: () => false,
    isConnected: true,
    ownerDocument: { defaultView: host },
  } as unknown as HTMLIFrameElement;
  const unregister = registerEmulatorSaveBridge(frame, SHA1);
  for (const listener of listeners) {
    listener({
      data: { gameId: SHA1, kind: "request-load-sram", source: "rom-weaver-emulator" },
      origin,
      source,
    } as unknown as MessageEvent<unknown>);
  }
  unregister();
  return (source.postMessage.mock.calls[0]?.[0] as { data: Uint8Array | null } | undefined)?.data;
};

beforeEach(() => {
  class TestURL extends NativeURL {}
  Object.assign(TestURL, { createObjectURL: vi.fn().mockReturnValue("blob:created"), revokeObjectURL: vi.fn() });
  vi.stubGlobal("URL", TestURL);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  convertSaves.mockImplementation(async ({ files }: { files: File[] }) => ({ files, warnings: [] }));
  planPack.mockReturnValue(new Promise(() => undefined));
  pending.read.mockResolvedValue([]);
  pending.clear.mockResolvedValue(undefined);
  loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({ blob, checksum: SHA1, fileName }));
  configureEmulatorSaveStorage(false);
});

afterEach(() => {
  cleanup();
  while (getEmulatorSessionState().entries.length) disposeEntry(getEmulatorSessionState().entries[0].id);
  configureEmulatorSaveStorage(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EmulatorTestView save previews for the current ROM", () => {
  it("keeps a save dropped with the ROM that is already playing", async () => {
    addCurrentGame();
    const files = [new File(["rom"], "game.nes"), new File([new Uint8Array([4, 5])], "game.sav")];
    render(withStorageOff(<EmulatorTestView pageDrop={{ files, id: 1 }} />));

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1));
    expect(getEmulatorSessionState().entries[0]?.id).not.toBe("current");
    expect(requestSram()).toEqual(new Uint8Array([4, 5]));
  });

  it("keeps a Save editor hand-off for the ROM that is already playing", async () => {
    pending.read.mockResolvedValue([
      {
        bytes: new Uint8Array([7]),
        fileName: "game.sav",
        gameId: "game",
        platform: "snes",
        slot: "handoff",
        updatedAt: 1,
      },
    ]);
    loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
      blob,
      checksum: SHA1,
      fileName,
      platform: "snes",
    }));
    addCurrentGame();
    render(withStorageOff(<EmulatorTestView pageDrop={{ files: [new File(["rom"], "game.nes")], id: 1 }} />));

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1));
    expect(requestSram()).toEqual(new Uint8Array([7]));
  });

  it("gives a PSP player the memory stick however its game became current, and reports the stick's sync", async () => {
    const host = window as Window & { __romWeaverPspMemoryStick?: unknown };
    delete host.__romWeaverPspMemoryStick;
    addCurrentGame("psp");
    render(withStorageOff(<EmulatorTestView />));

    await waitFor(() => expect(host.__romWeaverPspMemoryStick).toBeDefined());
    act(() =>
      publishSaveSyncNotice({ kind: "conflict", messageId: "ui.saveSync.skipped", saveId: PSP_MEMORY_STICK_ID }),
    );
    expect(await screen.findByText(createLocalizer("en").message("ui.saveSync.skipped"))).toBeTruthy();
  });

  const pack = () => [new File(["MSU"], "music.msu"), new File(["PCM"], "music-1.pcm")];
  const current = () => getEmulatorSessionState().entries[0];

  it("puts a dropped save and MSU-1 pack on the current game in one restart", async () => {
    let finish: (value: { files: File[]; warnings: string[] }) => void = () => undefined;
    convertSaves.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    addCurrentGame("snes");
    const save = new File([new Uint8Array([4, 5])], "game.srm");
    const files = pack();
    render(withStorageOff(<EmulatorTestView pageDrop={{ files: [save, ...files], id: 1 }} />));

    await waitFor(() => expect(convertSaves).toHaveBeenCalled());
    expect(current()?.pendingMsu1Files).toBeUndefined();
    finish({ files: [save], warnings: [] });

    await waitFor(() => expect(current()?.savePreviewRevision).toBe(1));
    expect(current()?.pendingMsu1Files).toEqual(files);
    await waitFor(() => expect(planPack).toHaveBeenCalledTimes(1));
  });

  it("attaches a dropped MSU-1 pack when the save with it does not convert", async () => {
    convertSaves.mockRejectedValue(new Error("not a save"));
    addCurrentGame("snes");
    const files = pack();
    render(withStorageOff(<EmulatorTestView pageDrop={{ files: [new File(["x"], "game.srm"), ...files], id: 1 }} />));

    expect((await screen.findByRole("alert")).textContent).toContain("Could not load game.srm.");
    expect(current()?.pendingMsu1Files).toEqual(files);
    expect(current()?.savePreviewRevision).toBeUndefined();
  });
});
