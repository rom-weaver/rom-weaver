import { getLiteralFileNameExtension, getOutputExtensions } from "../../lib/output/output-name-validation.ts";
import {
  allowsDefaultCompressionSpecial,
  type getDefaultCompressionMode,
  getDefaultCompressionArchive,
} from "../../public/react/settings-context.tsx";
import type { ValidatedCompressInput } from "../compress-service.ts";
import { percentText } from "../extract-service.ts";
import type { useValidatedInputs } from "../use-validated-inputs.ts";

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

/**
 * The formats the staged files allow, with the chosen one or the preferred default. The preferred format
 * needs the validated files; until they are read, the fallback archive stands.
 */
const resolveOutputFormat = <Format extends string>({
  current,
  formats = current?.formats ?? [],
  getDefaultFormat,
  mode,
  selectedFormat,
}: {
  current: ReturnType<typeof useValidatedInputs<Format>>;
  /** Defaults to the formats of `current`. */
  formats?: Format[];
  getDefaultFormat: (
    input: ValidatedCompressInput,
    options: { allowSpecial: boolean; fallback: "7z" | "zip" },
  ) => Format;
  mode: ReturnType<typeof getDefaultCompressionMode>;
  selectedFormat: string;
}) => {
  const fallback = getFallbackArchiveFormat(mode);
  const defaultFormat = current?.validated
    ? getDefaultFormat(current.validated, { allowSpecial: allowsDefaultCompressionSpecial(mode), fallback })
    : fallback;
  return {
    format: formats.find((value) => value === selectedFormat) || defaultFormat,
    formats,
    source: current?.source ?? null,
  };
};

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

export { getContainerOutputExtensions, getFormActivityState, resolveOutputFormat, toRunProgress };
