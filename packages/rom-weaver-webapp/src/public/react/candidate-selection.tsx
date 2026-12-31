import { useCallback, useEffect, useRef, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { stripOperationScopeChain } from "../../lib/runtime/run-output-paths.ts";
import { getCandidateDisplayItems } from "../../presentation/formatting/candidates.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { createBrowserLocalizer, type Localizer } from "../../presentation/localization/index.ts";
import { Modal } from "./components/ds/modal.tsx";
import { SelectionCheckList, type SelectionItem, SelectionTree } from "./components/ds/selection.tsx";
import type { CandidateSelectionChoice, CandidateSelectionPrompt } from "./public-types.ts";

const logger = createLogger("candidate-selection");

const countSelectable = (request: CandidateSelectionPrompt): number =>
  request.candidates.filter((candidate) => candidate.selectable).length;

type CandidateSelectionState = {
  /** Distinguishes queued requests so each one opens with fresh picker state. */
  seq?: number;
  request: CandidateSelectionPrompt;
  resolve: (choice: CandidateSelectionChoice) => void;
  reject: (error: Error) => void;
};

type CandidateSelectionError = Error & { code: string };
type UseCandidateSelectionOptions = {
  fileInput?: boolean;
  onCancelSelection?: (request: CandidateSelectionPrompt) => void;
};

const createSelectionSkippedError = (): CandidateSelectionError => {
  const error = new Error("Selection skipped") as CandidateSelectionError;
  error.code = "WORKFLOW_SELECTION_SKIPPED";
  return error;
};

/** Split a candidate's breadcrumbs into where it is listed and the folders that stay on its row. */
const placeCandidate = (
  candidate: ReturnType<typeof getCandidateDisplayItems>[number]["candidate"],
  sourceName: string,
  nested: boolean,
) => {
  // The first breadcrumb is the source archive, shown as a sub-heading unless the dialog already
  // names it. The rest is the folder path, joined into the name so the entry reads "folder › patch".
  const breadcrumbs = stripOperationScopeChain(
    (candidate.breadcrumbs || []).map((segment) => segment.trim()).filter(Boolean),
    (segment) => segment,
  );
  // With an archive inside an archive, rows are listed under the archive that holds them.
  if (nested) {
    const depth = (candidate.type === "file" && candidate.archiveDepth) || 1;
    return {
      folderSegments: breadcrumbs.slice(depth),
      group: {
        name: breadcrumbs[depth - 1] ?? sourceName,
        parent: breadcrumbs.slice(0, depth - 1).join(" › "),
      },
      subheading: undefined,
    };
  }
  const [archiveLabel, ...folderSegments] = breadcrumbs;
  return {
    folderSegments,
    group: undefined,
    subheading: archiveLabel && archiveLabel !== sourceName ? archiveLabel : undefined,
  };
};

const toSelectionItem = (
  { candidate, sizeLabel, warningLabel }: ReturnType<typeof getCandidateDisplayItems>[number],
  isPatchRole: boolean,
  sourceName: string,
  nested: boolean,
): SelectionItem => {
  const primaryLabel = candidate.type === "file" ? candidate.fileName : candidate.label;
  const { folderSegments, group, subheading } = placeCandidate(candidate, sourceName, nested);
  const nameWithFolder = folderSegments.length ? `${folderSegments.join(" › ")} › ${primaryLabel}` : primaryLabel;
  // The same-named "replace from archive" default is pre-checked and tagged so the eye lands on it.
  // Every candidate stays selectable.
  const defaultSelected = candidate.type === "file" && candidate.defaultSelected;
  return {
    defaultSelected: defaultSelected || undefined,
    group,
    id: candidate.id,
    matches: (defaultSelected && isPatchRole) || undefined,
    name: nameWithFolder,
    note: warningLabel || undefined,
    selectable: candidate.selectable,
    sizeLabel: sizeLabel || undefined,
    subheading,
  };
};

const toSelectionItems = (
  displayItems: ReturnType<typeof getCandidateDisplayItems>,
  isPatchRole: boolean,
  sourceName: string,
): SelectionItem[] => {
  const nested = displayItems.some(({ candidate }) => candidate.type === "file" && (candidate.archiveDepth ?? 1) > 1);
  return displayItems.map((displayItem) => toSelectionItem(displayItem, isPatchRole, sourceName, nested));
};

const getSelectionHint = (prompt: { hasSelectable: boolean; isMultiRomPrompt: boolean }): MessageId => {
  if (!prompt.hasSelectable) return "ui.select.noSelectableFiles";
  return prompt.isMultiRomPrompt ? "ui.select.multipleRoms" : "ui.select.multipleCandidates";
};

/** A checklist asks its question in the title and names the archive once under it. */
const getChecklistHeading = (sourceName: string, isPatchRole: boolean, localizer: Localizer) => ({
  subtitle: sourceName ? localizer.message("ui.select.foundIn", { source: sourceName }) : undefined,
  title: localizer.message(isPatchRole ? "ui.select.whichPatches" : "ui.select.whichFiles"),
});

function CandidateSelectionDialog({
  state,
  fileInput = false,
  onCancel,
  onKeepSource,
  onSelect,
  onSelectMany,
}: {
  state: CandidateSelectionState | null;
  fileInput?: boolean;
  onCancel: () => void;
  onKeepSource?: () => void;
  onSelect: (id: string) => void;
  onSelectMany: (ids: string[]) => void;
}) {
  if (!state) return null;
  const { request } = state;
  const localizer = createBrowserLocalizer();
  // Patch prompts add patch entries; every other multi-select prompt adds plain files.
  const isPatchRole = request.role === "patch";
  const displayItems = getCandidateDisplayItems(request, localizer);
  const selectableCount = displayItems.filter(({ candidate }) => candidate.selectable).length;
  const items = toSelectionItems(displayItems, isPatchRole, request.sourceName);
  const keepSource =
    request.keepSourceLabel && onKeepSource
      ? {
          label: request.keepSourceLabel,
          onSubmit: onKeepSource,
          submitLabel: localizer.message("ui.select.addArchive"),
        }
      : undefined;
  // The keep-source switch lives in the checklist footer, so it forces the checklist for one entry too.
  const multiSelect = !!request.multiSelect && (selectableCount > 1 || !!keepSource);
  // A ROM prompt answers "which ROM do I patch?" rather than "which patch do I
  // add?", so its heading and hint name the ROM rather than the patch stack.
  const isRomRole = request.role === "input" && !fileInput;
  const isMultiRomPrompt = isRomRole && request.candidates.every((candidate) => candidate.type === "file");
  const heading = multiSelect
    ? getChecklistHeading(request.sourceName, isPatchRole, localizer)
    : {
        subtitle: localizer.message(getSelectionHint({ hasSelectable: selectableCount > 0, isMultiRomPrompt })),
        title:
          isMultiRomPrompt && request.sourceName === "" ? localizer.message("ui.select.romsTitle") : request.sourceName,
      };
  return (
    <Modal onClose={onCancel} open subtitle={heading.subtitle} title={heading.title} variant="select-modal">
      {multiSelect ? (
        <SelectionCheckList
          items={items}
          keepSource={keepSource}
          onCancel={onCancel}
          onSubmit={onSelectMany}
          submitLabel={(count) =>
            localizer.messageCount(isPatchRole ? "ui.select.addPatches" : "ui.select.addFiles", count)
          }
        />
      ) : (
        <SelectionTree items={items} onSelect={onSelect} />
      )}
    </Modal>
  );
}

const useCandidateSelection = ({ fileInput, onCancelSelection }: UseCandidateSelectionOptions = {}) => {
  const [selectionState, setSelectionState] = useState<CandidateSelectionState | null>(null);
  const selectionStateRef = useRef<CandidateSelectionState | null>(null);
  // Two independent serialization domains (the per-controller modal lock and the
  // runner's host-prompt chain) can each open a dialog without knowing about the
  // other. Queue a second request behind the open one instead of replacing it -
  // replacing without settling orphaned the open dialog's promise and hung the
  // mutation awaiting it.
  const pendingQueueRef = useRef<CandidateSelectionState[]>([]);
  const selectionSeqRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    const pendingQueue = pendingQueueRef.current;
    return () => {
      mountedRef.current = false;
      // Releasing the form must also release callers awaiting its picker, including
      // the global host-prompt chain. No dialog remains to answer these requests.
      const active = selectionStateRef.current;
      selectionStateRef.current = null;
      const pending = pendingQueue.splice(0);
      active?.reject(createSelectionSkippedError());
      for (const request of pending) request.reject(createSelectionSkippedError());
    };
  }, []);
  const showSelection = useCallback((next: CandidateSelectionState | null) => {
    selectionStateRef.current = next;
    setSelectionState(next);
  }, []);
  const advanceSelection = useCallback(() => {
    const next = pendingQueueRef.current.shift() ?? null;
    showSelection(next);
  }, [showSelection]);
  const selectFile = useCallback(
    (request: CandidateSelectionPrompt) =>
      new Promise<CandidateSelectionChoice>((resolve, reject) => {
        // In-flight staging can retain this callback past the form's lifetime.
        if (!mountedRef.current) {
          reject(createSelectionSkippedError());
          return;
        }
        selectionSeqRef.current += 1;
        const nextState: CandidateSelectionState = { reject, request, resolve, seq: selectionSeqRef.current };
        if (selectionStateRef.current) {
          pendingQueueRef.current.push(nextState);
          logger.trace("queued candidate selection behind an open dialog", {
            queuedDepth: pendingQueueRef.current.length,
            role: request.role,
            sourceName: request.sourceName,
          });
          return;
        }
        logger.trace("opening candidate selection dialog", {
          candidateCount: request.candidates.length,
          role: request.role,
          selectableCount: countSelectable(request),
          sourceName: request.sourceName,
        });
        showSelection(nextState);
      }),
    [showSelection],
  );
  const cancelSelection = useCallback(() => {
    const current = selectionStateRef.current;
    advanceSelection();
    if (!current) {
      logger.trace("candidate selection cancel ignored - no dialog open");
      return;
    }
    logger.trace("candidate selection dialog cancelled by user", {
      role: current.request.role,
      sourceName: current.request.sourceName,
    });
    onCancelSelection?.(current.request);
    current.reject(createSelectionSkippedError());
  }, [advanceSelection, onCancelSelection]);
  const chooseCandidate = useCallback(
    (id: string) => {
      const current = selectionStateRef.current;
      advanceSelection();
      logger.trace("candidate selection dialog resolved with choice", {
        id,
        role: current?.request.role,
        sourceName: current?.request.sourceName,
      });
      current?.resolve({ id });
    },
    [advanceSelection],
  );
  const chooseCandidates = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      const current = selectionStateRef.current;
      advanceSelection();
      logger.trace("candidate selection dialog resolved with multiple choices", {
        idCount: ids.length,
        ids,
        role: current?.request.role,
        sourceName: current?.request.sourceName,
      });
      current?.resolve({ id: ids[0] as string, ids });
    },
    [advanceSelection],
  );
  const keepSource = useCallback(() => {
    const current = selectionStateRef.current;
    advanceSelection();
    logger.trace("candidate selection dialog resolved with the source kept", {
      role: current?.request.role,
      sourceName: current?.request.sourceName,
    });
    current?.resolve({ id: "", ids: [], keepSource: true });
  }, [advanceSelection]);
  return {
    cancelSelection,
    candidateSelectionDialog: (
      <CandidateSelectionDialog
        fileInput={fileInput}
        key={selectionState?.seq}
        onCancel={cancelSelection}
        onKeepSource={keepSource}
        onSelect={chooseCandidate}
        onSelectMany={chooseCandidates}
        state={selectionState}
      />
    ),
    selectFile,
  };
};

export { CandidateSelectionDialog, useCandidateSelection };
