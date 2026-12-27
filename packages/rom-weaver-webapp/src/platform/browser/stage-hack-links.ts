import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import { boundIdentifyWait, waitForIdentifyDownload } from "./bounded-identify-wait.ts";
import { loadIdentifyHackLinks } from "./identify-packs.ts";

type StageHackLinksOptions = { includeHackLinks: boolean | undefined; signal: AbortSignal | undefined };

/**
 * Stages the ROM hack link data for one command as a single entry. Stages nothing when the caller
 * shows no links or the data does not load in time.
 */
const stageHackLinks = async (workerIo: RuntimeWorkerIo, { includeHackLinks, signal }: StageHackLinksOptions) => {
  if (!includeHackLinks) return [];
  const load = boundIdentifyWait(loadIdentifyHackLinks(), "ROM hack links", () => undefined);
  const links = await waitForIdentifyDownload(load, signal);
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
