import type {
  CompressionLevelProfile,
  JsonValue,
  OperationFamily,
  OperationStatus,
  RomWeaverCommand,
  RomWeaverErrorKind,
  RomWeaverRunJsonEvent,
  RomWeaverRunOutputOptions,
  RomWeaverRunRequest,
  LogLevel,
  ThreadBudget,
  ThreadExecution,
  ThreadMode,
} from "./generated/rom-weaver-rust-types.d.ts";

export type RomWeaverDefaultThreads = number | string | false | null | undefined;
export type RomWeaverEnv = Record<string, string>;
export type {
  ChecksumCommand,
  Commands,
  CompressCommand,
  CompressionLevelProfile,
  ExtractCommand,
  ExtractedFileEntry,
  ExtractStepDetails,
  LogLevel,
  OutputEnforceableEntry,
  PatchApplyCommand,
  PatchBasisMode,
  PatchCommands,
  PatchCreateCommand,
  PatchInputBasis,
  PatchInputMatch,
  PatchInputVerdict,
  PatchPlanVerdict,
  PatchValidateCommand,
  PatchValidationPlan,
  PpfUndoCommand,
  ProbeCommand,
  RomWeaverCommand,
  RomWeaverProgressEvent,
  RomWeaverRunInput,
  RomWeaverRunJsonEvent,
  RomWeaverRunOutputOptions,
  RomWeaverRunRequest,
  ThreadBudget,
  ToolsCommands,
  TrimCommand,
} from "./generated/rom-weaver-rust-types.d.ts";

export type RomWeaverCompressionLevelProfile = CompressionLevelProfile;
export type RomWeaverThreadBudget = ThreadBudget;
export type RomWeaverRunOutput = RomWeaverRunOutputOptions;

export interface RomWeaverRunResult {
  command: RomWeaverCommand;
  request: RomWeaverRunRequest;
  exitCode: number;
  stdout: string;
  stderr: string;
  ok: boolean;
  error?: unknown;
  /** Scratch cleanup failed; the page MUST retain the run ID for Reset to retry. */
  scratchCleanupFailed?: boolean;
}

export interface RomWeaverRunOptions {
  /**
   * Process environment variables forwarded to the wasm runtime.
   * Browser runners may set safety defaults.
   */
  env?: RomWeaverEnv;
  /** Emit JSON progress events to stdout. runJson sets this automatically. */
  json?: boolean;
  /** Override progress event emission. Defaults to JSON mode or terminal stdout. */
  progress?: boolean;
  /** Set the Rust log level. */
  log_level?: LogLevel;
  /** Emit trace events from dependencies such as nod. */
  dep_trace?: boolean;
  /** Enable interactive selection if a command can ask for one. */
  interactiveSelectionEnabled?: boolean;
  /** Rust-wire spelling for interactiveSelectionEnabled. */
  interactive_selection_enabled?: boolean;
}

