// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type { RomWeaverRunRequest } from "../../../src/wasm/index.ts";
import { PlaylistForm } from "../../../src/webapp/components/playlist-form.tsx";

const runner = vi.hoisted(() => ({ runJson: vi.fn() }));

// The runner is the lowest fake: the form, the browser API, and the command builder are real.
vi.mock("../../../src/lib/runtime/wasm-command-shared.ts", () => ({ runRomWeaverJson: runner.runJson }));
vi.mock("../../../src/storage/vfs/runtime-output.ts", () => ({
  createRuntimeOutputFromVfs: vi.fn(async () => ({
    dispose: vi.fn(async () => undefined),
    fileName: "Game.zip",
    prepareDownload: vi.fn(async () => undefined),
    saveAs: vi.fn(async () => undefined),
  })),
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

/** Drops two discs, writes the ZIP, and returns the command the runner received for the write. */
const writeZipWith = async (settings: object) => {
  render(
    <RomWeaverSettingsProvider settings={settings}>
      <PlaylistForm onSessionChange={vi.fn()} />
    </RomWeaverSettingsProvider>,
  );
  fireEvent.change(screen.getByLabelText("Drop the discs of one game"), {
    target: { files: [new File(["one"], "Game (Disc 1).cue"), new File(["two"], "Game (Disc 2).cue")] },
  });
  const create = await screen.findByRole("button", { name: "Create Game.zip" });
  await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(create);
  await screen.findByText("Game.zip is ready. If it did not download, select the download button.");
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
