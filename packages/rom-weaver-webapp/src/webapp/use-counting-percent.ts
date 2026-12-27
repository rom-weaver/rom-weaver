import { useEffect, useState } from "react";

/** Delay between two one-point steps: fast enough that a large arrival catches up within seconds. */
const COUNT_STEP_MS = 50;

type Count = { install: string; percent: number | null };

/**
 * `target` shown as a number that counts up one point at a time and does not fall.
 * A failed or retried download drops the bytes it had received, so the shown number holds until
 * the target passes it again. A new `install` key, or a null target, starts over at the target.
 */
const useCountingPercent = (target: number | null, install: string): number | null => {
  const [count, setCount] = useState<Count>({ install, percent: target });
  const isNewCount = target === null || count.percent === null || count.install !== install;
  // Setting state during render restarts the count before anything paints the old number.
  if (isNewCount && (count.percent !== target || count.install !== install)) setCount({ install, percent: target });
  const percent = isNewCount ? target : count.percent;
  const isBehind = percent !== null && target !== null && percent < target;
  useEffect(() => {
    if (!isBehind || percent === null) return undefined;
    const timer = setTimeout(() => setCount({ install, percent: percent + 1 }), COUNT_STEP_MS);
    return () => clearTimeout(timer);
  }, [install, isBehind, percent]);
  return percent;
};

export { COUNT_STEP_MS, useCountingPercent };
