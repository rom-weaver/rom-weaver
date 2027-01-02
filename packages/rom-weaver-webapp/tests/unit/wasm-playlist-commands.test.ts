import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { setFileNameSettings } from "../../src/lib/file-name-rule.ts";
import {
  invokeRomWeaverPlaylistPlan,
  invokeRomWeaverPlaylistWrite,
} from "../../src/lib/runtime/wasm-playlist-commands.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", () => ({ runRomWeaverJson: runJson }));

const PLAN = {
  bundle: [{ path: "Game.m3u" }, { path: "Game (Disc 1).cue", source: "/g/a.cue", text: "FILE" }],
  discs: [],
  entries: [],
  file_name: "Game.m3u",
  renames: [],
  text: "",
};

const succeeded = (plan: unknown) => ({
  events: [{ details: { playlist: plan }, status: "succeeded" }],
  exitCode: 0,
  ok: true,
  stderr: "",
});

const input = {
  compress: true,
  codec: "store",
  inputs: ["/g/a.cue"],
  knownPaths: ["/g/a.cue"],
  layout: "folder",
  name: "Game",
  output: "/o/Game.zip",
  rename: true,
} as const;

beforeEach(() => runJson.mockReset());

describe("playlist commands", () => {
  it("plans and writes with the same command, so the preview matches the run", async () => {
    runJson.mockResolvedValue(succeeded(PLAN));
    await invokeRomWeaverPlaylistPlan(input);
    await invokeRomWeaverPlaylistWrite(input);

    const [plan, write] = runJson.mock.calls.map(([request]) => request);
    expect(plan.dry_run).toBe(true);
    expect(write.dry_run).toBe(false);
    expect(write.command).toEqual(plan.command);
    expect(plan.command).toMatchObject({
      args: { compress: true, codec: "store", layout: "folder", name: "Game", output: "/o/Game.zip", rename: true },
    });
  });

  it("sends no transfer mode, which the engine refuses for a lone .m3u", async () => {
    runJson.mockResolvedValue(succeeded(PLAN));
    await invokeRomWeaverPlaylistPlan({ inputs: input.inputs, knownPaths: input.knownPaths });
    expect(runJson.mock.calls[0]?.[0].command.args).not.toHaveProperty("mode");
  });

  it.each([
    { expected: 1, threads: 1 },
    { expected: 4, threads: "4" },
  ])("writes with the thread count $threads the caller passes", async ({ expected, threads }) => {
    runJson.mockResolvedValue(succeeded(PLAN));
    await invokeRomWeaverPlaylistWrite({ ...input, threads });
    expect(runJson.mock.calls[0]?.[0].command.args.threads).toBe(expected);
  });

  it.each([undefined, null, "", 0])("leaves the thread count out for %j", async (threads) => {
    runJson.mockResolvedValue(succeeded(PLAN));
    await invokeRomWeaverPlaylistWrite({ ...input, threads });
    expect(runJson.mock.calls[0]?.[0].command.args).not.toHaveProperty("threads");
  });

  it("returns the plan's bundle", async () => {
    runJson.mockResolvedValue(succeeded(PLAN));
    expect((await invokeRomWeaverPlaylistPlan(input)).bundle).toEqual(PLAN.bundle);
  });

  it("rejects a plan whose disc number is not a number", async () => {
    runJson.mockResolvedValue(succeeded({ ...PLAN, discs: [{ game: "G", number: "1", path: "a" }] }));
    await expect(invokeRomWeaverPlaylistPlan(input)).rejects.toThrow("The playlist plan is missing or malformed.");
  });

  it.each([{ bundle: undefined }, { bundle: [{ source: "/g/a.cue" }] }, { bundle: [{ path: "a", source: 1 }] }])(
    "rejects a plan with a malformed bundle $bundle",
    async ({ bundle }) => {
      runJson.mockResolvedValue(succeeded({ ...PLAN, bundle }));
      await expect(invokeRomWeaverPlaylistPlan(input)).rejects.toThrow("The playlist plan is missing or malformed.");
    },
  );

  it("accepts a plan whose optional details are null or left out", async () => {
    const plan = {
      bundle: [{ path: "a", source: null, text: null }],
      discs: [
        { game: "G", number: null, path: "a" },
        { game: "G", number: 2, path: "b" },
        { game: "G", path: "c" },
      ],
      entries: ["a", "b", "c"],
      file_name: "Game.m3u",
      renames: [
        { from: "a", text: null, to: "b" },
        { from: "c", text: "FILE", to: "d" },
      ],
      text: "a\nb\nc\n",
    };
    runJson.mockResolvedValue(succeeded(plan));
    await expect(invokeRomWeaverPlaylistPlan(input)).resolves.toEqual(plan);
  });

  it.each([
    { entries: "a" },
    { entries: ["a", 1] },
    { file_name: 1 },
    { text: 1 },
    { discs: "a" },
    { discs: [null] },
    { discs: [{ game: "G" }] },
    { discs: [{ path: "a" }] },
    { renames: "a" },
    { renames: [null] },
    { renames: [{ from: "a" }] },
    { renames: [{ to: "b" }] },
    { renames: [{ from: "a", text: 1, to: "b" }] },
    { bundle: [null] },
    { bundle: [{ path: "a" }, { source: "/g/a.cue" }] },
  ])("rejects a plan with %j", async (part) => {
    runJson.mockResolvedValue(succeeded({ ...PLAN, ...part }));
    await expect(invokeRomWeaverPlaylistPlan(input)).rejects.toThrow("The playlist plan is missing or malformed.");
  });

  it("rejects a run that returned no plan", async () => {
    for (const result of [succeeded(undefined), { ...succeeded(undefined), events: [{ status: "succeeded" }] }]) {
      runJson.mockResolvedValue(result);
      await expect(invokeRomWeaverPlaylistPlan(input)).rejects.toThrow("The playlist plan is missing or malformed.");
    }
  });

  it("maps every staged path to itself and each sheet path to its staged file", async () => {
    runJson.mockResolvedValue(succeeded(PLAN));
    const stagedPaths = { "/g/track 1.bin": "/g/t1" };
    await invokeRomWeaverPlaylistWrite({
      inputs: ["/g/a.cue"],
      knownPaths: ["/g/a.cue"],
      renameInPlace: true,
      stagedPaths,
    });
    expect(runJson.mock.calls[0]?.[0].command.args).toMatchObject({
      rename_in_place: true,
      staged_paths: { "/g/a.cue": "/g/a.cue", "/g/track 1.bin": "/g/t1" },
    });
  });

  it("runs without prompts, on fresh mounts, with the caller's hooks", async () => {
    runJson.mockResolvedValue(succeeded(PLAN));
    const hooks = { logLevel: "debug", onEvent: vi.fn(), signal: new AbortController().signal };
    await invokeRomWeaverPlaylistWrite({ ...input, ...hooks });
    expect(runJson.mock.calls[0]?.[1]).toMatchObject({
      interactiveSelectionEnabled: false,
      invalidateMountCacheBeforeRun: true,
      knownInputPaths: ["/g/a.cue"],
      log_level: "debug",
      onEvent: hooks.onEvent,
      signal: hooks.signal,
    });
  });

  it("says which step failed when the engine gives no reason", async () => {
    runJson.mockResolvedValue({ events: [], exitCode: 1, ok: false, stderr: "" });
    await expect(invokeRomWeaverPlaylistPlan(input)).rejects.toThrow("Could not plan the playlist.");
    await expect(invokeRomWeaverPlaylistWrite(input)).rejects.toThrow("Could not write the playlist.");
  });

  it("fails the write when the engine fails", async () => {
    runJson.mockResolvedValue({ events: [], exitCode: 1, ok: false, stderr: "disk full" });
    await expect(invokeRomWeaverPlaylistWrite(input)).rejects.toThrow();
  });
});

it("sends the user's file name choices to the plan and the run", async () => {
  onTestFinished(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));
  setFileNameSettings({ keepNames: true, replaceChar: "" });
  runJson.mockResolvedValue(succeeded(PLAN));
  await invokeRomWeaverPlaylistPlan(input);
  await invokeRomWeaverPlaylistWrite(input);
  for (const [request] of runJson.mock.calls) expect(JSON.stringify(request)).toContain('"keep_names":true');
});
