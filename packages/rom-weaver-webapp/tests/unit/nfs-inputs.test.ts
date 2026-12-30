import { describe, expect, it } from "vitest";
import { groupNfsFiles, isNfsPartName } from "../../src/lib/input/nfs-inputs.ts";

const file = (name: string, dir = "") => {
  const value = new File(["x"], name);
  if (dir) Object.defineProperty(value, "webkitRelativePath", { value: `${dir}/${name}` });
  return value;
};

/** A file whose relative path is given as is, with its last part as the name. */
const fileAt = (path: string) => {
  const value = new File(["x"], path.split("\\").at(-1) ?? "");
  Object.defineProperty(value, "webkitRelativePath", { value: path });
  return value;
};

describe("groupNfsFiles", () => {
  it("keeps only the first set's directory when relative paths distinguish two sets", () => {
    const a = [file("hif_000000.nfs", "a"), file("hif_000001.nfs", "a"), file("htk.bin", "a")];
    const b = [file("hif_000000.nfs", "b"), file("htk.bin", "b")];
    expect(groupNfsFiles([...a, ...b])).toEqual(a);
  });

  it("throws a clear error when two sets cannot be told apart", () => {
    const files = [file("hif_000000.nfs"), file("htk.bin"), file("hif_000000.nfs"), file("htk.bin")];
    expect(() => groupNfsFiles(files)).toThrow(/more than one NFS set/i);
  });

  it("returns null without the first part of a set", () => {
    expect(groupNfsFiles([file("hif_000001.nfs"), file("htk.bin")])).toBeNull();
    expect(groupNfsFiles([file("old-hif_000000.nfs"), file("hif_000000.nfs.bak")])).toBeNull();
  });

  it("groups by name in any letter case and leaves look-alike names out", () => {
    const set = [file("HIF_000000.NFS"), file("Hif_000001.nfs"), file("HTK.BIN")];
    const others = [
      file("my-htk.bin"),
      file("htk.bin.bak"),
      file("old-hif_000001.nfs"),
      file("hif_000001.nfs.bak"),
      file("readme.txt"),
    ];
    expect(groupNfsFiles([...others, ...set])).toEqual(set);
  });

  it.each([
    ["first part", ["hif_000000.nfs", "HIF_000000.NFS"]],
    ["later part", ["hif_000000.nfs", "hif_000001.nfs", "HIF_000001.NFS"]],
    ["key", ["hif_000000.nfs", "htk.bin", "HTK.BIN"]],
  ])("refuses a second %s in the same directory", (_name, names) => {
    expect(() => groupNfsFiles(names.map((name) => file(name)))).toThrow(/more than one NFS set/i);
  });

  it("compares directories written with backslashes", () => {
    const a = [fileAt("a\\hif_000000.nfs"), fileAt("a\\hif_000001.nfs")];
    const b = [fileAt("b\\hif_000000.nfs"), fileAt("b\\hif_000001.nfs")];
    expect(groupNfsFiles([...a, ...b])).toEqual(a);
  });

  it("treats a relative path that is only a file name as having no directory", () => {
    const set = [fileAt("hif_000000.nfs"), fileAt("htk.bin"), file("hif_000001.nfs")];
    expect(groupNfsFiles(set)).toEqual(set);
  });
});

describe("isNfsPartName", () => {
  it.each(["hif_000000.nfs", "HIF_123456.NFS"])("accepts %s", (name) => {
    expect(isNfsPartName(name)).toBe(true);
  });

  it.each(["hif_00000.nfs", "hif_000000.nfs.bak", "old-hif_000000.nfs", "hif_00000x.nfs"])("refuses %s", (name) => {
    expect(isNfsPartName(name)).toBe(false);
  });
});
