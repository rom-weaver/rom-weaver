import { afterEach, describe, expect, it } from "vitest";
import { markDropReceived } from "../../src/lib/perf/op-perf-marks.ts";
import {
  asRecord,
  ensureRomWeaverSuccess,
  getContainerEntriesFromProbe,
  getEmittedFileDetails,
  getEmittedFiles,
  getLastEvent,
  getRunResultTiming,
  getRunResultWarnings,
  getTerminalEvent,
  normalizeEmittedFileChecksums,
  parseChecksumVariants,
  type RomWeaverRunJsonResult,
  romTypeFromEmittedFile,
  toSimpleProgress,
} from "../../src/lib/runtime/run-result-parsing.ts";

const resultOf = (events: unknown, overrides: Record<string, unknown> = {}) =>
  ({ events, exitCode: 0, ok: true, stderr: "", ...overrides }) as unknown as RomWeaverRunJsonResult;

const succeeded = (details?: unknown) => resultOf([{ details, status: "succeeded" }]);

describe("run events", () => {
  const running = { label: "working", status: "running" };
  const done = { label: "done", status: "succeeded" };

  it.each([undefined, []])("has no event for a run that reported %j", (events) => {
    expect(getLastEvent(resultOf(events))).toBeNull();
    expect(getTerminalEvent(resultOf(events))).toBeNull();
    expect(getRunResultTiming(resultOf(events))).toBeUndefined();
  });

  it("finds the event that ended the run, even when it is the first or others follow it", () => {
    expect(getTerminalEvent(resultOf([done, running, null]))).toBe(done);
    expect(getTerminalEvent(resultOf([running, { label: "first", status: "failed" }, done]))).toBe(done);
  });

  it("falls back to the last event when none ended the run", () => {
    expect(getTerminalEvent(resultOf([{ status: "running" }, running]))).toBe(running);
    expect(getLastEvent(resultOf([done, running]))).toBe(running);
  });

  it.each([
    [1234.4, { elapsedMs: 1234, elapsedSeconds: 1.234 }],
    [0, { elapsedMs: 0, elapsedSeconds: 0 }],
    [-1, undefined],
    [Number.NaN, undefined],
    ["5", undefined],
    [undefined, undefined],
  ])("reads the run time %j as %j", (elapsed, timing) => {
    expect(getRunResultTiming(resultOf([{ elapsed_ms: elapsed, status: "succeeded" }]))).toStrictEqual(timing);
  });

  it("has no warnings when the run ended without details", () => {
    expect(getRunResultWarnings(succeeded())).toEqual([]);
  });

  it.each([
    { exitCode: 1, ok: true },
    { exitCode: 0, ok: false },
  ])("fails a run that reports %j", (outcome) => {
    expect(() => ensureRomWeaverSuccess(resultOf([], outcome), "It broke")).toThrow("It broke");
  });

  it("accepts a run that ended well", () => {
    expect(() => ensureRomWeaverSuccess(resultOf([]), "It broke")).not.toThrow();
  });
});

describe("asRecord", () => {
  it.each(["text", "", 1, null, undefined])("is null for %j", (value) => {
    expect(asRecord(value)).toBeNull();
  });
});

