import { useId } from "react";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import type { EmulatorPlayerCommand } from "./components/emulator-player-controls.ts";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { ControlsBindingList } from "./emulator-controls-binding-list.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

type PlayerCommandSender = (command: EmulatorPlayerCommand, value?: unknown) => void;

const ControlsEditor = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const rows = data.controls.map((control) => ({
    canAutofire: control.canAutofire,
    id: control.id,
    label: control.label,
    players: control.players,
  }));
  return (
    <ControlsBindingList
      binding={data.binding}
      controls={rows}
      onAutofire={(target, value) => send("autofire", { ...target, value })}
      onCancelBinding={() => send("bind-cancel")}
      onClear={(target) => send("bind-clear", target)}
      onClearAll={() => send("bind-clear-all")}
      onKey={(_target, keyCode) => send("bind-key", keyCode)}
      onReset={() => send("bind-reset")}
      onStartBinding={(target) => send("bind-start", target)}
      renderPlayerExtra={(player) => (
        <div className="setgroup">
          <div className="setrow">
            <span className="slabel">
              <label htmlFor={`${id}-gamepad`}>{localizer.message("ui.player.gamepad")}</label>
            </span>
            <span className="sctl">
              <DropdownSelect
                className="select"
                id={`${id}-gamepad`}
                onChange={(event) => send("gamepad", { name: event.currentTarget.value, player })}
                value={data.selectedGamepads[player] ?? ""}
              >
                <option value="">{localizer.message("ui.player.notConnected")}</option>
                {data.gamepads.map((name) => (
                  <option key={name} value={name}>
                    {name.replace(/_\d+$/, "")}
                  </option>
                ))}
              </DropdownSelect>
            </span>
          </div>
        </div>
      )}
    />
  );
};

export { ControlsEditor };
export type { PlayerCommandSender };
