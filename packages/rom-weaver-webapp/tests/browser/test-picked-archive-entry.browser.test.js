import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { buildPbp, buildPbpDiscBytes } from "../wasm/pbp-fixture.mjs";
import { createElement, useState } from "react";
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
      expect(loaded.checksum).toBe(await sha1Of(nesBytes(2)));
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

const discEntry = async (name, seed) => {
  const bytes = buildPbpDiscBytes(64, seed);
  // Mode 2 sector headers and a PlayStation volume descriptor make Apply offer Test.
  for (let i = 0; i < 64; i++) {
    const sector = bytes.subarray(i * 2352, (i + 1) * 2352);
    sector.fill(0, 0, 24);
    sector.fill(255, 1, 11);
    sector[15] = 2;
  }
  bytes.set(new TextEncoder().encode("\x01CD001\x01 PLAYSTATION"), 16 * 2352 + 24);
  if (name.endsWith(".pbp")) return fileOf(name, buildPbp([{ discId: "SLUS99999", iso: bytes }]));
  const { output } = await browserRuntime.compression.create({
    format: "chd",
    outputName: name,
    romSpecific: {
      chd: {
        imageFiles: [{ fileName: "disc.bin", source: new File([bytes], "disc.bin") }],
        mode: "cd",
        sourceMode: "cd",
      },
    },
    source: new File(['FILE "disc.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n'], "disc.cue"),
  });
  try {
    return fileOf(name, await (await browserRuntime.publicOutput.getBlob(output)).arrayBuffer());
  } finally {
    await output.dispose();
  }
};

test.each([
  [["A.chd", "B.chd"], "B.chd"],
  [["A.chd", "B.nes"], "A.chd"],
  [["A.chd", "B.nes"], "B.nes"],
  [["A.chd"], "A.chd"],
  [["A.pbp", "B.pbp"], "B.pbp"],
])("Apply with %j plays %s", { timeout: 180000 }, async (names, pick) => {
  const entries = [];
  for (const name of names)
    entries.push(name.endsWith(".nes") ? nesEntry(name, 2) : await discEntry(name, entries.length + 1));
  const expected = entries.find((entry) => entry.fileName === pick).file;
  const handed = [];
  const unregister = setTestOriginalHandler((files) => handed.push(...files));
  try {
    mount(createElement(ApplyPatchForm));
    const inputId = "rom-weaver-input-file-unified";
    await expect.poll(() => document.getElementById(inputId)).not.toBeNull();
    selectFileInput(document.getElementById(inputId), await zipEntriesToFile(entries, "games.zip"));
    if (names.length > 1) {
      await clickCandidateSelectionOption(pick);
    }
    await expect.poll(() => document.querySelector(".test-original"), { timeout: 60000 }).not.toBeNull();
    document.querySelector(".test-original").click();
    await expect.poll(() => handed.length).toBe(1);
    const standalone = await loadEmulatorRom(expected, expected.name);
    try {
      const played = await loadEmulatorRom(handed[0], handed[0].name);
      try {
        expect(played.checksum).toBe(standalone.checksum);
      } finally {
        releaseLoadedEmulatorRom(played);
      }
    } finally {
      releaseLoadedEmulatorRom(standalone);
    }
  } finally {
    unregister();
  }
});

test.each(["pick", "cancel", "one ROM and text"])("Emulator archive drop: %s", { timeout: 90000 }, async (action) => {
  mount(createElement(EmulatorTestView));
  const input = () => document.getElementById("emulator-test-file-input");
  await expect.poll(input).not.toBeNull();
  const zip =
    action === "one ROM and text"
      ? await zipEntriesToFile([fileOf("readme.txt", "hello"), nesEntry("b.nes", 2)], "one.zip")
      : await zipOfTwoRoms();
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(zip);
  input().dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  const dialog = () => document.querySelector(".select-modal");
  try {
    if (action !== "one ROM and text") {
      await expect.poll(() => dialog()?.textContent ?? "", { timeout: 10000 }).toContain("b.nes");
      expect(dialog().textContent).toContain("a.nes");
      if (action === "cancel") {
        dialog().querySelector(".dlg-x").click();
        await expect.poll(() => dialog() === null && input()?.disabled === false).toBe(true);
        expect(document.body.textContent).not.toContain("Could not load");
        expect(getEmulatorSessionState().entries).toHaveLength(0);
        return;
      }
      await clickCandidateSelectionOption("b.nes");
    }
    const checksum = await sha1Of(nesBytes(2));
    await expect.poll(() => getEmulatorSessionState().entries[0]?.checksum, { timeout: 10000 }).toBe(checksum);
    expect(dialog()).toBeNull();
  } finally {
    for (const entry of getEmulatorSessionState().entries) disposeEntry(entry.id);
  }
});

