import { useCallback, useRef, type RefObject } from "react";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import {
  deleteEmulatorStateSlot,
  listEmulatorStateSlots,
  readEmulatorStateSlotData,
  saveEmulatorStateSlot,
  type EmulatorStateSlot,
  type EmulatorStopState,
} from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATE_SLOTS } from "../../storage/browser/emulator-state-slots.ts";
import type { EmulatorPlayerCommand } from "./components/emulator-player-controls.ts";
import { takePlayerState } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** The first free slot. With none free, the one written last, which Save then replaces. */
const nextStateSlot = (slots: readonly EmulatorStateSlot[]) => {
  const used = new Set(slots.map(({ slot }) => slot));
  for (let slot = 1; slot <= EMULATOR_STATE_SLOTS; slot += 1) if (!used.has(slot)) return slot;
  return slots.reduce((newest, slot) => ((slot.savedAt ?? 0) > (newest.savedAt ?? 0) ? slot : newest)).slot;
};

type StateActionContext = {
  frameRef: RefObject<HTMLIFrameElement | null>;
  saveId: string;
  fileName: string;
  storageEnabled: boolean;
  /** The slot the player picked for the next Save. */
  chosenSlot: number | undefined;
  onSaved: () => void;
  /** The "Save State Location" setting asks for a file instead of a slot. */
  downloads: boolean;
  /** Set while the game has no player; loading then starts one at that place. */
  stopped: boolean;
  resumeWith: (data: Uint8Array) => void;
  send: (command: EmulatorPlayerCommand, value?: unknown, focus?: boolean) => void;
  showToast: (text: string, undo?: () => void) => void;
  onSlotsChanged: () => void;
  onFailed: (reason: unknown) => void;
};

