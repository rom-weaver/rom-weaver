import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { isPatchFileName } from "../../public/react/file-classification.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type ConvertPatchNoticeProps = {
  files: File[];
  onUseFilesInCreate?: (files: File[]) => void;
};

/** Convert can only pack a patch into an archive; Create changes its format, with the original ROM. */
const ConvertPatchNotice = ({ files, onUseFilesInCreate }: ConvertPatchNoticeProps) => {
  const localizer = useUiLocalizer();
  if (!(onUseFilesInCreate && files.some((file) => isPatchFileName(file.name)))) return null;
  return (
    <Notice level="info">
      {localizer.message("ui.convert.patchNotice")}{" "}
      <button className="btn" onClick={() => onUseFilesInCreate(files)} type="button">
        {localizer.message("ui.convert.patchAction")}
      </button>
    </Notice>
  );
};

export { ConvertPatchNotice };
