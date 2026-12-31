import { ModalShell } from "../../public/react/components/ds/modal.tsx";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { FindAction, FindEntry, FindSources } from "../find-index.ts";
import { FindPalette } from "./find-palette.tsx";
import type { useScopedFind } from "./use-find-request.ts";

/** Find over another dialog, for a search field inside one. */
const FindDialog = ({
  find,
  localizer,
  onAction,
  sources,
}: {
  find: ReturnType<typeof useScopedFind>;
  localizer: Localizer;
  onAction: (action: FindAction, entry: FindEntry) => void;
  sources: Omit<FindSources, "localizer">;
}) => {
  if (!find.dialogRequest) return null;
  return (
    <ModalShell onBackdrop={find.clear} open variant="find-modal">
      <FindPalette
        embedded
        localizer={localizer}
        onAction={onAction}
        onClose={find.clear}
        onLeave={find.closeHostDialog}
        onPick={find.pickGame}
        open
        request={find.dialogRequest}
        sources={sources}
        triggerRef={find.triggerRef}
      />
    </ModalShell>
  );
};

export { FindDialog };
