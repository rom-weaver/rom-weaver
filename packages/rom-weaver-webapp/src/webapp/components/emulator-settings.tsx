import { RotateCcw } from "lucide-react";
import { useState } from "react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { Drawer } from "../../public/react/components/ds/drawer.tsx";
import { DropdownSelect } from "../../public/react/components/ds/dropdown-select.tsx";
import { ConfirmDialog } from "../../public/react/components/ds/modal.tsx";
import {
  ControlsBindingList,
  emulatorControlsForSystem,
  type EmulatorBindingTarget,
  type EmulatorControlBindingView,
  type EmulatorControlRow,
} from "../../public/react/emulator-controls-binding-list.tsx";
import { EMULATOR_ASPECT_RATIO_MESSAGES } from "../../public/react/emulator-menu-features.ts";
import { autoSaveChoices } from "../../public/react/emulator-player-preferences.ts";
import { defaultDirection, type PadSystem } from "../../public/react/emulator-pad-layouts.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import {
  EMULATOR_ASPECT_RATIOS,
  EMULATOR_AUTO_SAVE_MINUTES,
  EMULATOR_FF_RATIOS,
  EMULATOR_KEY_MAP,
  EMULATOR_PAD_MODES,
  EMULATOR_PAD_OPACITIES,
  EMULATOR_PAD_SIZES,
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_REWIND_GRANULARITIES,
  EMULATOR_SHADERS,
  EMULATOR_SLOT_SIZES,
  EMULATOR_SM_RATIOS,
  EMULATOR_STOP_SAVES,
  EMULATOR_SYSTEMS,
  EMULATOR_VIDEO_ROTATIONS,
  emulatorSettingsScopeFor,
  isEmulatorUiOptionKey,
  mergeControlsMaps,
  normalizeEmulatorAspectRatio,
  resolveInheritedControls,
  systemForCore,
  type CachedCoreOption,
  type EmulatorAspectRatio,
  type EmulatorControlBinding,
  type EmulatorControlsMap,
  type EmulatorCoreOptionsCatalog,
  type EmulatorGameOverride,
  type EmulatorOptionMap,
  type EmulatorSettingsScope,
  type EmulatorSettingsStore,
  systemSupportsRewind,
} from "../../storage/browser/emulator-settings-schema.ts";
import {
  replaceEmulatorControls,
  resetEmulatorScope,
  setEmulatorAspectRatio,
  setEmulatorAudio,
  setEmulatorControlBinding,
  setEmulatorOption,
  setEmulatorPadDirection,
  setEmulatorPadGlobal,
  setEmulatorPlayerPreferences,
  useCoreOptionsCatalog,
  useEmulatorSettings,
  type EmulatorGameMeta,
} from "../../storage/browser/emulator-settings.ts";
import { settingsGroupId } from "../settings/settings-state.ts";

type ScopeKind = "global" | "system" | "game";

type OptionChoice = { value: string; label: string };

type OptionDescriptor = {
  name: string;
  label: string;
  defaultValue: string;
  choices: OptionChoice[];
};

type ScopeContext = {
  scope: EmulatorSettingsScope;
  system?: PadSystem;
  core?: string;
  game?: EmulatorGameOverride;
  ownOptions: EmulatorOptionMap;
  parentOptions: EmulatorOptionMap;
  ownAspectRatio?: EmulatorAspectRatio;
  inheritedAspectRatio: EmulatorAspectRatio;
  meta?: EmulatorGameMeta;
};

const SCOPE_OPTIONS: readonly { kind: ScopeKind; messageId: MessageId }[] = [
  { kind: "global", messageId: "ui.settings.emulator.scopeGlobal" },
  { kind: "system", messageId: "ui.settings.emulator.scopeSystem" },
  { kind: "game", messageId: "ui.settings.emulator.scopeGame" },
];

const findSystemInfo = (system?: PadSystem) => EMULATOR_SYSTEMS.find((entry) => entry.system === system);

const aspectLabel = (localizer: Localizer, ratio: EmulatorAspectRatio) =>
  localizer.message(EMULATOR_ASPECT_RATIO_MESSAGES[ratio]);

