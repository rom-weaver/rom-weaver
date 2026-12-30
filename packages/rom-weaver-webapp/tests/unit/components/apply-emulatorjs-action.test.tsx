// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadEmulatorRom } from "../../../src/public/react/components/emulator-load-rom.ts";
import { EmulatorJsAction } from "../../../src/public/react/apply-emulatorjs-action.tsx";
import {
  addEntry,
  disposeEntry,
  finishMsu1Pack,
  getEmulatorSessionState,
} from "../../../src/public/react/emulator-session-store.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

vi.mock("../../../src/public/react/emulator-audio-context.ts", () => ({
  prepareEmulatorAudioContext: vi.fn(() => true),
  requestEmulatorStartFromUserAction: vi.fn(() => true),
}));

vi.mock("../../../src/public/react/components/emulator-load-rom.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/components/emulator-load-rom.ts")>()),
  loadEmulatorRom: vi.fn(async (blob: Blob, fileName: string) => ({ blob, checksum: "b".repeat(40), fileName })),
}));

afterEach(() => {
  cleanup();
  vi.mocked(loadEmulatorRom).mockClear();
  while (getEmulatorSessionState().entries.length) disposeEntry(getEmulatorSessionState().entries[0].id);
});

describe("EmulatorJsAction", () => {
  it.each([true, false])("hands the MSU-1 files to Test with a retained=%s SNES output", async (retained) => {
    const fileName = "game (patched).sfc";
    const patched = new Blob(["patched"]);
    const output = { fileName, getBlob: async () => patched, id: "patched", size: patched.size };
    if (retained) {
      addEntry({
        blob: patched,
        checksum: "b".repeat(40),
        core: "snes",
        fileName,
        id: output.id,
        sizeBytes: patched.size,
        source: "apply",
      });
    }
    const msu1Files = [new File(["data"], "soundtrack.msu")];
    const onSelectView = vi.fn();
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorJsAction
          core="snes"
          fileName={fileName}
          msu1Files={msu1Files}
          onSelectView={onSelectView}
          output={output as never}
          shown
        />
      </RomWeaverSettingsProvider>,
    );

    fireEvent.click(screen.getByRole("button"));

    await waitFor(() => expect(onSelectView).toHaveBeenCalledWith("test"));
    expect(getEmulatorSessionState().entries[0].pendingMsu1Files).toBe(msu1Files);
  });

  it("resumes on a second Test with the same pack, and drops a pack that Apply removed", async () => {
    const fileName = "game (patched).sfc";
    const patched = new Blob(["patched"]);
    const output = { fileName, getBlob: async () => patched, id: "patched", size: patched.size };
    addEntry({
      blob: patched,
      checksum: "b".repeat(40),
      core: "snes",
      fileName,
      id: output.id,
      sizeBytes: patched.size,
      source: "apply",
    });
    const msu1Files = [new File(["data"], "soundtrack.msu")];
    const onSelectView = vi.fn();
    const action = (files: File[]) => (
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorJsAction
          core="snes"
          fileName={fileName}
          msu1Files={files}
          onSelectView={onSelectView}
          output={output as never}
          shown
        />
      </RomWeaverSettingsProvider>
    );
    const view = render(action(msu1Files));
    const test = async (opened: number) => {
      fireEvent.click(screen.getByRole("button"));
      await waitFor(() => expect(onSelectView).toHaveBeenCalledTimes(opened));
      return getEmulatorSessionState().entries[0];
    };

    await test(1);
    const pack = { dispose: vi.fn(async () => undefined), plan: {}, sources: [] };
    finishMsu1Pack(output.id, msu1Files, pack as never);
    const resumed = await test(2);
    expect(resumed.pendingMsu1Files).toBeUndefined();
    expect(resumed.msu1Pack).toBe(pack);

    view.rerender(action([]));
    expect((await test(3)).msu1Pack).toBeUndefined();
    expect(pack.dispose).toHaveBeenCalled();
  });

  it("unloads a disc-sized Test game before it reads the patched output", async () => {
    addEntry({
      blob: new Blob(["original"]),
      checksum: "a".repeat(40),
      core: "psx",
      fileName: "game.chd",
      id: "original",
      sizeBytes: 464 * 1024 * 1024,
      source: "local",
    });
    const prepared = new Blob(["zip"]);
    const expandedSizeBytes = 128 * 1024 * 1024 + 1;
    vi.mocked(loadEmulatorRom).mockResolvedValueOnce({
      blob: prepared,
      checksum: "b".repeat(40),
      fileName: "game.zip",
      expandedSizeBytes,
    });
    let gamesDuringRead: number | undefined;
    const output = {
      fileName: "game (patched).pbp",
      getBlob: async () => {
        gamesDuringRead = getEmulatorSessionState().entries.length;
        return new Blob(["patched"]);
      },
      id: "patched",
      size: 7,
    };
    const onSelectView = vi.fn();
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorJsAction core="psx" onSelectView={onSelectView} output={output as never} platform="psx" shown />
      </RomWeaverSettingsProvider>,
    );

    fireEvent.click(screen.getByRole("button"));

    await waitFor(() => expect(onSelectView).toHaveBeenCalledWith("test"));
    // The paused disc and the patched one read in its place can exceed an iOS tab's memory limit together.
    expect(gamesDuringRead).toBe(0);
    expect(getEmulatorSessionState().currentGameId).toBe("patched");
    expect(getEmulatorSessionState().entries[0]).toMatchObject({ sizeBytes: prepared.size, expandedSizeBytes });
  });

  it("drops a pending load when its output is replaced, and releases the loaded ROM", async () => {
    let finishLoad: () => void = () => undefined;
    const release = vi.fn(async () => undefined);
    vi.mocked(loadEmulatorRom).mockImplementationOnce(
      (blob, fileName) =>
        new Promise((resolve) => {
          finishLoad = () => resolve({ blob, checksum: "b".repeat(40), fileName, release });
        }),
    );
    const output = { fileName: "game.sfc", getBlob: async () => new Blob(["patched"]), id: "patched", size: 7 };
    const onSelectView = vi.fn();
    const action = (current: typeof output | null) => (
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorJsAction core="snes" onSelectView={onSelectView} output={current as never} shown />
      </RomWeaverSettingsProvider>
    );
    const { rerender } = render(action(output));
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(loadEmulatorRom).toHaveBeenCalled());

    // A patch change or a new Apply takes the output away, then a new one can arrive.
    rerender(action(null));
    rerender(action({ ...output }));
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false);
    await act(async () => finishLoad());

    expect(getEmulatorSessionState().entries).toHaveLength(0);
    expect(onSelectView).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });
});
