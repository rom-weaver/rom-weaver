import {
  CREATE_ARCHIVE_COMPRESSION_FORMATS,
  CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
  getCompressionFormatRegistration,
} from "../../lib/compression/container-format-registry.ts";
import {
  createOutputSizeSummary,
  type OutputSizeSummaryViewModel,
  type ProgressViewModel,
} from "../../presentation/workflow-presentation.ts";
import type { CompressPanelModel } from "./compress-options.ts";
import type { InputProgressState } from "./patcher-ui-state.ts";

type OutputOption = {
  value: string;
  label: string;
};

type PatchTargetOption = {
  value: string;
  label: string;
};

type OutputApplyButtonState = {
  label: string;
  title: string;
  disabled: boolean;
  /** Validation blocks Apply: shown aria-disabled with a reason, cleared by the "Apply anyway" override. */
  blocked: boolean;
  blockedByDamagedPatch: boolean;
  blockedByDcpPatch: boolean;
  loading: boolean;
  progress: ProgressViewModel | null;
};

type PatcherOutputState = {
  displayFileName: string;
  /** Identified-title naming toggle, or null when the ROM has no single confident title. */
  identifiedName?: { name: string; on: boolean } | null;
  resolvedOutputName: string;
  compressionFormat: string;
  formatPending: boolean;
  applyTiming: string;
  compressTiming: string;
  /** Combined wall time for every completed action (apply + compress). */
  totalTiming: string;
  downloadSummary: {
    format?: string;
    /** Input/source size - the "from" half of the from → to readout. */
    fromSize?: string;
    size?: string;
    ratio?: string;
  } | null;
  /** Editable compress panel (codec/level/codec-lists) for the selected format, or null when uncompressed. */
  compress?: CompressPanelModel | null;
  pendingDownloadFileName: string | null;
  /** The pending output was already saved once, so its button offers to download it again. */
  pendingDownloadSaved?: boolean;
  sizeSummary: OutputSizeSummaryViewModel;
  disabled: boolean;
  applyButton: OutputApplyButtonState;
  options: OutputOption[];
  /** ROM copier-header handling on the patched output (output card "ROM header" select). */
  outputHeader?: "auto" | "keep" | "strip";
  /** The "Split BIN by track" switch for a disc output. */
  outputSplitBin?: boolean;
};

type ArchivePathEntry = {
  fileName: string;
  sourceSize?: number;
  outputSize?: number;
  decompressionTimeMs?: number;
};

type PatchStackItemState = {
  key?: string;
  index: number;
  fileName: string;
  fileSize?: number;
  decompressionTimeMs?: number;
  archiveFileName: string;
  archivePathEntries?: ArchivePathEntry[];
  detailText?: string;
  progress?: InputProgressState;
  checksumTiming?: string;
  validationState: string;
  /** The preflight has a source CRC32 to compare; otherwise a passing check only means it applied. */
  checksumCompared?: boolean;
  /** The parsed patch declares no checksum. */
  noChecksum?: boolean;
  /** This patch's slice of the chain verification plan (drives the chain chip; indices are
   * 0-based positions in the ENABLED chain, mapped to display numbers by the view). */
  chainVerdict?: {
    direction?: "forward" | "reverse";
    basis: "base" | "previous";
    basisSource: "declared" | "inferred_base" | "inferred_chain" | "default";
    matched: { kind: "base"; variant: string } | { kind: "patch_output"; index: number } | { kind: "none" };
    expectedPredecessor?: number;
  };
  /** Source-checksum preflight verdict ("valid"/"invalid"/"pending"/"unknown"); drives ROM verification color. */
  sourceChecksumState: string;
  /** Titles identified from this patch's source requirements. */
  sourceTitles?: string[];
  validationLabel: string;
  validationValues: string[];
  validationMessage: string;
  validationUnreadable: boolean;
  /** Stable engine code of a failed verdict (see `ROM_WEAVER_ERROR_CODES`). */
  validationErrorCode?: string;
  /** A Dreamcast `.dcp`: the card hides the track, header, byte-order, basis, and checks controls. */
  dcp?: boolean;
  validationActualValue: string;
  targetDisabled?: boolean;
  targetOptions?: PatchTargetOption[];
  targetValue?: string;
  /** Detected patch format (e.g. "PPF", "IPS"); drives format-specific options. */
  format?: string;
  /** Whether the header choice should be shown (the target ROM has a strippable header). */
  showHeaderOption?: boolean;
  /** Current header pin; `undefined` means Auto (the checksum-driven decision). */
  headerChoice?: "keep" | "strip";
  /** Detected copier-header size in bytes, for the header option label. */
  headerStrippedBytes?: number;
  /** What Auto resolves to when it decided (checksum-proven), for the Auto label. */
  headerAutoMode?: "keep" | "strip";
  /** Whether the checksum preflight proved the Auto mode (vs the ambiguous keep default). */
  headerAutoDecided?: boolean;
  /** Whether the target is an N64 ROM with detectable byte order. */
  showN64ByteOrderOption?: boolean;
  /** Current N64 byte-order pin; `undefined` means Auto. */
  n64ByteOrderChoice?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  n64AutoMode?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  n64AutoDecided?: boolean;
  n64SourceOrder?: "big-endian" | "little-endian" | "byte-swapped";
  /** User-pasted checksum (raw hex) used to validate the target input before apply. */
  validateInputChecksum?: string;
  /** User-pasted checksum (raw hex) used to validate the patched output after apply. */
  validateOutputChecksum?: string;
  /** Disables the Options inputs while the patch stack is busy/staging. */
  optionsDisabled?: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canRemove: boolean;
};

type PatchStackState = {
  items: PatchStackItemState[];
};

const DEFAULT_OUTPUT_OPTIONS: OutputOption[] = [
  ...CREATE_ARCHIVE_COMPRESSION_FORMATS,
  ...CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
  "none",
].map((format) => ({
  label: getCompressionFormatRegistration(format)?.label || format,
  value: format,
}));

const cloneOutputOptions = (options: OutputOption[]) => options.map((option) => ({ ...option }));

const createEmptyPatcherOutputState = ({
  applyButtonLabel = "Apply & Download",
  options = DEFAULT_OUTPUT_OPTIONS,
}: {
  applyButtonLabel?: string;
  options?: OutputOption[];
} = {}): PatcherOutputState => ({
  applyButton: {
    blocked: false,
    blockedByDamagedPatch: false,
    blockedByDcpPatch: false,
    disabled: true,
    label: applyButtonLabel,
    loading: false,
    progress: null,
    title: "",
  },
  applyTiming: "",
  compressionFormat: "zip",
  formatPending: false,
  compressTiming: "",
  disabled: true,
  displayFileName: "",
  downloadSummary: null,
  options: cloneOutputOptions(options),
  pendingDownloadFileName: null,
  resolvedOutputName: "",
  sizeSummary: createOutputSizeSummary(),
  totalTiming: "",
});

export type { PatcherOutputState, PatchStackItemState, PatchStackState };
/** "from → to" when both sizes are known and differ, else the output size. The ratio trails in parentheses when present. */
const formatDownloadSizeText = (summary: PatcherOutputState["downloadSummary"]): string | undefined => {
  const transition =
    summary?.fromSize && summary.size && summary.fromSize !== summary.size
      ? `${summary.fromSize} → ${summary.size}`
      : summary?.size;
  if (!transition) return undefined;
  return summary?.ratio ? `${transition} (${summary.ratio})` : transition;
};

export { createEmptyPatcherOutputState, createOutputSizeSummary, formatDownloadSizeText };
