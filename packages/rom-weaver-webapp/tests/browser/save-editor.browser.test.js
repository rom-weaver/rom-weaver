import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { SaveEditor } from "../../src/webapp/components/save-editor.tsx";
import "../../src/webapp/design-system/index.css";

const mocks = vi.hoisted(() => ({
  identifySave: vi.fn(),
  createSave: vi.fn(),
  inspectSave: vi.fn(),
  listSaveGames: vi.fn(),
  listEmulatorSaves: vi.fn(),
  previewSaveFields: vi.fn(),
  replaceEmulatorSaveSram: vi.fn(),
  setEmulatorSavePreview: vi.fn(),
  clearPendingTestSave: vi.fn(),
  stagePendingTestSave: vi.fn(),
  clearEmulatorSavePreview: vi.fn(),
  setSaveFields: vi.fn(),
}));

vi.mock("../../src/platform/browser/browser-save-api.ts", () => mocks);
vi.mock("../../src/storage/browser/emulator-saves.ts", () => ({
  listEmulatorSaves: mocks.listEmulatorSaves,
  replaceEmulatorSaveSram: mocks.replaceEmulatorSaveSram,
  setEmulatorSavePreview: mocks.setEmulatorSavePreview,
  stagePendingTestSave: mocks.stagePendingTestSave,
  clearEmulatorSavePreview: mocks.clearEmulatorSavePreview,
  clearPendingTestSave: mocks.clearPendingTestSave,
}));

let root;
let host;
let latestSaveAs;

const documentResult = () => ({
  document: {
    active_slot: 0,
    counter: 2,
    fields: [
      {
        constraints: { choices: [], max: null, max_length: 8, min: null },
        description: "Trainer name",
        editable: true,
        encoding: "ascii",
        id: "trainer.name",
        kind: "text",
        label: "Name",
        section_id: 0,
        step: null,
        value: { text: "ASH" },
        warnings: [],
      },
      {
        constraints: { choices: [], max: 999999, max_length: null, min: 0 },
        description: "Money",
        editable: true,
        encoding: null,
        id: "trainer.money",
        kind: "unsigned_integer",
        label: "Money",
        section_id: 0,
        step: 1,
        value: { u32: 5000 },
        warnings: [],
      },
      {
        constraints: { choices: [], max: null, max_length: null, min: null },
        description: "Badge one",
        editable: false,
        encoding: null,
        id: "progress.badge_1",
        kind: "read_only_integer",
        label: "Badge 1",
        section_id: 1,
        step: null,
        value: { u32: 1 },
        warnings: [],
      },
    ],
    handler_id: "pokemon-gen3",
    identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" },
    integrity: { issues: [], state: "valid" },
    platform: "gba",
    save_format: "sav",
    save_format_name: "GBA save",
    save_size: 131072,
    sections: [],
    warnings: [],
  },
});

const recognized = () => ({
  recognition: {
    candidates: [
      {
        confidence: "high",
        identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" },
        platform: "game-boy-advance",
        reasons: [],
      },
    ],
    outcome: {
      recognized: {
        candidate: {
          confidence: "high",
          identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" },
          platform: "game-boy-advance",
          reasons: [],
        },
      },
    },
    reasons: [],
  },
});

const mount = () => {
  root?.unmount();
  host = document.createElement("div");
  host.className = "rw-app";
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(createElement(SaveEditor, { onSessionChange: vi.fn() }));
};

const uploadSave = async (name = "game.sav") => {
  await page
    .getByLabelText("Drop a game save to edit it")
    .upload(new File(["save"], name, { type: "application/octet-stream" }));
  await expect.element(page.getByLabelText("Name", { exact: true })).toHaveValue("ASH");
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listEmulatorSaves.mockResolvedValue([]);
  mocks.identifySave.mockResolvedValue(recognized());
  mocks.inspectSave.mockResolvedValue(documentResult());
  mocks.listSaveGames.mockResolvedValue({ games: [], generationGames: [] });
  mocks.previewSaveFields.mockResolvedValue({
    preview: {
      changed: true,
      changes: [{ field: "trainer.money" }],
      integrity_recalculated: true,
      output_valid: true,
      touched_sections: [0],
    },
  });
  latestSaveAs = vi.fn();
  mocks.setSaveFields.mockResolvedValue({
    output: {
      dispose: vi.fn(),
      fileName: "game-edited.sav",
      path: "/save-editor/game-edited.sav",
      saveAs: latestSaveAs,
      size: 131072,
      vfs: {},
    },
  });
  mount();
});

