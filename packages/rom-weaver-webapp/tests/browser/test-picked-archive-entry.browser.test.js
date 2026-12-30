import { createElement } from "react";
import { expect, test } from "vitest";
import { loadEmulatorRom, releaseLoadedEmulatorRom } from "../../src/public/react/components/emulator-load-rom.ts";
import { CreatePatchForm } from "../../src/public/react/create-patch-form.tsx";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import { setTestOriginalHandler, testOriginal } from "../../src/public/react/test-original.ts";
import {
  clickCandidateSelectionOption,
  installPatcherTestHooks,
  mount,
  selectFileInput,
  zipEntriesToFile,
} from "./patcher-test-shared.js";

installPatcherTestHooks();

const zipOfTwoRoms = () =>
  zipEntriesToFile(
    ["a.nes", "b.nes"].map((fileName, index) => ({
      file: new File([new Uint8Array(32784).fill(index + 1)], fileName),
      fileName,
    })),
    "two-roms.zip",
  );

test.each([
  ["Apply", ApplyPatchForm, "rom-weaver-input-file-unified"],
  ["Create", CreatePatchForm, "patch-builder-input-file-unified"],
])("Test on %s plays the ROM picked from the archive", { timeout: 180000 }, async (_page, Form, inputId) => {
  const handed = [];
  const unregister = setTestOriginalHandler((files) => handed.push(...files));
  try {
    mount(createElement(Form));
    await expect.poll(() => document.getElementById(inputId)).not.toBeNull();
    selectFileInput(document.getElementById(inputId), await zipOfTwoRoms());
    await clickCandidateSelectionOption("b.nes");

    await expect.poll(() => document.querySelector(".test-original"), { timeout: 60000 }).not.toBeNull();
    document.querySelector(".test-original").click();
    await expect.poll(() => handed.length).toBe(1);

    const loaded = await loadEmulatorRom(handed[0], handed[0].name);
    try {
      expect(loaded.fileName).toBe("b.nes");
    } finally {
      releaseLoadedEmulatorRom(loaded);
    }
  } finally {
    unregister();
  }
});

const fileOf = (name, bytes) => ({ file: new File([bytes], name.split("/").pop()), fileName: name });
const nesEntry = (name, fill) => fileOf(name, new Uint8Array(32784).fill(fill));
// A raw MODE1/2352 track with its cue sheet.
const discEntries = (name, fill) => [
  fileOf(`${name}.cue`, `FILE "${name}.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n`),
  fileOf(`${name}.bin`, new Uint8Array(2352 * 32).fill(fill)),
];
const sha1Of = async (blob) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", await blob.arrayBuffer())), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

const nesBytes = (fill) => new Blob([new Uint8Array(32784).fill(fill)]);

const expectPlayed = async (source, bytes) => {
  const loaded = await loadEmulatorRom(source, source.name);
  try {
    expect(await sha1Of(loaded.blob)).toBe(await sha1Of(bytes));
  } finally {
    releaseLoadedEmulatorRom(loaded);
  }
};

test.each([
  { entries: ["EU/game.nes", "US/game.nes"], label: "the second of two same-named entries", pick: "US/game.nes" },
  { entries: ["game.nes", "game [b].nes"], label: "a name with brackets", pick: "game [b].nes" },
])("Test on Create plays $label", { timeout: 180000 }, async ({ entries, pick }) => {
  const handed = [];
  const unregister = setTestOriginalHandler((files) => handed.push(...files));
  try {
    mount(createElement(CreatePatchForm));
    const inputId = "patch-builder-input-file-unified";
    await expect.poll(() => document.getElementById(inputId)).not.toBeNull();
    const zip = await zipEntriesToFile(
      entries.map((name, index) => nesEntry(name, index + 1)),
      "picks.zip",
    );
    selectFileInput(document.getElementById(inputId), zip);
    await clickCandidateSelectionOption(pick);

    await expect.poll(() => document.querySelector(".test-original"), { timeout: 60000 }).not.toBeNull();
    document.querySelector(".test-original").click();
    await expect.poll(() => handed.length).toBe(1);
    await expectPlayed(handed[0], nesBytes(2));
  } finally {
    unregister();
  }
});

// The pick goes straight to `testOriginal` here: Create offers no Test for a `.bin` track, and staging asks
// again for a name that is also a pattern for its sibling.
test.each([
  {
    bytes: new Blob([new Uint8Array(2352 * 32).fill(2)]),
    entries: [...discEntries("Disc 1", 1), ...discEntries("Disc 2", 2)],
    label: "the second cue/bin disc",
  },
  {
    bytes: nesBytes(2),
    entries: [nesEntry("game1.nes", 1), nesEntry("game[1].nes", 2)],
    entryPath: "game[1].nes",
    label: "a bracket name that also matches its sibling",
  },
])("Test plays $label", { timeout: 180000 }, async ({ bytes, entries, entryPath }) => {
  const zip = await zipEntriesToFile(entries, "picks.zip");
  await testOriginal(zip, { sha1: await sha1Of(bytes), ...(entryPath ? { entryPath } : {}) });
  await expectPlayed(zip, bytes);
});

test.each([
  ["beside", false],
  ["inside", true],
])("Test on Create plays a ROM %s a nested ZIP", { timeout: 180000 }, async (_label, nested) => {
  const rom = nesEntry("game.nes", 3);
  const inner = await zipEntriesToFile(nested ? [rom] : [fileOf("readme.txt", "extras")], "extras.zip");
  const entries = [fileOf("extras.zip", inner)];
  if (!nested) entries.unshift(rom);
  const zip = await zipEntriesToFile(entries, "release.zip");
  const handed = [];
  const unregister = setTestOriginalHandler((files) => handed.push(...files));
  try {
    mount(createElement(CreatePatchForm));
    const inputId = "patch-builder-input-file-unified";
    await expect.poll(() => document.getElementById(inputId)).not.toBeNull();
    selectFileInput(document.getElementById(inputId), zip);
    await expect.poll(() => document.querySelector(".test-original"), { timeout: 60000 }).not.toBeNull();
    document.querySelector(".test-original").click();
    await expect.poll(() => handed.length).toBe(1);
    await expectPlayed(handed[0], rom.file);
  } finally {
    unregister();
  }
});
