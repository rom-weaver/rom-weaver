import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { getActiveBrowserVirtualFiles } from "../../src/workers/protocol/browser-virtual-files.ts";
import { resetRomWeaverRunner } from "../../src/workers/rom-weaver/rom-weaver-runner.ts";

const POSIX_DIRECTORY_PREFIX_REGEX = /^.*\//;
const readUint16Le = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const readUint32Le = (bytes, offset) =>
  (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
export const RAW_ROM = "tests/fixtures/archive_sources/game.bin";
export const RAW_PATCH = "tests/fixtures/archive_sources/change.ips";
export const ONE_PATCH_7Z = "tests/fixtures/archives/one-patch.7z";
export const MULTI_PATCH_ZIP = "tests/fixtures/archives/multi-patch.zip";
// Nested patch weaves: B_weave = three nested zips with one patch each; C_root = a nested zip with
// two sibling patches plus a deeper nested patch; A_outer = a deep single-patch chain.
export const NESTED_WEAVE_ZIP = "tests/fixtures/archives/B_weave.zip";
export const NESTED_ROOT_ZIP = "tests/fixtures/archives/C_root.zip";
export const NESTED_CHAIN_ZIP = "tests/fixtures/archives/A_outer.zip";
export const MULTI_ROM_ZIP = "tests/fixtures/archives/multi-rom.zip";
export const RVZ_INPUT = "tests/fixtures/browser-generated/game.rvz";
export const CHD_INPUT = "tests/fixtures/browser-generated/game-cd.chd";
export const WRONG_INPUT_BPS = "tests/fixtures/browser-generated/wrong-input-same-size.bps";
export const VALID_BPS = "tests/fixtures/browser-generated/patch-matrix/raw/change.bps";
export const VALID_UPS = "tests/fixtures/browser-generated/patch-matrix/raw/change.ups";
export const ONE_ROM_ZIP = "tests/fixtures/archives/one-rom.zip";

let mountedRoot = null;

const getRoot = () => {
  const existing = document.getElementById("app");
  if (existing) return existing;
  const element = document.createElement("div");
  element.id = "app";
  document.body.appendChild(element);
  return element;
};

export const mount = (element) => {
  mountedRoot?.unmount?.();
  mountedRoot = null;
  const root = createRoot(getRoot());
  // These integration tests inspect the complete workflow surface. Simple-mode
  // coverage lives in the focused view-contract tests.
  root.render(createElement(RomWeaverSettingsProvider, { settings: { detailedViewEnabled: true } }, element));
  mountedRoot = root;
  return root;
};

export const createStaticController = (state, methods = {}) => ({
  getState: () => state,
  subscribe: () => () => undefined,
  ...methods,
});

const fileNameFromPath = (filePath) => filePath.replace(POSIX_DIRECTORY_PREFIX_REGEX, "");

// Cache raw bytes per path so repeated tests don't re-fetch the same fixture over HTTP.
const fixtureByteCache = new Map();

export const loadFixtureFile = async (filePath, type = "application/octet-stream") => {
  let bytes = fixtureByteCache.get(filePath);
  if (!bytes) {
    const response = await fetch(`/${filePath}`);
    if (!response.ok) throw new Error(`Failed to load fixture ${filePath}`);
    bytes = await response.arrayBuffer();
    fixtureByteCache.set(filePath, bytes);
  }
  return new File([bytes], fileNameFromPath(filePath), { type });
};

export const readStoredZipEntries = (bytes) => {
  const entries = [];
  const decoder = new TextDecoder();
  for (let offset = 0; offset <= bytes.length - 46; offset += 1) {
    if (readUint32Le(bytes, offset) !== 0x02014b50) continue;
    const fileNameLength = readUint16Le(bytes, offset + 28);
    const extraLength = readUint16Le(bytes, offset + 30);
    const commentLength = readUint16Le(bytes, offset + 32);
    const fileNameStart = offset + 46;
    const localHeaderOffset = readUint32Le(bytes, offset + 42);
    const localFileNameLength = readUint16Le(bytes, localHeaderOffset + 26);
    const localExtraLength = readUint16Le(bytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraLength;
    const size = readUint32Le(bytes, offset + 20);
    entries.push({
      bytes: bytes.slice(dataStart, dataStart + size),
      fileName: decoder.decode(bytes.subarray(fileNameStart, fileNameStart + fileNameLength)),
    });
    offset = fileNameStart + fileNameLength + extraLength + commentLength - 1;
  }
  return entries;
};

// Zip `entries` ([{ file, fileName }]) through the real zip writer into one File named `fileName`.
export const zipEntriesToFile = async (entries, fileName) => {
  const create = browserRuntime.compression.create;
  if (!create) throw new Error("Runtime compression create capability is unavailable");
  const result = await create({
    entries,
    format: "zip",
    options: { outputName: fileName, preservePaths: true, threads: 1 },
  });
  const output = result?.output;
  if (!output) throw new Error("Zip compression did not return output");
  try {
    const blob = await browserRuntime.publicOutput.getBlob(output);
    return new File([await blob.arrayBuffer()], fileName, { type: "application/octet-stream" });
  } finally {
    await output.dispose().catch(() => undefined);
  }
};

// A real .dcp is a ZIP holding the files that replace a Dreamcast disc's (IP.BIN, ...) plus modified
// files stored as `PATH.xdelta` deltas and a `.DAT` data file, which are patch-filter extensions that
// must not be mistaken for standalone patches. Built through the real zip writer so it is a valid
// archive rather than "PK" placeholder bytes.
export const buildDcpFile = (fileName = "real.dcp") =>
  zipEntriesToFile(
    [
      ["IP.BIN", new Uint8Array(2048).fill(1)],
      ["1ST_READ.BIN.xdelta", new Uint8Array(64).fill(2)],
      ["DATA/FONT.PVR", new Uint8Array(1024).fill(3)],
      ["DATA/SOUND.DAT", new Uint8Array(1024).fill(4)],
    ].map(([entryName, bytes]) => ({ file: new File([bytes], entryName.split("/").pop()), fileName: entryName })),
    fileName,
  );

// A distribution ZIP (e.g. translation.zip) whose patch member is a real .dcp.
export const buildZippedDcpFile = async (archiveName = "translation.zip", dcpName = "game.dcp") =>
  zipEntriesToFile([{ file: await buildDcpFile(dcpName), fileName: dcpName }], archiveName);

export const selectFileInputs = (input, files) => {
  const dataTransfer = new DataTransfer();
  for (const file of files) dataTransfer.items.add(file);
  Object.defineProperty(input, "files", {
    configurable: true,
    value: dataTransfer.files,
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

export const selectFileInput = (input, file) => selectFileInputs(input, [file]);

export const createMockApplyResult = () => ({
  output: {
    cleanup: () => undefined,
    fileName: "game [change].bin",
    path: "",
    saveAs: () => Promise.resolve(),
    size: 4,
    vfs: {},
  },
  outputs: [],
  rom: {
    size: 4,
  },
  sizeSummary: {
    inputSize: 4,
    outputSize: 4,
    rawSize: 4,
  },
});

export const setFormControlValue = (element, value) => {
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value");
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

export const waitForState = async (resolveState, timeout = 30000, intervalMs = 50) => {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    const state = resolveState();
    if (state) return state;
    await new Promise((resolve) => globalThis.setTimeout(resolve, intervalMs));
  }
  return null;
};

export const getRuntimeErrorText = () => document.getElementById("rom-weaver-error-message")?.textContent?.trim() || "";
const getOutputErrorText = () => document.getElementById("rom-weaver-output-notice-message")?.textContent?.trim() || "";
const getAnyErrorText = () => getRuntimeErrorText() || getOutputErrorText() || "";
// Staging failures surface in the per-section notices, not the runtime error element; selection
// helpers watch these too so a failed stage reports its message instead of timing out.
const getSectionNoticeText = () =>
  getRuntimeErrorText() ||
  document.getElementById("rom-weaver-patch-notice-message")?.textContent?.trim() ||
  document.getElementById("rom-weaver-input-notice-message")?.textContent?.trim() ||
  "";
const hasStagingProgress = () =>
  !!document.querySelector(
    "[id^='rom-weaver-progress-rom'], [id^='rom-weaver-progress-checksum'], [id^='rom-weaver-progress-patch']",
  );

const getById = (id) => document.getElementById(id);

/** The control that skips a failed check: step 4's box, or "Patch it anyway" on a wrong-ROM card. */
export const getChecksumOverride = () =>
  getById("rom-weaver-checkbox-checksum-override") ||
  getById("rom-weaver-button-patch-anyway") ||
  getById("rom-weaver-button-patch-anyway-back");

export const isChecksumOverrideOn = () =>
  getById("rom-weaver-checkbox-checksum-override")?.checked === true ||
  (!!getById("rom-weaver-button-patch-anyway-back") && !getById("rom-weaver-button-patch-anyway-confirm"));

/** Skip the failed check the way a person does, on whichever control the form offers. */
export const acceptChecksumOverride = async () => {
  await expect
    .poll(
      () => {
        if (isChecksumOverrideOn()) return true;
        (getById("rom-weaver-button-patch-anyway-confirm") || getChecksumOverride())?.click();
        return isChecksumOverrideOn();
      },
      { timeout: 60000 },
    )
    .toBe(true);
};

export const waitForApplyButtonEnabled = async () => {
  try {
    await expect
      .poll(
        () =>
          document.getElementById("rom-weaver-button-apply") instanceof HTMLButtonElement &&
          !document.getElementById("rom-weaver-button-apply").disabled &&
          !hasStagingProgress(),
        { timeout: 30000 },
      )
      .toBe(true);
  } catch (error) {
    const notice = getSectionNoticeText();
    const applyButton = document.getElementById("rom-weaver-button-apply");
    const progress = [...document.querySelectorAll("[id^='rom-weaver-progress-']")]
      .map((element) => `${element.id}=${element.textContent?.trim() || ""}`)
      .join(", ");
    const details = [
      notice && `notice=${notice}`,
      `button=${applyButton?.textContent?.trim() || "missing"}`,
      `disabled=${applyButton instanceof HTMLButtonElement ? String(applyButton.disabled) : "n/a"}`,
      `input=${getInputStackFileName() || "missing"}`,
      `patches=${getPatchStackFileNames().join(",") || "missing"}`,
      `output=${getOutputFileNameValue() || "missing"}`,
      progress && `progress=${progress}`,
    ]
      .filter(Boolean)
      .join("; ");
    throw new Error(`Apply did not become ready (${details})`, { cause: error });
  }
};

export const clickApplyButton = async () => {
  const clicked = await waitForState(() => {
    const applyButton = document.getElementById("rom-weaver-button-apply");
    if (!(applyButton instanceof HTMLButtonElement) || applyButton.disabled) return null;
    applyButton.click();
    return true;
  }, 30000);
  expect(clicked).toBe(true);
};

export const waitForApplyOutcome = async () => {
  return waitForState(() => {
    const applyButton = document.getElementById("rom-weaver-button-apply");
    const errorText = getAnyErrorText();
    if (errorText) return { errorText, kind: "error" };
    if (!(applyButton instanceof HTMLButtonElement)) return null;
    const isDownloadReady = !applyButton.disabled && (applyButton.textContent || "").includes("Download");
    if (isDownloadReady) return { kind: "download" };
    const canTriggerApply = !applyButton.disabled && (applyButton.textContent || "").toLowerCase().includes("apply");
    if (canTriggerApply && !hasStagingProgress()) applyButton.click();
    return null;
  }, 60000);
};

export const getCandidateSelectionList = () => document.querySelector(".rw-modal.select-modal .seltree");
export const getCandidateSelectionCloseButton = () =>
  document.querySelector(".rw-modal.select-modal .modal-head button[aria-label='Close']");
export const getInputStackRows = () => Array.from(document.querySelectorAll("#rom-weaver-list-input-stack .file"));
export const getPatchStackRows = () => Array.from(document.querySelectorAll("#rom-weaver-list-patch-stack .file"));
export const getPatchStackFileNames = () =>
  Array.from(document.querySelectorAll("#rom-weaver-list-patch-stack .nmline[data-file-name]"))
    .map((entry) => entry.getAttribute("data-file-name")?.trim() || "")
    .filter(Boolean);

export const clickCandidateSelectionOption = async (label) => {
  const state = await waitForState(() => {
    const list = getCandidateSelectionList();
    if (list) return { kind: "dialog" };
    const selectedLabel = document
      .querySelector("#rom-weaver-list-input-stack .nmline[data-file-name]")
      ?.getAttribute("data-file-name");
    if (selectedLabel === label) return { kind: "selected" };
    const errorText = getSectionNoticeText();
    if (errorText) return { errorText, kind: "error" };
    return null;
  }, 60000);
  expect(state).not.toBeNull();
  expect(state?.kind, state && "errorText" in state ? state.errorText : "").not.toBe("error");
  if (state?.kind === "selected") return;
  if (!getCandidateSelectionList()) return;
  // The helper accepts both multi-select checklists and single-select trees.
  // For a checklist, select only the requested entry and confirm it.
  const checklistRow = Array.from(document.querySelectorAll(".rw-modal.select-modal .seltree .selcheck")).find(
    (entry) => entry.textContent?.includes(label),
  );
  if (checklistRow) {
    const checkbox = checklistRow.querySelector("input[type='checkbox']");
    if (checkbox && !checkbox.checked) checkbox.click();
    const confirm = document.querySelector(".rw-modal.select-modal .selconfirm");
    if (!confirm) throw new Error("Missing candidate selection confirm button");
    confirm.click();
    return;
  }
  const button = Array.from(
    document.querySelectorAll(
      ".rw-modal.select-modal .seltree button, .rw-modal.select-modal .seltree [role='button']",
    ),
  ).find((entry) => entry.textContent?.includes(label));
  if (!button) throw new Error(`Missing candidate selection option: ${label}`);
  button.click();
};

// The patch candidate dialog is a multi-select checklist: tick each requested row's checkbox, then
// click the confirm button. Passing one label adds a single patch (mirrors the old single-select).
export const selectPatchCandidates = async (labels) => {
  const firstLabel = labels[0];
  const state = await waitForState(() => {
    const list = getCandidateSelectionList();
    if (list) return { kind: "dialog" };
    // A new upload can briefly leave the previous selected row visible while its replacement is
    // still being staged. Do not mistake that stale row for the new selection.
    if (hasStagingProgress()) return null;
    if (getPatchStackFileNames().includes(firstLabel)) return { kind: "selected" };
    const errorText = getSectionNoticeText();
    if (errorText) return { errorText, kind: "error" };
    return null;
  }, 60000);
  expect(state).not.toBeNull();
  expect(state?.kind, state && "errorText" in state ? state.errorText : "").not.toBe("error");
  if (state?.kind === "selected") return;
  if (!getCandidateSelectionList()) return;
  const rows = Array.from(document.querySelectorAll(".rw-modal.select-modal .seltree .selcheck"));
  for (const label of labels)
    if (!rows.some((entry) => entry.textContent?.includes(label)))
      throw new Error(`Missing patch candidate selection option: ${label}`);
  for (const row of rows) {
    const checkbox = row.querySelector("input[type='checkbox']");
    const selected = labels.some((label) => row.textContent?.includes(label));
    if (checkbox && checkbox.checked !== selected) checkbox.click();
  }
  const confirm = document.querySelector(".rw-modal.select-modal .selconfirm");
  if (!confirm) throw new Error("Missing patch candidate confirm button");
  confirm.click();
};

export const clickPatchCandidateSelectionOption = async (label) => selectPatchCandidates([label]);

export const getInputStackFileName = () => {
  const candidates = Array.from(document.querySelectorAll("#rom-weaver-list-input-stack .nmline[data-file-name]"))
    .map((entry) => entry.getAttribute("data-file-name")?.trim() || "")
    .filter(Boolean);
  return (
    candidates.find((entry) => /^[^<>:"|?*\n\r]+?\.[a-z0-9]{2,5}$/i.test(entry)) ||
    candidates.find((entry) => /\.[a-z0-9]{2,5}\b/i.test(entry)) ||
    candidates.find((entry) => !/^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB)$/i.test(entry)) ||
    ""
  );
};
export const getOutputFileNameValue = () => document.getElementById("rom-weaver-input-output-file-name")?.value || "";

export const waitForInputStackFileName = async () => {
  const state = await waitForState(() => {
    if (hasStagingProgress()) return null;
    const fileName = getInputStackFileName();
    const trimmedName = fileName?.trim() || "";
    if (trimmedName && !/^\(\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB)\)$/i.test(trimmedName)) {
      return { fileName: trimmedName, kind: "ready" };
    }
    const errorText = getRuntimeErrorText();
    if (errorText) return { errorText, kind: "error" };
    return null;
  }, 60000);
  expect(state).not.toBeNull();
  expect(state?.kind, state && "errorText" in state ? state.errorText : "").toBe("ready");
  return state?.fileName || "";
};

export const clearOpfsInputDirectory = async () => {
  if (!navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  // Removals fail (silently) while a worker still holds a sync access handle on an entry, and a
  // leftover file makes the next test's extraction collide and drop outputs. Verify the directory
  // actually emptied and retry briefly so handle releases from a just-terminated worker can land.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let remaining = 0;
    for await (const [name] of root.entries()) {
      if (name === ".rom-weaver-opfs-scratch") continue;
      remaining += 1;
      await root.removeEntry(name, { recursive: true }).catch(() => undefined);
    }
    if (!remaining) return;
    await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  }
};

export const clearOpfsOutputDirectory = async () => {
  if (!navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    for await (const [name] of root.entries()) {
      if (name === ".rom-weaver-opfs-scratch") continue;
      await root.removeEntry(name, { recursive: true }).catch(() => undefined);
    }
    if (!(await listOpfsOutputFiles().catch(() => [])).length) return;
    await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  }
};

const listOpfsWorkFiles = async () => {
  if (!navigator.storage?.getDirectory) return [];
  const root = await navigator.storage.getDirectory();
  const files = [];
  const walk = async (dirHandle, prefix) => {
    for await (const [name, handle] of dirHandle.entries()) {
      if (name === ".rom-weaver-opfs-scratch") continue;
      const nextPath = `${prefix}/${name}`;
      if (handle.kind === "file") {
        const file = await handle.getFile().catch(() => null);
        if (file) {
          files.push({
            name,
            path: nextPath,
            size: file.size,
          });
        }
        continue;
      }
      await walk(handle, nextPath).catch(() => undefined);
    }
  };
  await walk(root, "work");
  return files;
};

const listOpfsInputFiles = listOpfsWorkFiles;

export const listOpfsInputFilesMatching = async (fragment) => {
  const files = await listOpfsInputFiles();
  return files.filter((entry) => entry.path.includes(fragment));
};

export const listOpfsStagedInputSourceFiles = async (fragment = "") => {
  const files = await listOpfsInputFiles();
  return files.filter(
    (entry) => entry.path.includes(fragment) && /(?:chd-input|chd-track|rvz-input|z3ds-input)/.test(entry.path),
  );
};

export const listOpfsOutputFiles = async () => {
  const files = await listOpfsWorkFiles();
  return files.filter((entry) => /^game \[change\](?:\.(?:7z|bin|zip))?$/i.test(entry.name));
};

const releaseRetainedSources = async () => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const retainedSources = getActiveBrowserVirtualFiles()
      .map((entry) => entry.source)
      .filter((source) => source !== undefined);
    if (!retainedSources.length) return;
    await browserRuntime.workerIo.releaseSources?.(retainedSources);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 40));
  }
};

export const installPatcherTestHooks = () => {
  // afterEach below unmounts, releases sources, resets the runner and empties OPFS, and the next
  // beforeEach runs right after it, so a test that follows a completed afterEach starts clean.
  // The file's first test, and one after a failed teardown, get the full reset.
  let startsClean = false;
  beforeEach(async () => {
    if (!startsClean) {
      mountedRoot?.unmount?.();
      mountedRoot = null;
      await new Promise((resolve) => globalThis.setTimeout(resolve, 40));
      // Virtual File-backed sources are intentionally retained briefly for sequential workflow passes.
      // A new test must release that cache explicitly or the old guest name can force an extracted
      // output to become `name-2.ext`.
      await releaseRetainedSources();
      // Reset the runner BEFORE clearing OPFS: the previous test's worker holds sync access handles
      // on extracted files, and removals silently fail while those are open. Terminating first lets
      // the clear actually empty the directory.
      await resetRomWeaverRunner();
      await clearOpfsInputDirectory();
    }
    startsClean = false;
    // No warm-up here: the runner pool creates a worker on first use, so a test that never runs a
    // command no longer pays for a worker and wasm instance it does not need.
    // A previous test may have left a routing hash behind; a fresh mount must
    // not inherit it.
    if (globalThis.location.hash) {
      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        globalThis.location.pathname + globalThis.location.search,
      );
    }
    document.body.innerHTML = '<div id="app"></div>';
  });

  afterEach(async () => {
    // Let React's final option-sync effects drain while their workflow is
    // still alive; unmounting first would dispose it underneath that queue.
    await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
    mountedRoot?.unmount?.();
    mountedRoot = null;
    // Form cleanup disposes its workflow asynchronously. Finish the worker and
    // OPFS teardown here so it cannot overlap the next test's staging pass.
    await new Promise((resolve) => globalThis.setTimeout(resolve, 40));
    await releaseRetainedSources();
    await resetRomWeaverRunner();
    // clearOpfsInputDirectory returns only once the directory is verified empty, so no settle delay.
    await clearOpfsInputDirectory();
    startsClean = true;
  });
};
