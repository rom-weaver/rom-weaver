// The picker for the streamed `patch-manifest` event: the sidecar patches of a ROM-bearing archive,
// listed before the ROM has finished hashing.
import type { ParsedPatchDescriptor } from "../../types/ingest.ts";
import type { CandidateSelectionRequest } from "../../types/selection.ts";
import { parsePatchDescriptor } from "../runtime/ingest-result.ts";

/** Unique per patch within one source archive: a name alone repeats across inner archives. */
const sidecarPatchId = (archivePath: string[] | undefined, fileName: string): string =>
  [...(archivePath ?? []), fileName].join("/");

const parseManifestPatches = (value: unknown): ParsedPatchDescriptor[] =>
  (Array.isArray(value) ? value : []).flatMap((patch) => parsePatchDescriptor(patch) ?? []);

const buildSidecarManifestRequest = (
  sourceFileName: string,
  patches: ParsedPatchDescriptor[],
): CandidateSelectionRequest => ({
  candidates: patches.map(({ archiveDepth, archivePath, fileName }) => ({
    ...(archiveDepth ? { archiveDepth } : {}),
    ...(sourceFileName ? { breadcrumbs: [sourceFileName, ...(archivePath ?? [])] } : {}),
    fileName,
    id: sidecarPatchId(archivePath, fileName),
    kind: "patch",
    patchable: true,
    selectable: true,
    type: "file",
  })),
  multiSelect: true,
  role: "patch",
  sourceName: sourceFileName || patches[0]?.fileName || "patch",
  warnings: [],
});

export { buildSidecarManifestRequest, parseManifestPatches, sidecarPatchId };
