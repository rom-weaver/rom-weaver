// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type { KeptRomPlayback } from "../../../src/storage/browser/kept-roms.ts";
import { createKeptRomQuotaError } from "../kept-rom-quota-fixture.ts";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { getWorkbenchActivity } from "../../../src/lib/activity-store.ts";
import { RomWeaverError } from "../../../src/lib/errors.ts";
import type { WorkflowProgress } from "../../../src/platform/browser/browser-api.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import {
  addEntry,
  disposeEntry,
  getEmulatorSessionState,
  releaseLargeEntries,
  restartCurrentGameWithSave,
} from "../../../src/public/react/emulator-session-store.ts";
import type { EmulatorSessionEntry } from "../../../src/public/react/emulator-session-store.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { navigatorWith } from "../navigator-test-utils.ts";

const emulatorAudioMocks = vi.hoisted(() => ({
  disposeEmulatorAudioContext: vi.fn(),
  prepareEmulatorAudioContext: vi.fn(() => true),
  registerEmulatorStartRequestHandler: vi.fn(() => () => undefined),
  releaseEmulatorAudioContext: vi.fn(),
  requestEmulatorStartFromUserAction: vi.fn(() => true),
}));

vi.mock("../../../src/public/react/emulator-audio-context.ts", () => emulatorAudioMocks);

const loadRomMock = vi.hoisted(() => vi.fn());
const pendingSaveMocks = vi.hoisted(() => ({
  clearPendingTestSave: vi.fn(),
  loadDroppedSram: vi.fn(),
  readPendingTestSave: vi.fn(),
  stagePendingTestSave: vi.fn(),
}));

const convertSavesMock = vi.hoisted(() => vi.fn());
vi.mock("../../../src/platform/browser/browser-save-convert-api.ts", () => ({ convertSaves: convertSavesMock }));

vi.mock("../../../src/public/react/components/emulator-load-rom.ts", () => ({
  loadEmulatorRom: loadRomMock,
  releaseLoadedEmulatorRom: (loaded?: { release?: () => Promise<void> }) => void loaded?.release?.(),
}));

const copyOfferMocks = vi.hoisted(() => ({ copy: vi.fn(), find: vi.fn(async (): Promise<unknown[]> => []) }));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  clearPendingTestSave: pendingSaveMocks.clearPendingTestSave,
  copyEmulatorSaveSram: copyOfferMocks.copy,
  findSavesOfOtherVersions: copyOfferMocks.find,
  loadDroppedSram: pendingSaveMocks.loadDroppedSram,
  readPendingTestSaves: async () => {
    const held = await pendingSaveMocks.readPendingTestSave();
    return held ? [held] : [];
  },
  stagePendingTestSave: pendingSaveMocks.stagePendingTestSave,
}));

vi.mock("../../../src/public/react/components/emulator-document.ts", () => ({
  createEmulatorDocument: (
    _dataUrl: string,
    _gameUrl: string,
    _gameName: string,
    _core: string,
    options?: { biosUrl?: string; systemZipUrl?: string; wii?: boolean },
  ) =>
    `<!doctype html><html><body>${options?.biosUrl ? `EJS_biosUrl = ${JSON.stringify(options.biosUrl)}` : ""}${options?.systemZipUrl ? `EJS_systemZip = ${JSON.stringify(options.systemZipUrl)}` : ""}${options?.wii ? "EJS_wii" : ""}</body></html>`,
  createEmulatorGameIdentity: ({ checksum, core }: { checksum: string; core?: string }) => ({
    checksum,
    gameId: 1,
    gameName: checksum,
    saveId: core === "tabstationtoo" ? "ps2-memory-card" : checksum,
  }),
}));

vi.mock("../../../src/public/react/use-emulator-game-lookup.ts", () => ({
  useEmulatorGameLookup: () => ({ pending: false }),
}));

const keptRomMocks = vi.hoisted(() => ({
  keepTestRom: vi.fn(async () => undefined),
  listKeptRoms: vi.fn(async (): Promise<import("../../../src/storage/browser/kept-roms.ts").KeptRom[]> => []),
  readKeptRom: vi.fn(),
  deleteKeptRom: vi.fn(),
}));
vi.mock("../../../src/storage/browser/kept-roms.ts", () => keptRomMocks);

const localFolderSupportMock = vi.hoisted(() => ({ isLocalFolderSupported: vi.fn(() => false) }));
vi.mock("../../../src/storage/browser/local-folder-support.ts", () => localFolderSupportMock);

const localFolderStoreMock = vi.hoisted(() => ({
  clearLocalFolderSavesHandle: vi.fn(),
  forgetLocalFolderMount: vi.fn(),
  isSameDirectoryHandle: vi.fn(),
  LOCAL_FOLDER_CHANGED_EVENT: "rom-weaver-local-folder-changed",
  pickLocalRomsDirectory: vi.fn(),
  pickLocalSavesDirectory: vi.fn(),
  readLocalFolderMountStatus: vi.fn(),
  reconnectLocalFolder: vi.fn(),
  reconnectLocalSavesFolder: vi.fn(),
  setLocalFolderSavesSyncEnabled: vi.fn(),
}));
vi.mock("../../../src/storage/browser/local-folder-store.ts", () => localFolderStoreMock);

const localFolderIndexMock = vi.hoisted(() => ({
  indexLocalFolderRoms: vi.fn(),
  MAX_LOCAL_FOLDER_DEPTH: 6,
  MAX_LOCAL_FOLDER_FILES: 10_000,
  searchLocalFolderEntries: vi.fn((entries: unknown[]) => [...entries]),
}));
vi.mock("../../../src/storage/browser/local-folder-index.ts", () => localFolderIndexMock);

const localFolderSaveSyncMock = vi.hoisted(() => ({
  clearLocalFolderSyncNotice: vi.fn(),
  reconcileLocalFolderSavesOnLaunch: vi.fn(),
  readLocalFolderSyncNotice: vi.fn(() => null),
  subscribeLocalFolderSyncNotice: vi.fn(() => () => undefined),
  syncAllMappedLocalFolderSaves: vi.fn(),
}));
vi.mock("../../../src/storage/browser/local-folder-save-sync.ts", () => localFolderSaveSyncMock);

const NativeURL = URL;
const fdsDisk = new Blob(["\x01*NINTENDO-HVC*"]);

const withSettings = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);

const entry = (overrides: Partial<EmulatorSessionEntry> = {}): EmulatorSessionEntry => ({
  blob: new Blob(["game"]),
  checksum: "a".repeat(40),
  core: "nes",
  fileName: "game.nes",
  id: "game",
  sizeBytes: 3,
  source: "local",
  ...overrides,
});

const stubObjectUrls = () => {
  const createObjectUrl = vi.fn().mockReturnValue("blob:created");
  const revokeObjectUrl = vi.fn();
  class TestURL extends NativeURL {}
  Object.assign(TestURL, { createObjectURL: createObjectUrl, revokeObjectURL: revokeObjectUrl });
  vi.stubGlobal("URL", TestURL);
  return { createObjectUrl, revokeObjectUrl };
};

const enableAlphaTools = () => {
  document.documentElement.dataset.alphaToolsEnabled = "true";
  onTestFinished(() => {
    delete document.documentElement.dataset.alphaToolsEnabled;
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  keptRomMocks.listKeptRoms.mockResolvedValue([]);
  keptRomMocks.keepTestRom.mockReset().mockResolvedValue(undefined);
  keptRomMocks.readKeptRom.mockReset();
  localFolderSupportMock.isLocalFolderSupported.mockReturnValue(false);
  localFolderStoreMock.readLocalFolderMountStatus.mockReset().mockResolvedValue({ kind: "none" });
  localFolderIndexMock.indexLocalFolderRoms.mockReset().mockResolvedValue({
    entries: [],
    truncatedByDepth: false,
    truncatedByFiles: false,
  });
  localFolderSaveSyncMock.reconcileLocalFolderSavesOnLaunch.mockReset().mockResolvedValue({ status: "synced" });
  localFolderSaveSyncMock.syncAllMappedLocalFolderSaves
    .mockReset()
    .mockResolvedValue({ conflictFiles: [], status: "synced", syncedCount: 0 });
  localFolderSaveSyncMock.clearLocalFolderSyncNotice.mockReset();
  localFolderSaveSyncMock.readLocalFolderSyncNotice.mockReset().mockReturnValue(null);
  localFolderSaveSyncMock.subscribeLocalFolderSyncNotice.mockReset().mockReturnValue(() => undefined);
  pendingSaveMocks.readPendingTestSave.mockResolvedValue(undefined);
  pendingSaveMocks.clearPendingTestSave.mockResolvedValue(undefined);
  pendingSaveMocks.loadDroppedSram.mockResolvedValue("stored");
  // Most of these saves are already in the core's own layout, which the converter returns as they are.
  convertSavesMock.mockReset().mockImplementation(async ({ files }: { files: File[] }) => ({ files, warnings: [] }));
  loadRomMock.mockReset();
  loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
    blob,
    checksum: "b".repeat(40),
    fileName,
  }));
});

const stubReducedMotion = () => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        addEventListener: vi.fn(),
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
};

const stubUserActivation = (isActive: boolean) => {
  Object.defineProperty(window.navigator, "userActivation", {
    configurable: true,
    value: { hasBeenActive: isActive, isActive },
  });
};

