// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COUNT_STEP_MS, useCountingPercent } from "../../src/webapp/use-counting-percent.ts";

type Props = { install: string; target: number | null };

const renderCount = (initialProps: Props) =>
  renderHook(({ install, target }: Props) => useCountingPercent(target, install), { initialProps });

/** One step per act, so each step's render can schedule the next one. */
const steps = (count: number) => {
  for (let step = 0; step < count; step += 1) act(() => void vi.advanceTimersByTime(COUNT_STEP_MS));
};

describe("useCountingPercent", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("starts at the first known target and counts up to later ones a point at a time", () => {
    const { result, rerender } = renderCount({ install: "a", target: 37 });
    expect(result.current).toBe(37);
    rerender({ install: "a", target: 41 });
    expect(result.current).toBe(37);
    steps(1);
    expect(result.current).toBe(38);
    steps(3);
    expect(result.current).toBe(41);
    steps(3);
    expect(result.current).toBe(41);
  });

  it("holds while a retried download is behind the shown percent", () => {
    const { result, rerender } = renderCount({ install: "a", target: 90 });
    rerender({ install: "a", target: 86 });
    steps(2);
    expect(result.current).toBe(90);
    rerender({ install: "a", target: 92 });
    steps(2);
    expect(result.current).toBe(92);
  });

  it("starts over for another install, or once there is no percent", () => {
    const { result, rerender } = renderCount({ install: "a", target: 90 });
    rerender({ install: "b", target: 12 });
    expect(result.current).toBe(12);
    rerender({ install: "b", target: null });
    expect(result.current).toBeNull();
    rerender({ install: "b", target: 5 });
    expect(result.current).toBe(5);
  });
});
