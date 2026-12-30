import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  convertPlayerSave,
  hasSaveFile,
  isN64CombinedSave,
  joinSaveParts,
  readRawSave,
} from "../../src/public/react/emulator-player-save.ts";

const { convertSaves, readCurrentPs2MemoryCard } = vi.hoisted(() => ({
  convertSaves: vi.fn(),
  readCurrentPs2MemoryCard: vi.fn(),
}));

vi.mock("../../src/platform/browser/browser-save-convert-api.ts", () => ({ convertSaves }));
vi.mock("../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/storage/browser/emulator-saves.ts")>()),
  readCurrentPs2MemoryCard,
}));

const file = (name: string, bytes: BlobPart = new Uint8Array([1, 2, 3])) => new File([bytes], name);
const readBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** A `.gci` directory entry: game code, maker code, and file name. */
const gci = (code: string, maker: string, name: string, fill = 0) => {
  const bytes = new Uint8Array(0x40).fill(fill, 0x28);
  bytes.set(new TextEncoder().encode(code + maker));
  bytes.set(new TextEncoder().encode(name), 8);
  return file("converted.gci", bytes);
};

beforeEach(() => {
  convertSaves
    .mockReset()
    .mockResolvedValue({ files: [file("save.srm", new Uint8Array([9]))], warnings: ["the clock is gone"] });
  readCurrentPs2MemoryCard.mockReset().mockResolvedValue(undefined);
});

describe("convertPlayerSave", () => {
  it.each([
    ["ngp", "ngp"],
    ["pce", "pce"],
    ["sega32x", "genesis"],
    ["segaGG", "sms"],
    ["segaMS", "sms"],
    ["segaSaturn", "saturn"],
    ["nds", "nds"],
    ["snes", "snes"],
    ["vb", "vb"],
    ["ws", "ws"],
  ])("converts a save for the %s core to its RetroArch save", async (core, system) => {
    const save = file("a.weird");
    const converted = await convertPlayerSave([save], { core });
    expect(convertSaves).toHaveBeenCalledWith({ baseName: "a", files: [save], format: "retroarch", system });
    expect(converted).toEqual({ bytes: new Uint8Array([9]), warnings: ["the clock is gone"] });
  });

  it.each(["segaMD", "sega32x"])(
    "gives a %s save the start of its ROM, which says how the save chip is wired",
    async (core) => {
      const rom = new Blob([new Uint8Array(0x1000).fill(7)]);
      await convertPlayerSave([file("a.srm")], { core, rom });
      const header = convertSaves.mock.calls[0]?.[0].rom as File;
      expect(await readBytes(header)).toEqual(new Uint8Array(0x200).fill(7));
    },
  );

  it("adds a PS2 export to the card every PS2 game shares", async () => {
    const card = new Uint8Array([5, 6]);
    readCurrentPs2MemoryCard.mockResolvedValue(card);
    await convertPlayerSave([file("save.psu")], { core: "tabstationtoo" });
    expect(await readBytes(convertSaves.mock.calls[0]?.[0].template)).toEqual(card);
  });

  it("adds a PS2 export to the card its caller reads, and fails when that card cannot be read", async () => {
    readCurrentPs2MemoryCard.mockResolvedValue(new Uint8Array([5]));
    const stored = new Uint8Array([7]);
    await convertPlayerSave([file("save.psu")], { core: "tabstationtoo", readPs2Card: async () => stored });
    expect(await readBytes(convertSaves.mock.calls[0]?.[0].template)).toEqual(stored);
    const readPs2Card = () => Promise.reject(new Error("storage is closed"));
    await expect(convertPlayerSave([file("save.psu")], { core: "tabstationtoo", readPs2Card })).rejects.toThrow(
      "storage is closed",
    );
  });

  it("replaces the shared PS2 card with a dropped whole card", async () => {
    readCurrentPs2MemoryCard.mockResolvedValue(new Uint8Array([5]));
    await convertPlayerSave([file("card.ps2", "Sony PS2 Memory Card Format 1.2.0.0")], { core: "tabstationtoo" });
    expect(convertSaves.mock.calls[0]?.[0]).not.toHaveProperty("template");
  });

  it("puts each GameCube save in the card folder of its region under Dolphin's own name", async () => {
    const files = [
      gci("GALE", "01", "SuperSmashBros0110290334"),
      gci("GZLP", "01", "gczelda"),
      gci("GPOJ", "8P", 'PSO/"1"'),
      gci("GPOJ", "8P", "PSO:_1_"),
    ];
    convertSaves.mockResolvedValue({ files, warnings: [] });
    const { bytes, cardFiles } = await convertPlayerSave([file("card.raw")], { core: "dolphin" });
    expect(bytes).toBeUndefined();
    expect(cardFiles?.map(({ path }) => path)).toEqual([
      "USA/Card A/01-GALE-SuperSmashBros0110290334.gci",
      "EUR/Card A/01-GZLP-gczelda.gci",
      "JAP/Card A/8P-GPOJ-PSO__1_.gci",
      "JAP/Card A/8P-GPOJ-PSO__1_-2.gci",
    ]);
    expect(cardFiles?.[0]?.bytes).toEqual(await readBytes(files[0] as File));
  });

  it("refuses a system that keeps each save as a folder", async () => {
    expect(hasSaveFile("psp")).toBe(false);
    expect(hasSaveFile("3ds")).toBe(false);
    expect(hasSaveFile("atari2600")).toBe(false);
    await expect(convertPlayerSave([file("a.sav")], { core: "psp" })).rejects.toThrow(/folder of files/);
    await expect(convertPlayerSave([file("a.sav")], { core: "lynx" })).rejects.toThrow(/reads no save files/);
    await expect(convertPlayerSave([file("a.sav")], { core: "atari2600" })).rejects.toThrow(/reads no save files/);
    expect(convertSaves).not.toHaveBeenCalled();
  });
});

