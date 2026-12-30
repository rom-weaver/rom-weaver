// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RemoteFetchError } from "../../../src/lib/remote/remote-file-fetch.ts";
import { clearRemoteChoice, takeRemotePlay } from "../../../src/lib/remote/remote-play-request.ts";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { RemoteLibraryPanel } from "../../../src/public/react/remote-library-panel.tsx";
import { RemotePlayRequest } from "../../../src/public/react/remote-play-request-view.tsx";
import { RemoteServerSettings } from "../../../src/public/react/remote-server-settings.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { RemoteChoiceHost } from "./remote-choice-host.tsx";

const listRemoteFolder = vi.hoisted(() => vi.fn());
const fetchRemoteFile = vi.hoisted(() => vi.fn());
const listRemoteFiles = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/remote/remote-directory.ts", () => ({ listRemoteFiles, listRemoteFolder }));
vi.mock("../../../src/lib/remote/remote-file-fetch.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/remote/remote-file-fetch.ts")>()),
  fetchRemoteFile,
}));

const entry = (path: string, kind: "file" | "folder" = "file") => ({
  etag: null,
  kind,
  modifiedAt: null,
  name: path.replace(/\/$/, "").split("/").at(-1),
  path,
  size: kind === "file" ? 3 : null,
  url: `https://host.example/roms/${path}`,
});
const onPlay = vi.fn(async (_source: { file: File; dispose: () => Promise<void> }) => true as boolean);
const renderPanel = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <RemoteLibraryPanel />
      <RemoteChoiceHost />
      <RemotePlayRequest onPlay={onPlay} onPlayStart={() => new AbortController().signal} />
      <RemoteServerSettings />
    </RomWeaverSettingsProvider>,
  );
const connect = () => {
  fireEvent.change(screen.getByLabelText("Folder address (https://…)"), {
    target: { value: "https://host.example/roms/" },
  });
  fireEvent.change(screen.getByLabelText("User name"), { target: { value: "ash" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pikachu" } });
  fireEvent.click(screen.getByRole("button", { name: "Browse" }));
};
const authorization = `Basic ${btoa("ash:pikachu")}`;
const emulate = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}` }));
  fireEvent.click(await screen.findByRole("button", { name: /Emulate/ }));
};

beforeEach(() => {
  listRemoteFolder.mockResolvedValue([entry("gba/", "folder"), entry("a.nes"), entry("notes.txt"), entry("disc.cue")]);
});

afterEach(() => {
  cleanup();
  clearRemoteChoice();
  takeRemotePlay();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe("RemoteLibraryPanel", () => {
  it("adds ticked files in list order when the search hides some of them", async () => {
    const files = [entry("01.ips"), entry("02.ips")];
    listRemoteFolder.mockResolvedValue(files);
    listRemoteFiles.mockResolvedValue({ files, folderCount: 1, truncated: false });
    fetchRemoteFile.mockImplementation(async (url: string) => ({
      cleanup: async () => undefined,
      file: new File(["ips"], url.split("/").at(-1) ?? ""),
    }));
    saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/roms/", username: "" });
    const onPick = vi.fn();
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <RemoteLibraryPanel browseOnOpen picker={{ accept: ".ips", multiple: true, onPick }} />
      </RomWeaverSettingsProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Select 01.ips" }));
    fireEvent.click(screen.getByRole("button", { name: "Select 02.ips" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "02" } });
    await screen.findByRole("button", { name: "Select 02.ips" });
    expect(screen.queryByRole("button", { name: "Select 01.ips" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add 2 files" }));

    await waitFor(() => expect(onPick).toHaveBeenCalled());
    expect(onPick.mock.calls[0]?.[0].map((file: File) => file.name)).toEqual(["01.ips", "02.ips"]);
  });

  it("lists folders, ROMs, and patches, and keeps the password out of local storage", async () => {
    renderPanel();
    connect();

    expect(await screen.findByText("a.nes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open gba" })).toBeTruthy();
    expect(screen.queryByText("notes.txt")).toBeNull();
    expect(screen.queryByText("disc.cue")).toBeNull();
    expect(listRemoteFolder).toHaveBeenCalledWith(
      { authorization, kind: "webdav", rootUrl: "https://host.example/roms/" },
      "",
      expect.any(AbortSignal),
    );
    expect(localStorage.getItem("rom-weaver-remote-server")).not.toContain("pikachu");
    expect(sessionStorage.getItem("rom-weaver-remote-server-password")).toBe("pikachu");
  });

  it("does not contact a saved server until asked, and forgets it", async () => {
    renderPanel();
    connect();
    await screen.findByText("a.nes");
    cleanup();
    listRemoteFolder.mockClear();

    renderPanel();
    expect(listRemoteFolder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Forget server" }));

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(screen.queryByRole("button", { name: "Browse" })).toBeNull();
  });

  it("shows only once a server is set up, and opens Settings to change it", () => {
    const opened = vi.fn();
    const listener = (event: Event) => opened((event as CustomEvent<string>).detail);
    window.addEventListener("rom-weaver-open-settings", listener);
    renderPanel();
    expect(screen.queryByRole("button", { name: "Change server" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Folder address (https://…)"), {
      target: { value: "https://host.example/roms/" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change server" }));

    expect(opened.mock.calls).toEqual([["remote-server-kind"]]);
    window.removeEventListener("rom-weaver-open-settings", listener);
  });

  it("offers the way back from a folder with nothing to play", async () => {
    renderPanel();
    connect();
    listRemoteFolder.mockResolvedValue([]);

    fireEvent.click(await screen.findByRole("button", { name: "Open gba" }));

    expect(await screen.findByText("No ROMs or patches here")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to your server" }));
    await waitFor(() => expect(listRemoteFolder).toHaveBeenLastCalledWith(expect.anything(), "", expect.anything()));
  });

  it("keeps the saved address while a new one is unfinished", () => {
    renderPanel();
    const address = screen.getByLabelText("Folder address (https://…)");
    fireEvent.change(address, { target: { value: "https://host.example/roms/" } });
    fireEvent.change(address, { target: { value: "https:" } });
    fireEvent.blur(address);

    expect(screen.getByRole("alert").textContent).toContain("not saved");
    expect(localStorage.getItem("rom-weaver-remote-server")).toContain("https://host.example/roms/");
  });

  it("downloads a file with the sign-in and hands it to the player", async () => {
    const file = new File(["ROM"], "a.nes");
    const dispose = vi.fn(async () => undefined);
    fetchRemoteFile.mockResolvedValue({ cleanup: dispose, file });
    renderPanel();
    connect();

    await emulate("a.nes");

    await waitFor(() => expect(onPlay).toHaveBeenCalledWith({ dispose, entry: entry("a.nes"), file, kept: false }));
    expect(fetchRemoteFile).toHaveBeenCalledWith(
      "https://host.example/roms/a.nes",
      expect.objectContaining({ authorization, fallbackFileName: "a.nes" }),
    );
    expect(dispose).not.toHaveBeenCalled();
  });

  it("frees a download that the player does not take", async () => {
    const dispose = vi.fn(async () => undefined);
    fetchRemoteFile.mockResolvedValue({ cleanup: dispose, file: new File(["ROM"], "a.nes") });
    onPlay.mockResolvedValueOnce(false);
    renderPanel();
    connect();

    await emulate("a.nes");

    await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  });

  it("explains a server that blocks the request", async () => {
    listRemoteFolder.mockRejectedValue(new RemoteFetchError("blocked", "https://host.example/roms/", "blocked"));
    renderPanel();
    connect();

    expect(await screen.findByText(/allows this site \(CORS\)/)).toBeTruthy();
  });
});
