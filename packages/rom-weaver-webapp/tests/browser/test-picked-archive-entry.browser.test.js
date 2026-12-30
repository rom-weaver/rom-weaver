import { createElement } from "react";
import { expect, test } from "vitest";
import { loadEmulatorRom, releaseLoadedEmulatorRom } from "../../src/public/react/components/emulator-load-rom.ts";
import { CreatePatchForm } from "../../src/public/react/create-patch-form.tsx";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import { setTestOriginalHandler } from "../../src/public/react/test-original.ts";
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
