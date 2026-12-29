import { useRef } from "react";

/**
 * Once a run starts, the file keeps the name it was produced with. A late identification still
 * refreshes the card. It MUST NOT rename the field away from the Download label.
 */
const useRunIdentifiedTitle = (liveTitle: string | null, isFrozen: boolean) => {
  const frozenTitleRef = useRef<string | null>(null);
  if (!isFrozen) frozenTitleRef.current = liveTitle;
  return isFrozen ? frozenTitleRef.current : liveTitle;
};

export { useRunIdentifiedTitle };
