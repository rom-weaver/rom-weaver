import { useUiLocalizer } from "./settings-context.tsx";

/** Says why the player has not started yet. */
const RemoteLaunchNotice = ({ syncing }: { syncing: boolean }) => {
  const localizer = useUiLocalizer();
  return syncing ? (
    <p className="identify-pack-note" role="status">
      {localizer.message("ui.saveSync.syncing")}
    </p>
  ) : null;
};

export { RemoteLaunchNotice };
