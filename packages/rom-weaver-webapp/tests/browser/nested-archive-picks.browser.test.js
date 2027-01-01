import { createElement } from "react";
import { expect, test } from "vitest";
import { ApplyWorkflow } from "../../src/platform/browser/browser-api.ts";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import {
  clearOpfsInputDirectory,
  clickApplyButton,
  clickCandidateSelectionOption,
  getCandidateSelectionCloseButton,
  getCandidateSelectionList,
  getInputStackRows,
  getPatchStackFileNames,
  getRuntimeErrorText,
  installPatcherTestHooks,
  mount,
  selectFileInput,
  selectPatchCandidates,
  waitForApplyButtonEnabled,
  waitForApplyOutcome,
  waitForInputStackFileName,
  zipEntriesToFile,
} from "./patcher-test-shared.js";

installPatcherTestHooks();

const makeRom = (fileName, fill) => new File([new Uint8Array(4096).fill(fill)], fileName);

// One IPS record: write `value` at `offset`.
const makeIps = (fileName, offset, value) =>
  new File(
    [
      new Uint8Array([
        ...new TextEncoder().encode("PATCH"),
        0,
        offset >> 8,
        offset & 0xff,
        0,
        1,
        value,
        0x45,
        0x4f,
        0x46,
      ]),
    ],
    fileName,
  );

const zip = (fileName, files) =>
  zipEntriesToFile(
    files.map((file) => ({ file, fileName: file.name })),
    fileName,
  );

const ROMS = () => [
  makeRom("quest-usa.bin", 0x11),
  makeRom("quest-europe.bin", 0x22),
  makeRom("quest-japan.bin", 0x33),
];

const makePatchesZip = async () =>
  zip("patches.zip", [
    makeIps("english.ips", 0x10, 0xaa),
    makeIps("french.ips", 0x20, 0xbb),
    await zip("extras.zip", [makeIps("hard-mode.ips", 0x30, 0xcc), makeIps("music.ips", 0x40, 0xdd)]),
  ]);

const makeReadme = () => new File(["Read me first"], "readme.txt");

const dropOnApply = async (file, settings = {}) => {
  await clearOpfsInputDirectory();
  mount(createElement(ApplyPatchForm, settings));
  await expect.poll(() => document.getElementById("rom-weaver-input-file-unified")).not.toBeNull();
  selectFileInput(document.getElementById("rom-weaver-input-file-unified"), file);
};

const waitForWindowListing = (fileName) =>
  expect.poll(() => getCandidateSelectionList()?.textContent || "", { timeout: 60000 }).toContain(fileName);

const expectOnlyUsaRom = async () => {
  // The bug opened one more window for the outer archive, so a wait on the card alone would hang there.
  await expect
    .poll(() => getCandidateSelectionList()?.textContent || getInputStackRows().length, { timeout: 60000 })
    .toBe(1);
  expect(await waitForInputStackFileName()).toContain("quest-usa.bin");
  expect(getInputStackRows()).toHaveLength(1);
  expect(getCandidateSelectionList()).toBeNull();
};

test("adds exactly the ROM and patches picked from archives inside an archive, and applies them", async () => {
  const collection = await zip("collection.zip", [await zip("roms.zip", ROMS()), await makePatchesZip(), makeReadme()]);
  await dropOnApply(collection, { defaultSettings: { output: { compression: "none" } } });

  await waitForWindowListing("hard-mode.ips");
  await selectPatchCandidates(["english.ips", "hard-mode.ips"]);
  await waitForWindowListing("quest-usa.bin");
  await clickCandidateSelectionOption("quest-usa.bin");

  await expectOnlyUsaRom();
  await expect.poll(getPatchStackFileNames, { timeout: 60000 }).toEqual(["english.ips", "hard-mode.ips"]);
  expect(getCandidateSelectionList()).toBeNull();
  expect(getRuntimeErrorText()).toBeFalsy();

  await waitForApplyButtonEnabled();
  await clickApplyButton();
  const outcome = await waitForApplyOutcome();
  expect(outcome?.kind, outcome && "errorText" in outcome ? outcome.errorText : "").toBe("download");
});

test("adds only the picked ROM when inner archives hold several ROMs and no patches", async () => {
  await dropOnApply(await zip("roms-only.zip", [await zip("roms.zip", ROMS()), makeReadme()]));

  await waitForWindowListing("quest-usa.bin");
  await clickCandidateSelectionOption("quest-usa.bin");

  await expectOnlyUsaRom();
  expect(getPatchStackFileNames()).toEqual([]);
});

test("asks only for patches when inner archives hold one ROM", async () => {
  const collection = await zip("one-rom.zip", [
    await zip("rom.zip", [makeRom("quest-usa.bin", 0x11)]),
    await makePatchesZip(),
  ]);
  await dropOnApply(collection);

  await waitForWindowListing("hard-mode.ips");
  await selectPatchCandidates(["french.ips", "music.ips"]);

  await expectOnlyUsaRom();
  await expect.poll(getPatchStackFileNames, { timeout: 60000 }).toEqual(["french.ips", "music.ips"]);
});

test("closing the ROM window adds nothing and asks nothing more", async () => {
  await dropOnApply(await zip("collection.zip", [await zip("roms.zip", ROMS()), await makePatchesZip(), makeReadme()]));

  await waitForWindowListing("hard-mode.ips");
  await selectPatchCandidates(["english.ips"]);
  await waitForWindowListing("quest-usa.bin");
  getCandidateSelectionCloseButton()?.click();

  await expect
    .poll(() => getCandidateSelectionList()?.textContent || getInputStackRows().length, { timeout: 60000 })
    .toBe(0);
  expect(getPatchStackFileNames()).toEqual([]);
});

test.each([4096, 8192])("uses the picked one of two ROMs with one name (%i bytes)", async (size) => {
  const rom = (bytes) => new File([new Uint8Array(bytes).fill(0x11)], "quest.bin");
  const collection = await zip("collection.zip", [
    await zip("first.zip", [rom(4096)]),
    await zip("second.zip", [rom(8192)]),
  ]);
  const workflow = new ApplyWorkflow({
    selectFile: ({ candidates }) => ({ id: candidates.find((candidate) => candidate.size === size)?.id }),
    settings: { workers: { threads: 1 } },
  });
  try {
    await workflow.setInput(collection);
    expect(workflow.getInput()).toMatchObject({ fileName: "quest.bin", size });
  } finally {
    await workflow.dispose();
  }
});
