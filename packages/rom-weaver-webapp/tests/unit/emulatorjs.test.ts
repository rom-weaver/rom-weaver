import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { documentNodes, parseDocument } from "../../scripts/html-document.mjs";
import {
  createEmulatorDocument,
  createEmulatorGameIdentity,
  SHIPPED_CORES,
} from "../../src/public/react/components/emulator-document.ts";
import { padSpec, padSystem } from "../../src/public/react/emulator-pad-layouts.ts";
import { NGP_FLASH_SCRIPT } from "../../src/public/react/components/emulator-ngp-flash.ts";
import { createEmulatorGameUrl, revokeEmulatorGameUrl } from "../../src/public/react/emulator-game-urls.ts";
import {
  coreReadsChd,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  getEmulatorAspectRatioIndex,
  getEmulatorJsAspectRatio,
  getEmulatorJsCore,
  getSaveFileCore,
  getSaveTargetCore,
  hasFdsDiskSignature,
  isDolphinDirectDiscName,
  isFdsGame,
  isWiiPlatform,
  mapLocaleToEmulatorJsLanguage,
  prefetchEmulatorAssets,
  resolveEmulatorAspectCss,
} from "../../src/public/react/components/emulatorjs.ts";
import { EMULATOR_DEFAULT_CONTROLS } from "../../src/storage/browser/emulator-settings-schema.ts";

const stubAlphaTools = (setting: string | undefined) => {
  vi.stubGlobal("document", { documentElement: { dataset: { alphaToolsEnabled: setting } } });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
};

describe("cores and the alpha tools setting", () => {
  it.each([
    [undefined, "3ds"],
    ["false", "3ds"],
    ["true", "3ds"],
  ])("alpha tools %s: the core for a 3DS game is %s", (setting, core) => {
    stubAlphaTools(setting);
    expect(getEmulatorJsCore("Nintendo 3DS")).toBe(core);
    expect(getEmulatorJsCore("3ds")).toBe(core);
    for (const ext of ["3ds", "3dsx", "cci", "cxi", "z3dsx", "zcci", "zcxi"])
      expect(getEmulatorJsCore(undefined, `game.${ext}`)).toBe(core);
    expect(getEmulatorJsCore("Nintendo DS", "game.nds")).toBe("nds");
  });

  it.each([
    [undefined, "tabstationtoo"],
    ["false", "tabstationtoo"],
    ["true", "tabstationtoo"],
  ])("alpha tools %s: the core for a PS2 disc and memory card is %s", (setting, core) => {
    stubAlphaTools(setting);
    expect(getEmulatorJsCore("Sony PlayStation 2", "game.iso")).toBe(core);
    expect(getSaveFileCore("card.ps2")).toBe(core);
    expect(getEmulatorJsCore("Sony PlayStation", "game.chd")).toBe("psx");
    expect(getSaveFileCore("card.mcr")).toBe("psx");
  });

  it.each([
    [undefined, "dolphin"],
    ["false", "dolphin"],
    ["true", "dolphin"],
  ])("alpha tools %s: the core for a Wii disc is %s", (setting, core) => {
    stubAlphaTools(setting);
    expect(getEmulatorJsCore("Nintendo Wii", "game.iso")).toBe(core);
    expect(getEmulatorJsCore("Nintendo Wii", "game.rvz")).toBe(core);
    expect(getEmulatorJsCore("Nintendo GameCube", "game.iso")).toBe("dolphin");
  });

  it("gives a Wii game its own save target, so it takes no GameCube card save", () => {
    expect(getSaveTargetCore("dolphin", "Nintendo Wii")).toBe("wii");
    expect(getSaveTargetCore("dolphin", "Nintendo GameCube")).toBe("dolphin");
    expect(getSaveTargetCore("dolphin", undefined)).toBe("dolphin");
  });
});

describe("getEmulatorJsCore", () => {
  it("maps save editor platform ids to playable cores", () => {
    expect(getEmulatorJsCore("game-boy")).toBe("gb");
    expect(getEmulatorJsCore("game-boy-color")).toBe("gb");
    expect(getEmulatorJsCore("gba")).toBe("gba");
    expect(getEmulatorJsCore("nds")).toBe("nds");
    expect(getEmulatorJsCore("snes")).toBe("snes");
  });
  it("gives an installable 3DS package no core, even when its platform names the 3DS", () => {
    stubAlphaTools("true");
    for (const ext of ["cia", "zcia", "CIA"]) {
      expect(getEmulatorJsCore(undefined, `game.${ext}`)).toBeUndefined();
      expect(getEmulatorJsCore("Nintendo 3DS", `game.${ext}`)).toBeUndefined();
    }
  });
  it("prefers the detected platform", () => {
    expect(getEmulatorJsCore("Nintendo Entertainment System", "game.sfc")).toBe("nes");
  });

  it("falls back to a supported filename", () => {
    expect(getEmulatorJsCore(undefined, "patched.sfc")).toBe("snes");
  });

  it("selects the self-hosted PSP core", () => {
    expect(getEmulatorJsCore("Sony Playstation Portable", "game.iso")).toBe("psp");
  });

  it("does not override a detected unsupported platform with the file extension", () => {
    expect(getEmulatorJsCore("Sega Dreamcast", "game.nes")).toBeUndefined();
  });

  it("routes a probed GameCube disc to the dolphin core, whatever its extension", () => {
    expect(getEmulatorJsCore("Nintendo GameCube", "game.iso")).toBe("dolphin");
    expect(getEmulatorJsCore("Nintendo GameCube", "game.rvz")).toBe("dolphin");
  });

  it("plays a probed Wii disc and never routes an unprobed .iso by extension", () => {
    expect(getEmulatorJsCore("Nintendo Wii", "game.iso")).toBe("dolphin");
    expect(isWiiPlatform("Nintendo Wii")).toBe(true);
    expect(isWiiPlatform("Nintendo GameCube")).toBe(false);
    expect(getEmulatorJsCore(undefined, "game.iso")).toBeUndefined();
    expect(getEmulatorJsCore(undefined, "game.rvz")).toBeUndefined();
  });

  it("returns undefined for unknown files", () => {
    expect(getEmulatorJsCore(undefined, "patched.bin")).toBeUndefined();
  });

  it("maps Neo Geo Pocket flash saves to the ngp core", () => {
    expect(getSaveFileCore("game.ngf")).toBe("ngp");
    expect(getSaveFileCore("game.flash")).toBe("ngp");
  });

  it.each([
    ["atari-2600", "atari2600"],
    ["atari2600", "atari2600"],
    ["Atari 2600", "atari2600"],
    ["neo-geo-pocket", "ngp"],
    ["neo-geo-pocket-color", "ngp"],
    ["ngp", "ngp"],
    ["Neo Geo Pocket", "ngp"],
    ["SNK - Neo Geo Pocket Color", "ngp"],
    ["pc-engine", "pce"],
    ["pce", "pce"],
    ["NEC - PC Engine - TurboGrafx 16", "pce"],
    ["NEC - PC Engine SuperGrafx", "pce"],
    ["sega-32x", "sega32x"],
    ["sega32x", "sega32x"],
    ["Sega 32X", "sega32x"],
    ["vb", "vb"],
    ["virtual-boy", "vb"],
    ["Nintendo Virtual Boy", "vb"],
    ["wonderswan", "ws"],
    ["wonderswan-color", "ws"],
    ["Bandai - WonderSwan Color", "ws"],
    ["ws", "ws"],
  ])("maps the %s platform to %s", (platform, core) => {
    expect(getEmulatorJsCore(platform)).toBe(core);
  });

  it.each(
    Object.entries({
      "32x": "sega32x",
      a26: "atari2600",
      ngc: "ngp",
      ngp: "ngp",
      ngpc: "ngp",
      npc: "ngp",
      pc2: "ws",
      pce: "pce",
      sgx: "pce",
      tg16: "pce",
      vb: "vb",
      vboy: "vb",
      ws: "ws",
      wsc: "ws",
    }),
  )("maps the .%s extension to %s", (extension, core) => {
    expect(getEmulatorJsCore(undefined, `game.${extension}`)).toBe(core);
  });

  it("sends a .32x ROM classified as Mega Drive to the 32X core", () => {
    expect(getEmulatorJsCore("Sega Mega Drive _ Genesis", "game.32x")).toBe("sega32x");
    expect(getEmulatorJsCore("Sega Mega Drive _ Genesis", "game.md")).toBe("segaMD");
  });
});

describe("getEmulatorJsAspectRatio", () => {
  it("gives handhelds their own shape", () => {
    expect(getEmulatorJsAspectRatio("gba")).toBe("3 / 2");
    expect(getEmulatorJsAspectRatio("gb")).toBe("10 / 9");
    expect(getEmulatorJsAspectRatio("ngp")).toBe("20 / 19");
    expect(getEmulatorJsAspectRatio("psp")).toBe("30 / 17");
    expect(getEmulatorJsAspectRatio("vb")).toBe("12 / 7");
    expect(getEmulatorJsAspectRatio("ws")).toBe("14 / 9");
  });

  it("keeps the stacked DS screens portrait", () => {
    expect(getEmulatorJsAspectRatio("nds")).toBe("2 / 3");
  });

  it("stacks the 3DS screens portrait", () => {
    expect(getEmulatorJsAspectRatio("3ds")).toBe("5 / 6");
  });

  it("falls back to 4:3 for consoles and unknown cores", () => {
    expect(getEmulatorJsAspectRatio("atari2600")).toBe("4 / 3");
    expect(getEmulatorJsAspectRatio("nes")).toBe("4 / 3");
    expect(getEmulatorJsAspectRatio("pce")).toBe("4 / 3");
    expect(getEmulatorJsAspectRatio("sega32x")).toBe("4 / 3");
    expect(getEmulatorJsAspectRatio(undefined)).toBe("4 / 3");
  });

  it("covers every core the app can select", () => {
    const cores = [
      "3ds",
      "atari2600",
      "atari7800",
      "gb",
      "gba",
      "lynx",
      "n64",
      "nds",
      "nes",
      "ngp",
      "pce",
      "psp",
      "psx",
      "sega32x",
      "vb",
      "ws",
    ];
    for (const core of cores) expect(getEmulatorJsAspectRatio(core)).toMatch(/^\d+ \/ \d+$/);
  });
});

/** The libretro core EmulatorJS 4.2.3 picks first for each system the app can select. */
const EMULATORJS_SYSTEM_CORES: Readonly<Record<string, string>> = {
  "3ds": "azahar",
  atari2600: "stella2014",
  atari7800: "prosystem",
  dolphin: "dolphin",
  gb: "gambatte",
  gba: "mgba",
  lynx: "handy",
  n64: "mupen64plus_next",
  nds: "melonds",
  nes: "fceumm",
  ngp: "mednafen_ngp",
  pce: "mednafen_pce",
  psp: "ppsspp",
  psx: "pcsx_rearmed",
  sega32x: "picodrive",
  segaGG: "genesis_plus_gx",
  segaMD: "genesis_plus_gx",
  segaMS: "smsplus",
  segaSaturn: "yabause",
  snes: "snes9x",
  vb: "beetle_vb",
  ws: "mednafen_wswan",
};

const vendoredEmulatorFiles = Object.keys(
  JSON.parse(readFileSync(fileURLToPath(new URL("../../vendor/emulatorjs.lock.json", import.meta.url)), "utf8")).files,
);

const readEmulatorConfig = (system: string) => {
  const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", system);
  const script = document.split("<script>").find((part) => part.includes("EJS_gameID"));
  const window: Record<string, unknown> = {};
  window.parent = window;
  const context: Record<string, unknown> = { navigator: { maxTouchPoints: 0 }, window };
  runInNewContext(script?.split("</script>")[0] ?? "", context);
  return context as { EJS_threads: boolean; EJS_defaultOptions: Record<string, string> };
};

