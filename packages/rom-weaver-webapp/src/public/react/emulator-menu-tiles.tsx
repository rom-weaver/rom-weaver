import { Ellipsis, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { join } from "./components/ds/cx.ts";
import type { SlotSize } from "../../storage/browser/emulator-state-slots.ts";

type MenuTileTool = { key: string; icon: LucideIcon; label: string; disabled?: boolean; onClick: () => void };

type MenuTile = {
  key: string;
  name: string;
  detail: string;
  image?: string;
  /** Shown where there is no picture. */
  placeholder: string;
  /** Outlined: the slot written next, or the save in use. */
  marked: boolean;
  pickLabel: string;
  disabled?: boolean;
  onPick: (fromPointer: boolean) => void;
  tools: MenuTileTool[];
};

const ToolButton = ({ tool, tile, large }: { tool: MenuTileTool; tile: MenuTile; large: boolean }) => {
  const Icon = tool.icon;
  return (
    <button
      aria-label={`${tool.label}: ${tile.name}`}
      className="btn slim"
      disabled={tool.disabled}
      onClick={tool.onClick}
      title={tool.label}
      type="button"
    >
      {large ? <Icon aria-hidden="true" /> : tool.label}
    </button>
  );
};

/** Pictures to pick from. A small one has no room for its buttons, so its name opens them in a row of their own. */
const MenuTiles = ({ tiles, size }: { tiles: readonly MenuTile[]; size: SlotSize }) => {
  const [open, setOpen] = useState<string>();
  const small = size === "small";
  return (
    <ul className={join("emulator-tiles", `is-${size}`)}>
      {tiles.map((tile) => {
        const name = (
          <>
            <b>{tile.name}</b>
            <span>{tile.detail}</span>
          </>
        );
        const tools = tile.tools.map((tool) => <ToolButton key={tool.key} large={!small} tile={tile} tool={tool} />);
        const hasMenu = small && tile.tools.length > 0;
        return [
          <li className={join("emulator-tile", tile.marked && "is-marked")} key={tile.key}>
            <button
              aria-label={tile.pickLabel}
              className="emulator-tile-picture"
              disabled={tile.disabled}
              onClick={(event) => tile.onPick(event.detail > 0)}
              type="button"
            >
              {tile.image ? <img alt="" src={tile.image} /> : tile.placeholder}
            </button>
            {hasMenu ? (
              <button
                aria-expanded={open === tile.key}
                className="emulator-tile-name"
                onClick={() => setOpen(open === tile.key ? undefined : tile.key)}
                type="button"
              >
                {name}
                <Ellipsis aria-hidden="true" />
              </button>
            ) : (
              <div className="emulator-tile-name">{name}</div>
            )}
            {small ? null : <div className="emulator-tile-tools">{tools}</div>}
          </li>,
          hasMenu && open === tile.key ? (
            <li className="emulator-tile-row" key={`${tile.key}-tools`}>
              {tools}
            </li>
          ) : null,
        ];
      })}
    </ul>
  );
};

export type { MenuTile };
export { MenuTiles };
