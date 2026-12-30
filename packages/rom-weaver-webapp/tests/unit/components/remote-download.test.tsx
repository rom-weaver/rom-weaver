// @vitest-environment happy-dom
/** A server file that a kept ROM holds plays from that copy, and each server list says which files those are. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rememberRemoteKept } from "../../../src/lib/remote/remote-kept.ts";
import { requestRemotePlay, takeRemotePlay } from "../../../src/lib/remote/remote-play-request.ts";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RemoteLibraryPanel } from "../../../src/public/react/remote-library-panel.tsx";
import { RemotePlayRequest } from "../../../src/public/react/remote-play-request-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const listRemoteFolder = vi.hoisted(() => vi.fn());
const listRemoteFiles = vi.hoisted(() => vi.fn());
const fetchRemoteFile = vi.hoisted(() => vi.fn());
const keptRoms = vi.hoisted(() => ({ listKeptRoms: vi.fn(), readKeptRom: vi.fn() }));
vi.mock("../../../src/lib/remote/remote-directory.ts", () => ({ listRemoteFiles, listRemoteFolder }));
vi.mock("../../../src/lib/remote/remote-file-fetch.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/remote/remote-file-fetch.ts")>()),
  fetchRemoteFile,
}));
vi.mock("../../../src/storage/browser/kept-roms.ts", () => keptRoms);

const GAME_ID = "a".repeat(40);
const entry = (path: string, size: number | null = 3, kind: "file" | "folder" = "file") => ({
  etag: '"1"',
  kind,
  modifiedAt: null,
  name: path.replace(/\/$/, "").split("/").at(-1) ?? "",
  path,
  size,
  url: `https://host.example/roms/${path}`,
});
const downloaded = new File(["NEW"], "a.nes");
const onPlay = vi.fn(async (_source: { file: File; kept: boolean }) => true as boolean);
const start = () => new AbortController().signal;
const view = (children: React.ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);
const keptCopy = (bytes: string) => ({ dispose: vi.fn(async () => undefined), file: new File([bytes], "a.nes") });

beforeEach(() => {
  saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/roms/", username: "" });
  fetchRemoteFile.mockResolvedValue({ cleanup: vi.fn(async () => undefined), file: downloaded });
  keptRoms.listKeptRoms.mockResolvedValue([{ gameId: GAME_ID, size: 3, status: "ready" }]);
});

afterEach(() => {
  cleanup();
  takeRemotePlay();
  localStorage.clear();
  sessionStorage.clear();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it("keeps downloading while the Emulator is hidden and still lets the user cancel on return", async () => {
  keptRoms.listKeptRoms.mockResolvedValue([]);
  fetchRemoteFile.mockImplementationOnce(
    (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", reject)),
  );
  requestRemotePlay(entry("a.nes"));
  const emulator = (active: boolean) => view(<EmulatorTestView active={active} />);
  const { rerender } = render(emulator(true));
  await screen.findByText(/Downloading a.nes/);
  const { signal, onProgress } = fetchRemoteFile.mock.calls[0][1];

  rerender(emulator(false));
  await act(() => onProgress({ loadedBytes: 2, totalBytes: 3 }));
  rerender(emulator(true));
  expect(screen.getByText(/Downloading a.nes: 2/)).toBeTruthy();
  expect(signal.aborted).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(signal.aborted).toBe(true);
  await waitFor(() => expect(screen.queryByText(/Downloading a.nes/)).toBeNull());
});

it("adds the ticked folder file, not the older one a search index holds", async () => {
  const current = { ...entry("a.nes"), etag: '"2"' };
  rememberRemoteKept(entry("a.nes"), GAME_ID);
  keptRoms.readKeptRom.mockResolvedValue(keptCopy("OLD"));
  listRemoteFolder.mockResolvedValue([current]);
  listRemoteFiles.mockResolvedValue({ files: [entry("a.nes")], folderCount: 1, truncated: false });
  const onPick = vi.fn();
  render(view(<RemoteLibraryPanel browseOnOpen picker={{ accept: ".nes", multiple: true, onPick }} />));

  fireEvent.click(await screen.findByRole("button", { name: "Select a.nes" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
  await screen.findByRole("button", { name: "Select a.nes" });
  fireEvent.click(screen.getByRole("button", { name: "Add 1 file" }));

  await waitFor(() => expect(onPick).toHaveBeenCalledWith([downloaded]));
  expect(fetchRemoteFile).toHaveBeenCalledWith(current.url, expect.anything());
});

describe("playing a server file that was kept", () => {
  const play = () => {
    rememberRemoteKept(entry("a.nes"), GAME_ID);
    requestRemotePlay(entry("a.nes"));
    return render(view(<RemotePlayRequest onPlay={onPlay} onPlayStart={start} />));
  };

  it("uses the kept copy without downloading", async () => {
    const copy = keptCopy("ROM");
    keptRoms.readKeptRom.mockResolvedValue(copy);
    onPlay.mockResolvedValue(true);

    play();

    await waitFor(() => expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ file: copy.file, kept: true })));
    expect(fetchRemoteFile).not.toHaveBeenCalled();
  });

  it("downloads again when another file took the copy's place", async () => {
    const copy = keptCopy("ARCHIVE");
    keptRoms.readKeptRom.mockResolvedValue(copy);

    play();

    await waitFor(() =>
      expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ file: downloaded, kept: false })),
    );
    expect(copy.dispose).toHaveBeenCalledOnce();
  });

  it("downloads again when the copy cannot be read", async () => {
    keptRoms.readKeptRom.mockRejectedValue(new Error("This kept ROM can't be read."));

    play();

    await waitFor(() =>
      expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ file: downloaded, kept: false })),
    );
  });

  it("says nothing when the read of the copy is cancelled", async () => {
    let signal: AbortSignal | undefined;
    keptRoms.readKeptRom.mockImplementation(
      (_gameId: string, abort: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal = abort;
          abort.addEventListener("abort", () => reject(abort.reason));
        }),
    );
    const parent = new AbortController();
    rememberRemoteKept(entry("a.nes"), GAME_ID);
    requestRemotePlay(entry("a.nes"));
    const { container } = render(view(<RemotePlayRequest onPlay={onPlay} onPlayStart={() => parent.signal} />));
    await waitFor(() => expect(signal).toBeDefined());

    parent.abort();
    await new Promise((done) => setTimeout(done, 0));

    expect(container.textContent).toBe("");
    expect(fetchRemoteFile).not.toHaveBeenCalled();
  });
});

describe("a failed server play", () => {
  it("is reported until the player holds another game", async () => {
    fetchRemoteFile.mockRejectedValue(new Error("offline"));
    requestRemotePlay(entry("a.nes"));
    const request = (gameId?: string) =>
      view(<RemotePlayRequest gameId={gameId} onPlay={onPlay} onPlayStart={start} />);
    const { rerender } = render(request());
    expect(await screen.findByText("offline")).toBeTruthy();

    rerender(request("local-game"));

    expect(screen.queryByText("offline")).toBeNull();
  });
});

describe("the server list", () => {
  it("marks only the file whose copy is kept, reading the records once for the list", async () => {
    rememberRemoteKept(entry("a.nes"), GAME_ID);
    // The same game as an archive, whose copy the one above replaced.
    rememberRemoteKept(entry("a.zip", 9), GAME_ID);
    listRemoteFolder.mockResolvedValue([entry("a.nes"), entry("a.zip", 9), entry("b.nes"), entry("c.nes")]);
    const reads = vi.spyOn(window.localStorage, "getItem");
    render(view(<RemoteLibraryPanel browseOnOpen />));
    await waitFor(() => expect(screen.getAllByText("On this device")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Open a.nes" }).textContent).toContain("On this device");
    reads.mockClear();

    // Typing draws the panel again, which MUST NOT parse the records for each row.
    const box = screen.getByRole("searchbox", { name: "Search all folders" });
    listRemoteFiles.mockReturnValue(new Promise(() => undefined));
    fireEvent.change(box, { target: { value: "a" } });
    fireEvent.change(box, { target: { value: "" } });

    expect(reads.mock.calls.filter(([key]) => key === "rom-weaver-remote-kept")).toHaveLength(0);
  });

  it("leaves a search when the visitor goes up a folder", async () => {
    listRemoteFolder.mockResolvedValue([entry("gba/", null, "folder")]);
    listRemoteFiles.mockResolvedValue({ files: [], folders: 1, skipped: 0, truncated: false });
    render(view(<RemoteLibraryPanel browseOnOpen />));
    fireEvent.click(await screen.findByRole("button", { name: "Open gba" }));
    const up = await screen.findByRole("button", { name: "Up one folder" });
    await waitFor(() => expect((up as HTMLButtonElement).disabled).toBe(false));
    const box = screen.getByRole("searchbox", { name: "Search all folders" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "zelda" } });

    fireEvent.click(up);

    expect(box.value).toBe("");
    await waitFor(() => expect(listRemoteFolder).toHaveBeenLastCalledWith(expect.anything(), "", expect.anything()));
  });
});
