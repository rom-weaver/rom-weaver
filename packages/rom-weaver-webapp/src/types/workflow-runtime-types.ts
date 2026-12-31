import type {
  ArchiveCompressionFormat,
  RomSpecificCompressionFormat,
} from "../lib/compression/container-format-registry.ts";
import type { InputAsset } from "../lib/input/input-assets.ts";
import type { CheatRecord } from "../lib/cheats/model.ts";
import type { RetainedRuntimeOutput, VfsOutputRef } from "../storage/vfs/types.ts";
import type { ROM_WEAVER_COMPRESSION_METADATA } from "../wasm/generated/rom-weaver-format-metadata.ts";
import type { ParsedPatchLike, PatchFileInstance } from "../workers/protocol/patch-engine.ts";
import type { ChecksumVariant, RomTypeTag } from "./checksum.ts";
import type { PatchArchiveReplacement } from "../lib/input/patch-archive-replacement.ts";
import type { LogLevel, LogRecord } from "./logging.ts";
import type { RuntimeTiming } from "./output.ts";
import type { CandidateSelectionRequest } from "./selection.ts";
import type { ApplySettings, CreateSettings } from "./settings.ts";
import type { SourceRef } from "./source.ts";
import type { ChdCompressionCodecs } from "./workflow-compression.ts";

type JsonPrimitive = string | number | boolean | null;
type CompressionProfile = (typeof ROM_WEAVER_COMPRESSION_METADATA)["profiles"][number]["name"];
type ZipCodec = (typeof ROM_WEAVER_COMPRESSION_METADATA)["codecFields"]["zipCodec"]["codecs"][number];
type SevenZipCodec = (typeof ROM_WEAVER_COMPRESSION_METADATA)["codecFields"]["sevenZipCodec"]["codecs"][number];
type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue | undefined }
  | Blob
  | ArrayBufferLike
  | Uint8Array;

type RuntimeCompressionEntryInput = {
  fileName?: string;
  filename?: string;
  name?: string;
  text?: number | string;
  u8array?: Uint8Array;
  arrayBuffer?: ArrayBufferLike | Uint8Array;
  data?: ArrayBufferLike | Uint8Array;
  file?: File;
  filePath?: string;
  lastModified?: number;
  mtime?: number;
  cleanup?: () => Promise<void> | void;
};

type ProgressEvent = {
  stage: "input" | "apply" | "create" | "output";
  label: string;
  message?: string;
  percent?: number | null;
  hasProgress?: boolean;
  indeterminate?: boolean;
  timingText?: string;
  details?: JsonValue;
};

type WorkflowRuntimeHooks = {
  onLog?: (record: Pick<LogRecord, "details" | "level" | "message" | "namespace" | "timestamp">) => void;
  onProgress?: (event: ProgressEvent) => void;
  onCandidatesFound?: (request: CandidateSelectionRequest) => void;
  /** Patch staging preference for a "replace from archive" pick: pre-select the
   * same-named leaf in the selection picker (the user still confirms or changes
   * it). Set by the controller from the source's replacement marker; ignored by
   * every other source. */
  patchLeafPreference?: PatchArchiveReplacement;
  signal?: AbortSignal;
  trace?: {
    operationId?: string | null;
    workflow?: "apply" | "create" | "trim";
    workflowId?: string;
  };
};

type UncompressedOutputRetentionRequest = {
  fileName: string;
  /** SHA-1 of the ROM that the patches were applied to, when it is known. */
  inputSha1?: string;
  output: Pick<VfsOutputRef, "mediaType" | "path" | "size" | "vfs">;
  platform?: string;
  retain: () => Promise<RetainedRuntimeOutput>;
  romType?: RomTypeTag;
  size: number;
};

type UncompressedOutputRetention = (request: UncompressedOutputRetentionRequest) => Promise<void> | void;

type ApplyWorkflowOptions = ApplySettings &
  WorkflowRuntimeHooks & {
    patchTargets?: Array<"auto" | string>;
    retainUncompressedOutput?: UncompressedOutputRetention;
    sidecarPatchOutputLabels?: Record<number, string>;
  };

/** Concrete execution input for a patch. This stays separate from the authored
 * checksum basis and from the transient InputAsset id. */
type PatchInputRef = { rom: true; member?: string } | { patch: string; member?: string };

