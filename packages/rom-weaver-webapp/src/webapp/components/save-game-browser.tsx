import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

type BrowseFilter = { query: string; system: string };

type GameChoice = { fileOneId: string | null; id: string; name: string; platform: string };

/** Display names for the platform ids the save catalog uses; an unlisted id shows in upper case. */
const PLATFORM_LABELS: Record<string, string> = {
  "game-boy": "Game Boy",
  "game-boy-advance": "Game Boy Advance",
  "game-boy-color": "Game Boy Color",
  genesis: "Genesis",
  "master-system": "Master System",
  "nintendo-64": "Nintendo 64",
  "nintendo-ds": "Nintendo DS",
  nes: "NES",
  "pc-engine-cd": "PC Engine CD",
  psx: "PlayStation",
  saturn: "Saturn",
  snes: "SNES",
};
/** The catalog spells some platforms two ways; fold the short id into the long one so a system lists once. */
const PLATFORM_ALIASES: Record<string, string> = { gba: "game-boy-advance", n64: "nintendo-64", nds: "nintendo-ds" };
const canonicalPlatform = (platform: string) => PLATFORM_ALIASES[platform] ?? platform;
const platformLabel = (platform: string) => PLATFORM_LABELS[platform] ?? platform.toUpperCase();

const FILE_ONE_SUFFIX = / \(File 1 schema\)$/;

/**
 * One choice per game. The catalog lists a game's File 1 profile as a separate
 * entry named "<game> (File 1 schema)"; fold it into the game it belongs to so
 * the file scope is a choice after the game, not a second game.
 */
const groupGames = (games: SaveGameDefinition[]): GameChoice[] => {
  const fileOne = new Map<string, { id: string; platform: string }>();
  const choices: GameChoice[] = [];
  for (const entry of games) {
    if (FILE_ONE_SUFFIX.test(entry.identity.name))
      fileOne.set(entry.identity.name.replace(FILE_ONE_SUFFIX, ""), {
        id: entry.identity.id,
        platform: canonicalPlatform(entry.platform),
      });
    else
      choices.push({
        fileOneId: null,
        id: entry.identity.id,
        name: entry.identity.name,
        platform: canonicalPlatform(entry.platform),
      });
  }
  const grouped = choices.map((choice) => {
    const id = fileOne.get(choice.name)?.id ?? null;
    fileOne.delete(choice.name);
    return { ...choice, fileOneId: id };
  });
  // A File 1 profile with no all-files twin stays reachable under the game's own name.
  for (const [name, profile] of fileOne)
    grouped.push({ fileOneId: null, id: profile.id, name, platform: profile.platform });
  return grouped;
};

const matchesQuery = (game: GameChoice, query: string) =>
  `${game.name} ${platformLabel(game.platform)}`.toLowerCase().includes(query);

const filterGames = (games: GameChoice[], system: string, needle: string) =>
  games.filter((game) => (!system || game.platform === system) && matchesQuery(game, needle));

const BrowserNotice = ({ failed, loaded, onRetry }: { failed: boolean; loaded: boolean; onRetry: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="save-browser">
      {failed ? (
        <button className="btn ghost" onClick={onRetry} type="button">
          {localizer.message("ui.saves.browse.retry")}
        </button>
      ) : (
        <p className="drop-tray-note">
          {localizer.message(loaded ? "ui.saves.generator.none" : "ui.saves.generator.loading")}
        </p>
      )}
    </div>
  );
};

/** Loads the games that can start a fresh save from the wasm worker, and reports a failed load through `onError`. */
const useSaveGames = (onError: (message: string) => void) => {
  const [games, setGames] = useState<GameChoice[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    onError("");
    setFailed(false);
    void (async () => {
      try {
        const { listSaveGames } = await import("../../platform/browser/browser-save-api.ts");
        const result = await listSaveGames(controller.signal);
        if (controller.signal.aborted) return;
        const supported = (result.games ?? []).filter((entry) => result.generationGames?.includes(entry.identity.id));
        setGames(groupGames(supported));
      } catch (cause) {
        if (controller.signal.aborted) return;
        setFailed(true);
        onError(cause instanceof Error ? cause.message : String(cause));
      }
    })();
    return () => {
      controller.abort();
      onError("");
    };
  }, [onError]);
  return { failed, games };
};

