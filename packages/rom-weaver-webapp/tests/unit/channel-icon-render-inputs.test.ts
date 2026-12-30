import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CHANNEL_ICON_SOURCE_INPUTS } from "../../scripts/channel-icon-render-inputs.mjs";

const packageDir = path.resolve(import.meta.dirname, "../..");
const LOCAL_IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*)"(\.{1,2}\/[^"]+)"/g;

/** Every file the module reaches through relative imports, itself included, relative to the package. */
const localImportClosure = (entry: string) => {
  const seen = new Set([entry]);
  for (const file of seen) {
    const source = fs.readFileSync(path.join(packageDir, file), "utf8");
    for (const [, specifier = ""] of source.matchAll(LOCAL_IMPORT))
      seen.add(path.posix.join(path.posix.dirname(file), specifier));
  }
  return [...seen].sort();
};

describe("channel icon render inputs", () => {
  const imported = localImportClosure("scripts/generate-channel-icons.mjs");

  it("lists every local module the generator imports", () => {
    expect([...CHANNEL_ICON_SOURCE_INPUTS].sort()).toEqual(imported);
  });

  it("re-runs the lefthook command for every one of them", () => {
    const lefthook = fs.readFileSync(path.join(packageDir, "../../.config/lefthook.yml"), "utf8");
    for (const file of imported) expect(lefthook).toContain(`- "packages/rom-weaver-webapp/${file}"`);
  });
});