const buildVideoDescriptors = (localizer: Localizer): OptionDescriptor[] => {
  const on = localizer.message("ui.player.pad.on");
  const off = localizer.message("ui.player.pad.off");
  const toggle = (descriptor: {
    defaultValue: string;
    label: MessageId;
    name: string;
    offValue: string;
    onValue: string;
  }) => ({
    choices: [
      { label: on, value: descriptor.onValue },
      { label: off, value: descriptor.offValue },
    ],
    defaultValue: descriptor.defaultValue,
    label: localizer.message(descriptor.label),
    name: descriptor.name,
  });
  const values = (list: readonly string[]) => list.map((value) => ({ label: value, value }));
  return [
    {
      choices: EMULATOR_SHADERS.map((shader) => ({ label: shader.label, value: shader.value })),
      defaultValue: "disabled",
      label: localizer.message("ui.player.setting.shader"),
      name: "shader",
    },
    toggle({
      defaultValue: "disabled",
      label: "ui.player.bar.rewind",
      name: "rewindEnabled",
      offValue: "disabled",
      onValue: "enabled",
    }),
    {
      choices: values(EMULATOR_REWIND_GRANULARITIES),
      defaultValue: "6",
      label: localizer.message("ui.player.setting.rewindStep"),
      name: "rewind-granularity",
    },
    {
      choices: values(EMULATOR_FF_RATIOS),
      defaultValue: "3.0",
      label: localizer.message("ui.player.setting.fastRatio"),
      name: "ff-ratio",
    },
    {
      choices: values(EMULATOR_SM_RATIOS),
      defaultValue: "3.0",
      label: localizer.message("ui.player.setting.slowRatio"),
      name: "sm-ratio",
    },
    toggle({
      defaultValue: "hide",
      label: "ui.player.setting.fps",
      name: "fps",
      offValue: "hide",
      onValue: "show",
    }),
    toggle({
      defaultValue: "enabled",
      label: "ui.player.setting.vsync",
      name: "vsync",
      offValue: "disabled",
      onValue: "enabled",
    }),
    {
      choices: EMULATOR_VIDEO_ROTATIONS.map((value) => ({ label: `${Number(value) * 90}°`, value })),
      defaultValue: "0",
      label: localizer.message("ui.player.setting.rotation"),
      name: "videoRotation",
    },
  ];
};

const buildSaveIntervalDescriptor = (localizer: Localizer): OptionDescriptor => {
  const off = localizer.message("ui.player.pad.off");
  const seconds = [30, 60, 300, 600, 900, 1800];
  return {
    choices: [
      { label: off, value: "0" },
      ...seconds.map((value) => ({ label: localizer.formatDuration(value * 1000), value: String(value) })),
    ],
    defaultValue: "300",
    label: localizer.message("ui.player.setting.saveInterval"),
    name: "save-save-interval",
  };
};

const buildScopeContext = (store: EmulatorSettingsStore, scope: EmulatorSettingsScope): ScopeContext => {
  if (scope.kind === "global") {
    return {
      inheritedAspectRatio: "auto",
      ownAspectRatio: store.global.aspectRatio,
      ownOptions: store.global.options,
      parentOptions: {},
      scope,
    };
  }
  if (scope.kind === "system") {
    const override = store.systems[scope.system];
    return {
      core: findSystemInfo(scope.system)?.core,
      inheritedAspectRatio: store.global.aspectRatio,
      ownAspectRatio: override?.aspectRatio,
      ownOptions: override?.options ?? {},
      parentOptions: store.global.options,
      scope,
      system: scope.system,
    };
  }
  const game = store.games[scope.sha1];
  const system = game?.system ?? systemForCore(game?.core);
  const systemOverride = system ? store.systems[system] : undefined;
  const meta: EmulatorGameMeta = {
    ...(game?.core ? { core: game.core } : {}),
    ...(game?.label ? { label: game.label } : {}),
    ...(system ? { system } : {}),
  };
  return {
    core: game?.core ?? findSystemInfo(system)?.core,
    game,
    inheritedAspectRatio: systemOverride?.aspectRatio ?? store.global.aspectRatio,
    meta,
    ownAspectRatio: game?.aspectRatio,
    ownOptions: game?.options ?? {},
    parentOptions: { ...store.global.options, ...systemOverride?.options },
    scope,
    system,
  };
};

const scopeDisplayLabel = (context: ScopeContext, localizer: Localizer): string => {
  if (context.scope.kind === "global") return localizer.message("ui.settings.emulator.scopeGlobal");
  if (context.scope.kind === "system") return findSystemInfo(context.scope.system)?.label ?? context.scope.system;
  return context.game?.label || context.scope.sha1.slice(0, 8);
};

const emulatorScopeKey = (scope: EmulatorSettingsScope): string => {
  if (scope.kind === "global") return "global";
  if (scope.kind === "system") return `system:${scope.system}`;
  return `game:${scope.sha1}`;
};

const withCurrentChoice = (choices: readonly OptionChoice[], value: string): OptionChoice[] => {
  const list = [...choices];
  if (value && !list.some((choice) => choice.value === value)) {
    list.push({ label: value, value });
  }
  return list;
};

