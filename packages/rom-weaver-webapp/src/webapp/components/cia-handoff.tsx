import { useState } from "react";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

/** Holds a CIA package, which is a ROM rather than an archive, until Convert takes it. */
const useCiaHandoff = (onUseFilesInConvert?: (files: File[]) => void) => {
  const localizer = useUiLocalizer();
  const [file, setFile] = useState<File | null>(null);
  const message = file ? localizer.message("ui.extract.ciaUseConvert", { name: file.name }) : "";
  const openInConvert = () => {
    if (!file) return;
    setFile(null);
    onUseFilesInConvert?.([file]);
  };
  return { file, message, openInConvert: onUseFilesInConvert ? openInConvert : undefined, setFile };
};

const CiaNotice = ({ handoff }: { handoff: ReturnType<typeof useCiaHandoff> }) => {
  const localizer = useUiLocalizer();
  if (!handoff.file) return null;
  return (
    <Notice level="info" onDismiss={() => handoff.setFile(null)}>
      {handoff.message}{" "}
      {handoff.openInConvert ? (
        <button className="btn" onClick={handoff.openInConvert} type="button">
          {localizer.message("ui.extract.openInConvert")}
        </button>
      ) : null}
    </Notice>
  );
};

export { CiaNotice, useCiaHandoff };
