// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { getFileNameSettings, setFileNameSettings } from "../../../src/lib/file-name-rule.ts";
import { planBrowserPlaylist } from "../../../src/platform/browser/browser-playlist-api.ts";
import { preloadCatalog } from "../../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { getAgentWorkflow } from "../../../src/webapp/agent/workflow-registry.ts";
import { PlaylistForm } from "../../../src/webapp/components/playlist-form.tsx";
import { choose, createZip, dropDiscs, openOptions, zipOutput } from "./playlist-form-fixture.ts";

const support = vi.hoisted(() => ({
  canWrite: false,
  download: vi.fn(async () => true),
  identify: vi.fn(async (_request: { discPath: string }): Promise<{ identification?: unknown; name: string }> => ({
    name: "",
  })),
  renameFolder: vi.fn(async () => undefined),
  saveFolder: vi.fn(async () => undefined),
  writeZip: vi.fn(),
}));

const PLAN = {
  bundle: [],
  discs: [
    { game: "Game", path: "Game (Disc 1).cue" },
    { game: "Game", path: "Game (Disc 2).cue" },
  ],
  entries: ["Game (Disc 1).cue", "Game (Disc 2).cue"],
  file_name: "Game.m3u",
  renames: [],
  text: "Game (Disc 1).cue\nGame (Disc 2).cue\n",
};

vi.mock("../../../src/platform/browser/browser-playlist-api.ts", () => ({
  planBrowserPlaylist: vi.fn(async () => PLAN),
  writeBrowserPlaylistZip: support.writeZip,
}));
vi.mock("../../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload: support.download }));
vi.mock("../../../src/platform/browser/playlist-identify.ts", () => ({ identifyPlaylistDisc: support.identify }));
vi.mock("../../../src/storage/browser/playlist-folder-write.ts", () => ({
  renamePlaylistFolder: support.renameFolder,
  requestPlaylistFolderAccess: vi.fn(async () => undefined),
  savePlaylistToFolder: support.saveFolder,
}));
vi.mock("../../../src/storage/browser/playlist-folder-support.ts", () => ({
  canWritePlaylistFolders: () => support.canWrite,
}));

type FolderTree = { [name: string]: string | FolderTree };

/** A folder from the directory picker; each string is a file's text. */
const folderHandle = (name: string, tree: FolderTree): FileSystemDirectoryHandle =>
  ({
    kind: "directory",
    name,
    values: async function* () {
      for (const [entry, value] of Object.entries(tree)) {
        yield typeof value === "string"
          ? { getFile: async () => new File([value], entry), kind: "file", name: entry }
          : folderHandle(entry, value);
      }
    },
  }) as unknown as FileSystemDirectoryHandle;

/** A folder entry as a drop hands it out, which the page reads file by file. */
const entryOf = (name: string, value: string | FolderTree) =>
  typeof value === "string"
    ? { file: (done: (file: File) => void) => done(new File([value], name)), isDirectory: false, isFile: true, name }
    : {
        createReader: () => {
          let batches = [Object.entries(value).map(([child, inner]) => entryOf(child, inner)), []];
          return { readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []) };
        },
        isDirectory: true,
        isFile: false,
        name,
      };

/** Drops a folder on the page. Chrome and Edge also hand out a handle for it, which a browser without one leaves out. */
const dropFolder = (name: string, tree: FolderTree, { looseFiles = [] as File[], withHandle = true } = {}) => {
  const handle = folderHandle(name, tree);
  fireEvent.drop(document.querySelector("label.drop") as HTMLElement, {
    dataTransfer: {
      files: [],
      items: [
        {
          getAsFile: () => null,
          getAsFileSystemHandle: withHandle ? async () => handle : undefined,
          kind: "file",
          webkitGetAsEntry: () => entryOf(name, tree),
        },
        ...looseFiles.map((file) => ({ getAsFile: () => file, kind: "file", webkitGetAsEntry: () => null })),
      ],
    },
  });
};

/** Plans every given disc file as a disc of one game. The planner does the same for files of one name. */
const planEveryFile = () =>
  vi.mocked(planBrowserPlaylist).mockImplementation(async ({ discs, files }) => {
    const paths = discs ?? files.filter((entry) => entry.path.endsWith(".cue")).map((entry) => entry.path);
    return { ...PLAN, discs: paths.map((path) => ({ game: "Game", path })), entries: paths };
  });

const addLooseDiscs = (...names: string[]) =>
  fireEvent.change(document.getElementById("playlist-input-picker") as HTMLInputElement, {
    target: { files: names.map((name) => new File(["x"], name)) },
  });

const formatSelect = () => screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
const formatLabels = () => [...formatSelect().options].map((option) => option.textContent);
const createButton = () => screen.findByRole("button", { name: "Create Game.zip" });

/** The enabled Rename or Create button once the plan for the current choices is in. */
const readyButton = async (name: string | RegExp) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  return button;
};

beforeEach(() => {
  vi.mocked(planBrowserPlaylist).mockImplementation(async () => PLAN);
  support.canWrite = false;
  support.writeZip.mockReset();
  support.renameFolder.mockClear();
  support.saveFolder.mockClear();
  support.download.mockClear();
  support.identify.mockReset();
  support.identify.mockResolvedValue({ name: "" });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "showDirectoryPicker");
});

/** Write the ZIP, then save it with the second tap. */
const saveZip = async (create: HTMLElement) => {
  fireEvent.click(await createZip(create));
  await screen.findByText("Downloaded Game.zip");
};

/** Plans every playlist under the name `gameName` gives at that moment. */
const planAs = (gameName: () => string) => {
  vi.mocked(planBrowserPlaylist).mockImplementation(async () => ({ ...PLAN, file_name: `${gameName()}.m3u` }) as never);
};

