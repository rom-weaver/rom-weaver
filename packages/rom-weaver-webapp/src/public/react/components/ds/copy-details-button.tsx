import { Check, Copy } from "lucide-react";
import { useRef } from "react";
import { formatErrorReport } from "../../../../webapp/log-report.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { useClipboardCopy } from "./use-clipboard-copy.ts";

/** Elements whose text starts and ends its own line. */
const BLOCK_ELEMENTS = "details, div, li, ol, p, ul";

/** The text a notice shows, one line for each break or block, without the labels of its controls. */
const readShownText = (node: Node): string => {
  if (node instanceof Element) {
    if (node.matches("a, button, summary")) return "";
    if (node.matches("br")) return "\n";
  }
  if (!node.hasChildNodes()) return node.textContent ?? "";
  const text = Array.from(node.childNodes, readShownText).join("");
  return node instanceof Element && node.matches(BLOCK_ELEMENTS) ? `\n${text}\n` : text;
};

/**
 * Copies an error with the app, the device and the newest log lines, for a bug report. The error is `text`, or what the
 * button's own notice shows.
 */
const CopyDetailsButton = ({ text }: { text?: string }) => {
  const localizer = useUiLocalizer();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { copied, copy } = useClipboardCopy(() => {
    if (text) return formatErrorReport(text);
    const shown = buttonRef.current?.closest(".notice")?.querySelector(".notice-copy");
    const lines = shown ? readShownText(shown).split("\n") : [];
    return formatErrorReport(
      lines
        .map((line) => line.trim())
        .filter(Boolean)
        .join("\n"),
    );
  });
  const label = localizer.message(copied ? "ui.player.copied" : "ui.common.copyDetails");
  return (
    <button aria-label={label} className="x" onClick={copy} ref={buttonRef} title={label} type="button">
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
};

export { CopyDetailsButton };
