import {
  Camera,
  CircleDot,
  Disc3,
  FastForward,
  FolderOpen,
  Gamepad2,
  Joystick,
  Maximize,
  Menu,
  Minimize,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  Save,
  Square,
  StepForward,
  Volume2,
  VolumeX,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { MouseEvent } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import { holdToPressProps } from "./emulator-hold-to-press.ts";
import type { EmulatorPlayerState } from "./components/emulator-player-controls.ts";

/** The button that opened the menu. It is the only one of those that lights up. */
type MenuOpener = "load" | "controls" | "cheats" | "menu";

type BarActions = {
  stop: () => void;
  restart: () => void;
  playPause: (event: MouseEvent) => void;
  resume: () => void;
  slowMotion: (event: MouseEvent) => void;
  fastForward: (event: MouseEvent) => void;
  rewind: (held: boolean, fromPointer: boolean) => void;
  save: () => void;
  openMenu: (opener: MenuOpener) => void;
  pad: (event: MouseEvent) => void;
  disc: (event: MouseEvent) => void;
  mute: (event: MouseEvent) => void;
  screenshot: () => void;
  record: () => void;
  fullscreen: () => void;
};

type BarButtonSpec = {
  id: string;
  /** Lower numbers stay on a narrow bar. */
  priority: number;
  icon: LucideIcon;
  caption: string;
  label: string;
  onClick?: (event: MouseEvent) => void;
  hold?: BarActions["rewind"];
  pressed?: boolean;
  disabled?: boolean;
};

type BarState = {
  player: EmulatorPlayerState | undefined;
  opener: MenuOpener | undefined;
  nextSlot: number;
  fullscreen: boolean;
  stopped: boolean;
  canResume: boolean;
  touch: boolean;
  /** The on-screen pad is up. */
  padVisible: boolean;
};

/** A touch screen keeps the few buttons a thumb needs. The rest are in the menu. */
const TOUCH_BUTTONS = new Set(["stop", "play", "fast", "rewind", "save", "load", "menu", "full"]);
/** What still works while the game is stopped. Stop closes it, and the menu starts it with what is picked there. */
const STOPPED_BUTTONS = new Set(["stop", "play", "load", "controls", "cheats", "menu", "full"]);

const speedCaption = (ratio: string, localizer: Localizer) => {
  const speed = Number.parseFloat(ratio);
  return Number.isFinite(speed) ? `${speed}×` : localizer.message("ui.player.bar.max");
};

const mainButton = ({ player, stopped, canResume }: BarState, actions: BarActions, localizer: Localizer) => {
  const base = { id: "play", priority: 0 };
  if (stopped) {
    const text = localizer.message("ui.player.resume");
    return { ...base, caption: text, disabled: !canResume, icon: Play, label: text, onClick: actions.resume };
  }
  const paused = player?.paused === true;
  const text = localizer.message(paused ? "ui.player.play" : "ui.player.pause");
  return { ...base, caption: text, icon: paused ? Play : Pause, label: text, onClick: actions.playPause };
};

const playButtons = (state: BarState, actions: BarActions, localizer: Localizer): BarButtonSpec[] => {
  const { player, opener, nextSlot } = state;
  const fast = player?.fastForward === true;
  const slow = player?.slowMotion === true;
  const buttons: BarButtonSpec[] = [
    {
      caption: localizer.message("ui.player.bar.stop"),
      icon: Square,
      id: "stop",
      label: localizer.message("ui.player.bar.stop"),
      onClick: actions.stop,
      priority: 2,
    },
    {
      caption: localizer.message("ui.player.restart"),
      icon: RotateCcw,
      id: "restart",
      label: localizer.message("ui.player.restart"),
      onClick: actions.restart,
      priority: 10,
    },
    mainButton(state, actions, localizer),
  ];
  if (player?.canChangeSpeed !== false) {
    buttons.push(
      {
        caption: slow ? speedCaption(player.slowMotionRatio, localizer) : localizer.message("ui.player.bar.slow"),
        icon: StepForward,
        id: "slow",
        label: localizer.message("ui.player.slowMotion"),
        onClick: actions.slowMotion,
        pressed: slow,
        priority: 11,
      },
      {
        caption: fast ? speedCaption(player.fastForwardRatio, localizer) : localizer.message("ui.player.bar.fast"),
        icon: FastForward,
        id: "fast",
        label: localizer.message("ui.player.fastForward"),
        onClick: actions.fastForward,
        pressed: fast,
        priority: 6,
      },
    );
  }
  if (player?.rewind) {
    buttons.push({
      caption: localizer.message("ui.player.bar.rewind"),
      hold: actions.rewind,
      icon: Rewind,
      id: "rewind",
      label: localizer.message("ui.player.rewind"),
      priority: 7,
    });
  }
  if (!player || player.canSaveState) {
    buttons.push(
      {
        caption: localizer.message("ui.player.bar.save"),
        icon: Save,
        id: "save",
        label: localizer.message("ui.player.saveToSlot", { slot: nextSlot }),
        onClick: actions.save,
        priority: 4,
      },
      {
        caption: localizer.message("ui.player.bar.load"),
        icon: FolderOpen,
        id: "load",
        label: localizer.message("ui.player.loadState"),
        onClick: () => actions.openMenu("load"),
        pressed: opener === "load",
        priority: 5,
      },
    );
  }
  return buttons;
};

const toolButtons = (state: BarState, actions: BarActions, localizer: Localizer): BarButtonSpec[] => {
  const { player, opener, fullscreen, padVisible } = state;
  const muted = player?.muted === true;
  const disc = (player?.disc ?? 0) + 1;
  const count = player?.discCount ?? 1;
  const buttons: BarButtonSpec[] = [];
  if (count > 1) {
    buttons.push({
      caption: localizer.message("ui.player.bar.disc", { disc }),
      icon: Disc3,
      id: "disc",
      label: localizer.message("ui.player.disc", { count, disc }),
      onClick: actions.disc,
      priority: 8,
    });
  }
  buttons.push(
    {
      caption: localizer.message(muted ? "ui.player.bar.muted" : "ui.player.sound"),
      icon: muted ? VolumeX : Volume2,
      id: "sound",
      label: localizer.message(muted ? "ui.player.unmute" : "ui.player.mute"),
      onClick: actions.mute,
      priority: 9,
    },
    {
      caption: localizer.message("ui.player.bar.capture"),
      icon: Camera,
      id: "capture",
      label: localizer.message("ui.player.screenshot"),
      onClick: actions.screenshot,
      priority: 12,
    },
  );
  if (player?.canRecord !== false) {
    buttons.push({
      caption: localizer.message("ui.player.bar.record"),
      icon: CircleDot,
      id: "record",
      label: localizer.message(player?.recording ? "ui.player.stopRecording" : "ui.player.record"),
      onClick: actions.record,
      pressed: player?.recording === true,
      priority: 14,
    });
  }
  buttons.push(
    {
      caption: localizer.message("ui.player.bar.pad"),
      icon: Joystick,
      id: "pad",
      label: localizer.message("ui.player.pad"),
      onClick: actions.pad,
      pressed: padVisible,
      priority: 8.5,
    },
    {
      caption: localizer.message("ui.player.controls"),
      icon: Gamepad2,
      id: "controls",
      label: localizer.message("ui.player.controls"),
      onClick: () => actions.openMenu("controls"),
      pressed: opener === "controls",
      priority: 13,
    },
    {
      caption: localizer.message("ui.player.cheats"),
      icon: Zap,
      id: "cheats",
      label: localizer.message("ui.player.cheats"),
      onClick: () => actions.openMenu("cheats"),
      pressed: opener === "cheats",
      priority: 15,
    },
    {
      caption: localizer.message("ui.player.menu"),
      icon: Menu,
      id: "menu",
      label: localizer.message("ui.player.menu"),
      onClick: () => actions.openMenu("menu"),
      pressed: opener === "menu",
      priority: 1,
    },
    {
      caption: localizer.message(fullscreen ? "ui.player.bar.exit" : "ui.player.bar.full"),
      icon: fullscreen ? Minimize : Maximize,
      id: "full",
      label: localizer.message(fullscreen ? "ui.player.exitFullscreen" : "ui.player.fullscreen"),
      onClick: actions.fullscreen,
      priority: 3,
    },
  );
  return buttons;
};

/** Every button of the bar, in its order. Until a running player reports, only Stop and fullscreen work. */
const barButtons = (state: BarState, actions: BarActions, localizer: Localizer): BarButtonSpec[] => {
  const { player, stopped, touch } = state;
  const all = [...playButtons(state, actions, localizer), ...toolButtons(state, actions, localizer)];
  const offered = touch ? all.filter(({ id }) => TOUCH_BUTTONS.has(id)) : all;
  return offered.map((button) => {
    if (button.id === "full") return button;
    if (stopped) return { ...button, disabled: button.disabled || !STOPPED_BUTTONS.has(button.id) };
    return { ...button, disabled: !(player || button.id === "stop") };
  });
};

const BarButton = ({ spec, overflowing }: { spec: BarButtonSpec; overflowing: boolean }) => {
  const { hold, icon: Icon } = spec;
  return (
    <button
      aria-label={spec.label}
      aria-pressed={spec.pressed}
      className="emulator-bar-btn"
      data-bar-id={spec.id}
      data-overflow={overflowing || undefined}
      data-priority={spec.priority}
      disabled={spec.disabled}
      onClick={spec.onClick}
      {...(hold ? holdToPressProps(hold) : {})}
      title={spec.label}
      type="button"
    >
      <Icon aria-hidden="true" />
      <span className="emulator-bar-text">{spec.caption}</span>
    </button>
  );
};

export type { BarActions, MenuOpener };
export { BarButton, barButtons };