test("loads a recognized local save with generic grouped fields", async () => {
  await uploadSave();
  await expect.element(page.getByRole("group", { name: "trainer" })).toBeInTheDocument();
  await expect.element(page.getByRole("group", { name: "progress" })).toBeInTheDocument();
  await expect.element(page.getByLabelText("Money", { exact: true })).toHaveValue("5,000");
  await expect.element(page.getByLabelText("Badge 1", { exact: true })).toHaveTextContent("1");
});

test("uses the compiled catalog without a schema-pack control", async () => {
  await expect.element(page.getByRole("button", { name: "Load schema pack" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Find & browse" })).toBeVisible();
});

test("finds properties while retaining pending changes", async () => {
  await uploadSave();
  await page.getByLabelText("Money", { exact: true }).fill("12345");
  const search = page.getByRole("searchbox", { name: "Find a property" });
  await search.fill("name");
  await expect.element(page.getByLabelText("Money", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("Name", { exact: true })).toHaveValue("ASH");
  await page.getByRole("button", { name: "Preview changes" }).click();
  await expect.poll(() => mocks.previewSaveFields.mock.calls.length).toBe(1);
  expect(mocks.previewSaveFields.mock.calls[0][0].assignments).toEqual(["trainer.money=12345"]);
  await search.fill("missing property");
  await expect.element(page.getByText("No properties match this search.")).toBeInTheDocument();
  await search.fill("");
  await expect.element(page.getByLabelText("Money", { exact: true })).toHaveValue("12,345");
});

const withCoins = () => {
  const result = documentResult();
  result.document.fields.push({
    constraints: { choices: [], max: 200, max_length: null, min: 0 },
    description: "Coins",
    editable: true,
    encoding: null,
    id: "trainer.coins",
    kind: "unsigned_integer",
    label: "Coins",
    section_id: 0,
    step: 1,
    value: { u32: 50 },
    warnings: [],
  });
  return result;
};

test("changes a bounded number with the buttons, the slider keys, and typed shorthand", async () => {
  mocks.inspectSave.mockResolvedValueOnce(withCoins());
  await uploadSave();
  const money = page.getByLabelText("Money", { exact: true });
  await page.getByRole("button", { name: "Raise Money by 1" }).click();
  await expect.element(money).toHaveValue("5,001");
  await page.getByRole("button", { name: "Lower Money by 1" }).click();
  await expect.element(money).toHaveValue("5,000");
  /* Money spans 999,999 steps. A slider cannot aim at that many, so only the number box shows. */
  expect(page.getByRole("slider", { name: "Money slider" }).elements()).toHaveLength(0);
  const coins = page.getByLabelText("Coins", { exact: true });
  const slider = page.getByRole("slider", { name: "Coins slider" });
  await expect.element(slider).toHaveAttribute("aria-valuemax", "200");
  /* Pressing the handle itself grabs it without moving the value; pressing the bar jumps there. */
  await page.elementLocator(slider.element().querySelector(".save-number-knob")).click();
  await expect.element(coins).toHaveValue("50");
  await slider.click({ position: { x: slider.element().getBoundingClientRect().width - 1, y: 25 } });
  await expect.element(coins).toHaveValue("200");
  await userEvent.keyboard("{Home}");
  await expect.element(coins).toHaveValue("0");
  await money.fill("1.5m");
  await expect.element(page.getByText("Enter a whole number from 0 to 999,999.")).toBeVisible();
  await money.fill("50k");
  await expect.element(page.getByText("Enter a whole number from 0 to 999,999.")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Preview changes" }).click();
  await expect.poll(() => mocks.previewSaveFields.mock.calls.length).toBe(1);
  expect(mocks.previewSaveFields.mock.calls[0][0].assignments).toEqual(
    expect.arrayContaining(["trainer.money=50000", "trainer.coins=0"]),
  );
});

test("Reset all can be undone until the next edit", async () => {
  await uploadSave();
  const money = page.getByLabelText("Money", { exact: true });
  await money.fill("8000");
  await page.getByRole("button", { name: "Reset all" }).click();
  await expect.element(money).toHaveValue("5,000");
  await page.getByRole("button", { name: "Undo reset" }).click();
  await expect.element(money).toHaveValue("8,000");
  await expect.element(page.getByRole("button", { name: "Undo reset" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Reset all" }).click();
  await money.fill("6000");
  await expect.element(page.getByRole("button", { name: "Undo reset" })).not.toBeInTheDocument();
});

test("Undo reset stays gone after a field is edited and set back", async () => {
  await uploadSave();
  const money = page.getByLabelText("Money", { exact: true });
  await money.fill("8000");
  await page.getByRole("button", { name: "Reset all" }).click();
  await expect.element(page.getByRole("button", { name: "Undo reset" })).toBeInTheDocument();
  await money.fill("5001");
  await expect.element(page.getByRole("button", { name: "Undo reset" })).not.toBeInTheDocument();
  await money.fill("5000");
  await expect.element(money).toHaveValue("5000");
  await expect.element(page.getByRole("button", { name: "Undo reset" })).not.toBeInTheDocument();
});

test("a browsed game without fresh-save generation opens the drop flow with its profile", async () => {
  const definition = (id, name) => ({
    identity: { family: "gen3", id, name },
    platform: "game-boy-advance",
    supported_save_sizes: [4],
  });
  mocks.listSaveGames.mockResolvedValue({
    games: [definition("fresh-game", "Fresh Game"), definition("drop-only", "Drop Only")],
    generationGames: ["fresh-game"],
  });
  await page.getByRole("button", { name: "Find & browse" }).click();
  await expect.element(page.getByRole("button", { name: /Fresh Game/ })).toBeInTheDocument();
  await page.getByRole("button", { name: /Drop Only/ }).click();
  await expect.element(page.getByText("Drop your save for Drop Only.")).toBeInTheDocument();
  expect(mocks.createSave).not.toHaveBeenCalled();
  await page.getByLabelText("Drop a game save to edit it").upload(new File(["save"], "game.sav"));
  await expect.poll(() => mocks.inspectSave.mock.calls.length).toBe(1);
  expect(mocks.inspectSave.mock.calls[0][0].game).toBe("drop-only");
});

test("keeps an invalid typed number on screen and keeps focus on a button that reaches its limit", async () => {
  await uploadSave();
  const money = page.getByLabelText("Money", { exact: true });
  await money.fill("1.5m");
  await userEvent.tab();
  await expect.element(money).toHaveValue("1.5m");
  await expect.element(page.getByText("Enter a whole number from 0 to 999,999.")).toBeVisible();
  await money.fill("999,998");
  await userEvent.tab();
  await expect.element(money).toHaveValue("999,998");
  const raise = page.getByRole("button", { name: "Raise Money by 1" });
  await raise.click();
  await expect.element(money).toHaveValue("999,999");
  await expect.element(raise).toHaveAttribute("aria-disabled", "true");
  expect(document.activeElement).toBe(raise.element());
});

test("previews named schema choices and preserves an unknown current code", async () => {
  const result = documentResult();
  result.document.fields.push({
    constraints: { choices: ["fast", "medium", "slow", "raw:2"], max: null, max_length: null, min: null },
    description: "Text delay",
    editable: true,
    encoding: null,
    id: "options.text_speed",
    kind: "enum",
    label: "Text speed",
    section_id: 0,
    step: null,
    value: { enum: "raw:2" },
    warnings: [],
  });
  mocks.inspectSave.mockResolvedValueOnce(result);
  await uploadSave();
  const choices = page.getByRole("radiogroup", { name: "Text speed" });
  await expect.element(choices.getByRole("radio", { name: "raw:2", exact: true })).toBeChecked();
  await choices.getByRole("radio", { name: "slow", exact: true }).click();
  await page.getByRole("button", { name: "Preview changes" }).click();
  expect(mocks.previewSaveFields).toHaveBeenCalledWith(
    expect.objectContaining({ assignments: ["options.text_speed=slow"] }),
  );
});

test("tracks edits, resets one or all fields, previews, and downloads", async () => {
  await uploadSave();
  await page.getByLabelText("Name", { exact: true }).fill("MAY");
  await page.getByLabelText("Money", { exact: true }).fill("7000");
  await expect.element(page.getByText("ASH → MAY")).toBeInTheDocument();
  await expect.element(page.getByText("5000 → 7000")).toBeInTheDocument();

  await page.getByRole("button", { name: "Preview changes" }).click();
  await expect.element(page.getByText(/1 field change,/)).toBeInTheDocument();
  expect(mocks.previewSaveFields).toHaveBeenCalledWith(
    expect.objectContaining({ assignments: expect.arrayContaining(["trainer.name=MAY", "trainer.money=7000"]) }),
  );

  await page.getByRole("button", { name: "Reset Name" }).click();
  await expect.element(page.getByLabelText("Name", { exact: true })).toHaveValue("ASH");
  await page.getByLabelText("Money", { exact: true }).fill("8000");
  await page.getByRole("button", { name: "Reset all" }).click();
  await expect.element(page.getByLabelText("Money", { exact: true })).toHaveValue("5,000");

  await page.getByLabelText("Name", { exact: true }).fill("MAY");
  await page.getByRole("button", { name: "Write edited copy" }).click();
  await expect.poll(() => mocks.setSaveFields.mock.calls.length).toBe(1);
  await expect.poll(() => latestSaveAs.mock.calls.length).toBe(1);
});

test("keeps the game save extension for edited downloads", async () => {
  await uploadSave("zelda.srm");
  await page.getByLabelText("Money", { exact: true }).fill("7000");
  await page.getByRole("button", { name: "Write edited copy" }).click();
  await expect.poll(() => mocks.setSaveFields.mock.calls.length).toBe(1);
  expect(mocks.setSaveFields).toHaveBeenCalledWith(expect.objectContaining({ outputName: "zelda-edited.srm" }));
});

test("shows unsupported and ambiguous recognition states", async () => {
  mocks.identifySave.mockResolvedValueOnce({
    recognition: { candidates: [], outcome: { unsupported: { reasons: [] } }, reasons: [] },
  });
  await page.getByLabelText("Drop a game save to edit it").upload(new File(["bad"], "bad.sav"));
  await expect.element(page.getByText(/game could not be identified/)).toBeInTheDocument();

  mocks.identifySave.mockResolvedValueOnce({
    recognition: {
      candidates: [
        {
          confidence: "medium",
          identity: { family: "gen3", id: "ruby", name: "Ruby" },
          platform: "game-boy-advance",
          reasons: [],
        },
        {
          confidence: "medium",
          identity: { family: "gen3", id: "sapphire", name: "Sapphire" },
          platform: "game-boy-advance",
          reasons: [],
        },
      ],
      outcome: { ambiguous: { candidates: [] } },
      reasons: [],
    },
  });
  await page.getByLabelText("Replace the save").upload(new File(["maybe"], "maybe.sav"));
  await expect.element(page.getByText("Choose the game format")).toBeInTheDocument();
  await page.getByRole("button", { name: /Ruby/ }).click();
  await expect.element(page.getByLabelText("Name", { exact: true })).toHaveValue("ASH");
});

test("opens a compiled profile selected by stable game ID", async () => {
  mocks.listSaveGames.mockResolvedValueOnce({
    games: [
      {
        identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" },
        supported_save_sizes: [4],
      },
    ],
    generationGames: [],
  });
  await uploadSave();
  await page.getByRole("button", { name: "Choose game profile" }).click();
  await page.getByRole("combobox", { name: "Game profile" }).selectOptions("pokemon-ruby");
  await page.getByRole("button", { name: "Open profile" }).click();
  await expect.poll(() => mocks.inspectSave.mock.calls.length).toBe(2);
  expect(mocks.inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "pokemon-ruby" }));
});

test("preselects the profile of a directory-selected save", async () => {
  const loaded = documentResult();
  loaded.document.identity = { family: "gen3", id: "pokemon-ruby@SLOT-B", name: "Ruby (SLOT-B)" };
  mocks.inspectSave.mockResolvedValue(loaded);
  mocks.listSaveGames.mockResolvedValueOnce({
    games: [
      { identity: { family: "gen3", id: "pokemon-ruby", name: "Ruby" }, supported_save_sizes: [4] },
      { identity: { family: "gen3", id: "pokemon-sapphire", name: "Sapphire" }, supported_save_sizes: [4] },
    ],
    generationGames: [],
  });
  await uploadSave();
  await page.getByRole("button", { name: "Choose game profile" }).click();
  await expect.element(page.getByRole("combobox", { name: "Game profile" })).toHaveValue("pokemon-ruby");
});

test("asks for a slot, not a game, when every candidate is a directory of one game", async () => {
  const candidate = (directory) => ({
    confidence: "high",
    identity: { family: "gen3", id: `pokemon-ruby@${directory}`, name: `Ruby (${directory})` },
    platform: "playstation-2",
    reasons: [],
  });
  mocks.identifySave.mockResolvedValueOnce({
    recognition: {
      candidates: [candidate("SLOT-A"), candidate("SLOT-B")],
      outcome: { ambiguous: { candidates: [] } },
      reasons: [],
    },
  });
  await page.getByLabelText("Drop a game save to edit it").upload(new File(["card"], "card.ps2"));
  await expect.element(page.getByText("This memory card holds 2 saves of this game. Choose one.")).toBeInTheDocument();
  await expect.element(page.getByText(/share this save layout/)).not.toBeInTheDocument();
  await page.getByRole("button", { name: /SLOT-B/ }).click();
  await expect.poll(() => mocks.inspectSave.mock.calls.length).toBe(1);
  expect(mocks.inspectSave).toHaveBeenLastCalledWith(expect.objectContaining({ game: "pokemon-ruby@SLOT-B" }));
});

test.each([
  ["ps2_memory_card", "playstation-2", ["devil-may-cry-ps2-slot-1", "devil-may-cry-ps2-slot-2"]],
  ["dreamcast_vmu", "dreamcast", ["marvel-vs-capcom-2-new-age-of-heroes", "sonic-adventure"]],
])("asks for one of several saves on a %s holding different games or slots", async (containerKind, platform, games) => {
  const candidates = games.map((id) => ({
    confidence: "high",
    identity: { family: platform, id, name: id },
    platform,
    reasons: [],
  }));
  mocks.identifySave.mockResolvedValueOnce({
    containerKind,
    recognition: { candidates, outcome: { ambiguous: { candidates: [] } }, reasons: [] },
  });
  await page.getByLabelText("Drop a game save to edit it").upload(new File(["card"], "card.bin"));
  await expect.element(page.getByText("This memory card holds 2 saves. Choose one.")).toBeInTheDocument();
  await expect.element(page.getByText(/share this save layout/)).not.toBeInTheDocument();
});

test("stays within the mobile page width", async () => {
  await page.viewport(360, 740);
  await uploadSave();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth + 1);
  expect(document.body.scrollWidth).toBeLessThanOrEqual(window.innerWidth + 1);
});

test.each([900, 390, 320])("keeps controls in place when an edit shows Reset at %ipx", async (width) => {
  /* A long label wraps on a narrow phone; showing Reset beside it must not wrap it further. */
  const result = documentResult();
  result.document.fields[1].label = "Money carried by the trainer on the current save slot";
  mocks.inspectSave.mockResolvedValue(result);
  await page.viewport(width, 900);
  await uploadSave();
  const top = (locator) => locator.element().getBoundingClientRect().top;
  const name = page.getByLabelText("Name", { exact: true });
  const raise = page.getByRole("button", { name: /^Raise Money carried/ });
  const nameTop = top(name);
  await name.fill("ASHX");
  await expect.element(page.getByRole("button", { name: "Reset Name" })).toBeVisible();
  expect(top(name)).toBeCloseTo(nameTop, 0);
  const raiseTop = top(raise);
  await raise.click();
  await expect.element(page.getByRole("button", { name: /^Reset Money carried/ })).toBeVisible();
  expect(top(raise)).toBeCloseTo(raiseTop, 0);
});
