import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  announceEmulatorStates,
  listEmulatorStateSlots,
  type EmulatorStateSlot,
} from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import {
  diffControlsFromBase,
  emulatorSettingsScopeFor,
  isEmulatorUiOptionKey,
  resolveEmulatorSettings,
  resolveInheritedControls,
  systemSupportsRewind,
  type CachedCoreOption,
  type EmulatorSettingsScope,
  type EmulatorControlsMap,
  type ResolvedEmulatorSettings,
} from "../../storage/browser/emulator-settings-schema.ts";
import {
  readEmulatorSettings,
  replaceEmulatorControls,
  saveCoreOptionsCatalog,
  setEmulatorAudio,
  setEmulatorControlBinding,
  setEmulatorGameCheats,
  setEmulatorOption,
  useEmulatorSettings,
  type EmulatorGameMeta,
} from "../../storage/browser/emulator-settings.ts";
import type {
  EmulatorPlayerCommand,
  EmulatorPlayerState,
  EmulatorSettingsChange,
  EmulatorSettingsSync,
} from "./components/emulator-player-controls.ts";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { useBarFit } from "./emulator-bar-fit.ts";
import { useFullscreenIdle } from "./emulator-fullscreen-idle.ts";
import { downloadBytes, getFileStem } from "./emulator-download.ts";
import type { MenuScope } from "./emulator-menu-features.ts";
import { nextStateSlot, usePlayerStateActions } from "./emulator-player-actions.ts";
import { EmulatorPad } from "./emulator-pad.tsx";
import { hasAnalogPad, INPUT_REMAPS, padSystem, type PadSystem } from "./emulator-pad-layouts.ts";
import { changePadPreferences, padShown, usePadPreferences } from "./emulator-pad-preferences.ts";
import { BarButton, barButtons, type BarActions, type MenuOpener } from "./emulator-player-buttons.tsx";
import { type MenuGame, PlayerMenuPanel, usePendingRestart } from "./emulator-player-menu-panel.tsx";
import { useUiLocalizer } from "./settings-context.tsx";
import type { PlayerMenuState } from "./use-player-menu.ts";

/** What the frame posts to the bar. */
type FrameMessage = {
  source?: string;
  kind: string;
  gameId?: string;
  state?: EmulatorPlayerState;
  data?: Uint8Array;
  format?: string;
  menu?: PlayerMenuData;
  change?: EmulatorSettingsChange;
  /** Inputs that the keyboard or a gamepad holds. */
  inputs?: number[];
  /** The save state slot that a save or a hotkey used. */
  slot?: number;
  /** Whether a Resume was seen to work. Some cores give nothing to tell by. */
  isSure?: boolean;
};

type ScopePreference = { explicit: boolean; value: MenuScope };

const LIVE_OPTION_DEFAULTS: Readonly<Record<string, string>> = {
  "ff-ratio": "3.0",
  fps: "hide",
  shader: "disabled",
  "sm-ratio": "3.0",
  videoRotation: "0",
  vsync: "enabled",
};
const LIVE_OPTION_NAMES = Object.keys(LIVE_OPTION_DEFAULTS);

const resolveScope = (preference: ScopePreference, fallback: MenuScope): MenuScope =>
  preference.explicit ? preference.value : fallback;

const optionFallbackScope = (name: string): MenuScope => {
  if (name === "save-save-interval") return "system";
  return isEmulatorUiOptionKey(name) ? "global" : "game";
};

const optionScopeFor = (
  name: string,
  { checksum, preference, system }: { checksum: string; preference: ScopePreference; system: PadSystem },
): EmulatorSettingsScope => {
  const selected = resolveScope(preference, optionFallbackScope(name));
  const routed = name === "save-save-interval" && selected === "global" && system === "ps2" ? "system" : selected;
  return emulatorSettingsScopeFor(routed, system, checksum);
};

const usesRewind = (system: PadSystem, { options }: ResolvedEmulatorSettings) =>
  systemSupportsRewind(system) && options.rewindEnabled === "enabled";

