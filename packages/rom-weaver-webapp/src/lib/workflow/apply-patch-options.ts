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
  const changes: boolean[] = [];
  if ("outputChecks" in option)
    changes.push(writeField(state, "outputChecks", trimmedOrUndefined(option.outputChecks)));
  if ("basis" in option) changes.push(writeField(state, "basisChoice", option.basis));
  if ("validateInputChecksum" in option)
    changes.push(writeField(state, "validateInputChecksum", trimmedOrUndefined(option.validateInputChecksum)));
  if ("validateOutputChecksum" in option)
    changes.push(writeField(state, "validateOutputChecksum", trimmedOrUndefined(option.validateOutputChecksum)));
  if ("header" in option) changes.push(writeField(state, "headerChoice", option.header));
  if ("n64ByteOrder" in option) changes.push(writeField(state, "n64ByteOrderChoice", option.n64ByteOrder));
  return changes.includes(true);
};

export type { PatchOption };
export { writePatchIdentityOptions, writePatchVerificationOptions };
