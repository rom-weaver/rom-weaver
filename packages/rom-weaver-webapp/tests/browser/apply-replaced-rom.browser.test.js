import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import {
  clickApplyButton,
  getInputStackFileName,
  installPatcherTestHooks,
  mount,
  selectFileInput,
  setFormControlValue,
  waitForApplyButtonEnabled,
  waitForState,
} from "./patcher-test-shared.js";

// Bytes that do not compress, so packing them as a 7z takes seconds.
const SLOW_ROM_BYTES = 48 * 1024 * 1024;
const RANDOM_CHUNK_BYTES = 65_536;

installPatcherTestHooks();

const downloadNames = [];
// quality-reason: The method is called with the element receiver after the test double records the download.
// oxlint-disable-next-line typescript/unbound-method
const originalAnchorClick = HTMLAnchorElement.prototype.click;

beforeEach(() => {
  downloadNames.length = 0;
  HTMLAnchorElement.prototype.click = function () {
    downloadNames.push(this.download || "");
  };
});
afterEach(() => {
  HTMLAnchorElement.prototype.click = originalAnchorClick;
});

const slowRom = () => {
  const bytes = new Uint8Array(SLOW_ROM_BYTES);
  for (let offset = 0; offset < bytes.length; offset += RANDOM_CHUNK_BYTES)
    crypto.getRandomValues(bytes.subarray(offset, offset + RANDOM_CHUNK_BYTES));
  return new File([bytes], "old.bin");
};
const smallRom = () => new File([new Uint8Array([1, 2, 3, 4])], "new.bin");
const addRom = (file) => selectFileInput(document.getElementById("rom-weaver-input-file-unified"), file);
const removeRom = () => {
  const button = document.querySelector("button[aria-label='Remove ROM']");
  if (!(button instanceof HTMLButtonElement)) throw new Error("Missing Remove ROM button");
  button.click();
};

test.each(["removed", "replaced"])(
  "a run stops when its ROM is %s, and only the new ROM downloads",
  async (how) => {
    mount(createElement(ApplyPatchForm, { defaultSettings: { output: { compression: "7z" } } }));
    await expect.poll(() => document.getElementById("rom-weaver-input-file-unified")).not.toBeNull();

    addRom(slowRom());
    await waitForApplyButtonEnabled();
    await clickApplyButton();
    const running = await waitForState(() => document.getElementById("rom-weaver-progress-apply"), 30_000, 5);
    expect(running).not.toBeNull();
    await new Promise((resolve) => globalThis.setTimeout(resolve, 300));
    expect(downloadNames, "the run must still be working when its ROM goes").toEqual([]);

    if (how === "removed") {
      removeRom();
      await expect.poll(getInputStackFileName).toBe("");
    }
    addRom(smallRom());
    await expect.poll(getInputStackFileName).toBe("new.bin");
    await waitForApplyButtonEnabled();
    setFormControlValue(document.getElementById("rom-weaver-input-output-file-name"), "new-output");
    await clickApplyButton();
    await expect.poll(() => downloadNames.length).toBeGreaterThan(0);

    // Long enough for a run that was not stopped to finish and download.
    await new Promise((resolve) => globalThis.setTimeout(resolve, 10_000));
    expect(downloadNames).toEqual(["new-output.7z"]);
  },
  120_000,
);

test("adding the same ROM again while it loads keeps the first load, and Apply runs", async () => {
  mount(createElement(ApplyPatchForm, { defaultSettings: { output: { compression: "zip" } } }));
  await expect.poll(() => document.getElementById("rom-weaver-input-file-unified")).not.toBeNull();

  const rom = slowRom();
  addRom(rom);
  await waitForState(() => document.querySelector("[id^='rom-weaver-progress-']"), 5000, 5);
  // Picking a file again gives a new File object. Its name, size and date stay the same.
  addRom(new File([rom], rom.name, { lastModified: rom.lastModified }));

  await waitForApplyButtonEnabled();
  setFormControlValue(document.getElementById("rom-weaver-input-output-file-name"), "new-output");
  await clickApplyButton();
  await expect.poll(() => downloadNames.length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(downloadNames).toEqual(["new-output.zip"]);
}, 120_000);