/** Per-patch options the user can set in the patch "Options" panel, aligned by patch index. */
type PatchApplyUserOptions = {
  /** Stable weave/session identity for this patch slot. */
  id?: string;
  /** Concrete execution input recorded by a weave or session. */
  input?: PatchInputRef;
  /** Cumulative output lane recorded by a weave or session. */
  target?: PatchInputRef;
  /** Expected checks for the concrete input state, forwarded to patch-apply. */
  inputChecks?: string;
  /** Checks a bare file must match to stand in for this patch's member when `inputChecks` is unset (the weave's `rom.checks`). */
  memberChecks?: string;
  /** Expected checks for this patch's output, forwarded to patch-apply. */
  outputChecks?: string;
  /** Which state this patch's embedded input checks describe. */
  basis?: "base" | "previous";
  /** Raw hex checksum to validate the target input before apply (algorithm auto-detected by length). */
  validateInputChecksum?: string;
  /** Raw hex checksum to validate the patched output after apply (algorithm auto-detected by length). */
  validateOutputChecksum?: string;
  /**
   * Per-patch input header override: keep or strip the detected header; undefined selects Auto.
   * Output header handling is controlled separately.
   */
  header?: "keep" | "strip";
  /**
   * N64 byte-order override; undefined lets the engine resolve Auto.
   */
  n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  /** Staged Auto result used for the first patch, whose input variants are already known. */
  resolvedN64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
};

type PatchInput = {
  /** Selected records that Rust resolves as ordered ROM transformations. */
  cheatRecords?: CheatRecord[];
  /** Number of normal patches before each aligned cheat record. */
  cheatPositions?: number[];
  inputs: Array<SourceRef> | SourceRef;
  patches?: Array<SourceRef> | SourceRef;
  patchTargets?: Array<"auto" | string>;
  patchOptions?: PatchApplyUserOptions[];
  /** The weave's `rom.member`, which a bare file serving the root lane already stands in for. */
  rootMember?: string;
  /** Checksums of a lone bare input file for algorithms staging does not compute, hashed on demand. */
  bareFileChecksums?: Record<string, string>;
  /** Shared default sent once to the Rust patch planner. */
  defaultPatchBasis?: "auto" | "base" | "previous";
  preparedInputAssets?: InputAsset[];
  preparedPatchFiles?: PatchFileInstance[];
  parsedPatches?: ParsedPatchLike[];
  selectedInputEntryName?: string;
  selectedPatchEntryNames?: Record<number, string>;
  options?: ApplyWorkflowOptions;
};

type CreateWorkflowOptions = Omit<CreateSettings, "format" | "patch"> &
  WorkflowRuntimeHooks & {
    format?: string;
    patch?: {
      metadata?: Record<string, unknown>;
    };
  };

type CreatePatchInput = {
  original: SourceRef;
  /** Omitted when `codes` supplies the modification instead of a second ROM. */
  modified?: SourceRef;
  /** Cheat codes the engine bakes into the original to synthesize the modified ROM. */
  codes?: string[];
  codeSystem?: string;
  codeKind?: string;
  selectedModifiedEntryName?: string;
  selectedOriginalEntryName?: string;
  /** crc32 of the resolved original source, embedded into the patch output name
   * (`[crc32:<hex>]`) so it round trips back into apply/validate. */
  originalCrc32?: string;
  options?: CreateWorkflowOptions;
};

type TrimWorkflowOptions = CreateWorkflowOptions;

type TrimInput = {
  source: SourceRef;
  /** Restore removed padding instead of removing it. */
  revert?: boolean;
  /** Append a revert footer so a later restore is exact (NDS, GBA, and 3DS trims only). */
  revertMarker?: boolean;
  selectedSourceEntryName?: string;
  options?: TrimWorkflowOptions;
};

type TrimResult = {
  output: PublicOutput;
  sizeSummary?: {
    inputSize?: number;
    outputSize?: number;
    rawSize?: number;
    compressionTimeMs?: number;
    trimTimeMs?: number;
  };
};

type PublicOutput = VfsOutputRef & {
  checksums?: Record<string, string>;
  checksumVariants?: ChecksumVariant[];
  chdCuePath?: string;
  cleanup?: () => Promise<void> | void;
  romType?: RomTypeTag;
  timing?: RuntimeTiming | null;
  /** Disc structure folded into the extract output by Rust `emitted_files` so the host renders a
   * multi-track disc as one card without parsing the sheet: the sheet carries its `cueText`/`gdiText`,
   * and every file in the disc shares a `discGroupId` (tracks also carry their 1-based `trackNumber`). */
  cueText?: string;
  gdiText?: string;
  discGroupId?: string;
  trackNumber?: number;
  /** Path below the extraction root. This preserves nested archive directories while `fileName`
   * remains the leaf basename used by ordinary single-file downloads. */
  relativePath?: string;
};

