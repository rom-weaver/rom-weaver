// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getWorkbenchActivity } from "../../../src/lib/activity-store.ts";
import { preloadCatalog } from "../../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { SaveEditor } from "../../../src/webapp/components/save-editor.tsx";
import { getAgentWorkflow } from "../../../src/webapp/agent/workflow-registry.ts";

const {
  compressFiles,
  convertSaves,
  triggerBrowserDownload,
  createSave,
  listSaveGames,
  identifySave,
  inspectSave,
  previewSaveFields,
  setSaveFields,
  listEmulatorSaves,
  replaceEmulatorSaveSram,
  setEmulatorSavePreview,
  stageEmulatorCardFiles,
  clearPendingTestSave,
  stagePendingTestSave,
  restartCurrentGameWithSave,
  useEmulatorSession,
} = vi.hoisted(() => ({
  compressFiles: vi.fn(),
  convertSaves: vi.fn(),
  triggerBrowserDownload: vi.fn(async () => undefined),
  identifySave: vi.fn(),
  createSave: vi.fn(),
  listSaveGames: vi.fn(),
  inspectSave: vi.fn(),
  previewSaveFields: vi.fn(),
  setSaveFields: vi.fn(),
  listEmulatorSaves: vi.fn(),
  replaceEmulatorSaveSram: vi.fn(),
  setEmulatorSavePreview: vi.fn(),
  stageEmulatorCardFiles: vi.fn(),
  clearPendingTestSave: vi.fn(),
  stagePendingTestSave: vi.fn(),
  restartCurrentGameWithSave: vi.fn(),
  useEmulatorSession: vi.fn(),
}));

vi.mock("../../../src/platform/browser/browser-save-api.ts", () => ({
  createSave,
  listSaveGames,
  identifySave,
  inspectSave,
  previewSaveFields,
  setSaveFields,
}));
vi.mock("../../../src/platform/browser/browser-save-convert-api.ts", () => ({ convertSaves }));
vi.mock("../../../src/platform/browser/browser-download.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/platform/browser/browser-download.ts")>()),
  triggerBrowserDownload,
}));
vi.mock("../../../src/webapp/compress-service.ts", () => ({ compressFiles }));
vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({ browserRuntime: {} }));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  getSavedGameId: (await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>())
    .getSavedGameId,
  listEmulatorSaves,
  readImportBytes: async (file: Blob) => new Uint8Array(await file.arrayBuffer()),
  replaceEmulatorSaveSram,
  setEmulatorSavePreview,
  stageEmulatorCardFiles,
  clearPendingTestSave,
  stagePendingTestSave,
}));
vi.mock("../../../src/public/react/emulator-session-store.ts", () => ({
  restartCurrentGameWithSave,
  useEmulatorSession,
}));

afterEach(cleanup);

const documentResult = (fields) => ({
  document: {
    active_slot: 0,
    counter: 8,
    handler_id: "pokemon-gen3",
    identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" },
    integrity: { issues: [], state: "valid" },
    platform: "gba",
    save_format: "gba_flash_128k",
    save_format_name: "Flash 128 KiB",
    save_size: 131072,
    sections: [],
    fields,
    warnings: [],
  },
});
const toggle = (id: string, label: string, kind = "bitfield_boolean") => ({
  constraints: { choices: [], max: null, max_length: null, min: null },
  description: label,
  editable: true,
  encoding: null,
  id,
  kind,
  label,
  section_id: 0,
  step: null,
  value: { bool: false },
  warnings: [],
});

