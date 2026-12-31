// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRemoteIndex } from "../../../src/lib/remote/remote-index.ts";
import {
  clearRemoteChoice,
  readRemoteChoice,
  readRemotePlay,
  takeRemotePlay,
} from "../../../src/lib/remote/remote-play-request.ts";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { RemoteGameFiles } from "../../../src/public/react/remote-game-files.tsx";
import { RemoteLibraryPanel } from "../../../src/public/react/remote-library-panel.tsx";
import { RemotePlayRequest } from "../../../src/public/react/remote-play-request-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type { RomLookupResult } from "../../../src/public/react/use-rom-lookup.ts";
import { Masthead } from "../../../src/webapp/components/shell.tsx";
import type { WorkflowTab } from "../../../src/webapp/components/shell.tsx";
import { RemoteChoiceHost } from "./remote-choice-host.tsx";

const directory = vi.hoisted(() => ({ listRemoteFiles: vi.fn(), listRemoteFolder: vi.fn() }));
const fetchRemoteFile = vi.hoisted(() => vi.fn());
const identify = vi.hoisted(() => ({ lookupExpectedRom: vi.fn(), searchExpectedRomTitles: vi.fn() }));
vi.mock("../../../src/lib/remote/remote-directory.ts", () => directory);
vi.mock("../../../src/lib/remote/remote-file-fetch.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/remote/remote-file-fetch.ts")>()),
  fetchRemoteFile,
}));
vi.mock("../../../src/lib/apply/expected-rom-lookup.ts", () => identify);

const entry = (path: string) => ({
  etag: null,
  kind: "file" as const,
  modifiedAt: null,
  name: path.split("/").at(-1) ?? "",
  path,
  size: 3,
  url: `https://host.example/roms/${path}`,
});
const DISC_1 = "psx/Metal Gear Solid (USA) (Disc 1).chd";
const DISC_2 = "psx/Metal Gear Solid (USA) (Disc 2).chd";
const tree = { files: [entry(DISC_1), entry(DISC_2), entry("nes/Contra (USA).nes")], skipped: 0, truncated: false };

const withSettings = (children: React.ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);

beforeEach(() => {
  saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/roms/", username: "" });
  directory.listRemoteFiles.mockResolvedValue({ ...tree, folders: 2 });
  identify.searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [] });
});

