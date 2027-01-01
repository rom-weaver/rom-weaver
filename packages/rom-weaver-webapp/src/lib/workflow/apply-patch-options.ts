import type { ApplyWorkflowPatchState } from "../../types/apply-workflow.ts";
import type { InternalSourceState } from "./apply-workflow-state.ts";

type PatchOption = {
  id?: string;
  input?: ApplyWorkflowPatchState["patchInput"];
  target?: ApplyWorkflowPatchState["patchTarget"];
  inputChecks?: string;
  outputChecks?: string;
  basis?: "base" | "previous";
  validateInputChecksum?: string;
  validateOutputChecksum?: string;
  header?: "keep" | "strip";
  n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
};

/** Write one state field; true when its value changed. */
const writeField = <TKey extends keyof InternalSourceState>(
  state: InternalSourceState,
  key: TKey,
  value: InternalSourceState[TKey],
): boolean => {
  const changed = state[key] !== value;
  state[key] = value;
  return changed;
};

const trimmedOrUndefined = (value: string | undefined): string | undefined => value?.trim() || undefined;

/** Write the options that MUST be stored before the patch's refs resolve. Returns true when verification must re-run. */
const writePatchIdentityOptions = (state: InternalSourceState, option: PatchOption): boolean => {
  let checksChanged = false;
  if ("inputChecks" in option) {
    checksChanged = writeField(state, "inputChecks", trimmedOrUndefined(option.inputChecks));
  }
  if (!("id" in option)) return checksChanged;
  const idChanged = state.patchId !== option.id?.trim();
  state.patchId = trimmedOrUndefined(option.id);
  return checksChanged || idChanged;
};

/** Write the options that only change what the run verifies. Returns true when any of them changed. */
const writePatchVerificationOptions = (state: InternalSourceState, option: PatchOption): boolean => {
  let changed = false;
  if ("outputChecks" in option)
    changed = writeField(state, "outputChecks", trimmedOrUndefined(option.outputChecks)) || changed;
  if ("basis" in option) changed = writeField(state, "basisChoice", option.basis) || changed;
  if ("validateInputChecksum" in option)
    changed = writeField(state, "validateInputChecksum", trimmedOrUndefined(option.validateInputChecksum)) || changed;
  if ("validateOutputChecksum" in option)
    changed = writeField(state, "validateOutputChecksum", trimmedOrUndefined(option.validateOutputChecksum)) || changed;
  if ("header" in option) changed = writeField(state, "headerChoice", option.header) || changed;
  if ("n64ByteOrder" in option) changed = writeField(state, "n64ByteOrderChoice", option.n64ByteOrder) || changed;
  return changed;
};

export type { PatchOption };
export { writePatchIdentityOptions, writePatchVerificationOptions };
