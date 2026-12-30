import { describe, expect, it } from "vitest";
import {
  classifyDropEntry,
  countDropEntries,
  isEmulatorSaveExportName,
  isSaveFileName,
  isWrongPageDrop,
  isUsableDropFile,
  planDropDestinations,
  planConversionDestination,
  planDropRedirect,
  planFileClaim,
  planRoutedDrop,
  readDropEntries,
} from "../../src/public/react/drop-destination.ts";
import { planRomChoices } from "../../src/public/react/drop-choices.ts";
import {
  ARCHIVE_FILE_EXTENSIONS,
  PATCH_FILE_EXTENSION_VARIANTS,
  ROM_FILE_EXTENSIONS,
} from "../../src/public/react/file-classification.ts";
import {
  IDENTIFY_SUPPORTED_FILES,
  PLAYLIST_DISC_EXTENSIONS,
  PPF_UNDO_SUPPORTED_FILES,
  SAVE_EDITOR_EXTENSIONS,
  TEST_COMPANION_EXTENSIONS,
  TEST_SUPPORTED_FILES,
} from "../../src/public/react/page-supported-files.ts";
import { TRIM_SUPPORTED_FILES } from "../../src/public/react/trim-supported-files.ts";
import { ROM_WEAVER_TRIM_INPUT_EXTENSIONS } from "../../src/wasm/generated/rom-weaver-format-metadata.ts";
import { readConvertMode } from "../../src/webapp/convert-mode.ts";
import { GUIDE_CONVERSIONS, guideFilesFor } from "../../src/webapp/guide-conversion.ts";

const counts = (...names: string[]) => countDropEntries(names.map((name) => ({ name })));
const plan = (...names: string[]) => planDropDestinations(counts(...names));

describe("classifyDropEntry", () => {
  it("reads patches, weaves, saves, ROMs and unknown files by name", () => {
    expect(classifyDropEntry({ name: "translation.bps" })).toBe("patch");
    expect(classifyDropEntry({ name: "rom-weaver-weave.json" })).toBe("patch");
    expect(classifyDropEntry({ name: "game.sfc" })).toBe("rom");
    expect(classifyDropEntry({ name: "game.sav" })).toBe("save");
    expect(classifyDropEntry({ name: "game.ssm" })).toBe("save");
    expect(classifyDropEntry({ name: "game.brm" })).toBe("save");
    expect(classifyDropEntry({ name: "game.ngf" })).toBe("save");
    expect(classifyDropEntry({ name: "game.flash" })).toBe("save");
    expect(classifyDropEntry({ name: "readme.txt" })).toBe("unknown");
  });

  it("reads the save files that the player converts, and a DexDrive .n64 as a ROM", () => {
    for (const name of [
      "a.dsv",
      "a.duc",
      "a.sps",
      "a.xps",
      "a.gsv",
      "a.gme",
      "a.vmp",
      "a.mcs",
      "a.psv",
      "a.gci",
      "a.gcs",
    ]) {
      expect(classifyDropEntry({ name }), name).toBe("save");
    }
    expect(classifyDropEntry({ name: "a.n64" })).toBe("rom");
    expect(classifyDropEntry({ name: "a.psu" })).toBe("save");
    for (const name of ["a.a26", "a.wsc", "a.sgx", "a.32x"]) {
      expect(classifyDropEntry({ name }), name).toBe("rom");
    }
  });

  it("reads Dolphin's own card image as a save, and any other .raw as a disc track", () => {
    expect(classifyDropEntry({ name: "MemoryCardA.USA.raw" })).toBe("save");
    expect(isSaveFileName("Card/MemoryCardB.raw")).toBe(true);
    expect(isSaveFileName("track01.raw")).toBe(false);
  });

  it("counts an archive as a ROM unless its name or listing says patch", () => {
    expect(classifyDropEntry({ name: "game.zip" })).toBe("rom");
    expect(classifyDropEntry({ name: "hack.bps.zip" })).toBe("patch");
    expect(classifyDropEntry({ archiveBucket: "patch", name: "release.7z" })).toBe("patch");
  });
});

