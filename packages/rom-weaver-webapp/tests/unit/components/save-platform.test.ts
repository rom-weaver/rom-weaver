import { describe, expect, it } from "vitest";
import { platformLabel, profileFitsSaveSize } from "../../../src/webapp/components/save-platform.ts";
import type { SaveGameDefinition } from "../../../src/wasm/generated/rom-weaver-rust-types.d.ts";

const game = (platform: string, save_format: string, sizes: number[]) =>
  ({ platform, save_format, supported_save_sizes: sizes }) as unknown as SaveGameDefinition;

const COMBINED = 296960;
const MPK = 131072;

describe("profileFitsSaveSize", () => {
  it("matches a listed size for any platform", () => {
    expect(profileFitsSaveSize(game("gba", "gba_flash_128k", [131072]), 131072)).toBe(true);
    expect(profileFitsSaveSize(game("gba", "gba_flash_128k", [131072]), COMBINED)).toBe(false);
  });

  it.each([512, 2048, 32768, 131072])("lists an N64 game saving to a %i byte device in a combined .srm", (size) => {
    expect(profileFitsSaveSize(game("nintendo-64", "n64_x", [size]), COMBINED)).toBe(true);
    expect(profileFitsSaveSize(game("n64", "n64_x", [size]), COMBINED)).toBe(true);
  });

  it("lists Controller Pak games in a combined .srm and a 4-pak .mpk", () => {
    const pak = game("nintendo-64", "n64_controller_pak_32k", [32768]);
    expect(profileFitsSaveSize(pak, COMBINED)).toBe(true);
    expect(profileFitsSaveSize(pak, MPK)).toBe(true);
  });

  it("keeps non-pak N64 games and other platforms out of a .mpk or combined file they cannot hold", () => {
    expect(profileFitsSaveSize(game("nintendo-64", "n64_sram_32k", [32768]), 262144)).toBe(false);
    expect(profileFitsSaveSize(game("nintendo-64", "n64_sram_32k", [32768]), 65536)).toBe(false);
    expect(profileFitsSaveSize(game("nintendo-64", "n64_odd", [1234]), COMBINED)).toBe(false);
    expect(profileFitsSaveSize(game("snes", "snes_sram", [32768]), COMBINED)).toBe(false);
    expect(profileFitsSaveSize(game("snes", "snes_sram", [32768]), MPK)).toBe(false);
  });
});

describe("platformLabel", () => {
  it("names catalog platforms and upper-cases unknown ids", () => {
    expect(platformLabel("nintendo-64")).toBe("Nintendo 64");
    expect(platformLabel("playstation")).toBe("PlayStation");
    expect(platformLabel("sega-32x")).toBe("Sega 32X");
    expect(platformLabel("zx")).toBe("ZX");
  });
});
