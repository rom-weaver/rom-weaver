import { useCallback, useState } from "react";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import type { MenuTab } from "./emulator-menu-features.ts";
import type { MenuOpener } from "./emulator-player-buttons.tsx";

const OPENER_TABS: Record<MenuOpener, MenuTab> = {
  cheats: "cheats",
  controls: "controls",
  load: "states",
  menu: "play",
};

/**
 * Which section of the menu is open, and what the last player said the menu holds. A new player (`playerKey`) starts
 * with the menu closed; the settings stay, so the menu of a stopped game can still show them.
 */
const usePlayerMenu = (playerKey: string, saveId: string) => {
  const [open, setOpen] = useState<{ tab: MenuTab; opener: MenuOpener; playerKey: string }>();
  const [frameData, setFrameData] = useState<{ saveId: string; data: PlayerMenuData }>();
  return {
    close: useCallback(() => setOpen(undefined), []),
    data: frameData?.saveId === saveId ? frameData.data : undefined,
    menu: open?.playerKey === playerKey ? open : undefined,
    open: useCallback(
      (opener: MenuOpener, tab = OPENER_TABS[opener]) => setOpen({ opener, playerKey, tab }),
      [playerKey],
    ),
    setData: useCallback((data: PlayerMenuData) => setFrameData({ data, saveId }), [saveId]),
  };
};

type PlayerMenuState = ReturnType<typeof usePlayerMenu>;

export type { PlayerMenuState };
export { usePlayerMenu };
