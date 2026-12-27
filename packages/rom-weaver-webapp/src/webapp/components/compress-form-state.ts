import { getLiteralFileNameExtension, getOutputExtensions } from "../../lib/output/output-name-validation.ts";
import { type getDefaultCompressionMode, getDefaultCompressionArchive } from "../../public/react/settings-context.tsx";
import { percentText } from "../extract-service.ts";

/** The workbench state of a form that stages files and writes one output. */
const getFormActivityState = ({
  busy,
  failed,
  hasFiles,
  hasOutput,
  staging,
}: {
  busy: boolean;
  failed: boolean;
  hasFiles: boolean;
  hasOutput: boolean;
  staging: boolean;
}): "running" | "staging" | "failed" | "done" | "ready" | "idle" => {
  if (busy) return "running";
  if (staging) return "staging";
  if (failed) return "failed";
  if (hasOutput) return "done";
  return hasFiles ? "ready" : "idle";
};

const getFallbackArchiveFormat = (mode: ReturnType<typeof getDefaultCompressionMode>): "7z" | "zip" =>
  getDefaultCompressionArchive(mode) === "7z" ? "7z" : "zip";

/** The output saves the container itself, so its extension leads the typed-name warning. */
const getContainerOutputExtensions = (files: File[], format: string) => [
  ...getOutputExtensions([], format, { inputFileName: files[0]?.name }),
  ...files.map((file) => getLiteralFileNameExtension(file.name)),
];

/** The run button's progress props. `fallbackLabel` stands until the run reports a stage of its own. */
const toRunProgress = (
  progress: { label: string; percent: number | null } | null,
  fallbackLabel: string,
  onCancel: () => void,
) => {
  const percent = progress?.percent ?? null;
  return { label: progress?.label || fallbackLabel, onCancel, percent, value: percentText(percent) };
};

export { getContainerOutputExtensions, getFallbackArchiveFormat, getFormActivityState, toRunProgress };