afterEach(() => {
  cleanup();
  while (getEmulatorSessionState().entries.length) disposeEntry(getEmulatorSessionState().entries[0].id);
  window.history.replaceState(null, "", "/rom-emulator");
  Reflect.deleteProperty(window.navigator, "userActivation");
  delete (document as { hasFocus?: () => boolean }).hasFocus;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Every place that shows the game's name: the card above the player, its rows, and the player's own title. */
const gameNames = (name: string) =>
  screen.getAllByText((text) => text === name || text.startsWith(`${name}.`), {
    selector: ".emulator-test-view :is(b, .nm, .ck-v)",
  });

const frameBiosUrl = async (fileName: string): Promise<string | undefined> => {
  const frame = await screen.findByTitle(`EmulatorJS test for ${fileName}`);
  return (frame as HTMLIFrameElement).srcdoc.match(/EJS_biosUrl = ("[^"]*")/)?.[1];
};

describe("EmulatorTestView", () => {
  it("keeps expanded PBP bundle size for disc retention while reporting the archive size", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const bundle = new Blob(["zip"]);
    const expandedSizeBytes = 128 * 1024 * 1024 + 1;
    loadRomMock.mockResolvedValueOnce({
      blob: bundle,
      checksum: "b".repeat(40),
      fileName: "Game.zip",
      platform: "Sony PlayStation",
      expandedSizeBytes,
    });
    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["PBP"], "Game.pbp")] },
    });
    await waitFor(() =>
      expect(getEmulatorSessionState().entries[0]).toMatchObject({
        fileName: "Game.zip",
        sizeBytes: bundle.size,
        expandedSizeBytes,
      }),
    );
    act(() => releaseLargeEntries());
    expect(getEmulatorSessionState().entries).toEqual([]);
  });

  it("plays a PS2 disc while alpha tools are off", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
      blob,
      checksum: "b".repeat(40),
      fileName,
      platform: "Sony PlayStation 2",
    }));

    Reflect.get(window, "happyDOM").settings.disableIframePageLoading = true;

    render(withSettings(<EmulatorTestView pageDrop={{ files: [new File(["disc"], "game.iso")], id: 1 }} />));

    expect(await screen.findByTitle("EmulatorJS test for game.iso")).toBeTruthy();
    expect(await screen.findByText("PlayStation 2 support is in beta")).toBeTruthy();
  });

  it("boots a PS2 disc with a .ps2 card dropped with it or onto it, instead of holding the card for a later ROM", async () => {
    enableAlphaTools();
    stubObjectUrls();
    // PCSX2's .ps2 file: 16,384 pages of 528 bytes.
    const cardBytes = 16_384 * 528;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    Reflect.get(window, "happyDOM").settings.disableIframePageLoading = true;
    loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
      blob,
      checksum: "b".repeat(40),
      fileName,
      platform: "Sony PlayStation 2",
    }));
    const card = (fill: number) => new File([new Uint8Array(cardBytes).fill(fill)], "Memory Card 1.ps2");
    const droppedCards = () =>
      pendingSaveMocks.loadDroppedSram.mock.calls.map(([saveId, bytes]) => [saveId, (bytes as Uint8Array)[0]]);

    const view = render(
      withSettings(<EmulatorTestView pageDrop={{ files: [new File(["disc"], "game.chd"), card(1)], id: 1 }} />),
    );

    const frame = await screen.findByTitle("EmulatorJS test for game.chd");
    expect(await frameBiosUrl("game.chd")).toContain("tabstationtoo-bios.bin");
    expect(droppedCards()).toEqual([["ps2-memory-card", 1]]);
    // A card dropped alone restarts the running PS2 game with it.
    view.rerender(withSettings(<EmulatorTestView pageDrop={{ files: [card(2)], id: 2 }} />));
    await waitFor(() =>
      expect(droppedCards()).toEqual([
        ["ps2-memory-card", 1],
        ["ps2-memory-card", 2],
      ]),
    );
    await waitFor(() => expect(screen.getByTitle("EmulatorJS test for game.chd")).not.toBe(frame));
    expect(pendingSaveMocks.stagePendingTestSave).not.toHaveBeenCalled();
  });

  describe("held PS2 memory cards", () => {
    const card = () => new File([new Uint8Array(16_384 * 528)], "card.ps2");
    const heldCard = { bytes: new Uint8Array([7]), fileName: "card.ps2", slot: "dropped" as const, updatedAt: 1 };
    const loadsAs = (platform?: string) => {
      stubObjectUrls();
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
      Reflect.get(window, "happyDOM").settings.disableIframePageLoading = true;
      loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
        blob,
        checksum: "b".repeat(40),
        fileName,
        ...(platform ? { platform } : {}),
      }));
    };
    const drop = (...files: File[]) => render(withSettings(<EmulatorTestView pageDrop={{ files, id: 1 }} />));

    it("holds a card dropped with another system's ROM instead of storing it as that ROM's save", async () => {
      enableAlphaTools();
      loadsAs();
      pendingSaveMocks.stagePendingTestSave.mockResolvedValue(heldCard);
      drop(new File(["ROM"], "game.nes"), card());

      await screen.findByTitle("EmulatorJS test for game.nes");
      expect(pendingSaveMocks.stagePendingTestSave).toHaveBeenCalledOnce();
      expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    });

    it("keeps a held card out of another system's ROM after alpha tools are turned off", async () => {
      loadsAs();
      pendingSaveMocks.readPendingTestSave.mockResolvedValue(heldCard);
      drop(new File(["ROM"], "game.nes"));

      await screen.findByTitle("EmulatorJS test for game.nes");
      expect(await screen.findByText(/game\.nes does not match card\.ps2/)).toBeTruthy();
      expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
      expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    });

    it("refuses to hold a card of the wrong size", async () => {
      enableAlphaTools();
      convertSavesMock.mockRejectedValue(new Error("this target needs a PlayStation 2 save"));
      drop(new File([new Uint8Array(8)], "card.ps2"));

      expect(await screen.findByText(/Could not load card\.ps2/)).toBeTruthy();
      expect(pendingSaveMocks.stagePendingTestSave).not.toHaveBeenCalled();
    });

    it("keeps a save held from this drop when it replaced the card the disc loads", async () => {
      enableAlphaTools();
      loadsAs("Sony PlayStation 2");
      pendingSaveMocks.readPendingTestSave.mockResolvedValue(heldCard);
      pendingSaveMocks.stagePendingTestSave.mockResolvedValue({ ...heldCard, fileName: "notes.srm" });
      drop(new File(["disc"], "game.iso"), new File(["save"], "notes.srm"));

      await screen.findByTitle("EmulatorJS test for game.iso");
      expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("ps2-memory-card", heldCard.bytes, "game.iso");
      expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    });
  });

  it("tells a player that loads after its view was hidden to pause", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    Reflect.get(window, "happyDOM").settings.disableIframePageLoading = true;
    const checksum = "b".repeat(40);
    loadRomMock.mockResolvedValueOnce({ blob: new Blob(["ROM"]), checksum, fileName: "game.nes" });
    render(
      withSettings(<EmulatorTestView active={false} pageDrop={{ files: [new File(["ROM"], "game.nes")], id: 1 }} />),
    );
    const frame = (await screen.findByTitle("EmulatorJS test for game.nes")) as HTMLIFrameElement;
    if (!frame.contentWindow) throw new Error("The player frame has no window");
    const postMessage = vi.spyOn(frame.contentWindow, "postMessage");

    fireEvent.load(frame);

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { gameId: checksum, kind: "visibility-pause", source: "rom-weaver-emulator" },
      "*",
    );
  });

  it("opens a matching uploaded ROM with the saved upload", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3, 4]),
      fileName: "zelda.srm",
      gameId: "zelda-a-link-to-the-past",
      platform: "snes",
      updatedAt: 1,
    });
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: "b".repeat(40),
      fileName: "zelda.sfc",
      platform: "snes",
    }));

    const view = render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("zelda.srm")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "zelda.sfc")] },
    });

    await waitFor(() => expect(pendingSaveMocks.clearPendingTestSave).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Waiting for EmulatorJS to load the save bytes.")).toBeTruthy();
    const iframe = document.querySelector("iframe");
    expect(iframe?.contentWindow).toBeTruthy();
    view.rerender(withSettings(<EmulatorTestView active={false} />));
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { gameId: "b".repeat(40), kind: "sram-loaded", source: "rom-weaver-emulator" },
          source: iframe?.contentWindow,
        }),
      );
    });
    view.rerender(withSettings(<EmulatorTestView />));
    expect(screen.getByText("Save loaded and game restarted. Check the game's Continue menu.")).toBeTruthy();
    expect(screen.queryByText("zelda.srm")).toBeNull();
  });

  it("dismisses each save message until the next one", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3, 4]),
      fileName: "zelda.srm",
      gameId: "zelda-a-link-to-the-past",
      platform: "snes",
      updatedAt: 1,
    });
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: "b".repeat(40),
      fileName: "zelda.sfc",
      platform: "snes",
    }));
    const dismissMessage = () => fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    render(withSettings(<EmulatorTestView />));
    await screen.findByText("zelda.srm");
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "zelda.sfc")] },
    });
    await screen.findByText("Waiting for EmulatorJS to load the save bytes.");
    dismissMessage();
    expect(screen.queryByText("Waiting for EmulatorJS to load the save bytes.")).toBeNull();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { gameId: "b".repeat(40), kind: "sram-loaded", source: "rom-weaver-emulator" },
          source: document.querySelector("iframe")?.contentWindow,
        }),
      );
    });
    expect(screen.getByText(/^Save loaded and game restarted/)).toBeTruthy();
    dismissMessage();
    expect(screen.queryByText(/^Save loaded and game restarted/)).toBeNull();
  });

  it("offers Undo over the restarted game after a copy, and reports a player that cannot take it", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const saveId = "b".repeat(40);
    copyOfferMocks.find.mockResolvedValueOnce([{ gameId: "a".repeat(40), label: "zelda.sfc", updatedAt: 1 }]);
    copyOfferMocks.copy.mockResolvedValueOnce({ gameId: saveId, sram: new Uint8Array([1]) });
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: saveId,
      fileName: "hack.sfc",
      platform: "snes",
    }));
    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "hack.sfc")] },
    });
    const copy = await screen.findByLabelText("Copy save from zelda.sfc");
    const firstPlayer = document.querySelector("iframe");
    expect(copy.closest(".emulator-player-stage")).not.toBeNull();
    fireEvent.click(copy);
    const undo = await screen.findByText("Undo");
    expect(undo.closest(".emulator-player-stage")).not.toBeNull();
    expect(document.querySelector("iframe")).not.toBe(firstPlayer);
    expect(screen.queryByText("Waiting for EmulatorJS to load the save bytes.")).toBeNull();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { gameId: saveId, kind: "sram-load-failed", source: "rom-weaver-emulator" },
          source: document.querySelector("iframe")?.contentWindow,
        }),
      );
    });
    expect(screen.getByText(/^EmulatorJS could not load the save bytes/)).toBeTruthy();
  });

  it("loads a held save that names a disc by the ID its file had before formats shared one", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1]),
      fileName: "card.srm",
      gameId: "a-game",
      platform: "Sony PlayStation",
      romSha1: "c".repeat(40),
      updatedAt: 1,
    });
    loadRomMock.mockResolvedValue({
      blob: new Blob(["disc"]),
      checksum: "b".repeat(40),
      fileName: "game.chd",
      platform: "Sony PlayStation",
      saveIds: async () => ["c".repeat(40), "b".repeat(40)],
    });

    render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("card.srm")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["disc"], "game.chd")] },
    });

    await waitFor(() => expect(pendingSaveMocks.clearPendingTestSave).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/does not match/)).toBeNull();
  });

  it("holds a save dropped without a ROM for the next ROM", async () => {
    const save = new File([new Uint8Array([7])], "zelda.srm");
    pendingSaveMocks.stagePendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([7]),
      fileName: "zelda.srm",
      updatedAt: 1,
    });

    render(withSettings(<EmulatorTestView pageDrop={{ files: [save], id: 1 }} />));

    expect(await screen.findByText("zelda.srm")).toBeTruthy();
    expect(pendingSaveMocks.stagePendingTestSave).toHaveBeenCalledWith({
      data: save,
      fileName: "zelda.srm",
      slot: "dropped",
    });
    expect(loadRomMock).not.toHaveBeenCalled();
  });

  it("warns that a held save is lost on reload while save storage is off", async () => {
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([7]),
      fileName: "zelda.srm",
      memoryOnly: true,
      updatedAt: 1,
    });

    const view = render(withSettings(<EmulatorTestView />));

    expect(await screen.findByText(/reloading or closing this page loses this save/)).toBeTruthy();
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([7]),
      fileName: "zelda.srm",
      updatedAt: 1,
    });
    view.unmount();
    render(withSettings(<EmulatorTestView />));
    await screen.findByText("zelda.srm");
    expect(screen.queryByText(/reloading or closing this page loses this save/)).toBeNull();
  });

  it("stores a held dropped save for whichever ROM opens next", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const bytes = new Uint8Array([1, 2]);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({ bytes, fileName: "zelda.srm", updatedAt: 1 });
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: "b".repeat(40),
      fileName: "zelda.sfc",
      platform: "snes",
    }));

    render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("zelda.srm")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "zelda.sfc")] },
    });

    await waitFor(() =>
      expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("b".repeat(40), bytes, "zelda.sfc"),
    );
    expect(pendingSaveMocks.clearPendingTestSave).toHaveBeenCalledTimes(1);
    expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1);
    await waitFor(() => expect(screen.queryByText("zelda.srm")).toBeNull());
  });

  it("keeps a held save when a save arrives with the ROM", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1]),
      fileName: "zelda.srm",
      updatedAt: 1,
    });

    render(
      withSettings(
        <EmulatorTestView
          pageDrop={{ files: [new File(["rom"], "mario.nes"), new File([new Uint8Array([4, 5])], "mario.sav")], id: 1 }}
        />,
      ),
    );

    await waitFor(() =>
      expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith(
        "b".repeat(40),
        new Uint8Array([4, 5]),
        "mario.nes",
      ),
    );
    expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    expect(screen.getByText("zelda.srm")).toBeTruthy();
  });

  it("loads nothing when a save dropped with its ROM is empty", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);

    render(
      withSettings(
        <EmulatorTestView pageDrop={{ files: [new File(["rom"], "game.nes"), new File([], "game.sav")], id: 1 }} />,
      ),
    );

    expect(await screen.findByText(/The uploaded emulator save is empty/)).toBeTruthy();
    expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    expect(getEmulatorSessionState().entries).toHaveLength(0);
  });

  it("loads nothing when a save dropped with its ROM cannot be read", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const save = new File([new Uint8Array([4])], "game.sav");
    vi.spyOn(save, "arrayBuffer").mockRejectedValue(new DOMException("File changed", "NotReadableError"));

    render(withSettings(<EmulatorTestView pageDrop={{ files: [new File(["rom"], "game.nes"), save], id: 1 }} />));

    expect(await screen.findByText(/Could not load game.nes/)).toBeTruthy();
    expect(getEmulatorSessionState().entries).toHaveLength(0);
  });

  it("loads a save dropped beside the ROM instead of a Save editor hand-off and keeps the hand-off held", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([7]),
      fileName: "edited.srm",
      gameId: "zelda",
      platform: "snes",
      slot: "handoff",
      updatedAt: 1,
    });
    loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
      blob,
      checksum: "b".repeat(40),
      fileName,
      platform: "snes",
    }));
    const save = new File([new Uint8Array([4])], "zelda.srm");

    render(withSettings(<EmulatorTestView pageDrop={{ files: [new File(["rom"], "zelda.sfc"), save], id: 1 }} />));

    await waitFor(() =>
      expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("b".repeat(40), new Uint8Array([4]), "zelda.sfc"),
    );
    expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1);
    expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    expect(screen.getByText("edited.srm")).toBeTruthy();
  });

  it("stores a save dropped together with its ROM", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);

    render(
      withSettings(
        <EmulatorTestView
          pageDrop={{ files: [new File(["rom"], "game.nes"), new File([new Uint8Array([4])], "game.sav")], id: 1 }}
        />,
      ),
    );

    await waitFor(() =>
      expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("b".repeat(40), new Uint8Array([4]), "game.nes"),
    );
    expect(loadRomMock).toHaveBeenCalledWith(expect.any(File), "game.nes", expect.anything());
    expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1);
  });

  describe("saves that need a conversion", () => {
    const loadsAs = (platform?: string) => {
      stubObjectUrls();
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
      loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => ({
        blob,
        checksum: "b".repeat(40),
        fileName,
        ...(platform ? { platform } : {}),
      }));
    };
    const drop = (...files: File[]) => render(withSettings(<EmulatorTestView pageDrop={{ files, id: 1 }} />));
    const save = (name: string) => new File([new Uint8Array([4])], name);
    const converted = new Uint8Array([8, 9]);

    it("stores what the core reads and shows what the conversion could not check", async () => {
      loadsAs();
      convertSavesMock.mockResolvedValue({ files: [new File([converted], "a.sav")], warnings: ["check the clock"] });
      drop(new File(["rom"], "game.nds"), save("game.dsv"));

      await waitFor(() =>
        expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("b".repeat(40), converted, "game.nds"),
      );
      expect(convertSavesMock.mock.calls[0]?.[0]).toMatchObject({ format: "retroarch", system: "nds" });
      expect(await screen.findByText(/check the clock/)).toBeTruthy();
    });

    it("gives a Game Boy Advance game an .xps save while PS2 games are on", async () => {
      loadsAs();
      document.documentElement.dataset.alphaToolsEnabled = "true";
      onTestFinished(() => {
        delete document.documentElement.dataset.alphaToolsEnabled;
      });
      drop(new File(["rom"], "game.gba"), save("game.xps"));

      await waitFor(() => expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledOnce());
      expect(convertSavesMock.mock.calls[0]?.[0]).toMatchObject({ format: "retroarch", system: "gba" });
    });

    it("starts the game without a save that does not convert, and says why", async () => {
      loadsAs();
      convertSavesMock.mockRejectedValue(new Error("this save layout belongs to another system"));
      drop(new File(["rom"], "game.nes"), save("game.sps"));

      await screen.findByTitle("EmulatorJS test for game.nes");
      expect(await screen.findByText(/Could not load game\.sps/)).toBeTruthy();
      expect(screen.getByText(/belongs to another system/)).toBeTruthy();
      expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    });

    it("keeps holding a save that does not convert for the loaded game", async () => {
      loadsAs();
      pendingSaveMocks.readPendingTestSave.mockResolvedValue({
        bytes: new Uint8Array([4]),
        fileName: "held.sps",
        slot: "dropped",
        updatedAt: 1,
      });
      convertSavesMock.mockRejectedValue(new Error("this save layout belongs to another system"));
      drop(new File(["rom"], "game.nes"));

      await screen.findByTitle("EmulatorJS test for game.nes");
      expect(await screen.findByText(/Could not load held\.sps/)).toBeTruthy();
      expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
      expect(screen.getByText("held.sps")).toBeTruthy();
    });

    it("loads the separate files of a Nintendo 64 save together", async () => {
      loadsAs();
      const parts = [save("zelda.sra"), save("zelda.mpk")];
      drop(new File(["rom"], "zelda.z64"), ...parts);

      await waitFor(() => expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledOnce());
      const files: File[] = convertSavesMock.mock.calls[0]?.[0].files ?? [];
      expect(files.map((file) => file.name)).toEqual(["zelda.sra", "zelda.mpk"]);
      expect(screen.queryByText(/Only one save loads at a time/)).toBeNull();
    });

    it("hands a GameCube save to the card of the player", async () => {
      loadsAs("Nintendo GameCube");
      convertSavesMock.mockResolvedValue({ files: [new File([new Uint8Array(0x40)], "a.gci")], warnings: [] });
      drop(new File(["disc"], "game.iso"), save("game.gcs"));

      await screen.findByTitle("EmulatorJS test for game.iso");
      const host = Reflect.get(globalThis, "__romWeaverEmulatorCardFiles") as {
        get: (id: string) => { files: unknown[] } | null;
      };
      expect(host.get("b".repeat(40))?.files).toHaveLength(1);
      expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
      // Only the player can tell that the card already has the save.
      const frame = (await screen.findByTitle("EmulatorJS test for game.iso")) as HTMLIFrameElement;
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { gameId: "b".repeat(40), kind: "sram-loaded", preview: true, source: "rom-weaver-emulator" },
            source: frame.contentWindow,
          }),
        );
      });
      expect(await screen.findByText(/your GameCube card already has this save/)).toBeTruthy();
    });

    it("holds a GameCube save until the player has put it on the card", async () => {
      loadsAs("Nintendo GameCube");
      const held = { bytes: new Uint8Array([4]), fileName: "game.gcs", slot: "dropped", updatedAt: 1 };
      pendingSaveMocks.readPendingTestSave.mockResolvedValue(held);
      convertSavesMock.mockResolvedValue({ files: [new File([new Uint8Array(0x40)], "a.gci")], warnings: [] });
      drop(new File(["disc"], "game.iso"));

      await screen.findByTitle("EmulatorJS test for game.iso");
      expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
      expect(await screen.findByText("game.gcs")).toBeTruthy();

      cleanup();
      drop(new File(["disc"], "game.iso"));
      const frame = (await screen.findByTitle("EmulatorJS test for game.iso")) as HTMLIFrameElement;
      const report = { gameId: "b".repeat(40), kind: "sram-loaded", preview: false, source: "rom-weaver-emulator" };
      act(() => {
        window.dispatchEvent(new MessageEvent("message", { data: report, source: frame.contentWindow }));
      });
      await waitFor(() => expect(pendingSaveMocks.clearPendingTestSave).toHaveBeenCalledWith("dropped"));
    });

    it("keeps a held GameCube save that a newer drop replaced before it was on the card", async () => {
      loadsAs("Nintendo GameCube");
      const held = { bytes: new Uint8Array([4]), fileName: "held.gcs", slot: "dropped", updatedAt: 1 };
      pendingSaveMocks.readPendingTestSave.mockResolvedValue(held);
      convertSavesMock.mockResolvedValue({ files: [new File([new Uint8Array(0x40)], "a.gci")], warnings: [] });
      const view = drop(new File(["disc"], "game.iso"));
      await screen.findByTitle("EmulatorJS test for game.iso");
      expect(screen.queryByText("held.gcs")).toBeNull();
      view.rerender(withSettings(<EmulatorTestView pageDrop={{ files: [save("newer.gcs")], id: 2 }} />));
      expect(await screen.findByText("held.gcs")).toBeTruthy();
      const frame = (await screen.findByTitle("EmulatorJS test for game.iso")) as HTMLIFrameElement;
      const report = { gameId: "b".repeat(40), kind: "sram-loaded", preview: false, source: "rom-weaver-emulator" };
      act(() => {
        window.dispatchEvent(new MessageEvent("message", { data: report, source: frame.contentWindow }));
      });
      await act(async () => undefined);
      expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    });

    it("holds a save for the next ROM when the game stops during its conversion", async () => {
      loadsAs();
      addEntry(entry());
      let finish: (value: unknown) => void = () => undefined;
      convertSavesMock.mockImplementation(async () => new Promise((resolve) => (finish = resolve)));
      drop(save("game.srm"));
      await waitFor(() => expect(convertSavesMock).toHaveBeenCalledOnce());
      fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
      await act(async () => finish({ files: [save("game.srm")], warnings: [] }));

      await waitFor(() => expect(pendingSaveMocks.stagePendingTestSave).toHaveBeenCalledOnce());
      expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    });

    it("plays the newer of two saves when the older one converts last", async () => {
      loadsAs();
      addEntry(entry());
      const finish: ((value: unknown) => void)[] = [];
      convertSavesMock.mockImplementation(async () => new Promise((resolve) => finish.push(resolve)));
      const view = drop(save("old.srm"));
      await waitFor(() => expect(finish).toHaveLength(1));
      view.rerender(withSettings(<EmulatorTestView pageDrop={{ files: [save("new.srm")], id: 2 }} />));
      await waitFor(() => expect(finish).toHaveLength(2));
      await act(async () => finish[1]?.({ files: [new File([converted], "new.srm")], warnings: [] }));
      await act(async () => finish[0]?.({ files: [save("old.srm")], warnings: [] }));

      expect(pendingSaveMocks.loadDroppedSram.mock.calls.map((call) => call[1])).toEqual([converted]);
    });

    it("still loads the ROM when saves for another system cannot be joined", async () => {
      loadsAs();
      convertSavesMock.mockRejectedValue(new Error("two files hold the same Nintendo 64 device"));
      drop(new File(["rom"], "game.nes"), save("a.eep"), save("b.eep"));

      await screen.findByTitle("EmulatorJS test for game.nes");
      expect(await screen.findByText(/Could not load a\.eep/)).toBeTruthy();
    });

    it("drops an old error and old warnings once another save loads", async () => {
      loadsAs();
      addEntry(entry());
      convertSavesMock.mockRejectedValueOnce(new Error("the save file is cut short"));
      const view = drop(save("bad.srm"));
      expect(await screen.findByText(/Could not load bad\.srm/)).toBeTruthy();

      convertSavesMock.mockResolvedValueOnce({ files: [save("good.srm")], warnings: ["check the clock"] });
      view.rerender(withSettings(<EmulatorTestView pageDrop={{ files: [save("good.srm")], id: 2 }} />));
      expect(await screen.findByText(/check the clock/)).toBeTruthy();
      expect(screen.queryByText(/Could not load bad\.srm/)).toBeNull();
      // The Save editor restarts the game with an edit of its own.
      act(() => restartCurrentGameWithSave("game"));
      await waitFor(() => expect(screen.queryByText(/check the clock/)).toBeNull());
    });

    it("shows what joining Nintendo 64 files could not check once their ROM loads", async () => {
      loadsAs();
      const held = { bytes: new Uint8Array(296_960), fileName: "a.srm", slot: "dropped", updatedAt: 1 };
      pendingSaveMocks.stagePendingTestSave.mockResolvedValue(held);
      convertSavesMock.mockResolvedValueOnce({
        files: [new File([new Uint8Array(296_960)], "a.srm")],
        warnings: ["the byte order could not be told"],
      });
      const view = drop(save("a.eep"), save("a.sra"));
      await waitFor(() => expect(pendingSaveMocks.stagePendingTestSave).toHaveBeenCalledOnce());
      pendingSaveMocks.readPendingTestSave.mockResolvedValue(held);
      const rom = { files: [new File(["rom"], "a.z64")], id: 2 };
      view.rerender(withSettings(<EmulatorTestView pageDrop={rom} />));
      expect(await screen.findByText(/byte order could not be told/)).toBeTruthy();
    });

    it("says that a PSP game's save cannot be loaded, and never gives it a held save", async () => {
      loadsAs("Sony Playstation Portable");
      drop(new File(["disc"], "game.iso"), save("game.sav"));
      expect(await screen.findByText(/keeps each save as a folder of files/)).toBeTruthy();
      expect(convertSavesMock).not.toHaveBeenCalled();
    });
  });

  it("discards a staged save from its tray", async () => {
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3, 4]),
      fileName: "zelda.srm",
      gameId: "zelda-a-link-to-the-past",
      platform: "snes",
      slot: "handoff",
      updatedAt: 1,
    });
    render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("Save to load")).toBeTruthy();
    expect(screen.getByText("Add the ROM of the game that made this save.")).toBeTruthy();
    pendingSaveMocks.readPendingTestSave.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Discard save" }));
    await waitFor(() => expect(pendingSaveMocks.clearPendingTestSave).toHaveBeenCalledWith("handoff"));
    await waitFor(() => expect(screen.queryByText("zelda.srm")).toBeNull());
  });
  it("keeps a staged save when the uploaded ROM uses another system", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3, 4]),
      fileName: "ruby.sav",
      gameId: "pokemon-ruby",
      platform: "gba",
      updatedAt: 1,
    });
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: "b".repeat(40),
      fileName: "zelda.sfc",
      platform: "snes",
    }));

    render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("ruby.sav")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "zelda.sfc")] },
    });

    expect(await screen.findByText(/zelda.sfc does not match ruby.sav/)).toBeTruthy();
    expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBeUndefined();
  });
  it("does not restore a consumed save from an older storage read", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const staged = {
      bytes: new Uint8Array([1, 2, 3, 4]),
      fileName: "zelda.srm",
      gameId: "zelda-a-link-to-the-past",
      platform: "snes",
      updatedAt: 1,
    };
    let finishFirstRead: ((save: typeof staged) => void) | undefined;
    pendingSaveMocks.readPendingTestSave.mockReset();
    pendingSaveMocks.readPendingTestSave
      .mockReturnValueOnce(
        new Promise<typeof staged>((resolve) => {
          finishFirstRead = resolve;
        }),
      )
      .mockResolvedValueOnce(staged);
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: "b".repeat(40),
      fileName: "zelda.sfc",
      platform: "snes",
    }));

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "zelda.sfc")] },
    });
    await waitFor(() => expect(pendingSaveMocks.clearPendingTestSave).toHaveBeenCalledTimes(1));
    await act(async () => finishFirstRead?.(staged));
    expect(screen.queryByText("zelda.srm")).toBeNull();
  });
  it("shows the hero drop state with ghost steps for an empty session", () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);

    render(withSettings(<EmulatorTestView />));

    expect(
      screen.getByRole("heading", { level: 1, name: "ROM emulator online: play and test your ROM." }),
    ).toBeTruthy();
    expect(screen.getByText("Next:")).toBeTruthy();
    expect(screen.getByText("Play")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Play" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Play a practice ROM/ }));
    expect(screen.getByRole("link", { name: "Start a practice run" }).getAttribute("href")).toBe(
      "/rom-emulator?guide=play",
    );
    const download = screen.getByRole("link", { name: "Download the sample ROM" });
    expect(download.getAttribute("href")).toBe("/hello-world.nes");
    expect(download.hasAttribute("download")).toBe(true);
  });

  it("loads the homebrew ROM into the guided Test flow", async () => {
    stubObjectUrls();
    stubReducedMotion();
    stubUserActivation(true);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const fetchSample = vi.fn().mockResolvedValue({
      blob: () => Promise.resolve(new Blob(["sample"])),
      ok: true,
      status: 200,
    } as Response);
    vi.stubGlobal("fetch", fetchSample);

    render(withSettings(<EmulatorTestView />));
    fireEvent.click(screen.getByRole("button", { name: /Play a practice ROM/ }));
    fireEvent.click(screen.getByRole("link", { name: "Start a practice run" }));

    expect(emulatorAudioMocks.prepareEmulatorAudioContext).toHaveBeenCalledWith();
    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.fileName).toBe("hello-world.nes"));
    expect(fetchSample).toHaveBeenCalledWith("/hello-world.nes", { signal: expect.any(AbortSignal) });
    expect(getEmulatorSessionState().currentGameId).toBe(getEmulatorSessionState().entries[0]?.id);
    expect(emulatorAudioMocks.prepareEmulatorAudioContext).toHaveBeenCalledWith("b".repeat(40));
    expect(screen.getByText("b".repeat(40))).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("dialog", { name: "A game is loaded" })).toBeTruthy());
    expect(screen.getByTitle("EmulatorJS test for hello-world.nes")).toBeTruthy();
    expect(gameNames("hello-world")).toHaveLength(1);
  });

  it("leaves a held save for the visitor's own ROM when the guided sample loads", async () => {
    stubObjectUrls();
    stubReducedMotion();
    stubUserActivation(true);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1]),
      fileName: "zelda.srm",
      updatedAt: 1,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({ blob: () => Promise.resolve(new Blob(["sample"])), ok: true, status: 200 } as Response),
    );

    render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("zelda.srm")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Play a practice ROM/ }));
    fireEvent.click(screen.getByRole("link", { name: "Start a practice run" }));

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.fileName).toBe("hello-world.nes"));
    expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
    expect(screen.queryByText(/does not match/)).toBeNull();
  });

  it("names the game once, on the game card, and copies the SHA-1 from its Properties", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", navigatorWith({ clipboard: { writeText } }));
    Object.defineProperty(document, "hasFocus", { configurable: true, value: vi.fn(() => true) });
    addEntry(entry({ checksum: "A".repeat(40), fileName: "hello-world.nes" }));

    render(withSettings(<EmulatorTestView />));

    await screen.findByTitle("EmulatorJS test for hello-world.nes");
    expect(gameNames("hello-world")).toHaveLength(1);
    expect(gameNames("hello-world")[0]?.getAttribute("title")).toBe("hello-world.nes");
    expect(screen.queryByRole("button", { name: /^Copy NAME/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Properties/ }));
    fireEvent.click(screen.getByRole("button", { name: `Copy SHA-1 ${"A".repeat(40)}` }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith("A".repeat(40));
  });

  it("creates a fresh ROM URL when the save editor restarts a game", async () => {
    const { createObjectUrl, revokeObjectUrl } = stubObjectUrls();
    createObjectUrl.mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry());

    render(withSettings(<EmulatorTestView />));
    await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(1));
    act(() => restartCurrentGameWithSave("game"));

    await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(2));
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:first");
    expect(screen.getByText("Waiting for EmulatorJS to load the save bytes.")).toBeTruthy();
  });

  it("cancels a sample fetch when the guide exits", async () => {
    stubObjectUrls();
    stubReducedMotion();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    let finishFetch: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finishFetch = resolve;
          }),
      ),
    );

    render(withSettings(<EmulatorTestView />));
    fireEvent.click(screen.getByRole("button", { name: /Play a practice ROM/ }));
    fireEvent.click(screen.getByRole("link", { name: "Start a practice run" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave the guide" }));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["local"], "local.nes")] },
    });

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.fileName).toBe("local.nes"));
    await act(async () =>
      finishFetch?.({
        blob: () => Promise.resolve(new Blob(["sample"])),
        ok: true,
        status: 200,
      } as Response),
    );
    expect(loadRomMock).toHaveBeenCalledOnce();
    expect(getEmulatorSessionState().entries[0]?.fileName).toBe("local.nes");
  });

  it("starts the homebrew guide from the Test guide URL", async () => {
    window.history.replaceState(null, "", "/rom-emulator?guide=test");
    stubObjectUrls();
    stubReducedMotion();
    stubUserActivation(false);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: () => Promise.resolve(new Blob(["sample"])),
        ok: true,
        status: 200,
      } as Response),
    );

    render(withSettings(<EmulatorTestView />));

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.fileName).toBe("hello-world.nes"));
    expect(emulatorAudioMocks.prepareEmulatorAudioContext).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("dialog", { name: "A game is loaded" })).toBeTruthy());
  });

  it("shows an actionable error and restores the hero for an unsupported file", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({ blob: new Blob(["disc"]), checksum: "b".repeat(40), fileName: "game.iso" });

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["disc"], "game.iso")] },
    });

    expect((await screen.findByRole("alert")).textContent).toContain("Cannot play game.iso.");
    expect(
      screen.getByRole("heading", { level: 1, name: "ROM emulator online: play and test your ROM." }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Play" })).toBeNull();
  });

  it("boots a GameCube disc with the system zip on a cross-origin isolated page", async () => {
    stubObjectUrls();
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({
      blob: new Blob(["disc"]),
      checksum: "b".repeat(40),
      fileName: "game.rvz",
      platform: "Nintendo GameCube",
    });

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["disc"], "game.rvz")] },
    });

    const frame = (await screen.findByTitle("EmulatorJS test for game.rvz")) as HTMLIFrameElement;
    expect(frame.srcdoc).toMatch(/EJS_systemZip = ".*\/emulatorjs\/data\/dolphin\/dolphin-sys\.zip"/);
    expect(getEmulatorSessionState().entries[0]?.core).toBe("dolphin");
  });

  it("boots a Wii disc with Wii Remote controls while alpha tools are on", async () => {
    enableAlphaTools();
    stubObjectUrls();
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({
      blob: new Blob(["disc"]),
      checksum: "b".repeat(40),
      fileName: "wii.rvz",
      platform: "Nintendo Wii",
    });

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["disc"], "wii.rvz")] },
    });

    const frame = (await screen.findByTitle("EmulatorJS test for wii.rvz")) as HTMLIFrameElement;
    expect(frame.srcdoc).toContain("EJS_wii");
    expect(getEmulatorSessionState().entries[0]?.core).toBe("dolphin");
  });

  it("rejects an empty ROM with a clear message instead of booting it", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({
      blob: new Blob([]),
      checksum: "da39a3ee5e6b4b0d3255bfef95601890afd80709",
      fileName: "empty.nes",
    });

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File([], "empty.nes")] },
    });

    const alert = (await screen.findByRole("alert")).textContent;
    expect(alert).toContain("Cannot play empty.nes.");
    expect(alert).toContain("empty (0 bytes)");
    expect(getEmulatorSessionState().entries).toHaveLength(0);
  });

  it.each([
    ["unsupported", new File(["disc"], "game.iso")],
    ["empty", new File([], "empty.nes")],
    ["a malformed disk image", new File(["not a disk"], "malformed.fds")],
  ])("keeps the running game when the replacement file is %s", async (_reason, file) => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({ blob: file, checksum: "b".repeat(40), fileName: file.name });
    addEntry(entry());

    const { container } = render(withSettings(<EmulatorTestView />));
    const player = await screen.findByTitle("EmulatorJS test for game.nes");
    fireEvent.change(container.querySelector("input[type=file]") as HTMLInputElement, {
      target: { files: [file] },
    });

    expect((await screen.findByRole("alert")).textContent).toContain(`Cannot play ${file.name}.`);
    expect(getEmulatorSessionState().currentGameId).toBe("game");
    expect(getEmulatorSessionState().entries).toHaveLength(1);
    // The same frame, so the game goes on without a restart.
    expect(screen.getByTitle("EmulatorJS test for game.nes")).toBe(player);
  });

  it("keeps a running disc when the picked file cannot hold a game", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockRejectedValue(new Error("no ROM found"));
    addEntry(entry({ sizeBytes: 464 * 1024 * 1024 }));

    const { container } = render(withSettings(<EmulatorTestView />));
    fireEvent.change(container.querySelector("input[type=file]") as HTMLInputElement, {
      target: { files: [new File(["notes"], "notes.txt")] },
    });

    expect((await screen.findByRole("alert")).textContent).toContain("Could not load notes.txt.");
    expect(getEmulatorSessionState().currentGameId).toBe("game");
  });

  it("uses the detected platform to load a PSP disc image", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({
      blob: new Blob(["disc"]),
      checksum: "b".repeat(40),
      fileName: "game.iso",
      platform: "Sony Playstation Portable",
    });

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["disc"], "game.iso")] },
    });

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.core).toBe("psp"));
    expect(getEmulatorSessionState().entries[0]?.platform).toBe("Sony Playstation Portable");
  });

  it.each(["picked", "retained"])("rejects a malformed %s FDS image without starting the player", async (source) => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const file = new File(["not a disk"], "malformed.fds");
    if (source === "retained") addEntry(entry({ blob: file, fileName: file.name }));

    render(withSettings(<EmulatorTestView />));
    if (source === "picked") {
      fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
        target: { files: [file] },
      });
    }

    expect(await screen.findByText("Cannot play malformed.fds.")).toBeTruthy();
    expect(screen.getByText(/does not contain a Famicom Disk System disk signature/)).toBeTruthy();
    expect(screen.queryByTitle("EmulatorJS test for malformed.fds")).toBeNull();
    expect(screen.queryByRole("button", { name: "Fullscreen" })).toBeNull();

    fireEvent.change(screen.getByLabelText(/Choose another ROM/), {
      target: { files: [new File(["game"], "next.nes")] },
    });
    expect(await screen.findByTitle("EmulatorJS test for next.nes")).toBeTruthy();
    expect(screen.queryByText("Cannot play malformed.fds.")).toBeNull();
  });

  it("starts an FDS image with the bundled BIOS", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    loadRomMock.mockResolvedValue({
      blob: fdsDisk,
      checksum: "b".repeat(40),
      fileName: "game.fds",
      platform: "Nintendo Famicom Disk System",
    });

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["disk"], "game.fds.zip")] },
    });

    expect(await frameBiosUrl("game.fds")).toMatch(/\/emulatorjs\/bios\/disksys\.rom"/);
  });

  it("starts a retained FDS session entry with the bundled BIOS", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry({ blob: fdsDisk, fileName: "patched.fds", id: "fds", platform: "Nintendo Famicom Disk System" }));

    render(withSettings(<EmulatorTestView />));

    expect(await frameBiosUrl("patched.fds")).toMatch(/\/emulatorjs\/bios\/disksys\.rom"/);
  });

  it("starts a headerless FDS image under a renamed output with the bundled BIOS", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const disk = new Uint8Array(64);
    disk.set([1, ...new TextEncoder().encode("*NINTENDO-HVC*")]);
    addEntry(entry({ blob: new Blob([disk]), fileName: "Zelda v1.1", id: "renamed-fds" }));

    render(withSettings(<EmulatorTestView />));

    expect(await frameBiosUrl("Zelda v1.1")).toMatch(/\/emulatorjs\/bios\/disksys\.rom"/);
  });

  it("starts a Saturn disc with the bundled BIOS", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry({ core: "segaSaturn", fileName: "disc.cue", id: "saturn" }));

    render(withSettings(<EmulatorTestView />));

    expect(await frameBiosUrl("disc.cue")).toMatch(/\/emulatorjs\/bios\/saturn_bios\.bin"/);
  });

  it("starts other cores without a BIOS", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry({ core: "snes", fileName: "game.sfc", id: "snes" }));

    render(withSettings(<EmulatorTestView />));

    expect(await frameBiosUrl("game.sfc")).toBeUndefined();
  });

  it("replaces the current game without a game list", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry());
    addEntry(entry({ blob: new Blob(["second"]), core: "snes", fileName: "second.sfc", id: "second" }));

    render(withSettings(<EmulatorTestView />));

    expect(getEmulatorSessionState().currentGameId).toBe("second");
    expect(await screen.findByTitle("EmulatorJS test for second.sfc")).toBeTruthy();
    expect(screen.queryByText("game.nes")).toBeNull();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
  });

  it("shows extraction progress before it opens the selected game", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    let finishLoad: ((value: { blob: Blob; checksum: string; fileName: string }) => void) | undefined;
    loadRomMock.mockImplementation(
      async (_blob: Blob, _fileName: string, options: { onProgress?: (progress: WorkflowProgress) => void }) => {
        options.onProgress?.({
          id: "extract",
          label: "Extracting games.zip...",
          percent: 42,
          role: "input",
          sequence: 1,
          stage: "decompress",
          workflow: "apply",
        });
        return new Promise<{ blob: Blob; checksum: string; fileName: string }>((resolve) => {
          finishLoad = resolve;
        });
      },
    );

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["archive"], "games.zip")] },
    });

    expect(await screen.findByText("Extracting games.zip...")).toBeTruthy();
    expect(screen.getByText("42%")).toBeTruthy();
    await act(async () => finishLoad?.({ blob: new Blob(["game"]), checksum: "b".repeat(40), fileName: "game.nes" }));
    expect(await screen.findByTitle("EmulatorJS test for game.nes")).toBeTruthy();
    expect(emulatorAudioMocks.prepareEmulatorAudioContext).toHaveBeenCalledWith("b".repeat(40));
  });

  it("unloads a disc-sized game before it reads the replacement", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    let gamesDuringLoad: number | undefined;
    loadRomMock.mockImplementation(async (blob: Blob, fileName: string) => {
      gamesDuringLoad = getEmulatorSessionState().entries.length;
      return { blob, checksum: "b".repeat(40), fileName };
    });
    addEntry(entry({ core: "psx", fileName: "disc.chd", sizeBytes: 464 * 1024 * 1024 }));

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Choose another ROM/), {
      target: { files: [new File(["rom"], "next.nes")] },
    });

    // The paused disc and the next ROM's read can exceed an iOS tab's memory limit together.
    expect(await screen.findByTitle("EmulatorJS test for next.nes")).toBeTruthy();
    expect(gamesDuringLoad).toBe(0);
  });

  it("says why a disc-sized game closed for another action until it is dismissed", () => {
    addEntry(entry({ core: "psx", fileName: "disc.chd", sizeBytes: 464 * 1024 * 1024 }));
    releaseLargeEntries({ announce: true });

    render(withSettings(<EmulatorTestView />));

    const notice = document.getElementById("emulator-test-closed-game");
    expect(notice?.textContent).toBe(
      "disc.chd was closed to free memory. Another action started, or more than 1 GiB of files was added, while it was paused. Its in-game save is kept, so load it again to continue.",
    );
    fireEvent.click(within(notice as HTMLElement).getByRole("button", { name: "Dismiss" }));
    expect(document.getElementById("emulator-test-closed-game")).toBeNull();
  });

  it("ignores a replacement that finishes after Stop is pressed", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    let finishLoad: ((value: { blob: Blob; checksum: string; fileName: string }) => void) | undefined;
    loadRomMock.mockImplementation(
      async () =>
        new Promise<{ blob: Blob; checksum: string; fileName: string }>((resolve) => {
          finishLoad = resolve;
        }),
    );
    addEntry(entry());

    render(withSettings(<EmulatorTestView />));
    fireEvent.change(screen.getByLabelText(/Choose another ROM/), {
      target: { files: [new File(["archive"], "replacement.zip")] },
    });
    await waitFor(() => expect(loadRomMock).toHaveBeenCalledOnce());
    fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Stop" }));
    await act(async () =>
      finishLoad?.({ blob: new Blob(["replacement"]), checksum: "b".repeat(40), fileName: "replacement.nes" }),
    );

    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
    expect(
      screen.getByRole("heading", { level: 1, name: "ROM emulator online: play and test your ROM." }),
    ).toBeTruthy();
  });

  it("does not store a save dropped beside the ROM after Stop is pressed", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    let finishLoad: ((value: { blob: Blob; checksum: string; fileName: string }) => void) | undefined;
    loadRomMock.mockImplementation(
      async () =>
        new Promise<{ blob: Blob; checksum: string; fileName: string }>((resolve) => {
          finishLoad = resolve;
        }),
    );
    addEntry(entry());

    render(
      withSettings(
        <EmulatorTestView
          pageDrop={{ files: [new File(["rom"], "new.nes"), new File([new Uint8Array([4])], "new.sav")], id: 1 }}
        />,
      ),
    );
    await waitFor(() => expect(loadRomMock).toHaveBeenCalledOnce());
    fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Stop" }));
    await act(async () => finishLoad?.({ blob: new Blob(["new"]), checksum: "c".repeat(40), fileName: "new.nes" }));

    expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
  });

  it("stores the dropped save before the player mounts so the game boots once", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    let entriesWhenStored = -1;
    pendingSaveMocks.loadDroppedSram.mockImplementation(async () => {
      entriesWhenStored = getEmulatorSessionState().entries.length;
      return "stored";
    });

    render(
      withSettings(
        <EmulatorTestView
          pageDrop={{ files: [new File(["rom"], "game.nes"), new File([new Uint8Array([4])], "game.sav")], id: 1 }}
        />,
      ),
    );

    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1));
    expect(entriesWhenStored).toBe(0);
  });

  it("keeps a held save for another system out of the ROM", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([1]),
      fileName: "mario64.eep",
      slot: "dropped",
      updatedAt: 1,
    });
    loadRomMock.mockImplementation(async (blob: Blob) => ({
      blob,
      checksum: "b".repeat(40),
      fileName: "mario.nes",
      platform: "Nintendo Entertainment System",
    }));

    render(withSettings(<EmulatorTestView />));
    expect(await screen.findByText("mario64.eep")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["rom"], "mario.nes")] },
    });

    expect(await screen.findByText(/mario.nes does not match mario64.eep/)).toBeTruthy();
    expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
    expect(pendingSaveMocks.clearPendingTestSave).not.toHaveBeenCalled();
  });

  it("plays a save dropped alone in the game that is already loaded", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry());
    const save = new File([new Uint8Array([4, 5])], "game.srm");

    render(withSettings(<EmulatorTestView pageDrop={{ files: [save], id: 1 }} />));

    await waitFor(() =>
      expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("a".repeat(40), new Uint8Array([4, 5]), "game.nes"),
    );
    await waitFor(() => expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1));
    expect(pendingSaveMocks.stagePendingTestSave).not.toHaveBeenCalled();
  });

  it("holds a save dropped alone for the next ROM when it belongs to another system", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry());
    const save = new File([new Uint8Array([4])], "mario64.eep");
    pendingSaveMocks.stagePendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([4]),
      fileName: "mario64.eep",
      slot: "dropped",
      updatedAt: 1,
    });

    render(withSettings(<EmulatorTestView pageDrop={{ files: [save], id: 1 }} />));

    expect(await screen.findByText("mario64.eep")).toBeTruthy();
    expect(pendingSaveMocks.loadDroppedSram).not.toHaveBeenCalled();
  });

  it("names the saves it ignored when several are dropped", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const files = [
      new File(["rom"], "game.nes"),
      new File([new Uint8Array([4])], "a.sav"),
      new File([new Uint8Array([5])], "b.sav"),
    ];

    render(withSettings(<EmulatorTestView pageDrop={{ files, id: 1 }} />));

    expect(await screen.findByText(/Only one save loads at a time/)).toBeTruthy();
    expect(screen.getByText(/ignored b.sav/)).toBeTruthy();
    expect(pendingSaveMocks.loadDroppedSram).toHaveBeenCalledWith("b".repeat(40), new Uint8Array([4]), "game.nes");
  });

  it("keeps a WebGL 2 error visible and blocks the player", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    addEntry(entry());

    render(withSettings(<EmulatorTestView />));

    expect((await screen.findByRole("alert")).textContent).toContain("requires a browser with WebGL 2");
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
    expect(screen.queryByTitle("EmulatorJS test for game.nes")).toBeNull();
    // The game card names the game once, also without a player.
    expect(gameNames("game")).toHaveLength(1);
    expect(document.querySelector(".emulator-player-title")).toBeNull();
  });

  it("centers a new game on coarse-pointer screens", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({ matches: query === "(pointer: coarse)" })),
    );
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    addEntry(entry());

    render(withSettings(<EmulatorTestView />));

    await waitFor(() =>
      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "center",
      }),
    );
  });

  it("unloads the game and returns to the hero when Stop is pressed", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry());

    render(withSettings(<EmulatorTestView />));
    fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Stop" }));

    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
    expect(
      screen.getByRole("heading", { level: 1, name: "ROM emulator online: play and test your ROM." }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Play" })).toBeNull();
  });

  it("keeps prepared audio when a retained game gains its blob", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(
      entry({
        artifact: {
          dispose: vi.fn(),
          getBlob: vi.fn(async () => new Blob(["game"])),
        },
        blob: undefined,
        checksum: undefined,
      }),
    );
    emulatorAudioMocks.disposeEmulatorAudioContext.mockClear();

    render(withSettings(<EmulatorTestView />));

    await waitFor(() => expect(screen.getByTitle("EmulatorJS test for game.nes")).toBeTruthy());
    expect(emulatorAudioMocks.disposeEmulatorAudioContext).not.toHaveBeenCalled();
  });
});

