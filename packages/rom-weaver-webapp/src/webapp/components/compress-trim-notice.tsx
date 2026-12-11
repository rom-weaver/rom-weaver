import { isXboxSource } from "../../lib/compression/disc-image-policy.ts";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type TrimToXisoNoticeProps = {
  files: File[];
  /** Engine platform verdict for the staged source, when identification has landed. */
  platform: unknown;
  /**
   * Name of the `.xiso` an entry was opened from. Only a file that opened as XDVDFS has one, so a
   * `.xiso` name alone never offers Trim.
   */
  sourceName?: string;
  staging: boolean;
  onUseFilesInTrim?: (files: File[]) => void;
};

/** Compress cannot write an XISO but Trim rebuilds one, so an Xbox source offers the hand-off. */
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
