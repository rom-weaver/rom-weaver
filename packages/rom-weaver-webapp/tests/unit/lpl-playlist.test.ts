import { describe, expect, it } from "vitest";
import { buildLplPlaylist, lplDbName, lplDevicePath } from "../../src/lib/retroarch/lpl-playlist.ts";
import cases from "../../../../crates/rom-weaver-cli/tests/fixtures/retroarch-lpl-cases.json";

// The CLI's `.lpl` playlist also runs these cases (`crates/rom-weaver-cli/tests/unit/lpl.rs`). Both MUST write the same playlist.
describe("RetroArch playlist rules shared with the CLI", () => {
  it.each(cases.devicePaths)("joins $fileName under $prefix", ({ fileName, path, prefix }) => {
    expect(lplDevicePath(prefix, fileName)).toBe(path);
  });

  it.each(cases.dbNames)("turns $name into the db_name $dbName", ({ dbName, name }) => {
    expect(lplDbName(name)).toBe(dbName);
  });

  it.each(cases.playlists)("$name", ({ allowUnidentified, dbName, expected, files }) => {
    const plan = buildLplPlaylist({ allowUnidentified, dbName, files });
    if (!("error" in expected)) {
      expect(plan).toMatchObject({ status: "ready", unidentified: expected.unidentified });
      expect(plan.status === "ready" && plan.playlist).toEqual({ ...cases.header, items: expected.items });
      return;
    }
    if (expected.error === "unidentified") {
      expect(plan).toEqual({ files: expected.files, status: "unidentified" });
      return;
    }
    expect(plan).toEqual({ path: expected.path, status: "duplicate" });
  });
});

describe("buildLplPlaylist", () => {
  it("writes RetroArch's two-space JSON with the keys in its order", () => {
    const plan = buildLplPlaylist({
      allowUnidentified: false,
      dbName: "Test.lpl",
      files: [{ input: "a.gba", path: "/roms/a.gba", roms: [{ crc32: "0a0b0c0d", titles: ["Alpha (USA)"] }] }],
    });

    expect(plan.status === "ready" && plan.text).toBe(`{
  "version": "1.5",
  "default_core_path": "",
  "default_core_name": "",
  "label_display_mode": 0,
  "right_thumbnail_mode": 0,
  "left_thumbnail_mode": 0,
  "thumbnail_match_mode": 0,
  "sort_mode": 0,
  "items": [
    {
      "path": "/roms/a.gba",
      "label": "Alpha (USA)",
      "core_path": "DETECT",
      "core_name": "DETECT",
      "crc32": "0A0B0C0D|crc",
      "db_name": "Test.lpl"
    }
  ]
}
`);
  });
});
