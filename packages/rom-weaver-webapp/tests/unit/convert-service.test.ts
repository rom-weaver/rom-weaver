import { describe, expect, it } from "vitest";
import { validateCompressInputs } from "../../src/webapp/compress-service.ts";
import {
  getConvertFormats,
  getDefaultConvertFormat,
  selectConvertExtractSource,
} from "../../src/webapp/convert-service.ts";

const file = (name: string) => new File(["data"], name);
const formatsOf = async (files: File[]) => getConvertFormats(await validateCompressInputs(files));
const DEFAULT_OPTIONS = { allowSpecial: true, fallback: "zip" } as const;

describe("getConvertFormats", () => {
  it("offers a raw set only compress targets", async () => {
    const formats = await formatsOf([file("game.sfc")]);
    expect(formats).toContain("zip");
    expect(formats).toContain("7z");
    expect(formats).not.toContain("none");
  });

  it.each([["game.chd"], ["game.rvz"], ["game.zip"], ["game.7z"], ["game.z3ds"]])(
    "offers %s only the raw output, never a ZIP or 7z wrapper or its own format",
    async (name) => {
      expect(await formatsOf([file(name)])).toEqual(["none"]);
    },
  );

  it("offers a CIA package its CCI conversion and the formats that store the CIA itself", async () => {
    expect(await formatsOf([file("game.cia")])).toEqual(["none", "zip", "7z", "z3ds"]);
    expect(await formatsOf([file("GAME.CIA")])).toContain("none");
    // A CCI is already the cartridge image, and several files only archive together.
    expect(await formatsOf([file("game.cci")])).not.toContain("none");
    expect(await formatsOf([file("one.cia"), file("two.cia")])).toEqual(["zip", "7z"]);
  });

  it("treats a set holding any container as compressed, whatever the file order", async () => {
    expect(await formatsOf([file("htk.bin"), file("hif_000000.nfs")])).toEqual(["none"]);
  });
});

describe("getDefaultConvertFormat", () => {
  it("defaults a compressed set to the raw output and a raw set to a compress format", async () => {
    expect(getDefaultConvertFormat(await validateCompressInputs([file("game.chd")]), DEFAULT_OPTIONS)).toBe("none");
    expect(getDefaultConvertFormat(await validateCompressInputs([file("game.sfc")]), DEFAULT_OPTIONS)).toBe("zip");
  });

  it("defaults a CIA package to its CCI, and several packages to an archive", async () => {
    const defaultOf = async (files: File[]) =>
      getDefaultConvertFormat(await validateCompressInputs(files), DEFAULT_OPTIONS);
    expect(await defaultOf([file("game.cia")])).toBe("none");
    expect(await defaultOf([file("one.cia"), file("two.cia")])).toBe("zip");
  });
});

describe("selectConvertExtractSource", () => {
  it("opens a CIA package itself", () => {
    const cia = file("game.cia");
    expect(selectConvertExtractSource([cia])).toEqual({ companions: [], file: cia, skipped: [] });
  });

  it("opens the container when a companion or loose file comes first", () => {
    const key = file("htk.bin");
    const head = file("hif_000000.nfs");
    const part = file("hif_000001.nfs");
    expect(selectConvertExtractSource([key, part, head])).toEqual({
      companions: [part, key],
      file: head,
      skipped: [],
    });
    const rom = file("notes.txt");
    const archive = file("game.zip");
    expect(selectConvertExtractSource([rom, archive])).toEqual({
      companions: [],
      file: archive,
      skipped: ["notes.txt"],
    });
  });

  it("keeps split WBFS parts beside their first part", () => {
    const continuation = file("game.wbf1");
    const head = file("game.wbfs");
    expect(selectConvertExtractSource([continuation, head])).toEqual({
      companions: [continuation],
      file: head,
      skipped: [],
    });
  });

  it("opens the split disc selected before an unrelated archive", () => {
    const continuation = file("game.wbf1");
    const head = file("game.wbfs");
    expect(selectConvertExtractSource([continuation, file("other.zip"), head])).toEqual({
      companions: [continuation],
      file: head,
      skipped: ["other.zip"],
    });
  });

  it("keeps the first container when a split part has no matching disc", () => {
    const archive = file("one-rom.zip");
    const selection = selectConvertExtractSource([file("missing.wbf1"), archive, file("other.wbfs")]);
    expect(selection?.file).toBe(archive);
  });

  it("returns null for an empty set", () => {
    expect(selectConvertExtractSource([])).toBeNull();
  });
});
