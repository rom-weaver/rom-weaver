import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import {
  MENU_TABS,
  type MenuRow,
  type MenuScope,
  type MenuTab,
  searchMenuRows,
  TAB_MESSAGES,
} from "./emulator-menu-features.ts";
import { MenuRows } from "./emulator-menu-row.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

type EmulatorPlayerMenuProps = {
  tab: MenuTab;
  /** The sections the running core can fill. */
  tabs: readonly MenuTab[];
  onTabChange: (tab: MenuTab) => void;
  /** `focusGame` hands the keyboard to the game, for a press that asks to play on. */
  onClose: (focusGame?: boolean) => void;
  rows: readonly MenuRow[];
  /** What a section draws above its rows. */
  sections: Partial<Record<MenuTab, ReactNode>>;
  /** The game has no player, so what needs one is disabled. */
  stopped: boolean;
  /** A changed setting waits for the core to start again. */
  restartNeeded: boolean;
  onRestartPlayer: () => void;
  scope?: {
    systemLabel: string;
    value: MenuScope;
    onChange: (value: MenuScope) => void;
  };
};

/** Moves the selection the way the settings console's tabs do; undefined for a key that moves nothing. */
const nextTab = (key: string, tabs: readonly MenuTab[], tab: MenuTab) => {
  const step = { ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1 }[key];
  if (step) return tabs.at((tabs.indexOf(tab) + step) % tabs.length);
  if (key === "Home") return tabs[0];
  return key === "End" ? tabs.at(-1) : undefined;
};

/**
 * Moves the running game into the room beside the docked menu. It only transforms the frame. A paused core does not
 * redraw, so a resized canvas would stay blank.
 */
const usePictureBesideMenu = (menuRef: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const menu = menuRef.current;
    const stage = menu?.closest<HTMLElement>(".emulator-player-stage");
    const frame = stage?.querySelector<HTMLElement>(".emulator-player-frame");
    if (!(menu && stage && frame)) return;
    const placeFrame = () => {
      // Nothing is left beside a menu that covers the whole player.
      const room = menu.offsetLeft;
      const docked = room > 0;
      frame.style.translate = docked ? `${(room - stage.clientWidth) / 2}px` : "";
      frame.style.scale = docked ? String(Math.min(1, room / frame.offsetWidth)) : "";
    };
    placeFrame();
    const observer = new ResizeObserver(placeFrame);
    for (const element of [stage, menu, frame]) observer.observe(element);
    return () => {
      observer.disconnect();
      frame.style.translate = "";
      frame.style.scale = "";
    };
  }, [menuRef]);
};

/** Takes the focus while the menu is open. Then hands it back to what opened it. */
const useMenuFocus = (menuRef: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const opener = document.activeElement;
    // The menu itself takes the focus. No control wears a ring before someone reaches it.
    menuRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [menuRef]);
};

