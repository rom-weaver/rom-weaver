// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WeaveApplySession } from "../../src/lib/weave/weave-session-model.ts";
import { useWeavePlay, useWeavePlayRun } from "../../src/public/react/use-weave-play.ts";

const session = (entry: { optional: boolean }, extra: Partial<WeaveApplySession> = {}) =>
  ({ entries: [entry], key: "release", romFileName: "game.sfc", ...extra }) as unknown as WeaveApplySession;

type Props = { active?: boolean; hasRom?: boolean; patchCount?: number; session: WeaveApplySession | null };

const renderPlay = (initial: Props) => {
  const run = vi.fn();
  const hook = renderHook(
    ({ active = true, hasRom = true, patchCount = 1, session: current }: Props) => {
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
        { active, busy: false, checksumOverrideChecked: false, ready: hasRom, run },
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
});
