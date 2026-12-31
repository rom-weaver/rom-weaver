import type { SaveSyncConflict, SaveSyncQuestion } from "../../lib/remote/save-sync-state.ts";
import { Modal } from "./components/ds/modal.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const Conflict = ({ conflict }: { conflict: SaveSyncConflict }) => {
  const localizer = useUiLocalizer();
  const game = conflict.name ?? conflict.saveId?.slice(0, 8) ?? "";
  const label = {
    settings: () => localizer.message("ui.saveSync.conflictSettings"),
    sram: () => localizer.message("ui.saveSync.conflictSram", { game }),
    state: () => localizer.message("ui.saveSync.conflictState", { game, slot: conflict.slot ?? 1 }),
  }[conflict.part]();
  return (
    <li>
      {label}
      {conflict.serverChangedAt === null ? null : (
        <span className="rfb-note">
          {" "}
          {localizer.message("ui.saveSync.conflictServerTime", {
            date: new Date(conflict.serverChangedAt).toLocaleString(),
          })}
        </span>
      )}
    </li>
  );
};

/** One choice for every file listed. Closing the dialog changes nothing. */
const SaveSyncDialog = ({ question }: { question: SaveSyncQuestion }) => {
  const localizer = useUiLocalizer();
  const { answer, conflicts } = question;
  return (
    <Modal
      onClose={() => answer("later")}
      open
      title={localizer.message("ui.saveSync.conflictTitle")}
      variant="server-files-modal"
    >
      <div className="rfb-stack">
        <p className="rfb-note">{localizer.message("ui.saveSync.conflictNote")}</p>
        <ul>
          {conflicts.map((conflict) => (
            <Conflict conflict={conflict} key={conflict.key} />
          ))}
        </ul>
        <div className="emulator-saves-actions">
          <button className="btn" type="button" onClick={() => answer("device")}>
            {localizer.message("ui.saveSync.keepDevice")}
          </button>
          <button className="btn" type="button" onClick={() => answer("server")}>
            {localizer.message("ui.saveSync.keepServer")}
          </button>
          <button className="btn ghost" type="button" onClick={() => answer("later")}>
            {localizer.message("ui.saveSync.later")}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default SaveSyncDialog;
