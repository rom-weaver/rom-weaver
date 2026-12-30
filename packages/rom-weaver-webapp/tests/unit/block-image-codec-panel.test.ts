import { describe, expect, it } from "vitest";
import { buildCompressPanel } from "../../src/public/react/compress-options.ts";

describe("CSO and ZSO output options", () => {
  // The notes are the levels the engine uses for each profile.
  it.each([
    ["cso", "min", "deflate:0"],
    ["cso", "max", "deflate:9"],
    ["zso", "min", "lz4:1"],
    ["zso", "medium", "lz4:5"],
    ["zso", "max", "lz4:12"],
  ])("offers a level for %s at %s", (format, compressionProfile, note) => {
    const panel = buildCompressPanel(format, { compressionProfile });
    expect(panel?.fields.map((field) => [field.key, field.value])).toEqual([
      ["compressionProfile", compressionProfile],
    ]);
    expect(panel?.note).toBe(note);
  });
});
