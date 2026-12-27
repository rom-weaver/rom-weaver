import { useRef } from "react";

/**
 * Once a run started the file keeps the name it was produced with; a late identification still
 * refreshes the card but must not rename the field away from the Download label.
 */
const useRunIdentifiedTitle = (liveTitle: string | null, isFrozen: boolean) => {
  const frozenTitleRef = useRef<string | null>(null);
  if (!isFrozen) frozenTitleRef.current = liveTitle;
  return isFrozen ? frozenTitleRef.current : liveTitle;
};

export { useRunIdentifiedTitle };
