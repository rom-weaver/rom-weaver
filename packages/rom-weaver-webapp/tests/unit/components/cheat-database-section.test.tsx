// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CheatDatabaseSection,
  DIALOG_PAGE_SIZE,
} from "../../../src/public/react/components/cheat-database-section.tsx";
import { preloadCatalog } from "../../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type {
  CheatDatabaseIndex,
  CheatRecord,
  CheatSystemShard,
  ClassifiedCheatRecord,
  DatabaseCheatClassifier,
  ManualCheatClassifier,
} from "../../../src/lib/cheats/index.ts";

import {
  lookupExpectedRom,
  searchExpectedRomByName,
  searchExpectedRomTitles,
} from "../../../src/lib/apply/expected-rom-lookup.ts";
import type { ParsedIdentifyTitleMatch } from "../../../src/types/identify.ts";

vi.mock("../../../src/lib/apply/expected-rom-lookup.ts", () => ({
  lookupExpectedRom: vi.fn(),
  searchExpectedRomByName: vi.fn(),
  searchExpectedRomTitles: vi.fn(),
}));

const cheatRecord = (id: string, description: string, rawCode: string): CheatRecord => ({
  id,
  system: "snes",
  gameId: "smw-us",
  description,
  rawCode,
  rawFields: { code: rawCode },
  sourceFile: "Super Mario World (USA).cht",
  sourceIndex: Number(id.replace(/\D/gu, "") || 0),
  sourceRevision: "abc123",
});

const records: ClassifiedCheatRecord[] = [
  {
    record: cheatRecord("cheat-1", "Infinite lives", "C2B4-6D07"),
    resolution: { type: "romBakeable", writes: [] },
    detectedKind: "game-genie",
  },
  {
    record: cheatRecord("cheat-2", "Infinite health", "7E0DBE3F"),
    resolution: { type: "unsupported", reason: "the code targets runtime memory" },
    detectedKind: "pro-action-replay",
  },
];

// One filler past a full page makes a second page that holds only the last filler.
const fillerCount = DIALOG_PAGE_SIZE - records.length + 1;
const pagedRecords: ClassifiedCheatRecord[] = [
  ...records,
  ...Array.from({ length: fillerCount }, (_unused, index) => ({
    record: cheatRecord(`filler-${index + 1}`, `Filler cheat ${index + 1}`, `F00D000${index + 1}`),
    resolution: { type: "romBakeable" as const, writes: [] },
    detectedKind: "game-genie",
  })),
];

const makeShard = (entries: ClassifiedCheatRecord[]): CheatSystemShard => ({
  schemaVersion: 2,
  system: "snes",
  games: [
    {
      id: "smw-us",
      title: "Super Mario World",
      normalizedTitle: "super mario world",
      regions: ["USA"],
      revisions: ["Rev 1"],
      checksums: [{ sha1: "AA11" }],
      cheats: entries.map(({ record }) => record),
    },
  ],
});

const shard = makeShard(records);

const makeClassifier =
  (entries: ClassifiedCheatRecord[]): DatabaseCheatClassifier =>
  async (input) =>
    input.map((record) => entries.find((entry) => entry.record.id === record.id) as ClassifiedCheatRecord);

const classifyDatabaseCheats = makeClassifier(records);

const classifyManualCode: ManualCheatClassifier = async (request) => ({
  record: {
    record: cheatRecord("manual-1", request.description, request.code),
    resolution: { type: "romBakeable", writes: [] },
    detectedKind: "pro-action-replay",
  },
  detectedSystem: request.system,
  detectedType: "Action Replay",
});

const SNES = "Nintendo - Super Nintendo Entertainment System";

const index: CheatDatabaseIndex = {
  sourceRevision: "abc123",
  sourceUrl: "https://github.com/libretro/libretro-database",
  license: "CC-BY-SA-4.0",
  entries: [
    {
      platform: SNES,
      slug: "nintendo-super-nintendo-entertainment-system",
      cheatSystem: "snes",
      file: "cheats-nintendo-super-nintendo-entertainment-system.json",
      rawBytes: 100,
      sha256: "a".repeat(64),
      games: 1,
      cheats: 2,
    },
  ],
};

const catalog = {
  format: "rom-weaver-identify-catalog-v1",
  platforms: [
    {
      aliases: ["snes", "super famicom"],
      canonicalPlatform: SNES,
      mediaProfiles: [],
      packFormat: "RWFP1",
      packSha256: "",
      packSlug: "nintendo-super-nintendo-entertainment-system",
      source: "libretro" as const,
    },
  ],
};

const props = {
  rom: { key: "rom-a", platform: SNES, title: "Super Mario World", checksums: { sha1: "aa11" } },
  index,
  shard,
  classifyDatabaseCheats,
  classifyManualCode,
} as const;

/** Open the picker and wait for its rows. */
const openDialog = async (view: ReturnType<typeof render>) => {
  fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
  await view.findByText("Infinite lives");
};