const textField = (overrides = {}) => ({
  constraints: { choices: [], max: null, max_length: 8, min: null },
  description: "Trainer name",
  editable: true,
  encoding: "pokemon_gen3_english",
  id: "name",
  kind: "text",
  label: "Name",
  section_id: 0,
  step: null,
  value: { text: "ASH" },
  warnings: [],
  ...overrides,
});
const moneyField = (overrides = {}) => ({
  constraints: { choices: [], min: 0, max: 999999, max_length: null },
  description: "Money",
  editable: true,
  encoding: null,
  id: "money",
  kind: "unsigned_integer",
  label: "Money",
  section_id: 1,
  step: 1,
  value: { u32: 5000 },
  warnings: [],
  ...overrides,
});
const genericFields = [
  textField({ id: "trainer.name" }),
  moneyField({ id: "trainer.money", kind: "unsigned_integer" }),
  {
    constraints: { choices: ["male", "female"], max: null, max_length: null, min: null },
    description: "Gender",
    editable: true,
    encoding: null,
    id: "trainer.gender",
    kind: "enum",
    label: "Gender",
    section_id: 0,
    step: null,
    value: { enum: "male" },
    warnings: [],
  },
  {
    constraints: { choices: [], max: null, max_length: null, min: null },
    description: "Badge",
    editable: false,
    encoding: null,
    id: "progress.badge_1",
    kind: "read_only_integer",
    label: "Badge 1",
    section_id: 2,
    step: null,
    value: { u32: 1 },
    warnings: [],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  useEmulatorSession.mockReturnValue({ currentGameId: null, entries: [] });
  listSaveGames.mockResolvedValue({
    games: [
      { identity: { id: "zelda-a-link-to-the-past", name: "Zelda" }, platform: "snes", supported_save_sizes: [4] },
      { identity: { id: "pokemon-ruby", name: "Ruby" }, platform: "gba", supported_save_sizes: [4, 131072] },
    ],
    generationGames: ["zelda-a-link-to-the-past"],
  });
  createSave.mockResolvedValue(new File(["fresh save"], "zelda.sav"));
  listEmulatorSaves.mockResolvedValue([]);
  clearPendingTestSave.mockResolvedValue(undefined);
  stagePendingTestSave.mockResolvedValue(undefined);
  identifySave.mockResolvedValue({
    recognition: {
      candidates: [{ identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" } }],
      outcome: { recognized: {} },
    },
  });
  inspectSave.mockResolvedValue({
    ...documentResult([textField(), moneyField()]),
    rawSave: new Uint8Array([115, 97, 118, 101]),
  });
  previewSaveFields.mockResolvedValue({
    preview: { changed: true, changes: [{ field: "money" }], touched_sections: [0] },
  });
  setSaveFields.mockResolvedValue({
    output: {
      dispose: vi.fn(),
      fileName: "edited.sav",
      path: "/work/edited.sav",
      saveAs: vi.fn(),
      size: 10,
      vfs: {},
    },
  });
  replaceEmulatorSaveSram.mockImplementation(async (gameId: string, data: Uint8Array) => ({
    gameId,
    gameName: gameId,
    label: "Ruby",
    sram: new Uint8Array(data),
    state: new Uint8Array([3]),
    updatedAt: 2,
  }));
});

const chooseFile = async (name = "game.sav") => {
  const input = document.querySelector("input[type=file]");
  if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
  fireEvent.change(input, { target: { files: [new File(["save"], name)] } });
  await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
};

const openBrowse = () => {
  fireEvent.click(screen.getByRole("button", { name: "Find & browse" }));
  return screen.findByLabelText("Search games");
};

describe("SaveEditor", () => {
  it("uses the compiled save catalog without a schema-pack control", () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Load schema pack" })).toBeNull();
    expect(screen.getByRole("button", { name: "Find & browse" })).toBeTruthy();
  });
  it("warns when the ROM loaded in Test cannot play the save", async () => {
    useEmulatorSession.mockReturnValue({
      currentGameId: "rom-1",
      entries: [{ id: "rom-1", checksum: "b".repeat(40), core: "snes9x", fileName: "Other.sfc" }],
    });
    const { container } = render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={vi.fn()} />);
    await chooseFile();
    expect(container.querySelector(".notice.warn")?.textContent).toContain("Other.sfc does not match this save");
    expect(container.querySelector(".save-status")).toBeNull();
  });
  it("offers Test for a GameCube save only while a GameCube game is loaded", async () => {
    useEmulatorSession.mockReturnValue({
      currentGameId: "rom-1",
      entries: [{ id: "rom-1", checksum: "b".repeat(40), core: "snes", fileName: "Game.sfc" }],
    });
    inspectSave.mockResolvedValue({
      ...documentResult([textField()]),
      document: { ...documentResult([textField()]).document, platform: "gamecube", save_format: "gamecube_gci" },
    });
    const { container } = render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={vi.fn()} />);
    await chooseFile();
    expect(container.querySelector(".notice.warn")?.textContent).toContain("Game.sfc does not match this save");
    expect(screen.queryByRole("button", { name: /^Play with this save/ })).toBeNull();

    cleanup();
    useEmulatorSession.mockReturnValue({
      currentGameId: "rom-2",
      entries: [{ id: "rom-2", checksum: "c".repeat(40), core: "dolphin", fileName: "Game.rvz" }],
    });
    render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={vi.fn()} />);
    await chooseFile();
    expect(await screen.findByRole("button", { name: /^Play with this save/ })).toBeTruthy();
  });
  it("tests the raw bytes of a wrapped save in the ROM on Test", async () => {
    const checksum = "a".repeat(40);
    useEmulatorSession.mockReturnValue({
      currentGameId: "rom-1",
      entries: [{ id: "rom-1", checksum, core: "gba", fileName: "Ruby.gba" }],
    });
    inspectSave.mockResolvedValueOnce({
      ...documentResult([textField()]),
      document: { ...documentResult([textField()]).document, save_size: 4 },
    });
    convertSaves.mockResolvedValueOnce({ files: [new File([new Uint8Array([1, 2, 3, 4])], "save.srm")], warnings: [] });
    const onSelectTab = vi.fn();
    render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={onSelectTab} />);
    const input = document.querySelector("input[type=file]");
    if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([9, 9, 1, 2, 3, 4])], "save.sps")] },
    });
    await waitFor(() =>
      expect((screen.getByRole("button", { name: /^Play with this save/ }) as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Play with this save/ }));
    await waitFor(() => expect(clearPendingTestSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(setEmulatorSavePreview).toHaveBeenCalledWith(checksum, new Uint8Array([1, 2, 3, 4])));
    expect(convertSaves).toHaveBeenLastCalledWith(
      expect.objectContaining({
        files: [expect.objectContaining({ name: "save.sps", size: 6 })],
        format: "retroarch",
        system: "gba",
      }),
    );
    expect(restartCurrentGameWithSave).toHaveBeenCalledWith("rom-1");
    expect(onSelectTab).toHaveBeenCalledWith("test");
  });
  it("tests an edited GameCube save from the player's card", async () => {
    const checksum = "a".repeat(40);
    useEmulatorSession.mockReturnValue({
      currentGameId: "rom-1",
      entries: [{ id: "rom-1", checksum, core: "dolphin", fileName: "Melee.iso" }],
    });
    inspectSave.mockResolvedValueOnce({
      document: { ...documentResult([textField()]).document, platform: "gamecube", save_size: 0x2040 },
    });
    convertSaves.mockResolvedValueOnce({ files: [new File([new Uint8Array(0x2040)], "save.gci")], warnings: [] });
    render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={vi.fn()} />);
    await chooseFile("save.gcs");
    fireEvent.click(await screen.findByRole("button", { name: /^Play with this save/ }));
    await waitFor(() => expect(restartCurrentGameWithSave).toHaveBeenCalledWith("rom-1"));
    expect(stageEmulatorCardFiles).toHaveBeenCalledWith(
      checksum,
      [expect.objectContaining({ path: expect.any(String) })],
      true,
    );
    expect(setEmulatorSavePreview).not.toHaveBeenCalled();
  });
  it("stages the whole file, which Test converts for the ROM that loads", async () => {
    inspectSave.mockResolvedValueOnce({
      document: { ...documentResult([textField()]).document, save_size: 131072 },
    });
    const onSelectTab = vi.fn();
    render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={onSelectTab} />);
    await chooseFile("save.psv");
    fireEvent.click(screen.getByRole("button", { name: /^Choose ROM and test/ }));
    await waitFor(() => expect(stagePendingTestSave).toHaveBeenCalledTimes(1));
    expect(stagePendingTestSave.mock.calls[0][0].data).toMatchObject({ name: "save.psv", size: 4 });
    expect(onSelectTab).toHaveBeenCalledWith("test");
  });
  it("keeps a save ready while the user chooses a ROM on Test", async () => {
    inspectSave.mockResolvedValueOnce({
      document: { ...documentResult([textField()]).document, save_size: 4 },
    });
    const onSelectTab = vi.fn();
    render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={onSelectTab} />);
    await chooseFile();
    fireEvent.click(screen.getByRole("button", { name: /^Choose ROM and test/ }));
    await waitFor(() =>
      expect(stagePendingTestSave).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ name: "game.sav", size: 4 }),
          fileName: "game.sav",
          gameId: "pokemon-ruby",
          platform: "gba",
        }),
      ),
    );
    expect(onSelectTab).toHaveBeenCalledWith("test");
  });
  it.each(["unchanged", "edited"])("drops a Test of the old %s save when a new save is added", async (state) => {
    const checksum = "a".repeat(40);
    useEmulatorSession.mockReturnValue({
      currentGameId: "rom-1",
      entries: [{ id: "rom-1", checksum, core: "gba", fileName: "Ruby.gba" }],
    });
    inspectSave.mockResolvedValue(documentResult([textField()]));
    let finishConversion: (value: object) => void = () => undefined;
    convertSaves.mockImplementation(() => new Promise((resolve) => (finishConversion = resolve)));
    const converted = (byte: number) => ({ files: [new File([new Uint8Array([byte])], "save.srm")], warnings: [] });
    setSaveFields.mockResolvedValueOnce({
      output: {
        dispose: vi.fn(),
        path: "/work/edited.sav",
        vfs: { getFile: async () => new File(["x"], "edited.sav") },
      },
    });
    const onSelectTab = vi.fn();
    const form = (id: number, ...names: string[]) => (
      <SaveEditor
        onSelectTab={onSelectTab}
        onSessionChange={vi.fn()}
        pageDrop={{ files: names.map((name) => new File(["save"], name)), id }}
      />
    );
    const { rerender } = render(form(1, "old.sav"));
    const test = (await screen.findByRole("button", { name: /^Play with this save/ })) as HTMLButtonElement;
    await waitFor(() => expect(test.disabled).toBe(false));
    if (state === "edited") fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.click(test);
    await waitFor(() => expect(convertSaves).toHaveBeenCalledTimes(1));

    // The new save is still being recognized when the old one has been converted.
    let finishIdentify: (value: object) => void = () => undefined;
    identifySave.mockReturnValueOnce(new Promise((resolve) => (finishIdentify = resolve)));
    rerender(form(2, "new.sav"));
    if (state === "edited") fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await screen.findByText("new.sav");
    await act(async () => finishConversion(converted(1)));
    expect(setEmulatorSavePreview).not.toHaveBeenCalled();
    expect(restartCurrentGameWithSave).not.toHaveBeenCalled();
    expect(onSelectTab).not.toHaveBeenCalled();
    expect(getWorkbenchActivity().state).toBe("running");

    await act(async () =>
      finishIdentify({
        recognition: { candidates: [{ identity: { id: "pokemon-ruby" } }], outcome: { recognized: {} } },
      }),
    );
    const testAgain = (await screen.findByRole("button", { name: /^Play with this save/ })) as HTMLButtonElement;
    await waitFor(() => expect(testAgain.disabled).toBe(false));
    fireEvent.click(testAgain);
    await waitFor(() => expect(convertSaves).toHaveBeenCalledTimes(2));
    await act(async () => finishConversion(converted(2)));
    await waitFor(() => expect(onSelectTab).toHaveBeenCalledWith("test"));
    expect(setEmulatorSavePreview.mock.calls).toEqual([[checksum, new Uint8Array([2])]]);
  });
  it("generates supported fresh saves and downloads unchanged defaults", async () => {
    inspectSave.mockResolvedValueOnce({
      document: {
        ...documentResult([textField(), moneyField()]).document,
        identity: { id: "zelda-a-link-to-the-past", name: "Zelda", family: "zelda" },
      },
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    expect(listSaveGames).not.toHaveBeenCalled();
    await openBrowse();
    /* Every supported game lists, including ones that cannot start a fresh save. */
    expect(screen.getByRole("button", { name: /Ruby/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
    expect(createSave).toHaveBeenCalledWith(expect.objectContaining({ game: "zelda-a-link-to-the-past" }));
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(setSaveFields).toHaveBeenCalled());
    expect(setSaveFields).toHaveBeenCalledWith(
      expect.objectContaining({
        create: true,
        assignments: [],
        game: "zelda-a-link-to-the-past",
      }),
    );
  });

  const mockMarioAndZelda = () => {
    listSaveGames.mockResolvedValueOnce({
      games: [
        {
          identity: { id: "super-mario-world", name: "Super Mario World" },
          platform: "snes",
          supported_save_sizes: [2048],
        },
        {
          identity: { id: "super-mario-world-schema", name: "Super Mario World (File 1)" },
          file: { game: "Super Mario World", number: 1 },
          platform: "snes",
          supported_save_sizes: [2048],
        },
        {
          identity: { id: "super-mario-world-file-2-schema", name: "Super Mario World (File 2)" },
          file: { game: "Super Mario World", number: 2 },
          platform: "snes",
          supported_save_sizes: [2048],
        },
        {
          identity: { id: "zelda-a-link-to-the-past", name: "Zelda" },
          platform: "snes",
          supported_save_sizes: [8192],
        },
      ],
      generationGames: ["super-mario-world", "super-mario-world-schema", "zelda-a-link-to-the-past"],
    });
    inspectSave.mockResolvedValue(documentResult([textField()]));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    return openBrowse();
  };

  it("lists one entry per game and creates the all-files save by default", async () => {
    await mockMarioAndZelda();
    expect(screen.getByRole("button", { name: "Super Mario World SNES" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Zelda/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/schema/i);
    fireEvent.click(screen.getByRole("button", { name: "Super Mario World SNES" }));
    await waitFor(() => expect(createSave).toHaveBeenCalledTimes(1));
    expect(createSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "super-mario-world" }));
  });

  it("creates the File 1 profile from the card's File 1 button", async () => {
    await mockMarioAndZelda();
    fireEvent.click(screen.getByRole("button", { name: "Super Mario World: File 1" }));
    await waitFor(() => expect(createSave).toHaveBeenCalledTimes(1));
    expect(createSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "super-mario-world-schema" }));
  });

  it("lists games that cannot start a fresh save and opens the drop flow with their profile", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    fireEvent.click(screen.getByRole("button", { name: /Ruby/ }));
    expect(createSave).not.toHaveBeenCalled();
    expect(screen.getByText("Drop your save for Ruby.")).toBeTruthy();
    await chooseFile();
    expect(inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "pokemon-ruby" }));
    expect(screen.queryByText("Drop your save for Ruby.")).toBeNull();
  });

  it("names the PlayStation platform in Find & browse", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [
        { identity: { id: "tekken-3", name: "Tekken 3" }, platform: "playstation", supported_save_sizes: [131072] },
      ],
      generationGames: [],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    expect(screen.getByRole("button", { name: /Tekken 3/ }).textContent).toContain("PlayStation");
    expect(screen.queryByText("PLAYSTATION")).toBeNull();
  });

  it("keeps the candidates listed when the picked one fails to open", async () => {
    identifySave.mockResolvedValueOnce({
      recognition: {
        candidates: [
          { identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" }, platform: "gba" },
          { identity: { family: "gen3", id: "pokemon-sapphire", name: "Sapphire" }, platform: "gba" },
        ],
        outcome: { ambiguous: {} },
      },
    });
    inspectSave.mockRejectedValueOnce(new Error("The selected slot is empty."));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[type=file]");
    if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
    fireEvent.change(input, { target: { files: [new File(["save"], "game.sav")] } });
    fireEvent.click(await screen.findByRole("button", { name: /Ruby/ }));
    expect(await screen.findByText("The selected slot is empty.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy details" })).not.toBeNull();
    const sapphire = screen.getByRole("button", { name: /Sapphire/ }) as HTMLButtonElement;
    await waitFor(() => expect(sapphire.disabled).toBe(false));
    fireEvent.click(sapphire);
    await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
    expect(inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "pokemon-sapphire" }));
  });
  it("shows the inspect error when a browsed profile's drop is rejected", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    fireEvent.click(screen.getByRole("button", { name: /Ruby/ }));
    inspectSave.mockRejectedValueOnce(new Error("The selected slot is empty."));
    const input = document.querySelector("input[type=file]");
    if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
    fireEvent.change(input, { target: { files: [new File(["save"], "game.sav")] } });
    expect(await screen.findByText("The selected slot is empty.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy details" })).not.toBeNull();
  });

  it("takes Reset all back with Undo reset until the next edit", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    const name = screen.getByLabelText("Name") as HTMLInputElement;
    const original = name.value;
    fireEvent.change(name, { target: { value: "ZZZ" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(original);
    fireEvent.click(screen.getByRole("button", { name: "Undo reset" }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("ZZZ");
    expect(screen.queryByRole("button", { name: "Undo reset" })).toBeNull();
  });

  it("drops the Undo reset snapshot for good once a field is edited and set back", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    const original = (screen.getByLabelText("Name") as HTMLInputElement).value;
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "ZZZ" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect(screen.getByRole("button", { name: "Undo reset" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "AAA" } });
    expect(screen.queryByRole("button", { name: "Undo reset" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: original } });
    expect(screen.queryByRole("button", { name: "Undo reset" })).toBeNull();
  });

  it("offers one button per file on the game's card and none for a game without file profiles", async () => {
    await mockMarioAndZelda();
    expect(screen.getByRole("button", { name: "Super Mario World: File 2" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Zelda: File/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: /: File \d/ })).toHaveLength(2);
  });

  it("shows a game's regions and card blocks as one card with a select and an Open button", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: ["USA, card block 1", "Europe, card block 1", "USA, card block 2"].map((label, index) => ({
        identity: { id: `ps-game-${index}`, name: `PS Game (${label})` },
        variant: { game: "PS Game", label },
        platform: "playstation",
        supported_save_sizes: [131072],
      })),
      generationGames: [],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    expect(screen.getAllByText("PS Game")).toHaveLength(1);
    const select = screen.getByRole("combobox", { name: "PS Game: Region and card block" }) as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "USA, card block 1",
      "Europe, card block 1",
      "USA, card block 2",
    ]);
    fireEvent.change(select, { target: { value: "ps-game-2" } });
    fireEvent.click(screen.getByRole("button", { name: "PS Game: Open" }));
    expect(screen.getByText("Drop your save for PS Game, USA, card block 2.")).toBeTruthy();
    await chooseFile();
    expect(inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "ps-game-2" }));
  });

  it("finds a game by a region and preselects the matching variant", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [
        {
          identity: { id: "ps-game-0", name: "PS Game (Japan, card block 1)" },
          variant: { game: "PS Game", label: "Japan, card block 1" },
          platform: "playstation",
          supported_save_sizes: [131072],
        },
        {
          identity: { id: "ps-game-1", name: "PS Game (Europe, card block 1)" },
          variant: { game: "PS Game", label: "Europe, card block 1" },
          platform: "playstation",
          supported_save_sizes: [131072],
        },
      ],
      generationGames: [],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "europe" } });
    expect(screen.getByText("PS Game")).toBeTruthy();
    const select = screen.getByRole("combobox", { name: "PS Game: Region and card block" }) as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("Europe, card block 1");
  });

  it("shows a game with only file profiles as one card with a button per file", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [3, 1, 2].map((number) => ({
        identity: { id: `lonely-file-${number}`, name: `Lonely Game (EEPROM, File ${number})` },
        file: { game: "Lonely Game (EEPROM)", number },
        platform: "nintendo-64",
        supported_save_sizes: [512],
      })),
      generationGames: [],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    expect(screen.getByText("Lonely Game (EEPROM)")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Lonely Game \(EEPROM\): File/ }).map((b) => b.textContent)).toEqual([
      "File 1",
      "File 2",
      "File 3",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Lonely Game (EEPROM): File 2" }));
    expect(screen.getByText("Drop your save for Lonely Game (EEPROM), File 2.")).toBeTruthy();
    await chooseFile();
    expect(inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "lonely-file-2" }));
  });

  it("shows only editable properties for a fresh save", async () => {
    inspectSave.mockResolvedValueOnce({
      document: {
        ...documentResult(genericFields).document,
        identity: { id: "zelda-a-link-to-the-past", name: "Zelda", family: "zelda" },
      },
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
    expect(screen.queryByLabelText("Badge 1")).toBeNull();
    expect(screen.queryByRole("group", { name: "progress" })).toBeNull();
  });

  it("shows generation errors without hiding the generator", async () => {
    createSave.mockRejectedValueOnce(new Error("Generation failed"));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    await waitFor(() => expect(screen.getByText("Generation failed")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Copy details" })).not.toBeNull();
    expect(screen.getByRole("button", { name: /Zelda/ })).toBeTruthy();
    // The drop tab shows the same failure.
    fireEvent.click(screen.getByRole("button", { name: "Drop a save" }));
    expect(screen.queryByRole("button", { name: "Copy details" })).not.toBeNull();
  });
  it("filters games by search text and system", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [
        { identity: { id: "zelda-a-link-to-the-past", name: "Zelda" }, platform: "snes", supported_save_sizes: [4] },
        { identity: { id: "pokemon-ruby", name: "Ruby" }, platform: "gba", supported_save_sizes: [4] },
      ],
      generationGames: ["zelda-a-link-to-the-past", "pokemon-ruby"],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const search = await openBrowse();
    fireEvent.change(search, { target: { value: "rub" } });
    expect(screen.queryByRole("button", { name: /Zelda/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Ruby/ })).toBeTruthy();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("System"), { target: { value: "snes" } });
    expect(screen.queryByRole("button", { name: /Ruby/ })).toBeNull();
    fireEvent.change(search, { target: { value: "nothing" } });
    expect(screen.getByRole("status").textContent).toBe("No games match.");
  });
  const choiceField = (id, label, choices) => ({
    constraints: { choices, max: null, max_length: null, min: null },
    description: label,
    editable: true,
    encoding: null,
    id,
    kind: "enum",
    label,
    section_id: 0,
    step: null,
    value: { enum: choices[0] },
    warnings: [],
  });
  const flagField = (n) => ({
    constraints: { choices: [], max: null, max_length: null, min: null },
    description: `Boss ${n}`,
    editable: true,
    encoding: null,
    id: `progress.boss_${n}`,
    kind: "bitfield_boolean",
    label: `Boss ${n}`,
    section_id: 1,
    step: null,
    value: { bool: false },
    warnings: [],
  });
  it("shows an enum as a segment up to four choices and as a dropdown above", async () => {
    inspectSave.mockResolvedValue(
      documentResult([
        choiceField("trainer.four", "Four", ["a", "b", "c", "d"]),
        choiceField("trainer.five", "Five", ["a", "b", "c", "d", "e"]),
      ]),
    );
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[type=file]");
    fireEvent.change(input, { target: { files: [new File(["save"], "ruby.sav")] } });
    await waitFor(() => expect(screen.getByRole("radiogroup", { name: "Four" })).toBeTruthy());
    expect(screen.getByRole("combobox", { name: "Five" })).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Five" })).toBeNull();
  });
  it("selects and clears every flag in a group", async () => {
    inspectSave.mockResolvedValue(documentResult([flagField(1), flagField(2)]));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[type=file]");
    fireEvent.change(input, { target: { files: [new File(["save"], "ruby.sav")] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Select all" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getAllByRole("checkbox").every((box) => box.checked)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getAllByRole("checkbox").every((box) => !box.checked)).toBe(true);
  });
  it("lists a system once when the catalog spells its id two ways", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [
        { identity: { id: "ruby", name: "Ruby" }, platform: "gba", supported_save_sizes: [4] },
        { identity: { id: "emerald", name: "Emerald" }, platform: "game-boy-advance", supported_save_sizes: [4] },
      ],
      generationGames: ["ruby", "emerald"],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await openBrowse();
    const names = [...screen.getByLabelText("System").querySelectorAll("option")].map((option) => option.textContent);
    expect(names).toEqual(["All systems", "Game Boy Advance"]);
  });
  it("shows Back to results only for a save created from the browser", async () => {
    await mockMarioAndZelda();
    createSave.mockRejectedValueOnce(new Error("no save made"));
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    await screen.findByText("no save made");
    fireEvent.click(screen.getByRole("button", { name: "Drop a save" }));
    await chooseFile();
    expect(screen.queryByRole("button", { name: "Back to results" })).toBeNull();
  });

  it("drops Back to results when a dropped file replaces a save made from the browser", async () => {
    await mockMarioAndZelda();
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    await screen.findByRole("button", { name: "Back to results" });
    await chooseFile("other.sav");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Back to results" })).toBeNull());
  });
  it("returns to the browse results with the search kept", async () => {
    await mockMarioAndZelda();
    fireEvent.change(screen.getByLabelText("Search games"), { target: { value: "zel" } });
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Back to results" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    await waitFor(() => expect(screen.getByLabelText("Search games")).toBeTruthy());
    expect(screen.getByLabelText("Search games").value).toBe("zel");
  });
  it("re-enables the tabs when Back to results is clicked while a created save is still opening", async () => {
    await mockMarioAndZelda();
    inspectSave.mockReturnValueOnce(new Promise(() => undefined));
    fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to results" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Find & browse" })).toBeTruthy());
    expect((screen.getByRole("button", { name: "Find & browse" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Drop a save" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("swaps the drop zone for the browser and drops the tabs once a save is open", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    expect(document.querySelector("input[type=file]")).not.toBeNull();
    await openBrowse();
    expect(document.querySelector("input[type=file]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Drop a save" }));
    expect(document.querySelector("input[type=file]")).not.toBeNull();
    await chooseFile();
    expect(screen.queryByRole("button", { name: "Find & browse" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Drop a save" })).toBeNull();
  });
  it("names systems in full and filters on the full name", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [{ identity: { id: "ruby", name: "Ruby" }, platform: "gba", supported_save_sizes: [4] }],
      generationGames: ["ruby"],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const search = await openBrowse();
    expect(screen.getByRole("option", { name: "Game Boy Advance" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "advance" } });
    expect(screen.getByRole("button", { name: /Ruby/ })).toBeTruthy();
  });
  it("clears a game-list error when the retry succeeds", async () => {
    listSaveGames.mockRejectedValueOnce(new Error("List failed"));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Find & browse" }));
    await waitFor(() => expect(screen.getByText("List failed")).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry loading games" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Retry loading games" }));
    await waitFor(() => expect(screen.getByLabelText("Search games")).toBeTruthy());
    expect(screen.queryByText("List failed")).toBeNull();
  });
  it("renders generated text and integer controls", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("ASH");
    expect((screen.getByLabelText("Money") as HTMLInputElement).value).toBe("5,000");
  });

  it("supports generic field kinds and groups fields by their id prefix", async () => {
    inspectSave.mockResolvedValueOnce(documentResult(genericFields));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect(screen.getByRole("group", { name: "trainer" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "progress" })).toBeTruthy();
    const gender = screen.getByRole("radiogroup", { name: "Gender" });
    expect((gender.querySelector("input:checked") as HTMLInputElement).value).toBe("male");
    expect(screen.getByLabelText("Badge 1").textContent).toContain("1");
  });

  it("shows a toggle's id only when it differs from its label", async () => {
    inspectSave.mockResolvedValueOnce(
      documentResult([textField(), toggle("options.region_map_zoom", "Region map zoom"), toggle("flags.rtc", "Clock")]),
    );
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: true }}>
        <SaveEditor onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    await chooseFile();
    const ids = [...container.querySelectorAll(".save-editor-toggle-id")].map((node) => node.textContent);
    expect(ids).toEqual(["rtc"]);
    expect(screen.getByRole("checkbox", { name: "Region map zoom" })).toBeTruthy();
  });

  it("hides a toggle's raw id in Simple mode", async () => {
    inspectSave.mockResolvedValueOnce(documentResult([textField(), toggle("flags.rtc", "Clock")]));
    const { container } = render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect(screen.getByRole("checkbox", { name: "Clock" })).toBeTruthy();
    expect(container.querySelectorAll(".save-editor-toggle-id")).toHaveLength(0);
  });

  it("shows a lone yes/no field as a switch and writes the change", async () => {
    inspectSave.mockResolvedValueOnce(documentResult([textField(), toggle("options.rtc", "Clock", "boolean")]));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    const clock = screen.getByRole("switch", { name: "Clock" });
    expect(clock.checked).toBe(false);
    fireEvent.click(clock);
    expect(screen.getByRole("switch", { name: "Clock" }).checked).toBe(true);
    expect(screen.getByText("Was off")).toBeTruthy();
  });

  it("keeps the spaces typed into the output name", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    const name = screen.getByLabelText("Output filename") as HTMLTextAreaElement;
    fireEvent.change(name, { target: { value: "my save " } });
    expect(name.value).toBe("my save ");
    fireEvent.change(name, { target: { value: "my save 1" } });
    expect(name.value).toBe("my save 1");
  });

  it("shows a field error, keeps the typed text visible, and keeps the previous value stored", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Money"), { target: { value: "1000000" } });
    expect(screen.getByRole("alert").textContent).toBe("Enter a whole number from 0 to 999,999.");
    expect((screen.getByLabelText("Money") as HTMLInputElement).value).toBe("1000000");
    /* 999,999 steps is past the slider limit, so Money is a number box only. */
    expect(screen.queryByRole("slider", { name: "Money slider" })).toBeNull();
  });

  it("rejects hex, exponent and decimal text, and resets an invalid box that was never edited", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    const money = screen.getByLabelText("Money") as HTMLInputElement;
    for (const text of ["0x10", "1e3", "1.0"]) {
      fireEvent.change(money, { target: { value: text } });
      expect(screen.getByRole("alert").textContent).toContain("Enter a whole number from 0 to");
    }
    fireEvent.click(screen.getByRole("button", { name: "Reset Money" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(money.value).toBe("5,000");
  });

  it("filters properties without losing hidden edits", async () => {
    inspectSave.mockResolvedValueOnce(documentResult(genericFields));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Money"), { target: { value: "12345" } });
    const search = screen.getByRole("searchbox", { name: "Find a property" });
    fireEvent.change(search, { target: { value: "  NAME " } });
    expect(screen.queryByLabelText("Money")).toBeNull();
    expect(screen.getByLabelText("Name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preview changes" }));
    await waitFor(() => expect(previewSaveFields).toHaveBeenCalled());
    expect(previewSaveFields.mock.calls[0][0].assignments).toEqual(["trainer.money=12345"]);
    fireEvent.change(search, { target: { value: "missing property" } });
    expect(screen.getByText("No properties match this search.")).toBeTruthy();
    fireEvent.change(search, { target: { value: "" } });
    expect((screen.getByLabelText("Money") as HTMLInputElement).value).toBe("12,345");
  });

  it("keeps nested properties in their group and real file slots in tabs", async () => {
    inspectSave.mockResolvedValueOnce(
      documentResult([textField({ id: "trainer.name" }), moneyField({ id: "options.audio.volume" })]),
    );
    const first = render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("group", { name: "options" })).toBeTruthy();
    first.unmount();

    inspectSave.mockResolvedValueOnce(
      documentResult([
        textField({ id: "slot_1.player.name" }),
        moneyField({ id: "slot_1.resources.money" }),
        moneyField({ id: "slot_2.resources.money", value: { u32: 42 } }),
      ]),
    );
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "money" } });
    fireEvent.click(screen.getByRole("tab", { name: "File 2" }));
    expect((screen.getByLabelText("Money") as HTMLInputElement).value).toBe("42");
    expect(screen.queryByText("Edited")).toBeNull();
    fireEvent.change(screen.getByLabelText("Money"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("tab", { name: /File 1/ }));
    expect(screen.getByRole("tab", { name: /File 2.*Edited/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /File 1/ }).textContent).not.toContain("Edited");
  });

  it("names a slot tab with the word its field labels use", async () => {
    inspectSave.mockResolvedValueOnce(
      documentResult([
        textField({ id: "slot_1.text.greeting" }),
        moneyField({ id: "slot_1.resources.money", label: "Slot 1 money" }),
        moneyField({ id: "slot_2.resources.money", label: "File 2 money" }),
        moneyField({ id: "slot_3.resources.money", label: "Slot 30 money" }),
      ]),
    );
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Slot 1", "File 2", "File 3"]);
    const state = getAgentWorkflow("save-editor")?.getState() as { slots: { title: string }[] };
    expect(state.slots.map((slot) => slot.title)).toEqual(["Slot 1", "File 2", "File 3"]);
  });

  it("shows pending changes, supports one-field reset, all reset, and dry-run preview", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    expect(screen.getByText("ASH → MAY")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview changes" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Preview changes" }));
    await waitFor(() => expect(screen.getByText(/1 field change,/)).toBeTruthy());
    expect(document.querySelector(".save-editor-preview")?.textContent).not.toContain("sections");
    fireEvent.click(screen.getByRole("button", { name: "Reset Name" }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("ASH");
    fireEvent.change(screen.getByLabelText("Money"), { target: { value: "7000" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect((screen.getByLabelText("Money") as HTMLInputElement).value).toBe("5,000");
  });

  it("marks an edit with what it was, and closes the marker once the edited save is written", async () => {
    const { container } = render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    expect(screen.getByText("Was ASH")).toBeTruthy();
    expect(container.querySelector(".save-editor-field.is-changed")).not.toBeNull();
    expect(container.querySelector(".save-editor-field.is-written")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Download edited copy/ }));
    await waitFor(() => expect(screen.getByText("Downloaded. Was ASH")).toBeTruthy());
    expect(container.querySelector(".save-editor-field.is-written")).not.toBeNull();
  });

  const writtenOutput = (saveAs = vi.fn()) => ({
    dispose: vi.fn(),
    fileName: "edited.sav",
    path: "/work/edited.sav",
    saveAs,
    size: 4,
    vfs: { getFile: async () => new File([new Uint8Array([1, 2, 3, 4])], "edited.sav") },
  });
  it("writes the save under the typed name and chosen extension", async () => {
    setSaveFields.mockResolvedValueOnce({ output: writtenOutput() });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.change(screen.getByLabelText("Output filename"), { target: { value: "mysave" } });
    fireEvent.change(screen.getByLabelText("Output format"), { target: { value: "srm" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(setSaveFields).toHaveBeenCalled());
    expect(setSaveFields).toHaveBeenLastCalledWith(expect.objectContaining({ outputName: "mysave.srm" }));
  });
  it.each([
    ["mysave.sav", "sav", "mysave.sav"],
    ["mysave.SAV", "sav", "mysave.sav"],
    ["mysave.srm", "sav", "mysave.sav"],
    ["v1.2", "sav", "v1.2.sav"],
  ])("writes %s once under the %s format, never doubling the extension", async (typed, format, written) => {
    setSaveFields.mockResolvedValueOnce({ output: writtenOutput() });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.change(screen.getByLabelText("Output filename"), { target: { value: typed } });
    fireEvent.change(screen.getByLabelText("Output format"), { target: { value: format } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(setSaveFields).toHaveBeenCalled());
    expect(setSaveFields).toHaveBeenLastCalledWith(expect.objectContaining({ outputName: written }));
  });

  it("names the file the step will download in its heading", async () => {
    const { container } = render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    const heading = () => container.querySelector("#save-editor-output-name")?.closest(".step")?.textContent ?? "";
    expect(heading()).toContain("game-edited.sav");
    fireEvent.change(screen.getByLabelText("Compression"), { target: { value: "7z" } });
    expect(heading()).toContain("game-edited.7z");
  });
  it("downloads the plain save in its own tap after writing it", async () => {
    const written = writtenOutput();
    setSaveFields.mockResolvedValueOnce({ output: written });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(written.saveAs).toHaveBeenCalledTimes(1));
    expect(written.saveAs).toHaveBeenLastCalledWith();
    fireEvent.click(await screen.findByRole("button", { name: /^Download edited copy/ }));
    expect(written.saveAs).toHaveBeenCalledTimes(2);
    expect(written.saveAs).toHaveBeenLastCalledWith({ fileName: "edited.sav", interactive: true });
  });
  it("writes the edited save in another layout", async () => {
    const written = writtenOutput();
    setSaveFields.mockResolvedValueOnce({ output: written });
    convertSaves.mockResolvedValueOnce({
      files: [new File([new Uint8Array([9])], "converted.gsv")],
      warnings: ["the save was padded"],
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    const format = screen.getByLabelText("Output format") as HTMLSelectElement;
    expect([...format.options].map((option) => option.value)).toEqual(
      expect.arrayContaining(["sav", "layout:sps", "layout:gsv"]),
    );
    // Another system's layouts are not offered.
    expect([...format.options].map((option) => option.value)).not.toContain("layout:gme");
    fireEvent.change(format, { target: { value: "layout:gsv" } });
    const write = screen.getByRole("button", { name: "Write edited copy" }) as HTMLButtonElement;
    expect(write.disabled).toBe(true);
    const template = new File(["old"], "old.gsv");
    fireEvent.change(document.querySelector("#save-editor-template") as HTMLInputElement, {
      target: { files: [template] },
    });
    fireEvent.click(write);
    await waitFor(() =>
      expect(triggerBrowserDownload).toHaveBeenCalledWith(expect.any(File), "game-edited.gsv", expect.anything()),
    );
    expect(setSaveFields).toHaveBeenLastCalledWith(expect.objectContaining({ outputName: "game-edited.sav" }));
    const { files, ...options } = convertSaves.mock.calls[0][0];
    expect(files[0].name).toBe("game-edited.sav");
    expect(options).toMatchObject({ baseName: "game-edited", format: "gsv", template });
    expect(await screen.findByText("the save was padded")).toBeTruthy();
    expect(written.saveAs).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: /^Download edited copy/ }));
    expect(triggerBrowserDownload).toHaveBeenLastCalledWith(expect.any(File), "game-edited.gsv", {
      interactive: true,
    });
  });
  it("downloads a ZIP of the written save when ZIP is chosen", async () => {
    const written = writtenOutput();
    const archive = { dispose: vi.fn(), fileName: "archive.zip", saveAs: vi.fn() };
    setSaveFields.mockResolvedValueOnce({ output: written });
    compressFiles.mockResolvedValueOnce(archive);
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.change(screen.getByLabelText("Compression"), { target: { value: "zip" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(archive.saveAs).toHaveBeenCalledTimes(1));
    expect(archive.saveAs).toHaveBeenLastCalledWith({ fileName: "archive.zip" });
    const [files, options] = compressFiles.mock.calls[0];
    expect(files.map((file) => file.name)).toEqual(["game-edited.sav"]);
    expect(options.output).toEqual(expect.objectContaining({ compression: "zip", outputName: "game-edited" }));
    expect(written.saveAs).not.toHaveBeenCalled();
    expect(archive.dispose).not.toHaveBeenCalled();
    // The download is its own tap, and saveAs MUST be the first thing it awaits (#1893).
    fireEvent.click(await screen.findByRole("button", { name: /^Download edited copy/ }));
    expect(archive.saveAs).toHaveBeenCalledTimes(2);
    expect(archive.saveAs).toHaveBeenLastCalledWith({ fileName: "archive.zip", interactive: true });
    expect(written.saveAs).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Output filename"), { target: { value: "other" } });
    await waitFor(() => expect(archive.dispose).toHaveBeenCalled());
  });
  it("packs the written save in the new format when compression changes after a write", async () => {
    const written = writtenOutput();
    const zip = { dispose: vi.fn(), fileName: "archive.zip", saveAs: vi.fn() };
    const sevenZip = { dispose: vi.fn(), fileName: "archive.7z", saveAs: vi.fn() };
    setSaveFields.mockResolvedValueOnce({ output: written });
    compressFiles.mockResolvedValueOnce(zip).mockResolvedValueOnce(sevenZip);
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.change(screen.getByLabelText("Compression"), { target: { value: "zip" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await screen.findByRole("button", { name: /^Download edited copy/ });
    fireEvent.change(screen.getByLabelText("Compression"), { target: { value: "7z" } });
    await waitFor(() => expect(zip.dispose).toHaveBeenCalled());
    expect(written.dispose).not.toHaveBeenCalled();
    // The raw save MUST NOT download in place of the chosen archive before it is packed.
    expect(getAgentWorkflow("save-editor")?.actions.download?.enabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(sevenZip.saveAs).toHaveBeenCalledTimes(1));
    expect(setSaveFields).toHaveBeenCalledTimes(1);
    expect(compressFiles.mock.calls[1][1].output).toEqual(expect.objectContaining({ compression: "7z" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Download edited copy/ }));
    expect(sevenZip.saveAs).toHaveBeenLastCalledWith({ fileName: "archive.7z", interactive: true });
    expect(zip.saveAs).toHaveBeenCalledTimes(1);
  });
  it("packs the save written for Test when the next write uses ZIP", async () => {
    inspectSave.mockResolvedValueOnce({
      document: { ...documentResult([textField(), moneyField()]).document, save_size: 4 },
    });
    const written = writtenOutput();
    const archive = { dispose: vi.fn(), fileName: "archive.zip", saveAs: vi.fn() };
    setSaveFields.mockResolvedValueOnce({ output: written });
    compressFiles.mockResolvedValueOnce(archive);
    render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.click(screen.getByRole("button", { name: /^Choose ROM and test/ }));
    await waitFor(() => expect(stagePendingTestSave).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Compression"), { target: { value: "zip" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(archive.saveAs).toHaveBeenCalledTimes(1));
    expect(setSaveFields).toHaveBeenCalledTimes(1);
    expect(written.saveAs).not.toHaveBeenCalled();
  });
  it("does not call a save downloaded when it was only written for Test", async () => {
    inspectSave.mockResolvedValueOnce({
      document: { ...documentResult([textField(), moneyField()]).document, save_size: 4 },
    });
    setSaveFields.mockResolvedValueOnce({
      output: {
        dispose: vi.fn(),
        fileName: "edited.sav",
        path: "/work/edited.sav",
        saveAs: vi.fn(),
        size: 4,
        vfs: { getFile: async () => new File([new Uint8Array([1, 2, 3, 4])], "edited.sav") },
      },
    });
    const { container } = render(<SaveEditor onSessionChange={vi.fn()} onSelectTab={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.click(screen.getByRole("button", { name: /^Choose ROM and test/ }));
    await waitFor(() => expect(stagePendingTestSave).toHaveBeenCalled());
    expect(screen.getByText("Was ASH")).toBeTruthy();
    expect(screen.queryByText(/Downloaded/)).toBeNull();
    expect(container.querySelector(".save-editor-field.is-written")).toBeNull();
  });

  it("locks field changes while Rust creates an edited save", async () => {
    let finish: (value: object) => void = () => undefined;
    setSaveFields.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).disabled).toBe(true));
    finish({
      output: {
        dispose: vi.fn(),
        fileName: "edited.sav",
        path: "/work/edited.sav",
        saveAs: vi.fn(),
        size: 10,
        vfs: {},
      },
    });
    await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).disabled).toBe(false));
  });

  it("shows ambiguous and unsupported recognition states", async () => {
    identifySave.mockResolvedValueOnce({
      recognition: {
        candidates: [
          { identity: { family: "schema-v1", id: "a", name: "A" }, platform: "saturn" },
          { identity: { family: "schema-v1", id: "b", name: "B" }, platform: "nintendo-64" },
        ],
        outcome: { ambiguous: {} },
      },
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[type=file]");
    if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
    fireEvent.change(input, { target: { files: [new File(["save"], "ambiguous.sav")] } });
    await waitFor(() => expect(screen.getByText("Choose the game format")).toBeTruthy());
    expect(screen.getByRole("button", { name: "A Saturn" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "B Nintendo 64" })).toBeTruthy();
    expect(screen.queryByText("schema-v1")).toBeNull();

    identifySave.mockResolvedValueOnce({
      containerName: "DeSmuME save (.dsv)",
      potentialFormat: "Flash 64 KiB (Game Boy Advance)",
      recognition: { candidates: [], outcome: { unsupported: {} } },
      saveSize: 65_536,
    });
    fireEvent.change(document.querySelector("input[type=file]"), {
      target: { files: [new File(["save"], "bad.dsv")] },
    });
    await waitFor(() => expect(screen.getByText(/game could not be identified/)).toBeTruthy());
    expect(screen.getByText(/Container: DeSmuME save \(\.dsv\)/)).toBeTruthy();
    expect(screen.getByText(/Potential format: Flash 64 KiB/)).toBeTruthy();
    expect(screen.getByText(/Raw save size: 64\.0 KiB/)).toBeTruthy();
  });

  it.each(["mario.state", "mario.state1", "mario.ss0", "mario.ZST"])(
    "rejects the emulator save state %s without offering a state output",
    async (name) => {
      render(<SaveEditor onSessionChange={vi.fn()} />);
      const input = document.querySelector("input[type=file]");
      if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
      fireEvent.change(input, { target: { files: [new File(["state"], name)] } });
      await waitFor(() => expect(screen.getByText(/save states aren't supported/i)).toBeTruthy());
      expect(identifySave).not.toHaveBeenCalled();
      expect(screen.queryByLabelText("Output format")).toBeNull();
      expect(screen.queryByRole("button", { name: "Copy details" })).toBeNull();
    },
  );

  it("filters profiles by the normalized wrapped-save size", async () => {
    identifySave.mockResolvedValueOnce({
      containerName: "Wrapped save",
      recognition: { candidates: [], outcome: { unsupported: {} } },
      saveSize: 4,
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[type=file]");
    if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
    fireEvent.change(input, { target: { files: [new File(["wrapper bytes"], "wrapped.sav")] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Choose game profile" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Choose game profile" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Game profile" })).toBeTruthy());
    expect(screen.getByRole("option", { name: "Zelda" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Ruby" })).toBeTruthy();
  });

  it("offers the N64 profiles whose device sits inside a combined .srm", async () => {
    listSaveGames.mockResolvedValueOnce({
      games: [
        {
          identity: { id: "oot-file-1", name: "Ocarina" },
          platform: "nintendo-64",
          save_format: "n64_sram_32k",
          supported_save_sizes: [32768],
        },
        {
          identity: { id: "pak-game", name: "Pak game" },
          platform: "n64",
          save_format: "n64_controller_pak_32k",
          supported_save_sizes: [32768],
        },
        {
          identity: { id: "gba-game", name: "GBA game" },
          platform: "gba",
          save_format: "gba_flash_128k",
          supported_save_sizes: [32768],
        },
        {
          identity: { id: "odd-n64", name: "Odd N64" },
          platform: "nintendo-64",
          save_format: "other",
          supported_save_sizes: [1234],
        },
      ],
      generationGames: [],
    });
    identifySave.mockResolvedValueOnce({
      recognition: { candidates: [], outcome: { unsupported: {} } },
      saveSize: 296960,
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    const input = document.querySelector("input[type=file]");
    if (!(input instanceof HTMLInputElement)) throw new Error("save input missing");
    fireEvent.change(input, { target: { files: [new File(["combined"], "japan.srm")] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Choose game profile" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Choose game profile" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Game profile" })).toBeTruthy());
    expect(screen.getByRole("option", { name: "Ocarina" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Pak game" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "GBA game" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Odd N64" })).toBeNull();
  });

  it("names the platform in the document header", async () => {
    inspectSave.mockResolvedValue({
      document: { ...documentResult([textField()]).document, platform: "nintendo-64" },
      rawSave: new Uint8Array([1]),
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect(screen.getAllByText("Nintendo 64").length).toBeGreaterThan(0);
    expect(screen.queryByText("NINTENDO-64")).toBeNull();
  });

  it("opens an explicitly selected compiled profile", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    fireEvent.click(screen.getByRole("button", { name: "Choose game profile" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Game profile" })).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox", { name: "Game profile" }), {
      target: { value: "zelda-a-link-to-the-past" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open profile" }));
    await waitFor(() =>
      expect(inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "zelda-a-link-to-the-past" })),
    );
  });

  it("removes stale fields before a profile switch that fails", async () => {
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await chooseFile();
    expect(screen.getByLabelText("Name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose game profile" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Game profile" })).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox", { name: "Game profile" }), {
      target: { value: "zelda-a-link-to-the-past" },
    });
    inspectSave.mockRejectedValueOnce(new Error("Profile does not match this save"));
    fireEvent.click(screen.getByRole("button", { name: "Open profile" }));
    await waitFor(() => expect(screen.getByText("Profile does not match this save")).toBeTruthy());
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  it("does not label emulator save states as SRAM", async () => {
    listEmulatorSaves.mockResolvedValueOnce([
      {
        gameId: "state-only",
        gameName: "State only",
        label: "State only",
        state: new Uint8Array([1]),
        updatedAt: 1,
      },
    ]);
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await waitFor(() =>
      expect(
        screen.getByText("No emulator saves yet. Save a game in the Emulator to open its in-game save here."),
      ).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: /State only/ })).toBeNull();
  });

  it("confirms SRAM replacement and supports one-session undo", async () => {
    listEmulatorSaves.mockResolvedValueOnce([
      {
        gameId: "pokemon-ruby",
        gameName: "pokemon-ruby",
        label: "Ruby",
        sram: new Uint8Array([1, 2]),
        state: new Uint8Array([3]),
        updatedAt: 1,
      },
    ]);
    const getFile = vi.fn(async () => new File([new Uint8Array([9, 8])], "edited.sav"));
    setSaveFields.mockResolvedValueOnce({
      output: {
        dispose: vi.fn(),
        fileName: "edited.sav",
        path: "/work/edited.sav",
        saveAs: vi.fn(),
        size: 2,
        vfs: { getFile },
      },
    });
    render(<SaveEditor onSessionChange={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Ruby/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Ruby/ }));
    await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Replace the selected in-game save" })).toBeTruthy());
    const group = screen.getByRole("region", { name: "Emulator save" });
    expect(within(group).getByRole("button", { name: "Remove save" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replace the selected in-game save" }));
    expect(group.contains(screen.getByRole("alert"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(replaceEmulatorSaveSram).toHaveBeenCalledWith(
        "pokemon-ruby",
        expect.any(Uint8Array),
        new Uint8Array([1, 2]),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo replacement" }));
    await waitFor(() =>
      expect(replaceEmulatorSaveSram).toHaveBeenLastCalledWith(
        "pokemon-ruby",
        new Uint8Array([1, 2]),
        new Uint8Array([9, 8]),
      ),
    );
  });

  it("replaces the in-game save a second time after another edit", async () => {
    listEmulatorSaves.mockResolvedValueOnce([
      { gameId: "pokemon-ruby", gameName: "Ruby", label: "Ruby", sram: new Uint8Array([1, 2]), updatedAt: 1 },
    ]);
    const written = (bytes: number[]) => ({
      output: {
        dispose: vi.fn(),
        fileName: "edited.sav",
        path: "/work/edited.sav",
        saveAs: vi.fn(),
        size: 2,
        vfs: { getFile: async () => new File([new Uint8Array(bytes)], "edited.sav") },
      },
    });
    setSaveFields.mockResolvedValueOnce(written([9, 8])).mockResolvedValueOnce(written([7, 6]));
    render(<SaveEditor onSessionChange={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Ruby/ }));
    const editAndReplace = async (name: string) => {
      fireEvent.change(await screen.findByLabelText("Name"), { target: { value: name } });
      fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
      fireEvent.click(await screen.findByRole("button", { name: "Replace the selected in-game save" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
      await screen.findByRole("button", { name: "Undo replacement" });
    };

    await editAndReplace("MAY");
    await editAndReplace("BRO");
    await waitFor(() => expect(replaceEmulatorSaveSram).toHaveBeenCalledTimes(2));
    // The stored save is now the first replacement, not the save that was opened.
    expect(replaceEmulatorSaveSram).toHaveBeenLastCalledWith(
      "pokemon-ruby",
      new Uint8Array([7, 6]),
      new Uint8Array([9, 8]),
    );
    await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Undo replacement" }));
    await waitFor(() =>
      expect(replaceEmulatorSaveSram).toHaveBeenLastCalledWith(
        "pokemon-ruby",
        new Uint8Array([1, 2]),
        new Uint8Array([7, 6]),
      ),
    );
  });

  it("identifies a conflicting copy by its game's ROM checksum", async () => {
    const sha1 = "a".repeat(40);
    listEmulatorSaves.mockResolvedValueOnce([
      { gameId: `${sha1}-conflict-2`, gameName: sha1, label: "Ruby", sram: new Uint8Array([1, 2]), updatedAt: 1 },
    ]);
    render(<SaveEditor onSessionChange={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Ruby/ }));
    await waitFor(() => expect(identifySave).toHaveBeenCalledWith(expect.objectContaining({ romSha1: sha1 })));
  });

  describe("with pending edits", () => {
    const nameBox = () => screen.queryByLabelText("Name") as HTMLInputElement | null;
    const edit = () => fireEvent.change(screen.getByLabelText("Name"), { target: { value: "MAY" } });
    const question = () => screen.queryByRole("dialog", { name: "Discard your edits?" });
    const pickFile = (name: string) =>
      fireEvent.change(document.querySelector("input[type=file]") as HTMLInputElement, {
        target: { files: [new File(["save"], name)] },
      });
    const isEmpty = () => waitFor(() => expect(nameBox()).toBeNull());

    const actions = [
      { act: () => pickFile("other.sav"), done: () => screen.findByText("other.sav"), name: "Replace the save" },
      {
        act: () => fireEvent.click(screen.getByRole("button", { name: "Remove save" })),
        done: isEmpty,
        name: "Remove save",
      },
      {
        act: () => fireEvent.click(screen.getByRole("button", { name: "Open profile" })),
        done: () =>
          waitFor(() =>
            expect(inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "zelda-a-link-to-the-past" })),
          ),
        name: "Open profile",
        prepare: async () => {
          fireEvent.click(screen.getByRole("button", { name: "Choose game profile" }));
          fireEvent.change(await screen.findByRole("combobox", { name: "Game profile" }), {
            target: { value: "zelda-a-link-to-the-past" },
          });
        },
      },
    ];

    it.each(actions)("asks before $name discards them", async ({ act: run, done, prepare }) => {
      render(<SaveEditor onSessionChange={vi.fn()} />);
      await chooseFile();
      await prepare?.();
      edit();

      run();
      fireEvent.click(within(question() as HTMLElement).getByRole("button", { name: "Keep editing" }));
      expect(question()).toBeNull();
      expect(nameBox()?.value).toBe("MAY");

      run();
      fireEvent.click(within(question() as HTMLElement).getByRole("button", { name: "Discard changes" }));
      await done();
      expect(nameBox()?.value).not.toBe("MAY");
    });

    it.each(actions)("does not ask before $name when nothing was edited", async ({ act: run, done, prepare }) => {
      render(<SaveEditor onSessionChange={vi.fn()} />);
      await chooseFile();
      await prepare?.();
      run();
      expect(question()).toBeNull();
      await done();
    });

    it("asks before Back to results discards them", async () => {
      await mockMarioAndZelda();
      fireEvent.click(screen.getByRole("button", { name: /Zelda/ }));
      await screen.findByLabelText("Name");
      edit();
      fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
      expect(nameBox()?.value).toBe("MAY");
      fireEvent.click(within(question() as HTMLElement).getByRole("button", { name: "Discard changes" }));
      await isEmpty();
      expect(screen.getByLabelText("Search games")).toBeTruthy();
    });

    it("asks before a file dropped on the page replaces the save", async () => {
      const onConsumed = vi.fn();
      const view = render(<SaveEditor onSessionChange={vi.fn()} />);
      await chooseFile();
      edit();
      view.rerender(
        <SaveEditor
          onSessionChange={vi.fn()}
          pageDrop={{ files: [new File(["save"], "dropped.sav")], id: 1, onConsumed }}
        />,
      );
      expect(onConsumed).toHaveBeenCalledOnce();
      expect(nameBox()?.value).toBe("MAY");
      expect(screen.queryByText("dropped.sav")).toBeNull();
      fireEvent.click(within(question() as HTMLElement).getByRole("button", { name: "Discard changes" }));
      expect(await screen.findByText("dropped.sav")).toBeTruthy();
    });

    it("keeps them and says why when a save state file is picked", async () => {
      render(<SaveEditor onSessionChange={vi.fn()} />);
      await chooseFile();
      edit();
      pickFile("game.state");
      expect(question()).toBeNull();
      expect(nameBox()?.value).toBe("MAY");
      expect(screen.getByRole("alert").textContent).toMatch(/save state/i);
    });

    it("stops asking once the edited copy is downloaded, and asks again after another edit", async () => {
      setSaveFields.mockResolvedValueOnce({
        output: { dispose: vi.fn(), fileName: "edited.sav", path: "/work/edited.sav", saveAs: vi.fn(), size: 2 },
      });
      render(<SaveEditor onSessionChange={vi.fn()} />);
      await chooseFile();
      edit();
      fireEvent.click(screen.getByRole("button", { name: "Write edited copy" }));
      await screen.findByRole("button", { name: /^Download edited copy/ });
      await waitFor(() => expect(nameBox()?.disabled).toBe(false));

      fireEvent.change(screen.getByLabelText("Name"), { target: { value: "BRO" } });
      fireEvent.click(screen.getByRole("button", { name: "Remove save" }));
      expect(question()).toBeTruthy();
      fireEvent.click(within(question() as HTMLElement).getByRole("button", { name: "Keep editing" }));

      edit();
      pickFile("other.sav");
      expect(question()).toBeNull();
      expect(await screen.findByText("other.sav")).toBeTruthy();
    });

    it("counts a value that is not valid yet as an edit", async () => {
      render(<SaveEditor onSessionChange={vi.fn()} />);
      await chooseFile();
      fireEvent.change(screen.getByLabelText("Money"), { target: { value: "abc" } });
      fireEvent.click(screen.getByRole("button", { name: "Remove save" }));
      expect(question()).toBeTruthy();
    });
  });
});

describe("SaveEditor in German", () => {
  it("translates the editor chrome, the generator, and the field groups", async () => {
    await preloadCatalog("de");
    inspectSave.mockResolvedValueOnce(documentResult(genericFields));
    const view = render(
      <RomWeaverSettingsProvider settings={{ language: "de" }}>
        <SaveEditor onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    expect(screen.getByRole("button", { name: "Suchen & Stöbern" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Find & browse" })).toBeNull();
    view.unmount();
  });
});
