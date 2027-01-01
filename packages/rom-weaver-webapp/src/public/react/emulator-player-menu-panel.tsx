import { useEffect, useRef, useState, type ReactNode } from "react";
import type { EmulatorStateSlot } from "../../storage/browser/emulator-saves.ts";
import {
  emulatorSystemLabel,
  emulatorSettingsScopeFor,
  type EmulatorAspectRatio,
  type ResolvedEmulatorSettings,
} from "../../storage/browser/emulator-settings-schema.ts";
import { setEmulatorAspectRatio } from "../../storage/browser/emulator-settings.ts";
import type { EmulatorPlayerCommand, EmulatorPlayerState } from "./components/emulator-player-controls.ts";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { coreKeepsSaveList } from "./components/emulatorjs.ts";
import { CheatsEditor } from "./emulator-menu-cheats.tsx";
import { ControlsEditor } from "./emulator-menu-controls.tsx";
import { type MenuContext, MENU_TABS, menuRows, type MenuScope, type MenuTab } from "./emulator-menu-features.ts";
import { MenuSaves } from "./emulator-menu-saves.tsx";
import { MenuStates, type StopPlace } from "./emulator-menu-states.tsx";
import type { PlayerStateActions } from "./emulator-player-actions.ts";
import { EmulatorPlayerMenu } from "./emulator-player-menu.tsx";
import { hasAnalogPad, padSystem } from "./emulator-pad-layouts.ts";
import { changePadPreferences, usePadPreferences } from "./emulator-pad-preferences.ts";
import { usePlayerPreferences } from "./emulator-player-preferences.ts";
import { usePlayerSaves } from "./emulator-player-saves.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** What the menu needs of the loaded game, beyond what its player reports. */
type MenuGame = {
  saveId: string;
  /** The ROM's SHA-1, which keys per-game settings even when the save ID is shared. */
  checksum: string;
  fileName: string;
  /** The platform the ROM was identified as, which names its cheat database. */
  platform?: string;
  core: string;
  /** The aspect ratio the running player launched with; changing it needs a restart. */
  launchedAspectRatio: EmulatorAspectRatio;
  /** A Wii disc, which plays on the same core as a GameCube disc. */
  wii?: boolean;
  /** Where this game's stop state is stored. */
  stopKey: string | undefined;
  heldPlace: StopPlace | undefined;
  frameRef: { readonly current: HTMLIFrameElement | null };
  /** Shares the running game with a friend. Only the alpha tools have it. */
  netplay?: { isHosting: boolean; toggle: () => void };
  resumeWith: (data: Uint8Array | undefined, options?: { restarts?: boolean }) => void;
  onRestartWithSave: () => void;
  onImportSave: (file: File) => void;
  onCopySlot: (element: HTMLElement | null) => void;
  showToast: (text: string, undo?: () => void, slot?: number) => void;
};

type PlayerMenuPanelProps = {
  game: MenuGame;
  tab: MenuTab;
  onTabChange: (tab: MenuTab) => void;
  onClose: (focusGame?: boolean) => void;
  data: PlayerMenuData | undefined;
  player: EmulatorPlayerState | undefined;
  send: (command: EmulatorPlayerCommand, value?: unknown, focus?: boolean) => void;
  actions: PlayerStateActions;
  slots: readonly EmulatorStateSlot[];
  thumbnails: Readonly<Record<number, string>>;
  nextSlot: number;
  onChooseSlot: (slot: number) => void;
  storageEnabled: boolean;
  fullscreen: boolean;
  stopped: boolean;
  /** A game has started and can take or give a state. */
  isRunning: boolean;
  onStop: () => void;
  onToggleFullscreen: () => void;
  onBeforeRestartPlayer: () => void;
  onRestartPlayer: () => void;
  /** Held by the bar, so it outlives a closed menu. */
  pending: ReturnType<typeof usePendingRestart>;
  onFailed: (reason: unknown) => void;
  emulatorSettings: ResolvedEmulatorSettings;
  menuScope: MenuScope;
  onMenuScopeChange: (scope: MenuScope, explicit?: boolean) => void;
};

/**
 * The rewind switch and the settings that wait for the core to start again. The core reads them only then. The running
 * player still reports what it started with.
 */
const usePendingRestart = ({
  player,
  send,
  onBeforeRestartPlayer,
  onRestartPlayer,
  settingsRestartNeeded = false,
}: Pick<PlayerMenuPanelProps, "player" | "send" | "onBeforeRestartPlayer" | "onRestartPlayer"> & {
  settingsRestartNeeded?: boolean;
}) => {
  const [wantedRewind, setWantedRewind] = useState<boolean>();
  const [changed, setChanged] = useState(false);
  const holdingRef = useRef(false);
  const rewind = wantedRewind ?? player?.rewind === true;
  return {
    changeSetting: (setting: { id: string; restart: boolean }, value: string) => {
      send("setting", { id: setting.id, value });
      if (setting.restart) setChanged(true);
    },
    // The game waits under the menu, so it runs while the button is held. Otherwise nothing would be seen to rewind.
    holdRewind: (held: boolean) => {
      if (held === holdingRef.current) return;
      holdingRef.current = held;
      if (held) send("play");
      send("rewind", held);
      if (!held) send("pause");
    },
    restart: () => {
      onBeforeRestartPlayer();
      onRestartPlayer();
    },
    restartNeeded: changed || rewind !== (player?.rewind === true) || settingsRestartNeeded,
    rewind,
    setRewind: (on: boolean) => {
      setWantedRewind(on);
      send("rewind-setting", on);
    },
  };
};

