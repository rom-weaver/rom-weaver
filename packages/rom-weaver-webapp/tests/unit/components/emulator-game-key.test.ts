import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readEmulatorGameKey } from "../../../src/public/react/components/emulator-game-key.ts";

// Every ROM here is made up: only the header fields that name a game are filled in.
const text = (value: string) => Uint8Array.from(value, (character) => character.charCodeAt(0));

const rom = (size: number, fields: Record<number, string | number[]>) => {
  const bytes = new Uint8Array(size);
  for (const [offset, value] of Object.entries(fields)) {
    bytes.set(typeof value === "string" ? text(value) : value, Number(offset));
  }
  return bytes;
};

const key = (core: string, bytes: Uint8Array<ArrayBuffer>, gameCode?: string) =>
  readEmulatorGameKey({ blob: new Blob([bytes]), core, gameCode });

it.each([
  ["gba", 0xac],
  ["nds", 0x0c],
])("gives every region of a %s game one key", async (core, offset) => {
  await expect(key(core, rom(0x200, { [offset]: "AXVE" }))).resolves.toBe(`${core}:AXV`);
  await expect(key(core, rom(0x200, { [offset]: "AXVP" }))).resolves.toBe(`${core}:AXV`);
  await expect(key(core, rom(0x200, { [offset]: "AXPE" }))).resolves.toBe(`${core}:AXP`);
});

it("finds no key in a homebrew or cut-off ROM", async () => {
  await expect(key("nds", rom(0x200, { 0x0c: "####" }))).resolves.toBeUndefined();
  await expect(key("gba", rom(0x200, {}))).resolves.toBeUndefined();
  for (const core of [
    "gb",
    "gba",
    "n64",
    "nds",
    "psx",
    "segaGG",
    "segaMD",
    "segaMS",
    "segaSaturn",
    "snes",
    "dolphin",
  ]) {
    await expect(key(core, rom(8, {}))).resolves.toBeUndefined();
  }
});

it("finds no key for a system whose ROMs name no game", async () => {
  await expect(key("nes", rom(0x200, { 0: "NES\x1a" }))).resolves.toBeUndefined();
});

it("reads an N64 code in each byte order", async () => {
  const big = rom(0x40, { 0: [0x80, 0x37, 0x12, 0x40], 0x3b: "NSME" });
  const reorder = (swap: number) => Uint8Array.from(big, (_, index) => big[index ^ swap] ?? 0);
  for (const bytes of [big, reorder(1), reorder(3)]) await expect(key("n64", bytes)).resolves.toBe("n64:NSM");
});

it("reads a Game Boy title, and leaves the region out of a Color header", async () => {
  await expect(key("gb", rom(0x150, { 0x134: "MADE UP GAME 16C" }))).resolves.toBe("gb:MADE UP GAME 16C");
  await expect(key("gb", rom(0x150, { 0x134: "MADE UP", 0x143: [0x80] }))).resolves.toBe("gb:MADE UP");
  const withCode = (letter: string) => rom(0x150, { 0x134: `MADEUP_GAMEAXY${letter}`, 0x143: [0xc0] });
  await expect(key("gb", withCode("E"))).resolves.toBe("gb:MADEUP_GAME:AXY");
  await expect(key("gb", withCode("P"))).resolves.toBe("gb:MADEUP_GAME:AXY");
});

it("reads a SNES title at each map's header, with or without a copier header", async () => {
  const header = { title: "MADE UP SNES GAME    ", checksum: [0x34, 0x12, 0xcb, 0xed] };
  for (const [size, base] of [
    [0x10000, 0x7fc0],
    [0x10000, 0xffc0],
    [0x10200, 0x7fc0 + 512],
  ] as const) {
    const bytes = rom(size, { [base]: header.title, [base + 0x1c]: header.checksum });
    await expect(key("snes", bytes)).resolves.toBe("snes:MADE UP SNES GAME");
  }
  await expect(key("snes", rom(0x10000, { 0x7fc0: header.title }))).resolves.toBeUndefined();
});