describe("isEmulatorSaveExportName", () => {
  it("matches the backups Saves & storage exports, compressed or not", () => {
    expect(isEmulatorSaveExportName("Zelda.rw-emulator-save.zip")).toBe(true);
    expect(isEmulatorSaveExportName("Zelda.RW-EMULATOR-SAVE.json")).toBe(true);
    expect(isEmulatorSaveExportName("Zelda.rw-emulator-save (1).zip")).toBe(true);
    expect(isEmulatorSaveExportName("Zelda.rw-emulator-save(12).json")).toBe(true);
    expect(isEmulatorSaveExportName("game.zip")).toBe(false);
    expect(isEmulatorSaveExportName("rom-weaver-weave.json")).toBe(false);
    expect(isEmulatorSaveExportName("rom-weaver-all-saves.zip")).toBe(true);
    expect(isEmulatorSaveExportName("rom-weaver-all-saves (1).zip")).toBe(true);
    expect(isEmulatorSaveExportName("rom-weaver-emulator-settings.rw-emulator-settings.json")).toBe(true);
    expect(isEmulatorSaveExportName("rom-weaver-emulator-settings.rw-emulator-settings (2).json")).toBe(true);
    expect(isEmulatorSaveExportName("rom-weaver-all-saves.json")).toBe(false);
    expect(isEmulatorSaveExportName("rom-weaver-emulator-settings.zip")).toBe(false);
  });
});

describe("save backups", () => {
  it("classify as backups, which count toward no workflow", () => {
    expect(classifyDropEntry({ name: "Zelda.rw-emulator-save.zip" })).toBe("backup");
    expect(classifyDropEntry({ name: "rom-weaver-all-saves.zip" })).toBe("backup");
    expect(classifyDropEntry({ name: "rom-weaver-emulator-settings.rw-emulator-settings.json" })).toBe("backup");
    expect(counts("Zelda.rw-emulator-save.zip", "game.nes")).toMatchObject({ backups: 1, roms: 1, unknown: 0 });
    expect(counts("rom-weaver-all-saves (1).zip")).toMatchObject({ backups: 1, roms: 0, unknown: 0 });
    expect(plan("Zelda.rw-emulator-save.json")).toEqual({ destinations: [], mixed: false });
    expect(plan("rom-weaver-all-saves.zip")).toEqual({ destinations: [], mixed: false });
    expect(plan("rom-weaver-emulator-settings.rw-emulator-settings.json")).toEqual({
      destinations: [],
      mixed: false,
    });
  });
});

describe("countDropEntries", () => {
  it("folds cue/gdi track files into their sheet", () => {
    expect(counts("game.cue", "game (Track 1).bin", "game (Track 2).bin").roms).toBe(1);
    expect(counts("a.bin", "b.bin").roms).toBe(2);
  });
});