describe("fallback fullscreen game validation", () => {
  const openFullscreenGame = async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    addEntry(entry());
    const view = render(withSettings(<EmulatorTestView />));
    await screen.findByTitle("EmulatorJS test for game.nes");
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Fullscreen" }));
    expect(document.querySelector("dialog")?.open).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
    return view;
  };

  it("restores scrolling when a malformed FDS replacement removes the fullscreen player", async () => {
    const previousOverflow = document.body.style.overflow;
    await openFullscreenGame();

    // A picked image leaves the running game alone. A session entry from another tool can still replace it.
    act(() =>
      addEntry(entry({ blob: new File(["not a disk"], "malformed.fds"), fileName: "malformed.fds", id: "fds" })),
    );

    expect(await screen.findByText("Cannot play malformed.fds.")).toBeTruthy();
    await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
    expect(document.querySelector("dialog")).toBeNull();
    await waitFor(() => expect(document.body.style.overflow).toBe(previousOverflow));
    expect(screen.queryByRole("button", { name: "Exit fullscreen" })).toBeNull();
  });

  it("keeps a validated replacement visible in fallback fullscreen and restores scrolling on stop", async () => {
    const previousOverflow = document.body.style.overflow;
    const view = await openFullscreenGame();
    const oldFrame = screen.getByTitle("EmulatorJS test for game.nes");
    view.rerender(withSettings(<EmulatorTestView pageDrop={{ id: 1, files: [new File(["second"], "second.nes")] }} />));
    const replacement = await screen.findByTitle("EmulatorJS test for second.nes");
    await waitFor(() => expect(document.querySelector("dialog")?.open).toBe(true));
    expect(oldFrame.isConnected).toBe(false);
    expect(replacement.closest("dialog")?.open).toBe(true);
    expect(replacement.closest(".is-pseudo-fullscreen")).toBeTruthy();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
    await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
    expect(document.querySelector(".is-pseudo-fullscreen")).toBeNull();
    expect(document.body.style.overflow).toBe(previousOverflow);
  });

  it("keeps exit and dialog-close controls working after replacement, and unlocks on unmount", async () => {
    const previousOverflow = document.body.style.overflow;
    const view = await openFullscreenGame();
    view.rerender(withSettings(<EmulatorTestView pageDrop={{ id: 1, files: [new File(["second"], "second.nes")] }} />));
    await screen.findByTitle("EmulatorJS test for second.nes");
    await waitFor(() => expect(document.querySelector("dialog")?.open).toBe(true));
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Exit fullscreen" }));
    await waitFor(() => expect(document.querySelector("dialog")?.open).toBe(false));
    expect(document.body.style.overflow).toBe(previousOverflow);
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Fullscreen" }));
    expect(document.querySelector("dialog")?.open).toBe(true);
    act(() => document.querySelector("dialog")?.close());
    await waitFor(() => expect(document.querySelector(".is-pseudo-fullscreen")).toBeNull());
    expect(document.body.style.overflow).toBe(previousOverflow);
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Fullscreen" }));
    expect(document.body.style.overflow).toBe("hidden");
    view.unmount();
    expect(document.body.style.overflow).toBe(previousOverflow);
  });
});