const inheritedChoiceLabel = (descriptor: OptionDescriptor, value: string): string =>
  descriptor.choices.find((choice) => choice.value === value)?.label ?? value;

const OptionSelectRow = ({
  id,
  label,
  value,
  choices,
  inheritedLabel,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  choices: readonly OptionChoice[];
  inheritedLabel?: string;
  onChange: (value: string) => void;
}) => (
  <div className="setrow">
    <span className="slabel">
      <label htmlFor={id}>{label}</label>
    </span>
    <span className="sctl">
      <DropdownSelect
        className="select"
        id={id}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        {inheritedLabel === undefined ? null : <option value="">{inheritedLabel}</option>}
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </DropdownSelect>
    </span>
  </div>
);

const VideoOptionRow = ({
  context,
  descriptor,
  localizer,
}: {
  context: ScopeContext;
  descriptor: OptionDescriptor;
  localizer: Localizer;
}) => {
  const inherited = context.scope.kind !== "global";
  const currentRaw = context.ownOptions[descriptor.name];
  const value = inherited ? (currentRaw ?? "") : (currentRaw ?? descriptor.defaultValue);
  const inheritedValue = context.parentOptions[descriptor.name] ?? descriptor.defaultValue;
  const inheritedLabel = inherited
    ? localizer.message("ui.settings.emulator.inherit", {
        value: inheritedChoiceLabel(descriptor, inheritedValue),
      })
    : undefined;
  const onChange = (next: string) => {
    setEmulatorOption(context.scope, { name: descriptor.name, value: next === "" ? undefined : next }, context.meta);
  };
  return (
    <OptionSelectRow
      choices={withCurrentChoice(descriptor.choices, value)}
      id={`settings-emulator-option-${descriptor.name}`}
      inheritedLabel={inheritedLabel}
      label={descriptor.label}
      onChange={onChange}
      value={value}
    />
  );
};

const AspectRatioRow = ({ context, localizer }: { context: ScopeContext; localizer: Localizer }) => {
  const inherited = context.scope.kind !== "global";
  const current = context.ownAspectRatio;
  const value = inherited ? (current ?? "") : (current ?? "auto");
  const choices = EMULATOR_ASPECT_RATIOS.map((ratio) => ({ label: aspectLabel(localizer, ratio), value: ratio }));
  const inheritedLabel = inherited
    ? localizer.message("ui.settings.emulator.inherit", {
        value: aspectLabel(localizer, context.inheritedAspectRatio),
      })
    : undefined;
  return (
    <OptionSelectRow
      choices={withCurrentChoice(choices, value)}
      id="settings-emulator-aspect-ratio"
      inheritedLabel={inheritedLabel}
      label={localizer.message("ui.player.setting.aspectRatio")}
      onChange={(next) => {
        const ratio = next === "" ? undefined : normalizeEmulatorAspectRatio(next);
        setEmulatorAspectRatio(context.scope, ratio, context.meta);
      }}
      value={value}
    />
  );
};

const VideoSection = ({ context, localizer }: { context: ScopeContext; localizer: Localizer }) => {
  const rewindOnly = ["rewindEnabled", "rewind-granularity"];
  const descriptors = buildVideoDescriptors(localizer).filter(
    ({ name }) => systemSupportsRewind(context.system) || !rewindOnly.includes(name),
  );
  const renderRow = (descriptor: OptionDescriptor) => (
    <VideoOptionRow context={context} descriptor={descriptor} key={descriptor.name} localizer={localizer} />
  );
  return (
    <>
      <h3 className="emulator-settings-subhead" id="settings-emulator-video" tabIndex={-1}>
        {localizer.message("ui.settings.emulator.groupVideoSpeed")}
      </h3>
      {descriptors.flatMap((descriptor, index) => {
        const row = renderRow(descriptor);
        return index === 0
          ? [row, <AspectRatioRow context={context} key="aspect-ratio" localizer={localizer} />]
          : [row];
      })}
      {context.system === "ps2" && context.scope.kind !== "global"
        ? renderRow(buildSaveIntervalDescriptor(localizer))
        : null}
    </>
  );
};