describe("joinSaveParts", () => {
  it("joins the parts of a Nintendo 64 save into one file that still names its system", async () => {
    const combined = new Uint8Array(296_960).fill(3);
    convertSaves.mockResolvedValue({ files: [file("zelda.srm", combined)], warnings: ["check the byte order"] });
    const parts = [file("zelda.sra"), file("zelda.mpk")];
    const { save: joined, warnings } = await joinSaveParts(parts);
    expect(warnings).toEqual(["check the byte order"]);
    expect(convertSaves.mock.calls[0]?.[0]).toMatchObject({ files: parts, format: "retroarch", system: "n64" });
    expect(joined?.name).toBe("zelda.srm");
    expect(isN64CombinedSave(await readBytes(joined as File))).toBe(true);
  });

  it("leaves one file as it is", async () => {
    const save = file("a.sav");
    expect((await joinSaveParts([save])).save).toBe(save);
    expect((await joinSaveParts([])).save).toBeUndefined();
    expect(convertSaves).not.toHaveBeenCalled();
  });
});

describe("readRawSave", () => {
  it("takes the raw save out of its wrapper", async () => {
    const save = file("a.sps");
    expect(await readRawSave(save)).toEqual({ bytes: new Uint8Array([9]), warnings: ["the clock is gone"] });
    expect(convertSaves).toHaveBeenCalledWith({ baseName: "save", files: [save], format: "raw" });
  });

  it("keeps a combined Nintendo 64 save, which has no raw form", async () => {
    const combined = new Uint8Array(296_960).fill(4);
    expect(await readRawSave(file("a.srm", combined))).toEqual({ bytes: combined, warnings: [] });
    expect(convertSaves).not.toHaveBeenCalled();
  });

  it("unpacks a combined Nintendo 64 save that RetroArch compressed", async () => {
    const compressed = new Uint8Array(24);
    compressed.set(new TextEncoder().encode("#RZIPv\x01#"));
    new DataView(compressed.buffer).setBigUint64(12, 296_960n, true);
    const save = file("a.srm", compressed);
    expect((await readRawSave(save)).bytes).toEqual(new Uint8Array([9]));
    expect(convertSaves).toHaveBeenCalledWith({ baseName: "a", files: [save], format: "retroarch", system: "n64" });
  });

  it("puts the Controller Pak of a DexDrive .n64 in its place in a combined save", async () => {
    const combined = new Uint8Array([7, 7]);
    convertSaves.mockResolvedValueOnce({ files: [file("save.mpk")], warnings: [] });
    convertSaves.mockResolvedValueOnce({ files: [file("a.srm", combined)], warnings: ["check the pak"] });
    const save = file("a.n64");
    expect(await readRawSave(save)).toEqual({ bytes: combined, warnings: ["check the pak"] });
    expect(convertSaves).toHaveBeenLastCalledWith({
      baseName: "a",
      files: [save],
      format: "retroarch",
      system: "n64",
    });
  });

  it("refuses a GameCube save, which belongs on a memory card", async () => {
    convertSaves.mockResolvedValue({ files: [gci("GALE", "01", "melee")].map((save) => file("save.gci", save)) });
    await expect(readRawSave(file("a.sav"))).rejects.toThrow(/memory card/);
  });
});
