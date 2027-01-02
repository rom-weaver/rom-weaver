import { afterEach, describe, expect, it } from "vitest";
import cases from "../../../../crates/rom-weaver-core/tests/fixtures/file-name-rule.json";
import {
  cleanFileName,
  fileNameArguments,
  replaceRefusedCharacters,
  setFileNameSettings,
} from "../../src/lib/file-name-rule.ts";
import { sanitizeFileNamePart } from "../../src/lib/path-utils.ts";

const bytes = (text: string) => new TextEncoder().encode(text).length;

afterEach(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));

describe("cleanFileName", () => {
  it.each([
    ...cases.underscore.map((pair) => ({ pair, settings: { keepNames: false, replaceChar: "_" } })),
    ...cases.keep.map((pair) => ({ pair, settings: { keepNames: true, replaceChar: "_" } })),
  ])("follows the user's choice as the CLI does: $pair", ({ pair: [name, expected], settings }) => {
    setFileNameSettings(settings);
    expect(cleanFileName(name as string)).toBe(expected);
    expect(cleanFileName(expected as string)).toBe(expected);
  });

  it("gives a device name the replacement, or _ when a dot or space cannot mark it", () => {
    for (const [replaceChar, expected] of [
      ["-", "CON-.bin"],
      [".", "CON_.bin"],
      ["$", "CON$.bin"],
    ] as const) {
      setFileNameSettings({ keepNames: false, replaceChar });
      expect(cleanFileName("CON.bin")).toBe(expected);
    }
  });

  it.each(cases.default)("cleans %j as the CLI does", (name, expected) => {
    expect(cleanFileName(name as string)).toBe(expected);
    expect(cleanFileName(expected as string)).toBe(expected);
  });

  it("cuts long names at a character and keeps their extension, as the CLI does", () => {
    for (const { count, dropsSuffix, keeps, suffix, unit } of cases.tooLong) {
      expect(cleanFileName(`${unit.repeat(count)}${suffix}`)).toBe(`${unit.repeat(keeps)}${dropsSuffix ? "" : suffix}`);
    }
  });

  it("stays fast on long runs of spaces and dots", () => {
    const start = performance.now();
    for (const filler of [" ", ".", ": "]) cleanFileName(`a${filler.repeat(50_000)}b`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("replaceRefusedCharacters", () => {
  it("keeps what only a whole name must lose", () => {
    expect(replaceRefusedCharacters("CON: by Foo Inc.")).toBe("CON - by Foo Inc.");
  });
});

describe("sanitizeFileNamePart", () => {
  it("leaves room for an extension", () => {
    expect(bytes(sanitizeFileNamePart("中".repeat(200), ""))).toBe(240);
  });
});

describe("fileNameArguments", () => {
  it("sends one choice, since the CLI refuses both", () => {
    expect(fileNameArguments()).toEqual({});
    setFileNameSettings({ keepNames: false, replaceChar: "_" });
    expect(fileNameArguments()).toEqual({ replace_char: "_" });
    setFileNameSettings({ keepNames: true, replaceChar: "_" });
    expect(fileNameArguments()).toEqual({ keep_names: true });
  });
});
