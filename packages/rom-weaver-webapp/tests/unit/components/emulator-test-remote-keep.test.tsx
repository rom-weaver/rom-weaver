// @vitest-environment happy-dom
/** A game from the visitor's server is cached for offline play. That holds even with ROM keeping off. */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readRemoteKeptGameId } from "../../../src/lib/remote/remote-kept.ts";
import { disposeEntry, getEmulatorSessionState } from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import type { RemotePlayed } from "../../../src/public/react/remote-download.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const keepTestRom = vi.hoisted(() => vi.fn(async () => undefined));
const remote = vi.hoisted(() => ({
  play: undefined as undefined | ((source: RemotePlayed) => Promise<unknown>),
  start: undefined as undefined | (() => AbortSignal),
}));
const load = vi.hoisted(() => ({ hangs: false }));
vi.mock("../../../src/public/react/remote-play-request-view.tsx", () => ({
  RemotePlayRequest: ({
    onPlay,
    onPlayStart,
  }: {
    onPlay: NonNullable<typeof remote.play>;
    onPlayStart: NonNullable<typeof remote.start>;
  }) => {
    remote.play = onPlay;
    remote.start = onPlayStart;
    return null;
  },
}));
vi.mock("../../../src/public/react/components/emulator-load-rom.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/components/emulator-load-rom.ts")>()),
  loadEmulatorRom: async (blob: Blob, fileName: string, { signal }: { signal: AbortSignal }) => {
    if (load.hangs) await new Promise((_resolve, reject) => signal.addEventListener("abort", reject));
    return { blob, checksum: "a".repeat(40), fileName, release: async () => undefined };
  },
}));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  readPendingTestSaves: async () => [],
}));
vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));
vi.mock("../../../src/storage/browser/kept-roms.ts", () => ({
  deleteKeptRom: vi.fn(),
  keepTestRom,
  listKeptRoms: async () => [],
  readKeptRom: vi.fn(),
}));

const entry = {
  etag: '"1"',
  kind: "file" as const,
  modifiedAt: null,
  name: "a.nes",
  path: "a.nes",
  size: 3,
  url: "https://host.example/roms/a.nes",
};

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  load.hangs = false;
  localStorage.clear();
  vi.restoreAllMocks();
});

it("keeps a game from the server once it starts", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
  render(
    <RomWeaverSettingsProvider settings={{ keepTestedRomsEnabled: false }}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
  const file = new File(["ROM"], "a.nes");
  await act(async () => {
    await remote.play?.({ dispose: async () => undefined, entry, file, kept: false });
  });
  const frame = await waitFor(() => {
    const found = document.querySelector("iframe");
    if (!found) throw new Error("no player yet");
    return found;
  });
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { gameId: "a".repeat(40), kind: "game-started", source: "rom-weaver-emulator" },
        source: frame.contentWindow,
      }),
    );
  });

  await waitFor(() => expect(keepTestRom).toHaveBeenCalledWith("a".repeat(40), file));
  // The next play of this server file starts from the kept copy.
  await waitFor(() => expect(readRemoteKeptGameId(entry)).toBe("a".repeat(40)));
});

it("stops being busy when a server play replaces a ROM that is still loading", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  load.hangs = true;
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
  const input = document.querySelector("#emulator-test-file-input") as HTMLInputElement;
  act(() => {
    void remote.play?.({ dispose: async () => undefined, entry, file: new File(["ROM"], "a.nes"), kept: false });
  });
  await waitFor(() => expect(input.disabled).toBe(true));

  // The server download that replaces the load then fails, so nothing else loads.
  await act(async () => {
    remote.start?.();
  });

  expect(input.disabled).toBe(false);
});
