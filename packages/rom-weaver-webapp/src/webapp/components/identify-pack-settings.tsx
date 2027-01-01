import { useEffect, useState } from "react";
import type { IdentifyPackGroupState } from "../../platform/browser/identify-packs.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

/**
 * Optional ROM databases are opt-in. An unticked group is never downloaded in
 * the background, but an identify run still fetches any single pack it needs on
 * demand - ticking a group only decides what is kept for offline use. Unticking
 * deletes what that group cached.
 */
const IdentifyPackSettings = () => {
  const localizer = useUiLocalizer();
  const [groups, setGroups] = useState<IdentifyPackGroupState[] | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void import("../../platform/browser/identify-packs.ts")
      .then(({ getIdentifyPackGroupState }) => getIdentifyPackGroupState())
      .then((state) => {
        if (active) setGroups(state);
      })
      .catch(() => {
        if (active) setGroups([]);
      });
    return () => {
      active = false;
    };
  }, []);
  if (!groups?.length) return null;
  // Ticking downloads the group now, at normal priority, because the user is
  // waiting on the choice they just made. Unticking removes it and its bytes.
  const toggle = async (group: IdentifyPackGroupState, wanted: boolean) => {
    setBusy((current) => ({ ...current, [group.id]: true }));
    setError(null);
    try {
      const { getIdentifyPackGroupState, installIdentifyPackGroup, setIdentifyPackGroupWanted } =
        await import("../../platform/browser/identify-packs.ts");
      if (wanted) {
        await installIdentifyPackGroup(group.id);
        setGroups(await getIdentifyPackGroupState());
      } else {
        setGroups(await setIdentifyPackGroupWanted(group.id, false));
      }
    } catch {
      setError(localizer.message("ui.settings.identifyPacksFailed", { label: group.label }));
    } finally {
      setBusy((current) => ({ ...current, [group.id]: false }));
    }
  };
  return (
    <section className="status-group">
      <h3 className="dlg-section-title">{localizer.message("ui.settings.identifyPacks")}</h3>
      <div className="settings-panel settings-panel-wide">
        <p className="identify-pack-note">{localizer.message("ui.settings.identifyPacksNote")}</p>
        <div className="setchecks">
          {groups.map((group) => (
            <label className="popt opt identify-pack-opt" key={group.id}>
              <input
                checked={group.wanted}
                disabled={busy[group.id] === true}
                onChange={(event) => void toggle(group, event.currentTarget.checked)}
                type="checkbox"
              />
              <span className="identify-pack-label">{group.label}</span>
              <span className="identify-pack-size">{localizer.formatBytes(group.sizeBytes)}</span>
            </label>
          ))}
        </div>
        {error ? <span className="validation bad">{error}</span> : null}
      </div>
    </section>
  );
};

export { IdentifyPackSettings };
