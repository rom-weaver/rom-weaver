import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import { waitForIdentifyDownload } from "./bounded-identify-wait.ts";
import { loadIdentifyHackLinks } from "./identify-packs.ts";

/** Stages the ROM hack link data for one command: one entry, or none when the data cannot load. */
const stageHackLinks = async (workerIo: RuntimeWorkerIo, signal: AbortSignal | undefined) => {
  const links = await waitForIdentifyDownload(loadIdentifyHackLinks(), signal);
  if (!links) return [];
  return workerIo.stageSources([
    {
      fallbackFileName: links.fileName,
      pathPrefix: "identify-hack-links",
      pathPrefixInPath: true as const,
      scope: "checksum" as const,
      source: links.blob,
    },
  ]);
};

export { stageHackLinks };