const AudioSection = ({
  localizer,
  showGlobalNote,
  store,
}: {
  localizer: Localizer;
  showGlobalNote: boolean;
  store: EmulatorSettingsStore;
}) => {
  const volumePercent = store.global.muted ? 0 : Math.round(store.global.volume * 100);
  return (
    <>
      <h3 className="emulator-settings-subhead" id="settings-emulator-audio" tabIndex={-1}>
        {localizer.message("ui.settings.emulator.groupAudio")}
      </h3>
      {showGlobalNote ? (
        <p className="emulator-settings-note">{localizer.message("ui.settings.emulator.audioGlobalNote")}</p>
      ) : null}
      <div className="setchecks">
        <label className="popt opt">
          <input
            checked={store.global.muted}
            onChange={(event) => setEmulatorAudio({ muted: event.currentTarget.checked })}
            type="checkbox"
          />
          {localizer.message("ui.player.mute")}
        </label>
      </div>
      <div className="srange">
        <div className="srange-head">
          <span className="srange-label">
            <label htmlFor="settings-emulator-volume">{localizer.message("ui.player.volume")}</label>
          </span>
          <span className="v">{volumePercent}%</span>
        </div>
        <input
          aria-valuetext={`${volumePercent}%`}
          id="settings-emulator-volume"
          max={100}
          min={0}
          onChange={(event) => setEmulatorAudio({ volume: Number(event.currentTarget.value) / 100 })}
          step={1}
          type="range"
          value={volumePercent}
        />
      </div>
    </>
  );
};

const emulatorScopeControls = (store: EmulatorSettingsStore, context: ScopeContext): EmulatorControlsMap => {
  const inherited = resolveInheritedControls(store, context.scope);
  const base =
    context.scope.kind === "game" && context.system && context.game?.system !== context.system
      ? mergeControlsMaps(inherited, store.systems[context.system]?.controls)
      : inherited;
  const own =
    context.scope.kind === "global"
      ? store.global.controls
      : context.scope.kind === "system"
        ? store.systems[context.scope.system]?.controls
        : context.game?.controls;
  return mergeControlsMaps(base, own);
};

const bindingView = (binding: EmulatorControlBinding | undefined): EmulatorControlBindingView => ({
  autofire: binding?.autofire === true,
  key:
    binding?.keyCode === undefined
      ? ""
      : (EMULATOR_KEY_MAP[binding.keyCode] ?? (binding.keyCode ? String(binding.keyCode) : "")),
  pad: binding?.gamepad ?? "",
});

const blankControls = (): EmulatorControlsMap => {
  const map: EmulatorControlsMap = {};
  for (let player = 0; player < 4; player += 1) {
    const controls: Partial<Record<number, EmulatorControlBinding>> = {};
    for (let id = 0; id < 30; id += 1) controls[id] = { keyCode: 0 };
    map[player] = controls;
  }
  return map;
};

const PadSettings = ({
  directionSystem,
  localizer,
  store,
}: {
  directionSystem?: PadSystem;
  localizer: Localizer;
  store: EmulatorSettingsStore;
}) => {
  const pad = store.global.pad;
  const modeChoices = EMULATOR_PAD_MODES.map((mode) => ({
    label: localizer.message(`ui.player.pad.${mode}`),
    value: mode,
  }));
  const sizeChoices = EMULATOR_PAD_SIZES.map((size) => ({
    label: localizer.message(`ui.player.size.${size}`),
    value: size,
  }));
  const opacityChoices = EMULATOR_PAD_OPACITIES.map((opacity) => ({ label: `${opacity}%`, value: opacity }));
  const direction = directionSystem
    ? (store.systems[directionSystem]?.padDirection ?? defaultDirection(directionSystem))
    : undefined;
  return (
    <>
      <OptionSelectRow
        choices={modeChoices}
        id="settings-emulator-pad-mode"
        label={localizer.message("ui.player.setting.padMode")}
        onChange={(value) => {
          const mode = EMULATOR_PAD_MODES.find((choice) => choice === value);
          if (mode) setEmulatorPadGlobal({ mode });
        }}
        value={pad.mode}
      />
      {directionSystem && direction ? (
        <OptionSelectRow
          choices={[
            { label: localizer.message("ui.player.pad.dpad"), value: "dpad" },
            { label: localizer.message("ui.player.pad.stick"), value: "stick" },
          ]}
          id="settings-emulator-pad-direction"
          label={localizer.message("ui.player.setting.padDirection")}
          onChange={(value) => setEmulatorPadDirection(directionSystem, value === "dpad" ? "dpad" : "stick")}
          value={direction}
        />
      ) : null}
      <OptionSelectRow
        choices={sizeChoices}
        id="settings-emulator-pad-size"
        label={localizer.message("ui.player.setting.padSize")}
        onChange={(value) => {
          const size = EMULATOR_PAD_SIZES.find((choice) => choice === value);
          if (size) setEmulatorPadGlobal({ size });
        }}
        value={pad.size}
      />
      <OptionSelectRow
        choices={opacityChoices}
        id="settings-emulator-pad-opacity"
        label={localizer.message("ui.player.setting.padOpacity")}
        onChange={(value) => {
          const opacity = EMULATOR_PAD_OPACITIES.find((choice) => choice === value);
          if (opacity) setEmulatorPadGlobal({ opacity });
        }}
        value={pad.opacity}
      />
      <div className="setchecks">
        <label className="popt opt">
          <input
            checked={pad.keyLabels}
            onChange={(event) => setEmulatorPadGlobal({ keyLabels: event.currentTarget.checked })}
            type="checkbox"
          />
          {localizer.message("ui.player.setting.padKeys")}
        </label>
        <label className="popt opt">
          <input
            checked={pad.leftHanded}
            onChange={(event) => setEmulatorPadGlobal({ leftHanded: event.currentTarget.checked })}
            type="checkbox"
          />
          {localizer.message("ui.player.setting.leftHanded")}
        </label>
        <label className="popt opt">
          <input
            checked={pad.doubleTapClick}
            onChange={(event) => setEmulatorPadGlobal({ doubleTapClick: event.currentTarget.checked })}
            type="checkbox"
          />
          {localizer.message("ui.player.setting.padDoubleTap")}
        </label>
      </div>
    </>
  );
};

