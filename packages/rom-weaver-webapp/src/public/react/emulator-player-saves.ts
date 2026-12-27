import { useCallback, useEffect, useState } from "react";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import {
  addEmulatorRecentSave,
  clearEmulatorSavePreview,
  deleteEmulatorRecentSave,
  flushEmulatorPlayerSave,
  getRunningSaveId,
  listEmulatorRecentSaves,
  readEmulatorSave,
  readEmulatorSavePreview,
  replaceEmulatorSaveSram,
  setEmulatorSavePreview,
  type EmulatorRecentSave,
} from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_SAVES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import { PS2_CORE } from "./components/emulatorjs.ts";
import { takePlayerState } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";

type SavesContext = {
  saveId: string;
  fileName: string;
  core: string;
  frameRef: { readonly current: HTMLIFrameElement | null };
  resumeWith: (data: Uint8Array | undefined) => void;
  /** Mounts a fresh player, which reads the stored save. */
  onRestartWithSave: () => void;
  showToast: (text: string, undo?: () => void) => void;
  onFailed: (reason: unknown) => void;
};

type StoredSaves = { recent: EmulatorRecentSave[]; sram: Uint8Array | undefined };

/** The in-game saves of one game, and what the menu does with them. */
const usePlayerSaves = ({
  saveId,
  fileName,
  core,
  frameRef,
  resumeWith,
  onRestartWithSave,
  showToast,
  onFailed,
}: SavesContext) => {
  const localizer = useUiLocalizer();
  const [stored, setStored] = useState<StoredSaves>({ recent: [], sram: undefined });

  useEffect(() => {
    let current = true;
    const read = async () => {
      const runningId = getRunningSaveId(saveId);
      const [recent, record] = await Promise.all([listEmulatorRecentSaves(runningId), readEmulatorSave(runningId)]);
      if (current) setStored({ recent, sram: record?.sram });
    };
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ gameId: string }>).detail.gameId === saveId) void read().catch(onFailed);
    };
    window.addEventListener(EMULATOR_SAVES_CHANGED_EVENT, changed);
    // The player's newest save is stored before it is listed here.
    // A save that cannot be stored is reported, and the stored ones are still shown.
    void flushEmulatorPlayerSave(saveId).catch(onFailed).then(read).catch(onFailed);
    return () => {
      current = false;
      window.removeEventListener(EMULATOR_SAVES_CHANGED_EVENT, changed);
    };
  }, [onFailed, saveId]);

  /** Restarts the game from the stored save `data`. Resolves to what it replaced, an uploaded preview included. */
  const restartFrom = useCallback(
    async (data: Uint8Array, { preview, state }: { preview?: Uint8Array; state?: Uint8Array } = {}) => {
      await flushEmulatorPlayerSave(saveId);
      const previous = {
        preview: readEmulatorSavePreview(saveId),
        sram: (await readEmulatorSave(getRunningSaveId(saveId)))?.sram,
      };
      await replaceEmulatorSaveSram(saveId, data);
      if (preview) setEmulatorSavePreview(saveId, preview);
      else clearEmulatorSavePreview(saveId);
      resumeWith(state);
      onRestartWithSave();
      return previous;
    },
    [onRestartWithSave, resumeWith, saveId],
  );

  const pick = useCallback(
    async (data: Uint8Array) => {
      try {
        const taken = takePlayerState(frameRef.current);
        const place = taken && new Uint8Array(taken.data);
        const { preview, sram } = await restartFrom(data);
        const undo = sram && (() => void restartFrom(sram, { preview, state: place }).catch(onFailed));
        showToast(localizer.message("ui.player.restartedWithSave"), undo);
      } catch (reason) {
        onFailed(reason);
      }
    },
    [frameRef, localizer, onFailed, restartFrom, showToast],
  );

  const remove = useCallback(
    async ({ key, data, savedAt, copied }: EmulatorRecentSave) => {
      const runningId = getRunningSaveId(saveId);
      try {
        await deleteEmulatorRecentSave(runningId, key);
        showToast(localizer.message("ui.player.deletedSave"), () => {
          void addEmulatorRecentSave(runningId, { copied, data, savedAt }).catch(onFailed);
        });
      } catch (reason) {
        onFailed(reason);
      }
    },
    [localizer, onFailed, saveId, showToast],
  );

  const exportBytes = useCallback(
    (data: Uint8Array) => {
      const extension = core === PS2_CORE ? "ps2" : "srm";
      const blob = new Blob([new Uint8Array(data)], { type: "application/octet-stream" });
      const name = `${fileName.replace(/\.[^.]*$/, "")}.${extension}`;
      void triggerBrowserDownload(blob, name, { interactive: true }).catch(onFailed);
    },
    [core, fileName, onFailed],
  );

  /** Drops the oldest saves over the new limit at once, by listing the save in use again. */
  const keep = useCallback(() => {
    const inUse = stored.recent.find((save) => save.inUse);
    if (inUse) void addEmulatorRecentSave(getRunningSaveId(saveId), inUse, { onlyInUse: true }).catch(onFailed);
  }, [onFailed, saveId, stored.recent]);

  return { exportBytes, keep, pick, remove, ...stored };
};

type PlayerSaves = ReturnType<typeof usePlayerSaves>;

export type { PlayerSaves };
export { usePlayerSaves };