const saveControlEdits = (scope: EmulatorSettingsScope, edits: EmulatorControlsMap, meta: EmulatorGameMeta) => {
  let store = readEmulatorSettings();
  const inherited = resolveInheritedControls(store, scope, meta.system);
  const overrides = diffControlsFromBase(edits, inherited);
  for (const [playerKey, buttons] of Object.entries(edits)) {
    const player = Number(playerKey);
    for (const buttonKey of Object.keys(buttons ?? {})) {
      const buttonId = Number(buttonKey);
      store = setEmulatorControlBinding(scope, { binding: overrides[player]?.[buttonId], buttonId, meta, player });
    }
  }
  return store;
};

type ControlChange = Extract<EmulatorSettingsChange, { kind: "controls" }>;

const applyControlChange = ({
  change,
  meta,
  scope,
  target,
}: {
  change: ControlChange;
  meta: EmulatorGameMeta;
  scope: EmulatorSettingsScope;
  target: Parameters<typeof resolveEmulatorSettings>[1];
}) => {
  const edits = change.previousControls ? diffControlsFromBase(change.controls, change.previousControls) : undefined;
  const store = edits
    ? saveControlEdits(scope, edits, meta)
    : replaceEmulatorControls(scope, change.reset ? undefined : change.controls, meta);
  const controls = resolveEmulatorSettings(store, target).controls;
  const needsSync = !edits || Object.keys(diffControlsFromBase(edits, controls)).length > 0;
  return { controls, needsSync };
};

const buildSyncPatch = (
  previous: ResolvedEmulatorSettings,
  next: ResolvedEmulatorSettings,
): EmulatorSettingsSync | undefined => {
  const patch: EmulatorSettingsSync = {};
  const options: Record<string, string> = {};
  for (const name of LIVE_OPTION_NAMES) {
    const fallback = LIVE_OPTION_DEFAULTS[name] ?? "";
    const before = previous.options[name] ?? fallback;
    const after = next.options[name] ?? fallback;
    if (before !== after) options[name] = after;
  }
  if (Object.keys(options).length) patch.options = options;
  if (previous.volume !== next.volume || previous.muted !== next.muted) {
    patch.muted = next.muted;
    patch.volume = next.volume;
  }
  if (JSON.stringify(previous.controls) !== JSON.stringify(next.controls)) patch.controls = next.controls;
  return Object.keys(patch).length ? patch : undefined;
};

const NO_INPUTS: ReadonlySet<number> = new Set();

/** The keyboard key that player one has for each input. */
const keyBindings = (data: PlayerMenuData | undefined, core: string) => {
  const remap = INPUT_REMAPS[core];
  return new Map(
    (data?.controls ?? []).flatMap(({ id, players }) => (players[0]?.key ? [[remap?.[id] ?? id, players[0].key]] : [])),
  );
};

const screenshotName = ({ format = "png" }: FrameMessage, fileName: string) => `${getFileStem(fileName)}.${format}`;

const downloadScreenshot = (message: FrameMessage, fileName: string) => {
  const { data, format = "png" } = message;
  if (!data) return undefined;
  return downloadBytes(data, screenshotName(message, fileName), `image/${format}`);
};

type EmulatorPlayerBarProps = {
  /** Read when a message arrives or a command goes out. It thus follows the mounted frame. */
  frameRef: RefObject<HTMLIFrameElement | null>;
  /** What the menu needs of the loaded game. */
  game: MenuGame;
  menuState: PlayerMenuState;
  /** Where the menu is drawn, beside the picture. Without one it is drawn here. */
  menuHost?: Element | null;
  /** Where the on-screen pad is drawn, over the player. */
  padHost?: HTMLElement | null;
  /** The element that goes fullscreen. */
  shellRef: RefObject<HTMLElement | null>;
  storageEnabled: boolean;
  /** The player fills the screen, by browser fullscreen or by the stand-in dialog. */
  fullscreen: boolean;
  /** The screen is a touch screen, which gets fewer buttons. */
  touch: boolean;
  /** The player failed or crashed. It takes no commands. */
  dead?: boolean;
  /** Set while the game is stopped and has no player. */
  stopped: boolean;
  canResume: boolean;
  onStop: () => void;
  onResume: () => void;
  onToggleFullscreen: () => void;
  /** Runs on the press that changes rewind. The browser still counts it as a user action then. */
  onBeforeRestartPlayer: () => void;
  /** Mounts a fresh player. Only that makes the core pick up a changed rewind setting. */
  onRestartPlayer: () => void;
};