const PlayerPreferenceRows = ({ localizer, store }: { localizer: Localizer; store: EmulatorSettingsStore }) => (
  <>
    <OptionSelectRow
      choices={EMULATOR_RECENT_SAVE_COUNTS.map((count) => ({ label: String(count), value: String(count) }))}
      id="settings-emulator-saves-kept"
      label={localizer.message("ui.player.setting.savesKept")}
      onChange={(value) => {
        const count = Number(value);
        if (EMULATOR_RECENT_SAVE_COUNTS.some((choice) => choice === count)) {
          setEmulatorPlayerPreferences({ savesKept: count });
        }
      }}
      value={String(store.global.player.savesKept)}
    />
    <OptionSelectRow
      choices={EMULATOR_SLOT_SIZES.map((size) => ({
        label: localizer.message(`ui.player.size.${size}`),
        value: size,
      }))}
      id="settings-emulator-slot-size"
      label={localizer.message("ui.player.setting.pictureSize")}
      onChange={(value) => {
        const size = EMULATOR_SLOT_SIZES.find((choice) => choice === value);
        if (size) setEmulatorPlayerPreferences({ slotSize: size });
      }}
      value={store.global.player.slotSize}
    />
  </>
);

const AutoSaveSection = ({ localizer, store }: { localizer: Localizer; store: EmulatorSettingsStore }) => {
  const { autoSave, autoSaveMinutes, stopSave } = autoSaveChoices(store.global.player);
  return (
    <>
      <h3 className="emulator-settings-subhead" id="settings-emulator-auto-save" tabIndex={-1}>
        {localizer.message("ui.player.autoSave")}
      </h3>
      <div className="setchecks">
        <label className="popt opt">
          <input
            checked={autoSave}
            onChange={(event) => setEmulatorPlayerPreferences({ autoSave: event.currentTarget.checked })}
            type="checkbox"
          />
          {localizer.message("ui.player.setting.autoSave")}
        </label>
      </div>
      {autoSave ? (
        <OptionSelectRow
          choices={EMULATOR_AUTO_SAVE_MINUTES.map((count) => ({
            label: localizer.message("ui.player.setting.minutes", { count }),
            value: String(count),
          }))}
          id="settings-emulator-auto-save-minutes"
          label={localizer.message("ui.player.setting.autoSaveMinutes")}
          onChange={(value) => setEmulatorPlayerPreferences({ autoSaveMinutes: Number(value) })}
          value={String(autoSaveMinutes)}
        />
      ) : null}
      <OptionSelectRow
        choices={EMULATOR_STOP_SAVES.map((value) => ({
          label: localizer.message(`ui.player.setting.stopSave.${value}`),
          value,
        }))}
        id="settings-emulator-stop-save"
        label={localizer.message("ui.player.setting.stopSave")}
        onChange={(value) => {
          const choice = EMULATOR_STOP_SAVES.find((candidate) => candidate === value);
          if (choice) setEmulatorPlayerPreferences({ stopSave: choice });
        }}
        value={stopSave}
      />
    </>
  );
};