describe("planDropDestinations", () => {
  it("offers Apply or Weave for a weave alongside its source files", () => {
    expect(plan("rom-weaver-weave.json", "game.sfc", "fix.ips")).toEqual({
      destinations: ["patcher", "weave"],
      mixed: false,
    });
  });

  it("sends patches alone, or one ROM with patches, to Apply", () => {
    expect(plan("translation.bps")).toEqual({ destinations: ["patcher"], mixed: false });
    expect(plan("game.sfc", "translation.bps", "fix.ips")).toEqual({ destinations: ["patcher"], mixed: false });
  });

  it("asks Apply or Test for one ROM", () => {
    expect(plan("game.sfc")).toEqual({ destinations: ["patcher", "test"], mixed: false });
  });

  it("sends a ROM with its save to Test", () => {
    expect(plan("Pokemon Red.gb", "Pokemon Red.sav")).toEqual({ destinations: ["test"], mixed: false });
  });

  it("sends every save it offers to convert to the Saves side of Convert", () => {
    const names = [
      "a.sav",
      "a.srm",
      "a.mcr",
      "a.dsv",
      "a.sps",
      "a.gsv",
      "a.vmp",
      "a.psv",
      "a.gci",
      "MemoryCardA.USA.raw",
    ];
    for (const name of names) {
      expect(plan(name).destinations, name).toContain("convert");
      expect(readConvertMode([new File([], name)]), name).toBe("saves");
    }
  });

  it("asks whether to edit, convert, or play a save alone, and sends saves with patches to Apply", () => {
    expect(plan("Pokemon Red.sav")).toEqual({ destinations: ["save-editor", "convert", "test"], mixed: false });
    expect(plan("Pokemon Red.sav", "fix.ips")).toEqual({ destinations: ["patcher"], mixed: false });
  });

  it("sends two ROMs to Create and a disc to Apply or Test", () => {
    expect(plan("original.sfc", "my-hack.sfc")).toEqual({ destinations: ["creator"], mixed: false });
    expect(plan("game.cue", "game (Track 1).bin").destinations).toEqual(["patcher", "test"]);
  });

  it("offers a playlist for the numbered discs of one game", () => {
    expect(plan("Moon (Disc 1).chd", "Moon (Disc 2).chd").destinations).toEqual(["playlist", "creator"]);
    // Each disc is a sheet with its tracks, which stay folded into it.
    expect(
      plan("Moon (Disc 1).cue", "Moon (Disc 1).bin", "Moon (Disc 2).cue", "Moon (Disc 2).bin").destinations,
    ).toEqual(["playlist", "creator"]);
    expect(plan("Moon (Disc 1).chd", "Sun (Disc 2).chd").destinations).toEqual(["creator"]);
    expect(plan("Moon (Disc 1).chd", "Moon (Disc 1) (Edited).chd").destinations).toEqual(["creator"]);
  });

  it("asks Create or Apply, flagged mixed, for several ROMs with patches", () => {
    expect(plan("original.sfc", "my-hack.sfc", "fix.ips")).toEqual({
      destinations: ["creator", "patcher"],
      mixed: true,
    });
  });

  it("does nothing for an empty drop", () => {
    expect(plan()).toEqual({ destinations: [], mixed: false });
  });
});

describe("planDropRedirect", () => {
  it("offers Apply before Test when patches arrive on Test", () => {
    expect(planDropRedirect("test", counts("game.sfc", "translation.bps"))).toEqual({
      reason: "applyBeforeTest",
      to: "patcher",
    });
    expect(planDropRedirect("test", counts("game.gb", "game.sav"))).toBeNull();
  });

  it("keeps patches on Create and offers Apply for patches on Trim", () => {
    expect(planDropRedirect("creator", counts("game.sfc", "hack.ips"))).toBeNull();
    expect(planDropRedirect("trim", counts("hack.ips"))?.to).toBe("patcher");
    expect(planDropRedirect("creator", counts("a.sfc", "b.sfc", "hack.ips"))).toBeNull();
  });

  it("offers Create for two ROMs on Apply, ignoring saves and unknown files", () => {
    expect(planDropRedirect("patcher", counts("a.sfc", "b.sfc"))?.to).toBe("creator");
    expect(planDropRedirect("patcher", counts("a.sfc", "a.sav", "notes.txt"))).toBeNull();
  });

  it("does not offer Create on Apply for an archive it has not listed", () => {
    expect(planDropRedirect("patcher", counts("game.sfc", "SMB3 Hack v1.0.zip"))).toBeNull();
  });

  it("never redirects from workflows that take any file", () => {
    expect(planDropRedirect("identify", counts("game.sfc", "hack.ips"))).toBeNull();
    expect(planDropRedirect("home", counts("game.sfc", "hack.ips"))).toBeNull();
  });
});

