import { describe, expect, it } from "vitest";
import { declareRawGdiTracks } from "../../src/workers/protocol/gdi-file-utils.ts";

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
    ["other file", "2\n1 0 4 2048 a.bin 0\n2 5 4 2048 b.bin 0\n", "2\n1 0 4 2352 a.bin 0\n2 5 4 2048 b.bin 0\n"],
  ])("declares only the rebuilt file's %s entry", (_name, text, expected) => {
    expect(declareRawGdiTracks(text, isRawFile)).toBe(expected);
  });
});
