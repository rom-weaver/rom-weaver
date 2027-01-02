import type { ReactNode } from "react";
import { createLogger } from "../../lib/logging.ts";
import { Modal } from "../../public/react/components/ds/modal.tsx";
import { SelectionTree } from "../../public/react/components/ds/selection.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { RomLookupResult } from "../../public/react/use-rom-lookup.ts";

const logger = createLogger("game-route-dialog");

/** The pages that take a game with no file behind it. */
type GameRouteView = "identify" | "patcher";

const GAME_ROUTES = [
  { label: "ui.drop.choicePatch", note: "ui.find.gameRouteApply", view: "patcher" },
  { label: "ui.drop.choiceIdentify", note: "ui.find.gameRouteIdentify", view: "identify" },
] as const;

/** Asks where a game picked in Find goes, with the look of the dialog that asks the same about a file. */
const GameRouteDialog = ({
  iconFor,
  onCancel,
  onChoose,
  result,
}: {
  iconFor?: (view: GameRouteView) => ReactNode;
  onCancel: () => void;
  onChoose: (view: GameRouteView) => void;
  result: RomLookupResult;
}) => {
  const localizer = useUiLocalizer();
  return (
    <Modal
      onClose={onCancel}
      open
      subtitle={result.identification.matches[0]?.name}
      title={localizer.message("ui.find.gameRouteTitle")}
      variant="select-modal route-modal"
    >
      <SelectionTree
        items={GAME_ROUTES.map(({ label, note, view }) => ({
          icon: iconFor?.(view),
          id: view,
          name: localizer.message(label),
          note: localizer.message(note),
          selectable: true,
        }))}
        onSelect={(id) => {
          logger.debug("picked game routed", { view: id });
          onChoose(id as GameRouteView);
        }}
      />
    </Modal>
  );
};

export { GameRouteDialog, type GameRouteView };