export interface RomWeaverProbeContainerDetails {
  entry_count: number | null;
  entries?: string[];
  recommended_compress_format?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface RomWeaverProbePatchDetails {
  format: string | null;
  minimum_source_size: number | null;
  source_size: number | null;
  target_size: number | null;
  source_crc32: number | null;
  target_crc32: number | null;
  patch_crc32: number | null;
  record_count: number | null;
  source_window_count: number | null;
  target_window_count: number | null;
  window_checksum_count: number | null;
  [key: string]: unknown;
}

export interface RomWeaverProgressDetails {
  container?: RomWeaverProbeContainerDetails;
  patch?: RomWeaverProbePatchDetails;
  [key: string]: unknown;
}

export type RomWeaverJsonValue = JsonValue;
export type RomWeaverOperationFamily = OperationFamily;
export type RomWeaverOperationStatus = OperationStatus;
export type RomWeaverThreadMode = ThreadMode;
export type RomWeaverThreadExecution = ThreadExecution;

export interface ParseJsonLinesOptions<TEvent = RomWeaverRunJsonEvent> {
  onEvent?: (event: TEvent) => void;
  onNonJsonLine?: (line: string) => void;
}

export interface ParseJsonLinesResult<TEvent = RomWeaverRunJsonEvent> {
  events: TEvent[];
  nonJsonLines: string[];
}

export interface ParseTraceJsonLinesOptions<TTraceEvent = unknown> {
  onTraceEvent?: (event: TTraceEvent) => void;
  onTraceNonJsonLine?: (line: string) => void;
}

export interface ParseTraceJsonLinesResult<TTraceEvent = unknown> {
  traceEvents: TTraceEvent[];
  traceNonJsonLines: string[];
}

export interface RomWeaverRunJsonOptions<
  TEvent = RomWeaverRunJsonEvent,
  TTraceEvent = unknown,
> extends RomWeaverRunOptions {
  onEvent?: (event: TEvent) => void;
  onNonJsonLine?: (line: string) => void;
  onTraceEvent?: (event: TTraceEvent) => void;
  onTraceNonJsonLine?: (line: string) => void;
}

export interface RomWeaverRunJsonResult<
  TEvent = RomWeaverRunJsonEvent,
  TTraceEvent = unknown,
> extends RomWeaverRunResult {
  events: TEvent[];
  nonJsonLines: string[];
  traceEvents: TTraceEvent[];
  traceNonJsonLines: string[];
}

export interface FileSystemDirectoryHandleLike {
  kind: string;
  entries: () => AsyncIterable<[string, unknown]>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<unknown>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<unknown>;
  removeEntry?: (name: string, options?: { recursive?: boolean }) => Promise<void>;
}

export type RomWeaverBrowserSyncAccessMode = "read-only" | "readwrite" | "readwrite-unsafe";

export interface RomWeaverBrowserVirtualFile {
  path: string;
  proxy?: {
    id: string;
    maxChunkSize?: number;
    size: number;
    slots: Array<{
      controlBuffer: SharedArrayBuffer;
      dataBuffer: SharedArrayBuffer;
    }>;
  };
  source?: Blob | Uint8Array | ArrayBuffer;
  file?: Blob;
  blob?: Blob;
  bytes?: Uint8Array | ArrayBuffer;
  data?: Uint8Array | ArrayBuffer;
}

export interface RomWeaverBrowserOpfsOptions {
  module?: WebAssembly.Module;
  /** URL for the wasm artifact. Defaults to the package artifact URL. */
  wasmUrl?: string;
  threadWorkerUrl?: string | URL;
  /** Override the OPFS proxy worker URL. Defaults to the worker URL emitted by Vite. */
  opfsProxyWorkerUrl?: string | URL;
  sharedMemoryInitialPages?: number;
  /** Shared-memory ceiling in 64 KiB pages; allocation failures try lower fallback limits. */
  sharedMemoryMaximumPages?: number;
  opfsHandle?: FileSystemDirectoryHandleLike;
  /** Guest path for the work mount. Defaults to `/work`. */
  workGuestPath?: string;
  /** @deprecated Use workGuestPath. */
  opfsGuestPath?: string;
  runtimeMounts?: string[];
  mountHandles?: Record<string, FileSystemDirectoryHandleLike>;
  virtualFiles?: RomWeaverBrowserVirtualFile[];
  /** Extra guest input paths that threaded virtual-only mounts must hydrate before a run. */
  knownInputPaths?: string[];
  /** When true, mount tables start empty and only hydrated paths/virtual files are present. */
  virtualOnlyMounts?: boolean;
  /** Writable guest roots. Defaults to the work mount itself. */
  writableDirectories?: string[];
  syncAccessMode?: RomWeaverBrowserSyncAccessMode;
  /**
   * Default browser thread count applied for typed threaded commands when no
   * command-level thread budget is provided. Use null, false, 0, or "off" to
   * leave the request unchanged.
   */
  defaultThreads?: RomWeaverDefaultThreads;
  debugWasi?: boolean;
}

export interface RomWeaverBrowserOpfsRunOptions extends RomWeaverRunOptions {
  /** Compiled save part (`rom-weaver-save.wasm`), from the same build as the app module. Without it, a save command compiles `saveWasmUrl`. */
  saveModule?: WebAssembly.Module;
  /** URL of the save part. Defaults to the package artifact URL. */
  saveWasmUrl?: string;
  mountHandles?: Record<string, FileSystemDirectoryHandleLike>;
  virtualFiles?: RomWeaverBrowserVirtualFile[];
  /**
   * Caller-supplied input staging time in milliseconds, included in the command timing trace.
   * The browser source adapter records 0 for existing OPFS paths and omits Blob inputs.
   */
  stagingMs?: number;
  /** Extra guest input paths that threaded virtual-only mounts must hydrate before a run. */
  knownInputPaths?: string[];
  /** When true, mount tables start empty and only hydrated paths/virtual files are present. */
  virtualOnlyMounts?: boolean;
  writableDirectories?: string[];
  syncAccessMode?: RomWeaverBrowserSyncAccessMode;
  invalidateMountCacheBeforeRun?: boolean;
  invalidateMountCacheAfterRun?: boolean;
  threadWorkerUrl?: string | URL;
  /**
   * Per-run default browser thread count applied for typed threaded commands
   * when no command-level thread budget is provided. Use null, false, 0, or
   * "off" to leave the request unchanged.
   */
  defaultThreads?: RomWeaverDefaultThreads;
  debugWasi?: boolean;
}

/** Re-exported from the generated Rust types so the worker-error layer can
 * source the core kinds (and a compile-time exhaustiveness guard) from the same
 * single source of truth as `RomWeaverWorkerErrorKind`. */
export type { RomWeaverErrorKind } from "./generated/rom-weaver-rust-types.d.ts";

/**
 * Worker-error classification surfaced to the webapp. The core kinds are
 * sourced from the generated {@link RomWeaverErrorKind} (one per
 * `RomWeaverError` bucket); `worker`, `panic`, and `unknown` are
 * JS-transport-only kinds with no Rust variant. A future Rust kind widens this
 * union automatically; the compile-time guard in worker-error-utils.ts forces
 * the runtime `WORKER_ERROR_KINDS` set to keep up.
 */
export type RomWeaverWorkerErrorKind = RomWeaverErrorKind | "worker" | "panic" | "unknown";

export interface RomWeaverWorkerErrorContext {
  command?: string;
  family?: string;
  format?: string | null;
  stage?: string;
}

export interface RomWeaverWorkerSerializedError {
  name: string;
  message: string;
  stack?: string;
  kind?: RomWeaverWorkerErrorKind;
  context?: RomWeaverWorkerErrorContext;
  cause?: RomWeaverWorkerSerializedError | string;
}

export interface RomWeaverWorkerError extends Error {
  kind: RomWeaverWorkerErrorKind;
  context?: RomWeaverWorkerErrorContext;
}