describe("isWrongPageDrop", () => {
  const wrong = (view: string, ...names: string[]) =>
    isWrongPageDrop(
      view,
      names.map((name) => ({ name })),
    );

  it.each([
    ["extract", "game.gba"],
    ["extract", "hack.ips"],
    ["identify", "hack.bps"],
    ["identify", "game.sav"],
    ["patcher", "game.sav"],
    ["weave", "game.srm"],
    ["playlist", "game.sfc"],
    ["ppf-undo", "hack.ips"],
    ["save-editor", "game.gba"],
    ["save-editor", "hack.ips"],
    ["test", "game.wbfs"],
    ["trim", "game.sfc"],
    ["trim", "game.rvz"],
  ])("asks on %s for %s", (view, name) => {
    expect(wrong(view, name)).toBe(true);
  });

  it.each([
    ["checksum", "hack.ips"],
    ["compress", "game.sav"],
    ["convert", "hack.ips"],
    ["creator", "game.sav"],
    ["extract", "game.iso"],
    ["extract", "game.zip"],
    ["extract", "game.cia"],
    ["home", "game.sav"],
    ["identify", "game.sfc"],
    ["patcher", "game.sfc"],
    ["patcher", "notes.txt"],
    ["playlist", "Game (Disc 1).chd"],
    ["ppf-undo", "undo.ppf"],
    ["save-editor", "game.sav"],
    ["save-editor", "card.gcs"],
    ["save-editor", "card.n64"],
    ["save-editor", "vmu.bin"],
    ["test", "game.pce"],
    ["test", "game.sfc"],
    ["test", "game.sav"],
    ["test", "game.zip"],
    ["trim", "game.bin"],
    ["trim", "game.gba"],
    ["trim", "game.zcci"],
    ["trim", "game.zip"],
  ])("leaves %s alone with %s", (view, name) => {
    expect(wrong(view, name)).toBe(false);
  });

  it("asks only when the page can use none of the files", () => {
    expect(wrong("identify", "game.sfc", "hack.ips")).toBe(false);
    expect(wrong("identify", "hack.ips", "fix.bps")).toBe(true);
    expect(wrong("identify")).toBe(false);
  });

  it("judges a disc by its sheet, not by its tracks", () => {
    expect(wrong("extract", "game.cue", "game.bin")).toBe(true);
    expect(wrong("playlist", "game.cue", "game.bin")).toBe(false);
  });
});

describe("a cue sheet with tracks other than .bin", () => {
  it.each([
    ["game.cue", "game.img"],
    ["game.cue", "game.iso", "game.wav"],
    ["game.cue", "game.bin", "game.mp3"],
  ])("is one ROM: %s with %s", (...names) => {
    expect(plan(...names).destinations).toEqual(["patcher", "test"]);
    expect(
      planFileClaim(
        "patcher",
        names.map((name) => ({ name })),
      ),
    ).toBeNull();
  });
});

describe("an image that is not one of the sheet's tracks", () => {
  it.each([
    ["Game (Disc 1).cue", "Game (Disc 1).bin", "Game (Disc 2).iso"],
    ["hack.cue", "hack.bin", "original.iso"],
  ])("is a second ROM: %s with %s and %s", (...names) => {
    expect(countDropEntries(names.map((name) => ({ name }))).roms).toBe(2);
  });

  it("offers a disc set, or a patch on Apply", () => {
    expect(plan("Game (Disc 1).cue", "Game (Disc 1).bin", "Game (Disc 2).iso").destinations).toEqual([
      "playlist",
      "creator",
    ]);
    const entries = ["hack.cue", "hack.bin", "original.iso"].map((name) => ({ name }));
    expect(planFileClaim("patcher", entries)).toBe("redirect");
  });

  it.each([
    ["Game.cue", "Game (Track 02).wav"],
    ["Game.cue", "track02.mp3"],
    ["Game.cue", "Game.img"],
    ["Game.gdi", "track03.iso"],
    ["Game.cue", "game (Track 1).iso"],
  ])("still folds the track into one ROM: %s with %s", (...names) => {
    expect(countDropEntries(names.map((name) => ({ name }))).roms).toBe(1);
  });
});

describe("planFileClaim on the Save Editor", () => {
  const claim = (...names: string[]) =>
    planFileClaim(
      "save-editor",
      names.map((name) => ({ name })),
    );

  it("leaves a save the page opens, whatever its name reads as", () => {
    for (const name of ["vmu.bin", "save.dat", "card.n64"]) expect(claim(name), name).toBeNull();
  });

  it("routes a ROM that arrives with its save", () => {
    expect(claim("Sonic.bin", "Sonic.srm")).toBe("ask");
    expect(claim("Sonic.srm", "Sonic.bin")).toBe("ask");
    expect(claim("Mario.n64", "Mario.sra")).toBe("ask");
  });

  it("asks when any file is not a save", () => {
    expect(claim("game.sfc")).toBe("ask");
    expect(claim("game.sav", "game.gba")).toBe("ask");
    expect(claim("game.sav", "hack.ips")).toBe("ask");
  });
});

