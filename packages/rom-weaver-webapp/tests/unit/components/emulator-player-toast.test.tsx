// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  PlayerToastView,
  useIsToastBehindMenu,
  usePlayerToast,
} from "../../../src/public/react/emulator-player-toast.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

it("shows a message, and its Undo, only for the game it belongs to", () => {
  const { rerender, result } = renderHook(({ game }) => usePlayerToast(game), { initialProps: { game: "first" } });
  const showForFirst = result.current.showToast;
  act(() => showForFirst("Saved to slot 1", vi.fn()));
  expect(result.current.toast?.text).toBe("Saved to slot 1");

  rerender({ game: "second" });
  expect(result.current.toast).toBeUndefined();
  // An action of the first game that ends late stays with that game.
  act(() => showForFirst("Loaded slot 1", vi.fn()));
  expect(result.current.toast).toBeUndefined();
});

it("keeps a message with an Undo, and brings it back after one without", () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => usePlayerToast("game"));
  act(() => result.current.showToast("Deleted slot 1", vi.fn()));
  wait(60_000);
  expect(result.current.toast?.text).toBe("Deleted slot 1");
  act(() => result.current.showToast("Saved a screenshot"));
  expect(result.current.toast?.text).toBe("Saved a screenshot");
  wait(10_000);
  expect(result.current.toast?.text).toBe("Deleted slot 1");
  act(() => result.current.hideToast());
  expect(result.current.toast).toBeUndefined();
  act(() => result.current.showToast("Saved a screenshot"));
  wait(10_000);
  expect(result.current.toast).toBeUndefined();
});

it("drops the Undo of a slot that was written since, and keeps the Undo of another slot", () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => usePlayerToast("game"));
  act(() => result.current.showToast("Saved to slot 1", vi.fn(), 1));
  // A hotkey save has no Undo.
  act(() => result.current.showToast("Saved to slot 2", undefined, 2));
  wait(10_000);
  expect(result.current.toast?.text).toBe("Saved to slot 1");
  act(() => result.current.showToast("Saved to slot 1", undefined, 1));
  wait(10_000);
  expect(result.current.toast).toBeUndefined();
});

it("does not bring an Undo back when its game is loaded again", () => {
  const { rerender, result } = renderHook(({ game }) => usePlayerToast(game), { initialProps: { game: "first" } });
  act(() => result.current.showToast("Deleted slot 1", vi.fn()));
  rerender({ game: "second" });
  rerender({ game: "first" });
  expect(result.current.toast).toBeUndefined();
});

it("puts a message behind a menu that opens after it, until the menu closes", () => {
  vi.useFakeTimers();
  const { rerender, result } = renderHook(
    ({ isMenuOpen }: { isMenuOpen: boolean }) => {
      const toast = usePlayerToast("game");
      return { ...toast, isBehind: useIsToastBehindMenu(isMenuOpen, toast.toast) };
    },
    { initialProps: { isMenuOpen: false } },
  );
  act(() => result.current.showToast("Saved to slot 1", vi.fn()));
  expect(result.current.isBehind).toBe(false);
  rerender({ isMenuOpen: true });
  expect(result.current.isBehind).toBe(true);
  // A message about a menu action shows in front. The older one then goes back behind.
  act(() => result.current.showToast("Saved a screenshot"));
  expect(result.current.isBehind).toBe(false);
  wait(10_000);
  expect(result.current.toast?.text).toBe("Saved to slot 1");
  expect(result.current.isBehind).toBe(true);
  rerender({ isMenuOpen: false });
  expect(result.current.isBehind).toBe(false);
  // A message without an Undo closes by itself, so the menu MUST NOT hide it.
  act(() => result.current.showToast("Could not sync the save"));
  rerender({ isMenuOpen: true });
  expect(result.current.isBehind).toBe(false);
});

it("closes a message with an Undo from its own button, without undoing", () => {
  const onDone = vi.fn();
  const undo = vi.fn();
  const view = (withUndo?: () => void) => (
    <RomWeaverSettingsProvider settings={{}}>
      <PlayerToastView onDone={onDone} toast={{ game: "game", id: 1, text: "Deleted slot 1", undo: withUndo }} />
    </RomWeaverSettingsProvider>
  );
  const { rerender } = render(view(undo));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(onDone).toHaveBeenCalledOnce();
  expect(undo).not.toHaveBeenCalled();
  rerender(view());
  expect(screen.queryByRole("button")).toBeNull();
});
