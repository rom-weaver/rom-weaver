// @vitest-environment happy-dom
/** A game from the visitor's server is cached for offline play, even with ROM keeping off. */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { disposeEntry, getEmulatorSessionState } from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const keepTestRom = vi.hoisted(() => vi.fn(async () => undefined));
const remote = vi.hoisted(() => ({
  play: undefined as undefined | ((source: { file: File; dispose: () => Promise<void> }) => Promise<unknown>),
}));
vi.mock("../../../src/public/react/remote-play-request-view.tsx", () => ({
  RemotePlayRequest: ({ onPlay }: { onPlay: NonNullable<typeof remote.play> }) => {
    remote.play = onPlay;
    return null;
  },
}));
vi.mock("../../../src/public/react/components/emulator-load-rom.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/components/emulator-load-rom.ts")>()),
  loadEmulatorRom: async (blob: Blob, fileName: string) => ({
    blob,
    checksum: "a".repeat(40),
    fileName,
    release: async () => undefined,
  }),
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

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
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
    await remote.play?.({ dispose: async () => undefined, file });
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
});
