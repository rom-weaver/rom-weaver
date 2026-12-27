import { useCallback, useEffect, useState } from "react";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import {
  addEmulatorRecentSave,
  deleteEmulatorRecentSave,
  flushEmulatorPlayerSave,
  listEmulatorRecentSaves,
  readEmulatorSave,
  replaceEmulatorSaveSram,
  setEmulatorRecentSaveLimit,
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
      const [recent, record] = await Promise.all([listEmulatorRecentSaves(saveId), readEmulatorSave(saveId)]);
      if (current) setStored({ recent, sram: record?.sram });
    };
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ gameId: string }>).detail.gameId === saveId) void read().catch(onFailed);
    };
    window.addEventListener(EMULATOR_SAVES_CHANGED_EVENT, changed);
    // The player's newest save is stored before it is listed here.
    void flushEmulatorPlayerSave(saveId).then(read).catch(onFailed);
    return () => {
      current = false;
      window.removeEventListener(EMULATOR_SAVES_CHANGED_EVENT, changed);
    };
  }, [onFailed, saveId]);

  /** Restarts the game from `data`. Resolves to what it replaced. */
  const restartFrom = useCallback(
    async (data: Uint8Array, state: Uint8Array | undefined) => {
      await flushEmulatorPlayerSave(saveId);
      const previous = (await readEmulatorSave(saveId))?.sram;
      await replaceEmulatorSaveSram(saveId, data);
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
        const previous = await restartFrom(data, undefined);
        const undo = previous && (() => void restartFrom(previous, place).catch(onFailed));
        showToast(localizer.message("ui.player.restartedWithSave"), undo);
      } catch (reason) {
        onFailed(reason);
      }
    },
    [frameRef, localizer, onFailed, restartFrom, showToast],
  );

  const remove = useCallback(
    async ({ key, data, savedAt, copied }: EmulatorRecentSave) => {
      try {
        await deleteEmulatorRecentSave(saveId, key);
        showToast(localizer.message("ui.player.deletedSave"), () => {
          void addEmulatorRecentSave(saveId, { copied, data, savedAt }).catch(onFailed);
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
  const keep = useCallback(
    (limit: number) => {
      setEmulatorRecentSaveLimit(limit);
      const inUse = stored.recent.find((save) => save.inUse);
      if (inUse) void addEmulatorRecentSave(saveId, inUse, { onlyInUse: true }).catch(onFailed);
    },
    [onFailed, saveId, stored.recent],
  );

  return { exportBytes, keep, pick, remove, ...stored };
};

type PlayerSaves = ReturnType<typeof usePlayerSaves>;

export type { PlayerSaves };
export { usePlayerSaves };
