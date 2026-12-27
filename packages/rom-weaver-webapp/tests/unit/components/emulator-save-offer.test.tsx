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

const offerFor = (overrides: Partial<Parameters<typeof EmulatorSaveOffer>[0]["game"]> = {}) => (
  <RomWeaverSettingsProvider settings={{}}>
    <EmulatorSaveOffer
      disabled={false}
      game={{ ...game, ...overrides }}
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

afterEach(cleanup);

it("copies the save that the visitor picks and restarts the game", async () => {
  render(offerFor({ sourceSha1: original.toUpperCase() }));
  fireEvent.click(await copyButton());
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledExactlyOnceWith("entry"));
  expect(saves.remember).toHaveBeenCalledExactlyOnceWith(hack, "gba:AXV");
  expect(saves.find).toHaveBeenCalledExactlyOnceWith({ gameId: hack, gameKey: "gba:AXV", sourceId: original });
  expect(saves.copy).toHaveBeenCalledExactlyOnceWith(
    { from: original, label: "hack.gba", to: hack },
    { replace: false },
  );
});

it("asks before it replaces a save that the game stored after the offer appeared", async () => {
  saves.copy.mockResolvedValueOnce("exists");
  render(offerFor());
  fireEvent.click(await copyButton());
  const replace = await screen.findByRole("button", { name: "Overwrite" });
  expect(onSaveChanged).not.toHaveBeenCalled();
  fireEvent.click(replace);
  await waitFor(() => expect(onSaveChanged).toHaveBeenCalledOnce());
  expect(saves.copy).toHaveBeenLastCalledWith(expect.anything(), { replace: true });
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

it("dismisses the offer and the replace question without copying", async () => {
  const dismissNotice = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const { rerender } = render(offerFor());
  await copyButton();
  dismissNotice("Dismiss");
  expect(screen.queryByRole("status")).toBeNull();
  expect(saves.copy).not.toHaveBeenCalled();

  saves.copy.mockResolvedValueOnce("exists");
  rerender(offerFor({ id: "next" }));
  fireEvent.click(await copyButton());
  await screen.findByRole("button", { name: "Overwrite" });
  dismissNotice("Cancel");
  expect(screen.queryByRole("status")).toBeNull();
  expect(saves.copy).toHaveBeenCalledOnce();
});

it("stays dismissed when the copy finds a save afterwards", async () => {
  let finishCopy: (outcome: string) => void = () => undefined;
  saves.copy.mockReturnValueOnce(new Promise((resolve) => (finishCopy = resolve)));
  render(offerFor());
  fireEvent.click(await copyButton());
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await act(async () => finishCopy("exists"));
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

it("offers nothing for a game that came with a save, and none on PlayStation 2", async () => {
  const { rerender } = render(offerFor({ savePreviewRevision: 1 }));
  await waitFor(() => expect(saves.remember).toHaveBeenCalledOnce());
  rerender(offerFor({ blob: gbaRom("AXVE"), core: "tabstationtoo", id: "disc" }));
  await Promise.resolve();
  expect(saves.find).not.toHaveBeenCalled();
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
