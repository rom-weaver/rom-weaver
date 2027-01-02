import { describe, expect, it } from "vitest";
import { n64OrderExtension, romFileName, romHeaderActions } from "../../src/lib/rom-header/rom-header-actions.ts";
import type { RomHeaderInfo } from "../../src/wasm/generated/rom-weaver-rust-types.d.ts";

const info = (fields: Partial<RomHeaderInfo> & Pick<RomHeaderInfo, "system">): RomHeaderInfo => ({
  header_offset: 0,
  system_name: fields.system,
  ...fields,
});

describe("romHeaderActions", () => {
  it("offers to remove a SNES copier header and names the copy .sfc", () => {
    const actions = romHeaderActions(
      info({
        removable_header: { bytes: 512, kept_by_default: false, kind: "snes-copier", nsrt: false },
        system: "snes",
      }),
      "Game.smc",
    );
    expect(actions).toEqual([{ edit: { tool: "remove" }, id: "header-remove", outputName: "Game.sfc" }]);
  });

  const copierHeader = { bytes: 512, kept_by_default: false, kind: "snes-copier", nsrt: false } as const;

  it.each([
    ["Game.SFC", copierHeader, "Game (no header).SFC"],
    ["Game.sfc", copierHeader, "Game (no header).sfc"],
    ["", copierHeader, "rom.sfc"],
    ["Game.SMC", undefined, "Game (header).SMC"],
    ["", undefined, "rom.smc"],
  ])("names the copy of %j apart from the input", (fileName, removable_header, expected) => {
    const actions = romHeaderActions(info({ removable_header, system: "snes" }), fileName);
    expect(actions.map((action) => action.outputName)).toEqual([expected]);
  });

  it("names the copy of an unnamed ROM", () => {
    const wrong = info({ checksum: { expected: "0x1234", stored: "0x0000", valid: false }, system: "game-boy" });
    expect(romHeaderActions(wrong, "").map((action) => action.outputName)).toEqual(["rom (fixed checksum)"]);
  });

  it("keeps the extension when the copy would take the input's own name", () => {
    const actions = romHeaderActions(
      info({ removable_header: { bytes: 16, kept_by_default: true, kind: "ines", nsrt: false }, system: "nes" }),
      "Game.nes",
    );
    expect(actions.map((action) => action.outputName)).toEqual(["Game (no header).nes"]);
  });

  it("offers a blank copier header for a headerless SNES ROM", () => {
    expect(romHeaderActions(info({ system: "snes" }), "Game.sfc")).toEqual([
      { edit: { blank: "snes", tool: "add" }, id: "header-add", outputName: "Game.smc" },
    ]);
  });

  it("offers no blank copier header for a file sized like it already has one", () => {
    expect(romHeaderActions(info({ has_copier_header_size: true, system: "snes" }), "Game.fig")).toEqual([]);
  });

  it.each([
    ["Game.sfc.gz", "game.sfc-2", "Game.sfc"],
    ["Game.sfc.ZST", "Game.sfc", "Game.sfc"],
    ["roms.tar.gz", "inner.sfc", "inner.sfc"],
    ["roms.zip", "inner.sfc", "inner.sfc"],
    ["Game.gz.sfc", "inner.sfc", "inner.sfc"],
    ["Game.sfc", undefined, "Game.sfc"],
  ])("names the ROM read from %s (inner %s) %s", (fileName, extractedName, expected) => {
    expect(romFileName(fileName, extractedName)).toBe(expected);
  });

  it("offers a checksum fix only when the checksum is wrong", () => {
    const wrong = info({ checksum: { expected: "0x1234", stored: "0x0000", valid: false }, system: "game-boy" });
    const right = info({ checksum: { stored: "0x1234", valid: true }, system: "game-boy" });
    expect(romHeaderActions(wrong, "Game.gb")).toEqual([
      { edit: { tool: "repair" }, id: "repair-checksum", outputName: "Game (fixed checksum).gb" },
    ]);
    expect(romHeaderActions(right, "Game.gb")).toEqual([]);
  });

  it("offers the two other byte orders for an N64 ROM", () => {
    const actions = romHeaderActions(info({ byte_order: "byte-swapped", system: "n64" }), "Game.v64");
    expect(actions).toEqual([
      { edit: { to: "z64", tool: "n64-byte-order" }, id: "n64-byte-order-z64", outputName: "Game.z64" },
      { edit: { to: "n64", tool: "n64-byte-order" }, id: "n64-byte-order-n64", outputName: "Game.n64" },
    ]);
  });
});

describe("romHeaderActions byte orders", () => {
  it("offers none without an N64 ROM of a known order", () => {
    expect(romHeaderActions(info({ system: "n64" }), "Game.n64")).toEqual([]);
    expect(romHeaderActions(info({ byte_order: "big-endian", system: "nes" }), "Game.nes")).toEqual([]);
  });
});

describe("n64OrderExtension", () => {
  it("names each byte order by its file extension", () => {
    expect(n64OrderExtension("big-endian")).toBe("z64");
    expect(n64OrderExtension("byte-swapped")).toBe("v64");
    expect(n64OrderExtension("little-endian")).toBe("n64");
    expect(n64OrderExtension(undefined)).toBeUndefined();
  });
});