describe("each page's picker", () => {
  const extensionsOf = (groups: readonly { extensions: readonly string[] }[]) =>
    groups.flatMap((group) => [...group.extensions]);
  const refused = (view: string, extensions: readonly string[]) =>
    extensions.filter((extension) => isWrongPageDrop(view, [{ name: `game.${extension}` }]));

  it.each([
    ["identify", extensionsOf(IDENTIFY_SUPPORTED_FILES)],
    ["patcher", [...ROM_FILE_EXTENSIONS, ...PATCH_FILE_EXTENSION_VARIANTS, ...ARCHIVE_FILE_EXTENSIONS]],
    ["weave", [...ROM_FILE_EXTENSIONS, ...PATCH_FILE_EXTENSION_VARIANTS, ...ARCHIVE_FILE_EXTENSIONS]],
    ["playlist", PLAYLIST_DISC_EXTENSIONS],
    ["ppf-undo", extensionsOf(PPF_UNDO_SUPPORTED_FILES)],
    ["save-editor", SAVE_EDITOR_EXTENSIONS],
  ])("%s accepts every file it advertises", (view, extensions) => {
    expect(refused(view, extensions)).toEqual([]);
  });

  // The Test and Trim pickers list whole families, and some members can never work there.
  it("test refuses only the systems no bundled core plays", () => {
    expect(refused("test", [...extensionsOf(TEST_SUPPORTED_FILES), ...TEST_COMPANION_EXTENSIONS]).sort()).toEqual(
      "cia msx mx1 mx2 j64 jag col cv sv int wbfs nfs zcia".split(" ").sort(),
    );
  });

  it("trim refuses only the disc containers that hold no dump it takes", () => {
    expect(refused("trim", extensionsOf(TRIM_SUPPORTED_FILES)).sort()).toEqual(
      "pbp gcz wbfs wia tgc nfs rvz zcia z3dsx".split(" ").sort(),
    );
  });

  it.each(["hack.ips.zip", "translation.bps.7z"])("extract unpacks %s", (name) => {
    expect(isWrongPageDrop("extract", [{ name }])).toBe(false);
  });

  it("offers Trim for every extension the engine trims, except a bare ISO", () => {
    expect(refused("trim", ROM_WEAVER_TRIM_INPUT_EXTENSIONS)).toEqual([]);
    const offersTrim = (extension: string) =>
      planRomChoices([`game.${extension}`]).some((choice) => choice.view === "trim");
    expect(ROM_WEAVER_TRIM_INPUT_EXTENSIONS.filter((extension) => !offersTrim(extension))).toEqual(["iso"]);
  });
});

describe("readDropEntries", () => {
  it.each([
    ["release.zip", "rom-weaver-weave.json", ["game.sfc", "fix.ips"]],
    ["release.zip", "rom-weaver-bundle.json", ["fix.ips"]],
    ["fix.bps.zip", "./ROM-WEAVER-WEAVE.JSON", ["fix.bps"]],
  ])("offers Apply or Weave for %s containing %s", async (name, manifest, members) => {
    const entries = await readDropEntries([new File(["zip"], name)], async () => [manifest, ...members]);
    expect(planDropDestinations(countDropEntries(entries))).toEqual({
      destinations: ["patcher", "weave"],
      mixed: false,
    });
    expect(planDropRedirect("test", countDropEntries(entries))?.to).toBe("patcher");
  });

  it("does not treat a nested or compressed archive member as a root weave", async () => {
    const entries = await readDropEntries([new File(["zip"], "release.zip")], async () => [
      "examples/rom-weaver-weave.json",
      "rom-weaver-weave.json.gz",
      "game.sfc",
    ]);
    expect(planDropDestinations(countDropEntries(entries)).destinations).toEqual(["patcher", "test"]);
  });

  it("lists archives so a zipped patch routes to Apply with its ROM", async () => {
    const listed: string[] = [];
    const entries = await readDropEntries(
      [new File(["x"], "game.sfc"), new File(["x"], "SMB3 Hack v1.0.zip"), new File(["x"], "fix.bps.zip")],
      async (archive) => {
        listed.push(archive.name);
        return ["hack.ips", "readme.txt"];
      },
    );
    expect(listed).toEqual(["SMB3 Hack v1.0.zip", "fix.bps.zip"]);
    expect(planDropDestinations(countDropEntries(entries))).toEqual({ destinations: ["patcher"], mixed: false });
  });

  it("counts an archive as a ROM when its listing fails", async () => {
    const entries = await readDropEntries([new File(["x"], "a.sfc"), new File(["x"], "b.zip")], () =>
      Promise.reject(new Error("unreadable")),
    );
    expect(planDropDestinations(countDropEntries(entries)).destinations).toEqual(["creator"]);
  });

  it.each(["rom-weaver-all-saves.zip", "rom-weaver-all-saves (1).zip"])(
    "does not list the save backup archive %s",
    async (name) => {
      const listed: string[] = [];
      const entries = await readDropEntries([new File(["zip"], name)], async (archive) => {
        listed.push(archive.name);
        return ["a.rw-emulator-save.json"];
      });
      expect(listed).toEqual([]);
      expect(entries).toEqual([{ name }]);
      expect(countDropEntries(entries)).toMatchObject({ backups: 1, roms: 0, unknown: 0 });
    },
  );
});

