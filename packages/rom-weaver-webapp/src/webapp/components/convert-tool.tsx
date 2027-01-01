import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { type ConvertMode, readConvertMode } from "../convert-mode.ts";
import { ConvertForm } from "./convert-form.tsx";
import { SaveConverter } from "./save-converter.tsx";

type ConvertToolProps = {
  /** The converter the page's own URL opens. */
  entry?: ConvertMode;
  onSessionChange?: (active: boolean) => void;
  /** Hands staged patches to Create, which can change their format. */
  onUseFilesInCreate?: (files: File[]) => void;
  /** Hands the staged files to Trim, which can write an XISO. */
  onUseFilesInTrim?: (files: File[]) => void;
  pageDrop?: PageFileDrop | null;
};
/** Files that one converter passed to the other. */
type Handoff = { consumed: boolean; files: File[]; id: number; to: ConvertMode };

const MODES: readonly { labelId: MessageId; mode: ConvertMode }[] = [
  { labelId: "ui.convert.modeFiles", mode: "files" },
  { labelId: "ui.convert.modeSaves", mode: "saves" },
];

/** The Convert page: one converter for ROMs, disc images, and archives, and one for game saves. */
const ConvertTool = ({
  entry = "files",
  onSessionChange,
  onUseFilesInCreate,
  onUseFilesInTrim,
  pageDrop,
}: ConvertToolProps) => {
  const localizer = useUiLocalizer();
  const [mode, setMode] = useState<ConvertMode>(entry);
  // Each converter mounts when first shown, and keeps its files while hidden.
  const [opened, setOpened] = useState<readonly ConvertMode[]>([entry]);
  const [filesActive, setFilesActive] = useState(false);
  const [savesActive, setSavesActive] = useState(false);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const appliedEntryRef = useRef(entry);
  const nextHandoffId = useRef(0);
  /** Set once the visitor picks a converter, so their next files stay in it. */
  const pickedRef = useRef(false);

  const show = useCallback((next: ConvertMode) => {
    setMode(next);
    setOpened((current) => (current.includes(next) ? current : [...current, next]));
  }, []);

  useEffect(() => {
    if (appliedEntryRef.current === entry) return;
    appliedEntryRef.current = entry;
    pickedRef.current = false;
    show(entry);
  }, [entry, show]);

  // A page drop that names its converter shows that one.
  const requestedMode = pageDrop?.convertMode;
  useEffect(() => {
    if (pageDrop?.convertMode) show(pageDrop.convertMode);
  }, [pageDrop, show]);

  useEffect(() => onSessionChange?.(filesActive || savesActive), [filesActive, onSessionChange, savesActive]);

  /** Takes files that only the other converter reads. Reports whether it took them. */
  const handOver = useCallback(
    (files: File[]): boolean => {
      const to = readConvertMode(files);
      if (pickedRef.current || !to || to === mode) return false;
      // Page drops count up from one, so counting down keeps the ids apart.
      setHandoff({ consumed: false, files, id: --nextHandoffId.current, to });
      show(to);
      return true;
    },
    [mode, show],
  );

  const dropFor = (target: ConvertMode): PageFileDrop | null | undefined => {
    if (handoff && !handoff.consumed) {
      if (handoff.to !== target) return null;
      return { files: handoff.files, id: handoff.id, onConsumed: () => setHandoff({ ...handoff, consumed: true }) };
    }
    // The page can still hold the drop that was just handed over.
    if (target !== (requestedMode ?? mode) || pageDrop?.files === handoff?.files) return null;
    return pageDrop;
  };

  return (
    <section className="panel convert-tool">
      <fieldset className="seg seg-fit save-editor-source-tabs">
        <legend className="sr-only">{localizer.message("ui.convert.modeLabel")}</legend>
        {MODES.map((option) => (
          <button
            aria-pressed={mode === option.mode}
            className="seg-btn"
            key={option.mode}
            onClick={() => {
              pickedRef.current = true;
              show(option.mode);
            }}
            type="button"
          >
            {localizer.message(option.labelId)}
          </button>
        ))}
      </fieldset>
      {opened.includes("files") ? (
        <ConvertForm
          hidden={mode !== "files"}
          onHandOver={handOver}
          onSessionChange={setFilesActive}
          onUseFilesInCreate={onUseFilesInCreate}
          onUseFilesInTrim={onUseFilesInTrim}
          pageDrop={dropFor("files")}
        />
      ) : null}
      {opened.includes("saves") ? (
        <SaveConverter
          hidden={mode !== "saves"}
          onHandOver={handOver}
          onSessionChange={setSavesActive}
          pageDrop={dropFor("saves")}
        />
      ) : null}
    </section>
  );
};

export { ConvertTool, type ConvertToolProps };