describe("PlaylistForm", () => {
  it("makes a ZIP by default, with the discs renamed and compressed, and downloads it with a second tap", async () => {
    const output = zipOutput();
    support.writeZip.mockResolvedValue(output);
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const create = await dropDiscs();

    expect(screen.getByText("Game (Disc 1).cue")).toBeTruthy();
    expect(screen.getByText("Game (Disc 2).cue")).toBeTruthy();
    expect(formatSelect().value).toBe("zip");
    expect(formatLabels()).toEqual([".zip", ".m3u"]);
    expect(screen.queryByRole("button", { name: /into folder/ })).toBeNull();

    const download = await createZip(create);
    expect(support.writeZip).toHaveBeenCalledWith(
      expect.objectContaining({ zip: { compress: true, layout: "flat", rename: true } }),
    );
    // The save is non-interactive: the write's tap is too old for an iOS share sheet.
    expect(output.prepareDownload).toHaveBeenCalledTimes(1);
    expect(output.saveAs).toHaveBeenCalledTimes(1);
    expect(output.saveAs).toHaveBeenCalledWith({ fileName: "Game.zip" });
    // The hint for an unstarted download is the button's title, not a notice.
    expect(download.getAttribute("title")).toBe("If it did not download, select this button");
    expect(download.textContent).toContain("2.05 KB");
    expect(screen.queryByText(/is ready/)).toBeNull();

    fireEvent.click(download);
    await screen.findByText("Downloaded Game.zip");
    expect(output.saveAs).toHaveBeenCalledTimes(2);
    expect(output.saveAs).toHaveBeenLastCalledWith({ fileName: "Game.zip", interactive: true });
    expect(support.writeZip).toHaveBeenCalledTimes(1);
  });

  it("writes a ZIP of the discs as they are when Rename and Discs are set to keep them", async () => {
    support.writeZip.mockResolvedValue(zipOutput());
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const create = await dropDiscs();

    choose("Rename", "keep");
    choose("Discs", "keep");
    await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
    await createZip(create);
    expect(support.writeZip).toHaveBeenCalledWith(
      expect.objectContaining({ zip: { compress: false, layout: "flat", rename: false } }),
    );
  });

  it("clears the written ZIP when a choice changes, keeps it stored, and does not bring it back when the choice returns", async () => {
    const output = zipOutput();
    support.writeZip.mockResolvedValue(output);
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await createZip(await dropDiscs());

    choose("Rename", "keep");
    await createButton();
    expect(screen.queryByRole("button", { name: /^Download Game\.zip/ })).toBeNull();
    expect(output.saveAs).toHaveBeenCalledTimes(1);

    choose("Rename", "on");
    await readyButton("Create Game.zip");
    expect(screen.queryByRole("button", { name: /^Download Game\.zip/ })).toBeNull();
    // Freeing it could cancel a download the browser is still reading.
    expect(output.dispose).not.toHaveBeenCalled();
  });

  it("offers in folder only for a folder the browser can write to", async () => {
    support.canWrite = true;
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    expect(formatLabels()).toEqual([".zip", ".m3u"]);
  });

  it("refuses a kept name that a picked folder cannot hold, and allows it in a ZIP", async () => {
    onTestFinished(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));
    setFileNameSettings({ keepNames: true, replaceChar: "" });
    support.canWrite = true;
    support.identify.mockResolvedValue({ name: "Zelda: A" });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    await waitFor(() =>
      expect(planBrowserPlaylist).toHaveBeenCalledWith(expect.objectContaining({ name: "Zelda: A" })),
    );
    expect(screen.queryByText(/A game name cannot contain/)).toBeNull();

    choose("Output format", "folder");
    await screen.findByText(/A game name cannot contain/);
  });

  it("refuses a kept disc file name that a picked folder cannot hold", async () => {
    onTestFinished(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));
    setFileNameSettings({ keepNames: true, replaceChar: "" });
    support.canWrite = true;
    planAs(() => "What?");
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await screen.findByRole("button", { name: "Create What?.zip" });
    choose("Output format", "folder");
    await screen.findByText(/A game name cannot contain/);
  });

  it("shows new names and drops the written ZIP when the file name choices change", async () => {
    onTestFinished(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));
    planAs(() => `Game${getFileNameSettings().replaceChar}`);
    support.writeZip.mockResolvedValue(zipOutput());
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await createZip(await dropDiscs());
    act(() => setFileNameSettings({ keepNames: false, replaceChar: "_" }));
    await screen.findByRole("button", { name: "Create Game_.zip" });
    expect(screen.queryByRole("button", { name: /^Download Game/ })).toBeNull();
  });

  it("cleans the identified name again without identifying the disc again", async () => {
    onTestFinished(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));
    support.identify.mockResolvedValue({ name: "Zelda: A" });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    const plannedAs = (name: string) =>
      waitFor(() => expect(planBrowserPlaylist).toHaveBeenCalledWith(expect.objectContaining({ name })));
    await plannedAs("Zelda - A");
    act(() => setFileNameSettings({ keepNames: false, replaceChar: "_" }));
    await plannedAs("Zelda_ A");
    expect(support.identify).toHaveBeenCalledTimes(1);
  });

  it("renames the discs where they are by default once in folder is chosen, and saves only the playlist when Rename is off", async () => {
    support.canWrite = true;
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    expect(formatLabels()).toEqual([".zip", ".m3u", "in folder"]);

    choose("Output format", "folder");
    await readyButton("Rename discs and save playlist");
    expect(screen.queryByRole("button", { name: "Save playlist into folder" })).toBeNull();

    choose("Rename", "keep");
    await readyButton("Save playlist into folder");
    expect(screen.queryByRole("button", { name: "Rename discs and save playlist" })).toBeNull();
  });

  it("disables Discs and Layout in a folder, says why, and keeps the Discs choice for the ZIP", async () => {
    support.canWrite = true;
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    choose("Discs", "keep");

    choose("Output format", "folder");
    await readyButton("Rename discs and save playlist");
    const discs = screen.getByRole("combobox", { name: "Discs" }) as HTMLSelectElement;
    const layout = screen.getByRole("combobox", { name: "Layout" }) as HTMLSelectElement;
    expect(discs.disabled).toBe(true);
    expect(layout.disabled).toBe(true);
    const why = "Applies to a .zip. In the folder the discs stay where they are, in their format.";
    expect(discs.closest(".ofld")?.getAttribute("title")).toBe(why);
    expect(layout.closest(".ofld")?.getAttribute("title")).toBe(why);
    expect(screen.getByText(/so Discs and Layout apply only to a \.zip/)).toBeTruthy();
    expect(discs.value).toBe("keep");
    expect((screen.getByRole("combobox", { name: "Rename" }) as HTMLSelectElement).disabled).toBe(false);

    choose("Output format", "zip");
    await createButton();
    expect((screen.getByRole("combobox", { name: "Discs" }) as HTMLSelectElement).disabled).toBe(false);
    expect((screen.getByRole("combobox", { name: "Discs" }) as HTMLSelectElement).value).toBe("keep");
  });

  it("keeps a folder dropped with another file as loose discs, since two sources cannot be one folder", async () => {
    support.canWrite = true;
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one" }, { looseFiles: [new File(["two"], "Game (Disc 2).cue")] });

    await createButton();
    expect(formatLabels()).toEqual([".zip", ".m3u"]);
    expect(screen.queryByText("Game folder")).toBeNull();
  });

  it("offers no in folder for discs in subfolders, where the playlist would list paths", async () => {
    support.canWrite = true;
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("B", { "Disc 1": { "Game (Disc 1).cue": "one" }, "Disc 2": { "Game (Disc 2).cue": "two" } });
    await screen.findByRole("button", { name: "Remove Disc 2/Game (Disc 2).cue" });
    await createButton();

    expect(formatLabels()).toEqual([".zip", ".m3u"]);
  });

  it("reads a dropped folder as loose discs, with no folder to write to, when the browser gives no folder handle", async () => {
    support.canWrite = true;
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" }, { withHandle: false });

    await createButton();
    expect(formatLabels()).toEqual([".zip", ".m3u"]);
    expect(screen.queryByText("Game folder")).toBeNull();
  });

  it("waits for the new plan before offering the ZIP after the name changes", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const create = await dropDiscs();

    fireEvent.change(screen.getByLabelText("Game name"), { target: { value: "Final Fantasy VII" } });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
  });

  it("falls back to a ZIP when the next folder keeps its discs in subfolders, with the choices kept", async () => {
    support.canWrite = true;
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    choose("Output format", "folder");
    await readyButton("Rename discs and save playlist");

    dropFolder("B", { "Disc 1": { "Game (Disc 1).cue": "one" }, "Disc 2": { "Game (Disc 2).cue": "two" } });
    await screen.findByRole("button", { name: "Remove Disc 2/Game (Disc 2).cue" });
    await createButton();
    expect(formatSelect().value).toBe("zip");
    openOptions();
    expect((screen.getByRole("combobox", { name: "Rename" }) as HTMLSelectElement).value).toBe("on");
  });

  it.each([
    [1, "Renamed 1 file and saved Game.m3u in A"],
    [2, "Renamed 2 files and saved Game.m3u in A"],
  ])("renames the discs where they are and counts %i changed file(s)", async (count, message) => {
    support.canWrite = true;
    const renames = [
      { from: "Game CD1.cue", to: "Game (Disc 1).cue" },
      { from: "Game CD2.cue", to: "Game (Disc 2).cue" },
    ].slice(0, count);
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ renameInPlace }) =>
      renameInPlace ? { ...PLAN, renames } : PLAN,
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    choose("Output format", "folder");
    const rename = await readyButton("Rename discs and save playlist");

    fireEvent.click(rename);
    await screen.findByText(message);
    expect(support.renameFolder).toHaveBeenCalledWith(expect.objectContaining({ renames }));
  });

  it("keeps the rename notice after the folder is read again and planned again", async () => {
    support.canWrite = true;
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ renameInPlace }) =>
      renameInPlace ? { ...PLAN, renames: [{ from: "Game CD1.cue", to: "Game (Disc 1).cue" }] } : PLAN,
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    choose("Output format", "folder");
    const rename = await readyButton("Rename discs and save playlist");

    const plansBefore = vi.mocked(planBrowserPlaylist).mock.calls.length;
    fireEvent.click(rename);
    await screen.findByText("Renamed 1 file and saved Game.m3u in A");
    // Reading the folder again plans again; the plan that follows MUST leave the notice.
    await waitFor(() => expect(vi.mocked(planBrowserPlaylist).mock.calls.length).toBeGreaterThan(plansBefore));
    const save = await readyButton("Save playlist into folder");
    expect(save).toBeTruthy();
    expect(screen.getByText("Renamed 1 file and saved Game.m3u in A")).toBeTruthy();
    // The files carry their new names, so Rename is off.
    openOptions();
    expect((screen.getByRole("combobox", { name: "Rename" }) as HTMLSelectElement).value).toBe("keep");
  });

  it("saves the playlist alone into the folder", async () => {
    support.canWrite = true;
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    choose("Output format", "folder");
    choose("Rename", "keep");

    fireEvent.click(await readyButton("Save playlist into folder"));
    await screen.findByText("Saved Game.m3u in A");
    expect(support.saveFolder).toHaveBeenCalledWith(expect.anything(), "Game.m3u", PLAN.text);
  });

  it("keeps the discs of the first game and names the discs of the other games it left out", async () => {
    support.canWrite = true;
    const discs = [
      { game: "X", path: "X (Disc 1).cue" },
      { game: "X", path: "X (Disc 2).cue" },
      { game: "Y", path: "Y (Disc 1).cue" },
      { game: "Y", path: "Y (Disc 2).cue" },
    ];
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ discs: chosen }) => {
      const picked = chosen ? discs.filter((disc) => chosen.includes(disc.path)) : discs;
      return { ...PLAN, discs: picked, entries: picked.map((disc) => disc.path) };
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "X (Disc 1).cue": "1", "X (Disc 2).cue": "2", "Y (Disc 1).cue": "3", "Y (Disc 2).cue": "4" });

    const notice = await screen.findByText(
      "Y (Disc 1).cue and Y (Disc 2).cue are discs of another game, so they were not added. A playlist holds the discs of one game.",
    );
    expect(screen.getByRole("button", { name: "Remove X (Disc 2).cue" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove Y (Disc 1).cue" })).toBeNull();
    await waitFor(() =>
      expect(vi.mocked(planBrowserPlaylist)).toHaveBeenLastCalledWith(
        expect.objectContaining({ discs: ["X (Disc 1).cue", "X (Disc 2).cue"] }),
      ),
    );

    fireEvent.click(within(notice.closest(".notice") as HTMLElement).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/are discs of another game/)).toBeNull();
  });

  it("keeps the game already listed when added discs hold another game", async () => {
    const discs = [
      { game: "X", path: "X (Disc 1).cue" },
      { game: "Y", path: "Y (Disc 1).cue" },
    ];
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ discs: chosen, files }) => {
      const known = discs.filter((disc) => files.some((entry) => entry.path === disc.path));
      const picked = chosen ? known.filter((disc) => chosen.includes(disc.path)) : known;
      return { ...PLAN, discs: picked, entries: picked.map((disc) => disc.path) };
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("Y (Disc 1).cue");
    await screen.findByRole("button", { name: "Remove Y (Disc 1).cue" });

    addLooseDiscs("X (Disc 1).cue");
    await screen.findByText(
      "X (Disc 1).cue is a disc of another game, so it was not added. A playlist holds the discs of one game.",
    );
    expect(screen.getByRole("button", { name: "Remove Y (Disc 1).cue" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove X (Disc 1).cue" })).toBeNull();
  });

  it("adds loose discs to the ones listed, skipping a file that is listed already, and lets a folder replace them", async () => {
    support.canWrite = true;
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("Game (Disc 1).cue");
    await screen.findByRole("button", { name: "Remove Game (Disc 1).cue" });

    addLooseDiscs("Game (Disc 1).cue", "Game (Disc 2).cue");
    await screen.findByRole("button", { name: "Remove Game (Disc 2).cue" });
    expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(2);
    expect(
      vi
        .mocked(planBrowserPlaylist)
        .mock.calls.at(-1)?.[0]
        .files.map((entry) => entry.path),
    ).toEqual(["Game (Disc 1).cue", "Game (Disc 2).cue"]);

    dropFolder("A", { "Game (Disc 3).cue": "three" });
    await screen.findByRole("button", { name: "Close the folder" });
    await screen.findByRole("button", { name: "Remove Game (Disc 3).cue" });
    expect(screen.queryByRole("button", { name: "Remove Game (Disc 1).cue" })).toBeNull();

    addLooseDiscs("Game (Disc 1).cue");
    await screen.findByRole("button", { name: "Remove Game (Disc 1).cue" });
    expect(screen.queryByRole("button", { name: "Close the folder" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove Game (Disc 3).cue" })).toBeNull();
  });

  it("leaves a removed loose disc and its track out of the plan, and starts over when the last disc goes", async () => {
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("Game (Disc 1).cue", "Game (Disc 1).bin", "Game (Disc 2).cue", "Game (Disc 2).bin");
    await screen.findByRole("button", { name: "Remove Game (Disc 2).cue" });

    fireEvent.click(screen.getByRole("button", { name: "Remove Game (Disc 1).cue" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Game (Disc 1).cue" })).toBeNull());
    await waitFor(() =>
      expect(
        vi
          .mocked(planBrowserPlaylist)
          .mock.calls.at(-1)?.[0]
          .files.map((entry) => entry.path),
      ).toEqual(["Game (Disc 2).cue", "Game (Disc 2).bin"]),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove Game (Disc 2).cue" }));
    expect(screen.getByLabelText("Drop the discs of one game")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Output format" })).toBeNull();
  });

  it("keeps a disc added while the next plan runs when the disc listed before it is taken out", async () => {
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("Game (Disc 1).cue");
    const removeFirst = await screen.findByRole("button", { name: "Remove Game (Disc 1).cue" });

    // The plan still lists only the first disc when the remove tap comes.
    addLooseDiscs("Game (Disc 2).cue");
    fireEvent.click(removeFirst);

    await screen.findByRole("button", { name: "Remove Game (Disc 2).cue" });
    expect(screen.queryByRole("button", { name: "Remove Game (Disc 1).cue" })).toBeNull();
    expect(screen.queryByLabelText("Drop the discs of one game")).toBeNull();
  });

  it("opens a game folder as a card with a Files drawer, and notes the discs, tracks, and files it does not use", async () => {
    support.canWrite = true;
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("Game folder name", {
      "Game (Disc 1).cue": 'FILE "Game (Disc 1).bin" BINARY\n',
      "Game (Disc 1).bin": "track",
      "Game (Disc 2).cue": 'FILE "Game (Disc 2).bin" BINARY\n',
      "Game (Disc 2).bin": "track",
      "cover.jpg": "image",
    });

    const card = (await screen.findByRole("button", { name: "Close the folder" })).closest(".card") as HTMLElement;
    await waitFor(() => expect(within(card).getAllByText("track")).toHaveLength(2));
    expect(within(card).getByText("Game folder name")).toBeTruthy();
    expect(within(card).getByText("Game folder")).toBeTruthy();
    expect(within(card).getByText("Disc 1")).toBeTruthy();
    expect(within(card).getByText("Disc 2")).toBeTruthy();
    expect(within(card).getByText("not used")).toBeTruthy();
    expect(within(card).getByText("5 files")).toBeTruthy();
    expect(within(card).getByText("can rename here")).toBeTruthy();

    // Taking a disc out leaves its sheet in the tree, noted as left out.
    fireEvent.click(screen.getByRole("button", { name: "Remove Game (Disc 2).cue" }));
    await waitFor(() => expect(within(card).getByText("left out")).toBeTruthy());
    expect(within(card).queryByText("Disc 2")).toBeNull();
    await waitFor(() =>
      expect(vi.mocked(planBrowserPlaylist)).toHaveBeenLastCalledWith(
        expect.objectContaining({ discs: ["Game (Disc 1).cue"] }),
      ),
    );

    fireEvent.click(within(card).getByRole("button", { name: "Close the folder" }));
    expect(screen.queryByText("Game folder name")).toBeNull();
    expect(screen.getByLabelText("Drop the discs of one game")).toBeTruthy();
  });

  it("opens a game folder with the folder picker in a browser that can write to it", async () => {
    support.canWrite = true;
    const picker = vi.fn(async () =>
      folderHandle("Picked", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" }),
    );
    Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: picker });
    render(<PlaylistForm onSessionChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Open game folder" }));

    await screen.findByText("Picked");
    expect(picker).toHaveBeenCalledWith({ id: "rom-weaver-playlist", mode: "read" });
    await createButton();
    expect(formatLabels()).toEqual([".zip", ".m3u", "in folder"]);
    // The button stays after files are staged, with the same label.
    expect(screen.getByRole("button", { name: "Open game folder" })).toBeTruthy();
  });

  it("opens a game folder through a folder input where the browser cannot write to folders", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[webkitdirectory]") as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => undefined);

    fireEvent.click(screen.getByRole("button", { name: "Open game folder" }));
    expect(click).toHaveBeenCalledTimes(1);

    const disc = (name: string) => {
      const file = new File(["x"], name);
      Object.defineProperty(file, "webkitRelativePath", { value: `Picked/${name}` });
      return file;
    };
    fireEvent.change(input, { target: { files: [disc("Game (Disc 1).cue"), disc("Game (Disc 2).cue")] } });

    const card = (await screen.findByRole("button", { name: "Close the folder" })).closest(".card") as HTMLElement;
    expect(within(card).getByText("Picked")).toBeTruthy();
    expect(within(card).queryByText("can rename here")).toBeNull();
    await createButton();
    expect(formatLabels()).toEqual([".zip", ".m3u"]);
  });

  it("identifies the first disc once while other discs are added and taken out", async () => {
    planEveryFile();
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("Game (Disc 1).cue", "Game (Disc 2).cue");
    await screen.findByRole("button", { name: "Remove Game (Disc 2).cue" });
    await waitFor(() => expect(support.identify).toHaveBeenCalledTimes(1));

    addLooseDiscs("Game (Disc 3).cue");
    await screen.findByRole("button", { name: "Remove Game (Disc 3).cue" });
    fireEvent.click(screen.getByRole("button", { name: "Remove Game (Disc 2).cue" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Game (Disc 2).cue" })).toBeNull());
    await waitFor(() =>
      expect(
        vi
          .mocked(planBrowserPlaylist)
          .mock.calls.at(-1)?.[0]
          .files.map((entry) => entry.path),
      ).toEqual(["Game (Disc 1).cue", "Game (Disc 3).cue"]),
    );

    expect(support.identify).toHaveBeenCalledTimes(1);
  });

  it("names the game from Identify until a name is typed, and shows the Identify drawer on that disc", async () => {
    support.identify.mockResolvedValue({
      identification: {
        checksumVariants: [],
        checksums: {},
        matches: [],
        path: "Game (Disc 1).cue",
        status: "unknown",
      },
      name: "Final Fantasy VII (USA)",
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    await waitFor(() => expect((screen.getByLabelText("Game name") as HTMLTextAreaElement).placeholder).toBe("Game"));
    await waitFor(() =>
      expect(vi.mocked(planBrowserPlaylist)).toHaveBeenCalledWith(
        expect.objectContaining({ discs: undefined, name: "Final Fantasy VII (USA)" }),
      ),
    );
    expect(support.identify).toHaveBeenCalledWith(expect.objectContaining({ discPath: "Game (Disc 1).cue" }));
    openOptions();
    const rename = screen.getByRole("combobox", { name: "Rename" }) as HTMLSelectElement;
    expect([...rename.options].map((option) => option.textContent)).toEqual([
      "Keep the names",
      "Identified title (Disc N)",
    ]);
    const cards = document.querySelectorAll(".compress-files .card.file");
    expect(within(cards[0] as HTMLElement).getByRole("button", { name: /^Identify/ })).toBeTruthy();
    expect(within(cards[1] as HTMLElement).queryByRole("button", { name: /^Identify/ })).toBeNull();

    fireEvent.change(screen.getByLabelText("Game name"), { target: { value: "My Game" } });
    await waitFor(() =>
      expect(vi.mocked(planBrowserPlaylist)).toHaveBeenCalledWith(
        expect.objectContaining({ discs: undefined, name: "My Game" }),
      ),
    );
    expect([...rename.options].map((option) => option.textContent)).toContain("Game name (Disc N)");
  });

  it("names the discs after the game name, not the identified title, when none matched", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    openOptions();

    const rename = screen.getByRole("combobox", { name: "Rename" }) as HTMLSelectElement;
    expect([...rename.options].map((option) => option.textContent)).toEqual(["Keep the names", "Game name (Disc N)"]);
    expect(
      vi
        .mocked(planBrowserPlaylist)
        .mock.calls.every(([request]) => request.name === undefined || request.name === "Game"),
    ).toBe(true);
  });

  it("does not say Downloaded when the visitor dismisses the share sheet", async () => {
    support.download.mockResolvedValueOnce(false);
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    choose("Output format", "m3u");

    const download = await readyButton(/^Download Game\.m3u 36 B/);
    await act(async () => fireEvent.click(download));

    expect(support.download).toHaveBeenCalledOnce();
    expect(screen.queryByText("Downloaded Game.m3u")).toBeNull();
  });

  it("downloads the playlist alone as a .m3u, with no Options drawer", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    choose("Output format", "m3u");
    const download = await readyButton(/^Download Game\.m3u 36 B/);
    expect(screen.queryByRole("button", { name: /^Options/ })).toBeNull();
    expect(screen.getByText("2 lines")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Create Game\.zip/ })).toBeNull();

    fireEvent.click(download);
    await screen.findByText("Downloaded Game.m3u");
    const [data, fileName] = support.download.mock.calls[0] as unknown as [Blob, string];
    expect(fileName).toBe("Game.m3u");
    expect(await data.text()).toBe(PLAN.text);
    expect(support.writeZip).not.toHaveBeenCalled();
  });

  it("previews the ZIP's files as a tree, noting each renamed and compressed file", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) =>
      zip
        ? {
            ...PLAN,
            bundle: [
              { path: "Game.m3u/Game.m3u" },
              { path: "Game.m3u/Game (Disc 1).chd", source: "Game CD1.cue" },
              { path: "Game.m3u/Game (Disc 2).cue", source: "Game (Disc 2).cue" },
              { path: "Game.m3u/Game (Disc 3).cue", source: "Game CD3.cue", text: "FILE" },
            ],
          }
        : PLAN,
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    const preview = (await screen.findByRole("button", { name: /^Preview/ })).closest(".cks") as HTMLElement;
    expect(within(preview).getByText("Game.m3u/")).toBeTruthy();
    expect(within(preview).getByText("Game (Disc 1).chd")).toBeTruthy();
    expect(within(preview).getByText("CHD")).toBeTruthy();
    expect(within(preview).getAllByText("renamed")).toHaveLength(1);
    expect(within(preview).getByText("2 lines")).toBeTruthy();
    expect(within(preview).getByText("4 files")).toBeTruthy();
  });

  it("previews the folder's files, with the new playlist and the renamed discs noted", async () => {
    support.canWrite = true;
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ renameInPlace }) =>
      renameInPlace ? { ...PLAN, renames: [{ from: "Game CD1.cue", to: "Game (Disc 1).cue" }] } : PLAN,
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    await createButton();
    choose("Output format", "folder");
    await readyButton("Rename discs and save playlist");

    const preview = screen.getByRole("button", { name: /^Preview/ }).closest(".cks") as HTMLElement;
    expect(within(preview).getByText("A/")).toBeTruthy();
    expect(within(preview).getByText("Game.m3u")).toBeTruthy();
    expect(within(preview).getByText("new")).toBeTruthy();
    expect(within(preview).getByText("renamed")).toBeTruthy();
  });

  describe("when the planner lists a rename for a file that already has its final name", () => {
    const unchanged = { from: "Game (Disc 1).cue", to: "Game (Disc 1).cue" };
    const changed = { from: "Game CD2.cue", to: "Game (Disc 2).cue" };
    const openFolderWith = async (renames: Array<{ from: string; to: string }>) => {
      support.canWrite = true;
      vi.mocked(planBrowserPlaylist).mockImplementation(async ({ renameInPlace }) =>
        renameInPlace ? { ...PLAN, renames } : PLAN,
      );
      render(<PlaylistForm onSessionChange={vi.fn()} />);
      dropFolder("A", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
      await createButton();
      choose("Output format", "folder");
    };

    it("tags only the files that get a new name as renamed, and counts only those", async () => {
      await openFolderWith([unchanged, changed]);
      const rename = await readyButton("Rename discs and save playlist");
      const preview = screen.getByRole("button", { name: /^Preview/ }).closest(".cks") as HTMLElement;
      expect(within(preview).getAllByText("renamed")).toHaveLength(1);

      fireEvent.click(rename);
      await screen.findByText("Renamed 1 file and saved Game.m3u in A");
    });

    it("offers to save the playlist alone when no file would change", async () => {
      await openFolderWith([unchanged]);
      const save = await readyButton("Save playlist into folder");
      const preview = screen.getByRole("button", { name: /^Preview/ }).closest(".cks") as HTMLElement;
      expect(within(preview).queryByText("renamed")).toBeNull();
      expect(screen.queryByRole("button", { name: "Rename discs and save playlist" })).toBeNull();

      fireEvent.click(save);
      await screen.findByText("Saved Game.m3u in A");
      expect(support.renameFolder).not.toHaveBeenCalled();
    });
  });

  it("explains the formats in the Output step's help, and where saving into a folder works", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    fireEvent.click(screen.getByRole("button", { name: "What each format saves" }));
    expect(await screen.findByText(/A \.m3u is the playlist alone/)).toBeTruthy();
    expect(screen.getByText(/In any browser, you can download a ZIP/)).toBeTruthy();
  });

  it("renames into a ZIP instead when the kept game keeps its discs in subfolders", async () => {
    support.canWrite = true;
    const discs = [
      { game: "X", path: "X (Disc 1).cue" },
      { game: "Y", path: "Y/Y (Disc 1).cue" },
      { game: "Y", path: "Y/Y (Disc 2).cue" },
    ];
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ discs: chosen }) => {
      const picked = chosen ? discs.filter((disc) => chosen.includes(disc.path)) : discs;
      return { ...PLAN, discs: picked, entries: picked.map((disc) => disc.path) };
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("A", { "X (Disc 1).cue": "one", Y: { "Y (Disc 1).cue": "one", "Y (Disc 2).cue": "two" } });
    await screen.findByRole("button", { name: "Remove X (Disc 1).cue" });

    // The one game kept is X, whose disc is at the top.
    await createButton();
    expect(formatLabels()).toEqual([".zip", ".m3u", "in folder"]);
  });

  it("downloads a ZIP with the discs renamed and arranged as chosen, and keeps it for the download", async () => {
    const output = zipOutput();
    support.writeZip.mockResolvedValue(output);
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) =>
      zip
        ? {
            ...PLAN,
            bundle: [{ path: "Game.m3u/Game.m3u" }, { path: "Game.m3u/Game (Disc 1).cue", source: "Game CD1.cue" }],
          }
        : PLAN,
    );
    const { unmount } = render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    choose("Discs", "keep");
    choose("Layout", "m3u-folder");
    expect(await screen.findByText("Game.m3u/")).toBeTruthy();
    expect(screen.getByText(/in a folder named after the playlist, ending in \.m3u/)).toBeTruthy();
    await waitFor(() =>
      expect(planBrowserPlaylist).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Game", zip: { compress: false, layout: "m3u-folder", rename: true } }),
      ),
    );
    const create = await readyButton("Create Game.zip");

    await saveZip(create);
    expect(support.writeZip).toHaveBeenCalledWith(
      expect.objectContaining({
        discs: ["Game (Disc 1).cue", "Game (Disc 2).cue"],
        name: "Game",
        zip: { compress: false, layout: "m3u-folder", rename: true },
      }),
    );
    expect(output.saveAs).toHaveBeenCalledWith({ fileName: "Game.zip", interactive: true });
    // The browser reads the saved file while it downloads. The ZIP stays until the page lets go of it.
    expect(output.dispose).not.toHaveBeenCalled();
    unmount();
    expect(output.dispose).toHaveBeenCalledTimes(1);
  });

  it("sizes every layout option for its select and says where the layout puts the files", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    openOptions();

    const layout = screen.getByRole("combobox", { name: "Layout" }) as HTMLSelectElement;
    expect([...layout.options].map((option) => option.textContent)).toEqual([
      "Flat: RetroArch, Batocera, Recalbox",
      "Game folder: MinUI, muOS",
      ".m3u folder: ES-DE, RetroDECK",
      "Folder per disc: igir",
    ]);
    expect((layout.closest(".ofld") as HTMLElement).style.getPropertyValue("--ofld-ch")).toBe("35");
    expect(screen.getByText("The playlist goes beside the discs, with no folders.")).toBeTruthy();
    choose("Layout", "disc-folders");
    expect(screen.getByText("Each disc goes in a folder of its own, beside the playlist.")).toBeTruthy();
  });

  it("compresses the discs in a ZIP, and keeps that choice while the folder is saved to", async () => {
    support.canWrite = true;
    support.writeZip.mockResolvedValue(zipOutput());
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) =>
      zip?.compress
        ? {
            ...PLAN,
            bundle: [{ path: "Game.m3u" }, { path: "Game (Disc 1).chd", source: "Game (Disc 1).cue" }],
            entries: ["Game (Disc 1).chd", "Game (Disc 2).chd"],
          }
        : PLAN,
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    dropFolder("Game", { "Game (Disc 1).cue": "one", "Game (Disc 2).cue": "two" });
    const create = await readyButton("Create Game.zip");
    expect(await screen.findAllByText("Game (Disc 1).chd")).toBeTruthy();

    choose("Output format", "folder");
    await readyButton("Rename discs and save playlist");
    choose("Output format", "zip");
    await saveZip(await readyButton("Create Game.zip"));
    expect(create).toBeTruthy();
    expect(support.writeZip).toHaveBeenCalledWith(
      expect.objectContaining({ zip: { compress: true, layout: "flat", rename: true } }),
    );
  });

  it("tells an agent the lines of the playlist the format saves: the ZIP's own for .zip, the plain one for .m3u", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) =>
      zip?.compress ? { ...PLAN, entries: ["Game (Disc 1).chd", "Game (Disc 2).chd"] } : PLAN,
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    const entries = () => getAgentWorkflow("playlist")?.getState().entries;

    expect(entries()).toEqual(["Game (Disc 1).chd", "Game (Disc 2).chd"]);
    choose("Output format", "m3u");
    await screen.findByRole("button", { name: /^Download Game\.m3u/ });
    expect(entries()).toEqual(PLAN.entries);
  });

  it("frees the earlier ZIP before the next one is written, so storage holds one", async () => {
    const first = zipOutput();
    const second = zipOutput();
    const secondWrite: { finish: (() => void) | null } = { finish: null };
    support.writeZip.mockResolvedValueOnce(first).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          secondWrite.finish = () => resolve(second);
        }),
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const create = await dropDiscs();

    await saveZip(create);
    expect(first.dispose).not.toHaveBeenCalled();

    choose("Rename", "keep");
    const again = await readyButton("Create Game.zip");
    expect(first.dispose).not.toHaveBeenCalled();
    fireEvent.click(again);
    await waitFor(() => expect(first.dispose).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(secondWrite.finish).not.toBeNull());
    expect(second.saveAs).not.toHaveBeenCalled();
    secondWrite.finish?.();
    fireEvent.click(await screen.findByRole("button", { name: /^Download Game\.zip/ }));
    await waitFor(() => expect(second.saveAs).toHaveBeenLastCalledWith({ fileName: "Game.zip", interactive: true }));
    expect(second.dispose).not.toHaveBeenCalled();
    expect(first.dispose).toHaveBeenCalledTimes(1);
  });

  it("stops offering the ZIP when discs are added, and frees it when a folder replaces the discs", async () => {
    const output = zipOutput();
    support.writeZip.mockResolvedValue(output);
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await createZip(await dropDiscs());

    addLooseDiscs("Game (Disc 3).cue");
    expect(screen.queryByRole("button", { name: /^Download Game\.zip/ })).toBeNull();
    expect(output.dispose).not.toHaveBeenCalled();

    dropFolder("Other", { "Other (Disc 1).cue": "one" });
    await waitFor(() => expect(output.dispose).toHaveBeenCalledTimes(1));
  });

  it("says why the discs cannot be renamed into a ZIP, and holds the download", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) => {
      if (zip?.rename && !zip.compress) throw new Error("`Game.mds` cannot be renamed");
      return PLAN;
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    choose("Discs", "keep");
    await screen.findByText("Can't rename these discs: `Game.mds` cannot be renamed");
    expect((screen.getByRole("button", { name: "Create Game.zip" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("names the ZIP, not the rename, when renamed discs cannot become CHDs", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) => {
      if (zip?.compress) throw new Error("Cannot compress `Game (Disc 2).pbp`");
      return PLAN;
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Drop the discs of one game"), {
      target: { files: [new File(["one"], "Game (Disc 1).cue"), new File(["two"], "Game (Disc 2).cue")] },
    });
    await screen.findByText("Can't make the ZIP: Cannot compress `Game (Disc 2).pbp`");
    expect(screen.queryByText(/Can't rename/)).toBeNull();
  });

  it("names the ZIP when it cannot be built with nothing renamed, and holds the download", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) => {
      if (zip) throw new Error("two files would both be written as `disc.gdi`");
      return PLAN;
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Drop the discs of one game"), {
      target: { files: [new File(["one"], "Game (Disc 1).cue"), new File(["two"], "Game (Disc 2).cue")] },
    });
    await screen.findByText("Can't make the ZIP: two files would both be written as `disc.gdi`");
    choose("Rename", "keep");
    choose("Discs", "keep");

    await screen.findByText("Can't make the ZIP: two files would both be written as `disc.gdi`");
    expect((screen.getByRole("button", { name: "Create Game.zip" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Can't rename/)).toBeNull();
  });

  it("keeps the warning's wording with the plan that failed while the next plan runs", async () => {
    const renamePlan: { release: (() => void) | null } = { release: null };
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) => {
      if (zip && !zip.rename && !zip.compress) throw new Error("two files would both be written as `disc.gdi`");
      if (zip?.rename && !zip.compress) {
        await new Promise<void>((resolve) => {
          renamePlan.release = resolve;
        });
        throw new Error("`Game.mds` cannot be renamed");
      }
      return PLAN;
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    choose("Discs", "keep");
    choose("Rename", "keep");
    await screen.findByText("Can't make the ZIP: two files would both be written as `disc.gdi`");

    choose("Rename", "on");
    await waitFor(() => expect(vi.mocked(planBrowserPlaylist).mock.calls.at(-1)?.[0].zip?.rename).toBe(true));
    expect(screen.queryByText(/Can't rename/)).toBeNull();
    expect(screen.getByText(/Can't make the ZIP: two files/)).toBeTruthy();

    renamePlan.release?.();
    await screen.findByText("Can't rename these discs: `Game.mds` cannot be renamed");
  });

  it("drops the ZIP warning when the next plan fails for another reason", async () => {
    const planFailure = { error: null as Error | null };
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ zip }) => {
      if (planFailure.error) throw planFailure.error;
      if (zip) throw new Error("two files would both be written as `disc.gdi`");
      return PLAN;
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Drop the discs of one game"), {
      target: { files: [new File(["one"], "Game (Disc 1).cue"), new File(["two"], "Game (Disc 2).cue")] },
    });
    await screen.findByText("Can't make the ZIP: two files would both be written as `disc.gdi`");

    planFailure.error = new Error("Type a game name");
    fireEvent.change(screen.getByLabelText("Game name"), { target: { value: "FF7" } });

    await screen.findByText("Type a game name");
    expect(screen.queryByText(/Can't make the ZIP/)).toBeNull();
  });

  it("asks for a game name when the discs are named only by number, and plans once one is typed", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ name }) => {
      if (!name) throw new Error("The discs give no game name. Type a game name");
      return { ...PLAN, file_name: `${name}.m3u` };
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Drop the discs of one game"), {
      target: { files: [new File(["one"], "Disc 1.cue"), new File(["two"], "Disc 2.cue")] },
    });

    const field = await screen.findByLabelText("Game name");
    await screen.findByText(/Type a game name/);
    expect(screen.queryByRole("button", { name: "Copy details" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Create/ })).toBeNull();

    fireEvent.change(field, { target: { value: "FF7" } });
    await screen.findByRole("button", { name: "Create FF7.zip" });
    expect(screen.getByLabelText("Game name")).toBe(field);
  });

  it("keeps the other loose disc when one is removed while the discs still ask for a game name", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async () => {
      throw new Error("The discs give no game name. Type a game name");
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("Disc 1.cue", "Disc 2.cue");
    await screen.findByText(/Type a game name/);

    fireEvent.click(await screen.findByRole("button", { name: "Remove Disc 1.cue" }));
    await screen.findByRole("button", { name: "Remove Disc 2.cue" });
    expect(screen.queryByRole("button", { name: "Remove Disc 1.cue" })).toBeNull();
    expect(screen.queryByLabelText("Drop the discs of one game")).toBeNull();
  });

  it("keeps the added files listed, each with a button to take it out, when they make no playlist", async () => {
    vi.mocked(planBrowserPlaylist).mockImplementation(async () => {
      throw new Error("No disc files");
    });
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    addLooseDiscs("notes.txt");

    await screen.findByText("No disc files");
    fireEvent.click(await screen.findByRole("button", { name: "Remove notes.txt" }));
    expect(screen.getByLabelText("Drop the discs of one game")).toBeTruthy();
  });

  it("says why a game name cannot be used, and holds the ZIP", async () => {
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const create = await dropDiscs();

    fireEvent.change(screen.getByLabelText("Game name"), { target: { value: "CON" } });
    const problem = await screen.findByText('Windows reserves the name "CON".');
    expect(problem.closest(".notice")?.classList.contains("error")).toBe(true);
    expect((create as HTMLButtonElement).disabled).toBe(true);
  });

  it("frees a ZIP that finishes after the page was left, without saving it", async () => {
    const output = zipOutput();
    const write: { signal: AbortSignal | null; finish: ((value: unknown) => void) | null } = {
      finish: null,
      signal: null,
    };
    support.writeZip.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((resolve) => {
          write.signal = signal;
          write.finish = resolve;
        }),
    );
    const { unmount } = render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();
    fireEvent.click(screen.getByRole("button", { name: "Create Game.zip" }));
    await waitFor(() => expect(write.finish).not.toBeNull());

    unmount();
    write.finish?.(output);

    await waitFor(() => expect(output.dispose).toHaveBeenCalled());
    expect(write.signal?.aborted).toBe(true);
    expect(output.saveAs).not.toHaveBeenCalled();
  });

  it("keeps a ZIP stored but stops offering it when Identify renames the game while it is saving", async () => {
    const output = zipOutput();
    const saving: { finish: (() => void) | null } = { finish: null };
    output.saveAs.mockImplementation(
      () =>
        new Promise<undefined>((resolve) => {
          saving.finish = () => resolve(undefined);
        }),
    );
    support.writeZip.mockResolvedValue(output);
    const identified: { finish: ((value: { name: string }) => void) | null } = { finish: null };
    support.identify.mockImplementation(
      () =>
        new Promise((resolve) => {
          identified.finish = resolve;
        }),
    );
    vi.mocked(planBrowserPlaylist).mockImplementation(async ({ name }) => ({
      ...PLAN,
      file_name: `${name || "Game"}.m3u`,
    }));
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    const create = await dropDiscs();
    fireEvent.click(create);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledTimes(1));

    identified.finish?.({ name: "Final Fantasy VII" });
    await waitFor(() =>
      expect(vi.mocked(planBrowserPlaylist)).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Final Fantasy VII" }),
      ),
    );
    expect(output.dispose).not.toHaveBeenCalled();

    saving.finish?.();
    await screen.findByRole("button", { name: "Create Final Fantasy VII.zip" });
    expect(screen.queryByRole("button", { name: /^Download / })).toBeNull();
    expect(output.dispose).not.toHaveBeenCalled();
  });

  it("shows the ZIP's progress and cancels it without an error or a saved file", async () => {
    const output = zipOutput();
    let signal: AbortSignal | undefined;
    let report: ((event: { percent: number }) => void) | undefined;
    support.writeZip.mockImplementation(
      ({ onEvent, signal: given }: { onEvent: typeof report; signal: AbortSignal }) =>
        new Promise((resolve) => {
          signal = given;
          report = onEvent;
          // A runtime may finish after the abort. The page MUST still free what it made.
          given.addEventListener("abort", () => resolve(output));
        }),
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    fireEvent.click(screen.getByRole("button", { name: "Create Game.zip" }));
    await waitFor(() => expect(report).toBeDefined());
    report?.({ percent: 42.4 });
    const progress = await screen.findByText("42%");
    expect(progress.closest(".prog")?.textContent).toContain("Creating Game.zip…");
    expect(screen.queryByRole("button", { name: "Create Game.zip" })).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Cancel operation" }));
    await createButton();
    expect(signal?.aborted).toBe(true);
    expect(output.saveAs).not.toHaveBeenCalled();
    expect(output.dispose).toHaveBeenCalled();
    expect(screen.queryByText(/Downloaded/)).toBeNull();
    expect((screen.getByRole("button", { name: "Create Game.zip" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("warns before leaving while a ZIP is being written", async () => {
    support.writeZip.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("cancelled")))),
    );
    const onSessionChange = vi.fn();
    render(<PlaylistForm onSessionChange={onSessionChange} />);
    await dropDiscs();
    expect(onSessionChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole("button", { name: "Create Game.zip" }));
    await waitFor(() => expect(onSessionChange).toHaveBeenLastCalledWith(true));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel operation" }));
    await waitFor(() => expect(onSessionChange).toHaveBeenLastCalledWith(false));
  });

  it("says to add the discs again when they are dropped while a ZIP is being written", async () => {
    planEveryFile();
    support.writeZip.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("cancelled")))),
    );
    const form = (id: number, ...names: string[]) => (
      <PlaylistForm onSessionChange={vi.fn()} pageDrop={{ files: names.map((name) => new File(["x"], name)), id }} />
    );
    const { rerender } = render(form(1, "Game (Disc 1).cue", "Game (Disc 2).cue"));
    fireEvent.click(await readyButton("Create Game.zip"));
    await waitFor(() => expect(support.writeZip).toHaveBeenCalledOnce());
    rerender(form(2, "Game (Disc 3).cue"));
    expect(await screen.findByText("Wait for this to finish, then add the files again.")).toBeTruthy();
    expect(support.writeZip.mock.calls[0]?.[0].signal.aborted).toBe(false);

    fireEvent.click(await screen.findByRole("button", { name: "Cancel operation" }));
    await readyButton("Create Game.zip");
    rerender(form(3, "Game (Disc 3).cue"));
    expect(await screen.findByText("Game (Disc 3).cue")).toBeTruthy();
    expect(screen.queryByText("Wait for this to finish, then add the files again.")).toBeNull();
  });

  it("keeps warning before leaving while the ZIP is kept for its download", async () => {
    support.writeZip.mockResolvedValue(zipOutput());
    const onSessionChange = vi.fn();
    render(<PlaylistForm onSessionChange={onSessionChange} />);
    const create = await dropDiscs();

    await createZip(create);
    expect(onSessionChange).toHaveBeenLastCalledWith(true);
    addLooseDiscs("Game (Disc 3).cue");
    await readyButton("Create Game.zip");
    expect(onSessionChange).toHaveBeenLastCalledWith(true);

    dropFolder("Other", { "Other (Disc 1).cue": "one" });
    await waitFor(() => expect(onSessionChange).toHaveBeenLastCalledWith(false));
  });

  it("shows no error when the engine fails because the ZIP write was cancelled", async () => {
    support.writeZip.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("The playlist run was cancelled by the engine.")));
        }),
    );
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    fireEvent.click(screen.getByRole("button", { name: "Create Game.zip" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel operation" }));
    await createButton();
    expect(screen.queryByText(/cancelled by the engine/)).toBeNull();
  });

  it("shows an error from the write as a notice the user can dismiss", async () => {
    support.writeZip.mockRejectedValue(new Error("The browser ran out of storage"));
    render(<PlaylistForm onSessionChange={vi.fn()} />);
    await dropDiscs();

    fireEvent.click(screen.getByRole("button", { name: "Create Game.zip" }));
    const notice = (await screen.findByText("The browser ran out of storage")).closest(".notice") as HTMLElement;
    expect(within(notice).getByRole("button", { name: "Copy details" })).toBeTruthy();
    fireEvent.click(within(notice).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("The browser ran out of storage")).toBeNull();
  });

  it("shows its labels in the chosen language", async () => {
    await preloadCatalog("de");
    render(
      <RomWeaverSettingsProvider settings={{ language: "de" }}>
        <PlaylistForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    fireEvent.change(screen.getByLabelText("Discs eines Spiels hier ablegen"), {
      target: { files: [new File(["two"], "Game (Disc 2).cue"), new File(["one"], "Game (Disc 1).cue")] },
    });

    expect(await screen.findByRole("button", { name: "Game.zip erstellen" })).toBeTruthy();
    expect(screen.getByLabelText("Spielname")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Spielordner öffnen" })).toBeTruthy();
    expect(screen.getByText("2 Discs")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Vorschau/ })).toBeTruthy();
  });
});