type CompressionEntryInfo = {
  filename: string;
  fileName?: string;
  name?: string;
  fileType?: string;
  size?: number;
  mtime?: number;
  lastModified?: number;
};

type CompressionEntryInput = RuntimeCompressionEntryInput;

type CompressionWorkflowOptions = {
  threads?: number | string;
  chdSplitBin?: boolean;
  /** Clean the names of the extracted files, and the references to them in cue, gdi and m3u files. */
  cleanNames?: boolean;
  /** Probe only: also report which members a trim would extract (`probe --trim-members`). */
  trimMembers?: boolean;
  /** Probe only. Also read the disc ID that all containers of a disc share (`probe --disc-id`). */
  discId?: boolean;
  romFilter?: boolean;
  patchFilter?: boolean;
  /** Extract the selected archive entries without classifying them as ROMs or patches. */
  directExtract?: boolean;
  /** Extract every entry named in `entries` in one pass, keep nested archives packed, and return each
   * written file with its `relativePath`. The pass can also write companion files, such as a CD's bin
   * for its cue. */
  extractSelected?: boolean;
  /** When false, suppress the host selection prompt for ambiguous containers so a multi-branch
   * archive auto-extracts every branch instead of pausing for input. */
  interactiveSelectionEnabled?: boolean;
  logLevel?: LogLevel;
  extractChecksumAlgorithms?: string[];
  onLog?: (record: Pick<LogRecord, "details" | "level" | "message" | "namespace" | "timestamp">) => void;
  onProgress?: (event: ProgressEvent) => void;
  signal?: AbortSignal;
};

type CompressionProbeInput = {
  source: SourceRef;
  /** Browser companion uploads MUST share a directory with the primary File input. */
  companionFiles?: File[];
  format?: string;
  options?: CompressionWorkflowOptions;
};

/** `verify` checks a CHD in place and writes nothing. A damaged CHD rejects. */
type CompressionVerifyInput = {
  source: SourceRef;
  options?: CompressionWorkflowOptions;
};

type CompressionVerifyResult = {
  /** True only when the header's SHA-1 was compared. A CHD without one is only decoded. */
  sha1Verified: boolean;
  warnings: string[];
};

type CompressionExtractInput = {
  source: SourceRef;
  /** Browser companion uploads MUST share a directory with the primary File input. */
  companionFiles?: File[];
  entries: string[];
  format?: string;
  outputName?: string;
  options?: CompressionWorkflowOptions;
  /** Extract the whole container as a single recursive descent (the Rust core resolves one payload
   * per nested level via the interactive selection callback), ignoring `entries`. Returns the bottom
   * leaf output(s). Used by input discovery to avoid a separate `list` + per-entry extract. */
  descendSinglePayload?: boolean;
  /** Recursively extract every leaf without selection or ROM/patch filtering. */
  extractAll?: boolean;
};

type SevenZipZstdCompressionOptions = CompressionWorkflowOptions & {
  compression?: ArchiveCompressionFormat;
  outputName?: string;
  /** Preserve each entry's relative filename when creating a ZIP. */
  preservePaths?: boolean;
  compressionProfile?: CompressionProfile;
  zipCodec?: ZipCodec;
  zipLevel?: number | string;
  sevenZipCodec?: SevenZipCodec;
  sevenZipLevel?: number | string;
};

type CompressionCreateImageFileInput = {
  source: SourceRef;
  fileName?: string;
};

type CompressionCreateChdOptions = {
  compressionProfile?: CompressionProfile;
  compressionCodecs?: ChdCompressionCodecs | null;
  cueFilePath?: string | null;
  imageFiles?: CompressionCreateImageFileInput[];
  mode?: string | null;
  sourceMode?: string | null;
};

type CompressionCreateRvzOptions = {
  blockSize?: string | number | null;
  codec?: string | null;
  compressionLevel?: string | number | null;
  mode?: string | null;
  sourceFileName?: string | null;
};

type CompressionCreateZ3dsOptions = {
  compressionLevel?: string | number | null;
  metadata?: JsonValue | null;
  sourceFileName?: string | null;
  underlyingMagic?: string | null;
};

type CompressionCreatePbpDiscInput = {
  fileName: string;
  imageFiles: CompressionCreateImageFileInput[];
  sheet: SourceRef;
};

type CompressionCreatePbpOptions = {
  compressionProfile?: CompressionProfile;
  discs?: CompressionCreatePbpDiscInput[];
  imageFiles?: CompressionCreateImageFileInput[];
  sourceFileName?: string | null;
};

