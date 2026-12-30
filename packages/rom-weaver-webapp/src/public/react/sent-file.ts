import type { PublicOutput } from "../../types/workflow-runtime-types.ts";

/** Another tool gets a copy in memory, so a larger output is left to the ordinary download. */
const MAX_SENT_BYTES = 64 * 1024 * 1024;

type SendableOutput = { fileName: string; getBlob?: () => Promise<Blob>; size?: number };

const readOutput = async (output: PublicOutput | SendableOutput): Promise<Blob> => {
  if ("getBlob" in output && output.getBlob) return output.getBlob();
  if (!("path" in output)) throw new Error(`No data is available for ${output.fileName}`);
  // Loaded on use, as the forms that make these outputs have it already.
  const { getIngestOutputBlob } = await import("../../platform/browser/browser-api.ts");
  return getIngestOutputBlob(output);
};

/** Copies an output, because its form frees it as soon as an input or option changes. */
const copyOutputToFile = async (output: PublicOutput | SendableOutput): Promise<File> =>
  new File([await (await readOutput(output)).arrayBuffer()], output.fileName);

export { copyOutputToFile, MAX_SENT_BYTES, type SendableOutput };