const ControlsSection = ({
  context,
  localizer,
  store,
}: {
  context: ScopeContext;
  localizer: Localizer;
  store: EmulatorSettingsStore;
}) => {
  const [bindingTarget, setBindingTarget] = useState<{
    scopeKey: string;
    target: EmulatorBindingTarget;
  } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const scopeKey = emulatorScopeKey(context.scope);
  const binding = bindingTarget?.scopeKey === scopeKey ? bindingTarget.target : null;
  const startBinding = (target: EmulatorBindingTarget) => setBindingTarget({ scopeKey, target });
  const cancelBinding = () => setBindingTarget(null);
  const controls = emulatorControlsForSystem(context.system);
  const effective = emulatorScopeControls(store, context);
  const rows: EmulatorControlRow[] = controls.map((control) => ({
    ...control,
    players: [0, 1, 2, 3].map((player) => bindingView(effective[player]?.[control.id])),
  }));
  const writeBinding = (target: EmulatorBindingTarget, next: EmulatorControlBinding | undefined) =>
    setEmulatorControlBinding(context.scope, {
      binding: next,
      buttonId: target.id,
      meta: context.meta,
      player: target.player,
    });
  const onKey = (target: EmulatorBindingTarget, keyCode: number) => {
    const existing = effective[target.player]?.[target.id];
    writeBinding(target, {
      ...(existing?.autofire ? { autofire: true } : {}),
      ...(existing?.gamepad ? { gamepad: existing.gamepad } : {}),
      keyCode,
    });
    cancelBinding();
  };
  const onAutofire = (target: EmulatorBindingTarget, value: boolean) => {
    const existing = effective[target.player]?.[target.id];
    writeBinding(target, {
      ...(existing?.gamepad ? { gamepad: existing.gamepad } : {}),
      ...(value ? { autofire: true } : {}),
      keyCode: existing?.keyCode ?? 0,
    });
  };
  const directionSystem =
    context.scope.kind !== "global" && context.system && context.system !== "generic" ? context.system : undefined;
  return (
    <div className="emulator-settings-drawer" id="settings-emulator-controls" tabIndex={-1}>
      <Drawer
        label={localizer.message("ui.settings.emulator.groupControls")}
        onToggle={setDrawerOpen}
        open={drawerOpen}
      >
        {drawerOpen ? (
          <>
            <h4 className="emulator-settings-drawer-heading">
              {localizer.message("ui.settings.emulator.controlsTitle")}
            </h4>
            <ControlsBindingList
              binding={binding}
              controls={rows}
              onAutofire={onAutofire}
              onCancelBinding={cancelBinding}
              onClear={(target) => writeBinding(target, { keyCode: 0 })}
              onClearAll={() => replaceEmulatorControls(context.scope, blankControls(), context.meta)}
              onKey={onKey}
              onReset={() => replaceEmulatorControls(context.scope, undefined, context.meta)}
              onStartBinding={startBinding}
              waitingText={localizer.message("ui.settings.emulator.pressKey")}
            />
            <h4 className="emulator-settings-drawer-heading">{localizer.message("ui.settings.emulator.padTitle")}</h4>
            <div className="setgroup">
              <PadSettings directionSystem={directionSystem} localizer={localizer} store={store} />
            </div>
            <div className="setgroup emulator-settings-player-prefs">
              <PlayerPreferenceRows localizer={localizer} store={store} />
            </div>
          </>
        ) : null}
      </Drawer>
    </div>
  );
};

const SavedOptionRow = ({
  localizer,
  name,
  onClear,
  value,
}: {
  localizer: Localizer;
  name: string;
  onClear: () => void;
  value: string;
}) => (
  <div className="setrow">
    <span className="slabel">
      <code className="emulator-option-key">{name}</code>
    </span>
    <span className="sctl">
      <span className="emulator-option-value">
        <span>{value}</span>
        <button
          aria-label={`${localizer.message("ui.settings.emulator.removeOption")}: ${name}`}
          className="btn slim ghost"
          onClick={onClear}
          type="button"
        >
          {localizer.message("ui.settings.emulator.removeOption")}
        </button>
      </span>
    </span>
  </div>
);

const CoreOptionRow = ({
  context,
  localizer,
  option,
}: {
  context: ScopeContext;
  localizer: Localizer;
  option: CachedCoreOption;
}) => {
  const inheritedRaw = context.parentOptions[option.key] ?? option.defaultValue;
  const inheritedLabel =
    option.choices.find((choice) => choice.value === inheritedRaw)?.label ?? (inheritedRaw || option.key);
  const value = context.ownOptions[option.key] ?? "";
  return (
    <OptionSelectRow
      choices={withCurrentChoice(option.choices, value)}
      id={`settings-emulator-core-${option.key}`}
      inheritedLabel={localizer.message("ui.settings.emulator.inherit", { value: inheritedLabel })}
      label={option.label || option.key}
      onChange={(next) =>
        setEmulatorOption(context.scope, { name: option.key, value: next === "" ? undefined : next }, context.meta)
      }
      value={value}
    />
  );
};

