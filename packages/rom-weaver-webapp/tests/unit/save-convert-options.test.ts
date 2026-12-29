import { describe, expect, it } from "vitest";
import { readConvertMode } from "../../src/webapp/convert-mode.ts";
import {
  convertedExtension,
  editedSaveLayouts,
  getSaveLayout,
  isMissingChoice,
  layoutExtension,
  NO_SAVE_CHOICES,
  SAVE_LAYOUTS,
  SAVE_SYSTEMS,
  suggestSaveLayout,
  toConvertArgs,
} from "../../src/webapp/save-convert-options.ts";

const ids = (platform: string, container?: string) => editedSaveLayouts(platform, container).map(({ id }) => id);

describe("save layouts", () => {
  it("lists each layout and each system once", () => {
    for (const list of [SAVE_LAYOUTS, SAVE_SYSTEMS]) {
      expect(new Set(list.map(({ id }) => id)).size).toBe(list.length);
    }
  });

  it.each([
    ["playstation", undefined, ["gme", "vgs", "vmp", "mcs", "psv"]],
    // A wrapped save can also become its raw save, but never the layout it already is.
    ["playstation", "dexdrive_gme", ["raw", "vgs", "vmp", "mcs", "psv"]],
    ["gba", "shark_port_save", ["raw", "gsv"]],
    ["nintendo-ds", "desmume_dsv", ["raw"]],
    ["saturn", undefined, ["saturn-32k", "saturn-64k"]],
    // The editor writes a cheat device export as a .psu, so only the card is left to offer.
    ["playstation-2", "ps2_max", ["ps2"]],
    ["playstation-2", "ps2_memory_card", ["psu"]],
    ["snes", undefined, []],
  ])("offers an edited %s save in %s these layouts", (platform, container, layouts) => {
    expect(ids(platform, container)).toEqual(layouts);
  });

  it("names a RetroArch save after what the system's core reads", () => {
    const retroarch = getSaveLayout("retroarch");
    expect(layoutExtension(retroarch, "game.dsv", "nds")).toBe("sav");
    expect(layoutExtension(retroarch, "game.gcs", "gamecube")).toBe("gci");
    expect(layoutExtension(getSaveLayout("raw"), "game.gsv", null)).toBe("sav");
    expect(layoutExtension(getSaveLayout("saturn-32k"), "game.bk", null)).toBe("bk");
  });

  it("names a raw save after what the converter found in the file", () => {
    const [raw, dsv] = [getSaveLayout("raw"), getSaveLayout("dsv")];
    expect(layoutExtension(raw, "game.n64", null)).toBe("mpk");
    expect(layoutExtension(raw, "game.gcs", null)).toBe("gci");
    // A MaxDrive `.sav` holds a GameCube save.
    expect(convertedExtension(new File([], "melee.gci"), raw.id, "sav")).toBe("gci");
    expect(convertedExtension(new File([], "game.dsv"), dsv.id, "dsv")).toBe("dsv");
  });

  it("reads the extension of a save name that holds # or ?", () => {
    const raw = getSaveLayout("raw");
    for (const name of ["Mario #2.srm", "Why?.srm", "v1.2#3.SRM"]) {
      expect(layoutExtension(raw, name, null)).toBe("srm");
      expect(convertedExtension(new File([], name), raw.id, "sav")).toBe("srm");
    }
    expect(suggestSaveLayout([new File([], "Mario #2.eep")])).toBe("n64-srm");
    expect(readConvertMode([new File([], "Mario #2.srm")])).toBe("saves");
  });

  it("sends only what the layout and its system take", () => {
    const rom = new File([], "a.md");
    const template = new File([], "a.srm");
    const choices = { ...NO_SAVE_CHOICES, rom, size: 512, splitPaks: true, swapWords: true, template };
    const retroarch = getSaveLayout("retroarch");
    expect(isMissingChoice(retroarch, choices)).toBe(true);
    expect(toConvertArgs(retroarch, { ...choices, system: "snes" })).toEqual({ format: "retroarch", system: "snes" });
    expect(toConvertArgs(retroarch, { ...choices, system: "n64" })).toEqual({
      format: "retroarch",
      swap_words: true,
      system: "n64",
      template,
    });
    expect(toConvertArgs(retroarch, { ...choices, system: "genesis" })).toEqual({
      format: "retroarch",
      rom,
      system: "genesis",
    });
    expect(toConvertArgs(getSaveLayout("gci"), choices)).toEqual({ format: "gci" });
  });

  it("suggests the likeliest layout from the names", () => {
    const suggest = (...names: string[]) => suggestSaveLayout(names.map((name) => new File([], name)));
    expect(suggest("a.eep")).toBe("n64-srm");
    expect(suggest("a.max")).toBe("ps2");
    expect(suggest("a.ps2")).toBe("psu");
    expect(suggest("a.raw")).toBe("gci");
    expect(suggest("a.dsv")).toBe("raw");
  });
});