const addButton = (view: ReturnType<typeof render>, description: string) =>
  view.getByRole("button", { name: `Add ${description}` });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CheatDatabaseSection", () => {
  it("offers cheat patches without a second heading or switch", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await waitFor(() => expect(view.container.querySelector("#rom-weaver-row-cheat-stack")).toBeTruthy());
    expect(view.container.querySelector(".step-num")).toBeNull();
    expect(view.queryByRole("checkbox", { name: "Use cheats" })).toBeNull();
    expect(view.queryByText("Cheats as a Patch")).toBeNull();
    const addCheats = view.getByRole("button", { name: /Add cheats to the patch order/u });
    expect(addCheats.textContent).toContain("write into the ROM");
    expect(addCheats.textContent).not.toContain("Super Mario World");
    expect(view.container.querySelector(".cheat-add-note")).toBeNull();
    expect(view.container.textContent).not.toContain("Exact checksum match");
    expect(view.container.textContent).not.toContain("libretro/libretro-database CC-BY-SA-4.0");
  });

  it("keeps the picker footer focused on the cheat list", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    const dialog = view.getByRole("dialog");
    expect(dialog.querySelector(".cheat-notices")).toBeNull();
    expect(dialog.textContent).not.toContain("Community cheat data can contain errors");
    // The removed notices were an aside naming the database, its revision, and its license.
    expect(dialog.querySelector(".cheat-pick-foot")).toBeTruthy();
    expect(dialog.querySelector("aside")).toBeNull();
    expect(dialog.textContent).not.toContain(index.sourceRevision);
    expect(dialog.textContent).not.toContain(index.license);
  });

  it("shows the conflict message and the baked ROM cheat summary", async () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        outputSummary={{ rom: 1 }}
        validationMessage="Cheat conflict at ROM offset 0x2871."
      />,
    );
    await waitFor(() => expect(view.getByText(/Cheat conflict at ROM offset 0x2871/u).closest(".notice")).toBeTruthy());
    expect(view.getByText(/includes patches and 1 cheat written into the ROM/u)).toBeTruthy();
  });

  it("waits for a ROM before it offers anything", () => {
    const view = render(<CheatDatabaseSection {...props} rom={null} />);
    expect(view.container.firstElementChild).toBeNull();
    expect(view.queryByRole("button", { name: /Add cheats to the patch order/u })).toBeNull();
    expect(view.queryByRole("checkbox", { name: "Use cheats" })).toBeNull();
  });

  it("keeps added cards and the add control visible", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    expect(view.container.querySelector("#rom-weaver-list-cheat-stack .card")).toBeTruthy();
    expect(view.getByRole("button", { name: /Add cheats to the patch order/u })).toBeTruthy();
  });

  it("offers cheats when a new ROM loads", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    view.rerender(<CheatDatabaseSection {...props} rom={null} />);
    expect(view.container.firstElementChild).toBeNull();

    view.rerender(<CheatDatabaseSection {...props} rom={{ ...props.rom, key: "rom-b" }} />);
    expect(view.getByRole("button", { name: /Add cheats to the patch order/u })).toBeTruthy();
  });

  it("switching one cheat off excludes it without removing its card", async () => {
    const onSelectionChange = vi.fn();
    const view = render(<CheatDatabaseSection {...props} onSelectionChange={onSelectionChange} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    expect(onSelectionChange.mock.lastCall?.[0].map(({ record }: ClassifiedCheatRecord) => record.id)).toEqual([
      "cheat-1",
    ]);

    fireEvent.click(view.getByRole("checkbox", { name: "Include Infinite lives" }));
    expect(onSelectionChange.mock.lastCall?.[0]).toEqual([]);
    expect(view.container.querySelector("#rom-weaver-list-cheat-stack .card")).toBeTruthy();

    fireEvent.click(view.getByRole("checkbox", { name: "Include Infinite lives" }));
    expect(onSelectionChange.mock.lastCall?.[0].map(({ record }: ClassifiedCheatRecord) => record.id)).toEqual([
      "cheat-1",
    ]);
    expect(view.container.querySelector("#rom-weaver-list-cheat-stack .card")).toBeTruthy();
  });

  it("searches the picker by description and by raw code", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);

    fireEvent.change(view.getByRole("searchbox"), { target: { value: "health" } });
    expect(view.getByText("Infinite health")).toBeTruthy();
    expect(view.queryByText("Infinite lives")).toBeNull();

    fireEvent.change(view.getByRole("searchbox"), { target: { value: "c2b4" } });
    expect(view.getByText("Infinite lives")).toBeTruthy();
    expect(view.queryByText("Infinite health")).toBeNull();

    fireEvent.change(view.getByRole("searchbox"), { target: { value: "" } });
    expect(view.getByText("Infinite health")).toBeTruthy();
  });

  it("pages the picker one full page of rows at a time", async () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        classifyDatabaseCheats={makeClassifier(pagedRecords)}
        shard={makeShard(pagedRecords)}
      />,
    );
    await openDialog(view);

    expect(DIALOG_PAGE_SIZE).toBe(20);
    expect(view.getByText("1 / 2")).toBeTruthy();
    expect(view.queryByText(`Filler cheat ${fillerCount}`)).toBeNull();
    expect((view.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(view.getByRole("button", { name: "Next" }));
    expect(view.getByText("2 / 2")).toBeTruthy();
    expect(view.getByText(`Filler cheat ${fillerCount}`)).toBeTruthy();
    expect(view.queryByText("Infinite lives")).toBeNull();
    expect((view.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(view.getByRole("button", { name: "Previous" }));
    expect(view.getByText("1 / 2")).toBeTruthy();
  });

  it("adds a cheat as a card, then removes it from the picker", async () => {
    const onSelectionChange = vi.fn();
    const view = render(<CheatDatabaseSection {...props} onSelectionChange={onSelectionChange} />);
    await openDialog(view);

    fireEvent.click(addButton(view, "Infinite lives"));
    expect(onSelectionChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ record: expect.objectContaining({ id: "cheat-1" }) }),
    ]);
    expect(view.container.querySelectorAll("#rom-weaver-list-cheat-stack > .card.file.patch")).toHaveLength(1);

    fireEvent.click(view.getByRole("button", { name: "Remove Infinite lives" }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(view.container.querySelector("#rom-weaver-list-cheat-stack")).toBeNull();
  });

  it("cannot add an unsupported entry", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    expect((addButton(view, "Infinite health") as HTMLButtonElement).disabled).toBe(true);
    expect(view.getAllByText("N/A")).toHaveLength(1);
    fireEvent.click(view.getAllByText("Code details")[1] as HTMLElement);
    expect(view.getByText("the code targets runtime memory")).toBeTruthy();
  });

  it("shows each resolved ROM write and its compare byte in the picker details", async () => {
    const withWrites: ClassifiedCheatRecord[] = [
      {
        ...(records[0] as ClassifiedCheatRecord),
        resolution: { type: "romBakeable", writes: [{ offset: 0x87, value: 0x30, width: 1, compare: 0x0f }] },
      },
      records[1] as ClassifiedCheatRecord,
    ];
    const view = render(<CheatDatabaseSection {...props} classifyDatabaseCheats={makeClassifier(withWrites)} />);
    await openDialog(view);
    fireEvent.click(view.getAllByText("Code details")[0] as HTMLElement);
    expect(view.getByText("$000087 ← $30 · compare $0F found")).toBeTruthy();
  });

  it("keeps a card when its switch goes off and drops it when removed", async () => {
    const onSelectionChange = vi.fn();
    const onPresenceChange = vi.fn();
    const view = render(
      <CheatDatabaseSection {...props} onPresenceChange={onPresenceChange} onSelectionChange={onSelectionChange} />,
    );
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));

    const toggle = view.getByRole("checkbox", { name: "Include Infinite lives" }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(onPresenceChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(toggle);
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(onPresenceChange).toHaveBeenLastCalledWith(true);
    expect(view.getByText("Infinite lives")).toBeTruthy();

    fireEvent.click(view.getByRole("checkbox", { name: "Include Infinite lives" }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ record: expect.objectContaining({ id: "cheat-1" }) }),
    ]);

    fireEvent.click(view.getByRole("button", { name: "Remove Infinite lives from the cheat list" }));
    expect(view.queryByText("Infinite lives")).toBeNull();
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(onPresenceChange).toHaveBeenLastCalledWith(false);
  });

  it("reports no cheat cards when the section unmounts", async () => {
    const onPresenceChange = vi.fn();
    const view = render(<CheatDatabaseSection {...props} onPresenceChange={onPresenceChange} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    expect(onPresenceChange).toHaveBeenLastCalledWith(true);

    view.unmount();

    expect(onPresenceChange).toHaveBeenLastCalledWith(false);
  });

  it("shows the cheat kind and source in the card drawer", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));

    expect(view.container.querySelector(".cheat-card .card-meta")?.textContent).not.toContain("C2B4-6D07");
    fireEvent.click(view.getByRole("button", { name: "Cheat details" }));
    expect(view.getByText("Game Genie")).toBeTruthy();
    expect(view.getByText("C2B4-6D07")).toBeTruthy();
    expect(view.queryByText("baked into output")).toBeNull();
    expect(view.getByText("Libretro database")).toBeTruthy();
  });

  it("publishes separate execution and weave positions from the shared stack", async () => {
    const onSelectionChange = vi.fn();
    const view = render(
      <CheatDatabaseSection
        {...props}
        onSelectionChange={onSelectionChange}
        renderStack={({ controls, onOrderChange }) => (
          <>
            {controls}
            <button onClick={() => onOrderChange([{ id: "cheat-1", position: 0, weavePosition: 1 }])} type="button">
              Publish stack order
            </button>
          </>
        )}
      />,
    );
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    fireEvent.click(view.getByRole("button", { name: "Publish stack order" }));
    expect(onSelectionChange.mock.lastCall?.[0].map(({ record }: ClassifiedCheatRecord) => record.id)).toEqual([
      "cheat-1",
    ]);
    expect(onSelectionChange.mock.lastCall?.slice(1)).toEqual([[0], [1]]);
  });

  it("reorders cheat cards and publishes their new bake order", async () => {
    const bakeable = [records[0], pagedRecords[2]];
    const onSelectionChange = vi.fn();
    const view = render(
      <CheatDatabaseSection
        {...props}
        classifyDatabaseCheats={makeClassifier(bakeable)}
        onSelectionChange={onSelectionChange}
        positionOffset={1}
        shard={makeShard(bakeable)}
      />,
    );
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(addButton(view, "Filler cheat 1"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));

    fireEvent.keyDown(view.getByRole("button", { name: /Cheat 3\. Drag or use arrow keys/u }), { key: "ArrowUp" });
    expect([...view.container.querySelectorAll(".cheat-card .nm")].map((node) => node.textContent)).toEqual([
      "Filler cheat 1",
      "Infinite lives",
    ]);
    expect(onSelectionChange.mock.lastCall?.[0].map(({ record }: ClassifiedCheatRecord) => record.id)).toEqual([
      "filler-1",
      "cheat-1",
    ]);
  });

  it("clears cards and selections when the original ROM identity changes", async () => {
    const onSelectionChange = vi.fn();
    const view = render(<CheatDatabaseSection {...props} onSelectionChange={onSelectionChange} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));

    view.rerender(
      <CheatDatabaseSection {...props} onSelectionChange={onSelectionChange} rom={{ ...props.rom, key: "rom-b" }} />,
    );
    await waitFor(() => expect(view.container.querySelector("#rom-weaver-list-cheat-stack")).toBeNull());
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it("keeps cards through a harmless host rerender", async () => {
    const view = render(<CheatDatabaseSection {...props} onSelectionChange={vi.fn()} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));

    view.rerender(<CheatDatabaseSection {...props} onSelectionChange={vi.fn()} />);
    expect((view.getByRole("checkbox", { name: "Include Infinite lives" }) as HTMLInputElement).checked).toBe(true);
  });

  it("classifies a manual code in the picker and adds it as a card", async () => {
    const onSelectionChange = vi.fn();
    const view = render(<CheatDatabaseSection {...props} onSelectionChange={onSelectionChange} />);
    await openDialog(view);

    fireEvent.click(view.getByRole("button", { name: "Add code manually" }));
    fireEvent.change(view.getByLabelText("Cheat code"), { target: { value: "7E0010FF" } });
    fireEvent.change(view.getByLabelText("Code type"), { target: { value: "pro-action-replay" } });
    fireEvent.click(view.getByRole("button", { name: "Check code" }));
    await view.findByText(/Detected Nintendo - Super Nintendo Entertainment System, Action Replay/u);
    fireEvent.click(view.getByRole("button", { name: "Add this cheat" }));

    expect(onSelectionChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ record: expect.objectContaining({ id: "manual-1" }) }),
    ]);
    expect(view.getByRole("checkbox", { name: "Include Manual cheat" })).toBeTruthy();
  });

  it("offers the extended manual code types", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    fireEvent.click(view.getByRole("button", { name: "Add code manually" }));
    const selector = view.getByLabelText("Code type") as HTMLSelectElement;
    expect(Array.from(selector.options).map(({ value }) => value)).toEqual(
      expect.arrayContaining([
        "pro-action-rocky",
        "gold-finger",
        "game-shark-v1",
        "game-shark-v1-raw",
        "action-replay-v3",
        "action-replay-v3-raw",
      ]),
    );
  });

  it("clears a manual classification after the user changes its inputs", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    fireEvent.click(view.getByRole("button", { name: "Add code manually" }));
    fireEvent.change(view.getByLabelText("Cheat code"), { target: { value: "7E0010FF" } });
    fireEvent.click(view.getByRole("button", { name: "Check code" }));
    await view.findByRole("button", { name: "Add this cheat" });

    fireEvent.change(view.getByLabelText("Cheat code"), { target: { value: "7E0011FF" } });
    expect(view.queryByRole("button", { name: "Add this cheat" })).toBeNull();
  });

  it("adds an unsupported manual code as an excluded card that names the reason", async () => {
    const onSelectionChange = vi.fn();
    const classifyUnsupported: ManualCheatClassifier = async (request) => ({
      record: {
        record: cheatRecord("manual-2", request.description, request.code),
        resolution: { type: "unsupported", reason: "the code targets runtime memory" },
        detectedKind: "pro-action-replay",
      },
      detectedSystem: request.system,
      detectedType: "Action Replay",
    });
    const view = render(
      <CheatDatabaseSection
        {...props}
        classifyManualCode={classifyUnsupported}
        onSelectionChange={onSelectionChange}
      />,
    );
    await openDialog(view);
    fireEvent.click(view.getByRole("button", { name: "Add code manually" }));
    fireEvent.change(view.getByLabelText("Cheat code"), { target: { value: "7E0010FF" } });
    fireEvent.click(view.getByRole("button", { name: "Check code" }));
    await view.findByText("Can't be written into the ROM");
    expect((view.getByRole("button", { name: "Add this cheat" }) as HTMLButtonElement).disabled).toBe(true);
    expect(onSelectionChange).not.toHaveBeenCalledWith([
      expect.objectContaining({ record: expect.objectContaining({ id: "manual-2" }) }),
    ]);
  });

  it("shows the loading state in the picker instead of an empty search result", async () => {
    let finishClassification: ((records: ClassifiedCheatRecord[]) => void) | undefined;
    const classifier: DatabaseCheatClassifier = () =>
      new Promise((resolve) => {
        finishClassification = resolve;
      });
    const view = render(<CheatDatabaseSection {...props} classifyDatabaseCheats={classifier} />);
    await waitFor(() => expect(finishClassification).toBeDefined());
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    expect(view.getByRole("status").textContent).toContain("Checking which cheats can be written");
    expect(view.queryByText(/No cheats match this search/u)).toBeNull();

    finishClassification?.(records);
    await view.findByText("Infinite lives");
    expect(view.queryByText(/Checking which cheats can be written/u)).toBeNull();
  });

  it("shows manual browsing as unverified and keeps controls within their container", async () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        rom={{ key: "unknown", platform: SNES, title: "Unknown game", checksums: { sha1: "no-match" } }}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    expect(view.getByText(/Choose a game above/u)).toBeTruthy();
    expect(view.container.querySelector(".cheat-pick-foot")).toBeNull();
    fireEvent.change(view.getByLabelText(`Browse games for ${SNES}`), { target: { value: "smw-us" } });
    await view.findByText("Infinite lives");
    expect(view.getByText(/ROM revision is unverified/u)).toBeTruthy();
    expect(view.container.querySelectorAll(".cheat-pick")).toHaveLength(2);
  });

  describe("choosing another game", () => {
    const twoGames: CheatSystemShard = {
      ...shard,
      games: [
        ...shard.games,
        { ...shard.games[0], cheats: [], checksums: [], id: "yi-us", normalizedTitle: "yoshi", title: "Yoshi" },
      ],
    };
    const picker = (view: ReturnType<typeof render>) =>
      view.getByLabelText(`Browse games for ${SNES}`) as HTMLSelectElement;
    const choose = (view: ReturnType<typeof render>, value: string) =>
      fireEvent.change(picker(view), { target: { value } });
    const typeCode = async (view: ReturnType<typeof render>) => {
      fireEvent.click(view.getByRole("button", { name: "Add code manually" }));
      fireEvent.change(view.getByLabelText("Cheat code"), { target: { value: "7E0010FF" } });
      fireEvent.click(view.getByRole("button", { name: "Check code" }));
      await view.findByText(/Detected Nintendo/u);
      fireEvent.click(view.getByRole("button", { name: "Add this cheat" }));
    };
    const selectedIds = (onSelectionChange: ReturnType<typeof vi.fn>) =>
      onSelectionChange.mock.lastCall?.[0].map(({ record }: ClassifiedCheatRecord) => record.id);
    const openFirstGame = async () => {
      const onSelectionChange = vi.fn();
      const element = (key: string) => (
        <CheatDatabaseSection
          {...props}
          onSelectionChange={onSelectionChange}
          rom={{ key, platform: SNES, title: "Unknown game", checksums: { sha1: "no-match" } }}
          shard={twoGames}
        />
      );
      const view = render(element("unknown"));
      fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
      choose(view, "smw-us");
      await view.findByText("Infinite lives");
      return { onSelectionChange, stageOtherRom: () => view.rerender(element("other")), view };
    };

    it("asks before it removes the current game's cheats, and keeps everything on Cancel", async () => {
      const { onSelectionChange, view } = await openFirstGame();
      fireEvent.click(addButton(view, "Infinite lives"));
      await typeCode(view);

      choose(view, "yi-us");
      const confirm = view.getByRole("dialog", { name: "Remove the added cheats?" });
      expect(selectedIds(onSelectionChange)).toEqual(["cheat-1", "manual-1"]);
      fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));

      expect(view.queryByRole("dialog", { name: "Remove the added cheats?" })).toBeNull();
      expect(picker(view).value).toBe("smw-us");
      expect(view.getByRole("checkbox", { name: "Include Infinite lives" })).toBeTruthy();
      expect(selectedIds(onSelectionChange)).toEqual(["cheat-1", "manual-1"]);
    });

    it("removes the current game's cheats once confirmed and keeps the typed code", async () => {
      const { onSelectionChange, view } = await openFirstGame();
      fireEvent.click(addButton(view, "Infinite lives"));
      await typeCode(view);

      choose(view, "yi-us");
      fireEvent.click(view.getByRole("button", { name: "Change game" }));

      await waitFor(() => expect(selectedIds(onSelectionChange)).toEqual(["manual-1"]));
      expect(picker(view).value).toBe("yi-us");
      expect(view.queryByRole("checkbox", { name: "Include Infinite lives" })).toBeNull();
      expect((view.getByRole("checkbox", { name: "Include Manual cheat" }) as HTMLInputElement).checked).toBe(true);
    });

    it("changes the game without a question when only typed codes were added", async () => {
      const { onSelectionChange, stageOtherRom, view } = await openFirstGame();
      await typeCode(view);

      choose(view, "yi-us");

      expect(view.queryByRole("dialog", { name: "Remove the added cheats?" })).toBeNull();
      expect(picker(view).value).toBe("yi-us");
      expect(view.getByRole("checkbox", { name: "Include Manual cheat" })).toBeTruthy();

      // Another ROM still clears typed codes.
      stageOtherRom();
      await waitFor(() => expect(view.queryByRole("checkbox", { name: "Include Manual cheat" })).toBeNull());
      expect(selectedIds(onSelectionChange)).toEqual([]);
    });

    it("asks before an identified release replaces the game, and can ask again after Cancel", async () => {
      const release: ParsedIdentifyTitleMatch = {
        algorithm: "sha1",
        database: "test",
        name: "Yoshi",
        platform: SNES,
        variant: "raw",
        expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "b".repeat(40) }],
      };
      vi.mocked(lookupExpectedRom).mockResolvedValue({ status: "matched", matches: [release] });
      const { onSelectionChange, view } = await openFirstGame();
      fireEvent.click(addButton(view, "Infinite lives"));
      const identify = async () => {
        fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
          target: { value: "b".repeat(40) },
        });
        fireEvent.click(await view.findByRole("button", { name: /Yoshi/u }));
        return view.findByRole("dialog", { name: "Remove the added cheats?" });
      };

      fireEvent.click(within(await identify()).getByRole("button", { name: "Cancel" }));
      expect(view.queryByText(/Selected game: Yoshi/u)).toBeNull();
      expect(selectedIds(onSelectionChange)).toEqual(["cheat-1"]);

      fireEvent.click(within(await identify()).getByRole("button", { name: "Change game" }));
      await view.findByText(/Selected game: Yoshi/u);
      await waitFor(() => expect(selectedIds(onSelectionChange)).toEqual([]));
    });
  });

  it("searches database systems when the ROM platform is unknown", async () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        rom={{ key: "unknown-platform", title: "Unknown ROM", checksums: { sha1: "no-match" } }}
      />,
    );
    expect(view.queryByPlaceholderText("Search cheat databases by system…")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    const search = await view.findByPlaceholderText("Search cheat databases by system…");
    fireEvent.change(search, { target: { value: "Super Nintendo" } });
    const option = view.getByRole("button", { name: /Nintendo - Super Nintendo Entertainment System/u });
    expect(option.textContent).toContain("1 game · 2 cheats");
    fireEvent.click(option);
    await waitFor(() => expect(view.queryByPlaceholderText("Search cheat databases by system…")).toBeNull());

    expect(view.getByLabelText(`Browse games for ${SNES}`)).toBeTruthy();
  });

  it("uses Identify name search and maps its selected release to cheats", async () => {
    const title = { name: "Pokemon - Emerald Version", platform: SNES, slug: index.entries[0].slug };
    const emerald = { ...shard.games[0], title: `${title.name} (USA, Europe)` };
    const release: ParsedIdentifyTitleMatch = {
      algorithm: "name",
      database: "test",
      name: emerald.title,
      platform: SNES,
      variant: "raw",
      expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "aa11" }],
    };
    vi.mocked(searchExpectedRomTitles).mockResolvedValue({ status: "ok", titles: [title] });
    vi.mocked(searchExpectedRomByName).mockResolvedValue({ status: "matched", matches: [release] });
    const view = render(
      <CheatDatabaseSection
        {...props}
        rom={{ key: "hack", title: "Emerald hack", checksums: { sha1: "no-match" } }}
        shard={{ ...shard, games: [emerald] }}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
      target: { value: "pokemon emerald" },
    });
    fireEvent.click(await view.findByRole("button", { name: /Pokemon - Emerald Version/u }));
    fireEvent.click(await view.findByRole("button", { name: /Pokemon - Emerald Version/u }));
    await view.findByText("Infinite lives");
    expect(searchExpectedRomTitles).toHaveBeenCalledWith("pokemon emerald", expect.any(Object));
    expect(view.getByText(/ROM revision is unverified/u)).toBeTruthy();
    expect(view.getByText(/Selected game: Pokemon - Emerald Version/u)).toBeTruthy();
  });

  it.each([
    ["crc32", "0123abcd"],
    ["md5", "a".repeat(32)],
    ["sha1", "b".repeat(40)],
  ])("uses Identify %s lookup without treating the staged hack as verified", async (algorithm, hash) => {
    const release: ParsedIdentifyTitleMatch = {
      algorithm,
      database: "test",
      name: "Super Mario World (USA)",
      platform: SNES,
      variant: "raw",
      expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "aa11" }],
    };
    vi.mocked(lookupExpectedRom).mockResolvedValue({ status: "matched", matches: [release] });
    const view = render(
      <CheatDatabaseSection {...props} rom={{ key: "hack", title: "Hack", checksums: { sha1: "no-match" } }} />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
      target: { value: hash.toUpperCase() },
    });
    fireEvent.click(await view.findByRole("button", { name: /Super Mario World/u }));
    await view.findByText("Infinite lives");
    expect(lookupExpectedRom).toHaveBeenCalledWith({ checksums: { [algorithm]: hash } }, expect.any(Object));
    expect(view.getByText(/ROM revision is unverified/u)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Use automatic match" }));
    await waitFor(() => expect(view.queryByText("Infinite lives")).toBeNull());
    expect(view.queryByText(/Selected game:/u)).toBeNull();
  });

  it("keeps Identify available for a selected release with no cheat record", async () => {
    const release: ParsedIdentifyTitleMatch = {
      algorithm: "sha1",
      database: "test",
      name: "Other game",
      platform: SNES,
      variant: "raw",
      expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "b".repeat(40) }],
    };
    vi.mocked(lookupExpectedRom).mockResolvedValue({ status: "matched", matches: [release] });
    const view = render(<CheatDatabaseSection {...props} rom={{ key: "hack", platform: SNES, title: "Hack" }} />);
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
      target: { value: "b".repeat(40) },
    });
    fireEvent.click(await view.findByRole("button", { name: /Other game/u }));
    await view.findByText(/Selected game: Other game/u);
    expect(view.queryByText("Infinite lives")).toBeNull();
    expect(view.getByRole("combobox", { name: "Identify by checksum or game name" })).toBeTruthy();
    expect(view.getByText(/The cheat database has no game record for Other game/u)).toBeTruthy();
  });

  it("stops a pending shard load when Identify selects an unsupported platform", async () => {
    const release: ParsedIdentifyTitleMatch = {
      algorithm: "sha1",
      database: "test",
      name: "N64 game",
      platform: "Nintendo - Nintendo 64",
      variant: "raw",
      expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "b".repeat(40) }],
    };
    vi.mocked(lookupExpectedRom).mockResolvedValue({ status: "matched", matches: [release] });
    let finish: ((value: CheatSystemShard) => void) | undefined;
    const client = {
      close: vi.fn(),
      loadShard: () =>
        new Promise<CheatSystemShard>((resolve) => {
          finish = resolve;
        }),
    };
    const view = render(
      <CheatDatabaseSection {...props} client={client} shard={undefined} rom={{ key: "hack", platform: SNES }} />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    await view.findAllByText("Loading this system's cheat database…");
    fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
      target: { value: "b".repeat(40) },
    });
    fireEvent.click(await view.findByRole("button", { name: /N64 game/u }));
    await view.findByText(/No cheat database covers Nintendo - Nintendo 64/u);
    await waitFor(() => expect(view.queryAllByText("Loading this system's cheat database…")).toHaveLength(0));
    finish?.(shard);
    await waitFor(() => expect(view.queryByText("Infinite lives")).toBeNull());
    expect(view.getByRole("combobox", { name: "Identify by checksum or game name" })).toBeTruthy();
  });

  it("clears a previous shard error when Identify selects an unsupported platform", async () => {
    const release: ParsedIdentifyTitleMatch = {
      algorithm: "sha1",
      database: "test",
      name: "N64 game",
      platform: "Nintendo - Nintendo 64",
      variant: "raw",
      expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "b".repeat(40) }],
    };
    vi.mocked(lookupExpectedRom).mockResolvedValue({ status: "matched", matches: [release] });
    const client = {
      close: vi.fn(),
      loadShard: async () => {
        throw new Error("offline");
      },
    };
    const view = render(
      <CheatDatabaseSection {...props} client={client} shard={undefined} rom={{ key: "hack", platform: SNES }} />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    await view.findAllByText(/The cheat database is unavailable/u);
    fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
      target: { value: "b".repeat(40) },
    });
    fireEvent.click(await view.findByRole("button", { name: /N64 game/u }));
    await view.findByText(/No cheat database covers Nintendo - Nintendo 64/u);
    await waitFor(() => expect(view.queryAllByText(/The cheat database is unavailable/u)).toHaveLength(0));
  });

  it("clears an unsupported Identify selection when the staged ROM changes", async () => {
    const release: ParsedIdentifyTitleMatch = {
      algorithm: "sha1",
      database: "test",
      name: "N64 game",
      platform: "Nintendo - Nintendo 64",
      variant: "raw",
      expectedComponents: [{ role: "rom", ordinal: 0, size: 1024, sha1: "b".repeat(40) }],
    };
    vi.mocked(lookupExpectedRom).mockResolvedValue({ status: "matched", matches: [release] });
    const view = render(<CheatDatabaseSection {...props} rom={{ key: "hack", platform: SNES, title: "Hack" }} />);
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    fireEvent.change(view.getByRole("combobox", { name: "Identify by checksum or game name" }), {
      target: { value: "b".repeat(40) },
    });
    fireEvent.click(await view.findByRole("button", { name: /N64 game/u }));
    await view.findByText(/No cheat database covers Nintendo - Nintendo 64/u);
    expect(view.queryByText("Infinite lives")).toBeNull();
    view.rerender(<CheatDatabaseSection {...props} rom={{ ...props.rom, key: "new-rom" }} />);
    await waitFor(() => expect(view.queryByText(/Selected game:/u)).toBeNull());
    expect(await view.findByText("Infinite lives")).toBeTruthy();
  });

  it("warns when no game matches the ROM and offers the game search", () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        rom={{ key: "unknown", platform: SNES, title: "Unknown game", checksums: { sha1: "no-match" } }}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    expect(view.getByText(/No game in the .* cheat database matches this ROM/u)).toBeTruthy();
    expect(view.getByLabelText(`Browse games for ${SNES}`)).toBeTruthy();
  });

  it("warns and offers the game search when the exact match has no ROM cheats", async () => {
    const unsupported = records.filter(({ resolution }) => resolution.type === "unsupported");
    const view = render(
      <CheatDatabaseSection
        {...props}
        classifyDatabaseCheats={makeClassifier(unsupported)}
        shard={makeShard(unsupported)}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    await view.findByText(/no cheats that can be written into the ROM for Super Mario World/u);
    expect(view.getByLabelText(`Browse games for ${SNES}`)).toBeTruthy();
  });

  it("warns when the title match has no ROM cheats", async () => {
    const unsupported = records.filter(({ resolution }) => resolution.type === "unsupported");
    const view = render(
      <CheatDatabaseSection
        {...props}
        classifyDatabaseCheats={makeClassifier(unsupported)}
        rom={{ key: "title-only", platform: SNES, title: "Super Mario World", checksums: { sha1: "no-match" } }}
        shard={makeShard(unsupported)}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    await view.findByText(/no cheats that can be written into the ROM for Super Mario World/u);
    expect(view.getByText(/ROM revision is unverified/u)).toBeTruthy();
  });

  it("keeps the game search hidden when the exact match has ROM cheats", async () => {
    const view = render(<CheatDatabaseSection {...props} />);
    await openDialog(view);
    expect(view.queryByLabelText(`Browse games for ${SNES}`)).toBeNull();
    expect(view.container.querySelector("#rom-weaver-cheat-game-warning")).toBeNull();
  });
});

