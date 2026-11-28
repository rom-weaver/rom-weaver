import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { ExtractForm } from "../../src/webapp/components/extract-form.tsx";
import { loadFixtureFile, mount, MULTI_ROM_ZIP, readStoredZipEntries, selectFileInput } from "./patcher-test-shared.js";

const SUBMIT = "#extract-container .selconfirm";
const DOWNLOAD_ZIP = "#extract-download-zip";

afterEach(() => {
  document.getElementById("app")?.remove();
});

const enabledButton = async (selector) => {
  await expect.poll(() => document.querySelector(selector)?.disabled).toBe(false);
  return document.querySelector(selector);
};

test("writes and saves a multi-file ZIP on the first tap, then saves it again on the download tap", async () => {
  const root = mount(createElement(ExtractForm));
  try {
    await expect.poll(() => document.querySelector("#extract-input-picker")).not.toBeNull();
    selectFileInput(document.querySelector("#extract-input-picker"), await loadFixtureFile(MULTI_ROM_ZIP));
    await expect.poll(() => document.querySelector(SUBMIT)?.textContent).toBe("Download 2 files as ZIP");
    await enabledButton(SUBMIT);

    const saved = await commands.clickAndReadDownload(SUBMIT);
    expect(saved.suggestedFilename).toBe("multi-rom.zip");
    const entries = readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
    expect(entries.map((entry) => entry.fileName).sort()).toEqual(["bonus.sfc", "game.bin"]);

    // The write's tap is spent, so the page keeps the ZIP and its own button saves it again.
    await enabledButton(DOWNLOAD_ZIP);
    expect(document.querySelector(DOWNLOAD_ZIP).textContent.trim()).toBe("Download multi-rom.zip");
    expect(await commands.clickAndReadDownload(DOWNLOAD_ZIP)).toEqual(saved);
  } finally {
    root.unmount();
  }
});
