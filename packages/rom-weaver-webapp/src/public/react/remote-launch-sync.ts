import { isSaveSyncEnabled } from "../../lib/remote/save-sync-state.ts";
import { createEmulatorGameIdentity } from "./components/emulator-document.ts";

/** Loaded only with sync on. A failure to load it MUST NOT stop the game. */
const reconcileRemoteLaunch = async ({
  core,
  fileName,
  saveId,
}: {
  core: string;
  fileName: string;
  saveId: string;
}): Promise<void> => {
  if (!isSaveSyncEnabled()) return;
  try {
    const { syncRemoteSavesOnLaunch } = await import("../../storage/browser/remote-save-sync.ts");
    await syncRemoteSavesOnLaunch({ core, name: fileName, saveId });
  } catch (error) {
    console.warn("[save-sync] could not sync before the game started", error);
  }
};

/** Syncs the saves of an entry kept for Test, then says whether it is still the one to start. */
const syncEntryBeforeLaunch = async (
  { checksum, core, fileName }: { checksum?: string; core?: string; fileName: string },
  isStillWanted: () => boolean,
): Promise<boolean> => {
  if (checksum && core) {
    const { saveId } = createEmulatorGameIdentity({ checksum, core, fileName });
    await reconcileRemoteLaunch({ core, fileName, saveId });
  }
  return isStillWanted();
};

export { reconcileRemoteLaunch, syncEntryBeforeLaunch };
