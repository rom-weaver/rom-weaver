/** Whether two key lists hold the same keys in the same order. */
const isSameKeyList = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((key, index) => key === right[index]);

export { isSameKeyList };