const pageScripts = (page: string): string[] =>
  [...documentNodes(parseDocument(page))]
    .filter((node) => node.tagName === "script" && node.sourceCodeLocation?.startTag)
    .map((node) => {
      const location = node.sourceCodeLocation;
      return page.slice(location.startTag.endOffset, location.endTag?.startOffset ?? location.endOffset);
    });

/** Runs the page's player wrapper against a stand-in player module, as the loader imports it. */
const loadWrappedPlayer = async (cores: Record<string, string[]> = {}) => {
  const player = `export default class {
    constructor() { this.initControlVars(); }
    initControlVars() {
      this.defaultControllers = { 0: { 0: { value: "x", value2: "BUTTON_2" } } };
      return "init";
    }
    getCores() { return ${JSON.stringify(cores)}; }
    preGetSetting(name) { return { fps: "show" }[name]; }
  }`;
  const page = createEmulatorDocument(
    `data:text/javascript,${encodeURIComponent(player)}//`,
    "blob:game",
    "game",
    "nes",
  );
  const script = pageScripts(page).find((body) => body.includes("EJS_paths"));
  const blobs: Blob[] = [];
  const window: { EJS_paths?: Record<string, string> } = {};
  class PageUrl extends URL {
    static override createObjectURL(blob: Blob) {
      blobs.push(blob);
      return "blob:wrapper";
    }
  }
  runInNewContext(script ?? "", { Blob, URL: PageUrl, document: { baseURI: "http://localhost/" }, window });
  expect(window.EJS_paths).toEqual({ "emulator.min.js": "blob:wrapper" });
  const wrapper = (await blobs[0]?.text()) ?? "";
  const { default: Player } = await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(wrapper)}`);
  return new Player() as {
    __romWeaverBuiltinControls?: Record<string, unknown>;
    defaultControllers: Record<string, Record<string, unknown>>;
    getCores: () => Record<string, string[]>;
    initControlVars: () => string;
    preGetSetting: (name: string) => string | undefined;
  };
};

describe("EmulatorJS core choice", () => {
  it("lists exactly the cores the lock ships", () => {
    const locked = vendoredEmulatorFiles.flatMap(
      (path) => /^cores\/(.+?)(?:-thread)?-wasm\.data$/.exec(path)?.[1] ?? [],
    );

    expect([...SHIPPED_CORES].sort()).toEqual(locked.sort());
  });

  it("offers only shipped cores", async () => {
    const player = await loadWrappedPlayer({
      n64: ["mupen64plus_next", "parallel_n64"],
      nds: ["melonds", "desmume", "desmume2015"],
      nes: ["fceumm", "nestopia"],
      psx: ["pcsx_rearmed", "mednafen_psx_hw"],
      sega32x: ["picodrive", "mednafen_vb"],
      segaMD: ["genesis_plus_gx", "picodrive"],
      segaMS: ["smsplus", "genesis_plus_gx", "picodrive"],
      vb: ["beetle_vb", "mednafen_vb"],
      ws: ["mednafen_wswan", "beetle_wswan"],
    });

    expect(player.getCores()).toEqual({
      n64: ["mupen64plus_next"],
      nds: ["melonds"],
      nes: ["fceumm"],
      psx: ["pcsx_rearmed"],
      sega32x: ["picodrive"],
      segaMD: ["genesis_plus_gx", "picodrive"],
      segaMS: ["smsplus", "genesis_plus_gx", "picodrive"],
      vb: ["beetle_vb"],
      ws: ["mednafen_wswan"],
    });
  });

  it("asks for the WebGL 2 core when saved settings hold no WebGL 2 choice", async () => {
    const player = await loadWrappedPlayer();

    expect(player.preGetSetting("webgl2Enabled")).toBe("enabled");
    expect(player.preGetSetting("fps")).toBe("show");
  });

  it("snapshots the untouched built-in controllers before user defaults merge", async () => {
    const player = await loadWrappedPlayer();
    player.defaultControllers = { 0: { 0: { value: "changed", value2: "BUTTON_1" } } };

    expect(player.__romWeaverBuiltinControls).toEqual({ 0: { 0: { value: "x", value2: "BUTTON_2" } } });
    const playerControls = player.defaultControllers[0];
    if (!playerControls) throw new Error("Expected player 0 default controls");
    playerControls[0] = { value: "mutated", value2: "BUTTON_3" };
    expect(player.__romWeaverBuiltinControls).toEqual({ 0: { 0: { value: "x", value2: "BUTTON_2" } } });
  });
});

describe("emulator runtime helpers", () => {
  it("maps only the shipped locales to EmulatorJS's localization files", () => {
    expect(mapLocaleToEmulatorJsLanguage("pt-br")).toBe("pt");
    expect(mapLocaleToEmulatorJsLanguage("de")).toBe("de");
    expect(mapLocaleToEmulatorJsLanguage("es")).toBe("es");
    expect(mapLocaleToEmulatorJsLanguage("en")).toBe("en");
    expect(mapLocaleToEmulatorJsLanguage("fr")).toBe("fr");
    expect(mapLocaleToEmulatorJsLanguage("id")).toBe("en");
  });

  it("resolves windowed aspect ratios and RetroArch indices", () => {
    expect(resolveEmulatorAspectCss("nes", "auto")).toEqual({ aspectRatio: "4 / 3", stretch: false });
    expect(resolveEmulatorAspectCss("nds", "1:1")).toEqual({ aspectRatio: "2 / 3", stretch: false });
    expect(resolveEmulatorAspectCss("nes", "4:3")).toEqual({ aspectRatio: "4 / 3", stretch: false });
    expect(resolveEmulatorAspectCss("nes", "16:9")).toEqual({ aspectRatio: "16 / 9", stretch: false });
    expect(resolveEmulatorAspectCss("nes", "stretch")).toEqual({ aspectRatio: "auto", stretch: true });
    expect(getEmulatorAspectRatioIndex("auto")).toBeUndefined();
    expect(getEmulatorAspectRatioIndex("4:3")).toBe(0);
    expect(getEmulatorAspectRatioIndex("16:9")).toBe(1);
    expect(getEmulatorAspectRatioIndex("1:1")).toBe(21);
    expect(getEmulatorAspectRatioIndex("stretch")).toBe(24);
  });
});

describe("emulatorBiosUrl", () => {
  it("starts an FDS game with the bundled FDS BIOS on any core", () => {
    expect(emulatorBiosUrl("nes", true)).toMatch(/\/emulatorjs\/bios\/disksys\.rom$/);
  });

  it("starts Saturn with its bundled BIOS", () => {
    expect(emulatorBiosUrl("segaSaturn", false)).toMatch(/\/emulatorjs\/bios\/saturn_bios\.bin$/);
  });

  it("starts PS2 with its bundled BIOS, a file the lock pins", () => {
    const path = "cores/tabstationtoo-bios.bin";
    const { files } = JSON.parse(readFileSync("vendor/emulatorjs.lock.json", "utf8"));
    expect(files[path]).toMatch(/^[0-9a-f]{64}$/);
    expect(emulatorBiosUrl("tabstationtoo", false)).toMatch(new RegExp(`/emulatorjs/data/${path}$`));
  });

  it("gives other cores no BIOS", () => {
    expect(emulatorBiosUrl("nes", false)).toBeUndefined();
  });
});

describe("prefetchEmulatorAssets", () => {
  it("asks for a core under the URL that EmulatorJS uses", async () => {
    const fetched = vi.fn(async (_url: string) => ({
      json: async () => ({ buildStart: "2026-07-25T16:39:55+00:00" }),
    }));
    vi.stubGlobal("fetch", fetched);
    vi.stubGlobal("document", { baseURI: "https://app.test/" });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    prefetchEmulatorAssets("nes");

    await vi.waitFor(() =>
      expect(fetched.mock.calls.map(([url]) => url)).toContain(
        "https://app.test/emulatorjs/data/cores/fceumm-thread-wasm.data?v=2026-07-25T16%3A39%3A55%2B00%3A00",
      ),
    );
  });
});

describe("dolphin support", () => {
  it.each(["a.rvz", "A.WIA", "a.gcz", "a.ciso", "a.iso", "A.GCM"])("passes %s to the core unextracted", (name) => {
    expect(isDolphinDirectDiscName(name)).toBe(true);
  });

  it.each(["a.rvz.zip", "a.chd", "a.bin", "a.iso.7z"])("does not treat %s as a dolphin disc", (name) => {
    expect(isDolphinDirectDiscName(name)).toBe(false);
  });

  it.each(["a.dol", "a.rvz", "a.gcz"])("keeps the %s extension in the dolphin game name", (name) => {
    const checksum = "a".repeat(40);
    const { gameName } = createEmulatorGameIdentity({ checksum, core: "dolphin", fileName: name });
    expect(gameName).toBe(`${checksum}.${name.split(".")[1]}`);
  });

  it("points the system zip at the bare self-hosted URL", () => {
    expect(emulatorSystemZipUrl("dolphin")).toMatch(/\/emulatorjs\/data\/dolphin\/dolphin-sys\.zip$/);
    expect(emulatorSystemZipUrl("nes")).toBeUndefined();
  });

  it("mounts the system zip in the core's system folder and turns the EmulatorJS cache off", () => {
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "dolphin", {
      systemZipUrl: "https://rom-weaver.test/sys.zip",
    });
    expect(html).toContain(
      'EJS_externalFiles = { "/home/web_user/retroarch/system/": "https://rom-weaver.test/sys.zip" };',
    );
    expect(html).toContain("EJS_cacheConfig = { enabled: false }");
    const other = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "nes");
    expect(other).toContain("EJS_cacheConfig = { enabled: false }");
    expect(other).not.toContain("EJS_externalFiles");
  });

  it("gives a Wii disc Wii Remote controls and no GameCube card", () => {
    // The labels of everything on a disc's pad.
    const padLabels = (wii: boolean) => {
      const { left, right, shoulders, middle } = padSpec(padSystem("dolphin", wii));
      return [...shoulders.left, ...shoulders.right, ...middle, ...left.controls, ...right.controls].flatMap((item) =>
        "text" in item ? [item.text] : [],
      );
    };
    const gameCube = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "dolphin");
    expect(padLabels(false)).toEqual(expect.arrayContaining(["A", "B", "X", "Y", "L", "R", "Z", "C", "Stick"]));
    expect(gameCube).toContain("Could not put the save on the GameCube card");
    const wii = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "dolphin", { wii: true });
    expect(padLabels(true)).toEqual(expect.arrayContaining(["A", "B", "1", "2", "Home", "Shake", "Tilt"]));
    expect(wii).toContain('13: "SHAKE", 15: "HOME"');
    expect(padLabels(true)).not.toContain("C");
    expect(wii).not.toContain("Could not put the save on the GameCube card");
  });

  it("runs threaded and sets no dolphin-specific default option", () => {
    const config = readEmulatorConfig("dolphin");
    expect(config.EJS_threads).toBe(true);
    expect(config.EJS_defaultOptions).toEqual({
      ejs_threads: "enabled",
      "save-state-location": "browser",
      webgl2Enabled: "enabled",
    });
  });
});

describe("createEmulatorDocument", () => {
  it("hands the core a BIOS only when asked", () => {
    const biosUrl = "https://rom-weaver.test/emulatorjs/bios/disksys.rom";
    expect(createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "nes", { biosUrl })).toContain(
      `EJS_biosUrl = ${JSON.stringify(biosUrl)};`,
    );
    expect(createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "nes")).not.toContain("EJS_biosUrl");
  });

  it("runs Saturn on the single-threaded yabause build", () => {
    const config = readEmulatorConfig("segaSaturn");

    expect(config.EJS_threads).toBe(false);
    expect(config.EJS_defaultOptions.ejs_threads).toBe("disabled");
  });

  it("leaves PlayStation CD turbo off, because it breaks games that depend on CD timing", () => {
    expect(readEmulatorConfig("psx").EJS_defaultOptions).not.toHaveProperty("pcsx_rearmed_cd_turbo");
  });

  it("defaults Saturn to the 4 MB RAM expansion cartridge", () => {
    const config = readEmulatorConfig("segaSaturn");

    expect(config.EJS_defaultOptions.yabause_addon_cartridge).toBe("4M_ram");
  });

  it.each(Object.keys(EMULATORJS_SYSTEM_CORES).filter((system) => system !== "segaSaturn"))(
    "leaves the Saturn cartridge option unset for %s",
    (system) => {
      expect(readEmulatorConfig(system).EJS_defaultOptions).not.toHaveProperty("yabause_addon_cartridge");
    },
  );

  it.each(Object.entries(EMULATORJS_SYSTEM_CORES))("requests a vendored WebGL 2 build for %s", (system, core) => {
    const config = readEmulatorConfig(system);
    const threads = config.EJS_defaultOptions.ejs_threads === "enabled";

    expect(config.EJS_threads).toBe(threads);
    expect(config.EJS_defaultOptions.webgl2Enabled).toBe("enabled");
    expect(vendoredEmulatorFiles).toContain(`cores/${core}${threads ? "-thread" : ""}-wasm.data`);
  });

  it("sends CHD saves and load requests under the canonical checksum", () => {
    const checksum = "a".repeat(40);
    const document = createEmulatorDocument("/data/", "blob:game", `${checksum}.chd`, "psx", { saveId: checksum });
    expect(document).toContain(`EJS_gameName = "${checksum}.chd"`);
    const source = document.indexOf('const source = "rom-weaver-emulator"');
    const script = document.slice(document.lastIndexOf("(() => {", source), document.indexOf("})();", source) + 5);
    const messages: unknown[] = [];
    let onMessage: ((event: unknown) => void) | undefined;
    const parent = { postMessage: (message: unknown) => messages.push(message) };
    const window = {
      EJS_emulator: {},
      parent,
      addEventListener: (_kind: string, listener: typeof onMessage) => {
        onMessage = listener;
      },
    };
    const handlers = runInNewContext(`${script}; [EJS_onSaveSave, EJS_onLoadSave];`, {
      window,
      Uint8Array,
      ArrayBuffer,
    }) as [(payload: unknown) => void, () => void];
    // The page has no stored save, so the player may send its own.
    onMessage?.({ data: { gameId: checksum, kind: "load-sram", source: "rom-weaver-emulator" }, source: parent });
    handlers[0]({ save: new Uint8Array([1, 2]) });
    handlers[1]();
    expect(messages).toEqual([
      {
        source: "rom-weaver-emulator",
        kind: "save-sram",
        gameId: checksum,
        gameName: checksum,
        gameLabel: `${checksum}.chd`,
        data: new Uint8Array([1, 2]),
      },
      { source: "rom-weaver-emulator", kind: "request-load-sram", gameId: checksum, gameName: checksum, history: true },
    ]);
  });

  it("keeps an ISO's saves under the bare checksum written before the name kept its extension", () => {
    const checksum = "b".repeat(40);
    const identity = createEmulatorGameIdentity({ checksum, fileName: "Game.iso" });
    const document = createEmulatorDocument("/data/", "blob:game", identity.gameName, "segaSaturn", {
      gameId: identity.gameId,
      saveId: identity.saveId,
    });
    expect(document).toContain(`EJS_gameName = "${checksum}.iso"`);
    expect(document).toContain(`const gameId = "${checksum}"`);
    expect(document).toContain(`EJS_gameID = ${identity.gameId}`);
  });

  it("leaves legacy localStorage migration to the app's settings store", () => {
    const document = createEmulatorDocument("/data/", "blob:game", "game.iso", "segaSaturn");

    expect(document).toContain("EJS_disableLocalStorage = true");
    expect(document).not.toContain("const bare =");
    expect(document).not.toContain("const hidden = [");
  });

  it("passes resolved options, controls, theme, locale and aspect ratio into the player", () => {
    const document = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", {
      aspectRatio: "16:9",
      backgroundColor: "#ece9e1",
      backgroundInk: "#1a1d22",
      cheats: [{ checked: true, code: "AAAA", desc: "Lives" }],
      color: "#747bfa",
      colorInk: "#0b1030",
      controlScheme: "nes",
      defaultControls: { 0: { 0: { gamepad: "BUTTON_1", keyCode: 65 } } },
      defaultOptions: {
        "ff-ratio": "2.0",
        ejs_threads: "disabled",
        fps: "show",
        webgl2Enabled: "disabled",
        yabause_addon_cartridge: "none",
      },
      language: "pt-br",
      muted: true,
      volume: 0.25,
    });

    expect(document).toContain('<html lang="pt">');
    expect(document).toContain('EJS_language = "pt"');
    expect(document).toContain('EJS_color = "#747bfa"');
    expect(document).toContain('EJS_backgroundColor = "#ece9e1"');
    expect(document).toContain('EJS_controlScheme = "nes"');
    expect(document).toContain("EJS_volume = 0.25");
    expect(document).toContain("EJS_retroarchOpts = { aspect_ratio_index: 1 }");
    expect(document).toContain('EJS_defaultControls = {"0":{"0":{"value":65,"value2":"BUTTON_1"}}}');
    expect(document).toContain(
      '"save-state-location":"browser","ff-ratio":"2.0","fps":"show","yabause_addon_cartridge":"none"',
    );
    expect(document).toContain('"webgl2Enabled":"enabled","ejs_threads":"enabled"');
    expect(document).toContain("#game .ejs_start_button{color:#0b1030!important}");
    expect(document).toContain("#game,#game .ejs_loading_text{color:#1a1d22}");
    expect(document).toContain("rgba(var(--ejs-primary-color), 1)");
    expect(document).not.toContain("EJS_disableAutoLang");
  });

  it("omits RetroArch aspect options for PS2 and automatic aspect ratios", () => {
    expect(
      createEmulatorDocument("/data/", "blob:game", "game.iso", "tabstationtoo", { aspectRatio: "16:9" }),
    ).not.toContain("EJS_retroarchOpts");
    expect(createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", { aspectRatio: "auto" })).not.toContain(
      "EJS_retroarchOpts",
    );
  });

  it("keeps the headless boot check isolated from every user setting", () => {
    const document = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", {
      aspectRatio: "16:9",
      backgroundColor: "#ece9e1",
      backgroundInk: "#1a1d22",
      cheats: [{ checked: true, code: "AAAA", desc: "Lives" }],
      color: "#747bfa",
      colorInk: "#0b1030",
      controlScheme: "nes",
      defaultControls: EMULATOR_DEFAULT_CONTROLS,
      defaultOptions: { fps: "show", yabause_addon_cartridge: "none" },
      headless: true,
      language: "de",
      muted: true,
      volume: 0.25,
    });

    expect(document).toContain("EJS_disableLocalStorage = true");
    expect(document).toContain("EJS_volume = 0");
    expect(document).toContain("EJS_noAutoFocus = true");
    expect(document).toContain("EJS_startOnLoaded = true");
    expect(document).not.toContain("EJS_defaultControls");
    expect(document).not.toContain("EJS_controlScheme");
    expect(document).not.toContain("EJS_color");
    expect(document).not.toContain("EJS_backgroundColor");
    expect(document).not.toContain("EJS_language");
    expect(document).not.toContain("EJS_retroarchOpts");
    expect(document).not.toContain("__romWeaverSettingsHooked");
    expect(document).not.toContain("color:#0b1030");
    expect(document).not.toContain('"fps":"show"');
  });

  it("restores duplicate cheats independently and applies mute in the interactive loadSettings hook", () => {
    const document = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", {
      cheats: [
        { checked: true, code: "BBBB", desc: "Lives" },
        { checked: false, code: "BBBB", desc: "Lives" },
        { checked: true, code: "BBBB", desc: "Lives" },
      ],
      muted: true,
    });
    const script = pageScripts(document).find((part) => part.includes("savedCheats"));
    expect(script).toBeDefined();
    const cheatChanged = vi.fn();
    const setVolume = vi.fn();
    const emulator = {
      cheatChanged,
      cheats: [{ checked: false, code: "AAAA", desc: "Built in", is_permanent: true }] as Record<string, unknown>[],
      loadSettings: vi.fn(),
      muted: false,
      setVolume,
    };
    const window: {
      EJS_emulator?: typeof emulator;
      addEventListener: () => void;
      parent: Record<string, never>;
    } = { addEventListener: () => undefined, parent: {} };
    runInNewContext(script ?? "", { console, window });
    window.EJS_emulator = emulator;

    emulator.loadSettings();

    expect(emulator).toMatchObject({ muted: true, settingsLoaded: true });
    expect(setVolume).toHaveBeenCalledWith(0);
    expect(emulator.cheats).toEqual([
      { checked: false, code: "AAAA", desc: "Built in", is_permanent: true },
      { checked: true, code: "BBBB", desc: "Lives" },
      { checked: false, code: "BBBB", desc: "Lives" },
      { checked: true, code: "BBBB", desc: "Lives" },
    ]);
    expect(cheatChanged.mock.calls).toEqual([
      [true, "BBBB", 1],
      [true, "BBBB", 3],
    ]);
  });

  it.each([
    ["lowercase", "<script>", "</script>"],
    ["uppercase", "<SCRIPT>", "</SCRIPT>"],
    ["mixed case with attributes", '<ScRiPt type="text/javascript">', "</sCrIpT >"],
  ])("resolves a denied screen wake lock with %s script tags", async (_label, openingTag, closingTag) => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes")
      .replaceAll("<script>", openingTag)
      .replaceAll("</script>", closingTag);
    const script = pageScripts(document).find((body) => body.includes("wakeLock"));
    expect(script).toBeDefined();
    const wakeLock = { request: vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError")) };
    runInNewContext(script ?? "", { navigator: { wakeLock } });

    const sentinel = await wakeLock.request("screen");
    expect(sentinel.released).toBe(true);
    await expect(sentinel.release()).resolves.toBeUndefined();
  });

  it("selects the self-hosted threaded WebGL 2 core", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");

    expect(document).toContain("EJS_DEBUG_XX = false");
    expect(document).toContain("EJS_threads = true");
    expect(document).toContain('"webgl2Enabled":"enabled"');
    expect(document).toContain('"ejs_threads":"enabled"');
    expect(document).toContain("EJS_hideSettings = ['ejs_threads', 'webgl2Enabled']");
    expect(document).toContain("EJS_disableLocalStorage = true");
    expect(document).toContain("EJS_cacheConfig = { enabled: false }");
    expect(document).toContain("EJS_onSaveState");
    expect(document).toContain("EJS_onSaveSave");
    expect(document).toContain("navigator.audioSession.type = 'playback'");
    expect(document).toContain("bridge.takePrepared");
    expect(document).toContain("romWeaverHasPreparedAudio");
    expect(document).toContain("EJS_ready");
  });

  it("asks the page for audio during a tap on the start button", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.split("<script>").find((part) => part.includes("bridge.takePrepared"));
    const prepare = vi.fn();
    let onClick: ((event: { target: unknown }) => void) | undefined;
    const window: Record<string, unknown> = {
      AudioContext: class {},
      parent: { __romWeaverEmulatorAudio: { prepare, takePrepared: () => null } },
    };
    runInNewContext(script?.split("</script>")[0] ?? "", {
      document: {
        addEventListener: (type: string, listener: (event: { target: unknown }) => void) => {
          if (type === "click") onClick = listener;
        },
      },
      window,
    });

    onClick?.({ target: { closest: () => null } });
    expect(prepare).not.toHaveBeenCalled();
    onClick?.({ target: { closest: (selector: string) => (selector === ".ejs_start_button" ? {} : null) } });
    expect(prepare).toHaveBeenCalledWith("game.nes");
  });

  it("keeps every audio context the player makes, so it can be suspended", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.split("<script>").find((part) => part.includes("bridge.takePrepared"));
    const lent = { sampleRate: 48_000 };
    const prepared = [lent, null];
    const window: Record<string, unknown> = {
      AudioContext: class {},
      parent: { __romWeaverEmulatorAudio: { prepare: vi.fn(), takePrepared: () => prepared.shift() } },
    };
    runInNewContext(script?.split("</script>")[0] ?? "", { document: { addEventListener: () => undefined }, window });

    const Context = window.AudioContext as new () => object;
    const borrowed = new Context();
    const own = new Context();

    expect([...(window.__romWeaverAudioContexts as Set<object>)]).toEqual([borrowed, own]);
  });

  it("keeps the borrowed audio context open when the player closes it", async () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.split("<script>").find((part) => part.includes("bridge.takePrepared"));
    const close = vi.fn(async () => undefined);
    const lent = { close, sampleRate: 48_000 };
    const window: Record<string, unknown> = {
      AudioContext: class {},
      parent: { __romWeaverEmulatorAudio: { prepare: vi.fn(), takePrepared: () => lent } },
    };
    runInNewContext(script?.split("</script>")[0] ?? "", { document: { addEventListener: () => undefined }, window });

    // EmulatorJS reads the sample rate from a context that it closes at once.
    const Context = window.AudioContext as new () => typeof lent;
    await new Context().close();
    await new Context().close();

    expect(close).not.toHaveBeenCalled();
    expect((lent as typeof lent & { romWeaverClose?: () => Promise<void> }).romWeaverClose).toBe(close);
  });

  it("gives a boot check's player its host context for every request, and keeps it open", async () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes", { headless: true });
    const script = document.split("<script>").find((part) => part.includes("host.romWeaverAudioContext"));
    const close = vi.fn(async () => undefined);
    const lent = { close, state: "running" };
    const window: Record<string, unknown> = { AudioContext: class {}, frameElement: { romWeaverAudioContext: lent } };
    runInNewContext(script?.split("</script>")[0] ?? "", { window });

    // EmulatorJS reads the sample rate from a context it closes at once. The core then makes its own.
    const Context = window.AudioContext as new () => typeof lent;
    await new Context().close();

    expect(new Context()).toBe(lent);
    expect(close).not.toHaveBeenCalled();
  });

  it("asks for a tap only while the audio context is suspended", () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.split("<script>").find((part) => part.includes("askForAudioTap"));
    const audio = { resume: vi.fn(async () => undefined), state: "running" };
    const shown: object[] = [];
    let onClick: (() => void) | undefined;
    const button = {
      addEventListener: (_type: string, listener: () => void) => {
        onClick = listener;
      },
      remove: () => {
        shown.length = 0;
      },
      style: {},
    };
    const window: { EJS_emulator?: unknown; fetch: () => void } = { fetch: () => undefined };
    runInNewContext(script?.split("</script>")[0] ?? "", {
      clearInterval,
      console,
      document: { body: { appendChild: (child: object) => shown.push(child) }, createElement: () => button },
      setInterval,
      window,
    });
    const emulator = {
      checkStarted: () => undefined,
      localization: (text: string) => text,
      Module: { AL: { currentCtx: null as { audioCtx: typeof audio } | null } },
    };
    window.EJS_emulator = emulator;

    // Nothing to ask for: a core without an OpenAL context, or one whose audio runs.
    emulator.checkStarted();
    emulator.Module.AL.currentCtx = { audioCtx: audio };
    emulator.checkStarted();
    expect(shown).toHaveLength(0);

    audio.state = "suspended";
    emulator.checkStarted();
    expect(shown).toEqual([button]);
    onClick?.();
    expect(audio.resume).toHaveBeenCalledOnce();
    audio.state = "running";
    vi.advanceTimersByTime(100);
    expect(shown).toHaveLength(0);
  });

  it("builds a silent headless player without the save and audio bridges", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes", { headless: true });

    expect(document).toContain("EJS_disableLocalStorage = true");
    expect(document).toContain("EJS_cacheConfig = { enabled: false }");
    expect(document).toContain("EJS_noAutoFocus = true");
    expect(document).toContain("EJS_volume = 0");
    expect(document).toContain("EJS_startOnLoaded = true");
    expect(document).toContain("host.romWeaverAudioContext");
    expect(document).toContain("emulatorjs\\.org");
    expect(document).not.toContain("EJS_onSaveSave");
    expect(document).not.toContain("EJS_onLoadSave");
    expect(document).not.toContain("__romWeaverEmulatorAudio");
    expect(document).not.toContain("const hidden = [");
    expect(document.indexOf("host.romWeaverAudioContext")).toBeLessThan(document.indexOf("loader.js"));
  });

  it("names every EmulatorJS bar button from its own text", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.slice(
      document.indexOf("const label = () => {"),
      document.indexOf("new MutationObserver(label)"),
    );
    const attributes = new Map<string, string>();
    const mute = {
      getAttribute: (name: string) => attributes.get(name) ?? null,
      hasAttribute: (name: string) => attributes.has(name),
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      textContent: " Mute ",
    };
    runInNewContext(`${script}; label();`, { document: { querySelectorAll: () => [mute] } });
    expect(attributes.get("aria-label")).toBe("Mute");
    expect(document.indexOf("new MutationObserver(label)")).toBeLessThan(document.indexOf("loader.js"));
  });

  it("requests app-owned SRAM when the emulator starts", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const gameStart = document.slice(
      document.indexOf("EJS_onGameStart"),
      document.indexOf("window.__romWeaverVisibilityPaused"),
    );

    expect(gameStart).toContain('request("request-load-sram");');
    expect(document).toContain('request("sram-loaded");');
    expect(document).toContain('request("sram-load-failed");');
    expect(document).toContain(
      "if (emulator.gameManager.FS.analyzePath(path).exists) emulator.gameManager.FS.unlink(path);",
    );
  });

  it("reports playback only after the emulator starts", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.slice(
      document.indexOf("let preBootSave = null;"),
      document.indexOf("window.__romWeaverVisibilityPaused"),
    );
    const window: { __romWeaverGameStarted?: boolean } = {};
    const requests: string[] = [];
    const start = runInNewContext(`${script}; EJS_onGameStart;`, {
      window,
      request: (kind: string) => requests.push(kind),
    }) as () => void;
    expect(window.__romWeaverGameStarted).toBe(false);
    start();
    expect(window.__romWeaverGameStarted).toBe(true);
    expect(requests).toEqual(["game-started", "request-load-sram"]);
  });

  it("times only the player that a file load opens", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes");
    const script = document.slice(
      document.indexOf("let preBootSave = null;"),
      document.indexOf("window.__romWeaverVisibilityPaused"),
    );
    const debug = vi.fn();
    const parent = { __romWeaverStartupT0: 0, console: { debug }, performance: { now: () => 12 } };

    runInNewContext(script, { window: { parent } });
    runInNewContext(script, { window: { parent } });

    expect(debug.mock.calls).toEqual([["[emulator-startup] core=nes phase=iframe-init elapsedMs=12"]]);
  });

  it("restarts the game after importing SRAM before reporting success", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.gba", "gba");
    const source = document.indexOf('const source = "rom-weaver-emulator"');
    const script = document.slice(document.lastIndexOf("(() => {", source), document.indexOf("})();", source) + 5);
    const calls: string[] = [];
    let onMessage: ((event: { source: unknown; data: unknown }) => void) | undefined;
    const parent = { postMessage: (message: { kind: string }) => calls.push(message.kind) };
    const manager = {
      FS: {
        analyzePath: (path: string) => ({ exists: path === "/data" || path === "/data/saves" }),
        mkdir: () => calls.push("mkdir"),
        writeFile: () => calls.push("write"),
      },
      getSaveFilePath: () => "/data/saves/game.srm",
      loadSaveFiles: () => calls.push("load"),
      restart: () => calls.push("restart"),
    };
    const window = {
      EJS_emulator: { gameManager: manager },
      addEventListener: (_kind: string, listener: typeof onMessage) => {
        onMessage = listener;
      },
      parent,
    };

    // Loading the save starts the save check's timer.
    runInNewContext(script, { setTimeout: () => undefined, window });
    onMessage?.({
      source: parent,
      data: {
        data: new Uint8Array([1, 2, 3]),
        gameId: "game.gba",
        kind: "load-sram",
        source: "rom-weaver-emulator",
      },
    });

    expect(calls).toEqual(["write", "load", "restart", "sram-loaded"]);
  });

  it("writes the in-game save once each time the Test view hides a started game", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.gba", "gba");
    const source = document.indexOf('const source = "rom-weaver-emulator"');
    const script = document.slice(document.lastIndexOf("(() => {", source), document.indexOf("})();", source) + 5);
    const calls: string[] = [];
    let onMessage: ((event: { source: unknown; data: unknown }) => void) | undefined;
    const parent = { postMessage: (message: { kind: string }) => calls.push(message.kind) };
    const emulator = {
      gameManager: { saveSaveFiles: () => calls.push("save") },
      pause: () => {
        calls.push("pause");
        emulator.paused = true;
      },
      paused: false,
      play: () => {
        calls.push("play");
        emulator.paused = false;
      },
      started: true,
    };
    const window = {
      EJS_emulator: emulator,
      addEventListener: (_kind: string, listener: typeof onMessage) => {
        onMessage = listener;
      },
      parent,
    };
    const pause = { gameId: "game.gba", kind: "visibility-pause", source: "rom-weaver-emulator" };
    const resume = { ...pause, kind: "visibility-resume" };

    runInNewContext(script, { window });
    onMessage?.({ source: parent, data: pause });
    // Every browser-tab switch while the Test view stays hidden repeats the pause. Writing the in-memory save again
    // would overwrite one the visitor changed in the Save editor meanwhile.
    onMessage?.({ source: parent, data: pause });
    onMessage?.({ source: parent, data: resume });
    onMessage?.({ source: parent, data: pause });
    emulator.started = false;
    onMessage?.({ source: parent, data: resume });
    onMessage?.({ source: parent, data: pause });

    // A hidden disc-sized game can be unloaded, and EmulatorJS writes its save only every five minutes by default.
    expect(calls).toEqual(["save", "pause", "play", "save", "pause", "play", "pause"]);
  });

  it("pauses a game that starts while its view is hidden, and plays it when the view returns", () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.gba", "gba");
    const source = document.indexOf('const source = "rom-weaver-emulator"');
    const script = document.slice(document.lastIndexOf("(() => {", source), document.indexOf("})();", source) + 5);
    let onMessage: ((event: { source: unknown; data: unknown }) => void) | undefined;
    const parent = { postMessage: () => undefined };
    // EmulatorJS reports itself paused until the game starts.
    const emulator = {
      pause: () => {
        emulator.paused = true;
      },
      paused: true,
      play: () => {
        emulator.paused = false;
      },
    };
    const window = {
      EJS_emulator: emulator,
      addEventListener: (_kind: string, listener: typeof onMessage) => {
        onMessage = listener;
      },
      parent,
    };
    const scope: { EJS_onGameStart?: () => void; window: typeof window } = { window };
    const visibility = (kind: string) =>
      onMessage?.({ source: parent, data: { gameId: "game.gba", kind, source: "rom-weaver-emulator" } });

    runInNewContext(script, scope);
    visibility("visibility-pause");
    emulator.paused = false;
    scope.EJS_onGameStart?.();
    expect(emulator.paused).toBe(true);
    visibility("visibility-resume");
    expect(emulator.paused).toBe(false);
  });

  it("stops the game's audio while it is hidden, and restarts it when it returns", async () => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.gba", "gba");
    const source = document.indexOf('const source = "rom-weaver-emulator"');
    const script = document.slice(document.lastIndexOf("(() => {", source), document.indexOf("})();", source) + 5);
    let onMessage: ((event: { source: unknown; data: unknown }) => void) | undefined;
    let onTap: (() => void) | undefined;
    // The page's own resume logic, which it registers on its window.
    const page: { __romWeaverEmulatorAudio?: unknown; addEventListener: () => void } = {
      addEventListener: () => undefined,
    };
    vi.stubGlobal("window", page);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    vi.resetModules();
    await import("../../src/public/react/emulator-audio-context.ts");
    const parent = { __romWeaverEmulatorAudio: page.__romWeaverEmulatorAudio, postMessage: () => undefined };
    const createAudio = () => {
      const audio = {
        resume: vi.fn(async () => undefined),
        state: "running",
        suspend: vi.fn(async () => {
          audio.state = "suspended";
        }),
      };
      return audio;
    };
    const audio = createAudio();
    const interrupted = createAudio();
    interrupted.state = "interrupted";
    // A game the visitor paused makes no sound, but still holds the audio open.
    const emulator = { pause: vi.fn(), paused: true, play: vi.fn() };
    const window = {
      __romWeaverAudioContexts: new Set([audio, interrupted]),
      __romWeaverViewHidden: false,
      EJS_emulator: undefined as typeof emulator | undefined,
      addEventListener: (kind: string, listener: unknown) => {
        if (kind === "message") onMessage = listener as typeof onMessage;
        else onTap = listener as typeof onTap;
      },
      parent,
    };
    const visibility = (kind: string) =>
      onMessage?.({ source: parent, data: { gameId: "game.gba", kind, source: "rom-weaver-emulator" } });

    runInNewContext(script, { console, window });
    // The game is still loading, so there is no emulator yet.
    visibility("visibility-pause");
    expect([audio.state, interrupted.state]).toEqual(["suspended", "suspended"]);

    window.EJS_emulator = emulator;
    visibility("visibility-resume");
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(interrupted.resume).toHaveBeenCalledOnce();
    expect(emulator.play).not.toHaveBeenCalled();

    // Neither context reports running, so a tap asks again.
    onTap?.();
    expect(audio.resume).toHaveBeenCalledTimes(2);
    visibility("visibility-pause");
    onTap?.();
    expect(audio.resume).toHaveBeenCalledTimes(2);

    interrupted.state = "interrupted";
    visibility("visibility-resume");
    await vi.waitFor(() => expect(interrupted.resume).toHaveBeenCalledTimes(3));
    expect(interrupted.suspend).toHaveBeenCalledTimes(2);
  });

  /** The first script to hook `window.EJS_emulator`, which fixes EmulatorJS behaviors for every core. */
  const readPrepareScript = (gameName: string, core: string) => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", gameName, core);
    const start = document.indexOf("Object.defineProperty(window, 'EJS_emulator'");
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(document.indexOf("loader.js"));
    return document.slice(document.lastIndexOf("(() => {", start), document.indexOf("})();", start) + 5);
  };

  it("answers the EmulatorJS version check without a request and forwards every other one", async () => {
    const nativeFetch = vi.fn(async () => ({ ok: true }));
    const window: { fetch: (url: string) => Promise<{ ok: boolean }> } = { fetch: nativeFetch };
    runInNewContext(readPrepareScript("game.nes", "nes"), { window });

    expect((await window.fetch("https://cdn.emulatorjs.org/stable/data/version.json")).ok).toBe(false);
    expect(nativeFetch).not.toHaveBeenCalled();
    expect((await window.fetch("/emulatorjs/data/version.json")).ok).toBe(true);
    expect(nativeFetch).toHaveBeenCalledExactlyOnceWith("/emulatorjs/data/version.json");
  });

  it("turns on the core log as a 3DS game starts and passes Azahar's load error to the page", async () => {
    const document = createEmulatorDocument("/data/", "blob:game", "abc.zcci", "3ds", { saveId: "abc" });
    // The 3DS controls script also hooks the player. It needs a page to draw on and takes no part in the core log.
    const scripts = pageScripts(document).filter(
      (body) =>
        body.includes("Object.defineProperty(window, 'EJS_emulator'") &&
        !body.includes("const buttonNames") &&
        !body.includes("player-running"),
    );
    const posted: unknown[] = [];
    const logged: string[] = [];
    const fakeConsole = { log: (...args: unknown[]) => logged.push(args.join(" ")) };
    const window: {
      EJS_emulator?: FakeEmulatorJS;
      EJS_gameUrl: string;
      fetch: () => void;
      parent: { __romWeaverEmulatorGames: Map<string, Blob>; postMessage: (data: unknown) => void };
    } = {
      EJS_gameUrl: "blob:game",
      fetch: () => undefined,
      parent: {
        __romWeaverEmulatorGames: new Map([["blob:game", new Blob(["game"])]]),
        postMessage: (data) => posted.push(data),
      },
    };
    class FakeEmulatorJS {
      debug = false;
      debugAtStart: boolean | undefined;
      startGame() {
        this.debugAtStart = this.debug;
        return "started";
      }
    }
    const reportProblems = vi.fn();
    Object.assign(window, { __romWeaverReportCoreProblems: reportProblems });
    const context = { console: fakeConsole, setTimeout, window };
    for (const script of scripts) runInNewContext(script, context);
    // The loader keeps the class to itself and exposes only the player.
    const emulator = new FakeEmulatorJS();
    window.EJS_emulator = emulator;

    expect(scripts).toHaveLength(5);
    expect(emulator.startGame()).toBe("started");
    expect(emulator.debugAtStart).toBe(true);
    fakeConsole.log("[WARN] [GL]: Could not get screen dimensions.");
    // The core goes on after this one, so it does not end the game.
    const checkCrash = vi.fn();
    Object.assign(window, { __romWeaverCheckCrash: checkCrash });
    fakeConsole.log("[INFO] [Environ]: SET_MESSAGE: Azahar was unable to locate a 3DS system archive: Font");
    expect(posted).toEqual([]);
    expect(checkCrash).toHaveBeenCalledOnce();
    fakeConsole.log("[INFO] [Environ]: SET_MESSAGE: Failed to obtain loader for specified ROM!");
    fakeConsole.log("[INFO] [Environ]: SET_MESSAGE: Failed to load ROM!");
    expect(posted).toEqual([
      {
        gameId: "abc",
        kind: "core-error",
        message: "Failed to obtain loader for specified ROM!",
        source: "rom-weaver-emulator",
      },
    ]);
    // The core's log keeps the line after this hook returns.
    expect(reportProblems).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(reportProblems).toHaveBeenCalledOnce());
    expect(logged).toEqual([
      "[INFO] [Environ]: SET_MESSAGE: Azahar was unable to locate a 3DS system archive: Font",
      "[INFO] [Environ]: SET_MESSAGE: Failed to obtain loader for specified ROM!",
      "[INFO] [Environ]: SET_MESSAGE: Failed to load ROM!",
    ]);
    expect(createEmulatorDocument("/data/", "blob:game", "game.nes", "nes")).not.toContain("core-error");
  });

  it("skips the pinned disk menu's initial selection while forwarding real disc changes", () => {
    const script = readPrepareScript("game.pbp", "psx");
    const calls: unknown[][] = [];
    class FakeEmulatorJS {
      gameManager = { getCurrentDisk: () => 0 };
      menuOptionChanged(...args: unknown[]) {
        calls.push(args);
        return "changed";
      }
    }
    const window: { EJS_emulator?: FakeEmulatorJS } = {};
    runInNewContext(script, { window });
    const emulator = new FakeEmulatorJS();
    window.EJS_emulator = emulator;
    expect(emulator.menuOptionChanged("disk", "0")).toBeUndefined();
    expect(calls).toEqual([]);
    expect(emulator.menuOptionChanged("disk", "1")).toBe("changed");
    expect(emulator.menuOptionChanged("volume", "0")).toBe("changed");
    expect(calls).toEqual([
      ["disk", "1"],
      ["volume", "0"],
    ]);
  });

  it("writes only genuine core options on a game's first launch", () => {
    const script = readPrepareScript("game.iso", "segaSaturn");
    let saved = "";
    class FakeEmulatorJS {
      config = {
        defaultOptions: {
          ejs_threads: "disabled",
          fps: "show",
          shader: "crt-beam",
          webgl2Enabled: "enabled",
          yabause_addon_cartridge: "4M_ram",
          yabause_empty: "",
        },
      };
      getCoreSettings() {
        return saved;
      }
    }
    const window: { EJS_emulator?: FakeEmulatorJS } = {};
    runInNewContext(script, { window });
    const emulator = new FakeEmulatorJS();
    window.EJS_emulator = emulator;

    expect(emulator.getCoreSettings()).toBe('yabause_addon_cartridge = "4M_ram"\n');
    saved = 'yabause_addon_cartridge = "none"\ncontroller-port-device-p1 = "1"\n';
    expect(emulator.getCoreSettings()).toBe('yabause_addon_cartridge = "none"\n');
  });

  const readGameFileScript = (gameUrl: string, gameName: string, core: string) => {
    const document = createEmulatorDocument("/emulatorjs/data/", gameUrl, gameName, core);
    const start = document.indexOf("const hookGameFile = ");
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(document.indexOf("loader.js"));
    return document.slice(document.lastIndexOf("(() => {", start), document.indexOf("})();", start) + 5);
  };

  it("gives the PS2 core the disc as a Blob to read in pieces, and EmulatorJS a placeholder", async () => {
    const disc = new Blob([new Uint8Array(64)]);
    const read = vi.spyOn(disc, "arrayBuffer");
    const gameUrl = createEmulatorGameUrl(disc);
    const nativeFetch = vi.fn();
    // The page adds the file name to the game URL after a "#".
    const playerUrl = `${gameUrl}#/game.iso`;
    const window: Record<string, unknown> = { EJS_gameUrl: playerUrl, fetch: nativeFetch, parent: globalThis };
    const html = createEmulatorDocument("/emulatorjs/data/", gameUrl, "game.iso", "tabstationtoo");
    expect(html).toContain(`#/game.iso`);
    const at = html.indexOf("window.EJS_tabStationToo =");
    const script = html.slice(html.lastIndexOf("(() => {", at), html.indexOf("})();", at) + 5);
    try {
      runInNewContext(script, { window });
      expect(window.EJS_tabStationToo).toEqual({ disc, waitForCard: true });
      expect((await (await (window.fetch as typeof fetch)(playerUrl)).arrayBuffer()).byteLength).toBe(4);
      expect(read).not.toHaveBeenCalled();
      expect(nativeFetch).not.toHaveBeenCalled();
    } finally {
      revokeEmulatorGameUrl(gameUrl);
    }
    expect(createEmulatorDocument("/d/", "blob:x", "game.iso", "tabstationtoo", { headless: true })).toContain(
      "waitForCard: false",
    );
  });

  it("names the PS2 controls and gives the core the player's elements when the loader sets the player", () => {
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.iso", "tabstationtoo");
    const at = html.indexOf("const buttonNames =");
    const script = html.slice(html.lastIndexOf("(() => {", at), html.indexOf("})();", at) + 5);
    const createRow = (id: string, name: string) => {
      const attributes: Record<string, string> = { "data-id": id, "data-label": name };
      const label = { innerText: `${name}:` };
      return {
        addEventListener: () => undefined,
        getAttribute: (key: string) => attributes[key],
        label,
        querySelector: () => label,
        setAttribute: (key: string, value: string) => {
          attributes[key] = value;
        },
      };
    };
    const rows = [createRow("0", "B"), createRow("8", "A"), createRow("3", "START")];
    const window: Record<string, unknown> = {};
    runInNewContext(script, { window });
    const elements = { bottomBar: {} };
    window.EJS_emulator = {
      frontend: { controlMenu: { querySelectorAll: () => rows }, elements, localization: (text: string) => text },
    };
    expect(window.EJS_emulator).toMatchObject({ elements });
    expect(rows.map(({ label }) => label.innerText)).toEqual(["CROSS:", "CIRCLE:", "START:"]);
  });

  it("gives every PS2 game the shared memory card, and its own settings", () => {
    const checksum = "c".repeat(40);
    const identity = createEmulatorGameIdentity({ checksum, core: "tabstationtoo", fileName: "game.iso" });
    expect(identity).toMatchObject({ gameName: `${checksum}.iso`, saveId: "ps2-memory-card" });
  });

  it("reads the game Blob once and lets the EmulatorJS file system keep that buffer", async () => {
    const game = new Blob([new Uint8Array([1, 2, 3])]);
    const gameUrl = createEmulatorGameUrl(game);
    const nativeFetch = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }));
    const listeners = new Map<string, (fs: unknown) => void>();
    const window: Record<string, unknown> = { EJS_gameUrl: gameUrl, fetch: nativeFetch };
    window.parent = globalThis;

    try {
      runInNewContext(readGameFileScript(gameUrl, "game.zip", "psx"), { window });
      const buffer = await (await (window.fetch as typeof fetch)(gameUrl)).arrayBuffer();
      await (window.fetch as typeof fetch)("/emulatorjs/data/cores/pcsx_rearmed-thread-wasm.data");
      window.EJS_emulator = { on: (event: string, listener: (fs: unknown) => void) => listeners.set(event, listener) };
      const writeFile = vi.fn();
      const FS = { writeFile };
      listeners.get("saveDatabaseLoaded")?.(FS);
      FS.writeFile("game.zip", new Uint8Array(buffer));
      FS.writeFile("bios.bin", new Uint8Array(4), { flags: "w" });

      expect(new Uint8Array(buffer)).toEqual(new Uint8Array([1, 2, 3]));
      expect(nativeFetch).toHaveBeenCalledOnce();
      expect(writeFile.mock.calls[0]?.[2]).toEqual({ canOwn: true });
      expect(writeFile.mock.calls[1]?.[2]).toEqual({ flags: "w" });
    } finally {
      revokeEmulatorGameUrl(gameUrl);
    }
  });

  it("leaves a PlayStation disc in its Blob and reads it in pieces as the core asks", async () => {
    const PIECE_BYTES = 1_048_576;
    const source = new Uint8Array(PIECE_BYTES * 2 + 5).map((_, index) => (index * 7) & 0xff);
    const game = { size: source.length, slice: (start: number, end: number) => source.subarray(start, end) };
    let failReads = false;
    class FakeBlob {
      constructor(readonly parts: [string, Uint8Array]) {}
    }
    class FakeRequest {
      responseText = "";
      private blob?: FakeBlob;
      open(_method: string, blob: FakeBlob) {
        this.blob = blob;
      }
      overrideMimeType = vi.fn();
      send() {
        const [lead, bytes] = this.blob?.parts ?? ["", new Uint8Array(0)];
        // The x-user-defined charset maps a byte of 0x80 or more to U+F780..U+F7FF.
        const text = Array.from(bytes, (byte) => String.fromCharCode(byte < 0x80 ? byte : 0xf700 | byte)).join("");
        this.responseText = failReads ? "" : lead + text;
      }
    }
    class ErrnoError {
      constructor(readonly errno: number) {}
    }
    const listeners = new Map<string, (fs: unknown) => void>();
    const window: Record<string, unknown> = {
      EJS_gameUrl: "blob:game",
      fetch: vi.fn(),
      parent: { __romWeaverEmulatorGames: { get: () => game } },
    };
    const context = {
      Blob: FakeBlob,
      console: { error: vi.fn() },
      URL: { createObjectURL: (blob: FakeBlob) => blob, revokeObjectURL: vi.fn() },
      window,
      XMLHttpRequest: FakeRequest,
    };

    runInNewContext(readGameFileScript("blob:game", "game.chd", "psx"), context);
    const buffer = await (await (window.fetch as typeof fetch)("blob:game")).arrayBuffer();
    window.EJS_emulator = { on: (event: string, listener: (fs: unknown) => void) => listeners.set(event, listener) };
    const node: { stream_ops: { read: (...args: unknown[]) => number }; usedBytes: number } = {
      stream_ops: { read: () => 0 },
      usedBytes: 0,
    };
    const writeFile = vi.fn();
    const FS = { ErrnoError, lookupPath: () => ({ node }), writeFile };
    listeners.get("saveDatabaseLoaded")?.(FS);
    FS.writeFile("game.chd", new Uint8Array(buffer));

    expect(writeFile.mock.calls[0]?.[1]).toHaveLength(0);
    expect(node.usedBytes).toBe(source.length);
    const target = new Uint8Array(12);
    expect(node.stream_ops.read({}, target, 2, 10, PIECE_BYTES - 3)).toBe(10);
    expect([...target]).toEqual([0, 0, ...source.subarray(PIECE_BYTES - 3, PIECE_BYTES + 7)]);

    failReads = true;
    expect(node.stream_ops.read({}, target, 0, 1, 0)).toBe(1);
    expect(() => node.stream_ops.read({}, target, 0, 9, source.length - 2)).toThrow(
      expect.objectContaining({ errno: 29 }),
    );
    expect(context.console.error).toHaveBeenCalledOnce();

    failReads = false;
    expect(node.stream_ops.read({}, target, 0, 9, source.length - 2)).toBe(2);
    expect([...target.subarray(0, 2)]).toEqual([...source.subarray(source.length - 2)]);
  });

  it.each([
    { core: "psx", gameName: "game.chd", onDemand: true },
    { core: "segaSaturn", gameName: "game.iso", onDemand: true },
    { core: "dolphin", gameName: "game.iso", onDemand: true },
    { core: "dolphin", gameName: "game.rvz", onDemand: true },
    { core: "dolphin", gameName: "game.zip", onDemand: false },
    { core: "psx", gameName: "game.zip", onDemand: false },
    { core: "psp", gameName: "game.iso", onDemand: false },
    { core: "snes", gameName: "game", onDemand: false },
    { core: "3ds", gameName: "game.cci", onDemand: true },
    { core: "3ds", gameName: "game", onDemand: true },
  ])("reads $gameName on $core on demand: $onDemand", ({ core, gameName, onDemand }) => {
    expect(readGameFileScript("blob:game", gameName, core).includes("XMLHttpRequest")).toBe(onDemand);
  });

  it.each([
    { canvas: [256, 240], dpr: 1, headless: true, reported: [480, 450] },
    { canvas: [414, 276], dpr: 1, headless: false, reported: [480, 320] },
    { canvas: [640, 136], dpr: 1, headless: false, reported: [1280, 272] },
    { canvas: [414, 276], dpr: 2, headless: false, reported: undefined },
    { canvas: [0, 0], dpr: 1, headless: false, reported: undefined },
  ])("tells the PSP core about a canvas it can draw in ($canvas at $dpr)", ({ canvas, dpr, headless, reported }) => {
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.iso", "psp", { headless });
    const script = html.split("<script>").find((part) => part.includes("ResizeObserver")) ?? "";
    let observed: (entries: unknown[]) => void = () => undefined;
    class FakeObserver {
      constructor(callback: typeof observed) {
        observed = callback;
      }
    }
    const window = { devicePixelRatio: dpr, ResizeObserver: FakeObserver };
    runInNewContext(script.split("</script>")[0] ?? "", { window });
    const callback = vi.fn();
    Reflect.construct(window.ResizeObserver, [callback]);

    const contentRect = { height: canvas[1], width: canvas[0] };
    const device = { blockSize: contentRect.height * dpr, inlineSize: contentRect.width * dpr };
    const entry = { contentRect, devicePixelContentBoxSize: [device], target: { nodeName: "CANVAS" } };
    const older = { contentRect, target: entry.target };
    const other = { contentRect, target: { nodeName: "DIV" } };
    observed([entry, older, other]);
    const [first, second, third] = callback.mock.calls[0]?.[0] ?? [];
    expect(third).toBe(other);
    if (!reported) {
      expect([first, second]).toEqual([entry, older]);
      return;
    }
    const size = [{ blockSize: reported[1], inlineSize: reported[0] }];
    expect(first).toMatchObject({ devicePixelContentBoxSize: size, target: entry.target });
    expect(second).toMatchObject({ devicePixelContentBoxSize: size });
  });

  it("leaves the canvas size alone for other cores", () => {
    expect(createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "nes")).not.toContain("extends Observer");
  });

  it.each([
    { core: "psx", gameName: "game.chd" },
    { core: "nes", gameName: "game" },
  ])("leaves EmulatorJS loading alone for a $core game URL the app no longer holds", ({ core, gameName }) => {
    const gameUrl = createEmulatorGameUrl(new Blob([new Uint8Array([1])]));
    revokeEmulatorGameUrl(gameUrl);
    const nativeFetch = vi.fn();
    const window: Record<string, unknown> = { EJS_gameUrl: gameUrl, fetch: nativeFetch };
    window.parent = globalThis;

    runInNewContext(readGameFileScript(gameUrl, gameName, core), { window });

    expect(window.fetch).toBe(nativeFetch);
    expect(Object.getOwnPropertyDescriptor(window, "EJS_emulator")).toBeUndefined();
  });

  it("names the game file after the game name, which EmulatorJS takes from the URL's last segment", async () => {
    const gameUrl = createEmulatorGameUrl(new Blob([new Uint8Array([1, 2, 3])]));
    const nativeFetch = vi.fn();
    try {
      const emulatorGameUrl = `${gameUrl}#/game.zip`;
      const document = createEmulatorDocument("/emulatorjs/data/", gameUrl, "game.zip", "psx");
      expect(document).toContain(`EJS_gameUrl = ${JSON.stringify(emulatorGameUrl)};`);
      expect(emulatorGameUrl.split("/").pop()).toBe("game.zip");
      const window: Record<string, unknown> = { EJS_gameUrl: emulatorGameUrl, fetch: nativeFetch };
      window.parent = globalThis;
      runInNewContext(readGameFileScript(gameUrl, "game.zip", "psx"), { window });
      const buffer = await (await (window.fetch as typeof fetch)(emulatorGameUrl)).arrayBuffer();
      expect(new Uint8Array(buffer)).toEqual(new Uint8Array([1, 2, 3]));
      expect(nativeFetch).not.toHaveBeenCalled();
    } finally {
      revokeEmulatorGameUrl(gameUrl);
    }
  });
});

