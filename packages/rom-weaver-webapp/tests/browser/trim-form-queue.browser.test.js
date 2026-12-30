import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { preloadCatalog } from "../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { TrimPatchForm } from "../../src/public/react/trim-form.tsx";

const workflowMockState = {
  inputDeferred: null,
  inputSetCalls: 0,
  emitChecksumProgress: false,
  inputStateOverrides: {},
  instances: [],
  runCalls: 0,
  runDeferred: null,
};

let mountedRoot = null;

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return {
    promise,
    reject: (error) => reject(error),
    resolve: (value) => resolve(value),
  };
};

const getRoot = () => {
  const existing = document.getElementById("app");
  if (existing) return existing;
  const element = document.createElement("div");
  element.id = "app";
  document.body.appendChild(element);
  return element;
};

const mount = (element) => {
  mountedRoot?.unmount?.();
  mountedRoot = null;
  const root = createRoot(getRoot());
  root.render(element);
  mountedRoot = root;
  return root;
};

const setFormControlValue = (element, value) => {
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value");
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

class MockTrimWorkflow {
  constructor(options = {}) {
    this.id = options.id || "mock-trim";
    this.input = null;
    this.listeners = new Map();
    this.settings = options.settings || {};
    workflowMockState.instances.push(this);
  }

  abort() {
    this.aborted = true;
    const error = Object.assign(new Error("Workflow was cancelled"), { code: "CANCELLED" });
    this.runReject?.(error);
  }

  dispose() {
    return Promise.resolve();
  }

  emitProgress(label) {
    for (const handler of this.listeners.get("progress") || []) {
      handler({
        details: {
          role: "input",
          stage: "input",
        },
        hasProgress: true,
        label,
        message: label,
        percent: null,
        role: "input",
        stage: "input",
      });
    }
  }

  getInput() {
    return this.input;
  }

  off(event, handler) {
    this.listeners.get(event)?.delete(handler);
  }

  on(event, handler) {
    const handlers = this.listeners.get(event) || new Set();
    handlers.add(handler);
    this.listeners.set(event, handlers);
  }

  run() {
    workflowMockState.runCalls += 1;
    return new Promise((resolve, reject) => {
      this.runReject = reject;
      workflowMockState.runDeferred.promise.then(() => {
        resolve({
          output: {
            dispose: () => Promise.resolve(),
            fileName: this.outputName || "game (trimmed).bin",
            saveAs: () => Promise.resolve(),
            size: 4,
          },
          sizeSummary: {
            inputSize: 4,
            outputSize: 4,
            rawSize: 4,
            trimTimeMs: 1,
          },
        });
      });
    });
  }

  setInput(source) {
    workflowMockState.inputSetCalls += 1;
    this.emitProgress("Preparing ROM...");
    return workflowMockState.inputDeferred.promise.then(() => {
      // An empty file reports checksum progress but never a completion event.
      if (workflowMockState.emitChecksumProgress) {
        for (const handler of this.listeners.get("progress") || []) {
          handler({
            details: { role: "input", stage: "checksum" },
            hasProgress: true,
            label: "Calculating checksums...",
            message: "Calculating checksums...",
            percent: 100,
            role: "input",
            stage: "checksum",
          });
        }
      }
      this.input = {
        fileName: source?.name || "game.bin",
        selectedCandidateId: "input",
        size: source?.size || 4,
        status: "ready",
        warnings: [],
        ...workflowMockState.inputStateOverrides,
      };
    });
  }

  setSettings(settings) {
    this.settings = settings;
    return Promise.resolve();
  }

  setOutputFormat(outputFormat) {
    this.outputFormat = outputFormat;
    return Promise.resolve();
  }

  setOutputName(outputName) {
    this.outputName = outputName;
    return Promise.resolve();
  }

  setMode(mode) {
    this.mode = mode;
    return Promise.resolve();
  }
}

const withTrimWorkflowMock = (props = {}) => ({
  trimWorkflow: MockTrimWorkflow,
  ...props,
});

const getOutputWaitingText = () => document.querySelector(".outcard .result-actions .fileprog")?.textContent || "";

// Starting a run opens an informational warning; it never gates the run, so dismissing it is optional.
const dismissTrimWarning = async () => {
  await expect.poll(() => document.querySelector(".confirm-card")?.textContent || "").toContain("Trimming this ROM");
  const buttons = Array.from(document.querySelectorAll(".confirm-card button"));
  expect(buttons.map((button) => button.textContent)).toEqual(["Got it"]);
  buttons[0].click();
  await expect.poll(() => document.querySelector(".confirm-card")).toBeNull();
};

const queueTrim = async () => {
  const trimButton = document.getElementById("trim-builder-button-run");
  expect(trimButton).toBeInstanceOf(HTMLButtonElement);
  expect(trimButton.disabled).toBe(false);
  trimButton.click();
  await dismissTrimWarning();
  await expect.poll(getOutputWaitingText).toContain("Waiting for other actions");
};

// Spanish is a lazy chunk in the app (the boot gate preloads it there); the
// assertions below read translated text synchronously, so land it first.
beforeAll(() => preloadCatalog("es"));

beforeEach(() => {
  mountedRoot?.unmount?.();
  mountedRoot = null;
  document.body.innerHTML = '<div id="app"></div>';
  workflowMockState.inputDeferred = createDeferred();
  workflowMockState.inputSetCalls = 0;
  workflowMockState.emitChecksumProgress = false;
  workflowMockState.inputStateOverrides = {};
  workflowMockState.instances = [];
  workflowMockState.runDeferred = createDeferred();
  workflowMockState.runCalls = 0;
});

afterEach(() => {
  mountedRoot?.unmount?.();
  mountedRoot = null;
});

test("Trim explains that dropped patches belong in Apply", async () => {
  mount(
    createElement(
      RomWeaverSettingsProvider,
      { settings: { language: "es" } },
      createElement(
        TrimPatchForm,
        withTrimWorkflowMock({
          pageDrop: { files: [new File([], "hack.ips")], id: 1 },
        }),
      ),
    ),
  );

  await expect
    .poll(() => document.getElementById("trim-builder-input-notice")?.textContent || "")
    .toContain("Los parches corresponden a Aplicar");
  expect(document.querySelector("#trim-builder-row-source .file")).toBeNull();
});

test("Trim asks which dropped ROM to use", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({
        pageDrop: {
          files: [new File([], "first.bin"), new File([], "chosen.bin")],
          id: 1,
        },
      }),
    ),
  );

  await expect.poll(() => document.querySelector(".rw-modal.select-modal")?.textContent || "").toContain("ROM");
  const option = Array.from(document.querySelectorAll(".rw-modal.select-modal .seltree button")).find((button) =>
    button.textContent?.includes("chosen.bin"),
  );
  expect(option).toBeInstanceOf(HTMLButtonElement);
  option.click();

  await expect
    .poll(() => document.querySelector("#trim-builder-row-source .card")?.textContent || "")
    .toContain("chosen.bin");
  expect(document.querySelector("#trim-builder-row-source .card")?.textContent || "").not.toContain("unused.bin");
  expect(document.getElementById("trim-builder-input-notice")).toBeNull();
});

