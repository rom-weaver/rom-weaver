import { beforeEach, describe, expect, it, vi } from "vitest";
import { invokeRomWeaverChecksumWorker } from "../../src/lib/runtime/wasm-checksum-command.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", () => ({
  relaySimpleProgress: () => undefined,
  runRomWeaverJson: runJson,
}));

const RA_WARNING = "ra was not computed: no RetroAchievements platform was detected for this input";

beforeEach(() => runJson.mockReset());

describe("checksum command", () => {
  it("returns the run's warnings with its checksums", async () => {
    runJson.mockResolvedValue({
      events: [
        {
          details: { checksums: { crc32: "759b0516" }, file_name: "notes.txt", size: 17, warnings: [RA_WARNING] },
          status: "succeeded",
        },
      ],
      exitCode: 0,
      ok: true,
      stderr: "",
    });

    const result = await invokeRomWeaverChecksumWorker({
      algorithms: ["crc32", "ra"],
      autoExtract: true,
      sourcePath: "/in/notes.txt",
    });

    expect(runJson.mock.calls[0]?.[0].args.algo).toEqual(["crc32", "ra"]);
    expect(result).toMatchObject({ checksums: { crc32: "759b0516" }, warnings: [RA_WARNING] });
  });
});
