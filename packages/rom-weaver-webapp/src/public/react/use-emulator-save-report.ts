import { type RefObject, useEffect, useState } from "react";
import {
  clearPendingTestSave,
  type PendingTestSave,
  readPendingTestSaves,
} from "../../storage/browser/emulator-saves.ts";
import { bytesEqual } from "../../lib/bytes-equal.ts";
import type { createEmulatorGameIdentity } from "./components/emulator-document.ts";
import { type PlayerMessage, readPlayerMessage } from "./emulator-player-message.ts";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import type { useUiLocalizer } from "./settings-context.tsx";

type SaveLoadStatus = "failed" | "loaded" | undefined;

type SaveWarnings = { gameId: string; list: readonly string[]; revision: number };

/** Clears a held GameCube save once the player has put it on the card, unless another save took its slot. */
const clearPlacedCardSave = async (placed: PendingTestSave) => {
  const held = (await readPendingTestSaves()).find((save) => save.slot === placed.slot);
  if (held?.fileName !== placed.fileName || !bytesEqual(held.bytes, placed.bytes)) return;
  await clearPendingTestSave(placed.slot);
};

/** How the player's load of its save ended, when the message is about that. */
const readSaveLoadStatus = (message: PlayerMessage | undefined): "failed" | "loaded" | undefined => {
  if (message?.kind === "sram-loaded") return "loaded";
  return message?.kind === "sram-load-failed" ? "failed" : undefined;
};

const loadedSaveMessage = (
  game: EmulatorSessionEntry | null,
  isPreview: boolean,
  localizer: ReturnType<typeof useUiLocalizer>,
) => {
  if (!isPreview) return "Save loaded and game restarted. Check the game's Continue menu.";
  return localizer.message(game?.core === "dolphin" ? "ui.test.save.cardPreview" : "ui.test.save.preview");
};

/** The save offer reports the restarts it makes, except when the player could not take the save. */
const isReportedByOffer = (
  isOfferRestart: boolean,
  { isPreviewOnly, saveLoadStatus }: { isPreviewOnly: boolean; saveLoadStatus: "failed" | "loaded" | undefined },
) => isOfferRestart && !isPreviewOnly && saveLoadStatus !== "failed";

/** What the player still has to say, or has said, about its load of the save. */
const saveLoadText = (
  status: SaveLoadStatus,
  game: EmulatorSessionEntry | null,
  isPreview: boolean,
  localizer: ReturnType<typeof useUiLocalizer>,
) => {
  if (status === "loaded") return loadedSaveMessage(game, isPreview, localizer);
  if (status === "failed") return "EmulatorJS could not load the save bytes. Try a save made by this game.";
  return "Waiting for EmulatorJS to load the save bytes.";
};

/** Follows how the current game's player loads its save, and says what the visitor should know about that save. */
const useEmulatorSaveReport = ({
  currentGame,
  currentGameId,
  currentIdentity,
  heldCardSaveRef,
  iframeRef,
  localizer,
  savePreviewRevision,
  setPendingSave,
}: {
  currentGame: EmulatorSessionEntry | null;
  currentGameId: string | null;
  currentIdentity: ReturnType<typeof createEmulatorGameIdentity> | null;
  /** A held GameCube save that the player has not put on the card yet. */
  heldCardSaveRef: { current: PendingTestSave | undefined };
  iframeRef: RefObject<HTMLIFrameElement | null>;
  localizer: ReturnType<typeof useUiLocalizer>;
  savePreviewRevision: number;
  setPendingSave: (save: PendingTestSave) => void;
}) => {
  // The game whose dropped save plays as a preview, so its in-game progress is not stored.
  const [previewOnlyGameId, setPreviewOnlyGameId] = useState<string>();
  // What converting the loaded save left out or could not check, in the engine's words.
  const [saveWarnings, setSaveWarnings] = useState<SaveWarnings>();
  const [saveLoadResult, setSaveLoadResult] = useState<{
    gameName: string;
    revision: number;
    status: "loaded" | "failed";
  }>();
  const [dismissedSaveMessage, setDismissedSaveMessage] = useState<string>();
  const [offerRestart, setOfferRestart] = useState<string>();
  useEffect(() => {
    if (!currentIdentity) return undefined;
    if (!savePreviewRevision) return undefined;
    const handleSaveLoad = (event: MessageEvent<unknown>) => {
      const message = readPlayerMessage(event, iframeRef.current, currentIdentity.saveId);
      const status = readSaveLoadStatus(message);
      if (!status) return;
      // Only a GameCube player can tell whether its card already has the save.
      if (message?.preview === true) setPreviewOnlyGameId(currentGameId ?? undefined);
      const cardSave = heldCardSaveRef.current;
      heldCardSaveRef.current = undefined;
      if (cardSave && status === "loaded") void clearPlacedCardSave(cardSave).catch(() => undefined);
      else if (cardSave) setPendingSave(cardSave);
      setSaveLoadResult({ gameName: currentIdentity.gameName, revision: savePreviewRevision, status });
    };
    window.addEventListener("message", handleSaveLoad);
    return () => window.removeEventListener("message", handleSaveLoad);
  }, [currentGameId, currentIdentity, heldCardSaveRef, iframeRef, savePreviewRevision, setPendingSave]);
  const shownSaveWarnings =
    savePreviewRevision && saveWarnings?.gameId === currentGame?.id && saveWarnings?.revision === savePreviewRevision
      ? saveWarnings.list
      : undefined;
  const saveLoadStatus =
    saveLoadResult?.gameName === currentIdentity?.gameName && saveLoadResult?.revision === savePreviewRevision
      ? saveLoadResult.status
      : undefined;
  // The status is part of the key, so a failure still shows after the visitor dismisses the wait.
  const saveMessageKey = `${currentGame?.id}:${savePreviewRevision}:${saveLoadStatus}`;
  const isPreviewOnly = previewOnlyGameId === currentGame?.id;
  const showSaveMessage =
    savePreviewRevision > 0 &&
    dismissedSaveMessage !== saveMessageKey &&
    !isReportedByOffer(offerRestart === `${currentGame?.id}:${savePreviewRevision}`, { isPreviewOnly, saveLoadStatus });
  return {
    /** The save offer is about to restart the game with the save it stored, and reports that itself. */
    expectOfferRestart: (entryId: string) => {
      setPreviewOnlyGameId(undefined);
      setOfferRestart(`${entryId}:${savePreviewRevision + 1}`);
    },
    saveLoadStatus,
    saveMessage: showSaveMessage
      ? {
          dismiss: () => setDismissedSaveMessage(saveMessageKey),
          status: saveLoadStatus,
          text: saveLoadText(saveLoadStatus, currentGame, isPreviewOnly, localizer),
        }
      : undefined,
    setPreviewOnlyGameId,
    setSaveWarnings,
    shownSaveWarnings,
  };
};

export { type SaveLoadStatus, type SaveWarnings, useEmulatorSaveReport };
