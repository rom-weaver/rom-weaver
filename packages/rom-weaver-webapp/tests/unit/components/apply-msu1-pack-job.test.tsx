// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Msu1SecondaryJob } from "../../../src/public/react/apply-msu1-pack-job.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const dispose = vi.hoisted(() => vi.fn(async () => undefined));
const openFiles = vi.hoisted(() => vi.fn(async () => ({ dispose, sources: [] })));
const planOpened = vi.hoisted(() =>
  vi.fn(async (_opened: unknown, { name }: { name: string }): Promise<unknown> => ({
    dispose,
    plan: { bad_tracks: [], files: [], has_data_file: true, missing_tracks: [], name, skipped: [] },
    sources: [],
  })),
);

vi.mock("../../../src/platform/browser/browser-msu1-api.ts", () => ({
  openMsu1Files: openFiles,
  planOpenedMsu1Pack: planOpened,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderJob = (files: File[], onFiles = vi.fn()) =>
  render(
    <RomWeaverSettingsProvider>
      <Msu1SecondaryJob
        disabled={false}
        emulatorCore="snes"
        files={files}
        onFiles={onFiles}
        outputFileName="Game.sfc"
      />
    </RomWeaverSettingsProvider>,
  );

const pickedFrom = (path: string) => {
  const file = new File(["x"], path.split("/").at(-1) ?? path);
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
};

describe("MSU-1 pack job", () => {
  it("takes only the top level of a picked folder", () => {
    const onFiles = vi.fn();
    const { container } = renderJob([], onFiles);
    const folder = container.querySelector<HTMLInputElement>("input[webkitdirectory]");
    if (!folder) throw new Error("no folder input");
    const top = pickedFrom("Pack/Game-1.pcm");
    fireEvent.change(folder, { target: { files: [top, pickedFrom("Pack/Alt/Game-1.pcm")] } });
    expect(onFiles).toHaveBeenCalledWith([top]);
  });

  it("keeps the files of a picked folder that holds only subfolders", () => {
    const onFiles = vi.fn();
    const { container } = renderJob([], onFiles);
    const folder = container.querySelector<HTMLInputElement>("input[webkitdirectory]");
    if (!folder) throw new Error("no folder input");
    const nested = pickedFrom("Music/Pack/Game-1.pcm");
    fireEvent.change(folder, { target: { files: [nested] } });
    expect(onFiles).toHaveBeenCalledWith([nested]);
  });

  it("names the files the pack leaves out", async () => {
    planOpened.mockResolvedValueOnce({
      sources: [],
      dispose: async () => undefined,
      plan: {
        bad_tracks: [],
        files: [{ name: "Game-1.pcm", source: "/work/Zelda-1.pcm", track: 1 }],
        has_data_file: true,
        missing_tracks: [],
        name: "Game",
        pack_name: "Zelda",
        skipped: ["/work/Zelda_2.pcm"],
      },
    });
    renderJob([new File(["x"], "Zelda-1.pcm")]);
    expect(await screen.findByText("Not used: Zelda_2.pcm.")).toBeTruthy();
  });
});

describe("the Apply MSU-1 job", () => {
  it("extracts the pack once, and only plans again for a new output name", async () => {
    const files = [new File(["pack"], "game.zip")];
    const onFiles = () => undefined;
    const job = (outputFileName: string) => (
      <RomWeaverSettingsProvider settings={{}}>
        <Msu1SecondaryJob
          disabled={false}
          emulatorCore="snes"
          files={files}
          onFiles={onFiles}
          outputFileName={outputFileName}
        />
      </RomWeaverSettingsProvider>
    );
    const planned = (name: string) => waitFor(() => expect(planOpened.mock.calls.at(-1)?.[1]).toMatchObject({ name }));
    const view = render(job("One.sfc"));
    await planned("One");

    view.rerender(job("Two.sfc"));
    await planned("Two");
    expect(openFiles).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();

    view.unmount();
    await waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
  });
});