describe("unpacking a disc bundle", () => {
  const gameUrl = "blob:app/id#/Game.zip";

  /** Run the hook with a fake player whose game download answers with one packed file. */
  const download = async (url: string, keepPacked: boolean) => {
    const script = pageScripts(createEmulatorDocument("/emulatorjs/data/", "blob:app/id", "Game.zip", "psx")).find(
      (part) => part.includes("this.compression.decompress"),
    );
    const window: Record<string, unknown> = { EJS_gameUrl: gameUrl };
    runInNewContext(script ?? "", { window });
    const packed = new Uint8Array([1]);
    const player = {
      compression: {
        decompress: async (_bytes: unknown, _progress: unknown, file: (name: string, bytes: unknown) => void) => {
          file("game.m3u", packed);
          file("game.cue", packed);
        },
      },
      downloadFile: async (..._args: unknown[]) => ({ data: { files: [{ filename: "Game.zip", bytes: packed }] } }),
      selectRomFile: (_names: string[], core: string) => core,
    };
    window.EJS_emulator = player;
    const response = await player.downloadFile(url, "ROM", null, true, {}, false, false, keepPacked);
    return { core: player.selectRomFile([], "pcsx_rearmed"), names: response.data.files.map((file) => file.filename) };
  };

  it("unpacks the game and has the playlist picked as for PlayStation", async () => {
    await expect(download(gameUrl, false)).resolves.toEqual({ core: "psx", names: ["game.m3u", "game.cue"] });
  });

  it.each([
    ["a core that takes its game packed", gameUrl, true],
    ["another download", "blob:app/bios#/bios.zip", false],
  ])("leaves %s as it came", async (_name, url, keepPacked) => {
    await expect(download(url, keepPacked)).resolves.toMatchObject({ names: ["Game.zip"] });
  });
});

