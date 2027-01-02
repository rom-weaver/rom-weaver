import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { RomLookupResult } from "../../public/react/use-rom-lookup.ts";
import { type FindScope, onFindRequest, type ScopedFindRequest } from "../find-scope.ts";
import { focusMainLanding } from "../focus-main.ts";

/** The request Find is open for. `inDialog`: its field sits in a dialog, which Find MUST open over. */
type HostedFindRequest = ScopedFindRequest & { id: number; inDialog: boolean };

/**
 * Takes a page's request for Find. `show` MUST render the box before it returns: iOS raises the
 * keyboard only for a focus made inside the tap, on a box that is already on screen.
 */
const useFindRequest = (show: (inDialog: boolean) => void) => {
  const [request, setRequest] = useState<HostedFindRequest>();
  /** The field that asked, which gets focus back when Find closes. */
  const triggerRef = useRef<HTMLElement | null>(null);
  const idRef = useRef(0);
  const showRef = useRef(show);
  showRef.current = show;
  // Layout effect: the shell replays an early tap from one.
  useLayoutEffect(
    () =>
      onFindRequest((asked) => {
        const inDialog = !!asked.trigger.closest('[role="dialog"], dialog');
        idRef.current += 1;
        triggerRef.current = asked.trigger;
        flushSync(() => {
          setRequest({ ...asked, id: idRef.current, inDialog });
          showRef.current(inDialog);
        });
        const host = inDialog ? ".find-modal" : "#menu-sheet, #find-palette";
        document.querySelector<HTMLInputElement>(`:is(${host}) .find-input`)?.focus();
      }),
    [],
  );
  const clear = useCallback(() => setRequest(undefined), []);
  return { clear, request, triggerRef };
};

/**
 * Holds the request for the sheet, top-bar or dialog Find. Also routes the picked game.
 */
const useScopedFind = ({
  isShellFindOpen,
  onApplyQuery,
  onGameQuery,
  onIdentifyQuery,
  show,
}: {
  /** The Menu sheet or the top bar's Find is open. */
  isShellFindOpen: boolean;
  /** MUST call `leaveFind` before it opens the page, and not at all if the reader declines. */
  onApplyQuery: ((result: RomLookupResult, scope: "apply" | "cheats", leaveFind: () => void) => void) | undefined;
  /** Asks which page gets the game. MUST call `leaveFind` before it opens one. */
  onGameQuery: ((result: RomLookupResult, leaveFind: () => void) => void) | undefined;
  onIdentifyQuery: ((result: RomLookupResult) => void) | undefined;
  show: (inDialog: boolean) => void;
}) => {
  const { clear, request, triggerRef } = useFindRequest(show);
  const sheetRequest = request?.inDialog ? undefined : request;
  const dialogRequest = request?.inDialog ? request : undefined;
  // A closed Find forgets its chip, so the next opening is the plain one.
  useEffect(() => {
    if (sheetRequest && !isShellFindOpen) clear();
  }, [clear, isShellFindOpen, sheetRequest]);
  /** A dialog's Find that leaves MUST close that dialog, which would stay modal over whatever opens. */
  const closeHostDialog = () => {
    const dialog = dialogRequest?.trigger.closest("dialog");
    dialog?.dispatchEvent(new Event("cancel", { cancelable: true }));
    // Close now: a dialog the destination opens in this same update would render inside a modal one.
    dialog?.close();
  };
  /** Delivers a picked game to the chip's page; the field that asked keeps the reader where they are. */
  const pickGame = (scope: FindScope | null, result: RomLookupResult) => {
    // Apply's own field leaves the page once it holds a ROM or a declared check. That pick takes the
    // Apply route below, which asks before it resets the page.
    const fieldTakesPick = scope === "identify" || request?.trigger.isConnected;
    if (request?.deliver && request.scope === scope && fieldTakesPick) {
      request.deliver(result);
      // A dialog hands focus back itself as it closes.
      if (!dialogRequest) focusMainLanding();
      return;
    }
    const leaveFind = () => {
      closeHostDialog();
      focusMainLanding();
    };
    if (scope === "apply" || scope === "cheats") onApplyQuery?.(result, scope, leaveFind);
    else if (scope === "games") onGameQuery?.(result, leaveFind);
    else {
      leaveFind();
      onIdentifyQuery?.(result);
    }
  };
  /** What gets focus as the shell's Find closes: the field that asked, else its usual opener. */
  const returnFocusRef = (opener: RefObject<HTMLElement | null>) => (sheetRequest ? triggerRef : opener);
  return { clear, closeHostDialog, dialogRequest, pickGame, returnFocusRef, sheetRequest, triggerRef };
};

export { useScopedFind };