const dropOnEmulator = (file) => {
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  const input = document.getElementById("emulator-test-file-input");
  input.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
};

test("Emulator drops the first archive's dialog when a second archive is dropped", { timeout: 90000 }, async () => {
  // A drop outside the drop zone reaches the view as `pageDrop`, even with its dialog open.
  let setPageDrop;
  const Host = () => {
    const [pageDrop, set] = useState(null);
    setPageDrop = set;
    return createElement(EmulatorTestView, { pageDrop });
  };
  mount(createElement(Host));
  await expect.poll(() => document.getElementById("emulator-test-file-input")).not.toBeNull();
  const dialog = () => document.querySelector(".select-modal");
  // The engine waits on the first dialog, so both archives MUST be built before it opens.
  const second = await zipEntriesToFile([nesEntry("c.nes", 3), nesEntry("d.nes", 4)], "second.zip");
  dropOnEmulator(await zipOfTwoRoms());
  await expect.poll(() => dialog()?.textContent ?? "", { timeout: 10000 }).toContain("b.nes");
  setPageDrop({ id: 1, files: [second] });
  try {
    await expect.poll(() => dialog()?.textContent ?? "", { timeout: 10000 }).toContain("d.nes");
    expect(dialog().textContent).not.toContain("b.nes");
    await clickCandidateSelectionOption("d.nes");
    const checksum = await sha1Of(nesBytes(4));
    await expect.poll(() => getEmulatorSessionState().entries[0]?.checksum, { timeout: 10000 }).toBe(checksum);
    expect(dialog()).toBeNull();
  } finally {
    for (const entry of getEmulatorSessionState().entries) disposeEntry(entry.id);
  }
});

test("Emulator reports a ZIP of patches as having no ROM, without asking", { timeout: 90000 }, async () => {
  mount(createElement(EmulatorTestView));
  await expect.poll(() => document.getElementById("emulator-test-file-input")).not.toBeNull();
  const patches = ["one.ips", "two.ips"].map((name) => fileOf(name, "PATCHEOF"));
  dropOnEmulator(await zipEntriesToFile(patches, "patches.zip"));
  const dialog = () => document.querySelector(".select-modal");
  const alert = () => document.querySelector('[role="alert"]')?.textContent ?? "";
  await expect.poll(() => Boolean(alert() || dialog()), { timeout: 30000 }).toBe(true);
  expect(dialog()).toBeNull();
  expect(alert()).toContain("The archive did not produce any files for EmulatorJS.");
  expect(getEmulatorSessionState().entries).toHaveLength(0);
});

test("Emulator offers a cue sheet and its track as one game", async () => {
  mount(createElement(EmulatorTestView));
  const input = () => document.getElementById("emulator-test-file-input");
  await expect.poll(input).not.toBeNull();
  const zip = await zipEntriesToFile(
    [...discEntries("Disc", 1), nesEntry("other.nes", 2), fileOf("readme.txt", "notes")],
    "games.zip",
  );
  selectFileInput(input(), zip);
  const tree = () => document.querySelector(".select-modal .seltree");
  await expect.poll(() => tree()?.textContent ?? "", { timeout: 10000 }).toContain("other.nes");
  expect(tree().textContent).toContain("Disc");
  expect(tree().querySelectorAll(".selrow")).toHaveLength(2);
  document.querySelector(".select-modal .dlg-x").click();
});
