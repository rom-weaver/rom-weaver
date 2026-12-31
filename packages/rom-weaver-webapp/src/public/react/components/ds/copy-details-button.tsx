import { Check, Copy } from "lucide-react";
import { useRef } from "react";
import { formatErrorReport } from "../../../../webapp/log-report.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { useClipboardCopy } from "./use-clipboard-copy.ts";

/** Copies the error that its notice shows, with the app, the device and the newest log lines, for a bug report. */
const CopyDetailsButton = () => {
  const localizer = useUiLocalizer();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { copied, copy } = useClipboardCopy(() => {
    const shown = buttonRef.current?.closest(".notice")?.querySelector(".notice-copy");
    return formatErrorReport(shown?.textContent ?? "");
  });
  const label = localizer.message(copied ? "ui.player.copied" : "ui.common.copyDetails");
  return (
    <button aria-label={label} className="x" onClick={copy} ref={buttonRef} title={label} type="button">
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
};

export { CopyDetailsButton };
