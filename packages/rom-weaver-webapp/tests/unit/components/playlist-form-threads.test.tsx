// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type { RomWeaverRunRequest } from "../../../src/wasm/index.ts";
import { PlaylistForm } from "../../../src/webapp/components/playlist-form.tsx";
import { createZip, dropDiscs, zipOutput } from "./playlist-form-fixture.ts";

const runner = vi.hoisted(() => ({ runJson: vi.fn() }));

// The runner, output, and folder support are faked. The form, browser API, and command builder are real.
vi.mock("../../../src/lib/runtime/wasm-command-shared.ts", () => ({ runRomWeaverJson: runner.runJson }));
vi.mock("../../../src/storage/vfs/runtime-output.ts", () => ({
  createRuntimeOutputFromVfs: vi.fn(async () => zipOutput()),
}));
vi.mock("../../../src/storage/browser/playlist-folder-support.ts", () => ({
  canWritePlaylistFolders: () => false,
}));

const planFor = (inputs: string[]) => ({
  bundle: [],
  discs: inputs.map((path) => ({ game: "Game", path })),
  entries: inputs,
  file_name: "Game.m3u",
  renames: [],
  text: "",
});

const succeeded = (plan?: unknown) => ({
  events: [{ details: plan ? { playlist: plan } : {}, status: "succeeded" }],
  exitCode: 0,
  ok: true,
  stderr: "",
});

/** Drops two discs, writes the ZIP, and returns the write request the runner received. */
const writeZipWith = async (settings: object) => {
  render(
    <RomWeaverSettingsProvider settings={settings}>
      <PlaylistForm onSessionChange={vi.fn()} />
    </RomWeaverSettingsProvider>,
  );
  await createZip(await dropDiscs());
  const requests = runner.runJson.mock.calls.map(([request]) => request as RomWeaverRunRequest);
  return requests.find((request) => request.dry_run === false);
};

beforeEach(() => {
  runner.runJson.mockReset();
  runner.runJson.mockImplementation(async (request: RomWeaverRunRequest) =>
    request.dry_run ? succeeded(planFor((request.command.args as { input: string[] }).input)) : succeeded(),
  );
});

describe("PlaylistForm thread budget", () => {
  it("runs the playlist write with the Settings thread count", async () => {
    const write = await writeZipWith({ threads: 1 });
    expect(write?.command.args).toMatchObject({ threads: 1 });
  });

  it("gives the playlist write no thread count when Settings sets none", async () => {
    const write = await writeZipWith({});
    expect(write?.command.args).not.toHaveProperty("threads");
  });
});
