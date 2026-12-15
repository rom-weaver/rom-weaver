import { describe, expect, test } from "vitest";
import { planBrowserMsu1Pack, writeBrowserMsu1PackZip } from "../../src/platform/browser/browser-msu1-api.ts";
import { readOutput, storedZipEntries } from "./stored-zip-test-helpers.js";

/** A valid MSU-1 track: the signature, a zero loop point, then `samples`. */
const track = (samples) => new Uint8Array([...new TextEncoder().encode("MSU1"), 0, 0, 0, 0, ...samples]);
const file = (name, bytes) => new File([bytes], name);

describe("planBrowserMsu1Pack", () => {
  test("renames the pack after the ROM and reports its missing and bad tracks", async () => {
    const { plan, sources } = await planBrowserMsu1Pack({
      files: [
        file("Old Game.msu", "data"),
        file("Old Game-1.pcm", track([1, 0, 0, 0])),
        file("Old Game-03.pcm", track([3, 0, 0, 0])),
        file("Old Game-4.pcm", "RIFF0000WAVE"),
        file("Old Game-5.pcm", track([5])),
        file("readme.txt", "notes"),
      ],
      name: "New Game (v1.2)",
    });
    expect(plan.pack_name).toBe("Old Game");
    expect(plan.files.map((entry) => [entry.source, entry.name])).toEqual([
      ["Old Game.msu", "New Game (v1.2).msu"],
      ["Old Game-1.pcm", "New Game (v1.2)-1.pcm"],
      ["Old Game-03.pcm", "New Game (v1.2)-3.pcm"],
      ["Old Game-4.pcm", "New Game (v1.2)-4.pcm"],
      ["Old Game-5.pcm", "New Game (v1.2)-5.pcm"],
    ]);
    expect(plan.missing_tracks).toEqual([2]);
    expect(plan.bad_tracks).toEqual([4, 5]);
    expect(sources.map((source) => source.name)).toEqual(plan.files.map((entry) => entry.source));
  });

  test("names the picked files, not their mounted copies, when the engine refuses the pack", async () => {
    await expect(planBrowserMsu1Pack({ files: [file("a.msu", ""), file("b.msu", "")], name: "Hack" })).rejects.toThrow(
      /more than one MSU-1 data file \(`a\.msu`, `b\.msu`\)/,
    );
  });

  test("keeps two picked tracks with one name apart", async () => {
    await expect(
      planBrowserMsu1Pack({ files: [file("g-1.pcm", track([1])), file("g-1.pcm", track([2]))], name: "Hack" }),
    ).rejects.toThrow(/track 1 has two files/);
  });
});

describe("writeBrowserMsu1PackZip", () => {
  test("stores each file under its new name", async () => {
    const plan = await planBrowserMsu1Pack({
      files: [file("Old.msu", "data"), file("Old-2.pcm", track([2])), file("Old-1.pcm", track([1]))],
      name: "Hack",
    });
    const output = await writeBrowserMsu1PackZip({ plan });
    try {
      expect(output.fileName).toBe("Hack (MSU-1).zip");
      const entries = storedZipEntries(await readOutput(output));
      expect([...entries.keys()]).toEqual(["Hack.msu", "Hack-1.pcm", "Hack-2.pcm"]);
      expect(entries.get("Hack-2.pcm")).toEqual(track([2]));
      expect(new TextDecoder().decode(entries.get("Hack.msu"))).toBe("data");
    } finally {
      await output.dispose();
    }
  });
});