describe("work an app update must not interrupt", () => {
  beforeEach(() => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  });
  const addRom = () =>
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
      target: { files: [new File(["ROM"], "game.nes")] },
    });

  it("is reported while a ROM loads", async () => {
    let finishLoad!: (rom: unknown) => void;
    loadRomMock.mockReturnValueOnce(new Promise((resolve) => (finishLoad = resolve)));
    render(withSettings(<EmulatorTestView />));
    expect(getWorkbenchActivity().state).toBe("idle");
    addRom();
    await waitFor(() => expect(loadRomMock).toHaveBeenCalled());
    expect(getWorkbenchActivity().state).toBe("staging");

    // From here the open game itself keeps the page from reloading.
    await act(async () => finishLoad({ blob: new Blob(["ROM"]), checksum: "b".repeat(40), fileName: "game.nes" }));
    await waitFor(() => expect(getEmulatorSessionState().entries).toHaveLength(1));
    expect(getWorkbenchActivity().state).toBe("idle");
  });

  it("is no longer reported once the view is gone", async () => {
    loadRomMock.mockReturnValueOnce(new Promise(() => undefined));
    const view = render(withSettings(<EmulatorTestView />));
    addRom();
    await waitFor(() => expect(getWorkbenchActivity().state).toBe("staging"));
    view.unmount();
    expect(getWorkbenchActivity().state).toBe("idle");
  });

  it("is reported while a held save is only in this page", async () => {
    const held = { bytes: new Uint8Array([1]), fileName: "game.sav", updatedAt: 1 };
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({ ...held, memoryOnly: true });
    render(withSettings(<EmulatorTestView />));
    await screen.findByText("game.sav");
    await waitFor(() => expect(getWorkbenchActivity().state).toBe("ready"));
    pendingSaveMocks.readPendingTestSave.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Discard save" }));
    await waitFor(() => expect(getWorkbenchActivity().state).toBe("idle"));
    cleanup();

    pendingSaveMocks.readPendingTestSave.mockResolvedValue(held);
    render(withSettings(<EmulatorTestView />));
    await screen.findByText("game.sav");
    expect(getWorkbenchActivity().state).toBe("idle");
  });
});

