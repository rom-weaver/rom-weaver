import { type ReactNode, useCallback, useState } from "react";
import type { RomLookupResult } from "../../public/react/use-rom-lookup.ts";
import type { GameRouteView } from "./game-route-dialog.tsx";
import { createLazySource, LazyDialog } from "./lazy-part.tsx";

/** Loaded when a visitor first picks a game with no page in mind. */
const loadGameRouteDialog = () =>
  import("./game-route-dialog.tsx").then((module) => ({ default: module.GameRouteDialog }));
const GAME_ROUTE_DIALOG = createLazySource(loadGameRouteDialog);

type PickedGame = { leaveFind: () => void; result: RomLookupResult };

/** Asks whether a game picked with no page in mind goes to Apply or Identify, then opens that page. */
const useGameRoute = ({
  iconFor,
  onApply,
  onIdentify,
  onReload,
}: {
  iconFor: (view: GameRouteView) => ReactNode;
  /** MUST call `leaveFind` before it opens Apply, and not at all if the reader declines a reset. */
  onApply: (result: RomLookupResult, scope: "apply", leaveFind: () => void) => void;
  onIdentify: (result: RomLookupResult) => void;
  onReload: () => void;
}) => {
  const [picked, setPicked] = useState<PickedGame | null>(null);
  const ask = useCallback((result: RomLookupResult, leaveFind: () => void) => setPicked({ leaveFind, result }), []);
  const cancel = useCallback(() => setPicked(null), []);
  const open = (view: GameRouteView, { leaveFind, result }: PickedGame) => {
    cancel();
    if (view === "patcher") {
      onApply(result, "apply", leaveFind);
      return;
    }
    leaveFind();
    onIdentify(result);
  };
  const dialog = picked ? (
    <LazyDialog area="game-route" onClose={cancel} onReload={onReload} source={GAME_ROUTE_DIALOG}>
      {(GameRouteDialog) => (
        <GameRouteDialog
          iconFor={iconFor}
          onCancel={cancel}
          onChoose={(view) => open(view, picked)}
          result={picked.result}
        />
      )}
    </LazyDialog>
  ) : null;
  return { ask, dialog };
};

export { useGameRoute };
