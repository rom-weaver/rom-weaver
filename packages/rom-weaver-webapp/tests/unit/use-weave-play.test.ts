// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WeaveApplySession } from "../../src/lib/weave/weave-session-model.ts";
import type { PatcherUiController } from "../../src/public/react/patcher-form.ts";
import { useWeavePlay, useWeavePlayBench, useWeavePlayRun } from "../../src/public/react/use-weave-play.ts";

const session = (entry: { optional: boolean }, extra: Partial<WeaveApplySession> = {}) =>
  ({ entries: [entry], key: "release", romFileName: "game.sfc", ...extra }) as unknown as WeaveApplySession;

type Props = {
  active?: boolean;
  busy?: boolean;
  checksumOverrideChecked?: boolean;
  hasRom?: boolean;
  patchCount?: number;
  session: WeaveApplySession | null;
};

const renderPlay = (initial: Props) => {
  const run = vi.fn();
  const hook = renderHook(
    ({
      active = true,
      busy = false,
      checksumOverrideChecked = false,
      hasRom = true,
      patchCount = 1,
      session: current,
    }: Props) => {
      const play = useWeavePlay();
      const status = useWeavePlayRun(
        play,
        {
          chainStatus: current ? "full" : null,
          defaultsPending: false,
          dropFailed: false,
          hasRom,
          patchCount,
          session: current,
          unsupported: false,
        },
        { active, busy, checksumOverrideChecked, ready: hasRom, run },
      );
      return { play, status };
    },
    { initialProps: initial },
  );
  return { ...hook, run };
};

describe("useWeavePlay", () => {
  it("runs Apply once for a staged weave that was asked to play", () => {
    const current = session({ optional: false });
    const { result, rerender, run } = renderPlay({ session: current });
    expect(run).not.toHaveBeenCalled();
    act(() => result.current.play.request());
    rerender({ session: current });
    expect(run).toHaveBeenCalledTimes(1);
    expect(result.current.play.playRequestRef.current).not.toBeNull();
  });

  it("leaves a weave with optional patches for the visitor to run", () => {
    const { result, run } = renderPlay({ session: session({ optional: true }) });
    act(() => result.current.play.request());
    expect(result.current.status).toBe("choose");
    expect(run).not.toHaveBeenCalled();
    // Their own run still opens the Emulator.
    expect(result.current.play.playRequestRef.current).not.toBeNull();
  });

  it("waits for the ROM of a weave that ships none, then runs", () => {
    const current = session({ optional: false }, { romFileName: undefined });
    const { result, rerender, run } = renderPlay({ hasRom: false, session: current });
    act(() => result.current.play.request());
    expect(result.current.status).toBe("rom");
    rerender({ hasRom: true, session: current });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("forgets the request once the visitor leaves Apply", () => {
    const current = session({ optional: true });
    const { result, rerender } = renderPlay({ session: current });
    act(() => result.current.play.request());
    rerender({ active: false, session: current });
    expect(result.current.status).toBeNull();
    expect(result.current.play.playRequestRef.current).toBeNull();
  });

  it("downloads nothing for the run it started, and keeps the setting for the visitor's retry", () => {
    const current = session({ optional: false });
    const { result, rerender } = renderPlay({ session: current });
    act(() => result.current.play.request());
    rerender({ busy: true, session: current });
    expect(result.current.play.playRequestRef.current?.keepDownload).toBe(false);
    // That run failed, so the next one is the visitor's own click.
    rerender({ session: current });
    expect(result.current.play.playRequestRef.current?.keepDownload).toBe(true);
  });

  it("keeps the download setting when the visitor has to start the run", () => {
    const current = session({ optional: false });
    const { result, rerender, run } = renderPlay({ checksumOverrideChecked: true, session: current });
    act(() => result.current.play.request());
    rerender({ checksumOverrideChecked: true, session: current });
    expect(run).not.toHaveBeenCalled();
    expect(result.current.play.playRequestRef.current?.keepDownload).toBe(true);
  });

  it("marks a run the visitor left, until that run ends", () => {
    const current = session({ optional: false });
    const { result, rerender } = renderPlay({ session: current });
    act(() => result.current.play.request());
    rerender({ busy: true, session: current });
    rerender({ active: false, busy: true, session: current });
    expect(result.current.play.playRequestRef.current?.abandoned).toBe(true);
    rerender({ active: false, session: current });
    rerender({ session: current });
    expect(result.current.play.playRequestRef.current).toBeNull();
  });
});

describe("useWeavePlayBench", () => {
  it("drops the requested play once another page is shown", () => {
    const uiState = { checksumOverride: { checked: false }, romInputs: [] };
    const uiController = {
      getState: () => uiState,
      subscribe: () => () => undefined,
    } as unknown as PatcherUiController;
    const { result, rerender } = renderHook(
      ({ onScreen }: { onScreen: boolean }) => {
        const play = useWeavePlay();
        const bench = useWeavePlayBench(play, {
          active: true,
          busy: false,
          chainStatus: null,
          defaultsPending: false,
          dropFailed: false,
          onScreen,
          patchCount: 0,
          ready: false,
          run: vi.fn(),
          session: null,
          uiController,
        });
        return { bench, play };
      },
      { initialProps: { onScreen: true } },
    );
    act(() => {
      result.current.bench.accept([], true);
    });
    expect(result.current.bench.status).toBe("waiting");
    rerender({ onScreen: false });
    expect(result.current.bench.status).toBeNull();
  });
});