it("reads a Mega Drive serial without its revision", async () => {
  const serial = (value: string) => rom(0x200, { 0x100: "SEGA MEGA DRIVE ", 0x180: value });
  await expect(key("segaMD", serial("GM 00001234-00"))).resolves.toBe("segaMD:GM00001234");
  await expect(key("segaMD", serial("GM 00001234-01"))).resolves.toBe("segaMD:GM00001234");
  await expect(key("segaMD", serial("GM 00000000-00"))).resolves.toBeUndefined();
});

it("reads a Sega 32X serial like a Mega Drive serial", async () => {
  const bytes = rom(0x200, { 0x100: "SEGA 32X        ", 0x180: "GM 00001234-00" });
  await expect(key("sega32x", bytes)).resolves.toBe("sega32x:GM00001234");
  await expect(key("sega32x", rom(8, {}))).resolves.toBeUndefined();
});

it("reads a Master System or Game Gear product code", async () => {
  const cartridge = (code: number[]) => rom(0x8000, { 0x7ff0: "TMR SEGA", 0x7ffc: code });
  await expect(key("segaMS", cartridge([0x26, 0x70, 0x21]))).resolves.toBe("segaMS:027026");
  await expect(key("segaGG", cartridge([0, 0, 0x01]))).resolves.toBeUndefined();
});

const directoryRecord = (name: string, sector: number, length: number) => {
  const record = new Uint8Array(33 + name.length + ((name.length + 1) % 2));
  const view = new DataView(record.buffer);
  record[0] = record.length;
  view.setUint32(2, sector, true);
  view.setUint32(10, length, true);
  record[32] = name.length;
  record.set(text(name), 33);
  return [...record];
};

const playStationIso = (config: string) =>
  rom(24 * 2048, {
    [16 * 2048]: "\x01CD001",
    [16 * 2048 + 156]: directoryRecord("\0", 18, 2048),
    [18 * 2048]: [...directoryRecord("\0", 18, 2048), ...directoryRecord("SYSTEM.CNF;1", 20, config.length)],
    [20 * 2048]: config,
  });

const toRawSectors = (iso: Uint8Array, mode: 1 | 2) => {
  const raw = new Uint8Array((iso.length / 2048) * 2352);
  for (let sector = 0; sector < iso.length / 2048; sector += 1) {
    const at = sector * 2352;
    raw.fill(0xff, at + 1, at + 11);
    raw[at + 15] = mode;
    raw.set(iso.subarray(sector * 2048, (sector + 1) * 2048), at + (mode === 2 ? 24 : 16));
  }
  return raw;
};

it("reads the PlayStation code of a plain and a raw disc image", async () => {
  const iso = playStationIso("BOOT = cdrom:\\SLUS_999.01;1\r\nTCB = 4\r\n");
  for (const image of [iso, toRawSectors(iso, 1), toRawSectors(iso, 2)]) {
    await expect(key("psx", image)).resolves.toBe("psx:SLUS-99901");
  }
  await expect(key("psx", playStationIso("BOOT = cdrom:\\PSX.EXE;1\r\n"))).resolves.toBeUndefined();
});

it("uses the code that the engine read from a compressed disc", async () => {
  await expect(key("psx", rom(8, {}), "SLUS-99901")).resolves.toBe("psx:SLUS-99901");
  await expect(key("dolphin", rom(8, {}), "GRWE01")).resolves.toBe("dolphin:GRW");
  await expect(key("dolphin", rom(8, {}), "GRWP01")).resolves.toBe("dolphin:GRW");
});

it("reads the product number of a Saturn disc", async () => {
  const system = rom(2048, { 0: "SEGA SEGASATURN SEGA TP T-999   T-99901G  V1.000" });
  await expect(key("segaSaturn", system)).resolves.toBe("segaSaturn:T-99901G");
  await expect(key("segaSaturn", toRawSectors(system, 1))).resolves.toBe("segaSaturn:T-99901G");
});

it("names one game for the test game and its hack, which have different bytes", async () => {
  const [original, hack] = ["moon-keep", "moon-keep-hard-mode"].map((name) =>
    Uint8Array.from(readFileSync(new URL(`../../fixtures/save-offer/${name}.gb`, import.meta.url))),
  );
  if (!(original && hack)) throw new Error("the test games are missing");
  expect(original).not.toEqual(hack);
  await expect(key("gb", original)).resolves.toBe("gb:MOONKEEP");
  await expect(key("gb", hack)).resolves.toBe("gb:MOONKEEP");
});
