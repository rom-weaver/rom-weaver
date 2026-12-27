import { describe, expect, it } from "vitest";
import {
  declareRawCueTracks,
  parseCueFile,
  replaceCueFileReferences,
  replaceCuePatchFileName,
} from "../../src/workers/protocol/cue-file-utils.ts";

describe("parseCueFile", () => {
  it("reads every file and assigns each track to the file above it", () => {
    const cue = [
      'FILE "My Game (Track 1).bin" binary',
      "  TRACK 01 mode1/2352",
      "    INDEX 01 00:00:00",
      "",
      "FILE   plain.wav \t WAVE",
      "\tTRACK  \t12   audio",
      "    INDEX 01 00:00:00",
    ].join("\r\n");
    const data = { name: "My Game (Track 1).bin", type: "BINARY" };
    const audio = { name: "plain.wav", type: "WAVE" };

    expect(parseCueFile(cue)).toEqual({
      files: [data, audio],
      hasIndex00: false,
      hasPregap: false,
      tracks: [
        { file: data, mode: "MODE1/2352", number: 1 },
        { file: audio, mode: "AUDIO", number: 12 },
      ],
    });
  });

  it.each([
    ["  PREGAP 00:02:00", { hasIndex00: false, hasPregap: true }],
    ["    index   00 00:00:00", { hasIndex00: true, hasPregap: false }],
    ["    INDEX 01 00:00:00", { hasIndex00: false, hasPregap: false }],
  ])("reads the gap flags from %j", (line, flags) => {
    expect(parseCueFile(`FILE "a.bin" BINARY\n  TRACK 01 AUDIO\n${line}\n`)).toMatchObject(flags);
  });

  it("does not read commands out of comments and titles", () => {
    const cue = [
      'REM FILE "old.bin" BINARY',
      "rem TRACK 09 AUDIO",
      'TITLE "THE FILE ROOM ONE"',
      "TITLE BONUS TRACK 02 AUDIO",
      'TITLE "PREGAP"',
      'TITLE "INDEX 00"',
    ].join("\n");
    expect(parseCueFile(cue)).toEqual({ files: [], hasIndex00: false, hasPregap: false, tracks: [] });
  });

  it("keeps a file whose name contains a comment keyword", () => {
    expect(parseCueFile('FILE "disc rem 1.bin" BINARY').files).toEqual([{ name: "disc rem 1.bin", type: "BINARY" }]);
  });

  it("gives a track with no file above it a null file", () => {
    expect(parseCueFile("TRACK 01 AUDIO").tracks).toEqual([{ file: null, mode: "AUDIO", number: 1 }]);
  });

  it.each(["", undefined])("reads %j as an empty sheet", (cue) => {
    expect(parseCueFile(cue as string)).toEqual({ files: [], hasIndex00: false, hasPregap: false, tracks: [] });
  });
});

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

  it.each(["BINARY", "WAVE"])("keeps the indent and accepts loose spacing on a %s entry", (type) => {
    expect(replaceCuePatchFileName(`REM x\n \t file \t my disc.bin  \t${type} \t\n  TRACK 01 AUDIO\n`, "b.bin")).toBe(
      `REM x\n \t FILE "b.bin" ${type}\n  TRACK 01 AUDIO\n`,
    );
  });

  it.each(["BINARY", "WAVE"])("skips a commented-out %s entry", (type) => {
    expect(replaceCuePatchFileName(`REM FILE "old.bin" ${type}\nFILE "a.bin" ${type}\n`, "b.bin")).toBe(
      `REM FILE "old.bin" ${type}\nFILE "b.bin" ${type}\n`,
    );
  });

  it("goes by the entry's type, not by the word BINARY in a name", () => {
    expect(replaceCuePatchFileName('FILE "old BINARY dump.wav" WAVE\n', "b.wav")).toBe('FILE "b.wav" WAVE\n');
  });

  it("drops quotes from the new name and falls back to disc.bin", () => {
    expect(replaceCuePatchFileName('FILE "a.bin" BINARY\n', 'my "best" disc.bin')).toBe(
      'FILE "my best disc.bin" BINARY\n',
    );
    expect(replaceCuePatchFileName('FILE "a.bin" BINARY\n', "")).toBe('FILE "disc.bin" BINARY\n');
  });

  it("rejects a cue without any FILE entry", () => {
    expect(() => replaceCuePatchFileName("TRACK 01 AUDIO\n", "x.bin")).toThrow(
      "CD CHD cue does not contain a FILE entry",
    );
  });
});

describe("replaceCueFileReferences", () => {
  it("renames every known file and leaves the rest of the sheet alone", () => {
    const names: Record<string, string> = { "my game.bin": 'new "1".bin', "two.wav": "new 2.wav" };
    const cue = [
      'REM FILE "my game.bin" BINARY',
      '\tfile  "my game.bin" \tBINARY ',
      "  TRACK 01 MODE1/2352",
      "FILE two.wav WAVE",
      'FILE "three.bin" BINARY',
      "",
    ].join("\r\n");
    expect(replaceCueFileReferences(cue, (name) => names[name])).toBe(
      [
        'REM FILE "my game.bin" BINARY',
        '\tfile  "new 1.bin" \tBINARY ',
        "  TRACK 01 MODE1/2352",
        'FILE "new 2.wav" WAVE',
        'FILE "three.bin" BINARY',
        "",
      ].join("\r\n"),
    );
  });
});

// Covers the two Rust tests' cases, plus the CLI test's MODE2 modes.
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

  it("only follows FILE and TRACK commands at the start of a line", () => {
    const text = (mode: string) =>
      [
        " \tFILE  \ta.bin BINARY",
        '  TITLE "THE FILE b.bin"',
        "  REM TRACK 01 MODE1/2048",
        `\t TRACK  \t01 \t ${mode}`,
        "",
      ].join("\n");
    expect(declareRawCueTracks(text("MODE1/2048"), isRawFile)).toBe(text("MODE1/2352"));
  });

  it("leaves tracks above the first FILE entry alone", () => {
    expect(declareRawCueTracks("TRACK 01 MODE1/2048\n", () => true)).toBe("TRACK 01 MODE1/2048\n");
  });

  it("asks about an entry with an empty name by that name", () => {
    const asked: string[] = [];
    declareRawCueTracks('FILE "" BINARY\n', (name) => {
      asked.push(name);
      return false;
    });
    expect(asked).toEqual([""]);
  });

  it("leaves a sheet that never names the rebuilt file unchanged", () => {
    expect(declareRawCueTracks(track("MODE2/2048"), (name) => name === "other.bin")).toBe(track("MODE2/2048"));
  });
});
