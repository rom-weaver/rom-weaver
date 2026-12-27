import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { CompressForm } from "../../src/webapp/components/compress-form.tsx";
import { ConvertForm } from "../../src/webapp/components/convert-form.tsx";
import { ExtractForm } from "../../src/webapp/components/extract-form.tsx";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import { mount, readStoredZipEntries, selectFileInputs } from "./patcher-test-shared.js";

const SECTOR = 2352;

afterEach(() => {
  document.getElementById("app")?.remove();
});

const track = (number, sectors) =>
  new File([new Uint8Array(sectors * SECTOR).fill(number)], `Night (Track ${number}).bin`);

const cue = () =>
  new File(
    [
      [
        'FILE "Night (Track 1).bin" BINARY',
        "  TRACK 01 MODE1/2352",
        "    INDEX 01 00:00:00",
        'FILE "Night (Track 2).bin" BINARY',
        "  TRACK 02 AUDIO",
        "    INDEX 00 00:00:00",
        "    INDEX 01 00:00:01",
      ].join("\n"),
    ],
    "Night.cue",
  );

const stage = async (inputId, files) => {
  await expect.poll(() => document.querySelector(inputId)).not.toBeNull();
  selectFileInputs(document.querySelector(inputId), files);
  await expect.poll(() => document.querySelector(".disc-card")).not.toBeNull();
};

const splitSwitch = () => document.querySelector(".disc-split input[role=switch]");
const cardText = () => document.querySelector(".disc-card")?.textContent ?? "";

test("Convert writes one BIN for a disc with several, or one per track with the switch on", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2)]);
    expect(document.querySelectorAll(".disc-card")).toHaveLength(1);
    expect(cardText()).toContain("Track 2");
    const format = document.querySelector('#convert-container select[aria-label="Output format"]');
    await expect.poll(() => format.disabled).toBe(false);
    format.value = "none";
    format.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => splitSwitch()?.checked).toBe(false);

    const download = async () => {
      await expect.poll(() => document.querySelector("#convert-run")?.disabled).toBe(false);
      document.querySelector("#convert-run").click();
      await expect
        .poll(() => document.querySelector("#convert-run")?.textContent ?? "", { timeout: 60000 })
        .toContain("Download again");
      const saved = await commands.clickAndReadDownload("#convert-run");
      return readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
    };

    const merged = await download();
    expect(merged.map((entry) => entry.fileName).sort()).toEqual(["Night.bin", "Night.cue"]);
    const bin = merged.find((entry) => entry.fileName === "Night.bin").bytes;
    expect(bin.length).toBe(5 * SECTOR);
    expect([bin[0], bin[3 * SECTOR - 1], bin[3 * SECTOR], bin.at(-1)]).toEqual([1, 1, 2, 2]);

    splitSwitch().click();
    await expect.poll(() => splitSwitch().checked).toBe(true);
    const split = await download();
    expect(split.map((entry) => entry.fileName).sort()).toEqual([
      "Night (Track 1).bin",
      "Night (Track 2).bin",
      "Night.cue",
    ]);
  } finally {
    root.unmount();
  }
});

test("Extract takes a loose CUE set and blocks it while a track is missing", async () => {
  const root = mount(createElement(ExtractForm));
  try {
    await stage("#extract-input-picker", [cue(), track(1, 3)]);
    expect(cardText()).toContain("Night (Track 2).bin");
    expect(document.querySelector(".disc-track-missing")).not.toBeNull();
  } finally {
    root.unmount();
  }
});

test("Compress lists the files a ZIP of the disc holds", async () => {
  const root = mount(createElement(CompressForm, {}));
  try {
    await stage("#compress-input-picker", [cue(), track(1, 3), track(2, 2)]);
    const format = () => document.querySelector('select[aria-label="Output format"]');
    await expect.poll(() => format()?.disabled).toBe(false);
    format().value = "zip";
    format().dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => document.querySelector(".youll-get")?.textContent ?? "").toContain("Night");
    await expect.poll(() => splitSwitch()).not.toBeNull();
  } finally {
    root.unmount();
  }
});

test("Apply saves one BIN with the switch off, with the patch applied", async () => {
  const root = mount(createElement(ApplyPatchForm, { defaultSettings: { output: { compression: "none" } } }));
  try {
    const input = () => document.getElementById("rom-weaver-input-file-unified");
    await expect.poll(input).not.toBeNull();
    selectFileInputs(input(), [cue(), track(1, 3), track(2, 2)]);
    // Sets the first byte of the data track to 9.
    const patch = new File(["PATCH", new Uint8Array([0, 0, 0, 0, 1, 9]), "EOF"], "fix.ips");
    selectFileInputs(input(), [patch]);
    await expect.poll(() => document.querySelector(".disc-tracks")?.textContent ?? "").toContain("Track 2");
    expect(document.querySelector(".disc-track-missing")).toBeNull();
    await expect.poll(() => splitSwitch()?.checked).toBe(false);

    const run = () => document.getElementById("rom-weaver-button-apply");
    await expect.poll(() => run()?.disabled, { timeout: 30000 }).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
    const saved = await commands.clickAndReadDownload("#rom-weaver-button-apply");
    const entries = readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
    expect(entries.map((entry) => entry.fileName.split(".").pop()).sort((a, b) => a.localeCompare(b))).toEqual([
      "bin",
      "cue",
    ]);
    const bin = entries.find((entry) => entry.fileName.endsWith(".bin")).bytes;
    expect(bin.length).toBe(5 * SECTOR);
    expect([bin[0], bin[1], bin[3 * SECTOR]]).toEqual([9, 1, 2]);
  } finally {
    root.unmount();
  }
});
