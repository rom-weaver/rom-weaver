import { expect, test } from "vitest";
import { ApplyWorkflow } from "../../src/platform/browser/browser-api.ts";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { parseGdiFileReferences } from "../../src/lib/input/archive.ts";

const RAW_ROM = "tests/fixtures/archive_sources/game.bin";
const RAW_PATCH = "tests/fixtures/archive_sources/change.ips";
const ONE_PATCH_7Z = "tests/fixtures/archives/one-patch.7z";
const ONE_ROM_ZIP = "tests/fixtures/archives/one-rom.zip";
const MULTI_PATCH_ZIP = "tests/fixtures/archives/multi-patch.zip";

const loadFixtureFile = async (filePath, type = "application/octet-stream") => {
  const response = await fetch(`/${filePath}`);
  if (!response.ok) throw new Error(`Failed to load fixture ${filePath}`);
  const bytes = await response.arrayBuffer();
  return new File([bytes], filePath.split("/").pop() || "input.bin", { type });
};

// Leftover OPFS work files from earlier tests collide with extract-all outputs of the same name
// (the colliding leaf gets dropped from the output list), so clear the work area first.
const clearOpfsWorkFiles = async () => {
  if (!navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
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

const createZcciFixtureFile = async () => {
  const sourceBytes = new Uint8Array(64 * 1024);
  sourceBytes.set([0x4e, 0x43, 0x53, 0x44], 0);
  for (let index = 4; index < sourceBytes.length; index += 1) sourceBytes[index] = index % 251;
  const source = new File([sourceBytes], "source.cci", { type: "application/octet-stream" });
  const result = await browserRuntime.compression.create?.({
    fileName: source.name,
    format: "z3ds",
    options: {
      threads: 1,
    },
    outputName: "game.zcci",
    source: {
      fileName: source.name,
      source,
    },
  });
  const output = result?.output;
  if (!output) throw new Error("ZCCI fixture compression did not return output");
  try {
    const blob = await browserRuntime.publicOutput.getBlob(output);
    return new File([blob], "game.zcci", { type: "application/octet-stream" });
  } finally {
    await output.dispose().catch(() => undefined);
  }
};

const readUint16Le = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const readUint32Le = (bytes, offset) =>
  (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;

const readZipCentralDirectoryEntries = (bytes) => {
  const entries = [];
  const decoder = new TextDecoder();
  for (let offset = 0; offset <= bytes.length - 46; offset += 1) {
    if (readUint32Le(bytes, offset) !== 0x02014b50) continue;
    const fileNameLength = readUint16Le(bytes, offset + 28);
    const extraLength = readUint16Le(bytes, offset + 30);
    const commentLength = readUint16Le(bytes, offset + 32);
    const fileNameStart = offset + 46;
    const fileNameEnd = fileNameStart + fileNameLength;
    entries.push({
      compressedSize: readUint32Le(bytes, offset + 20),
      fileName: decoder.decode(bytes.subarray(fileNameStart, fileNameEnd)),
      localHeaderOffset: readUint32Le(bytes, offset + 42),
      method: readUint16Le(bytes, offset + 10),
      uncompressedSize: readUint32Le(bytes, offset + 24),
    });
    offset = fileNameEnd + extraLength + commentLength - 1;
  }
  return entries;
};

const readZipStoredEntryData = (bytes, entry) => {
  const offset = entry.localHeaderOffset;
  expect(readUint32Le(bytes, offset)).toBe(0x04034b50);
  const fileNameLength = readUint16Le(bytes, offset + 26);
  const extraLength = readUint16Le(bytes, offset + 28);
  const dataStart = offset + 30 + fileNameLength + extraLength;
  return bytes.subarray(dataStart, dataStart + entry.compressedSize);
};

const createTraceWorkflow = () => {
  const logs = [];
  const workflow = new ApplyWorkflow({
    settings: {
      logging: {
        level: "trace",
        sink: (record) => {
          logs.push(record || {});
        },
      },
    },
  });
  return { logs, workflow };
};

test.each(["track01.bin", "tracks/track01.bin", "TRACK01.BIN"])(
  "apply workflow preserves a loose GDI and exact patched track bytes in raw output (%s reference)",
  async (reference) => {
    const workflow = new ApplyWorkflow({
      settings: { output: { compression: "none" }, workers: { threads: 1 } },
    });
    const trackBytes = new Uint8Array(8 * 2352);
    for (let index = 0; index < trackBytes.length; index++) trackBytes[index] = index % 251;
    const gdiText = `1\n1 45000 4 2352 ${reference} 0\n`;
    try {
      await workflow.setInput([new File([gdiText], "disc.gdi"), new File([trackBytes], "track01.bin")]);
      await workflow.addPatch(await loadFixtureFile(RAW_PATCH));
      const result = await workflow.run();
      try {
        const blob = await result.output.getBlob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const entries = readZipCentralDirectoryEntries(bytes);
        expect(entries).toHaveLength(2);
        const sheet = entries.find((entry) => entry.fileName.endsWith(".gdi"));
        const track = entries.find((entry) => entry.fileName.endsWith(".bin"));
        expect(sheet).toBeTruthy();
        expect(track).toBeTruthy();
        expect(sheet.method).toBe(0);
        expect(track.method).toBe(0);
        const sheetText = new TextDecoder().decode(readZipStoredEntryData(bytes, sheet));
        expect(parseGdiFileReferences(sheetText)).toEqual([track.fileName]);
        trackBytes[1] = 0x58;
        expect(readZipStoredEntryData(bytes, track)).toEqual(trackBytes);
      } finally {
        await result.output.dispose();
      }
    } finally {
      await workflow.dispose();
    }
  },
);

test("apply workflow resolves RVZ inputs to extracted names during staging", async () => {
  const workflow = new ApplyWorkflow();
  const progressEvents = [];
  workflow.on("progress", (event) => progressEvents.push(event));
  try {
    await workflow.setInput(await loadFixtureFile("tests/fixtures/browser-generated/game.rvz"));
    const input = workflow.getInput();
    expect(input?.fileName).toBe("game.iso");
    expect(input?.wasDecompressed).toBe(true);
    expect(input?.parentCompressions?.map((entry) => entry.fileName) || []).toContain("game.rvz");
    const lastExtractIndex = progressEvents.findLastIndex(
      (event) => event.role === "input" && event.stage === "decompress",
    );
    const checksumIndex = progressEvents.findIndex((event) => event.role === "input" && event.stage === "checksum");
    expect(lastExtractIndex).toBeGreaterThanOrEqual(0);
    expect(checksumIndex).toBe(-1);
  } finally {
    await workflow.dispose();
  }
});

test("apply workflow resolves ZCCI inputs to extracted CCI names during staging", async () => {
  const progressEvents = [];
  const workflow = new ApplyWorkflow({
    settings: {
      workers: {
        threads: 1,
      },
    },
  });
  workflow.on("progress", (event) => progressEvents.push(event));
  try {
    await workflow.setInput(await createZcciFixtureFile());
    const input = workflow.getInput();
    expect(input?.fileName).toBe("game.cci");
    expect(input?.wasDecompressed).toBe(true);
    expect(input?.parentCompressions?.map((entry) => entry.fileName) || []).toContain("game.zcci");
    expect(input?.parentCompressions?.map((entry) => entry.fileName) || []).not.toContain("game.z3ds");
    expect(progressEvents.map((event) => `${event.label || ""} ${event.message || ""}`).join("\n")).not.toMatch(
      /game\.z3ds/i,
    );
  } finally {
    await workflow.dispose();
  }
});

test("apply workflow resolves CHD inputs to extracted names during staging", async () => {
  const { workflow, logs } = createTraceWorkflow();
  const progressEvents = [];
  workflow.on("progress", (event) => progressEvents.push(event));
  try {
    await workflow.setInput(await loadFixtureFile("tests/fixtures/browser-generated/game-cd.chd"));
    const input = workflow.getInput();
    expect(input?.fileName).not.toMatch(/\.chd$/i);
    expect(input?.chdMode).toBe("cd");
    expect(input?.wasDecompressed).toBe(true);
    const chdModeIndex = progressEvents.findIndex(
      (event) => event.role === "input" && event.stage === "decompress" && event.details?.chdMode === "cd",
    );
    expect(chdModeIndex).toBeGreaterThanOrEqual(0);
    const messages = logs.map((entry) => String(entry?.message || ""));
    const modeTraceIndex = messages.indexOf("input.archive.chd-mode");
    const descentStartIndex = messages.indexOf("input.archive.descent.start");
    expect(modeTraceIndex).toBeGreaterThanOrEqual(0);
    expect(descentStartIndex).toBeGreaterThanOrEqual(0);
    expect(modeTraceIndex).toBeGreaterThan(descentStartIndex);
    const checksumIndex = progressEvents.findIndex((event) => event.role === "input" && event.stage === "checksum");
    expect(checksumIndex).toBe(-1);
  } finally {
    await workflow.dispose();
  }
});

test("patch archive staging extract dispatch omits checksum args in browser", async () => {
  const { workflow, logs } = createTraceWorkflow();
  try {
    await workflow.setInput(await loadFixtureFile(RAW_ROM));
    await workflow.addPatch(await loadFixtureFile(ONE_PATCH_7Z, "application/x-7z-compressed"));
    await expect
      .poll(
        () =>
          workflow
            .getPatches()
            .map((patch) => patch.fileName)
            .join(","),
        { timeout: 30000 },
      )
      .toMatch(/change\.ips/i);
    await expect
      .poll(
        () =>
          logs
            .filter((entry) => entry?.namespace === "runtime:rom-weaver")
            .map((entry) => String(entry?.message || "").trim())
            .some((line) => line.includes('command="extract"')),
        { timeout: 30000 },
      )
      .toBe(true);
    const ingestDispatch = logs.find(
      (entry) =>
        String(entry?.message || "") === "runJson ingest dispatch" &&
        String(entry?.details?.sourcePath || "").includes("one-patch.7z"),
    );
    expect(ingestDispatch).toBeDefined();
    expect(ingestDispatch?.details?.checksum ?? []).toEqual([]);
    expect(ingestDispatch?.details?.command?.args?.checksum ?? []).toEqual([]);
  } finally {
    await workflow.dispose();
  }
});

test("patch archive candidate discovery extracts the archive once", async () => {
  await clearOpfsWorkFiles();
  const { workflow, logs } = createTraceWorkflow();
  try {
    await workflow.setInput(await loadFixtureFile(RAW_ROM));
    await workflow.addPatch(await loadFixtureFile(MULTI_PATCH_ZIP, "application/zip"));
    const patch = workflow.getPatches()[0];
    expect(patch?.status).toBe("needsSelection");
    const fileCandidates = (patch?.candidates || []).filter((candidate) => candidate.type === "file");
    expect(fileCandidates.length).toBeGreaterThan(0);
    expect(fileCandidates.every((candidate) => typeof candidate.size === "number" && candidate.size > 0)).toBe(true);
    // Discovery runs one descending extract-all over the archive; candidates must not each pay
    // their own extract dispatch.
    const extractDispatches = logs.filter(
      (entry) =>
        String(entry?.message || "") === "runJson ingest dispatch" &&
        String(entry?.details?.sourcePath || "").includes("multi-patch.zip"),
    );
    expect(extractDispatches).toHaveLength(1);
  } finally {
    await workflow.dispose();
  }
});

test("RVZ staging emits descent trace events", async () => {
  const { workflow, logs } = createTraceWorkflow();
  try {
    await workflow.setInput(await loadFixtureFile("tests/fixtures/browser-generated/game.rvz"));
    const messages = logs.map((entry) => String(entry?.message || ""));
    // Input preparation runs one descending extract instead of separate list + extract passes.
    const descentStartIndex = messages.indexOf("input.archive.descent.start");
    const descentFinishIndex = messages.indexOf("input.archive.descent.finish");
    const workerTraceLines = logs
      .filter((entry) => entry?.namespace === "runtime:rom-weaver")
      .map((entry) => String(entry?.message || "").trim())
      .filter((line) => !!line);
    expect(descentStartIndex).toBeGreaterThanOrEqual(0);
    expect(descentFinishIndex).toBeGreaterThanOrEqual(0);
    expect(descentFinishIndex).toBeGreaterThan(descentStartIndex);
    expect(workerTraceLines.length).toBeGreaterThan(0);
    expect(workerTraceLines.some((line) => line.includes('command="ingest"'))).toBe(true);
  } finally {
    await workflow.dispose();
  }
});

test("apply workflow abort preserves staged input for the next run", async () => {
  const { workflow, logs } = createTraceWorkflow();
  try {
    await workflow.setOutputFormat("none");
    await workflow.setInput(await loadFixtureFile(ONE_ROM_ZIP, "application/zip"));

    const pendingRun = workflow.run();
    workflow.abort();
    await expect(pendingRun).rejects.toMatchObject({ code: "CANCELLED" });

    const logStart = logs.length;
    const result = await workflow.run();
    await result.output.dispose();

    const secondRunLogs = logs.slice(logStart);
    expect(secondRunLogs.some((record) => String(record?.message || "") === "input.archive.extract.start")).toBe(false);
    expect(
      secondRunLogs.some(
        (record) =>
          record?.namespace === "workflow:apply" &&
          record?.message === "stage.skip" &&
          record?.details?.stage === "input.prepare" &&
          record?.details?.reason === "prepared input assets supplied",
      ),
    ).toBe(true);
  } finally {
    await workflow.dispose();
  }
});

test("CHD staging emits descent trace events", async () => {
  const { workflow, logs } = createTraceWorkflow();
  try {
    await workflow.setInput(await loadFixtureFile("tests/fixtures/browser-generated/game-cd.chd"));
    const messages = logs.map((entry) => String(entry?.message || ""));
    const workerTraceLines = logs
      .filter((entry) => entry?.namespace === "runtime:rom-weaver")
      .map((entry) => String(entry?.message || "").trim())
      .filter((line) => !!line);
    // Input preparation runs one descending extract instead of separate list + extract passes.
    const descentStartIndex = messages.indexOf("input.archive.descent.start");
    const descentFinishIndex = messages.indexOf("input.archive.descent.finish");
    const checksumDispatch = logs.find((entry) => String(entry?.message || "") === "runJson checksum dispatch");
    expect(descentStartIndex).toBeGreaterThanOrEqual(0);
    expect(descentFinishIndex).toBeGreaterThanOrEqual(0);
    expect(descentFinishIndex).toBeGreaterThan(descentStartIndex);
    expect(workerTraceLines.length).toBeGreaterThan(0);
    expect(workerTraceLines.some((line) => line.includes('command="extract"'))).toBe(true);
    expect(checksumDispatch).toBeUndefined();
  } finally {
    await workflow.dispose();
  }
});

test.each(["default", "custom", "cue extension", "reserved characters", "dotted version"])(
  "apply workflow stores direct CUE plus BIN raw output in one ZIP (%s name)",
  async (naming) => {
    const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const inputStem = `direct-disc-${runId}`;
    const outputStem = `patched-disc-${runId}`;
    // A typed name with Windows-reserved characters is sanitized for the ZIP, its entries and the CUE reference.
    const typedStem = `Zelda: Hack ${runId}`;
    // A dotted version ("patched v1.2") is part of the base name, not an extension.
    const dottedStem = `${outputStem} v1.2`;
    const outputName =
      naming === "cue extension"
        ? `${outputStem}.cue`
        : naming === "reserved characters"
          ? typedStem
          : naming === "dotted version"
            ? dottedStem
            : outputStem;
    const expectedStem =
      naming === "default"
        ? `${inputStem} [change]`
        : naming === "reserved characters"
          ? `Zelda - Hack ${runId}`
          : naming === "dotted version"
            ? dottedStem
            : outputStem;
    const workflow = new ApplyWorkflow({
      settings: {
        output: {
          compression: "none",
          ...(naming === "default" ? {} : { outputName }),
        },
        workers: {
          threads: 1,
        },
      },
    });
    try {
      const rawInput = await loadFixtureFile(RAW_ROM);
      const binFile = new File([await rawInput.arrayBuffer()], `${inputStem}.bin`, {
        type: "application/octet-stream",
      });
      const cueFile = new File(
        [`FILE "${inputStem}.bin" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n`],
        `${inputStem}.cue`,
        { type: "application/x-cue" },
      );

      await workflow.setInput([cueFile, binFile]);
      await workflow.addPatch(await loadFixtureFile(RAW_PATCH));

      const result = await workflow.run();
      try {
        expect(result.outputs).toHaveLength(1);
        expect(result.output.fileName).toBe(
          `${naming === "default" ? `${expectedStem}.cue` : naming === "reserved characters" ? expectedStem : outputName}.zip`,
        );
        expect(result.sizeSummary?.rawSize).toBeGreaterThan(rawInput.size);

        const blob = await result.output.getBlob?.();
        expect(blob).toBeInstanceOf(Blob);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);

        const entries = readZipCentralDirectoryEntries(bytes);
        expect(entries.map((entry) => entry.fileName).sort()).toEqual([`${expectedStem}.bin`, `${expectedStem}.cue`]);
        expect(new Set(entries.map((entry) => entry.fileName)).size).toBe(2);
        expect(entries.map((entry) => entry.method)).toEqual([0, 0]);
        expect(entries.every((entry) => entry.compressedSize === entry.uncompressedSize)).toBe(true);

        const cueEntry = entries.find((entry) => entry.fileName === `${expectedStem}.cue`);
        expect(cueEntry).toBeTruthy();
        const cueText = new TextDecoder().decode(readZipStoredEntryData(bytes, cueEntry));
        expect(cueText).toContain(`FILE "${expectedStem}.bin" BINARY`);
        const binEntry = entries.find((entry) => entry.fileName === `${expectedStem}.bin`);
        expect(binEntry).toBeTruthy();
        const expectedBin = new Uint8Array(await rawInput.arrayBuffer());
        expectedBin[1] = 0x58;
        expect(readZipStoredEntryData(bytes, binEntry)).toEqual(expectedBin);
      } finally {
        await result.output.dispose();
      }
    } finally {
      await workflow.dispose();
    }
  },
);