describe("keeping tested ROMs", () => {
  const load = async (
    enabled: boolean,
    rom: { fileName: string; platform?: string; saveIds?: () => Promise<string[]> } = { fileName: "game.nes" },
  ) => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const original = new File(["compressed archive"], "v1.2 #2; Pokémon.zip");
    loadRomMock.mockResolvedValueOnce({ blob: new Blob(["ROM"]), checksum: "b".repeat(40), ...rom });
    render(
      <RomWeaverSettingsProvider settings={{ keepTestedRomsEnabled: enabled }}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), { target: { files: [original] } });
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
    const frame = document.querySelector("iframe");
    if (!frame) throw new Error("The loaded game has no player frame");
    const started = async (source: MessageEventSource | null = frame.contentWindow, gameId = "b".repeat(40)) =>
      await act(() =>
        window.dispatchEvent(
          new MessageEvent("message", {
            source,
            data: { source: "rom-weaver-emulator", gameId, kind: "game-started" },
          }),
        ),
      );
    return { original, started };
  };

  it("starts first, then keeps original compressed input once under the save SHA-1", async () => {
    const { original, started } = await load(true);
    expect(keptRomMocks.keepTestRom).not.toHaveBeenCalled();
    await started(window);
    expect(keptRomMocks.keepTestRom).not.toHaveBeenCalled();
    await started();
    await started();
    await waitFor(() => expect(keptRomMocks.keepTestRom).toHaveBeenCalledExactlyOnceWith("b".repeat(40), original));
  });

  it("keeps a PS2 disc under its own SHA-1, not the shared memory card's ID", async () => {
    enableAlphaTools();
    Reflect.get(window, "happyDOM").settings.disableIframePageLoading = true;
    const { original, started } = await load(true, { fileName: "game.iso", platform: "Sony PlayStation 2" });
    await started(undefined, "ps2-memory-card");
    await waitFor(() => expect(keptRomMocks.keepTestRom).toHaveBeenCalledExactlyOnceWith("b".repeat(40), original));
  });

  it("keeps a disc whose save other formats share under the ID that only this file has", async () => {
    Reflect.get(window, "happyDOM").settings.disableIframePageLoading = true;
    const { original, started } = await load(true, {
      fileName: "game.chd",
      platform: "Sony PlayStation",
      saveIds: async () => ["c".repeat(40), "b".repeat(40)],
    });
    expect(screen.getByText("Save ID")).toBeTruthy();
    expect(screen.queryByText("SHA-1")).toBeNull();
    await started();
    await waitFor(() => expect(keptRomMocks.keepTestRom).toHaveBeenCalledExactlyOnceWith("c".repeat(40), original));
  });

  it("keeps nothing when the setting is off", async () => {
    const { started } = await load(false);
    await started();
    expect(keptRomMocks.keepTestRom).not.toHaveBeenCalled();
  });

  it("retains the running player when keeping fails", async () => {
    keptRomMocks.keepTestRom.mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    const { started } = await load(true);
    await started();
    expect(await screen.findByText(/The game started, but its ROM could not be kept/)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeTruthy();
    expect(getEmulatorSessionState().entries[0]?.checksum).toBe("b".repeat(40));
  });

  it("plays a kept ROM without replacing the file backing its active session", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    keptRomMocks.listKeptRoms.mockResolvedValueOnce([
      { gameId: "b".repeat(40), fileName: "game.nes", size: 3, status: "ready" },
    ]);
    keptRomMocks.readKeptRom.mockResolvedValueOnce({
      file: new File(["ROM"], "game.nes"),
      dispose: vi.fn(async () => undefined),
    });
    render(
      <RomWeaverSettingsProvider settings={{ keepTestedRomsEnabled: true }}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
    await act(() =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: document.querySelector("iframe")?.contentWindow,
          data: { source: "rom-weaver-emulator", gameId: "b".repeat(40), kind: "game-started" },
        }),
      ),
    );
    expect(keptRomMocks.keepTestRom).not.toHaveBeenCalled();
  });

  it("does not keep an Apply output even when the setting is on", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    act(() => addEntry(entry({ source: "apply" })));
    render(
      <RomWeaverSettingsProvider settings={{ keepTestedRomsEnabled: true }}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
    await act(() =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: document.querySelector("iframe")?.contentWindow,
          data: { source: "rom-weaver-emulator", gameId: "a".repeat(40), kind: "game-started" },
        }),
      ),
    );
    expect(keptRomMocks.keepTestRom).not.toHaveBeenCalled();
  });
});

