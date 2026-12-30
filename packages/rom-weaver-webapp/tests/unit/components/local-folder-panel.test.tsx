// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalFolderPanel } from "../../../src/public/react/local-folder-panel.tsx";
import type { LocalFolderRomEntry } from "../../../src/storage/browser/local-folder-index.ts";
import type {
  LocalFolderMountRecord,
  LocalFolderMountStatus,
} from "../../../src/storage/browser/local-folder-store.ts";

const storeMock = vi.hoisted(() => ({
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
const indexMock = vi.hoisted(() => ({ indexLocalFolderRoms: vi.fn() }));
const saveSyncMock = vi.hoisted(() => ({
  clearLocalFolderSyncNotice: vi.fn(),
  readLocalFolderSyncNotice: vi.fn(),
  subscribeLocalFolderSyncNotice: vi.fn(),
  syncAllMappedLocalFolderSaves: vi.fn(),
}));
const noticeState = vi.hoisted(() => {
  let current: {
    at: number;
    fileName?: string;
    kind: "conflict" | "error" | "permission-needed" | "synced";
    messageId: string;
    values?: Record<string, unknown>;
    saveId?: string;
  } | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  return {
    clear: () => {
      current = null;
      emit();
    },
    get: () => current,
    reset: () => {
      current = null;
    },
    set: (next: typeof current) => {
      current = next;
      emit();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("../../../src/storage/browser/local-folder-store.ts", () => storeMock);
vi.mock("../../../src/storage/browser/local-folder-index.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/local-folder-index.ts")>()),
  indexLocalFolderRoms: indexMock.indexLocalFolderRoms,
}));
vi.mock("../../../src/storage/browser/local-folder-save-sync.ts", () => ({
  clearLocalFolderSyncNotice: () => noticeState.clear(),
  readLocalFolderSyncNotice: () => noticeState.get(),
  subscribeLocalFolderSyncNotice: (listener: () => void) => noticeState.subscribe(listener),
  syncAllMappedLocalFolderSaves: saveSyncMock.syncAllMappedLocalFolderSaves,
}));

let currentStatus: LocalFolderMountStatus;

const fakeHandle = (name: string) => ({ kind: "directory", name }) as unknown as FileSystemDirectoryHandle;

const mountRecord = (overrides: Partial<LocalFolderMountRecord> = {}): LocalFolderMountRecord => ({
  version: 1,
  romsHandle: fakeHandle("roms"),
  romsFolderName: "My ROMs",
  savesSyncEnabled: false,
  updatedAt: 1,
  ...overrides,
});

const mountedStatus = (
  overrides: {
    mount?: Partial<LocalFolderMountRecord>;
    romsPermission?: "denied" | "granted" | "prompt";
    savesPermission?: "denied" | "granted" | "prompt" | null;
  } = {},
): LocalFolderMountStatus => ({
  kind: "mounted",
  mount: mountRecord(overrides.mount),
  romsPermission: overrides.romsPermission ?? "granted",
  savesPermission: overrides.savesPermission === undefined ? null : overrides.savesPermission,
});

const makeEntry = (name: string, folder = "", handle?: Partial<FileSystemFileHandle>): LocalFolderRomEntry => ({
  folder,
  handle: (handle ?? { getFile: vi.fn(async () => new File([new Uint8Array([1])], name)) }) as FileSystemFileHandle,
  name,
  relativePath: `${folder}${name}`,
  stemCollision: false,
});

const emptyIndex = { entries: [] as LocalFolderRomEntry[], truncatedByDepth: false, truncatedByFiles: false };

const enableLocalFolderSupport = () => {
  Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: vi.fn() });
  vi.stubGlobal("indexedDB", {});
  vi.stubGlobal("navigator", { locks: {} });
};

beforeEach(() => {
  vi.clearAllMocks();
  noticeState.reset();
  currentStatus = { kind: "none" };
  enableLocalFolderSupport();
  storeMock.readLocalFolderMountStatus.mockImplementation(async () => currentStatus);
  storeMock.pickLocalRomsDirectory.mockResolvedValue(null);
  storeMock.pickLocalSavesDirectory.mockResolvedValue(null);
  storeMock.clearLocalFolderSavesHandle.mockResolvedValue(undefined);
  storeMock.forgetLocalFolderMount.mockResolvedValue(undefined);
  storeMock.reconnectLocalFolder.mockResolvedValue({ romsPermission: "granted", savesPermission: null });
  storeMock.reconnectLocalSavesFolder.mockResolvedValue("granted");
  indexMock.indexLocalFolderRoms.mockResolvedValue(emptyIndex);
  saveSyncMock.clearLocalFolderSyncNotice.mockImplementation(() => noticeState.clear());
  saveSyncMock.readLocalFolderSyncNotice.mockImplementation(() => noticeState.get());
  saveSyncMock.subscribeLocalFolderSyncNotice.mockImplementation((listener: () => void) =>
    noticeState.subscribe(listener),
  );
  saveSyncMock.syncAllMappedLocalFolderSaves.mockResolvedValue({
    conflictFiles: [],
    status: "synced",
    syncedCount: 1,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "showDirectoryPicker");
});

describe("LocalFolderPanel", () => {
  it("renders nothing and touches no storage or listeners when local folders are unsupported", () => {
    Reflect.deleteProperty(window, "showDirectoryPicker");
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });
    const addEventListener = vi.spyOn(window, "addEventListener");
    const { container } = render(<LocalFolderPanel />);

    expect(container.firstChild).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(storeMock.readLocalFolderMountStatus).not.toHaveBeenCalled();
    expect(indexMock.indexLocalFolderRoms).not.toHaveBeenCalled();
    expect(saveSyncMock.subscribeLocalFolderSyncNotice).not.toHaveBeenCalled();
    expect(addEventListener.mock.calls.filter(([type]) => type === "focus")).toHaveLength(0);
    expect(addEventListener.mock.calls.filter(([type]) => type === storeMock.LOCAL_FOLDER_CHANGED_EVENT)).toHaveLength(
      0,
    );
  });

  it("renders empty during server prerender so client hydration matches", () => {
    expect(renderToString(<LocalFolderPanel />)).toBe("");
  });

  it("mounts and forgets a ROMs folder", async () => {
    const mount = mountRecord();
    storeMock.pickLocalRomsDirectory.mockImplementation(async () => {
      currentStatus = { kind: "mounted", mount, romsPermission: "granted", savesPermission: null };
      return mount;
    });
    storeMock.forgetLocalFolderMount.mockImplementation(async () => {
      currentStatus = { kind: "none" };
    });
    render(<LocalFolderPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Choose ROMs folder" }));
    expect(storeMock.pickLocalRomsDirectory).toHaveBeenCalledOnce();
    expect(await screen.findByText("ROMs folder: My ROMs")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change folder" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forget folder" })).toBeTruthy();
    expect(await screen.findByText("No playable ROMs found in this folder.")).toBeTruthy();
    await waitFor(() => expect(indexMock.indexLocalFolderRoms).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Forget folder" }));
    await waitFor(() => expect(storeMock.forgetLocalFolderMount).toHaveBeenCalledOnce());
    expect(await screen.findByRole("button", { name: "Choose ROMs folder" })).toBeTruthy();
  });

  it("re-verifies permission on return visits and reconnects only on click", async () => {
    const mount = mountRecord({ savesFolderName: "Saves", savesHandle: fakeHandle("saves"), savesSyncEnabled: true });
    currentStatus = { kind: "mounted", mount, romsPermission: "prompt", savesPermission: "prompt" };
    render(<LocalFolderPanel />);

    expect(await screen.findByText("Select Reconnect folder to allow access to this folder again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reconnect folder" })).toBeTruthy();
    expect(storeMock.readLocalFolderMountStatus).toHaveBeenCalled();
    expect(storeMock.reconnectLocalFolder).not.toHaveBeenCalled();
    expect(indexMock.indexLocalFolderRoms).not.toHaveBeenCalled();

    storeMock.reconnectLocalFolder.mockImplementation(async () => {
      currentStatus = { kind: "mounted", mount, romsPermission: "granted", savesPermission: "prompt" };
      return { romsPermission: "granted", savesPermission: "prompt" };
    });
    fireEvent.click(screen.getByRole("button", { name: "Reconnect folder" }));

    await waitFor(() => expect(storeMock.reconnectLocalFolder).toHaveBeenCalledWith({ includeSaves: true }));
    await waitFor(() => expect(indexMock.indexLocalFolderRoms).toHaveBeenCalled());
  });

  it("sets up, toggles, reconnects, and syncs a saves subfolder", async () => {
    const mount = mountRecord();
    currentStatus = { kind: "mounted", mount, romsPermission: "granted", savesPermission: null };
    render(<LocalFolderPanel />);
    const savesHandle = fakeHandle("saves");
    storeMock.pickLocalSavesDirectory.mockImplementation(async (romsHandle: FileSystemDirectoryHandle) => {
      expect(romsHandle).toBe(mount.romsHandle);
      const next = { ...mount, savesFolderName: "Saves", savesHandle, savesSyncEnabled: true };
      currentStatus = { kind: "mounted", mount: next, romsPermission: "granted", savesPermission: "granted" };
      return next;
    });
    storeMock.setLocalFolderSavesSyncEnabled.mockImplementation(async (enabled: boolean) => {
      if (currentStatus.kind === "mounted") {
        currentStatus = {
          ...currentStatus,
          mount: { ...currentStatus.mount, savesSyncEnabled: enabled },
        };
        return currentStatus.mount;
      }
      return null;
    });

    fireEvent.click(await screen.findByRole("button", { name: "Choose saves folder" }));
    await waitFor(() => expect(storeMock.pickLocalSavesDirectory).toHaveBeenCalledWith(mount.romsHandle));
    expect(await screen.findByText("Saves folder: Saves")).toBeTruthy();
    const checkbox = screen.getByRole("checkbox", { name: "Sync saves with this folder" });
    expect((checkbox as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(checkbox);
    await waitFor(() => expect(storeMock.setLocalFolderSavesSyncEnabled).toHaveBeenCalledWith(false));
    await waitFor(() =>
      expect((screen.getByRole("checkbox", { name: "Sync saves with this folder" }) as HTMLInputElement).checked).toBe(
        false,
      ),
    );
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: "Sync saves with this folder" }));
    await waitFor(() => expect(storeMock.setLocalFolderSavesSyncEnabled).toHaveBeenCalledWith(true));
    if (currentStatus.kind === "mounted") {
      currentStatus = { ...currentStatus, savesPermission: "prompt" };
    }
    fireEvent(window, new Event("focus"));
    expect(await screen.findByText("Select Reconnect saves folder to resume syncing saves to disk.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);

    storeMock.reconnectLocalSavesFolder.mockImplementation(async () => {
      if (currentStatus.kind === "mounted") {
        currentStatus = { ...currentStatus, savesPermission: "granted" };
      }
      return "granted";
    });
    fireEvent.click(screen.getByRole("button", { name: "Reconnect saves folder" }));
    await waitFor(() => expect(storeMock.reconnectLocalSavesFolder).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByText("Select Reconnect saves folder to resume syncing saves to disk.")).toBeNull(),
    );
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(false),
    );

    saveSyncMock.syncAllMappedLocalFolderSaves.mockImplementation(async () => {
      noticeState.set({ at: 1, kind: "synced", messageId: "ui.localFolder.sync.synced", values: { count: 1 } });
      return { conflictFiles: [], status: "synced", syncedCount: 1 };
    });
    fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    await waitFor(() => expect(saveSyncMock.syncAllMappedLocalFolderSaves).toHaveBeenCalledOnce());
    expect(await screen.findByText("Synced saves for 1 game.")).toBeTruthy();
  });

  it("changes and disconnects a saves folder", async () => {
    const firstSaves = fakeHandle("first");
    const mount = mountRecord({ savesFolderName: "First", savesHandle: firstSaves, savesSyncEnabled: true });
    currentStatus = { kind: "mounted", mount, romsPermission: "granted", savesPermission: "granted" };
    render(<LocalFolderPanel />);
    expect(await screen.findByText("Saves folder: First")).toBeTruthy();

    const secondSaves = fakeHandle("second");
    storeMock.pickLocalSavesDirectory.mockImplementation(async () => {
      const next = { ...mount, savesFolderName: "Second", savesHandle: secondSaves };
      currentStatus = { kind: "mounted", mount: next, romsPermission: "granted", savesPermission: "granted" };
      return next;
    });
    fireEvent.click(screen.getByRole("button", { name: "Change saves folder" }));
    await waitFor(() => expect(storeMock.pickLocalSavesDirectory).toHaveBeenCalledWith(mount.romsHandle));
    expect(await screen.findByText("Saves folder: Second")).toBeTruthy();

    storeMock.clearLocalFolderSavesHandle.mockImplementation(async () => {
      currentStatus = {
        kind: "mounted",
        mount: mountRecord({ romsFolderName: "My ROMs" }),
        romsPermission: "granted",
        savesPermission: null,
      };
    });
    fireEvent.click(screen.getByRole("button", { name: "Disconnect saves folder" }));
    await waitFor(() => expect(storeMock.clearLocalFolderSavesHandle).toHaveBeenCalledOnce());
    expect(await screen.findByRole("button", { name: "Choose saves folder" })).toBeTruthy();
  });

  it("searches and filters indexed ROMs, shows 200 rows at a time, and offers Show more", async () => {
    const entries = [
      makeEntry("Needle Quest.gb"),
      ...Array.from({ length: 204 }, (_, index) => makeEntry(`Other ${index}.gb`)),
    ];
    indexMock.indexLocalFolderRoms.mockResolvedValue({
      entries,
      truncatedByDepth: false,
      truncatedByFiles: false,
    });
    currentStatus = mountedStatus();
    render(<LocalFolderPanel />);

    expect((await screen.findAllByRole("button", { name: "Play" })).length).toBe(200);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect((await screen.findAllByRole("button", { name: "Play" })).length).toBe(205);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();

    const search = screen.getByRole("searchbox", { name: "Search this folder" });
    fireEvent.change(search, { target: { value: "Needle" } });
    expect(await screen.findAllByRole("button", { name: "Play" })).toHaveLength(1);
    expect(screen.getByText("Needle Quest.gb")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();

    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(await screen.findByText("No ROMs match your search.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect((await screen.findAllByRole("button", { name: "Play" })).length).toBe(200);
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });

  it("shows depth and file truncation notices", async () => {
    indexMock.indexLocalFolderRoms.mockResolvedValue({
      entries: [],
      truncatedByDepth: true,
      truncatedByFiles: true,
    });
    currentStatus = mountedStatus();
    render(<LocalFolderPanel />);

    expect(await screen.findByText(/Subfolders deeper than 6 levels are not listed\./)).toBeTruthy();
    expect(screen.getByText(/Only the first 10,?000 playable files are listed\./)).toBeTruthy();
  });

  it("plays an indexed ROM and explains missing files or expired permission", async () => {
    const order: string[] = [];
    const file = new File([new Uint8Array([1, 2, 3])], "Game.gb");
    const handle = {
      getFile: vi.fn(async () => {
        order.push("getFile");
        return file;
      }),
    };
    const entry = makeEntry("Game.gb", "", handle);
    const onPlay = vi.fn(async () => {
      order.push("onPlay");
      return true;
    });
    const onPlayStart = vi.fn(() => {
      order.push("start");
      return new AbortController().signal;
    });
    indexMock.indexLocalFolderRoms.mockResolvedValue({ ...emptyIndex, entries: [entry] });
    currentStatus = mountedStatus();
    render(<LocalFolderPanel onPlay={onPlay} onPlayStart={onPlayStart} />);

    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await waitFor(() => expect(onPlay).toHaveBeenCalledWith({ entry, file }));
    expect(order).toEqual(["start", "getFile", "onPlay"]);

    handle.getFile.mockRejectedValueOnce(new DOMException("gone", "NotFoundError"));
    onPlay.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(
      await screen.findByText("That file is no longer in the folder. Refresh the list and try again."),
    ).toBeTruthy();
    expect(onPlay).not.toHaveBeenCalled();

    handle.getFile.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(await screen.findByText("Access to the folder expired. Reconnect folder and try again.")).toBeTruthy();
    expect(onPlay).not.toHaveBeenCalled();
  });

  it("renders compact management mode without the ROM list and shows sync notices", async () => {
    const mount = mountRecord({
      savesFolderName: "Saves",
      savesHandle: fakeHandle("saves"),
      savesSyncEnabled: true,
    });
    currentStatus = { kind: "mounted", mount, romsPermission: "granted", savesPermission: "granted" };
    noticeState.set({
      at: 1,
      kind: "permission-needed",
      messageId: "ui.localFolder.sync.reconnectToResume",
    });
    render(<LocalFolderPanel compact onPlay={vi.fn()} />);

    expect(await screen.findByText("ROMs folder: My ROMs")).toBeTruthy();
    expect(screen.getByText("Saves folder: Saves")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change folder" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forget folder" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh folder" })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "Search this folder" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(indexMock.indexLocalFolderRoms).not.toHaveBeenCalled();

    const notice = screen.getByText("Reconnect your saves folder to resume syncing saves to disk.").closest(".notice");
    expect(notice).toBeTruthy();
    storeMock.reconnectLocalSavesFolder.mockResolvedValueOnce("denied");
    fireEvent.click(within(notice as HTMLElement).getByRole("button", { name: "Reconnect saves folder" }));
    await waitFor(() => expect(storeMock.reconnectLocalSavesFolder).toHaveBeenCalledOnce());

    fireEvent.click(within(notice as HTMLElement).getByRole("button", { name: "Dismiss" }));
    await waitFor(() =>
      expect(screen.queryByText("Reconnect your saves folder to resume syncing saves to disk.")).toBeNull(),
    );
  });

  it("clears a permission-needed notice once saves permission is re-granted while preserving conflict notices", async () => {
    const mount = mountRecord({
      savesFolderName: "Saves",
      savesHandle: fakeHandle("saves"),
      savesSyncEnabled: true,
    });
    currentStatus = { kind: "mounted", mount, romsPermission: "granted", savesPermission: "prompt" };
    noticeState.set({
      at: 1,
      kind: "permission-needed",
      messageId: "ui.localFolder.sync.reconnectToResume",
    });
    render(<LocalFolderPanel compact />);

    const notice = (await screen.findByText("Reconnect your saves folder to resume syncing saves to disk.")).closest(
      ".notice",
    );
    fireEvent.click(within(notice as HTMLElement).getByRole("button", { name: "Reconnect saves folder" }));
    await waitFor(() =>
      expect(screen.queryByText("Reconnect your saves folder to resume syncing saves to disk.")).toBeNull(),
    );

    noticeState.set({
      at: 2,
      kind: "conflict",
      messageId: "ui.localFolder.sync.allDiverged",
      values: { fileNames: "game.srm" },
    });
    expect(await screen.findByText("Skipped overwriting diverged disk saves: game.srm.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect saves folder" }));
    await waitFor(() => expect(storeMock.reconnectLocalSavesFolder).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Skipped overwriting diverged disk saves: game.srm.")).toBeTruthy();
  });

  it("shows unreadable records with a Forget action", async () => {
    currentStatus = { kind: "unreadable" };
    render(<LocalFolderPanel />);
    expect(await screen.findByText("This local folder record can't be read by this app version.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forget folder" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose ROMs folder" })).toBeNull();
  });
});
