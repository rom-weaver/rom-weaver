import type { ApplyResult, CreateResult } from "../../types/public.ts";
import type { SourceRef } from "../../types/source.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";

type CreateSource = NonNullable<WorkflowRuntime["output"]["createSource"]>;

/** A runtime whose apply step records every output it creates. It also records each modified ROM's source. */
const createRecordingApplyRuntime = (
  runtime: WorkflowRuntime,
  createSource: CreateSource,
  outputs: PublicOutput[],
  modifiedSources: SourceRef[],
): WorkflowRuntime => {
  const applyPatch = runtime.patch.applyPatch;
  return {
    ...runtime,
    patch: {
      ...runtime.patch,
      applyPatch: applyPatch
        ? async (...args) => {
            const output = await applyPatch(...args);
            outputs.push(output);
            return output;
          }
        : undefined,
    },
    output: {
      ...runtime.output,
      // Chaining MUST use the prepared source: public output paths may belong to a download-only VFS.
      createSource: async (source, fileName) => {
        modifiedSources.push(source);
        const output = await createSource(source, fileName);
        outputs.push(output);
        return output;
      },
    },
  };
};

/** A runtime whose create step records the patch output it creates. */
const createRecordingCreateRuntime = (runtime: WorkflowRuntime, outputs: PublicOutput[]): WorkflowRuntime => {
  const createPatch = runtime.patch.createPatch;
  return {
    ...runtime,
    patch: {
      ...runtime.patch,
      createPatch: createPatch
        ? async (...args) => {
            const result = await createPatch(...args);
            outputs.push(result.output);
            return result;
          }
        : undefined,
    },
  };
};

const mergeWarnings = (
  applied: Pick<ApplyResult<unknown>, "warnings">,
  created: Pick<CreateResult<unknown>, "warnings">,
): Pick<CreateResult<unknown>, "warnings"> => {
  const warnings = [...(applied.warnings || []), ...(created.warnings || [])];
  return warnings.length ? { warnings } : {};
};

export { createRecordingApplyRuntime, createRecordingCreateRuntime, mergeWarnings };