describe("getEmittedFiles", () => {
  it.each([undefined, {}, { emitted_files: "none" }])("is empty for details %j", (details) => {
    expect(getEmittedFiles(succeeded(details))).toEqual([]);
    expect(getEmittedFileDetails(succeeded(details))).toBeNull();
  });

  it("skips entries without a path", () => {
    const files = getEmittedFiles(
      succeeded({ emitted_files: [null, {}, { path: 5 }, { path: "" }, { path: "/a.bin" }] }),
    );
    expect(files.map(({ path }) => path)).toEqual(["/a.bin"]);
  });

  it("reads every detail of a file", () => {
    const [file] = getEmittedFiles(
      succeeded({
        emitted_files: [
          {
            checksum_variants: [{ checksums: { crc32: "AB" }, id: "raw" }],
            checksums: { crc32: "AB" },
            cue_text: "FILE",
            disc_format: " CD ",
            disc_group_id: "disc-1",
            extract_time_ms: 12,
            file_name: "Game.bin",
            gdi_text: "3",
            kind: "track",
            path: "/out/track01.bin",
            platform: " Sony PlayStation ",
            size_bytes: 2352,
            timing: {
              checksum_ms: 1,
              decode_ms: 2,
              opfs_write_ms: 3,
              overlap_ms: 4,
              threaded: false,
              total_ms: 5,
              workers: 6,
            },
            track_number: 1,
          },
        ],
      }),
    );
    expect(file).toStrictEqual({
      checksumVariants: [
        { applyCompatibility: undefined, checksums: { crc32: "ab" }, id: "raw", label: "raw", transforms: undefined },
      ],
      checksums: { crc32: "ab" },
      cueText: "FILE",
      discFormat: "CD",
      discGroupId: "disc-1",
      extractTimeMs: 12,
      extractTiming: {
        checksumMs: 1,
        decodeMs: 2,
        opfsWriteMs: 3,
        overlapMs: 4,
        threaded: false,
        totalMs: 5,
        workers: 6,
      },
      fileName: "Game.bin",
      gdiText: "3",
      kind: "track",
      path: "/out/track01.bin",
      platform: "Sony PlayStation",
      sizeBytes: 2352,
      trackNumber: 1,
    });
  });

  it("leaves out details that are blank or of the wrong type", () => {
    const [file] = getEmittedFiles(
      succeeded({
        emitted_files: [
          {
            cue_text: 1,
            disc_format: 2,
            disc_group_id: "",
            extract_time_ms: Number.NaN,
            file_name: "",
            path: "/out/track01.bin",
            platform: "  ",
            size_bytes: "2352",
            timing: { decode_ms: Number.NaN, threaded: "yes", total_ms: "5" },
          },
        ],
      }),
    );
    expect(file).toStrictEqual({
      checksumVariants: undefined,
      checksums: undefined,
      cueText: undefined,
      discFormat: undefined,
      discGroupId: undefined,
      extractTimeMs: undefined,
      extractTiming: undefined,
      fileName: "track01.bin",
      gdiText: undefined,
      kind: undefined,
      path: "/out/track01.bin",
      platform: undefined,
      sizeBytes: undefined,
      trackNumber: undefined,
    });
  });

  it("keeps the timing values that are present", () => {
    const [file] = getEmittedFiles(
      succeeded({ emitted_files: [{ path: "/a.bin", timing: { decode_ms: 2, threaded: "yes" } }] }),
    );
    expect(file?.extractTiming).toEqual({ decodeMs: 2 });
  });

  it("names a file whose path has no name", () => {
    expect(getEmittedFileDetails(succeeded({ emitted_files: [{ path: "/", size_bytes: 3 }] }))).toStrictEqual({
      fileName: "output.bin",
      path: "/",
      sizeBytes: 3,
    });
  });
});

describe("normalizeEmittedFileChecksums", () => {
  it("normalizes names and values and skips the unusable ones", () => {
    expect(normalizeEmittedFileChecksums({ " ": "ab", " CRC32 ": " AB ", md5: "", sha1: 5 })).toEqual({ crc32: "ab" });
  });

  it.each([undefined, {}, { crc32: "" }])("is undefined for %j", (checksums) => {
    expect(normalizeEmittedFileChecksums(checksums)).toBeUndefined();
  });
});

describe("parseChecksumVariants", () => {
  const parse = (...rows: unknown[]) => parseChecksumVariants({ checksum_variants: rows });
  const checksums = { crc32: "ab" };

  it.each([undefined, null, {}, { checksum_variants: [] }])("is undefined for %j", (details) => {
    expect(parseChecksumVariants(details)).toBeUndefined();
  });

  it("reads a variant and copies its records", () => {
    expect(
      parse({
        applyCompatibility: { removeHeader: true },
        checksums,
        id: " remove-header ",
        label: " Header removed ",
        transforms: { removeHeader: { strippedBytes: 16 } },
      }),
    ).toStrictEqual([
      {
        applyCompatibility: { removeHeader: true },
        checksums,
        id: "remove-header",
        label: "Header removed",
        transforms: { removeHeader: { strippedBytes: 16 } },
      },
    ]);
  });

  it.each([5, "  ", undefined])("labels a variant with its id when its label is %j", (label) => {
    expect(parse({ checksums, id: "raw", label })?.[0]?.label).toBe("raw");
  });

  it("skips rows without an id or a checksum", () => {
    expect(
      parse(
        null,
        { checksums },
        { checksums, id: 5 },
        { checksums, id: " " },
        { id: "raw" },
        { checksums, id: "kept" },
      ),
    ).toMatchObject([{ id: "kept" }]);
  });

  it("reads checksums as lowercase hex, whatever their type", () => {
    expect(
      parse({
        checksums: {
          " CRC32 ": " AB ",
          "": "ab",
          adler32: 255,
          crc64: 0xfedcban,
          md5: "abzz",
          sha1: "zzab",
          sha256: {},
        },
        id: "raw",
      })?.[0]?.checksums,
    ).toStrictEqual({ adler32: "ff", crc32: "ab", crc64: "fedcba" });
  });

  it("skips a variant whose only checksum has no name or no value", () => {
    expect(parse({ checksums: { "": "ab" }, id: "raw" }, { checksums: { crc32: null }, id: "raw" })).toBeUndefined();
  });
});