const GlobalCoreOptions = ({ context, localizer }: { context: ScopeContext; localizer: Localizer }) => {
  const saved = Object.entries(context.ownOptions).filter(([name]) => !isEmulatorUiOptionKey(name));
  if (!saved.length) {
    const note = `${localizer.message("ui.settings.emulator.groupCoreOptions")}: ${localizer.message(
      "ui.settings.emulator.scopeSystem",
    )} / ${localizer.message("ui.settings.emulator.scopeGame")}`;
    return <p className="emulator-settings-note">{note}</p>;
  }
  return (
    <>
      <h4 className="emulator-settings-drawer-heading">{localizer.message("ui.settings.emulator.savedCoreOptions")}</h4>
      {saved.map(([name, value]) => (
        <SavedOptionRow
          key={name}
          localizer={localizer}
          name={name}
          onClear={() => setEmulatorOption(context.scope, { name, value: undefined })}
          value={value}
        />
      ))}
    </>
  );
};

const ScopedCoreOptions = ({
  catalog,
  context,
  localizer,
}: {
  catalog: EmulatorCoreOptionsCatalog;
  context: ScopeContext;
  localizer: Localizer;
}) => {
  const discovered = context.core ? (catalog[context.core]?.options ?? []) : [];
  const discoveredKeys = new Set(discovered.map((option) => option.key));
  const extras = Object.entries(context.ownOptions).filter(
    ([name]) => !(discoveredKeys.has(name) || isEmulatorUiOptionKey(name)),
  );
  const cheats = context.scope.kind === "game" ? (context.game?.cheats ?? []) : [];
  const hasOptions = discovered.length > 0 || extras.length > 0;
  return (
    <>
      {context.scope.kind === "game" && cheats.length ? (
        <p className="emulator-settings-note">
          {localizer.messageCount("ui.settings.emulator.cheatsCount", cheats.length)}
        </p>
      ) : null}
      {discovered.map((option) => (
        <CoreOptionRow context={context} key={option.key} localizer={localizer} option={option} />
      ))}
      {extras.length ? (
        <>
          <h4 className="emulator-settings-drawer-heading">
            {localizer.message("ui.settings.emulator.savedCoreOptions")}
          </h4>
          {extras.map(([name, value]) => (
            <SavedOptionRow
              key={name}
              localizer={localizer}
              name={name}
              onClear={() => setEmulatorOption(context.scope, { name, value: undefined }, context.meta)}
              value={value}
            />
          ))}
        </>
      ) : null}
      {hasOptions ? null : (
        <p className="emulator-settings-note">{localizer.message("ui.settings.emulator.noCoreOptions")}</p>
      )}
    </>
  );
};

const CoreOptionsSection = ({
  catalog,
  context,
  localizer,
}: {
  catalog: EmulatorCoreOptionsCatalog;
  context: ScopeContext;
  localizer: Localizer;
}) => (
  <>
    <h3 className="emulator-settings-subhead" id="settings-emulator-core-options" tabIndex={-1}>
      {localizer.message("ui.settings.emulator.groupCoreOptions")}
    </h3>
    {context.scope.kind === "global" ? (
      <GlobalCoreOptions context={context} localizer={localizer} />
    ) : (
      <ScopedCoreOptions catalog={catalog} context={context} localizer={localizer} />
    )}
  </>
);

const gameOptionLabel = (sha1: string, game: EmulatorGameOverride): string => {
  const short = sha1.slice(0, 8);
  return game.label ? `${game.label} · ${short}` : short;
};

