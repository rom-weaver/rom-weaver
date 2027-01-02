import { describe, expect, it } from "vitest";
import {
  getPatchArchiveReplacement,
  markPatchArchiveReplacement,
} from "../../src/lib/input/patch-archive-replacement.ts";

describe("patch archive replacement", () => {
  it("marks a source with the trimmed name of the patch it replaces", () => {
    const source = {};
    expect(markPatchArchiveReplacement(source, " fix.ips ")).toBe(source);
    expect(getPatchArchiveReplacement(source)).toStrictEqual({ preferredName: "fix.ips" });
  });

  it.each([undefined, " "])("marks a source without a name for %j", (name) => {
    expect(getPatchArchiveReplacement(markPatchArchiveReplacement({}, name))).toStrictEqual({});
  });

  it.each([null, undefined, "patch.zip", {}])("finds no marker on %j", (source) => {
    expect(getPatchArchiveReplacement(source)).toBeUndefined();
  });
});