type CompressionCreateBlockImageOptions = {
  compressionProfile?: CompressionProfile;
};

type CompressionCreateRomSpecificOptions = {
  chd?: CompressionCreateChdOptions;
  cso?: CompressionCreateBlockImageOptions;
  pbp?: CompressionCreatePbpOptions;
  rvz?: CompressionCreateRvzOptions;
  z3ds?: CompressionCreateZ3dsOptions;
  zso?: CompressionCreateBlockImageOptions;
};

type CompressionCreateInput =
  | {
      entries: CompressionEntryInput[];
      format?: ArchiveCompressionFormat;
      options?: SevenZipZstdCompressionOptions;
    }
  | {
      source: SourceRef;
      fileName: string;
      outputName: string;
      format: RomSpecificCompressionFormat;
      romSpecific?: CompressionCreateRomSpecificOptions;
      options?: CompressionWorkflowOptions;
    };

type CompressionProbeResult = {
  entries: CompressionEntryInfo[];
  /** Console decoded from the container's bytes, when the probe recognises one. */
  platform?: string;
  /** Optical medium ("CD", "DVD", ...) the engine detected from the header bytes, when the file is a disc image. */
  discFormat?: string;
  /** Rom-specific container the engine recommends from the file's header bytes (e.g. `chd` for a CD image). */
  recommendedFormat?: string;
  /** Create mode (`cd`/`dvd`/`hd`/`raw`) native `chd` auto-inference picks for a loose `.bin`/`.iso`. */
  chdCreateMode?: string;
  /** Six-character disc ID read from a GameCube or Wii disc header. */
  gameId?: string;
  /** With `discId`: 40 hex digits. Same for this disc's plain image and compressed containers. */
  discId?: string;
  /** Digests read from a CHD header, without decompressing the payload. */
  chd?: { rawSha1?: string; sha1?: string };
  /** PS1 disc layout and raw stored blocks counted from validated PBP indexes. */
  pbp?: { discCount: number; storedBlockCount: number; hasIndexEndOffsets: boolean };
  /** With `trimMembers`: the members a trim would extract and the GameCube/Wii discs it would skip. */
  trimMembers?: { extract: string[]; gamecubeWiiDiscs: number };
};

type CompressionExtractResult = {
  entries: CompressionEntryInfo[];
  outputs: PublicOutput[];
  output: PublicOutput;
  /** Handler warnings reported while extracting; the outputs were still produced. */
  warnings?: string[];
};

type CompressionCreateResult = {
  output: PublicOutput;
};

type ApplyWorkflowResult = {
  /** Handler warnings reported while applying; the output was still produced. */
  warnings?: string[];
  cheats?: {
    rom: number;
  };
  output: PublicOutput;
  outputs: PublicOutput[];
  sizeSummary?: {
    applyTimeMs?: number;
    compressionTimeMs?: number;
    inputCompressedSize?: number;
    inputDecompressionTimeMs?: number;
    inputSize: number;
    patchCompressedSize?: number;
    patchSize?: number;
    rawSize: number;
    outputSize: number;
  };
  rom: {
    fileName: string;
    size: number;
  };
  inputs: Array<{
    id: string;
    fileName: string;
    kind: string;
    size: number;
    patchable: boolean;
  }>;
  patches: Array<{
    fileName: string;
    format: string;
    targetInputId?: string;
  }>;
};

type CreatePatchResult = {
  output: PublicOutput;
  /** Handler warnings reported while creating; the patch was still produced. */
  warnings?: string[];
  format: string;
  sizeSummary?: {
    compressionTimeMs?: number;
    createTimeMs?: number;
    outputSize?: number;
    rawSize?: number;
  };
};

export type {
  ApplyWorkflowOptions,
  PatchInputRef,
  ApplyWorkflowResult,
  CompressionCreateInput,
  CompressionCreateResult,
  CompressionEntryInput,
  CompressionExtractInput,
  CompressionExtractResult,
  CompressionProbeInput,
  CompressionProbeResult,
  CompressionVerifyInput,
  CompressionVerifyResult,
  CompressionWorkflowOptions,
  CreatePatchInput,
  CreatePatchResult,
  CreateWorkflowOptions,
  JsonValue,
  PatchInput,
  ProgressEvent,
  PublicOutput,
  SevenZipZstdCompressionOptions,
  TrimInput,
  TrimResult,
  TrimWorkflowOptions,
  UncompressedOutputRetention,
  UncompressedOutputRetentionRequest,
};
