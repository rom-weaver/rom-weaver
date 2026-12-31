// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EmulatorSaveOffer } from "../../../src/public/react/components/emulator-save-offer.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const saves = vi.hoisted(() => ({ copy: vi.fn(), find: vi.fn(), remember: vi.fn(), undo: vi.fn() }));

vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  copyEmulatorSaveSram: saves.copy,
  findSavesOfOtherVersions: saves.find,
  rememberEmulatorGameKey: saves.remember,
  undoEmulatorSaveCopy: saves.undo,
}));

const original = "a".repeat(40);
const hack = "b".repeat(40);
const gbaRom = (code: string) => {
  const bytes = new Uint8Array(0x200);
  bytes.set(new TextEncoder().encode(code), 0xac);
  return new Blob([bytes]);
};
const game = { blob: gbaRom("AXVE"), core: "gba", fileName: "hack.gba", id: "entry" };
const source = { gameId: original, label: "original.gba", updatedAt: 1 };
const saveCopy = { gameId: hack, sram: new Uint8Array([1]) };
const onSaveChanged = vi.fn();
const onFailed = vi.fn();
const onDismissed = vi.fn();

const offerFor = (overrides: Partial<Parameters<typeof EmulatorSaveOffer>[0]["game"]> = {}) => (
  <RomWeaverSettingsProvider settings={{}}>
    <EmulatorSaveOffer
      disabled={false}
      game={{ ...game, ...overrides }}
      onDismissed={onDismissed}
      onFailed={onFailed}
      onSaveChanged={onSaveChanged}
      playerFrame={document.body}
      saveId={hack}
    />
  </RomWeaverSettingsProvider>
);

const copyButton = () => screen.findByRole("button", { name: "Copy save from original.gba" });

beforeEach(() => {
  vi.clearAllMocks();
  saves.copy.mockResolvedValue(saveCopy);
  saves.undo.mockResolvedValue(undefined);
  saves.find.mockResolvedValue([source]);
  saves.remember.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The clock still runs, so the offer can be found. A row's own 10 seconds MUST be skipped with `skip`. */
const fakeClock = () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("IntersectionObserver", undefined);
  return (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
};

it("copies the save that the visitor picks and restarts the game", async () => {
  render(offerFor({ sourceSha1: original.toUpperCase() }));
  fireEvent.click(await copyButton());
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledExactlyOnceWith("entry"));
  expect(saves.remember).toHaveBeenCalledExactlyOnceWith(hack, "gba:AXV");
  expect(saves.find).toHaveBeenCalledExactlyOnceWith({ gameId: hack, gameKey: "gba:AXV", sourceId: original });
  expect(saves.copy).toHaveBeenCalledExactlyOnceWith({ from: original, label: "hack.gba", to: hack });
});

it("undoes a copy, restarts the game, and offers the copy again", async () => {
  const { rerender } = render(offerFor());
  fireEvent.click(await copyButton());
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledOnce());
  rerender(offerFor({ savePreviewRevision: 1 }));
  expect(screen.getByRole("status").textContent).toContain("Copied from original.gba");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledTimes(2));
  expect(saves.undo).toHaveBeenCalledExactlyOnceWith(saveCopy);
  rerender(offerFor({ savePreviewRevision: 2 }));
  await copyButton();
});

it("keeps Undo available when it fails", async () => {
  const reason = new Error("full");
  saves.undo.mockRejectedValueOnce(reason);
  const { rerender } = render(offerFor());
  fireEvent.click(await copyButton());
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledOnce());
  rerender(offerFor({ savePreviewRevision: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(onFailed).toHaveBeenCalledExactlyOnceWith(reason, "undo"));
  expect(onSaveChanged).toHaveBeenCalledOnce();
  screen.getByRole("button", { name: "Undo" });
});

it("drops Undo when the visitor loads another save after the copy", async () => {
  const { rerender } = render(offerFor());
  fireEvent.click(await copyButton());
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledOnce());
  rerender(offerFor({ savePreviewRevision: 2 }));
  expect(screen.queryByRole("status")).toBeNull();
});

it("dismisses the offer without copying", async () => {
  render(offerFor());
  await copyButton();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("status")).toBeNull();
  expect(saves.copy).not.toHaveBeenCalled();
});

it("stays dismissed when the copy finishes afterwards", async () => {
  let finishCopy: (outcome: object) => void = () => undefined;
  saves.copy.mockReturnValueOnce(new Promise((resolve) => (finishCopy = resolve)));
  render(offerFor());
  fireEvent.click(await copyButton());
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await act(async () => finishCopy({}));
  expect(screen.queryByRole("status")).toBeNull();
});

it("reports a failed copy and leaves the offer up", async () => {
  const reason = new Error("gone");
  saves.copy.mockRejectedValueOnce(reason);
  render(offerFor());
  fireEvent.click(await copyButton());
  await waitFor(() => expect(onFailed).toHaveBeenCalledExactlyOnceWith(reason, "copy"));
  await copyButton();
});

it("asks nothing for a game that came with a save, and offers none on PlayStation 2", async () => {
  const { rerender } = render(offerFor({ savePreviewRevision: 1 }));
  await waitFor(() => expect(saves.remember).toHaveBeenCalledOnce());
  // The menu still lists the other versions, so they are looked up. No row asks.
  await waitFor(() => expect(saves.find).toHaveBeenCalledOnce());
  expect(screen.queryByRole("status")).toBeNull();
  rerender(offerFor({ blob: gbaRom("AXVE"), core: "tabstationtoo", id: "disc" }));
  await Promise.resolve();
  expect(saves.find).toHaveBeenCalledOnce();
  expect(saves.remember).toHaveBeenCalledOnce();
});

it("drops an offer that arrives after another game was loaded", async () => {
  let answer: (found: (typeof source)[]) => void = () => undefined;
  saves.find.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const { rerender } = render(offerFor());
  await waitFor(() => expect(saves.find).toHaveBeenCalledOnce());
  saves.find.mockResolvedValue([]);
  rerender(offerFor({ blob: gbaRom("BPEE"), id: "next" }));
  await waitFor(() => expect(saves.find).toHaveBeenCalledTimes(2));
  answer([source]);
  await Promise.resolve();
  expect(screen.queryByRole("status")).toBeNull();
});

it("closes an unanswered question by itself, as a dismissal does", async () => {
  const skip = fakeClock();
  render(offerFor());
  await copyButton();
  await skip(8000);
  await copyButton();
  expect(onDismissed).not.toHaveBeenCalled();
  await skip(2000);
  expect(screen.queryByRole("status")).toBeNull();
  expect(onDismissed).toHaveBeenCalledOnce();
  expect(saves.copy).not.toHaveBeenCalled();
});

it("stays open while a copy runs, and keeps the confirmation with its Undo until it is dismissed", async () => {
  const skip = fakeClock();
  let finishCopy: (outcome: object) => void = () => undefined;
  saves.copy.mockReturnValueOnce(new Promise((resolve) => (finishCopy = resolve)));
  const { rerender } = render(offerFor());
  fireEvent.click(await copyButton());
  await skip(20_000);
  await copyButton();
  await act(async () => finishCopy(saveCopy));
  rerender(offerFor({ savePreviewRevision: 1 }));
  await skip(60_000);
  screen.getByRole("button", { name: "Undo" });
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("status")).toBeNull();
  // The menu hint is for a question that went unanswered.
  expect(onDismissed).not.toHaveBeenCalled();
});
