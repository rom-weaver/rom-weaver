import { useEffect, useState } from "react";
import { getFileInputAcceptAttributes } from "./file-input-accept.ts";

/**
 * The `accept` value for a picker that takes any file. Unset except on mobile
 * Safari, where an unset `accept` opens a photo menu. There it is a list that
 * takes any file and opens Files. Set after hydration so the first render matches the
 * static HTML.
 */
const useAnyFileAccept = (): string | undefined => {
  const [accept, setAccept] = useState<string>();
  useEffect(() => setAccept(getFileInputAcceptAttributes().anyFile), []);
  return accept;
};

export { useAnyFileAccept };