/** The matching games as pressable cards; renders nothing when none match. */
const GameCardList = ({
  disabled,
  games,
  onPick,
  picked,
}: {
  disabled: boolean;
  games: GameChoice[];
  onPick: (game: GameChoice) => void;
  picked: string;
}) => {
  const localizer = useUiLocalizer();
  if (!games.length) return null;
  return (
    <fieldset aria-label={localizer.message("ui.saves.generator.gameLabel")} className="save-editor-records">
      <div className="save-editor-candidate-list">
        {games.map((game) => (
          <button
            aria-pressed={game.id === picked}
            className="save-editor-record"
            disabled={disabled}
            key={game.id}
            onClick={() => onPick(game)}
            type="button"
          >
            <span>{game.name}</span>
            <span className="mono">{platformLabel(game.platform)}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
};

/** Search and system filter over the games that can start a fresh save. The list comes from the wasm worker, so it loads when the tab is first opened. */
const GameBrowserPanel = ({
  disabled,
  filter,
  onError,
  onFilterChange,
  onGenerate,
  onRetry,
}: {
  disabled: boolean;
  filter: BrowseFilter;
  onFilterChange: (filter: BrowseFilter) => void;
  onError: (message: string) => void;
  onGenerate: (game: string) => Promise<void>;
  onRetry: () => void;
}) => {
  const localizer = useUiLocalizer();
  const { failed, games } = useSaveGames(onError);
  const { query, system } = filter;
  const [fileOnly, setFileOnly] = useState(false);
  const [picked, setPicked] = useState("");

  const systems = useMemo(
    () => [...new Set((games ?? []).map((game) => game.platform).filter(Boolean))].sort(),
    [games],
  );
  const needle = query.trim().toLowerCase();
  const visible = filterGames(games ?? [], system, needle);
  const selected = visible.find((entry) => entry.id === picked);
  const gameId = fileOnly && selected?.fileOneId ? selected.fileOneId : selected?.id;

  if (!games?.length) return <BrowserNotice failed={failed} loaded={games !== null} onRetry={onRetry} />;
  return (
    <div className="save-browser">
      <div className="save-editor-toolbar">
        <label className="save-editor-search">
          <Search aria-hidden="true" />
          <input
            aria-label={localizer.message("ui.saves.browse.search")}
            className="input"
            onChange={(event) => onFilterChange({ ...filter, query: event.currentTarget.value })}
            placeholder={localizer.message("ui.saves.browse.search")}
            type="search"
            value={query}
          />
        </label>
        <select
          aria-label={localizer.message("ui.saves.browse.system")}
          className="select"
          onChange={(event) => onFilterChange({ ...filter, system: event.currentTarget.value })}
          value={system}
        >
          <option value="">{localizer.message("ui.saves.browse.allSystems")}</option>
          {systems.map((platform) => (
            <option key={platform} value={platform}>
              {platformLabel(platform)}
            </option>
          ))}
        </select>
      </div>
      <GameCardList
        disabled={disabled}
        games={visible}
        onPick={(game) => {
          setPicked(game.id);
          setFileOnly(false);
        }}
        picked={picked}
      />
      <p className="drop-tray-note" role="status">
        {visible.length ? "" : localizer.message("ui.saves.browse.noMatch")}
      </p>
      <div className="drop-tray-control">
        {selected?.fileOneId ? (
          <select
            aria-label={localizer.message("ui.saves.generator.filesToEdit")}
            className="select"
            disabled={disabled}
            onChange={(event) => setFileOnly(event.currentTarget.value === "file-1")}
            value={fileOnly ? "file-1" : "all"}
          >
            <option value="all">{localizer.message("ui.saves.generator.allFiles")}</option>
            <option value="file-1">{localizer.message("ui.saves.generator.fileOneOnly")}</option>
          </select>
        ) : null}
        <button
          className="btn"
          disabled={disabled || !gameId}
          onClick={() => {
            if (gameId) void onGenerate(gameId);
          }}
          type="button"
        >
          {localizer.message("ui.saves.generator.create")}
        </button>
      </div>
    </div>
  );
};

type SaveGameBrowserProps = Omit<Parameters<typeof GameBrowserPanel>[0], "onRetry">;

export const EMPTY_BROWSE_FILTER: BrowseFilter = { query: "", system: "" };
export type { BrowseFilter };

/** Remounts the panel to retry a failed load, which clears its pick and Files to edit choice; the search and system filter stay. */
export const SaveGameBrowser = (props: SaveGameBrowserProps) => {
  const [attempt, setAttempt] = useState(0);
  return <GameBrowserPanel {...props} key={attempt} onRetry={() => setAttempt((count) => count + 1)} />;
};
