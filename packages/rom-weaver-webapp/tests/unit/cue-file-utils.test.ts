import { describe, expect, it } from "vitest";
import { declareRawCueTracks, replaceCuePatchFileName } from "../../src/workers/protocol/cue-file-utils.ts";

describe("replaceCuePatchFileName", () => {
  it("points the first BINARY entry at the file even when an audio entry comes first", () => {
    const cue = 'FILE "intro.wav" WAVE\n  TRACK 01 AUDIO\nFILE "data.bin" BINARY\n  TRACK 02 MODE1/2352\n';
    expect(replaceCuePatchFileName(cue, "/work/staged.bin")).toBe(
      'FILE "intro.wav" WAVE\n  TRACK 01 AUDIO\nFILE "/work/staged.bin" BINARY\n  TRACK 02 MODE1/2352\n',
    );
  });

  it("points an audio-only cue's FILE entry at the file and keeps its type", () => {
    const cue = 'FILE "song.wav" WAVE\r\n  TRACK 01 AUDIO\r\n    INDEX 01 00:00:00\r\n';
    expect(replaceCuePatchFileName(cue, "/work/staged.wav")).toBe(
      'FILE "/work/staged.wav" WAVE\r\n  TRACK 01 AUDIO\r\n    INDEX 01 00:00:00\r\n',
    );
  });

  it("keeps a CRLF sheet's carriage return on the rewritten BINARY line", () => {
    expect(replaceCuePatchFileName('FILE "a.bin" BINARY\r\n  TRACK 01 MODE1/2352\r\n', "b.bin")).toBe(
      'FILE "b.bin" BINARY\r\n  TRACK 01 MODE1/2352\r\n',
    );
  });

  it("rejects a cue without any FILE entry", () => {
    expect(() => replaceCuePatchFileName("TRACK 01 AUDIO\n", "x.bin")).toThrow(
      "CD CHD cue does not contain a FILE entry",
    );
  });
});

// Covers the cases of the two Rust tests, plus the MODE2 modes the CLI test covers.
// The Rust tests are `write_sheet_declares_raw_sectors_only_for_the_raw_target` and
// `write_sheet_keeps_raw_and_audio_tracks_of_the_raw_target` in `staging.rs`.
describe("declareRawCueTracks", () => {
  const isRawFile = (name: string) => name === "a.bin";
  const track = (mode: string) => `FILE a.bin BINARY\n  TRACK 01 ${mode}\n    INDEX 01 00:00:00\n`;

  it.each([
    ["MODE1/2048", "MODE1/2352"],
    ["MODE2/2048", "MODE1/2352"],
    ["mode2/2048", "MODE1/2352"],
    ["MODE2/2336", "MODE1/2352"],
    ["MODE2/2352", "MODE1/2352"],
    ["MODE1/2352", "MODE1/2352"],
    ["mode1/2352", "mode1/2352"],
    ["mode1_raw", "mode1_raw"],
    ["AUDIO", "AUDIO"],
  ])("declares a %s track of the rebuilt file as %s", (mode, expected) => {
    expect(declareRawCueTracks(track(mode), isRawFile)).toBe(track(expected));
  });

  it("rewrites every track of the rebuilt file's FILE block and no other file's", () => {
    const text =
      "FILE a.bin BINARY\n  TRACK 01 mode1_raw\n  TRACK 02 MODE2/2352\n  TRACK 03 AUDIO\nFILE b.bin BINARY\n  TRACK 04 MODE1/2048\n";
    expect(declareRawCueTracks(text, isRawFile)).toBe(
      "FILE a.bin BINARY\n  TRACK 01 mode1_raw\n  TRACK 02 MODE1/2352\n  TRACK 03 AUDIO\nFILE b.bin BINARY\n  TRACK 04 MODE1/2048\n",
    );
  });

  it("matches quoted names with spaces and keeps CRLF line endings and the other lines", () => {
    const text = (mode: string) =>
      `REM x\r\nfile "my game.bin" BINARY\r\n  TRACK 01 ${mode}\r\n    INDEX 01 00:00:00\r\n`;
    expect(declareRawCueTracks(text("MODE2/2048"), (name) => name === "my game.bin")).toBe(text("MODE1/2352"));
  });

  it("leaves a sheet that never names the rebuilt file unchanged", () => {
    expect(declareRawCueTracks(track("MODE2/2048"), (name) => name === "other.bin")).toBe(track("MODE2/2048"));
  });
});