const ScopePicker = ({
  canReset,
  games,
  localizer,
  onGameChange,
  onResetRequest,
  onScopeKindChange,
  onSystemChange,
  scopeKind,
  scopeLabel,
  selectedGameSha1,
  system,
}: {
  canReset: boolean;
  games: [string, EmulatorGameOverride][];
  localizer: Localizer;
  onGameChange: (sha1: string) => void;
  onResetRequest: () => void;
  onScopeKindChange: (kind: ScopeKind) => void;
  onSystemChange: (system: PadSystem) => void;
  scopeKind: ScopeKind;
  scopeLabel: string;
  selectedGameSha1: string;
  system: PadSystem;
}) => (
  <>
    <div className="emulator-settings-scope">
      <fieldset className="seg">
        <legend className="sr-only">{localizer.message("ui.settings.emulator.scope")}</legend>
        {SCOPE_OPTIONS.map((option) => (
          <button
            aria-pressed={scopeKind === option.kind}
            className="seg-btn"
            key={option.kind}
            onClick={() => onScopeKindChange(option.kind)}
            type="button"
          >
            {localizer.message(option.messageId)}
          </button>
        ))}
      </fieldset>
      <button className="btn slim ghost" disabled={!canReset} onClick={onResetRequest} type="button">
        <RotateCcw aria-hidden="true" />
        {localizer.message("ui.settings.emulator.resetScope", { scope: scopeLabel })}
      </button>
    </div>
    {scopeKind === "system" ? (
      <div className="setrow">
        <span className="slabel">
          <label htmlFor="settings-emulator-system">{localizer.message("ui.settings.emulator.selectSystem")}</label>
        </span>
        <span className="sctl">
          <DropdownSelect
            className="select"
            id="settings-emulator-system"
            onChange={(event) => {
              const next = EMULATOR_SYSTEMS.find((entry) => entry.system === event.currentTarget.value);
              if (next) onSystemChange(next.system);
            }}
            value={system}
          >
            {EMULATOR_SYSTEMS.map((entry) => (
              <option key={entry.system} value={entry.system}>
                {entry.label}
              </option>
            ))}
          </DropdownSelect>
        </span>
      </div>
    ) : null}
    {scopeKind === "game" ? (
      games.length ? (
        <div className="setrow">
          <span className="slabel">
            <label htmlFor="settings-emulator-game">{localizer.message("ui.settings.emulator.selectGame")}</label>
          </span>
          <span className="sctl">
            <DropdownSelect
              className="select"
              id="settings-emulator-game"
              onChange={(event) => onGameChange(event.currentTarget.value)}
              value={selectedGameSha1}
            >
              {games.map(([sha1, game]) => (
                <option key={sha1} value={sha1}>
                  {gameOptionLabel(sha1, game)}
                </option>
              ))}
            </DropdownSelect>
          </span>
        </div>
      ) : (
        <p className="emulator-settings-note">{localizer.message("ui.settings.emulator.noGames")}</p>
      )
    ) : null}
  </>
);

const EmulatorSettingsSection = () => {
  const localizer = useUiLocalizer();
  const store = useEmulatorSettings();
  const catalog = useCoreOptionsCatalog();
  const [scopeKind, setScopeKind] = useState<ScopeKind>("global");
  const [system, setSystem] = useState<PadSystem>("nes");
  const [selectedGameSha1, setSelectedGameSha1] = useState("");
  const [confirmingReset, setConfirmingReset] = useState(false);
  const games = Object.entries(store.games);
  const gameSha1 = selectedGameSha1 && store.games[selectedGameSha1] ? selectedGameSha1 : (games[0]?.[0] ?? "");
  const scope = emulatorSettingsScopeFor(scopeKind, system, gameSha1);
  const context = scopeKind === "game" && !gameSha1 ? undefined : buildScopeContext(store, scope);
  const scopeLabel = context
    ? scopeDisplayLabel(context, localizer)
    : localizer.message("ui.settings.emulator.scopeGame");
  const confirmReset = () => {
    if (context) resetEmulatorScope(context.scope);
    setConfirmingReset(false);
  };
  return (
    <div className="setgroup settings-emulator-group" id={settingsGroupId("Emulator")}>
      <div className="gtitle">{localizer.message("ui.settings.section.emulator")}</div>
      <p className="emulator-settings-note">{localizer.message("ui.settings.emulator.description")}</p>
      <ScopePicker
        canReset={context !== undefined}
        games={games}
        localizer={localizer}
        onGameChange={setSelectedGameSha1}
        onResetRequest={() => setConfirmingReset(true)}
        onScopeKindChange={setScopeKind}
        onSystemChange={setSystem}
        scopeKind={scopeKind}
        scopeLabel={scopeLabel}
        selectedGameSha1={gameSha1}
        system={system}
      />
      {context ? <VideoSection context={context} localizer={localizer} /> : null}
      <AudioSection localizer={localizer} showGlobalNote={scopeKind !== "global"} store={store} />
      {scopeKind === "global" ? <AutoSaveSection localizer={localizer} store={store} /> : null}
      {context ? <ControlsSection context={context} localizer={localizer} store={store} /> : null}
      {context ? <CoreOptionsSection catalog={catalog} context={context} localizer={localizer} /> : null}
      <ConfirmDialog
        body={localizer.message("ui.settings.emulator.resetConfirmBody", { scope: scopeLabel })}
        cancelLabel={localizer.message("ui.common.cancel")}
        confirmLabel={localizer.message("ui.settings.emulator.resetConfirm")}
        danger
        onCancel={() => setConfirmingReset(false)}
        onConfirm={confirmReset}
        open={confirmingReset}
        title={localizer.message("ui.settings.emulator.resetConfirmTitle")}
      />
    </div>
  );
};

export { EmulatorSettingsSection };
