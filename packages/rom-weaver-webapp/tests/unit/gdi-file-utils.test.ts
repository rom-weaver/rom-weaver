import { describe, expect, it } from "vitest";
import {
  declareRawGdiTracks,
  parseGdiFileReferences,
  replaceGdiFileReferences,
} from "../../src/workers/protocol/gdi-file-utils.ts";

// Covers the cases of the named tests, plus audio and offset-column rows.
// They are `write_sheet_declares_raw_sectors_only_for_the_raw_target` in `staging.rs`
// and `patch_apply_dcp_declares_the_raw_track_for_every_source_sector_layout`.
describe("declareRawGdiTracks", () => {
  const isRawFile = (name: string) => name === "a.bin";

  it.each([
    ["cooked", "3\n3 45000 4 2048 a.bin 0\n", "3\n3 45000 4 2352 a.bin 0\n"],
    ["raw", "3\n3 45000 4 2352 a.bin 0\n", "3\n3 45000 4 2352 a.bin 0\n"],
    ["audio", "3\n2 8 0 2352 a.bin 0\n", "3\n2 8 0 2352 a.bin 0\n"],
    ["quoted CRLF", '2\r\n1 0 4 2048 "a.bin" 0\r\n', '2\r\n1 0 4 2352 "a.bin" 0\r\n'],
    ["offset column", "1\n1 0 4 2048 a.bin 2048\n", "1\n1 0 4 2352 a.bin 2048\n"],
    ["indented and padded", "3\n \t10  45000  04  2048  a.bin  0\n", "3\n \t10  45000  04  2352  a.bin  0\n"],
    ["commented-out", "3\n# 3 45000 4 2048 a.bin 0\n", "3\n# 3 45000 4 2048 a.bin 0\n"],
    ["other file", "2\n1 0 4 2048 a.bin 0\n2 5 4 2048 b.bin 0\n", "2\n1 0 4 2352 a.bin 0\n2 5 4 2048 b.bin 0\n"],
  ])("declares only the rebuilt file's %s entry", (_name, text, expected) => {
    expect(declareRawGdiTracks(text, isRawFile)).toBe(expected);
  });
});

describe("parseGdiFileReferences", () => {
  it("lists bare and quoted track names in order, whatever the column padding", () => {
    const sheet =
      '3\r\n1 0 4 2352 track01.bin 0\r\n  2  756   00  2352  "track 02.raw"  0  \r\n10  45000  04  2352  track03.bin  0\r\n';
    expect(parseGdiFileReferences(sheet)).toEqual(["track01.bin", "track 02.raw", "track03.bin"]);
  });

  it("skips the track count line, even after a blank line and with a trailing note", () => {
    expect(parseGdiFileReferences("\n1 ; Sega GD-ROM disc image\n1 0 4 2352 track01.bin 0\n")).toEqual(["track01.bin"]);
  });

  it("skips lines that are too short to name a file", () => {
    expect(parseGdiFileReferences("2\n1 0 4 2352\n2 45000 4 2352 track02.bin 0\n")).toEqual(["track02.bin"]);
  });
});

describe("replaceGdiFileReferences", () => {
  const renames: Record<string, string> = { "track 02.raw": "/staged/b.raw", "track01.bin": "/staged/a.bin" };
  const replace = (name: string) => renames[name];

  it("replaces names in indented and padded lines and keeps every other column", () => {
    const sheet = '3\n \t10  45000  04  2352  track01.bin  0\n2 756 0 2352 "track 02.raw" 0\n';
    expect(replaceGdiFileReferences(sheet, replace)).toBe(
      '3\n \t10  45000  04  2352  "/staged/a.bin"  0\n2 756 0 2352 "/staged/b.raw" 0\n',
    );
  });

  it("adds no quotes when the name stays the same", () => {
    const sheet = "1\n1 0 4 2352 track01.bin 0\n";
    expect(replaceGdiFileReferences(sheet, (name) => name)).toBe(sheet);
  });

  it("leaves unknown names and lines that are not track lines alone", () => {
    const sheet = "2\n1 0 4 2352 other.bin 0\n# 2 45000 4 2352 track01.bin 0\n";
    expect(replaceGdiFileReferences(sheet, replace)).toBe(sheet);
  });
});