test("Trim keeps its existing source when a dropped ROM choice is cancelled", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({
        defaultSource: new File([], "existing.bin"),
        pageDrop: {
          files: [new File([], "first.bin"), new File([], "second.bin")],
          id: 1,
        },
      }),
    ),
  );

  await expect.poll(() => document.querySelector(".rw-modal.select-modal")?.textContent || "").toContain("ROM");
  const closeButton = document.querySelector(".rw-modal.select-modal .modal-head button[aria-label='Close']");
  expect(closeButton).toBeInstanceOf(HTMLButtonElement);
  closeButton.click();

  await expect
    .poll(() => document.querySelector("#trim-builder-row-source .card")?.textContent || "")
    .toContain("existing.bin");
});

test("trim output edits stay enabled while queued and cancel the queued run", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.bin") }),
    ),
  );

  await expect.poll(() => document.querySelectorAll(".stage-status").length).toBeGreaterThan(0);

  const outputName = document.getElementById("trim-builder-output-file");
  const outputFormat = document.getElementById("trim-builder-select-output-format");
  const outputCompression = document.getElementById("trim-builder-select-output-compression");
  expect(outputName).toBeInstanceOf(HTMLTextAreaElement);
  expect(outputFormat).toBeInstanceOf(HTMLSelectElement);
  expect(outputCompression).toBeInstanceOf(HTMLSelectElement);

  await queueTrim();
  expect(outputName.disabled).toBe(false);
  setFormControlValue(outputName, "trimmed-name");
  await expect.poll(getOutputWaitingText).toBe("");

  await queueTrim();
  expect(outputFormat.disabled).toBe(false);
  setFormControlValue(outputFormat, "zip");
  await expect.poll(getOutputWaitingText).toBe("");

  await queueTrim();
  expect(outputCompression.disabled).toBe(false);
  setFormControlValue(outputCompression, "7z");
  await expect.poll(getOutputWaitingText).toBe("");

  workflowMockState.inputDeferred.resolve();
  await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  expect(workflowMockState.runCalls).toBe(0);
});

