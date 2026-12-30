import type { CandidateSelectionRequest } from "../../types/selection.ts";
import { hasEngineErrorCode, isWorkflowErrorCode, toRomWeaverError } from "../errors.ts";

const canRecoverWithCandidateSelection = (error: unknown, requests: CandidateSelectionRequest[]) => {
  if (!requests.length) return false;
  const normalized = toRomWeaverError(error);
  return normalized.code === "AMBIGUOUS_SELECTION";
};

// The engine codes a dismissed interactive (host-driven) selection prompt, so staging can tell a
// deliberate cancel apart from a recoverable ambiguity and stop instead of re-prompting a worker
// nobody will answer.
const isInteractiveSelectionCancelledError = (error: unknown): boolean =>
  hasEngineErrorCode(error, "selection.cancelled");

// Failures of the browser or its workers, not of the file. A second try can get past them.
const RETRYABLE_PREPARATION_ERROR_CODES: ReadonlySet<string> = new Set([
  "OUT_OF_MEMORY",
  "WORKER_FAILED",
  "WORKER_UNAVAILABLE",
]);

// Other coded engine failures, such as a damaged file or a cancel, end the staging. A retry would
// extract the whole archive again for the same error. `archive.storage_failed` is a storage
// failure too, though the engine gives it no "io" kind.
const isFinalPreparationError = (error: unknown): boolean => {
  if (hasEngineErrorCode(error, "archive.storage_failed")) return false;
  const { code, kind } = (error ?? {}) as { code?: unknown; kind?: unknown };
  return isWorkflowErrorCode(code) && !RETRYABLE_PREPARATION_ERROR_CODES.has(code) && kind !== "io";
};

// A cancelled selection must surface as the graceful "skipped" code: setInput's catch then releases
// the staged input (no stranded OPFS copy) and the form swallows it instead of showing an error.
const createSelectionSkippedError = (cause: unknown): Error & { code: string } => {
  const error = new Error("Input selection was cancelled") as Error & { code: string; cause?: unknown };
  error.code = "WORKFLOW_SELECTION_SKIPPED";
  error.cause = cause;
  return error;
};

export {
  canRecoverWithCandidateSelection,
  createSelectionSkippedError,
  isFinalPreparationError,
  isInteractiveSelectionCancelledError,
};