describe("local folder launches", () => {
  const enableLocalFolder = async () => {
    localFolderSupportMock.isLocalFolderSupported.mockReturnValue(true);
    const file = new File(["ROM"], "game.nes");
    const entry = {
      folder: "",
      handle: { getFile: vi.fn(async () => file) } as unknown as FileSystemFileHandle,
      name: "game.nes",
      relativePath: "game.nes",
      stemCollision: false,
    };
    localFolderStoreMock.readLocalFolderMountStatus.mockResolvedValue({
      kind: "mounted",
      mount: {
        version: 1,
        romsHandle: { kind: "directory", name: "roms" } as unknown as FileSystemDirectoryHandle,
        romsFolderName: "ROMs",
        savesSyncEnabled: false,
        updatedAt: 1,
      },
      romsPermission: "granted",
      savesPermission: null,
    });
    localFolderIndexMock.indexLocalFolderRoms.mockResolvedValue({
      entries: [entry],
      truncatedByDepth: false,
      truncatedByFiles: false,
    });
    return { entry, file };
  };

  const clickLocalFolderPlay = async () => {
    const heading = await screen.findByRole("heading", { name: "Local folder" });
    const panel = heading.closest("section") as HTMLElement;
    fireEvent.click(await within(panel).findByRole("button", { name: "Play" }));
  };

  it("plays a local-folder ROM without keeping it even when kept ROMs are enabled", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    const { file } = await enableLocalFolder();
    render(
      <RomWeaverSettingsProvider settings={{ keepTestedRomsEnabled: true }}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );

    await clickLocalFolderPlay();
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
    expect(loadRomMock).toHaveBeenCalledWith(file, "game.nes", expect.anything());
    await act(() =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: document.querySelector("iframe")?.contentWindow,
          data: { source: "rom-weaver-emulator", gameId: "b".repeat(40), kind: "game-started" },
        }),
      ),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(keptRomMocks.keepTestRom).not.toHaveBeenCalled();
  });

  it("reconciles local-folder saves before dropped-save handling and player mount", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    await enableLocalFolder();
    const order: string[] = [];
    loadRomMock.mockImplementationOnce(async (blob: Blob, fileName: string) => {
      order.push("load");
      return { blob, checksum: "b".repeat(40), fileName };
    });
    pendingSaveMocks.readPendingTestSave.mockResolvedValue({
      bytes: new Uint8Array([9]),
      fileName: "save.srm",
      updatedAt: 1,
    });
    pendingSaveMocks.loadDroppedSram.mockImplementation(async () => {
      order.push("dropped-save");
      expect(document.querySelector("iframe")).toBeNull();
      return "stored";
    });
    localFolderSaveSyncMock.reconcileLocalFolderSavesOnLaunch.mockImplementation(async (input: unknown) => {
      order.push("reconcile");
      expect(document.querySelector("iframe")).toBeNull();
      expect(input).toEqual({
        core: "nes",
        fileName: "game.nes",
        relativePath: "game.nes",
        saveId: "b".repeat(40),
        stemCollision: false,
      });
      return { status: "synced" };
    });
    render(withSettings(<EmulatorTestView />));

    await clickLocalFolderPlay();
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
    expect(order).toEqual(["load", "reconcile", "dropped-save"]);
  });

  it("renders no local-folder panel when directory picking is unsupported", async () => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    render(withSettings(<EmulatorTestView />));

    expect(screen.queryByRole("heading", { name: "Local folder" })).toBeNull();
    expect(await screen.findByLabelText(/Drop or click to add a ROM or archive/)).toBeTruthy();
    expect(localFolderStoreMock.readLocalFolderMountStatus).not.toHaveBeenCalled();
    expect(localFolderIndexMock.indexLocalFolderRoms).not.toHaveBeenCalled();
  });
});