test("trim queued output cancel button clears the queued run", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.bin") }),
    ),
  );

  await expect.poll(() => document.querySelectorAll(".stage-status").length).toBeGreaterThan(0);
  await queueTrim();

  const cancelButton = document.querySelector("button[aria-label='Cancel queued trim']");
  expect(cancelButton).toBeInstanceOf(HTMLButtonElement);
  expect(cancelButton.textContent).toBe("");
  cancelButton.click();
  await expect.poll(getOutputWaitingText).toBe("");

  workflowMockState.inputDeferred.resolve();
  await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  expect(workflowMockState.runCalls).toBe(0);
});

test("trim active output cancel button aborts the workflow without an error notice", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.bin") }),
    ),
  );

  workflowMockState.inputDeferred.resolve();
  await expect.poll(() => workflowMockState.instances[0]?.getInput()?.status).toBe("ready");

  const trimButton = document.getElementById("trim-builder-button-run");
  expect(trimButton).toBeInstanceOf(HTMLButtonElement);
  trimButton.click();
  await dismissTrimWarning();
  await expect.poll(() => workflowMockState.runCalls).toBe(1);

  await expect.poll(() => document.querySelector("button[aria-label='Cancel trim']")).toBeInstanceOf(HTMLButtonElement);
  const cancelButton = document.querySelector("button[aria-label='Cancel trim']");
  expect(cancelButton).toBeInstanceOf(HTMLButtonElement);
  cancelButton.click();

  await expect.poll(() => workflowMockState.instances[0]?.aborted).toBe(true);
  await expect.poll(getOutputWaitingText).toBe("");
  expect(document.getElementById("trim-builder-row-error-message")).toBeNull();
});

