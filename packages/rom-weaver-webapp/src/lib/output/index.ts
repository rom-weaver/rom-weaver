import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { PublicOutput as RuntimePublicOutput } from "../../types/workflow-runtime-types.ts";

type PublicOutput<TDestination> = {
  id: string;
  fileName: string;
  size?: number;
  storage: "blob" | "opfs" | "file";
  getBlob?: () => Promise<Blob>;
  getFile?: () => Promise<Blob>;
  prepareDownload?: () => Promise<void>;
  saveAs: (destination?: TDestination) => Promise<unknown>;
  dispose: () => Promise<void>;
};

const canUseBlob = () => typeof Blob !== "undefined";

const wrapPublicOutput = <TDestination>(
  output: RuntimePublicOutput,
  runtime: Pick<WorkflowRuntime, "publicOutput">,
  index = 0,
): PublicOutput<TDestination> => {
  const adapter = runtime.publicOutput;
  const getFile = adapter.getFile?.bind(adapter);
  return {
    dispose: async () => output.dispose(),
    fileName: output.fileName,
    getBlob: canUseBlob() ? () => adapter.getBlob(output) : undefined,
    ...(canUseBlob() && getFile ? { getFile: () => getFile(output) } : {}),
    id: `output-${index}-${output.fileName}`,
    prepareDownload: output.prepareDownload,
    saveAs: async (destination?: TDestination) => adapter.saveAs(output, destination),
    size: adapter.getSize(output),
    storage: adapter.getStorage(output),
  };
};

export { wrapPublicOutput };
