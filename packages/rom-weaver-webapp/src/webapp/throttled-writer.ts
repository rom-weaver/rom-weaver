/** Writes a value at once, then at most once per interval, always ending on the latest one. */
const createThrottledWriter = <T>(write: (value: T) => void, intervalMs: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: { value: T } | null = null;
  const flush = () => {
    if (!waiting) return;
    const { value } = waiting;
    waiting = null;
    write(value);
  };
  const startInterval = () => {
    timer = setTimeout(() => {
      timer = undefined;
      if (!waiting) return;
      flush();
      startInterval();
    }, intervalMs);
  };
  const push = (value: T) => {
    if (timer !== undefined) {
      waiting = { value };
      return;
    }
    write(value);
    startInterval();
  };
  /** Drops the waiting value, for when newer data replaced it elsewhere. */
  const cancel = () => {
    waiting = null;
  };
  return { cancel, flush, push };
};

export { createThrottledWriter };
