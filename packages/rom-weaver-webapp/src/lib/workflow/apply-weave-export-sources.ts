import type { ApplyWorkflowWeaveSources } from "../../types/apply-workflow.ts";
import type { SourceRef } from "../../types/source.ts";
import { createVfsFileRef, isVfsFileRef } from "../../storage/vfs/source-ref.ts";
import type { PatchFileInstance } from "../../workers/protocol/patch-engine.ts";
import { getPatchFileExternalSource } from "../input/binary-service.ts";
import { getPrimaryInputAsset, type InputAsset } from "../input/input-assets.ts";
import type { StagedSource } from "./apply-workflow-state.ts";
import { getInputAssetChecksums } from "./staged-source-checksums.ts";

const sourceForFile = <TSource>(
  file: PatchFileInstance | undefined,
  fallback: TSource,
  fileName: string,
): SourceRef => {
  const external = file ? getPatchFileExternalSource(file, fileName) : undefined;
  if (!external) return fallback as unknown as SourceRef;
  if (isVfsFileRef(external.source)) {
    return createVfsFileRef(external.source.vfs, external.source.path, {
      fileName,
      mediaType: external.source.mediaType,
    });
  }
  return { fileName, size: external.size, source: external.source };
};

/** The ROM asset each patch applies to. `error` describes the last patch that a weave cannot record. */
const resolveExportTargets = <TSource>(
  patches: StagedSource<TSource>[],
  inputAssets: InputAsset[],
): { error: string | undefined; targets: Array<InputAsset | undefined> } => {
  let error: string | undefined;
  const targets = patches.map((stage, index) => {
    const targetId = stage.state.targetInputId;
    if (!targetId) {
      error = `Patch ${index + 1} has no resolved ROM target`;
      return undefined;
    }
    const target = inputAssets.find((asset) => asset.id === targetId);
    if (!target) {
      error = `Patch ${index + 1} target belongs to a different ROM source`;
      return undefined;
    }
    if (target.kind === "track" && !target.member) error = `Patch ${index + 1} track has no stable member locator`;
    if (target.member && inputAssets.filter((asset) => asset.member === target.member).length > 1)
      error = `Patch ${index + 1} member locator is ambiguous: ${target.member}`;
    return target;
  });
  return { error, targets };
};

/** A member target exports the whole source under the member's name. Otherwise it exports the prepared ROM file. */
const createExportRom = <TSource>(
  inputStage: StagedSource<TSource>,
  primaryAsset: InputAsset,
  memberTarget: InputAsset | undefined,
): ApplyWorkflowWeaveSources["rom"] => {
  const romChecksums = getInputAssetChecksums(memberTarget || primaryAsset);
  const recommendedFormat = inputStage.state.romType?.recommendedFormat;
  return {
    fileName: memberTarget?.member
      ? inputStage.state.fileName || primaryAsset.fileName || "rom.bin"
      : primaryAsset.file.fileName || primaryAsset.fileName || inputStage.state.fileName || "rom.bin",
    originalSource: inputStage.source as unknown as SourceRef,
    size: memberTarget?.size ?? primaryAsset.size,
    source: memberTarget?.member
      ? (inputStage.source as unknown as SourceRef)
      : sourceForFile(primaryAsset.file, inputStage.source, primaryAsset.file.fileName || primaryAsset.fileName),
    ...(memberTarget?.member ? { member: memberTarget.member } : {}),
    ...(romChecksums ? { checksums: { ...romChecksums } } : {}),
    ...(recommendedFormat ? { recommendedFormat } : {}),
  };
};

const createExportPatch = <TSource>(
  stage: StagedSource<TSource>,
  target: InputAsset | undefined,
): ApplyWorkflowWeaveSources["patches"][number] => {
  const selectedCandidate = stage.state.candidates.find(
    (candidate) => candidate.id === stage.state.selectedCandidateId,
  );
  const selectedFileName =
    selectedCandidate && "fileName" in selectedCandidate ? selectedCandidate.fileName : undefined;
  const fileName = stage.preparedPatchFile?.fileName || selectedFileName || stage.state.fileName || "patch.bin";
  return {
    fileName,
    originalSource: stage.source as unknown as SourceRef,
    size: stage.preparedPatchFile?.fileSize || stage.state.size,
    source: sourceForFile(stage.preparedPatchFile, stage.source, fileName),
    target:
      stage.state.patchTarget ??
      (target?.member ? { rom: true as const, member: target.member } : ({ rom: true } as const)),
  };
};

/** Build the weave export sources. `rom` is null without a primary input asset. `error` names the last patch a weave cannot record. */
const createWeaveExportSources = <TSource>(
  inputStage: StagedSource<TSource> | undefined,
  stages: StagedSource<TSource>[],
): ApplyWorkflowWeaveSources => {
  const inputAssets = (inputStage?.preparedInputAssets || []).filter((asset) => asset.patchable);
  const primaryAsset = getPrimaryInputAsset(inputAssets);
  const { error, targets } = resolveExportTargets(stages, inputAssets);
  const memberTarget = targets.find((target) => target?.member);
  const rom = primaryAsset && inputStage ? createExportRom(inputStage, primaryAsset, memberTarget) : null;
  const patches = stages.map((stage, index) => createExportPatch(stage, targets[index]));
  return { patches, rom, ...(error ? { error } : {}) };
};

export { createWeaveExportSources };
