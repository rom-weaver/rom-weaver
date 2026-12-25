import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { ConvertForm } from "../../src/webapp/components/convert-form.tsx";
import {
  loadFixtureFile,
  mount,
  MULTI_ROM_ZIP,
  ONE_ROM_ZIP,
  RAW_ROM,
  readStoredZipEntries,
  selectFileInput,
} from "./patcher-test-shared.js";

const RUN = "#convert-run";
const PRACTICE_PACKAGE = new URL("../../../../docs/samples/practice-discs/practice-package.cia", import.meta.url);
const FORMAT = '#convert-container select[aria-label="Output format"]';

afterEach(() => {
  document.getElementById("app")?.remove();
});

const stage = async (fixture) => {
  await expect.poll(() => document.querySelector("#convert-input-picker")).not.toBeNull();
  selectFileInput(document.querySelector("#convert-input-picker"), await loadFixtureFile(fixture));
  await expect.poll(() => document.querySelector(FORMAT)?.disabled).toBe(false);
};

const formatOptions = () => [...document.querySelector(FORMAT).options].map((option) => option.value);

const runAndDownload = async () => {
  await expect.poll(() => document.querySelector(RUN)?.disabled).toBe(false);
  document.querySelector(RUN).click();
  // The finished file downloads by itself, and its button offers another copy.
  await expect
    .poll(() => document.querySelector(RUN)?.textContent ?? "", { timeout: 60000 })
    .toContain("Download again");
  const saved = await commands.clickAndReadDownload(RUN);
  return { ...saved, bytes: Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)) };
};

test("compresses a raw ROM to the chosen archive in one step", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage(RAW_ROM);
    // A raw file is offered only compress targets, never the raw output.
    expect(formatOptions()).not.toContain("none");
    const select = document.querySelector(FORMAT);
    select.value = "zip";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => document.querySelector(FORMAT).value).toBe("zip");

    const saved = await runAndDownload();
    expect(saved.suggestedFilename).toBe("game.zip");
    expect(readStoredZipEntries(saved.bytes).map((entry) => entry.fileName)).toEqual(["game.bin"]);
  } finally {
    root.unmount();
  }
});

test("extracts a compressed archive to raw files by default, one file as itself", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage(ONE_ROM_ZIP);
    // An archive is not rewrapped in ZIP or 7z; extracting is its only step.
    expect(formatOptions()).toEqual(["none"]);
    expect(document.querySelector(FORMAT).selectedOptions[0]?.textContent).toBe("Raw / extracted");

    const saved = await runAndDownload();
    expect(saved.suggestedFilename).toBe("game.bin");
  } finally {
    root.unmount();
  }
});

const HASH_WARNING = "does not match its SHA-256";

const loadPracticePackage = async () => {
  const response = await fetch(PRACTICE_PACKAGE);
  expect(response.ok).toBe(true);
  return new Uint8Array(await response.arrayBuffer());
};

const stagePackage = async (bytes) => {
  await expect.poll(() => document.querySelector("#convert-input-picker")).not.toBeNull();
  selectFileInput(document.querySelector("#convert-input-picker"), new File([bytes], "practice-package.cia"));
  await expect.poll(() => document.querySelector(FORMAT)?.disabled).toBe(false);
};

test("converts a CIA package to a CCI by default", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stagePackage(await loadPracticePackage());
    expect(document.querySelector(FORMAT).selectedOptions[0]?.textContent).toBe("CCI");

    const saved = await runAndDownload();
    expect(saved.suggestedFilename).toBe("practice-package.cci");
    expect(saved.bytes.length).toBe(18944);
    // Every cartridge image names itself NCSD at offset 0x100.
    expect(new TextDecoder().decode(saved.bytes.slice(0x100, 0x104))).toBe("NCSD");
    expect(document.body.textContent).not.toContain(HASH_WARNING);
  } finally {
    root.unmount();
  }
});

test("warns about a CIA partition that does not match its hash, and still converts it", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    const damaged = await loadPracticePackage();
    // The last byte belongs to the last partition's data, past every header.
    damaged[damaged.length - 1] ^= 0xff;
    await stagePackage(damaged);

    const saved = await runAndDownload();
    expect(saved.bytes.length).toBe(18944);
    expect(document.body.textContent).toContain(HASH_WARNING);
  } finally {
    root.unmount();
  }
});

test("extracts several raw files from an archive into one ZIP named after the output", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage(MULTI_ROM_ZIP);
    const saved = await runAndDownload();
    expect(saved.suggestedFilename).toBe("multi-rom.zip");
    expect(
      readStoredZipEntries(saved.bytes)
        .map((entry) => entry.fileName)
        .sort(),
    ).toEqual(["bonus.sfc", "game.bin"]);
  } finally {
    root.unmount();
  }
});

test("names a multi-file extract after the archive, not a loose file added before it", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage(RAW_ROM);
    selectFileInput(document.querySelector("#convert-input-picker"), await loadFixtureFile(MULTI_ROM_ZIP));
    await expect.poll(() => document.querySelector(FORMAT)?.value).toBe("none");
    const saved = await runAndDownload();
    expect(saved.suggestedFilename).toBe("multi-rom.zip");
  } finally {
    root.unmount();
  }
});

test("keeps the completed archive format when the global default changes", async () => {
  const form = (defaultCompression) =>
    createElement(
      RomWeaverSettingsProvider,
      { settings: { detailedViewEnabled: true, defaultCompression } },
      createElement(ConvertForm),
    );
  const root = mount(form("zip only"));
  try {
    await stage(RAW_ROM);
    const saved = await runAndDownload();
    expect(saved.suggestedFilename).toBe("game.zip");
    root.render(createElement(RomWeaverSettingsProvider, {}, form("7z only")));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(document.querySelector(FORMAT).value).toBe("zip");
  } finally {
    root.unmount();
  }
});