describe("emulator game identity", () => {
  it("uses the ROM SHA-1 as the save key", () => {
    const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
    expect(createEmulatorGameIdentity({ checksum }).gameName).toBe(checksum);
  });

  it("keeps the .chd extension on the name EmulatorJS writes into the core", () => {
    const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
    const identity = createEmulatorGameIdentity({ checksum, fileName: "Game.CHD" });
    expect(identity.gameName).toBe(`${checksum}.chd`);
    expect(identity.saveId).toBe(checksum);
    expect(identity.gameId).toBe(createEmulatorGameIdentity({ checksum }).gameId);
  });

  it.each(["iso", "cue", "img", "mds", "ccd", "cso", "pbp", "m3u", "gdi", "toc", "mdf", "zip"])(
    "keeps the .%s extension of a disc image",
    (extension) => {
      const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
      const identity = createEmulatorGameIdentity({ checksum, fileName: `Game.${extension.toUpperCase()}` });
      expect(identity.gameName).toBe(`${checksum}.${extension}`);
      expect(identity.saveId).toBe(checksum);
      expect(identity.gameId).toBe(createEmulatorGameIdentity({ checksum }).gameId);
    },
  );

  it.each([
    ["Game.gg", ".gg"],
    ["Game.bin", ".gg"],
    ["Game", ".gg"],
    ["Game.zip", ".zip"],
  ])("names a Game Gear game so the core starts that console (%s)", (fileName, suffix) => {
    const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
    const identity = createEmulatorGameIdentity({ checksum, core: "segaGG", fileName });
    expect(identity.gameName).toBe(`${checksum}${suffix}`);
    expect(identity.saveId).toBe(checksum);
  });

  it.each(["psx", "segaSaturn", "tabstationtoo"])("keeps the .bin extension of a %s disc track", (core) => {
    const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
    expect(createEmulatorGameIdentity({ checksum, core, fileName: "Game.bin" }).gameName).toBe(`${checksum}.bin`);
  });

  it.each(["segaMD", "atari7800", undefined])(
    "keeps a .bin cartridge on the bare checksum so its saved settings survive (%s)",
    (core) => {
      const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
      expect(createEmulatorGameIdentity({ checksum, core, fileName: "Game.bin" }).gameName).toBe(checksum);
    },
  );

  it.each(["3ds", "cci", "cxi", "3dsx", "zcci", "zcxi", "z3dsx"])(
    "keeps the .%s extension of a 3DS game, which Azahar needs to pick its loader",
    (extension) => {
      const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
      const identity = createEmulatorGameIdentity({
        checksum,
        core: "3ds",
        fileName: `Game.${extension.toUpperCase()}`,
      });
      expect(identity.gameName).toBe(`${checksum}.${extension}`);
      expect(identity.saveId).toBe(checksum);
    },
  );

  it("leaves cartridge ROMs and extensionless names on the bare checksum", () => {
    const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
    expect(createEmulatorGameIdentity({ checksum, fileName: "game.nes" }).gameName).toBe(checksum);
    expect(createEmulatorGameIdentity({ checksum, fileName: "game.iso.txt" }).gameName).toBe(checksum);
    expect(createEmulatorGameIdentity({ checksum, fileName: "game" }).gameName).toBe(checksum);
  });

  it.each([
    ["Game.SGX", "pce", ".sgx"],
    ["Game.32X", "sega32x", ".32x"],
  ])("keeps the extension of %s for its core", (fileName, core, extension) => {
    const checksum = "a9993e364706816aba3e25717850c26c9cd0d89d";
    expect(createEmulatorGameIdentity({ checksum, core, fileName }).gameName).toBe(`${checksum}${extension}`);
  });

  it("rejects a non-SHA-1 identity", () => {
    expect(() => createEmulatorGameIdentity({ checksum: "12345678" })).toThrow(
      "The emulator game identity requires a SHA-1 checksum.",
    );
  });
});

