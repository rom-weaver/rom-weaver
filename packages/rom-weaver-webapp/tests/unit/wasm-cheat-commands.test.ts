import { beforeEach, describe, expect, it, vi } from "vitest";
import { invokeRomWeaverCheatWorker } from "../../src/lib/runtime/wasm-cheat-commands.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: vi.fn(async () => undefined),
}));
vi.mock("../../src/workers/rom-weaver/rom-weaver-runner.ts", () => ({ runRomWeaverJson: runJson }));

const response = (patches?: unknown) => ({
  ok: true,
  exitCode: 0,
  stderr: "",
  events: [
    {
      status: "succeeded",
      details: { cheats: { records: [{}], conflicts: [], ...(patches === undefined ? {} : { patches }) } },
    },
  ],
});

beforeEach(() => runJson.mockReset());

describe("cheat classification", () => {
  it("passes the staged inputs, the log level, and the abort signal to the run", async () => {
    runJson.mockResolvedValue(response());
    const { signal } = new AbortController();
    await invokeRomWeaverCheatWorker({
      inputPath: "/rom.bin",
      knownInputPaths: ["/rom.bin"],
      logLevel: "debug",
      records: [],
      signal,
    });
    expect(runJson.mock.calls[0]?.[1]).toMatchObject({ knownInputPaths: ["/rom.bin"], log_level: "debug", signal });
  });

  it.each([undefined, {}, { records: [] }, { conflicts: [] }, { conflicts: {}, records: [] }])(
    "rejects the malformed result %j",
    async (cheats) => {
      runJson.mockResolvedValue({ ...response(), events: [{ details: { cheats }, status: "succeeded" }] });
      await expect(invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [] })).rejects.toThrow(
        "Cheat classification result was missing or malformed",
      );
    },
  );

  it("says what failed when the engine gives no reason", async () => {
    runJson.mockResolvedValue({ events: [], exitCode: 1, ok: false, stderr: "" });
    await expect(invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [] })).rejects.toThrow(
      "Cheat classification failed",
    );
  });
});

describe("cheat patch snapshot boundary", () => {
  it("requests snapshots and forwards aligned patch bytes", async () => {
    const patches = [{ bytes: [80, 65, 84, 67, 72, 69, 79, 70], format: "ips" }];
    runJson.mockResolvedValue(response(patches));
    const result = await invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [], exportPatches: true });
    expect(runJson.mock.calls[0][0]).toEqual({
      type: "cheat",
      args: { input: "/rom.bin", records: [], exportPatches: true },
    });
    expect(result.patches).toEqual(patches);
  });

  it("accepts both patch formats and every byte value", async () => {
    const patches = [
      { bytes: [0, 1], format: "ips" },
      { bytes: [254, 255], format: "ips32" },
    ];
    const details = { cheats: { conflicts: [], patches, records: [{}, {}] } };
    runJson.mockResolvedValue({ ...response(), events: [{ details, status: "succeeded" }] });
    const result = await invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [], exportPatches: true });
    expect(result.patches).toEqual(patches);
  });

  it("rejects one bad snapshot among good ones", async () => {
    const patches = [
      { bytes: [80], format: "ips" },
      { bytes: [80], format: "bps" },
    ];
    const details = { cheats: { conflicts: [], patches, records: [{}, {}] } };
    runJson.mockResolvedValue({ ...response(), events: [{ details, status: "succeeded" }] });
    await expect(
      invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [], exportPatches: true }),
    ).rejects.toThrow("Cheat patch snapshots were malformed");
  });

  it.each(
    [
      [],
      [{ bytes: [80, 256], format: "ips" }],
      [{ bytes: [256], format: "ips" }],
      [{ bytes: [-1], format: "ips" }],
      [{ bytes: [1.5], format: "ips" }],
      [{ bytes: [], format: "ips" }],
      [{ bytes: [80], format: "bps" }],
    ].map((patches) => ({ patches })),
  )("rejects malformed snapshot data $patches", async ({ patches }) => {
    runJson.mockResolvedValue(response(patches));
    await expect(
      invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [], exportPatches: true }),
    ).rejects.toThrow("Cheat patch snapshots were malformed");
  });

  it("accepts ordinary classification but rejects snapshot requests against an older worker", async () => {
    runJson.mockResolvedValue(response());
    await expect(invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [] })).resolves.not.toHaveProperty(
      "patches",
    );
    await expect(
      invokeRomWeaverCheatWorker({ inputPath: "/rom.bin", records: [], exportPatches: true }),
    ).rejects.toThrow("The cheat worker did not return patch snapshots; rebuild the WASM runtime");
  });
});