test("trim output edits after completion reuse prepared source", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.bin") }),
    ),
  );

  workflowMockState.inputDeferred.resolve();
  await expect.poll(() => workflowMockState.instances[0]?.getInput()?.status).toBe("ready");
  await expect.poll(() => workflowMockState.inputSetCalls).toBe(1);

  const firstTrimButton = document.getElementById("trim-builder-button-run");
  expect(firstTrimButton).toBeInstanceOf(HTMLButtonElement);
  firstTrimButton.click();
  await dismissTrimWarning();
  await expect.poll(() => workflowMockState.runCalls).toBe(1);
  workflowMockState.runDeferred.resolve();
  await expect
    .poll(() => document.getElementById("trim-builder-button-run")?.textContent.toUpperCase() || "")
    .toContain("DOWNLOAD");

  workflowMockState.runDeferred = createDeferred();
  const outputFormat = document.getElementById("trim-builder-select-output-format");
  const outputCompression = document.getElementById("trim-builder-select-output-compression");
  expect(outputFormat).toBeInstanceOf(HTMLSelectElement);
  expect(outputCompression).toBeInstanceOf(HTMLSelectElement);
  setFormControlValue(outputFormat, "zip");
  setFormControlValue(outputCompression, "7z");
  await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  expect(workflowMockState.inputSetCalls).toBe(1);

  const trimButton = document.getElementById("trim-builder-button-run");
  expect(trimButton).toBeInstanceOf(HTMLButtonElement);
  await expect.poll(() => trimButton.textContent || "").toContain("Trim & download");
  trimButton.click();
  await dismissTrimWarning();
  await expect.poll(() => workflowMockState.runCalls).toBe(2);
  expect(workflowMockState.inputSetCalls).toBe(1);
});

test("trim queued run cancels when source preparation warns", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.bin") }),
    ),
  );

  await expect.poll(() => document.querySelectorAll(".stage-status").length).toBeGreaterThan(0);
  await queueTrim();
  workflowMockState.inputStateOverrides = {
    warnings: [{ code: "SOURCE_WARNING", message: "Source warning" }],
  };
  workflowMockState.inputDeferred.resolve();
  await expect
    .poll(() => document.getElementById("trim-builder-source-error-message")?.textContent || "")
    .toContain("Source warning");
  expect(document.querySelector("#trim-builder-source-error-message .notice-x")).toBeNull();
  expect(document.getElementById("trim-builder-row-error-message")).toBeNull();
  await expect.poll(getOutputWaitingText).toBe("");
  await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  expect(workflowMockState.runCalls).toBe(0);
});

test("trim is disabled with the reason when the staged input cannot be trimmed", async () => {
  workflowMockState.inputStateOverrides = {
    trimSupported: false,
    warnings: [{ code: "TRIM_UNSUPPORTED", message: "This input does not support trimming" }],
  };
  workflowMockState.inputDeferred.resolve();
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "plain.bin") }),
    ),
  );
  await expect
    .poll(() => document.getElementById("trim-builder-source-error-message")?.textContent || "")
    .toContain("This input does not support trimming");
  const trimButton = document.getElementById("trim-builder-button-run");
  expect(trimButton.disabled).toBe(true);
  trimButton.click();
  await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  expect(document.querySelector(".confirm-card")).toBeNull();
  expect(workflowMockState.runCalls).toBe(0);
  // The output step explains what Trim supports instead of only disabling the button.
  const summary = document.getElementById("trim-builder-run-summary");
  expect(summary?.textContent).toContain("Nintendo DS/DSi, Game Boy Advance, Nintendo 3DS, and Xbox XISO");
  expect(summary?.textContent).toContain("Compress");
});

const GAMECUBE_UNSUPPORTED_OVERRIDES = {
  romType: { recommendedFormat: "rvz" },
  trimSupported: false,
  warnings: [
    {
      code: "TRIM_UNSUPPORTED",
      message: "This input does not support trimming. Use Compress to convert GameCube and Wii discs to RVZ.",
    },
  ],
};

const getOfferedOutputFormats = () =>
  Array.from(document.getElementById("trim-builder-select-output-format")?.options || []).map((option) => option.value);

test("trim offers rvz for a disc until the staged input is flagged as untrimmable", async () => {
  workflowMockState.inputStateOverrides = { romType: { recommendedFormat: "rvz" } };
  workflowMockState.inputDeferred.resolve();
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.gcm") }),
    ),
  );
  await expect.poll(getOfferedOutputFormats).toContain("rvz");
});