const file = (name: string, content = "x") => new File([content], name);
const cue = (...tracks: string[]) =>
  file(
    "disc.cue",
    tracks.map((track) => `FILE "${track}" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00`).join("\n"),
  );

describe("planConversionDestination", () => {
  it.each([
    ["CHD", [file("game.chd")], "extract"],
    ["an RVZ", [file("a.RVZ")], "extract"],
    ["a single ISO", [file("game.iso")], "compress"],
    ["a cue with its track", [cue("Game (Track 1).bin"), file("game (track 1).BIN")], "compress"],
    ["a cue with two tracks", [cue("t1.bin", "t2.bin"), file("t1.bin"), file("t2.bin")], "compress"],
    ["a cue with a track from a subfolder name", [cue("tracks/t1.bin"), file("t1.bin")], "compress"],
  ] as const)("sends %s to %s", async (_label, files, expected) => {
    expect(await planConversionDestination(files)).toBe(expected);
  });

  it.each([
    ["nothing", []],
    ["a ROM", [file("game.sfc")]],
    ["two ISOs", [file("a.iso"), file("b.iso")]],
    ["two compressed discs, which Extract cannot open together", [file("a.chd"), file("b.rvz")]],
    ["a CHD with an ISO", [file("a.chd"), file("b.iso")]],
    ["a cue missing its track", [cue("t1.bin", "t2.bin"), file("t1.bin")]],
    ["a cue with an unrelated extra file", [cue("t1.bin"), file("t1.bin"), file("other.bin")]],
    ["a cue naming no files", [file("empty.cue", "REM nothing"), file("t1.bin")]],
    ["two cue sheets", [cue("t1.bin"), cue("t1.bin"), file("t1.bin")]],
    ["a lone track", [file("t1.bin")]],
  ])("does not convert %s", async (_label, files) => {
    expect(await planConversionDestination(files)).toBeNull();
  });
});