const textBytes = (value: string) => Uint8Array.from(value, (character) => character.charCodeAt(0));

/** A NeoPop `.flash`/`.ngf` save: 8-byte header, then 8-byte block headers and each block's data. */
const ngpFlash = (blocks: readonly (readonly number[])[]) => {
  const total = 8 + blocks.reduce((sum, block) => sum + 8 + block.length, 0);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x0053, true);
  view.setUint16(2, blocks.length, true);
  view.setUint32(4, total, true);
  let cursor = 8;
  blocks.forEach((block, index) => {
    view.setUint32(cursor, 0x1f0000 + index * 0x100, true);
    view.setUint16(cursor + 4, block.length, true);
    bytes.set(block, cursor + 8);
    cursor += 8 + block.length;
  });
  return bytes;
};

/** A Mednafen state: a 32-byte header, then chunks of named fields with literal lengths. */
const mednafenState = (chunks: readonly { name: string; fields: readonly (readonly [string, Uint8Array])[] }[]) => {
  const header = new Uint8Array(32);
  header.set(textBytes("MDFNSVST"));
  const parts: Uint8Array[] = [header];
  for (const { name, fields } of chunks) {
    const entries = fields.map(([field, value]) => {
      const fieldName = textBytes(field);
      const entry = new Uint8Array(1 + fieldName.length + 4 + value.length);
      entry[0] = fieldName.length;
      entry.set(fieldName, 1);
      new DataView(entry.buffer).setUint32(1 + fieldName.length, value.length, true);
      entry.set(value, 1 + fieldName.length + 4);
      return entry;
    });
    const bodyLength = entries.reduce((sum, entry) => sum + entry.length, 0);
    const chunk = new Uint8Array(36 + bodyLength);
    chunk.set(textBytes(name), 0);
    new DataView(chunk.buffer).setUint32(32, bodyLength, true);
    let cursor = 36;
    for (const entry of entries) {
      chunk.set(entry, cursor);
      cursor += entry.length;
    }
    parts.push(chunk);
  }
  const state = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of parts) {
    state.set(part, cursor);
    cursor += part.length;
  }
  return state;
};

