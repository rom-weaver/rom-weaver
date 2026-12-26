// @vitest-environment happy-dom
/** Two games asked for at once: the newest one plays, whatever order they finish loading in. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { EmulatorJsAction } from "../../../src/public/react/apply-emulatorjs-action.tsx";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const loadRom = vi.hoisted(() => vi.fn());
vi.mock("../../../src/public/react/components/emulator-load-rom.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/components/emulator-load-rom.ts")>()),
  loadEmulatorRom: loadRom,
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
  keepTestRom: vi.fn(async () => undefined),
  listKeptRoms: async () => [{ fileName: "kept.nes", gameId: "c".repeat(40), size: 3, status: "ready" }],
  readKeptRom: vi.fn(),
}));

const withSettings = (children: ReactNode) => (
  <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>
);
const drop = (name: string, id: number) => ({ files: [new File(["ROM"], name)], id });
const pause = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Each load waits until its test finishes it, by the name of the file it reads. */
type Load = { finish: () => Promise<void>; release: ReturnType<typeof vi.fn>; signal?: AbortSignal };
const loads = new Map<string, Load>();

beforeEach(() => {
  loads.clear();
  loadRom.mockReset();
  loadRom.mockImplementation(
    (blob: Blob, fileName: string, options?: { signal?: AbortSignal }) =>
      new Promise((resolve) => {
        const release = vi.fn(async () => undefined);
        const checksum = fileName.charCodeAt(0).toString(16).padStart(40, "0");
        loads.set(fileName, {
          finish: async () => {
            resolve({ blob, checksum, fileName, release });
            await act(pause);
          },
          release,
          signal: options?.signal,
        });
      }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
});

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const loadOf = async (fileName: string): Promise<Load> => {
  await waitFor(() => expect(loads.has(fileName)).toBe(true));
  return loads.get(fileName) as Load;
};
const playing = () => [...document.querySelectorAll("iframe")].map((frame) => frame.title.replace(/^.* /, ""));

describe("a game opened from Apply", () => {
  const onSelectView = vi.fn();
  const output = { fileName: "patched.chd", getBlob: async () => new Blob(["disc"]), id: "patched", size: 4 };
  // The workflow panels stay mounted, so both are on the page at once.
  const page = (pageDrop: ReturnType<typeof drop> | null) =>
    withSettings(
      <>
        <EmulatorJsAction core="psx" onSelectView={onSelectView} output={output as never} platform="psx" shown />
        <EmulatorTestView pageDrop={pageDrop} />
      </>,
    );
  const openResult = () => fireEvent.click(document.getElementById("rom-weaver-button-test-emulator") as HTMLElement);
  beforeEach(() => onSelectView.mockReset());

  it("does not replace a game loaded since, or take the visitor away from it", async () => {
    const view = render(page(null));
    openResult();
    const result = await loadOf("patched.chd");
    view.rerender(page(drop("mine.nes", 1)));
    await (await loadOf("mine.nes")).finish();
    expect(playing()).toEqual(["mine.nes"]);

    await result.finish();
    expect(playing()).toEqual(["mine.nes"]);
    expect(onSelectView).not.toHaveBeenCalled();
    expect(result.release).toHaveBeenCalledOnce();
    expect((document.getElementById("rom-weaver-button-test-emulator") as HTMLButtonElement).disabled).toBe(false);
  });

  it("does not replace a game that is still loading and was chosen since", async () => {
    const view = render(page(null));
    openResult();
    const result = await loadOf("patched.chd");
    view.rerender(page(drop("mine.nes", 1)));
    const mine = await loadOf("mine.nes");
    await result.finish();
    expect(playing()).toEqual([]);
    expect(onSelectView).not.toHaveBeenCalled();
    await mine.finish();
    expect(playing()).toEqual(["mine.nes"]);
  });

  it("stays when an older ROM on the Emulator page finishes loading after it", async () => {
    render(page(drop("mine.nes", 1)));
    const mine = await loadOf("mine.nes");
    const input = document.querySelector('.emulator-test-view input[type="file"]') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    openResult();
    // The older load stops at once. The page does not stay busy with it.
    expect(mine.signal?.aborted).toBe(true);
    expect(document.querySelector(".emulator-load-progress")).toBeNull();
    expect(input.disabled).toBe(false);
    await (await loadOf("patched.chd")).finish();
    expect(playing()).toEqual(["patched.chd"]);
    await mine.finish();
    expect(playing()).toEqual(["patched.chd"]);
    expect(mine.release).toHaveBeenCalledOnce();
    expect(document.getElementById("emulator-test-error")).toBeNull();
  });
});

describe("a ROM dropped while another one loads", () => {
  it("loads in its place", async () => {
    const view = render(withSettings(<EmulatorTestView pageDrop={drop("one.nes", 1)} />));
    const one = await loadOf("one.nes");
    view.rerender(withSettings(<EmulatorTestView pageDrop={drop("two.nes", 2)} />));
    const two = await loadOf("two.nes");
    expect(one.signal?.aborted).toBe(true);
    await one.finish();
    expect(playing()).toEqual([]);
    expect(one.release).toHaveBeenCalledOnce();
    expect(document.querySelector(".emulator-load-progress")).not.toBeNull();
    await two.finish();
    expect(playing()).toEqual(["two.nes"]);
    expect(two.release).not.toHaveBeenCalled();
  });

  it("replaces a practice run that is still downloading", async () => {
    let finishDownload!: (response: unknown) => void;
    vi.stubGlobal("fetch", () => new Promise((resolve) => (finishDownload = resolve)));
    const view = render(withSettings(<EmulatorTestView />));
    fireEvent.click(screen.getByRole("button", { name: /Play a practice ROM/ }));
    fireEvent.click(screen.getByRole("link", { name: "Start a practice run" }));
    expect(screen.getByRole("button", { name: "Leave the guide" })).toBeTruthy();
    view.rerender(withSettings(<EmulatorTestView pageDrop={drop("mine.nes", 1)} />));
    const mine = await loadOf("mine.nes");
    await act(async () => {
      finishDownload({ blob: async () => new Blob(["sample"]), ok: true });
      await pause();
    });
    await mine.finish();
    expect([...loads.keys()]).toEqual(["mine.nes"]);
    expect(playing()).toEqual(["mine.nes"]);
    expect(screen.queryByRole("button", { name: "Leave the guide" })).toBeNull();
  });
});

it("lets a kept ROM be played after an Apply result has opened, and after Stop", async () => {
  // Without act(), so React runs its effects when it does in a browser.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  onTestFinished(() => {
    root.unmount();
    host.remove();
  });
  const playKept = () =>
    [...host.querySelectorAll<HTMLButtonElement>(".emulator-save-actions button")].find(
      (button) => button.textContent === "Play",
    );
  flushSync(() => root.render(withSettings(<EmulatorTestView />)));
  await vi.waitFor(() => expect(playKept()?.disabled).toBe(false));
  loadRom.mockImplementation(async (blob: Blob, fileName: string) => ({ blob, checksum: "b".repeat(40), fileName }));
  addEntry({
    artifact: { dispose: async () => undefined, getBlob: async () => new Blob(["ROM"]) },
    core: "nes",
    fileName: "patched.nes",
    id: "apply",
    sizeBytes: 3,
    source: "apply",
  });
  await vi.waitFor(() => expect(playing()).toEqual(["patched.nes"]));
  await pause();
  expect(playKept()?.disabled).toBe(false);
  host.querySelector<HTMLButtonElement>('[aria-label="Stop and unload game"]')?.click();
  await pause();
  expect(playing()).toEqual([]);
  expect(playKept()?.disabled).toBe(false);
});