describe("kept replay cancellation", () => {
  it.each(["Stop", "unmount"])("discards a delayed replay after %s", async (cancel) => {
    stubObjectUrls();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    act(() => addEntry(entry()));
    keptRomMocks.listKeptRoms.mockResolvedValue([
      { gameId: "b".repeat(40), fileName: "next.nes", size: 3, status: "ready" },
    ]);
    let finish: ((source: KeptRomPlayback) => void) | undefined;
    keptRomMocks.readKeptRom.mockReturnValueOnce(
      new Promise<KeptRomPlayback>((resolve) => {
        finish = resolve;
      }),
    );
    const view = render(withSettings(<EmulatorTestView />));
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await waitFor(() => expect(keptRomMocks.readKeptRom).toHaveBeenCalledOnce());
    if (cancel === "Stop") fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
    else view.unmount();
    const dispose = vi.fn(async () => undefined);
    if (!finish) throw new Error("The replay did not request its source");
    await act(async () => finish?.({ file: new File(["ROM"], "next.nes"), dispose }));
    expect(getEmulatorSessionState().entries.some((game) => game.fileName === "next.nes")).toBe(false);
    expect(dispose).toHaveBeenCalledOnce();
  });
});

it("shows cleanup guidance for the worker's actual kept-ROM quota error", async () => {
  stubObjectUrls();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  keptRomMocks.listKeptRoms.mockResolvedValue([
    { gameId: "a".repeat(40), fileName: "other.nes", size: 1000, status: "ready" },
  ]);
  keptRomMocks.keepTestRom.mockRejectedValueOnce(await createKeptRomQuotaError());
  render(
    <RomWeaverSettingsProvider settings={{ keepTestedRomsEnabled: true }}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
  fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
    target: { files: [new File(["ROM"], "new.nes")] },
  });
  await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
  await act(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")?.contentWindow,
        data: { source: "rom-weaver-emulator", gameId: "b".repeat(40), kind: "game-started" },
      }),
    ),
  );
  expect(await screen.findByRole("button", { name: "Open Saves & storage" })).toBeTruthy();
});