describe("Neo Geo Pocket flash saves", () => {
  const ngpFlashApi = () => {
    const [isNgpFlashSave, extractNgpFlash] = runInNewContext(
      `${NGP_FLASH_SCRIPT}; [isNgpFlashSave, extractNgpFlash];`,
      {
        DataView,
        String,
        Uint8Array,
      },
    ) as [(bytes: Uint8Array | null) => boolean, (state: Uint8Array | null) => Uint8Array | null];
    return { extractNgpFlash, isNgpFlashSave };
  };

  it("accepts valid saves of one or more blocks", () => {
    const { isNgpFlashSave } = ngpFlashApi();
    expect(isNgpFlashSave(ngpFlash([[1, 2, 3, 4]]))).toBe(true);
    expect(isNgpFlashSave(ngpFlash([[1], [2, 3], [4, 5, 6]]))).toBe(true);
  });

  it.each([
    ["empty", new Uint8Array(0)],
    ["short", new Uint8Array([0x53, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00])],
    [
      "wrong magic",
      (() => {
        const bytes = ngpFlash([[1]]);
        bytes[0] = 0;
        return bytes;
      })(),
    ],
    [
      "too many blocks",
      (() => {
        const bytes = ngpFlash([[1]]);
        new DataView(bytes.buffer).setUint16(2, 257, true);
        return bytes;
      })(),
    ],
    [
      "wrong total length",
      (() => {
        const bytes = ngpFlash([[1]]);
        new DataView(bytes.buffer).setUint32(4, bytes.length + 1, true);
        return bytes;
      })(),
    ],
    ["trailing bytes", Uint8Array.from([...ngpFlash([[1]]), 0])],
    ["truncated block data", ngpFlash([[1, 2, 3]]).slice(0, -1)],
    ["missing block header", new Uint8Array([0x53, 0x00, 0x01, 0x00, 0x0c, 0x00, 0x00, 0x00, 0, 0, 0, 0])],
    ["null", null],
  ] as const)("rejects %s", (_label, bytes) => {
    const { isNgpFlashSave } = ngpFlashApi();
    expect(isNgpFlashSave(bytes as Uint8Array | null)).toBe(false);
  });

  it("reads the exact flash bytes out of a Mednafen state", () => {
    const { extractNgpFlash } = ngpFlashApi();
    const flash = ngpFlash([
      [1, 2, 3, 4],
      [5, 6],
    ]);
    const state = mednafenState([
      { name: "CPU", fields: [["z80", new Uint8Array([9])]] },
      {
        name: "FLSH",
        fields: [
          ["flashdata", flash],
          ["extra", new Uint8Array([7])],
        ],
      },
    ]);
    expect(extractNgpFlash(state)).toEqual(flash);
  });

  it("reads the flash out of EmulatorJS's RASTATE wrapper", () => {
    const { extractNgpFlash } = ngpFlashApi();
    const flash = ngpFlash([[1, 2, 3, 4]]);
    const memory = mednafenState([{ name: "FLSH", fields: [["flashdata", flash]] }]);
    const padding = (4 - (memory.length % 4)) % 4;
    const wrapped = new Uint8Array(8 + 8 + memory.length + padding + 8);
    const view = new DataView(wrapped.buffer);
    wrapped.set(textBytes("RASTATE"), 0);
    wrapped[7] = 1;
    wrapped.set(textBytes("MEM "), 8);
    view.setUint32(12, memory.length, true);
    wrapped.set(memory, 16);
    const end = 16 + memory.length + padding;
    wrapped.set(textBytes("END "), end);
    view.setUint32(end + 4, 0, true);
    expect(extractNgpFlash(wrapped)).toEqual(flash);
  });

  it.each([
    [
      "a state of another core",
      mednafenState([{ name: "FLSH", fields: [["flashdata", ngpFlash([[1]])]] }]).fill(0, 0, 8),
    ],
    ["a state with no flash chunk", mednafenState([{ name: "CPU", fields: [["z80", new Uint8Array([1])]] }])],
    ["a flash chunk with no flash data", mednafenState([{ name: "FLSH", fields: [["other", new Uint8Array([1])]] }])],
    [
      "a flash chunk with an invalid save",
      mednafenState([{ name: "FLSH", fields: [["flashdata", new Uint8Array([1, 2, 3])]] }]),
    ],
    ["a truncated state", mednafenState([{ name: "FLSH", fields: [["flashdata", ngpFlash([[1]])]] }]).slice(0, -1)],
    ["null", null],
  ] as const)("returns no flash for %s", (_label, state) => {
    const { extractNgpFlash } = ngpFlashApi();
    expect(extractNgpFlash(state as Uint8Array | null)).toBeNull();
  });
});