const MenuTabs = ({
  id,
  tabs,
  selected,
  onTabChange,
}: {
  id: string;
  tabs: readonly MenuTab[];
  /** Unset while a search shows every section. */
  selected: MenuTab | undefined;
  onTabChange: (tab: MenuTab) => void;
}) => {
  const localizer = useUiLocalizer();
  const move = (event: ReactKeyboardEvent) => {
    const next = nextTab(event.key, tabs, selected ?? "play");
    if (!next) return;
    event.preventDefault();
    onTabChange(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };
  return (
    <div
      aria-label={localizer.message("ui.player.menu")}
      aria-orientation="vertical"
      className="emulator-menu-tabs"
      onKeyDown={move}
      role="tablist"
    >
      {tabs.map((name) => (
        <button
          aria-controls={`${id}-panel`}
          aria-selected={selected === name}
          className="emulator-menu-tab"
          id={`${id}-${name}`}
          key={name}
          onClick={() => onTabChange(name)}
          role="tab"
          tabIndex={(selected ?? "play") === name ? 0 : -1}
          type="button"
        >
          {localizer.message(TAB_MESSAGES[name])}
        </button>
      ))}
    </div>
  );
};

const SearchResults = ({
  matches,
  query,
  stopped,
  onOpenTab,
}: {
  matches: readonly MenuRow[];
  query: string;
  stopped: boolean;
  onOpenTab: (tab: MenuTab) => void;
}) => {
  const localizer = useUiLocalizer();
  if (!matches.length) return <p>{localizer.message("ui.player.noMatches", { query })}</p>;
  return MENU_TABS.map((name) => {
    const rows = matches.filter((row) => row.tab === name).map((row) => ({ ...row, group: "" }));
    if (!rows.length) return null;
    return (
      <div key={name}>
        <h4>{localizer.message(TAB_MESSAGES[name])}</h4>
        <MenuRows onOpenTab={onOpenTab} rows={rows} stopped={stopped} />
      </div>
    );
  });
};

type MenuScopeProps = NonNullable<EmulatorPlayerMenuProps["scope"]>;

const MenuTop = ({
  onClose,
  onTabChange,
  query,
  setQuery,
  stopped,
  tab,
  tabs,
}: {
  onClose: (focusGame?: boolean) => void;
  onTabChange: (tab: MenuTab) => void;
  query: string;
  setQuery: (query: string) => void;
  stopped: boolean;
  tab: MenuTab;
  tabs: readonly MenuTab[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="emulator-menu-top">
      <DropdownSelect
        aria-label={localizer.message("ui.player.section")}
        className="select emulator-menu-section"
        onChange={(event) => onTabChange(event.currentTarget.value as MenuTab)}
        value={tab}
      >
        {tabs.map((name) => (
          <option key={name} value={name}>
            {localizer.message(TAB_MESSAGES[name])}
          </option>
        ))}
      </DropdownSelect>
      <input
        aria-label={localizer.message("ui.player.search")}
        className="input"
        onChange={(event) => setQuery(event.currentTarget.value)}
        placeholder={localizer.message("ui.player.search")}
        type="search"
        value={query}
      />
      <button className="btn slim emulator-menu-close" onClick={(event) => onClose(event.detail > 0)} type="button">
        {localizer.message(stopped ? "ui.common.close" : "ui.player.resume")}
      </button>
    </div>
  );
};

const MenuScopeSection = ({ scope }: { scope: MenuScopeProps }) => {
  const localizer = useUiLocalizer();
  const choices: { label: string; value: MenuScope }[] = [
    { label: localizer.message("ui.player.scope.global"), value: "global" },
    { label: localizer.message("ui.player.scope.system", { system: scope.systemLabel }), value: "system" },
    { label: localizer.message("ui.player.scope.game"), value: "game" },
  ];
  return (
    <div className="emulator-menu-scope" title={localizer.message("ui.player.scope.hint")}>
      <span className="emulator-menu-scope-label">{localizer.message("ui.player.scope.label")}</span>
      <fieldset className="seg">
        <legend className="sr-only">{localizer.message("ui.player.scope.label")}</legend>
        {choices.map((choice) => (
          <button
            aria-pressed={scope.value === choice.value}
            className="seg-btn"
            key={choice.value}
            onClick={() => scope.onChange(choice.value)}
            type="button"
          >
            {choice.label}
          </button>
        ))}
      </fieldset>
      <p className="emulator-menu-scope-hint">{localizer.message("ui.player.scope.hint")}</p>
    </div>
  );
};

const MenuBody = ({
  id,
  onOpenTab,
  own,
  query,
  rows,
  searching,
  sections,
  stopped,
  tab,
}: {
  id: string;
  onOpenTab: (tab: MenuTab) => void;
  own: readonly MenuRow[];
  query: string;
  rows: readonly MenuRow[];
  searching: boolean;
  sections: Partial<Record<MenuTab, ReactNode>>;
  stopped: boolean;
  tab: MenuTab;
}) => {
  const localizer = useUiLocalizer();
  const needsGame = !searching && stopped && own.some((row) => row.needsGame);
  return (
    <div
      aria-label={localizer.message(TAB_MESSAGES[tab])}
      className="emulator-menu-body"
      id={`${id}-panel`}
      key={searching ? "search" : tab}
      role="tabpanel"
    >
      {needsGame ? <p>{localizer.message("ui.player.needsGame")}</p> : null}
      {searching ? (
        <SearchResults matches={searchMenuRows(rows, query)} onOpenTab={onOpenTab} query={query} stopped={stopped} />
      ) : (
        <>
          {sections[tab]}
          <MenuRows onOpenTab={onOpenTab} rows={own} stopped={stopped} />
        </>
      )}
    </div>
  );
};

const RestartNotice = ({ onRestartPlayer }: { onRestartPlayer: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="emulator-menu-restart" role="status">
      <span>{localizer.message("ui.player.restartNeeded")}</span>
      <button className="btn slim" onClick={onRestartPlayer} type="button">
        {localizer.message("ui.player.restartToApply")}
      </button>
    </div>
  );
};

/**
 * The game's menu, docked beside the game inside the player. Sections are a list beside the open one, or a dropdown in
 * a narrow player. A search covers every setting.
 */
const EmulatorPlayerMenu = ({
  tab,
  tabs,
  onTabChange,
  onClose,
  rows,
  sections,
  stopped,
  restartNeeded,
  onRestartPlayer,
  scope,
}: EmulatorPlayerMenuProps) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const menuRef = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  useMenuFocus(menuRef);
  usePictureBesideMenu(menuRef);
  const searching = query.trim() !== "";
  const openTab = (next: MenuTab) => {
    setQuery("");
    onTabChange(next);
  };
  const own = rows.filter((row) => row.tab === tab && !row.searchOnly);
  return (
    <section
      aria-label={localizer.message("ui.player.menu")}
      className="emulator-menu"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
      ref={menuRef}
      tabIndex={-1}
    >
      <MenuTop
        onClose={onClose}
        onTabChange={openTab}
        query={query}
        setQuery={setQuery}
        stopped={stopped}
        tab={tab}
        tabs={tabs}
      />
      {scope ? <MenuScopeSection scope={scope} /> : null}
      <MenuTabs id={id} onTabChange={openTab} selected={searching ? undefined : tab} tabs={tabs} />
      {/* The key starts each section at its top. */}
      <MenuBody
        id={id}
        onOpenTab={openTab}
        own={own}
        query={query}
        rows={rows}
        searching={searching}
        sections={sections}
        stopped={stopped}
        tab={tab}
      />
      {restartNeeded ? <RestartNotice onRestartPlayer={onRestartPlayer} /> : null}
    </section>
  );
};

export { EmulatorPlayerMenu };
