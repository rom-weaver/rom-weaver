import { useEffect, useState } from "react";
import { isSaveSyncEnabled } from "../../lib/remote/save-sync-state.ts";
import { getSaveTargetCore } from "./components/emulatorjs.ts";

type LaunchTarget = { core: string; platform: string | undefined; fileName: string; saveId: string };

/** Loaded only with sync on. A failure to load it MUST NOT stop the game. */
const reconcileRemoteLaunch = async ({ core, platform, fileName, saveId }: LaunchTarget): Promise<void> => {
  if (!isSaveSyncEnabled()) return;
  try {
    const { syncRemoteSavesOnLaunch } = await import("../../storage/browser/remote-save-sync.ts");
    await syncRemoteSavesOnLaunch({ core: getSaveTargetCore(core, platform), name: fileName, saveId });
  } catch (error) {
    console.warn("[save-sync] could not sync before the game started", error);
  }
};

/**
 * Brings a game's saves up to date before its player mounts, whatever made it current.
 * `syncing` is true until then, and the player MUST NOT start before it is false.
 */
const useRemoteLaunchSync = ({
  entryId,
  core,
  platform,
  fileName,
  saveId,
}: {
  entryId: string | undefined;
  core: string | null | undefined;
  platform: string | undefined;
  fileName: string | undefined;
  saveId: string | undefined;
}) => {
  const [readyId, setReadyId] = useState<string>();
  const [markedId, setMarkedId] = useState<string>();
  const known = Boolean(entryId && core && saveId);
  const isNew = entryId !== readyId && entryId !== markedId;
  const syncing = known && isNew && isSaveSyncEnabled();
  // A later change MUST NOT take a started player away. A closed game is synced again when it comes back.
  if (known && !syncing && readyId !== entryId) setReadyId(entryId);
  if (!entryId && readyId) setReadyId(undefined);
  if (markedId && readyId === markedId) setMarkedId(undefined);
  useEffect(() => {
    if (!(syncing && entryId && core && saveId)) return undefined;
    let current = true;
    void reconcileRemoteLaunch({ core, platform, fileName: fileName ?? saveId, saveId }).then(() => {
      if (current) setReadyId(entryId);
    });
    return () => {
      current = false;
    };
  }, [syncing, entryId, core, platform, fileName, saveId]);
  /** Holds the player on `check` and on the sync alike. */
  const gate = <T extends { checking: boolean }>(check: T): T => ({ ...check, checking: check.checking || syncing });
  /** `markSynced` marks an entry as synced, so no sync runs for it. */
  /** `syncedSaveId` is undefined until the sync finishes. */
  return { gate, markSynced: setMarkedId, syncedSaveId: syncing ? undefined : saveId, syncing };
};

export { reconcileRemoteLaunch, useRemoteLaunchSync };
