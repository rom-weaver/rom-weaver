// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { usePlayerToast } from "../../../src/public/react/emulator-player-toast.tsx";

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