/** Save, Load, Delete and Restart, each with a message that can undo it where there is something to undo. */
const usePlayerStateActions = ({
  frameRef,
  saveId,
  fileName,
  storageEnabled,
  chosenSlot,
  onSaved,
  downloads,
  stopped,
  resumeWith,
  send,
  showToast,
  onSlotsChanged,
  onFailed,
}: StateActionContext) => {
  const localizer = useUiLocalizer();
  // The save that waits for the frame's state, and what its slot held before.
  const savingRef = useRef<{ undo?: () => void; replaced?: boolean }>(undefined);

  /** Puts the game back where `takePlayerState` found it. */
  const returnTo = useCallback(() => {
    const before = takePlayerState(frameRef.current);
    if (!before) return undefined;
    return () =>
      frameRef.current?.contentWindow?.postMessage(
        { data: before.data, gameId: saveId, kind: "load-state", source: "rom-weaver-emulator" },
        "*",
      );
  }, [frameRef, saveId]);

  const baseName = fileName.replace(/\.[^.]*$/, "");
  const download = useCallback(
    (data: Uint8Array, name: string) => {
      const blob = new Blob([new Uint8Array(data)], { type: "application/octet-stream" });
      void triggerBrowserDownload(blob, name, { interactive: true }).catch(onFailed);
    },
    [onFailed],
  );

  /** Saves to `slot`, or where the Save button points. */
  const save = useCallback(
    async (slot?: number) => {
      // A state bound for a file needs no storage.
      if (slot === undefined && downloads) return send("download-state");
      if (!storageEnabled) return showToast(localizer.message("ui.player.storageOff"));
      if (savingRef.current) return undefined;
      savingRef.current = {};
      try {
        const target = slot ?? chosenSlot ?? nextStateSlot(await listEmulatorStateSlots(saveId));
        const previous = await readEmulatorStateSlotData(saveId, target);
        const restore = async () => {
          if (previous) {
            await saveEmulatorStateSlot({
              ...previous,
              gameId: saveId,
              gameName: saveId,
              label: fileName,
              slot: target,
            });
          } else await deleteEmulatorStateSlot(saveId, target);
          onSlotsChanged();
        };
        savingRef.current = { replaced: Boolean(previous), undo: () => void restore().catch(onFailed) };
        send("save-state", target);
        onSaved();
      } catch (reason) {
        savingRef.current = undefined;
        onFailed(reason);
      }
      return undefined;
    },
    [
      chosenSlot,
      downloads,
      fileName,
      localizer,
      onFailed,
      onSaved,
      onSlotsChanged,
      saveId,
      send,
      showToast,
      storageEnabled,
    ],
  );

  /** The frame answered a Save that goes to a file. */
  const downloadTaken = useCallback(
    (data: Uint8Array) => {
      download(data, `${baseName}.state`);
      showToast(localizer.message("ui.player.stateDownloaded", { fileName: `${baseName}.state` }));
    },
    [baseName, download, localizer, showToast],
  );

  /** The frame stored the state, or could not. */
  const stateStored = useCallback(
    (slot: number, ok: boolean) => {
      const saving = savingRef.current;
      savingRef.current = undefined;
      if (!ok) return showToast(localizer.message("ui.player.stateFailed"));
      const id = saving?.replaced ? "ui.player.replacedSlot" : "ui.player.savedSlot";
      return showToast(localizer.message(id, { slot }), saving?.undo);
    },
    [localizer, showToast],
  );
  const saveFailed = useCallback(() => {
    savingRef.current = undefined;
  }, []);

  const load = useCallback(
    (slot: unknown, focus?: boolean) => {
      const undo = returnTo();
      send("load-state", slot, focus);
      showToast(localizer.message("ui.player.loadedSlot", { slot: Number(slot) }), undo);
    },
    [localizer, returnTo, send, showToast],
  );
  const restart = useCallback(() => {
    const undo = returnTo();
    send("restart");
    showToast(localizer.message("ui.player.restarted"), undo);
  }, [localizer, returnTo, send, showToast]);
  /** Loads a state the page holds: the stop state or a file. */
  const loadData = useCallback(
    (data: Uint8Array, message: string) => {
      if (stopped) return resumeWith(data);
      const undo = returnTo();
      frameRef.current?.contentWindow?.postMessage(
        { data, gameId: saveId, kind: "load-state", source: "rom-weaver-emulator" },
        "*",
      );
      return showToast(message, undo);
    },
    [frameRef, resumeWith, returnTo, saveId, showToast, stopped],
  );
  const loadSlot = useCallback(
    (slot: number, focus?: boolean) => {
      if (!stopped) return load(slot, focus);
      return void readEmulatorStateSlotData(saveId, slot)
        .then((state) => {
          if (state) resumeWith(state.data);
        })
        .catch(onFailed);
    },
    [load, onFailed, resumeWith, saveId, stopped],
  );
  const loadStopState = useCallback(
    (state: Pick<EmulatorStopState, "data">) => loadData(state.data, localizer.message("ui.player.loadedStopped")),
    [loadData, localizer],
  );
  const loadFile = useCallback(
    (file: File) =>
      void file
        .arrayBuffer()
        .then((buffer) =>
          loadData(new Uint8Array(buffer), localizer.message("ui.player.loadedFile", { fileName: file.name })),
        )
        .catch(onFailed),
    [loadData, localizer, onFailed],
  );
  const downloadSlot = useCallback(
    (slot: number) =>
      void readEmulatorStateSlotData(saveId, slot)
        .then((state) => {
          if (state) download(state.data, `${baseName}.slot${slot}.state`);
        })
        .catch(onFailed),
    [baseName, download, onFailed, saveId],
  );
  const deleteSlot = useCallback(
    async (slot: number) => {
      try {
        const previous = await readEmulatorStateSlotData(saveId, slot);
        await deleteEmulatorStateSlot(saveId, slot);
        onSlotsChanged();
        const restore = async () => {
          if (!previous) return;
          await saveEmulatorStateSlot({ ...previous, gameId: saveId, gameName: saveId, label: fileName, slot });
          onSlotsChanged();
        };
        showToast(localizer.message("ui.player.deletedSlot", { slot }), () => void restore().catch(onFailed));
      } catch (reason) {
        onFailed(reason);
      }
    },
    [fileName, localizer, onFailed, onSlotsChanged, saveId, showToast],
  );
  return {
    deleteSlot,
    downloadSlot,
    downloadTaken,
    load,
    loadFile,
    loadSlot,
    loadStopState,
    restart,
    save,
    saveFailed,
    stateStored,
  };
};

type PlayerStateActions = ReturnType<typeof usePlayerStateActions>;

export type { PlayerStateActions };
export { nextStateSlot, usePlayerStateActions };
