import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { MenuTiles, type MenuTile } from "./emulator-menu-tiles.tsx";
import type { SlotSize } from "../../storage/browser/emulator-state-slots.ts";
import type { PlayerSaves } from "./emulator-player-saves.ts";
import { formatAge } from "./emulator-save-age.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const MenuSaves = ({
  saves,
  hasList,
  size,
  onCopySlot,
  onClose,
}: {
  saves: PlayerSaves;
  /** Cores whose saves are a shared card or folders keep no list. */
  hasList: boolean;
  size: SlotSize;
  /** Holds the copies from other versions of the game. */
  onCopySlot: (element: HTMLElement | null) => void;
  onClose: (focusGame?: boolean) => void;
}) => {
  const localizer = useUiLocalizer();
  // Read once: the ages are those of the moment the section opened.
  const [now] = useState(Date.now);
  const tiles: MenuTile[] = saves.recent.map((save) => {
    const date = new Date(save.savedAt);
    const time = date.toLocaleTimeString(localizer.locale, { hour: "numeric", minute: "2-digit" });
    const name = save.inUse ? localizer.message("ui.player.inUse") : time;
    const tools: MenuTile["tools"] = [
      {
        icon: Download,
        key: "export",
        label: localizer.message("ui.player.export"),
        onClick: () => saves.exportBytes(save.data),
      },
    ];
    if (!save.inUse) {
      tools.push({
        icon: Trash2,
        key: "delete",
        label: localizer.message("ui.player.delete"),
        onClick: () => void saves.remove(save),
      });
    }
    return {
      detail: save.copied
        ? localizer.message("ui.player.copied")
        : formatAge(save.savedAt, now, localizer.locale, "short"),
      key: save.key,
      marked: save.inUse,
      name,
      onPick: (fromPointer) => {
        void saves.pick(save.data);
        onClose(fromPointer);
      },
      pickLabel: localizer.message("ui.player.restartWithSave", { time }),
      placeholder: date.toLocaleDateString(localizer.locale, { day: "numeric", month: "short" }),
      tools,
    };
  });
  const list = () => {
    if (!hasList) {
      return (
        <p>
          {localizer.message("ui.player.noSaveList")}
          {saves.sram ? ` (${formatByteSize(saves.sram.byteLength)})` : ""}
        </p>
      );
    }
    if (!tiles.length) return <p>{localizer.message("ui.player.noSaves")}</p>;
    return (
      <>
        <p>{localizer.message("ui.player.savesIntro")}</p>
        <MenuTiles size={size} tiles={tiles} />
      </>
    );
  };
  return (
    <>
      {list()}
      <div ref={onCopySlot} />
    </>
  );
};

export { MenuSaves };
