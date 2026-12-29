import type { PublicOutput } from "../../types/workflow-runtime-types.ts";

/**
 * Run a step that consumes `output`, or dispose the output when it fails. The step deletes the file
 * only once it has finished, and nothing else holds it. The step's error wins over a dispose error.
 */
const disposeOutputOnFailure = async <T>(output: Partial<PublicOutput>, consume: () => Promise<T>): Promise<T> => {
  try {
    return await consume();
  } catch (error) {
    await Promise.resolve(output.dispose?.()).catch(() => undefined);
    throw error;
  }
};

export { disposeOutputOnFailure };