describe("romTypeFromEmittedFile", () => {
  const full = {
    chdCreateMode: "createcd",
    discFormat: "CD",
    platform: "Sony PlayStation",
    recommendedFormat: "chd",
  };

  it("trims what the file names", () => {
    const padded = Object.fromEntries(Object.entries(full).map(([key, value]) => [key, ` ${value} `]));
    expect(romTypeFromEmittedFile(padded)).toStrictEqual(full);
  });

  it.each(Object.entries(full))("reads a file that only names its %s", (key, value) => {
    expect(romTypeFromEmittedFile({ [key]: value })).toStrictEqual({ [key]: value });
  });

  it("is undefined when nothing is named", () => {
    const blank = Object.fromEntries(Object.keys(full).map((key) => [key, " "]));
    expect(romTypeFromEmittedFile(blank)).toBeUndefined();
    expect(romTypeFromEmittedFile({})).toBeUndefined();
    expect(romTypeFromEmittedFile(undefined)).toBeUndefined();
  });
});

describe("getContainerEntriesFromProbe", () => {
  const entriesOf = (container: unknown) => getContainerEntriesFromProbe(succeeded({ container }));

  it("is empty without a container listing", () => {
    expect(getContainerEntriesFromProbe(succeeded())).toEqual([]);
    expect(entriesOf(undefined)).toEqual([]);
    expect(entriesOf({})).toEqual([]);
  });

  it("falls back to the plain name list", () => {
    expect(entriesOf({ entries: [" disc/game.bin "] })).toStrictEqual([
      { fileName: "disc/game.bin", filename: "disc/game.bin", name: "game.bin" },
    ]);
  });

  it("skips entries without a name", () => {
    expect(entriesOf({ entry_records: [5, null, " ", {}, { file_name: " a.bin ", size_bytes: 3 }] })).toStrictEqual([
      { fileName: "a.bin", filename: "a.bin", name: "a.bin", size: 3 },
    ]);
  });

  it.each(["3", Number.NaN, undefined])("leaves out the size %j", (size) => {
    expect(entriesOf({ entry_records: [{ file_name: "a.bin", size }] })[0]).toHaveProperty("size", undefined);
  });
});

describe("toSimpleProgress", () => {
  const progressOf = (event: Record<string, unknown>) => toSimpleProgress({ status: "running", ...event } as never);

  afterEach(() => performance.clearMeasures());

  it("ignores events that are not progress", () => {
    expect(progressOf({ status: "succeeded" })).toBeNull();
  });

  it("closes the wait for the first progress after a drop", () => {
    markDropReceived();
    expect(performance.getEntriesByName("romweaver:before-start")).toHaveLength(0);
    progressOf({});
    expect(performance.getEntriesByName("romweaver:before-start")).toHaveLength(1);
  });

  it.each([
    [50, 50],
    [-5, 0],
    [120, 100],
    [Number.NaN, null],
    [null, null],
    ["50", null],
  ])("reports %j percent as %j", (percent, expected) => {
    expect(progressOf({ percent })?.percent).toBe(expected);
  });

  it.each([
    ["extract", "extract"],
    ["", undefined],
    [5, undefined],
  ])("reports the stage %j as %j", (stage, expected) => {
    expect(progressOf({ stage })?.stage).toBe(expected);
  });

  it.each([
    [{ bytes: 1 }, 4, { bytes: 1, effective_threads: 4 }],
    [undefined, 4, { effective_threads: 4 }],
    [{ bytes: 1 }, 0, { bytes: 1 }],
    [{ bytes: 1 }, undefined, { bytes: 1 }],
    [{ bytes: 1 }, Number.NaN, { bytes: 1 }],
    [null, undefined, undefined],
    [undefined, undefined, undefined],
  ])("adds the thread count to details %j (%j threads)", (details, threads, expected) => {
    expect(progressOf({ details, effective_threads: threads })?.details).toStrictEqual(expected);
  });
});
