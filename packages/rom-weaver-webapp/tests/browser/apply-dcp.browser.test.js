import { expect, test } from "vitest";
import { ApplyWorkflow } from "../../src/platform/browser/browser-api.ts";
import { DCP_DISC_REQUIRED_MESSAGE, DCP_PATCH_ALONE_MESSAGE } from "../../src/lib/workflow/apply-dcp-patch.ts";
import { loadFixtureFile, RAW_PATCH, RAW_ROM, readStoredZipEntries } from "./patcher-test-shared.js";

// Fixtures and the CLI results they must match come from scripts/generate-dcp-fixtures.mjs.
const FIXTURES = "tests/fixtures/dcp";
const TRACKS = ["track01.bin", "track02.bin", "track03.bin"];

const loadExpected = async () => {
  const response = await fetch(`/${FIXTURES}/expected.json`);
  if (!response.ok) throw new Error("Failed to load the DCP expectations");
  return response.json();
};

const sha1 = async (bytes) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-1", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

const discFiles = async (sheet) =>
  Promise.all([`disc.${sheet}`, ...TRACKS].map((name) => loadFixtureFile(`${FIXTURES}/${name}`)));

const applyDcp = async (input, compression) => {
  const workflow = new ApplyWorkflow({
    settings: { output: { compression, outputName: "patched" }, workers: { threads: 1 } },
  });
  try {
    await workflow.setInput(input);
    await workflow.addPatch(await loadFixtureFile(`${FIXTURES}/game.dcp`));
    const result = await workflow.run();
    try {
      expect(result.outputs).toHaveLength(1);
      const blob = await result.output.getBlob?.();
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      await Promise.all(result.outputs.map((output) => output.dispose?.().catch(() => undefined)));
    }
  } finally {
    await workflow.dispose();
  }
};

// Uncompressed disc output is a stored ZIP of the sheet and its tracks.
const expectCliTracks = async (bytes, expectedTracks) => {
  const tracks = readStoredZipEntries(bytes).filter((entry) => /\.bin$/i.test(entry.fileName));
  const actual = await Promise.all(tracks.map((entry) => sha1(entry.bytes)));
  const byText = (a, b) => a.localeCompare(b);
  expect(actual.sort(byText)).toEqual(Object.values(expectedTracks).sort(byText));
};

for (const sheet of ["gdi", "cue"]) {
  test(`a DCP applied to a ${sheet.toUpperCase()} disc matches the CLI's tracks and CHD`, async () => {
    const expected = (await loadExpected())[sheet];
    await expectCliTracks(await applyDcp(await discFiles(sheet), "none"), expected.tracks);
    expect(await sha1(await applyDcp(await discFiles(sheet), "chd"))).toBe(expected.chd);
  });
}

// A cooked 2048-byte-sector copy of the raw fixture disc, declared as such in its sheet. The rebuilt
// track is always raw, so the output sheet must declare 2352 and the CHD must match the raw disc's.
const COOKED_DECLARATIONS = {
  cue: ["TRACK 03 MODE1/2352", "TRACK 03 MODE1/2048"],
  gdi: ["3 45000 4 2352 track03.bin 0", "3 45000 4 2048 track03.bin 0"],
};

const cookedDiscFiles = async (sheet) => {
  const [sheetFile, ...tracks] = await discFiles(sheet);
  const [raw, cooked] = COOKED_DECLARATIONS[sheet];
  const text = (await sheetFile.text()).replace(raw, cooked);
  expect(text).not.toBe(await sheetFile.text());
  const dataTrack = new Uint8Array(await tracks[2].arrayBuffer());
  const sectors = Array.from({ length: dataTrack.length / 2352 }, (_, index) =>
    dataTrack.subarray(index * 2352 + 16, index * 2352 + 16 + 2048),
  );
  return [new File([text], sheetFile.name), tracks[0], tracks[1], new File(sectors, "track03.bin")];
};

for (const sheet of ["gdi", "cue"]) {
  test(`a DCP applied to a cooked ${sheet.toUpperCase()} disc declares the rebuilt raw track`, async () => {
    const expected = (await loadExpected())[sheet];
    const [rawDeclaration] = COOKED_DECLARATIONS[sheet];
    const entries = readStoredZipEntries(await applyDcp(await cookedDiscFiles(sheet), "none"));
    const sheetEntry = entries.find((entry) => entry.fileName === `disc.${sheet}`);
    expect(new TextDecoder().decode(sheetEntry.bytes)).toContain(rawDeclaration);
    expect(await sha1(await applyDcp(await cookedDiscFiles(sheet), "chd"))).toBe(expected.chd);
  });
}

