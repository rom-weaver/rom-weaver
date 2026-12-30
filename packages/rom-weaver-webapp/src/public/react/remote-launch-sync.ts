import { useEffect, useState } from "react";
import { isSaveSyncEnabled } from "../../lib/remote/save-sync-state.ts";

type LaunchTarget = { core: string; fileName: string; saveId: string };

/** Loaded only with sync on. A failure to load it MUST NOT stop the game. */
const reconcileRemoteLaunch = async ({ core, fileName, saveId }: LaunchTarget): Promise<void> => {
  if (!isSaveSyncEnabled()) return;
  try {
    const { syncRemoteSavesOnLaunch } = await import("../../storage/browser/remote-save-sync.ts");
    await syncRemoteSavesOnLaunch({ core, name: fileName, saveId });
  } catch (error) {
    console.warn("[save-sync] could not sync before the game started", error);
  }
};

/**
 * Brings a game's saves up to date before its player mounts, whatever made it current. `syncing` is true until then,
 * and the player MUST NOT start before it is false. A game that has started is not synced again, as its player holds
 * the save in memory.
 */
const useRemoteLaunchSync = ({
  entryId,
  core,
  fileName,
  saveId,
}: {
  entryId: string | undefined;
  core: string | null | undefined;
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
    void reconcileRemoteLaunch({ core, fileName: fileName ?? saveId, saveId }).then(() => {
      if (current) setReadyId(entryId);
    });
    return () => {
      current = false;
    };
  }, [syncing, entryId, core, fileName, saveId]);
  /** Holds the player on `check` and on the sync alike. */
  const gate = <T extends { checking: boolean }>(check: T): T => ({ ...check, checking: check.checking || syncing });
  /** `markSynced` is for a load that already synced, before it made its entry current. */
  /** `syncedSaveId` waits too, for what reads the stored save beside the player. */
  return { gate, markSynced: setMarkedId, syncedSaveId: syncing ? undefined : saveId, syncing };
};

export { reconcileRemoteLaunch, useRemoteLaunchSync };
