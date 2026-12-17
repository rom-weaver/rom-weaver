import { useEffect, useState } from "react";
import { getFileInputAcceptAttributes } from "./file-input-accept.ts";

/**
 * The `accept` value for a picker that takes any file: unset, except on mobile
 * Safari, where an unset `accept` opens a Photo Library / Take Photo / Choose
 * Files menu. There it is the file-only list, which still takes any file but
 * opens Files directly. Set after hydration so the first render matches the
 * static HTML.
 */
const useAnyFileAccept = (): string | undefined => {
  const [accept, setAccept] = useState<string>();
  useEffect(() => setAccept(getFileInputAcceptAttributes().anyFile), []);
  return accept;
};

export { useAnyFileAccept };