it("offers no ROM reload for a save that did not fit, because the game still runs", async () => {
  stubObjectUrls();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  // happy-dom has no `window.origin`, which the save bridge checks on each message.
  vi.stubGlobal("origin", window.location.origin);
  vi.stubGlobal("indexedDB", {
    open: () => {
      throw new DOMException("The current transaction exceeded its quota limitations.", "QuotaExceededError");
    },
  });
  keptRomMocks.listKeptRoms.mockResolvedValue([
    { gameId: "a".repeat(40), fileName: "other.nes", size: 1000, status: "ready" },
  ]);
  render(withSettings(<EmulatorTestView />));
  fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
    target: { files: [new File(["ROM"], "game.nes")] },
  });
  await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy());
  const data = { data: new Uint8Array([9]), gameId: "b".repeat(40), kind: "save-state", source: "rom-weaver-emulator" };
  const source = document.querySelector("iframe")?.contentWindow;
  window.dispatchEvent(new MessageEvent("message", { data, origin: window.origin, source }));
  const notice = (await screen.findByText("Your last save could not be stored.")).closest(".notice") as HTMLElement;
  await within(notice).findByText(/Kept ROMs use/);
  keptRomMocks.listKeptRoms.mockResolvedValue([]);
  await act(async () => window.dispatchEvent(new Event("rom-weaver-kept-roms-changed")));
  await within(notice).findByText(/Kept ROMs use 0/);
  expect(within(notice).getByRole("button", { name: "Open Saves & storage" })).toBeTruthy();
  expect(within(notice).queryByRole("button", { name: "Try again" })).toBeNull();
});

it("shows storage recovery for a PBP storage-full failure whose message names no quota", async () => {
  stubObjectUrls();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  keptRomMocks.listKeptRoms.mockResolvedValue([
    { gameId: "a".repeat(40), fileName: "other.nes", size: 1000, status: "ready" },
  ]);
  loadRomMock.mockRejectedValueOnce(
    new RomWeaverError(
      "STORAGE_FULL",
      "There is not enough browser storage to prepare every PBP disc. Free browser storage and try again.",
    ),
  );
  render(withSettings(<EmulatorTestView />));
  fireEvent.change(screen.getByLabelText(/Drop or click to add a ROM or archive/), {
    target: { files: [new File(["ROM"], "game.nes")] },
  });
  expect(await screen.findByRole("button", { name: "Open Saves & storage" })).toBeTruthy();
  keptRomMocks.listKeptRoms.mockResolvedValue([]);
  await act(async () => window.dispatchEvent(new Event("rom-weaver-kept-roms-changed")));
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() => expect(loadRomMock).toHaveBeenCalledTimes(2));
});