afterEach(() => {
  cleanup();
  resetRemoteIndex();
  takeRemotePlay();
  clearRemoteChoice();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe("searching the server browser", () => {
  const search = (text: string) =>
    fireEvent.change(screen.getByRole("searchbox", { name: "Search all folders" }), { target: { value: text } });

  it("downloads search ticks in folder-list name order, not in result order", async () => {
    const files = [entry("nes/a.bin"), entry("z.nes")];
    directory.listRemoteFiles.mockResolvedValue({ ...tree, files });
    fetchRemoteFile.mockResolvedValue({ cleanup: vi.fn(), file: new File(["ROM"], "game") });
    render(withSettings(<RemoteLibraryPanel picker={{ multiple: true, onPick: vi.fn() }} />));

    search("nes");
    fireEvent.click(await screen.findByRole("button", { name: "Select a.bin" }));
    fireEvent.click(screen.getByRole("button", { name: "Select z.nes" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 files" }));

    await waitFor(() => expect(fetchRemoteFile).toHaveBeenCalledTimes(2));
    expect(fetchRemoteFile.mock.calls.map(([url]) => url)).toEqual([files[0].url, files[1].url]);
  });

  it("reads every folder once and plays a match", async () => {
    const file = new File(["ROM"], "Contra (USA).nes");
    fetchRemoteFile.mockResolvedValue({ cleanup: vi.fn(async () => undefined), file });
    const onPlay = vi.fn(async () => true);
    render(
      withSettings(
        <>
          <RemoteLibraryPanel />
          <RemoteChoiceHost />
          <RemotePlayRequest onPlay={onPlay} onPlayStart={() => new AbortController().signal} />
        </>,
      ),
    );
    expect(directory.listRemoteFiles).not.toHaveBeenCalled();

    search("contra");
    fireEvent.click(await screen.findByRole("button", { name: "Open Contra (USA).nes" }));
    fireEvent.click(await screen.findByRole("button", { name: /Emulate/ }));

    await waitFor(() => expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ file, kept: false })));
    expect(screen.getByText("Matches in all folders: 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Metal Gear Solid (USA) (Disc 1).chd" })).toBeNull();
    search("metal");
    expect(screen.getByText("Matches in all folders: 2")).toBeTruthy();
    expect(directory.listRemoteFiles).toHaveBeenCalledTimes(1);
  });

  it("stays cancelled until the visitor asks for the search again", async () => {
    directory.listRemoteFiles.mockReturnValue(new Promise(() => undefined));
    render(withSettings(<RemoteLibraryPanel />));

    search("contra");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await act(() => new Promise((done) => setTimeout(done, 400)));

    expect(screen.getByRole("button", { name: "Search your server" })).toBeTruthy();
    expect(directory.listRemoteFiles).toHaveBeenCalledTimes(1);
  });

  it("says when nothing matches, and clears the search", async () => {
    render(withSettings(<RemoteLibraryPanel />));

    search("zelda");

    expect(await screen.findByText('No files match "zelda"')).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Clear search" }).at(-1) as HTMLElement);
    expect(screen.getByRole("button", { name: "Browse" })).toBeTruthy();
  });
});

describe("Identify's server files", () => {
  const lookup = {
    checks: { checksums: {} },
    foundBy: "name",
    identification: {
      matches: [{ name: "Metal Gear Solid (USA) (Disc 1)", platform: "Sony PlayStation" }],
      status: "matched",
    },
    discs: [{ match: { name: "Metal Gear Solid (USA) (Disc 2)" } }],
  } as unknown as RomLookupResult;

  it("searches on request and offers each disc", async () => {
    render(withSettings(<RemoteGameFiles lookup={lookup} />));
    expect(directory.listRemoteFiles).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Search your server" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Metal Gear Solid (USA) (Disc 2).chd" }));

    expect(readRemoteChoice()).toEqual(entry(DISC_2));
    expect(screen.getByText("Disc 1")).toBeTruthy();
    expect(screen.queryByText("Contra (USA).nes")).toBeNull();
  });

  it("leaves the matches alone while another read reports progress", async () => {
    const files = [...tree.files];
    const filter = vi.spyOn(files, "filter");
    directory.listRemoteFiles.mockResolvedValueOnce({ ...tree, files, folders: 2 });
    let report: (progress: { files: number; folders: number }) => void = () => undefined;
    directory.listRemoteFiles.mockImplementationOnce((_source, options) => {
      report = options.onProgress;
      return new Promise(() => undefined);
    });
    render(withSettings(<RemoteGameFiles lookup={lookup} />));
    fireEvent.click(screen.getByRole("button", { name: "Search your server" }));
    fireEvent.click(await screen.findByRole("button", { name: "Read the folders again" }));
    const matched = filter.mock.calls.length;

    act(() => report({ files: 1, folders: 1 }));
    act(() => report({ files: 2, folders: 2 }));

    expect(matched).toBeGreaterThan(0);
    expect(filter.mock.calls.length).toBe(matched);
  });

  it("says when reading the folders again fails", async () => {
    directory.listRemoteFiles.mockResolvedValueOnce({ ...tree, folders: 2 });
    directory.listRemoteFiles.mockRejectedValueOnce(new Error("offline"));
    render(withSettings(<RemoteGameFiles lookup={lookup} />));
    fireEvent.click(screen.getByRole("button", { name: "Search your server" }));

    fireEvent.click(await screen.findByRole("button", { name: "Read the folders again" }));

    expect((await screen.findByText("offline")).getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Open Metal Gear Solid (USA) (Disc 1).chd" })).toBeTruthy();
  });

  it("shows nothing without a server", () => {
    saveRemoteServer(null);

    const { container } = render(withSettings(<RemoteGameFiles lookup={lookup} />));

    expect(container.querySelector("section")).toBeNull();
  });
});

describe("a server file asked for from another page", () => {
  it("downloads it and starts it once the Emulator is on screen", async () => {
    const { requestRemotePlay } = await import("../../../src/lib/remote/remote-play-request.ts");
    const file = new File(["ROM"], "Contra (USA).nes");
    fetchRemoteFile.mockResolvedValue({ cleanup: vi.fn(async () => undefined), file });
    const onPlay = vi.fn(async () => true);
    requestRemotePlay(entry("nes/Contra (USA).nes"));

    render(withSettings(<RemotePlayRequest onPlay={onPlay} onPlayStart={() => new AbortController().signal} />));

    await waitFor(() => expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ file })));
    expect(readRemotePlay()).toBeNull();
  });
});

