// The picker for the streamed `patch-manifest` event: the sidecar patches of a ROM-bearing archive,
// listed before the ROM has finished hashing.
import type { CandidateSelectionRequest } from "../../types/selection.ts";
import { isRecord } from "./controller-utils.ts";

type ManifestPatch = { archiveDepth?: number; archivePath: string[]; fileName: string };

/** Unique per patch within one source archive: a name alone repeats across inner archives. */
const sidecarPatchId = (archivePath: string[] | undefined, fileName: string): string =>
  [...(archivePath ?? []), fileName].join("/");

const parseManifestPatches = (value: unknown): ManifestPatch[] =>
  (Array.isArray(value) ? value : []).flatMap((patch) => {
    if (!isRecord(patch) || typeof patch.file_name !== "string" || !patch.file_name) return [];
    return [
      {
        ...(typeof patch.archive_depth === "number" ? { archiveDepth: patch.archive_depth } : {}),
        archivePath: Array.isArray(patch.archive_path) ? patch.archive_path.map(String) : [],
        fileName: patch.file_name,
      },
    ];
  });

const buildSidecarManifestRequest = (sourceFileName: string, patches: ManifestPatch[]): CandidateSelectionRequest => ({
  candidates: patches.map(({ archiveDepth, archivePath, fileName }) => ({
    ...(archiveDepth ? { archiveDepth } : {}),
    ...(sourceFileName ? { breadcrumbs: [sourceFileName, ...archivePath] } : {}),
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
