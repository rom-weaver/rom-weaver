import { describe, expect, it } from "vitest";
import cases from "../../../../crates/rom-weaver-core/tests/fixtures/file-name-rule.json";
import { cleanFileName, replaceRefusedCharacters } from "../../src/lib/file-name-rule.ts";
import { sanitizeFileNamePart } from "../../src/lib/path-utils.ts";

const bytes = (text: string) => new TextEncoder().encode(text).length;

describe("cleanFileName", () => {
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
