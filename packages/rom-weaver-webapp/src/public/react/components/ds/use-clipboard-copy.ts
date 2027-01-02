import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../../../../lib/clipboard.ts";
import { createLogger } from "../../../../lib/logging.ts";

/**
 * Copy-to-clipboard hook with a brief "copied" confirmation. Shared by the
 * checksum rows and the CUE section so the copy behaviour (including the
 * non-secure-context fallback) lives in one place.
 */

const logger = createLogger("clipboard-copy");
const COPIED_RESET_MS = 1100;

/** `source` can be a function, for a text that is costly to build or known only at the press. */
const useClipboardCopy = (source: string | (() => string), resetMs = COPIED_RESET_MS) => {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  const markCopied = () => {
    setCopied(true);
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), resetMs);
  };

  const copy = () => {
    const text = typeof source === "function" ? source() : source;
    if (!text) return;
    copyToClipboard(text).then(markCopied, (error) =>
      logger.trace("Clipboard copy failed", { message: String(error) }),
    );
  };

  return { copied, copy };
};

export { useClipboardCopy };
