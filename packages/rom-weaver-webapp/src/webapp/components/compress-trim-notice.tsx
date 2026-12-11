import { isXboxSource } from "../../lib/compression/disc-image-policy.ts";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type TrimToXisoNoticeProps = {
  files: File[];
  /** Engine platform verdict for the staged source, once identification finishes. */
  platform: unknown;
  /**
   * Name of the `.xiso` an entry was opened from. Only a file that opened as XDVDFS has one.
   * A `.xiso` name alone never offers Trim.
   */
  sourceName?: string;
  staging: boolean;
  onUseFilesInTrim?: (files: File[]) => void;
};

/** Compress cannot write an XISO; Trim can rebuild one for an Xbox source. */
const TrimToXisoNotice = ({ files, platform, sourceName, staging, onUseFilesInTrim }: TrimToXisoNoticeProps) => {
  const localizer = useUiLocalizer();
  if (!onUseFilesInTrim || staging || files.length !== 1) return null;
  if (!isXboxSource(typeof platform === "string" ? platform : undefined, sourceName)) return null;
  return (
    <Notice level="info">
      {localizer.message("ui.compress.xisoTrimNotice")}{" "}
      <button className="btn" onClick={() => onUseFilesInTrim(files)} type="button">
        {localizer.message("ui.compress.xisoTrimAction")}
      </button>
    </Notice>
  );
};

export { TrimToXisoNotice };