const PlayerMenuPanel = (props: PlayerMenuPanelProps) => {
  const { game, tab, onClose, data, player, send, actions, stopped, storageEnabled, pending } = props;
  const { isRunning } = props;
  const { emulatorSettings, menuScope, onMenuScopeChange } = props;
  const localizer = useUiLocalizer();
  const { preferences, change } = usePlayerPreferences();
  const padPreferences = usePadPreferences();
  const saves = usePlayerSaves({ ...game, onFailed: props.onFailed });
  const hasList = coreKeepsSaveList(game.core);
  const { sram } = saves;
  const system = padSystem(game.core, game.wii);
  const meta = { core: game.core, label: game.fileName, system };
  const systemLabel = emulatorSystemLabel(system, game.core);
  useEffect(() => {
    onMenuScopeChange(tab === "core" || tab === "cheats" ? "game" : "global", false);
  }, [onMenuScopeChange, tab]);

  const context: MenuContext = {
    aspectRatio: emulatorSettings.aspectRatio,
    changeSetting: pending.changeSetting,
    data,
    exportSave: sram && (() => saves.exportBytes(sram)),
    fullscreen: props.fullscreen,
    holdRewind: pending.holdRewind,
    importSave: (file) => {
      game.onImportSave(file);
      onClose();
    },
    loadStateFile: (file) => {
      actions.loadFile(file);
      onClose();
    },
    localizer,
    netplay: game.netplay && {
      isHosting: game.netplay.isHosting,
      toggle: (fromPointer) => {
        game.netplay?.toggle();
        onClose(fromPointer);
      },
    },
    playPause: (fromPointer) => {
      if (!player?.paused) return send("pause");
      send("play");
      return onClose(fromPointer);
    },
    player,
    restart: (fromPointer) => {
      actions.restart();
      onClose(fromPointer);
    },
    rewind: pending.rewind,
    savesKept: storageEnabled ? preferences.savesKept : undefined,
    send,
    setAspectRatio: (aspectRatio) => {
      setEmulatorAspectRatio(emulatorSettingsScopeFor(menuScope, system, game.checksum), aspectRatio, meta);
    },
    setRewind: pending.setRewind,
    setSavesKept: (savesKept) => {
      change({ savesKept });
      saves.keep();
    },
    setSlotSize: (slotSize) => change({ slotSize }),
    slotSize: preferences.slotSize,
    stop: () => {
      // A stopped game asks first. Its menu stays, so the focus can return to the row.
      if (!stopped) onClose();
      props.onStop();
    },
    pad: {
      analog: hasAnalogPad(player, game.core),
      change: changePadPreferences,
      preferences: padPreferences,
      system: padSystem(game.core, game.wii),
    },
    stopped,
    toggleFullscreen: () => {
      props.onToggleFullscreen();
      onClose();
    },
  };

  const waiting = <p>{localizer.message(stopped ? "ui.player.startToSee" : "ui.player.loading")}</p>;
  const editor = (draw: (loaded: PlayerMenuData) => ReactNode) =>
    data ? <fieldset disabled={stopped}>{draw(data)}</fieldset> : waiting;
  const sections: Partial<Record<MenuTab, ReactNode>> = {
    cheats: editor((loaded) => (
      <CheatsEditor
        data={loaded}
        rom={{ checksum: game.checksum, fileName: game.fileName, platform: game.platform }}
        send={send}
      />
    )),
    controls: editor((loaded) => <ControlsEditor data={loaded} send={send} />),
    core: (
      <>
        <p>{localizer.message("ui.player.coreIntro")}</p>
        {data ? null : waiting}
        <p>
          {localizer.message("ui.player.about")}{" "}
          <a href="https://github.com/EmulatorJS/EmulatorJS" rel="noreferrer" target="_blank">
            EmulatorJS
          </a>
          {" · "}
          <a href="https://github.com/libretro/RetroArch" rel="noreferrer" target="_blank">
            RetroArch
          </a>
        </p>
      </>
    ),
    picture: data ? null : waiting,
    save: storageEnabled ? (
      <MenuSaves
        hasList={hasList}
        onClose={onClose}
        onCopySlot={game.onCopySlot}
        saves={saves}
        size={preferences.slotSize}
      />
    ) : (
      <p>{localizer.message("ui.player.savesOff")}</p>
    ),
    states: storageEnabled ? (
      <MenuStates
        actions={actions}
        heldPlace={game.heldPlace}
        nextSlot={props.nextSlot}
        onChooseSlot={props.onChooseSlot}
        onClose={onClose}
        onSlotSize={context.setSlotSize}
        slots={props.slots}
        slotSize={preferences.slotSize}
        stopKey={game.stopKey}
        stopped={!isRunning}
        thumbnails={props.thumbnails}
      />
    ) : (
      <p>{localizer.message("ui.player.storageOff")}</p>
    ),
  };
  const tabs = MENU_TABS.filter((name) => name !== "states" || player?.canSaveState !== false);

  return (
    <EmulatorPlayerMenu
      onClose={onClose}
      onRestartPlayer={pending.restart}
      onTabChange={props.onTabChange}
      restartNeeded={pending.restartNeeded}
      rows={menuRows(context)}
      scope={{
        onChange: (value) => onMenuScopeChange(value, true),
        systemLabel,
        value: menuScope,
      }}
      sections={sections}
      stopped={stopped}
      tab={tab}
      tabs={tabs}
    />
  );
};

export type { MenuGame };
export { PlayerMenuPanel, usePendingRestart };