test("an unmarked loose GD-ROM CUE uses the engine verdict for DCP and CHD", async () => {
  const [cue, ...tracks] = await discFiles("cue");
  const text = (await cue.text()).replace(/^REM (?:SINGLE|HIGH)-DENSITY AREA\r?\n/gm, "");
  const input = [new File([text], "unmarked.cue"), ...tracks];
  const workflow = await stageDcpWith(input);
  try {
    expect(getDcpPatch(workflow)?.patchValidation).toBeUndefined();
    expect(getDcpPatch(workflow)?.targetInputFileName).toBe("unmarked.cue");
  } finally {
    await workflow.dispose();
  }
  const expected = (await loadExpected()).cue;
  await expectCliTracks(await applyDcp(input, "none"), expected.tracks);
  expect(await sha1(await applyDcp(input, "chd"))).toBe(expected.chd);
});

test("a DCP applied to a GD-ROM CHD matches the CLI's output for the same disc", async () => {
  const expected = (await loadExpected()).gdi;
  const chd = await loadFixtureFile(`${FIXTURES}/disc.chd`);
  expect(await sha1(await applyDcp(chd, "chd"))).toBe(expected.chd);
  await expectCliTracks(await applyDcp(await loadFixtureFile(`${FIXTURES}/disc.chd`), "none"), expected.tracks);
});

test("a DCP applied to a zipped GDI disc matches the CLI's tracks", async () => {
  const expected = (await loadExpected()).gdi;
  await expectCliTracks(await applyDcp(await loadFixtureFile(`${FIXTURES}/disc.zip`), "none"), expected.tracks);
});

const stageDcpWith = async (input, extraPatches = []) => {
  const workflow = new ApplyWorkflow({ settings: { workers: { threads: 1 } } });
  await workflow.setInput(input);
  await workflow.addPatch(await loadFixtureFile(`${FIXTURES}/game.dcp`));
  for (const patch of extraPatches) await workflow.addPatch(patch);
  await workflow.validatePatches();
  return workflow;
};

const getDcpPatch = (workflow) => workflow.getPatches().find((patch) => patch.dcp);

test("a DCP combined with another patch is rejected on its card and at apply", async () => {
  const workflow = await stageDcpWith(await discFiles("gdi"), [await loadFixtureFile(RAW_PATCH)]);
  try {
    const dcp = getDcpPatch(workflow);
    expect(dcp?.patchValidation).toMatchObject({ message: DCP_PATCH_ALONE_MESSAGE, status: "invalid" });
    // Give the byte patch a track so its own missing-target fault cannot mask the DCP guard.
    await workflow.setPatchTarget(1, "track03.bin");
    await expect(workflow.run()).rejects.toThrow(DCP_PATCH_ALONE_MESSAGE);
  } finally {
    await workflow.dispose();
  }
});

test("a DCP with ROM cheats is rejected on its card", async () => {
  const workflow = await stageDcpWith(await discFiles("gdi"));
  try {
    expect(getDcpPatch(workflow)?.patchValidation).toBeUndefined();
    expect(getDcpPatch(workflow)?.targetInputFileName).toBe("disc.gdi");
    workflow.setCheats([
      {
        description: "Infinite lives",
        gameId: "fixture",
        id: "cheat-1",
        rawCode: "00000000 00000000",
        rawFields: {},
        sourceFile: "fixture.cht",
        sourceIndex: 0,
        sourceRevision: "1",
        system: "dreamcast",
      },
    ]);
    expect(getDcpPatch(workflow)?.patchValidation?.message).toBe(DCP_PATCH_ALONE_MESSAGE);
  } finally {
    await workflow.dispose();
  }
});

test("a DCP beside a ROM that is not a disc asks for a GD-ROM disc", async () => {
  const workflow = await stageDcpWith(await loadFixtureFile(RAW_ROM));
  try {
    expect(getDcpPatch(workflow)?.patchValidation).toMatchObject({
      message: DCP_DISC_REQUIRED_MESSAGE,
      status: "invalid",
    });
  } finally {
    await workflow.dispose();
  }
});
