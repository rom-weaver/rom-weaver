// A plain loop, because `every` took ten times longer. A running PlayStation 2 game compares its 8 MB card on each save.
const bytesEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
};

export { bytesEqual };