describe("planRoutedDrop", () => {
  it("opens the guide's tool without asking when the drop converts there", async () => {
    const routed = await planRoutedDrop([file("game.chd")], "extract");
    expect(routed.openView).toBe("extract");
  });

  it("keeps a drop that converts elsewhere as a question carrying the Convert choice", async () => {
    const routed = await planRoutedDrop([file("game.iso")], "extract");
    expect(routed).toMatchObject({ conversion: "compress", hasDestination: true, openView: null });
  });

  it("asks on the landing page for a disc that could also be patched or played", async () => {
    const routed = await planRoutedDrop([file("game.chd")]);
    expect(routed).toMatchObject({ conversion: "extract", openView: null });
  });

  it("opens a tool guide's tool for any file, and a conversion guide's only for the files it converts", async () => {
    const trim = guideFilesFor(GUIDE_CONVERSIONS["docs/trim-roms-browser"]);
    expect((await planRoutedDrop([file("game.nds")], "trim", trim)).openView).toBe("trim");
    expect((await planRoutedDrop([file("fix.ips")], "trim", trim)).openView).toBe("trim");
    expect((await planRoutedDrop([file("game.nds"), file("other.gba")], "trim", trim)).openView).not.toBe("trim");
    const identify = guideFilesFor(GUIDE_CONVERSIONS["docs/identify-roms-browser"]);
    expect((await planRoutedDrop([file("a.sfc"), file("notes.txt")], "identify", identify)).openView).toBe("identify");
    const extract = guideFilesFor(GUIDE_CONVERSIONS["docs/extract-files-browser"]);
    const nfsSet = [file("hif_000000.nfs"), file("hif_000001.nfs"), file("htk.bin")];
    expect((await planRoutedDrop(nfsSet, "extract", extract)).openView).toBe("extract");
    const z3ds = guideFilesFor(GUIDE_CONVERSIONS["docs/convert-to-z3ds"]);
    expect((await planRoutedDrop([file("game.3ds")], "compress", z3ds)).openView).toBe("compress");
    expect((await planRoutedDrop([file("game.sfc")], "compress", z3ds)).openView).not.toBe("compress");
    const ciaGuide = GUIDE_CONVERSIONS["docs/convert-cia-to-cci"];
    expect(ciaGuide?.destination).toBe("convert");
    expect((await planRoutedDrop([file("game.cia")], "convert", guideFilesFor(ciaGuide))).openView).toBe("convert");
    expect((await planRoutedDrop([file("game.cci")], "convert", guideFilesFor(ciaGuide))).openView).not.toBe("convert");
  });

  it("opens Extract for a PSP CSO named .ciso from the CSO guide", async () => {
    const csoGuide = GUIDE_CONVERSIONS["docs/convert-cso-to-iso"];
    expect(csoGuide?.destination).toBe("extract");
    expect((await planRoutedDrop([file("game.ciso")], "extract", guideFilesFor(csoGuide))).openView).toBe("extract");
  });

  it("keeps an ISO guide for Compress from taking a cue sheet", async () => {
    const rvz = guideFilesFor(GUIDE_CONVERSIONS["docs/convert-to-rvz"]);
    expect((await planRoutedDrop([file("game.iso")], "compress", rvz)).openView).toBe("compress");
    const cueDisc = [cue("t1.bin"), file("t1.bin")];
    expect(await planConversionDestination(cueDisc)).toBe("compress");
    expect((await planRoutedDrop(cueDisc, "compress", rvz)).openView).not.toBe("compress");
  });

  it("opens Compress for a lone .bin track dropped on the Compress guide only", async () => {
    expect((await planRoutedDrop([file("t1.bin")], "compress")).openView).toBe("compress");
    expect((await planRoutedDrop([file("t1.bin")])).openView).not.toBe("compress");
    expect((await planRoutedDrop([file("t1.bin")], "extract")).openView).not.toBe("compress");
    expect((await planRoutedDrop([file("T1.BIN"), file("t2.bin")], "compress")).openView).toBe("compress");
    expect((await planRoutedDrop([file("disc.cue")], "compress")).openView).toBe("compress");
    expect((await planRoutedDrop([file("t1.bin"), file("a.sfc")], "compress")).openView).not.toBe("compress");
  });

  it("still opens a lone ordinary ROM's only destination directly", async () => {
    const routed = await planRoutedDrop([file("a.sfc"), file("b.sfc"), file("c.sfc")]);
    expect(routed).toMatchObject({ conversion: null, openView: "creator" });
  });
});

describe("isUsableDropFile", () => {
  it("pre-checks only what the destination uses", () => {
    expect(isUsableDropFile("creator", "fix.ips")).toBe(true);
    expect(isUsableDropFile("creator", "game.sfc")).toBe(true);
    expect(isUsableDropFile("test", "game.sav")).toBe(true);
    expect(isUsableDropFile("patcher", "game.sav")).toBe(false);
    expect(isUsableDropFile("save-editor", "game.sav")).toBe(true);
    expect(isUsableDropFile("save-editor", "game.sfc")).toBe(false);
    expect(isUsableDropFile("convert", "game.chd")).toBe(true);
    expect(isUsableDropFile("convert", "game.sav")).toBe(true);
    expect(isUsableDropFile("convert", "fix.ips")).toBe(false);
  });
});