/** Thumbnails are stored as image bytes. Each gets an object URL while the list shows it. */
const useThumbnailUrls = (slots: readonly EmulatorStateSlot[]) => {
  const [urls, setUrls] = useState<Record<number, string>>({});
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return undefined;
    const next = Object.fromEntries(
      slots.flatMap(({ slot, thumbnail }) =>
        thumbnail ? [[slot, URL.createObjectURL(new Blob([new Uint8Array(thumbnail)]))] as const] : [],
      ),
    );
    setUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [slots]);
  return urls;
};

const EmulatorPlayerBar = ({
  frameRef,
  shellRef,
  game,
  menuState,
  menuHost,
  padHost,
  storageEnabled,
  fullscreen,
  touch,
  dead = false,
  stopped,
  canResume,
  onStop,
  onResume,
  onToggleFullscreen,
  onBeforeRestartPlayer,
  onRestartPlayer,
}: EmulatorPlayerBarProps) => {
  const localizer = useUiLocalizer();
  const { checksum, core, fileName, saveId, showToast } = game;
  const system = padSystem(core, game.wii);
  const target = useMemo(() => ({ core, sha1: checksum, system }), [checksum, core, system]);
  const meta = useMemo(() => ({ core, label: fileName, system }), [core, fileName, system]);
  const settingsStore = useEmulatorSettings();
  const resolved = useMemo(() => resolveEmulatorSettings(settingsStore, target), [settingsStore, target]);
  const launchedRef = useRef(resolved);
  const syncedRef = useRef(resolved);
  const [scopeState, setScopeState] = useState<ScopePreference>({ explicit: false, value: "global" });
  const scopeRef = useRef(scopeState);
  const changeScope = useCallback((value: MenuScope, explicit = true) => {
    const next = { explicit, value };
    scopeRef.current = next;
    setScopeState(next);
  }, []);
  const [reportedPlayer, setPlayer] = useState<EmulatorPlayerState>();
  const player = dead ? undefined : reportedPlayer;
  const [slots, setSlots] = useState<EmulatorStateSlot[]>([]);
  // A player reports only once its game has started. Each new player has a bar of its own.
  const isRunning = player !== undefined && !stopped;
  // The slot the player picked for the next Save.
  const [chosenSlot, setChosenSlot] = useState<number>();
  const focusGameRef = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);
  const thumbnails = useThumbnailUrls(slots);
  const padPreferences = usePadPreferences();
  const [lit, setLit] = useState<ReadonlySet<number>>(NO_INPUTS);
  const { menu, data: menuData, setData: setMenuData, open: showMenu, close: hideMenu } = menuState;
  const menuTab = menu?.tab;
  const menuOpen = menu !== undefined;

  /** `focus` hands the keyboard back to the game after a pointer press only. Keyboard users stay on the bar. */
  const send = useCallback(
    (command: EmulatorPlayerCommand, value?: unknown, focus = false) => {
      const frame = frameRef.current;
      if (focus) frame?.focus({ preventScroll: true });
      frame?.contentWindow?.postMessage(
        { command, focus, gameId: saveId, kind: "player-command", source: "rom-weaver-emulator", value },
        "*",
      );
    },
    [frameRef, saveId],
  );
  const press = (event: MouseEvent, command: EmulatorPlayerCommand, value?: boolean | number | string) =>
    send(command, value, event.detail > 0);
  const fail = useCallback(
    (reason: unknown) => showToast(reason instanceof Error ? reason.message : String(reason)),
    [showToast],
  );
  const applyChange = useCallback(
    (change: EmulatorSettingsChange) => {
      if (change.kind === "audio") {
        const { global } = setEmulatorAudio({ muted: change.muted, volume: change.volume });
        syncedRef.current = { ...syncedRef.current, muted: global.muted, volume: global.volume };
        return;
      }
      if (change.kind === "cheats") {
        setEmulatorGameCheats(checksum, change.cheats, meta);
        return;
      }
      if (change.kind === "option") {
        const scope = optionScopeFor(change.name, { checksum, preference: scopeRef.current, system });
        const store = setEmulatorOption(scope, { name: change.name, value: change.value }, meta);
        const effective =
          resolveEmulatorSettings(store, target).options[change.name] ?? LIVE_OPTION_DEFAULTS[change.name];
        if (effective === undefined) return;
        if (effective !== change.value) send("sync-settings", { options: { [change.name]: effective } });
        const synced = syncedRef.current;
        syncedRef.current = { ...synced, options: { ...synced.options, [change.name]: effective } };
        return;
      }
      const scope = emulatorSettingsScopeFor(resolveScope(scopeRef.current, "global"), system, checksum);
      const { controls, needsSync } = applyControlChange({ change, meta, scope, target });
      if (needsSync) send("bind-reset-to", controls);
      syncedRef.current = { ...syncedRef.current, controls };
    },
    [checksum, meta, send, system, target],
  );
  const cacheCoreOptions = useCallback(
    (data: PlayerMenuData) => {
      const options: CachedCoreOption[] = [];
      for (const section of data.sections) {
        for (const setting of section.settings) {
          if (!setting.name || isEmulatorUiOptionKey(setting.name)) continue;
          options.push({
            choices: setting.choices.map((choice) => ({ label: choice.label, value: choice.value })),
            defaultValue: setting.defaultValue ?? setting.choices[0]?.value ?? "",
            key: setting.name,
            label: setting.label || setting.name,
            restart: setting.restart === true,
          });
        }
      }
      if (options.length) saveCoreOptionsCatalog(core, { locale: localizer.locale, options });
    },
    [core, localizer.locale],
  );

  const refreshSlots = useCallback(async () => {
    try {
      setSlots(await listEmulatorStateSlots(saveId));
    } catch (reason) {
      setSlots([]);
      fail(reason);
    }
  }, [fail, saveId]);

  const refresh = useCallback(() => void refreshSlots(), [refreshSlots]);
  // An Undo can run after its bar is gone, so this tells the bar on screen.
  const announceSlots = useCallback(() => announceEmulatorStates(saveId), [saveId]);
  const clearChosenSlot = useCallback(() => setChosenSlot(undefined), []);
  const nextSlot = chosenSlot ?? nextStateSlot(slots);
  const actions = usePlayerStateActions({
    chosenSlot,
    downloads: player?.stateDownload === true,
    fileName,
    frameRef,
    onFailed: fail,
    onSaved: clearChosenSlot,
    onSlotsChanged: announceSlots,
    resumeWith: game.resumeWith,
    saveId,
    send,
    showToast,
    stopKey: game.stopKey,
    stopped: !isRunning,
    storageEnabled,
  });
  const { stateStored, saveFailed, downloadTaken, releasePlace } = actions;

  const openMenu = useCallback(
    (opener: MenuOpener) => {
      if (menu?.opener === opener) hideMenu();
      else showMenu(opener);
    },
    [hideMenu, menu?.opener, showMenu],
  );

  useEffect(() => {
    const handlers = new Map<string, (message: FrameMessage) => void>([
      [
        "menu-data",
        ({ menu: data }) => {
          if (!data) return;
          setMenuData(data);
          cacheCoreOptions(data);
        },
      ],
      ["settings-changed", ({ change }) => change && applyChange(change)],
      // A right click on the game.
      ["menu-request", () => showMenu("menu")],
      ["pad-lights", ({ inputs }) => setLit(new Set(inputs))],
      ["player-state", ({ state }) => state && setPlayer(state)],
      ["state-download", ({ data }) => data && downloadTaken(data)],
      [
        "screenshot",
        (message) => {
          const name = screenshotName(message, fileName);
          void downloadScreenshot(message, fileName)?.catch(fail);
          if (message.data) showToast(localizer.message("ui.player.screenshotTaken", { fileName: name }));
        },
      ],
      [
        "save-state",
        ({ slot = 1 }) => {
          // With save storage off nothing is stored, but the game itself keeps a hotkey's state until it closes.
          if (!storageEnabled) showToast(localizer.message("ui.player.savedSlot", { slot }));
        },
      ],
      ["slot-chosen", ({ slot = 1 }) => showToast(localizer.message("ui.player.slot", { slot }))],
      ["slot-empty", ({ slot = 1 }) => showToast(localizer.message("ui.player.slotEmpty", { slot }))],
      [
        "slot-loaded",
        ({ slot = 1 }) => {
          releasePlace();
          showToast(localizer.message("ui.player.loadedSlot", { slot }));
        },
      ],
      ["slot-load-failed", ({ slot = 1 }) => showToast(localizer.message("ui.player.loadSlotFailed", { slot }))],
      [
        "resumed",
        ({ isSure }) => {
          // The game can have started over unseen, so its next auto save leaves this place readable.
          if (!isSure) releasePlace();
          showToast(localizer.message("ui.player.resumed"));
        },
      ],
      [
        "resume-failed",
        () => {
          releasePlace();
          showToast(localizer.message("ui.player.resumeFailed"));
        },
      ],
      [
        "state-failed",
        () => {
          saveFailed();
          showToast(localizer.message("ui.player.stateFailed"));
        },
      ],
    ]);
    const receive = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const data = event.data as FrameMessage | null;
      if (data?.source !== "rom-weaver-emulator" || data.gameId !== saveId) return;
      handlers.get(data.kind)?.(data);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [
    applyChange,
    cacheCoreOptions,
    downloadTaken,
    fail,
    fileName,
    frameRef,
    localizer,
    releasePlace,
    saveFailed,
    saveId,
    setMenuData,
    showMenu,
    showToast,
    storageEnabled,
  ]);

  useEffect(() => {
    const changed = (event: Event) => {
      const { detail } = event as CustomEvent<{ gameId: string; ok: boolean; slot?: number }>;
      if (detail.gameId !== saveId) return;
      // Stop's own state and an undone change have no slot here. They are reported elsewhere.
      if (detail.slot !== undefined) stateStored(detail.slot, detail.ok);
      // A failed save leaves the slots as they were. The page already reports why it failed.
      if (detail.ok) refresh();
    };
    window.addEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
    return () => window.removeEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
  }, [refresh, saveId, stateStored]);

  // Read at mount too, because the Save button names the slot it writes next.
  useEffect(() => {
    if (menuTab === undefined || menuTab === "states") refresh();
  }, [menuTab, refresh]);

  // Asked for once. A search and a stopped game can need the settings before the menu was opened.
  const askedMenuRef = useRef(false);
  const reported = player !== undefined;
  const settingsRestartNeeded =
    resolved.aspectRatio !== game.launchedAspectRatio ||
    usesRewind(system, resolved) !== usesRewind(system, launchedRef.current);
  useEffect(() => {
    if (!reported || askedMenuRef.current) return;
    askedMenuRef.current = true;
    send("menu-data");
  }, [reported, send]);
  useEffect(() => {
    if (!reported) return;
    const patch = buildSyncPatch(syncedRef.current, resolved);
    if (!patch) return;
    send("sync-settings", patch);
    syncedRef.current = resolved;
  }, [reported, resolved, send]);

  // The game waits while its menu is up. The closing menu has released the page before this hands focus on.
  useEffect(() => {
    if (!menuOpen) return undefined;
    focusGameRef.current = false;
    send("menu-open");
    return () => send("menu-close", undefined, focusGameRef.current);
  }, [menuOpen, send]);

  const padVisible = isRunning && padShown(padPreferences.mode, { gamepad: player?.gamepad === true, touch });
  const sendPad = useCallback((input: number, value: number) => send("pad-input", [input, value]), [send]);
  // The frame reports keys and gamepad presses only while the pad is shown.
  useEffect(() => {
    if (!padVisible) return undefined;
    send("pad-watch", true);
    return () => {
      send("pad-watch", false);
      setLit(NO_INPUTS);
    };
  }, [padVisible, send]);
  const keys = useMemo(() => keyBindings(menuData, game.core), [game.core, menuData]);

  // A recording ends from the bar, the menu, or by itself.
  const recording = player?.recording === true;
  const wasRecordingRef = useRef(false);
  useEffect(() => {
    if (wasRecordingRef.current && !recording) showToast(localizer.message("ui.player.recordingFinished"));
    wasRecordingRef.current = recording;
  }, [localizer, recording, showToast]);

  useFullscreenIdle({
    active: fullscreen && ![menuOpen, dead, stopped, player?.paused].some(Boolean),
    frameRef,
    saveId,
    shellRef,
  });

  const closeMenu = useCallback(
    (focusGame = false) => {
      focusGameRef.current = focusGame;
      hideMenu();
    },
    [hideMenu],
  );
  const discCount = player?.discCount ?? 1;
  const nextDisc = (event: MouseEvent) => press(event, "disc", ((player?.disc ?? 0) + 1) % discCount);
  const pending = usePendingRestart({
    onBeforeRestartPlayer,
    onRestartPlayer,
    player,
    send,
    settingsRestartNeeded,
  });
  const barActions: BarActions = {
    disc: nextDisc,
    fastForward: (event) => press(event, "fast-forward", !player?.fastForward),
    fullscreen: onToggleFullscreen,
    mute: (event) => press(event, "mute", !player?.muted),
    openMenu,
    pad: (event) => {
      changePadPreferences({ mode: padVisible ? "off" : "on" });
      // A pointer press hands the keyboard back to the game.
      send("pad-watch", !padVisible, event.detail > 0);
    },
    playPause: (event) => press(event, player?.paused ? "play" : "pause"),
    record: () => send("record", !recording),
    restart: actions.restart,
    resume: onResume,
    rewind: (held, fromPointer) => send("rewind", held, fromPointer && !held),
    save: () => void actions.save(),
    screenshot: () => send("screenshot"),
    slowMotion: (event: MouseEvent) => press(event, "slow-motion", !player?.slowMotion),
    stop: onStop,
  };
  const buttons = barButtons(
    { canResume, fullscreen, nextSlot, opener: menu?.opener, padVisible, player, stopped, touch },
    barActions,
    localizer,
  );
  const overflowing = useBarFit(barRef);

  const panel = menu ? (
    <PlayerMenuPanel
      actions={actions}
      data={menuData}
      emulatorSettings={resolved}
      fullscreen={fullscreen}
      game={game}
      isRunning={isRunning}
      menuScope={scopeState.value}
      nextSlot={nextSlot}
      onBeforeRestartPlayer={onBeforeRestartPlayer}
      onMenuScopeChange={changeScope}
      pending={pending}
      onChooseSlot={setChosenSlot}
      onClose={closeMenu}
      onFailed={fail}
      onRestartPlayer={onRestartPlayer}
      onStop={onStop}
      onTabChange={(tab) => showMenu("menu", tab)}
      onToggleFullscreen={onToggleFullscreen}
      player={player}
      send={send}
      slots={slots}
      stopped={stopped}
      storageEnabled={storageEnabled}
      tab={menu.tab}
      thumbnails={thumbnails}
    />
  ) : null;

  return (
    <>
      {menuHost && panel ? createPortal(panel, menuHost) : panel}
      {padHost
        ? createPortal(
            <EmulatorPad
              analog={hasAnalogPad(player, game.core)}
              host={padHost}
              keys={keys}
              lit={lit}
              pending={!player && padShown(padPreferences.mode, { gamepad: false, touch })}
              preferences={padPreferences}
              send={sendPad}
              shown={padVisible}
              system={padSystem(game.core, game.wii)}
              touch={touch}
            />,
            padHost,
          )
        : null}
      <div className="emulator-deck">
        <div aria-label={localizer.message("ui.player.toolbar")} className="emulator-bar" ref={barRef} role="toolbar">
          {buttons.map((spec) => (
            <BarButton key={spec.id} overflowing={overflowing.has(spec.id)} spec={spec} />
          ))}
        </div>
      </div>
    </>
  );
};

export { EmulatorPlayerBar };