describe("CheatDatabaseSection platform resolution", () => {
  it("reports a platform the index does not cover as unsupported", async () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        catalog={catalog}
        rom={{ key: "n64", platform: "Nintendo - Nintendo 64", title: "Game" }}
      />,
    );
    expect(view.queryByPlaceholderText("Search cheat databases by system…")).toBeNull();
    const add = view.getByRole("button", { name: /Add cheats to the patch order/u }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.textContent).toContain("Cheats are not supported for Nintendo - Nintendo 64 yet.");
    fireEvent.click(add);
    expect(view.queryByRole("button", { name: "Add code manually" })).toBeNull();
  });

  it("warns about an unidentified system and lets the user choose one by hand", async () => {
    const view = render(<CheatDatabaseSection {...props} rom={{ key: "n64", title: "Game" }} />);
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    expect(view.getByText(/The system of this ROM was not identified/u)).toBeTruthy();
    expect(view.getByText(/Choose a system above/u)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /Nintendo - Super Nintendo Entertainment System/u }));
    await view.findByLabelText(`Browse games for ${SNES}`);
    expect(view.getByText(/No game in the .* cheat database matches this ROM/u)).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Change system" }));
    expect(await view.findByPlaceholderText("Search cheat databases by system…")).toBeTruthy();
  });

  it("keeps the way back to the system search when a hand-picked shard fails to load", async () => {
    const client = { close: vi.fn(), loadShard: () => Promise.reject(new Error("offline")) };
    const view = render(
      <CheatDatabaseSection {...props} client={client} rom={{ key: "n64", title: "Game" }} shard={undefined} />,
    );
    fireEvent.click(view.getByRole("button", { name: /Add cheats to the patch order/u }));
    fireEvent.click(view.getByRole("button", { name: /Nintendo - Super Nintendo Entertainment System/u }));
    await view.findAllByText(/The cheat database is unavailable/u);
    expect(view.getByRole("combobox", { name: "Identify by checksum or game name" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Change system" }));
    expect(await view.findByPlaceholderText("Search cheat databases by system…")).toBeTruthy();
  });

  it("keeps manual entry for a system the decoder covers without a database", async () => {
    const view = render(
      <CheatDatabaseSection {...props} rom={{ key: "psx", platform: "Sony - PlayStation", title: "Game" }} />,
    );
    expect(view.queryByPlaceholderText("Search cheat databases by system…")).toBeNull();
    const add = view.getByRole("button", { name: /Add cheats to the patch order/u }) as HTMLButtonElement;
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    fireEvent.click(view.getByRole("button", { name: "Add code manually" }));
    expect((view.getByLabelText("System") as HTMLSelectElement).value).toBe("playstation");
  });

  it("resolves the loosely formatted tag ingest reports to the index platform", async () => {
    const view = render(
      <CheatDatabaseSection
        {...props}
        rom={{ key: "rom-c", platform: "Nintendo Super Nintendo Entertainment System", checksums: { sha1: "aa11" } }}
      />,
    );
    await openDialog(view);
    expect(view.getByText("Infinite lives")).toBeTruthy();
    expect(view.queryByLabelText(`Browse games for ${SNES}`)).toBeNull();
  });
});

describe("CheatDatabaseSection save as patch", () => {
  it("allows one cheat patch download at a time", async () => {
    let finish: ((fileName: string) => void) | undefined;
    const onSaveAsPatch = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const downloadRecords = [records[0], pagedRecords[2]];
    const view = render(
      <CheatDatabaseSection
        {...props}
        classifyDatabaseCheats={makeClassifier(downloadRecords)}
        onSaveAsPatch={onSaveAsPatch}
        shard={makeShard(downloadRecords)}
      />,
    );
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(addButton(view, "Filler cheat 1"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    fireEvent.click(view.getByLabelText("Download Infinite lives"));
    fireEvent.click(view.container.querySelector(".cheat-download-menu[open] .patch-menu-item") as HTMLButtonElement);
    fireEvent.click(view.getByLabelText("Download Filler cheat 1"));
    expect(
      (view.container.querySelector(".cheat-download-menu[open] .patch-menu-item") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(onSaveAsPatch).toHaveBeenCalledTimes(1);
    finish?.("sample.ips");
    await waitFor(() =>
      expect(
        (view.container.querySelector(".cheat-download-menu[open] .patch-menu-item") as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  });

  it("offers a patch download on the cheat card even when it is Off", async () => {
    const onSaveAsPatch = vi.fn(async () => "smw - Infinite lives.ips");
    const view = render(<CheatDatabaseSection {...props} onSaveAsPatch={onSaveAsPatch} />);
    await openDialog(view);
    expect(view.queryByRole("button", { name: /Save as patch/u })).toBeNull();
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    fireEvent.click(view.getByRole("checkbox", { name: "Include Infinite lives" }));
    fireEvent.click(view.getByLabelText("Download Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: /Save as patch/u }));
    expect(onSaveAsPatch).toHaveBeenCalledWith([records[0]], "snes");
  });

  it("bakes the selected card's cheat and reports the created file", async () => {
    const onSaveAsPatch = vi.fn(async () => "smw - Infinite lives.ips");
    const view = render(<CheatDatabaseSection {...props} onSaveAsPatch={onSaveAsPatch} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));

    fireEvent.click(view.getByLabelText("Download Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: /Save as patch/u }));
    await waitFor(() =>
      expect(view.getByRole("status").textContent).toBe("Created smw - Infinite lives.ips from 1 ROM cheat."),
    );
    const baked = onSaveAsPatch.mock.calls[0]?.[0] as ClassifiedCheatRecord[];
    expect(baked.map(({ record }) => record.id)).toEqual(["cheat-1"]);
  });

  it("shows the failure instead of a status line", async () => {
    const onSaveAsPatch = vi.fn(async () => {
      throw new Error("patch create failed");
    });
    const view = render(<CheatDatabaseSection {...props} onSaveAsPatch={onSaveAsPatch} />);
    await openDialog(view);
    fireEvent.click(addButton(view, "Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    fireEvent.click(view.getByLabelText("Download Infinite lives"));
    fireEvent.click(view.getByRole("button", { name: /Save as patch/u }));
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("patch create failed"));
  });
});

describe("CheatDatabaseSection in Spanish", () => {
  it("translates the add control, the picker, and the plural footer", async () => {
    await preloadCatalog("es");
    const view = render(
      <RomWeaverSettingsProvider settings={{ language: "es" }}>
        <CheatDatabaseSection {...props} outputSummary={{ rom: 2 }} />
      </RomWeaverSettingsProvider>,
    );
    expect(view.getByText(/contiene parches y 2 trucos de ROM integrados/iu)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /Añadir trucos al orden de parches/u }));
    await view.findByText("Infinite lives");
    expect(view.getByPlaceholderText("Buscar por nombre o código…")).toBeTruthy();
    expect(view.getByRole("button", { name: "Añadir Infinite lives" })).toBeTruthy();
    expect(view.getByText(/de \d+ trucos/u)).toBeTruthy();
  });
});