test("trim offers no CHD or RVZ output for a GameCube/Wii disc flagged as untrimmable", async () => {
  workflowMockState.inputStateOverrides = GAMECUBE_UNSUPPORTED_OVERRIDES;
  workflowMockState.inputDeferred.resolve();
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({
        defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.gcm"),
        outputFormat: "rvz",
      }),
    ),
  );
  await expect
    .poll(() => document.getElementById("trim-builder-source-error-message")?.textContent || "")
    .toContain("Use Compress");
  const offered = getOfferedOutputFormats();
  expect(offered).not.toContain("rvz");
  expect(offered).not.toContain("chd");
  expect(document.getElementById("trim-builder-select-output-format").value).not.toBe("rvz");
});

test("trim drops a click queued during staging when the support probe flags the disc", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({ defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.gcm") }),
    ),
  );
  await expect.poll(() => document.querySelectorAll(".stage-status").length).toBeGreaterThan(0);
  await queueTrim();

  workflowMockState.inputStateOverrides = GAMECUBE_UNSUPPORTED_OVERRIDES;
  workflowMockState.inputDeferred.resolve();
  await expect
    .poll(() => document.getElementById("trim-builder-source-error-message")?.textContent || "")
    .toContain("Use Compress");
  await expect.poll(getOutputWaitingText).toBe("");
  expect(document.getElementById("trim-builder-button-run").disabled).toBe(true);
  await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  expect(workflowMockState.runCalls).toBe(0);
});

test("trim queued default format follows unambiguous special compression input", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({
        defaultSettings: {
          defaultCompression: "zip/special",
        },
        defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.3ds"),
      }),
    ),
  );

  await expect
    .poll(() => document.getElementById("trim-builder-select-output-format") instanceof HTMLSelectElement)
    .toBe(true);
  const outputFormat = document.getElementById("trim-builder-select-output-format");
  expect(outputFormat).toBeInstanceOf(HTMLSelectElement);
  await expect.poll(() => outputFormat.value).toBe("z3ds");

  await queueTrim();
  workflowMockState.inputDeferred.resolve();
  await expect.poll(() => workflowMockState.runCalls).toBe(1);
  expect(workflowMockState.instances[0]?.outputFormat).toBe("z3ds");
  expect(workflowMockState.instances[0]?.outputName).toMatch(/\.zcci$/);
});

test("trim queued default format does not guess for iso input", async () => {
  mount(
    createElement(
      TrimPatchForm,
      withTrimWorkflowMock({
        defaultSettings: {
          defaultCompression: "zip/special",
        },
        defaultSource: new File([new Uint8Array([0, 1, 2, 3])], "game.iso"),
      }),
    ),
  );

  await expect
    .poll(() => document.getElementById("trim-builder-select-output-format") instanceof HTMLSelectElement)
    .toBe(true);
  const outputFormat = document.getElementById("trim-builder-select-output-format");
  expect(outputFormat).toBeInstanceOf(HTMLSelectElement);
  await expect.poll(() => outputFormat.value).toBe("zip");

  await queueTrim();
  workflowMockState.inputDeferred.resolve();
  await expect.poll(() => workflowMockState.runCalls).toBe(1);
  expect(workflowMockState.instances[0]?.outputFormat).toBe("zip");
});

test("trim staging clears checksum progress once the source settles", async () => {
  workflowMockState.emitChecksumProgress = true;
  mount(
    createElement(TrimPatchForm, withTrimWorkflowMock({ defaultSource: new File([new Uint8Array(0)], "empty.bin") })),
  );
  await expect.poll(() => workflowMockState.inputSetCalls).toBe(1);
  workflowMockState.inputDeferred.resolve();
  await expect.poll(() => document.getElementById("trim-builder-button-run")?.disabled).toBe(false);
  await expect.poll(() => document.getElementById("trim-input-stage")).toBeNull();
});
