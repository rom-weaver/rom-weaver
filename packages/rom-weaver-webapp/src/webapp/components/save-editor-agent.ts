import {
  saveValueToText,
  type SaveDocument,
  type SavePreview,
  type SaveRecognition,
  type SaveValue,
} from "../../lib/runtime/save-editor-result.ts";
import type { EmulatorSaveRecord } from "../../storage/browser/emulator-saves.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { type FieldErrors, type FieldSlot, slotName } from "./save-editor-fields.tsx";

type SaveEditorAgentAction =
  | "cancelSramReplacement"
  | "download"
  | "loadProfiles"
  | "openProfile"
  | "preview"
  | "replaceSram"
  | "requestSramReplacement"
  | "reset"
  | "resetEditor"
  | "test"
  | "undoSramReplacement"
  | "write";

type SaveEditorAgentInput = {
  actions: Record<SaveEditorAgentAction, () => void>;
  activeSlot: FieldSlot | undefined;
  busy: boolean;
  canTest: boolean;
  containerName: string | undefined;
  document: SaveDocument | null;
  error: string;
  errors: FieldErrors;
  fieldQuery: string;
  generated: boolean;
  hasErrors: boolean;
  hasNothingToWrite: boolean;
  hasTestTab: boolean;
  isReady: boolean;
  isWriteBlocked: boolean;
  kind: string;
  originalSram: Uint8Array | null;
  originalValues: Record<string, SaveValue>;
  output: PublicOutput | null;
  pendingChangeCount: number;
  pendingReplacement: boolean;
  potentialFormat: string | undefined;
  preview: SavePreview | null;
  profiles: SaveGameDefinition[] | null;
  recognition: SaveRecognition | undefined;
  replacementSram: Uint8Array | null;
  saveSize: number | undefined;
  selectedProfile: string;
  selectedSaveId: string | undefined;
  slots: FieldSlot[];
  source: File | null;
  sramSaves: EmulatorSaveRecord[];
  testStatus: string;
  undoAvailable: boolean;
  values: Record<string, SaveValue>;
};

/** What an agent can read of the save editor and do with it. */
const useSaveEditorAgent = ({
  actions,
  activeSlot,
  busy,
  canTest,
  containerName,
  document,
  error,
  errors,
  fieldQuery,
  generated,
  hasErrors,
  hasNothingToWrite,
  hasTestTab,
  isReady,
  isWriteBlocked,
  kind,
  originalSram,
  originalValues,
  output,
  pendingChangeCount,
  pendingReplacement,
  potentialFormat,
  preview,
  profiles,
  recognition,
  replacementSram,
  saveSize,
  selectedProfile,
  selectedSaveId,
  slots,
  source,
  sramSaves,
  testStatus,
  undoAvailable,
  values,
}: SaveEditorAgentInput) => {
  const hasSramBackup = !!selectedSaveId && !!originalSram;
  useAgentWorkflow("save-editor", {
    getState: () => ({
      source: describeAgentSource(source),
      busy,
      error: error || null,
      generated,
      recognition: {
        outcome: kind,
        candidates: (recognition?.candidates ?? []).map((candidate) => ({
          family: candidate.identity.family,
          id: candidate.identity.id,
          name: candidate.identity.name,
        })),
        containerName,
        potentialFormat,
        saveSize,
      },
      document: document
        ? {
            activeSlot: document.active_slot,
            identity: document.identity,
            integrity: document.integrity,
            platform: document.platform,
            saveFormatName: document.save_format_name,
            saveSize: document.save_size,
            warnings: document.warnings,
          }
        : null,
      fields:
        document?.fields.map((field) => ({
          constraints: field.constraints,
          currentValue: saveValueToText(values[field.id] ?? field.value),
          description: field.description,
          editable: field.editable,
          id: field.id,
          kind: field.kind,
          label: field.label,
          originalValue: saveValueToText(originalValues[field.id] ?? field.value),
          step: field.step,
          validationError: errors[field.id] || null,
          warnings: field.warnings,
        })) ?? [],
      slots: slots.map((slot) => ({
        groups: slot.groups.map((group) => ({
          fieldIds: group.fields.map((field) => field.id),
          id: group.id,
          title: group.title,
        })),
        id: slot.id,
        selected: slot.id === activeSlot?.id,
        title: slotName(slot),
      })),
      selection: {
        fieldQuery,
        profileId: selectedProfile || null,
        saveId: selectedSaveId || null,
        slotId: activeSlot?.id ?? null,
      },
      profiles:
        profiles?.map((profile) => ({
          id: profile.identity.id,
          name: profile.identity.name,
          platform: profile.platform,
          supportedSaveSizes: profile.supported_save_sizes,
        })) ?? null,
      emulatorSaves: sramSaves.map((record) => ({
        id: record.gameId,
        label: record.label,
        size: record.sram?.byteLength,
      })),
      pendingChangeCount,
      preview,
      output: output ? { fileName: output.fileName, size: output.size } : null,
      replacement: { pending: pendingReplacement, undoAvailable },
      test: { available: hasTestTab, compatible: canTest, status: testStatus },
    }),
    actions: {
      preview: {
        description: "Preview the current field changes.",
        enabled: pendingChangeCount > 0 && !busy && !hasErrors,
        execute: actions.preview,
      },
      write: {
        description: "Write and download an edited save.",
        enabled: !!document && !output && !hasNothingToWrite && !isWriteBlocked,
        execute: actions.write,
      },
      download: {
        description: "Download the edited save again.",
        enabled: !!output && isReady && !busy,
        execute: actions.download,
      },
      test: {
        description: "Test the current save with the emulator workflow.",
        enabled: hasTestTab && !!document && !busy && !hasErrors,
        execute: actions.test,
      },
      reset: {
        description: "Reset all edited fields.",
        enabled: pendingChangeCount > 0 && !busy,
        execute: actions.reset,
      },
      loadProfiles: {
        description: "Load compatible game profiles for the selected save.",
        enabled: !!source && profiles === null && !busy,
        execute: actions.loadProfiles,
      },
      openProfile: {
        description: "Open the selected game profile.",
        enabled: !!source && !!selectedProfile && !busy,
        execute: actions.openProfile,
      },
      requestSramReplacement: {
        description: "Show the confirmation for replacing the selected emulator SRAM.",
        enabled: !!selectedSaveId && !!output && !pendingReplacement && !busy,
        execute: actions.requestSramReplacement,
      },
      replaceSram: {
        description: "Confirm replacement of the selected emulator SRAM.",
        enabled: hasSramBackup && !!output && pendingReplacement && !busy,
        execute: actions.replaceSram,
      },
      cancelSramReplacement: {
        description: "Cancel the pending emulator SRAM replacement.",
        enabled: pendingReplacement && !busy,
        execute: actions.cancelSramReplacement,
      },
      undoSramReplacement: {
        description: "Undo the last emulator SRAM replacement.",
        enabled: hasSramBackup && !!replacementSram && undoAvailable && !busy,
        execute: actions.undoSramReplacement,
      },
      resetEditor: {
        description: "Remove the save and reset the editor.",
        enabled: !!source && !busy,
        execute: actions.resetEditor,
      },
    },
  });
};

export { useSaveEditorAgent };