describe("pre-boot save staging", () => {
  const bridgeScript = (core: string, gameName: string) => {
    const document = createEmulatorDocument("/emulatorjs/data/", "blob:game", gameName, core, { saveId: gameName });
    const source = document.indexOf('const source = "rom-weaver-emulator"');
    return document.slice(document.lastIndexOf("(() => {", source), document.indexOf("})();", source) + 5);
  };

  const runBridge = (
    core: string,
    {
      existingFiles = [],
      fileName,
      gameName = "abc",
      selectedCore,
      writeError,
    }: {
      existingFiles?: string[];
      fileName?: string;
      gameName?: string;
      selectedCore?: string;
      writeError?: Error;
    } = {},
  ) => {
    const messages: Record<string, unknown>[] = [];
    const files = new Map<string, Uint8Array>(existingFiles.map((path) => [path, new Uint8Array([9])]));
    const dirs = new Set(["/data", "/data/saves"]);
    const calls: string[] = [];
    let onMessage: ((event: { source: unknown; data: unknown }) => void) | undefined;
    const FS = {
      analyzePath: (path: string) => ({ exists: dirs.has(path) || files.has(path) }),
      filesystems: { IDBFS: { queuePersist: () => undefined } },
      mkdir: (path: string) => {
        dirs.add(path);
        calls.push(`mkdir:${path}`);
      },
      unlink: (path: string) => {
        files.delete(path);
        calls.push(`unlink:${path}`);
      },
      writeFile: (path: string, data: Uint8Array) => {
        if (writeError) throw writeError;
        files.set(path, new Uint8Array(data));
        calls.push(`write:${path}`);
      },
    };
    const parent = { postMessage: (message: Record<string, unknown>) => messages.push(message) };
    const timers: (() => void)[] = [];
    let state: Uint8Array | null = null;
    const emulator = {
      fileName,
      gameManager: {
        FS,
        functions: { saveSaveFiles: () => undefined },
        getFrameNum: () => 1,
        getSaveFile: () => null,
        getState: () => state,
      },
      getCore: () => selectedCore ?? EMULATORJS_SYSTEM_CORES[core] ?? core,
      menu: { close: () => undefined },
      started: false,
      startGameCalls: 0,
      startGame() {
        this.startGameCalls += 1;
        calls.push("startGame");
      },
    };
    const window: Record<string, unknown> = {
      parent,
      addEventListener: (_kind: string, listener: typeof onMessage) => {
        onMessage = listener;
      },
      performance: { now: () => 0 },
    };
    const context: Record<string, unknown> = {
      ArrayBuffer,
      DataView,
      clearInterval: () => undefined,
      console,
      performance: { now: () => 0 },
      setInterval: () => 0,
      setTimeout: (callback: () => void) => {
        timers.push(callback);
        return timers.length;
      },
      String,
      Uint8Array,
      window,
    };
    runInNewContext(bridgeScript(core, gameName), context);
    window.EJS_emulator = emulator;
    const kinds = () => messages.map((message) => message.kind);
    const send = (kind: string, data?: Uint8Array, extra: Record<string, unknown> = {}) =>
      onMessage?.({
        source: parent,
        data: { gameId: gameName, kind, source: "rom-weaver-emulator", ...(data ? { data } : {}), ...extra },
      });
    const startGame = () => emulator.startGame();
    const gameStart = () => {
      emulator.started = true;
      (context.EJS_onGameStart as () => void)();
    };
    const takeSave = () => (window.__romWeaverTakeSave as () => Record<string, unknown> | null)();
    const runNextTimer = () => {
      const callback = timers.shift();
      if (!callback) throw new Error("No timer is due");
      callback();
    };
    return {
      calls,
      emulator,
      files,
      gameStart,
      kinds,
      messages,
      runNextTimer,
      send,
      setState: (next: Uint8Array | null) => {
        state = next;
      },
      startGame,
      takeSave,
    };
  };

  it("stages a 32X .srm before startGame and replaces a stale one", () => {
    const path = "/data/saves/PicoDrive/240pSuite_32X_1.0.srm";
    const { calls, emulator, files, gameStart, kinds, send, startGame } = runBridge("sega32x", {
      existingFiles: [path],
      fileName: "240pSuite_32X_1.0.32x",
    });
    startGame();
    expect(calls).toEqual([]);
    expect(kinds()).toEqual(["request-load-sram"]);
    send("load-sram", new Uint8Array([1, 2, 3]));
    expect(calls).toEqual([`mkdir:/data/saves/PicoDrive`, `unlink:${path}`, `write:${path}`, "startGame"]);
    expect(emulator.startGameCalls).toBe(1);
    expect(Array.from(files.get(path) ?? [])).toEqual([1, 2, 3]);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started", "sram-loaded"]);
  });

  it.each(["segaMD", "segaMS"] as const)("stages a %s save before boot when PicoDrive is selected", (core) => {
    const path = "/data/saves/PicoDrive/game.srm";
    const { calls, emulator, files, gameStart, kinds, send, startGame } = runBridge(core, {
      fileName: "game.md",
      selectedCore: "picodrive",
    });
    startGame();
    expect(calls).toEqual([]);
    expect(kinds()).toEqual(["request-load-sram"]);
    send("load-sram", new Uint8Array([1, 2, 3]));
    expect(calls).toEqual([`mkdir:/data/saves/PicoDrive`, `write:${path}`, "startGame"]);
    expect(emulator.startGameCalls).toBe(1);
    expect(Array.from(files.get(path) ?? [])).toEqual([1, 2, 3]);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started", "sram-loaded"]);
  });

  it("leaves a Mega Drive game on Genesis Plus GX on the ordinary post-start save path", () => {
    const { calls, gameStart, kinds, startGame } = runBridge("segaMD", {
      fileName: "game.md",
      selectedCore: "genesis_plus_gx",
    });
    startGame();
    expect(calls).toEqual(["startGame"]);
    expect(kinds()).toEqual([]);
    gameStart();
    expect(kinds()).toEqual(["game-started", "request-load-sram"]);
  });

  it("removes a stale staged save when the game has none", () => {
    const path = "/data/saves/PicoDrive/240pSuite_32X_1.0.srm";
    const { calls, emulator, files, gameStart, kinds, send, startGame } = runBridge("sega32x", {
      existingFiles: [path],
      fileName: "240pSuite_32X_1.0.32x",
    });
    startGame();
    send("load-sram");
    expect(calls).toEqual([`mkdir:/data/saves/PicoDrive`, `unlink:${path}`, "startGame"]);
    expect(emulator.startGameCalls).toBe(1);
    expect(files.has(path)).toBe(false);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started"]);
  });

  it("stages a Neo Geo Pocket .flash save and reads changes live from getState", () => {
    const path = "/data/saves/Beetle NeoPop/asteroids.flash";
    const saved = ngpFlash([[1, 2, 3, 4]]);
    const changed = ngpFlash([
      [5, 6],
      [7, 8, 9],
    ]);
    const state = (flash: Uint8Array) => mednafenState([{ name: "FLSH", fields: [["flashdata", flash]] }]);
    const { emulator, files, gameStart, kinds, send, setState, startGame, takeSave } = runBridge("ngp", {
      fileName: "asteroids.ngp",
    });
    startGame();
    expect(kinds()).toEqual(["request-load-sram"]);
    expect(emulator.startGameCalls).toBe(0);
    send("load-sram", saved);
    expect(emulator.startGameCalls).toBe(1);
    expect(Array.from(files.get(path) ?? [])).toEqual([...saved]);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started", "sram-loaded"]);
    setState(state(changed));
    const message = takeSave();
    expect(message).toMatchObject({ kind: "save-sram" });
    expect(Array.from(message?.data as Uint8Array)).toEqual([...changed]);
  });

  it("posts live Neo Geo Pocket flash changes from the save check", () => {
    const saved = ngpFlash([[1]]);
    const changed = ngpFlash([[2, 3]]);
    const { gameStart, messages, runNextTimer, send, setState, startGame } = runBridge("ngp", {
      fileName: "asteroids.ngp",
    });
    startGame();
    send("load-sram", saved);
    gameStart();
    setState(mednafenState([{ name: "FLSH", fields: [["flashdata", changed]] }]));
    runNextTimer();
    const saves = messages.filter((message) => message.kind === "save-sram");
    expect(saves).toHaveLength(1);
    expect(Array.from(saves[0]?.data as Uint8Array)).toEqual([...changed]);
  });

  it("stages the .flash under the game name when EmulatorJS has no file name", () => {
    const { files, gameStart, kinds, send, startGame } = runBridge("ngp", { gameName: "abc" });
    startGame();
    send("load-sram", ngpFlash([[1]]));
    expect(files.has("/data/saves/Beetle NeoPop/abc.flash")).toBe(true);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started", "sram-loaded"]);
  });

  it("rejects an invalid Neo Geo Pocket flash before start and keeps saveLoaded false", () => {
    const path = "/data/saves/Beetle NeoPop/asteroids.flash";
    const { calls, emulator, files, gameStart, kinds, messages, send, setState, startGame, takeSave } = runBridge(
      "ngp",
      {
        existingFiles: [path],
        fileName: "asteroids.ngp",
      },
    );
    startGame();
    send("load-sram", new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]));
    expect(calls).toEqual([`mkdir:/data/saves/Beetle NeoPop`, `unlink:${path}`, "startGame"]);
    expect(emulator.startGameCalls).toBe(1);
    expect(files.has(path)).toBe(false);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started", "sram-load-failed"]);
    // A newly initialized flash header must not overwrite the stored save after a failed load.
    setState(mednafenState([{ name: "FLSH", fields: [["flashdata", ngpFlash([[9]])]] }]));
    expect(takeSave()).toBeNull();
    send("visibility-pause");
    expect(messages.filter((message) => message.kind === "save-sram")).toEqual([]);
  });

  it("reports a pre-boot save that cannot be staged as failed and does not overwrite the stored save", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => error.mockRestore());
    const { calls, emulator, gameStart, kinds, messages, send, startGame, takeSave } = runBridge("sega32x", {
      fileName: "240pSuite_32X_1.0.32x",
      writeError: new Error("disk full"),
    });
    startGame();
    send("load-sram", new Uint8Array([1, 2, 3]));
    expect(calls).toEqual(["mkdir:/data/saves/PicoDrive", "startGame"]);
    expect(emulator.startGameCalls).toBe(1);
    gameStart();
    expect(kinds()).toEqual(["request-load-sram", "game-started", "sram-load-failed"]);
    expect(takeSave()).toBeNull();
    send("visibility-pause");
    expect(messages.filter((message) => message.kind === "save-sram")).toEqual([]);
  });

  it("posts live Neo Geo Pocket flash changes when the view hides", () => {
    const saved = ngpFlash([[1]]);
    const changed = ngpFlash([[2, 3]]);
    const { gameStart, messages, send, setState, startGame } = runBridge("ngp", { fileName: "asteroids.ngp" });
    startGame();
    send("load-sram", saved);
    gameStart();
    setState(mednafenState([{ name: "FLSH", fields: [["flashdata", changed]] }]));
    send("visibility-pause");
    const saves = messages.filter((message) => message.kind === "save-sram");
    expect(saves).toHaveLength(1);
    expect(Array.from(saves[0]?.data as Uint8Array)).toEqual([...changed]);
  });
});

