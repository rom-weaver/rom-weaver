import { useCallback, useState } from "react";
import type { SaveValue } from "../../lib/runtime/save-editor-result.ts";
import { savesWithoutTap } from "../../platform/browser/browser-download.ts";

type SaveValues = Record<string, SaveValue>;
type RequestedProfile = { id: string; name: string };

/** The values "Reset all" threw away, kept so one click brings them back until the next edit. */
export const useResetSnapshot = () => {
  const [snapshot, setSnapshot] = useState<SaveValues | null>(null);
  const forget = useCallback(() => setSnapshot(null), []);
  return { forget, remember: setSnapshot, snapshot };
};

/** The undo action for a reset. It exists only while the reset values are kept and no edit has been made since. */
export const undoResetAction = (
  snapshot: SaveValues | null,
  pendingCount: number,
  restore: (values: SaveValues) => void,
) => (snapshot && pendingCount === 0 ? () => restore(snapshot) : undefined);

/** A game picked in Find & browse that cannot start a fresh save. The next dropped save opens with this profile. */
export const useRequestedProfile = () => {
  const [requested, setRequested] = useState<RequestedProfile | null>(null);
  const clear = useCallback(() => setRequested(null), []);
  return { clear, request: setRequested, requested };
};

/**
 * The edits a download just saved. An installed iOS app saves only from a share sheet. The user can dismiss
 * it, so nothing there counts as saved.
 */
export const savedByDownload = (edits: string) => (savesWithoutTap() ? edits : "");

/**
 * Holds back an action that throws away edits until the user confirms it. `edits` names the pending edits and
 * `savedEdits` the last saved ones. Saved edits can be left behind without asking.
 */
export const useDiscardGuard = (edits: string, savedEdits: string, hasErrors: boolean) => {
  const [pending, setPending] = useState<{ run: () => void } | null>(null);
  const hasEdits = hasErrors || (edits !== "" && edits !== savedEdits);
  return {
    asking: pending !== null,
    cancel: () => setPending(null),
    confirm: () => {
      setPending(null);
      pending?.run();
    },
    hasEdits,
    guard: (run: () => void) => {
      if (hasEdits) setPending({ run });
      else run();
    },
  };
};