describe("Find", () => {
  const tabs = [{ id: "test", label: "Emulator" }] as unknown as WorkflowTab[];
  const openFind = (onSelectTab = vi.fn()) => {
    const view = render(
      withSettings(
        <Masthead
          onOpenLog={vi.fn()}
          onOpenSettings={vi.fn()}
          onOpenStatus={vi.fn()}
          onSelectTab={onSelectTab}
          currentTab="patcher"
          tabs={tabs}
        />,
      ),
    );
    fireEvent.click(view.container.querySelector(".topbar-find") as HTMLButtonElement);
    const input = view.container.querySelector(".find-input") as HTMLInputElement;
    const type = (value: string) => fireEvent.change(input, { target: { value } });
    return { ...view, onSelectTab, type };
  };

  it("reads the server only when its row is chosen, then plays a match", async () => {
    const view = openFind();
    view.type("contra");
    expect(directory.listRemoteFiles).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: /Search your server for/ }));
    });
    fireEvent.click(await screen.findByRole("option", { name: /Contra.*\.nes/ }));
    expect(readRemoteChoice()).toEqual(entry("nes/Contra (USA).nes"));
    render(withSettings(<RemoteChoiceHost from="patcher" onSelectTab={view.onSelectTab} />));
    fireEvent.click(await screen.findByRole("button", { name: /Emulate/ }));

    expect(view.onSelectTab).toHaveBeenCalledWith("test");
    expect(readRemotePlay()).toEqual(entry("nes/Contra (USA).nes"));
  });

  it("finds a file by the game an ID names", async () => {
    identify.searchExpectedRomTitles.mockResolvedValue({
      status: "ok",
      titles: [
        {
          name: "Metal Gear Solid",
          platform: "Sony PlayStation",
          releases: ["Metal Gear Solid (USA) (Disc 1)"],
          serial: "SLUS-00594",
          slug: "sony-playstation",
        },
      ],
    });
    const view = openFind();
    view.type("SLUS-00594");
    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: /Search your server for/ }));
    });

    expect(await screen.findByRole("option", { name: /\(Disc 1\)\.chd/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /\(Disc 2\)\.chd/ })).toBeNull();
  });
});

describe("choosing what to do with a server file", () => {
  const choose = async (path: string, onOpenFiles = vi.fn()) => {
    const { requestRemoteChoice } = await import("../../../src/lib/remote/remote-play-request.ts");
    requestRemoteChoice(entry(path));
    render(withSettings(<RemoteChoiceHost from="test" onOpenFiles={onOpenFiles} />));
    const names = () => screen.getAllByRole("button").map((button) => button.textContent ?? "");
    return { names, onOpenFiles };
  };

  it("offers playing first for a ROM, and nothing is downloaded before the choice", async () => {
    const { names } = await choose("nes/Contra (USA).nes");

    const choices = names().filter((name) => /Emulate|Patch it|Identify it/.test(name));
    expect(choices[0]).toContain("Emulate");
    expect(choices).toHaveLength(3);
    expect(fetchRemoteFile).not.toHaveBeenCalled();
  });

  it("does not offer playing for a file the player cannot open", async () => {
    const { names } = await choose("nes/Contra (USA).rar");

    expect(names().some((name) => name.includes("Patch it"))).toBe(true);
    expect(names().some((name) => name.includes("Emulate"))).toBe(false);
  });

  it("downloads a patch and hands it to the page chosen for it", async () => {
    const file = new File(["PATCH"], "Contra - undub.bps");
    fetchRemoteFile.mockResolvedValue({ cleanup: vi.fn(async () => undefined), file });
    const { onOpenFiles } = await choose("patches/Contra - undub.bps");

    expect(screen.getByRole("button", { name: /weave/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Apply Patches/ }));

    await waitFor(() => expect(onOpenFiles).toHaveBeenCalledWith("patcher", [file]));
    expect(readRemoteChoice()).toBeNull();
  });
});
