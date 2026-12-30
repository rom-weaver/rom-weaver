import { Gamepad, Save, Stamp } from "lucide-react";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { Notice } from "./components/ds/feedback.tsx";
import type { FitText } from "./components/ds/fit-label.tsx";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { ResultButton } from "./components/ds/result-actions.tsx";
import { isUsableDropFile } from "./drop-destination.ts";
import { SendFilesContext, type SendTarget } from "./send-files-context.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/** The other tool gets a copy in memory, so a very large output is left to the ordinary download. */
const MAX_SENT_BYTES = 64 * 1024 * 1024;

type SendableOutput = { fileName: string; getBlob?: () => Promise<Blob>; size?: number };
type Sendable = File | PublicOutput | SendableOutput;

const nameOf = (item: Sendable) => (item instanceof File ? item.name : item.fileName);

const canSend = (view: SendTarget, item: Sendable, romName = nameOf(item)) =>
  isUsableDropFile(view, nameOf(item)) &&
  (view !== "test" || !!getEmulatorJsCore(undefined, romName)) &&
  (item instanceof File || "getBlob" in item || "path" in item);

const readOutput = async (item: PublicOutput | SendableOutput): Promise<Blob> => {
  if ("getBlob" in item && item.getBlob) return item.getBlob();
  if (!("path" in item)) throw new Error(`No data is available for ${item.fileName}`);
  // Loaded on use, as the forms that make these outputs have it already.
  const { getIngestOutputBlob } = await import("../../platform/browser/browser-api.ts");
  return getIngestOutputBlob(item);
};

/** Copies an output, because its form frees it as soon as an input or option changes. */
const toFile = async (item: Sendable): Promise<File> =>
  item instanceof File ? item : new File([await (await readOutput(item)).arrayBuffer()], item.fileName);

const TARGETS: Record<SendTarget, { icon: ReactNode; note: MessageId; shortNote: MessageId }> = {
  patcher: { icon: <Stamp aria-hidden="true" />, note: "ui.result.opensApply", shortNote: "ui.result.inApply" },
  "save-editor": {
    icon: <Save aria-hidden="true" />,
    note: "ui.result.opensSaveEditor",
    shortNote: "ui.result.inSaveEditor",
  },
  test: { icon: <Gamepad aria-hidden="true" />, note: "ui.result.opensEmulator", shortNote: "ui.result.inEmulator" },
};

type SendFilesButtonProps = {
  disabled?: boolean;
  /** The result. Empty entries stand for a result that does not exist yet. */
  files: readonly (Sendable | null | undefined)[];
  label: FitText;
  /** Replaces the note that names the other tool. */
  note?: FitText;
  /** Shows only while Apply holds no files. */
  needsFreeApply?: boolean;
  /** Names the ROM inside a compressed output, which tells whether the emulator can play it. */
  romName?: string;
  view: SendTarget;
};

/** Opens a result in another tool. It shows only when that tool takes the files. */
const SendFilesButton = ({ disabled, files, label, needsFreeApply, note, romName, view }: SendFilesButtonProps) => {
  const localizer = useUiLocalizer();
  const shell = useContext(SendFilesContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const usable = files.filter((item): item is Sendable => !!item && canSend(view, item, romName));
  const key = usable.map((item) => `${nameOf(item)}:${item.size}`).join("\n");
  const currentKey = useRef<string | null>(key);
  useEffect(() => {
    currentKey.current = key;
    setError("");
    return () => {
      currentKey.current = null;
    };
  }, [key]);
  const copiedBytes = usable.reduce((sum, item) => sum + (item instanceof File ? 0 : (item.size ?? 0)), 0);
  if (!(shell && usable.length) || copiedBytes > MAX_SENT_BYTES || (needsFreeApply && !shell.applyIsFree)) return null;
  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const sent = await Promise.all(usable.map(toFile));
      // The result changed while it was copied, so these files are no longer on screen.
      if (currentKey.current === key) shell.send(view, sent);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const target = TARGETS[view];
  return (
    <>
      <ResultButton
        busy={busy}
        className="go"
        disabled={disabled}
        icon={target.icon}
        label={label}
        note={note ?? { full: localizer.message(target.note), short: localizer.message(target.shortNote) }}
        onClick={() => void send()}
      />
      {error ? <Notice level="error">{error}</Notice> : null}
    </>
  );
};

/** "Use this ROM in Apply", for every tool that ends with ROMs. */
const UseInApplyButton = ({ disabled, files, note }: Pick<SendFilesButtonProps, "disabled" | "files" | "note">) => {
  const localizer = useUiLocalizer();
  const several = files.filter((item) => !!item && canSend("patcher", item)).length > 1;
  return (
    <SendFilesButton
      disabled={disabled}
      files={files}
      label={{
        full: localizer.message(several ? "ui.result.useFilesInApply" : "ui.related.useRomInApply"),
        short: localizer.message("ui.result.useInApply"),
      }}
      note={note ?? { full: localizer.message(several ? "ui.result.keepsFiles" : "ui.result.keepsFile") }}
      view="patcher"
    />
  );
};

export { SendFilesButton, UseInApplyButton };