describe("CHD pass-through cores", () => {
  it("passes a CHD to the cores whose reader handles it", () => {
    expect(coreReadsChd("psx")).toBe(true);
    expect(coreReadsChd("segaMD")).toBe(true);
  });

  it("extracts a Saturn CHD because yabause has no CHD reader", () => {
    expect(coreReadsChd("segaSaturn")).toBe(false);
  });

  it("extracts a CHD for every other core", () => {
    expect(coreReadsChd("psp")).toBe(false);
    expect(coreReadsChd(undefined)).toBe(false);
  });
});

describe("isFdsGame", () => {
  it("flags Famicom Disk System images by platform or extension", () => {
    expect(isFdsGame({ fileName: "game.bin", platform: "Nintendo Famicom Disk System" })).toBe(true);
    expect(isFdsGame({ fileName: "GAME.FDS" })).toBe(true);
  });

  it("leaves cartridge systems alone", () => {
    expect(isFdsGame({ fileName: "game.nes", platform: "Nintendo Entertainment System" })).toBe(false);
    expect(isFdsGame({ fileName: "game.sfc" })).toBe(false);
  });
});

describe("hasFdsDiskSignature", () => {
  const disk = (headerBytes: number) => {
    const bytes = new Uint8Array(headerBytes + 64);
    bytes.set([1, ...new TextEncoder().encode("*NINTENDO-HVC*")], headerBytes);
    return new Blob([bytes]);
  };

  it("finds the disk marker with and without the FDS header", async () => {
    expect(await hasFdsDiskSignature(disk(0))).toBe(true);
    expect(await hasFdsDiskSignature(disk(16))).toBe(true);
  });

  it("ignores other images", async () => {
    expect(await hasFdsDiskSignature(new Blob([new Uint8Array(128)]))).toBe(false);
    expect(await hasFdsDiskSignature(new Blob(["NES\x1a"]))).toBe(false);
  });
});
