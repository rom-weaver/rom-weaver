import { Search } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useLatestRef } from "../../public/react/use-latest-ref.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { canonicalPlatform, platformLabel } from "./save-platform.ts";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

type BrowseFilter = { query: string; system: string };

type GameChoice = { fileOneId: string | null; id: string; name: string; platform: string; searchText: string };

const FILE_ONE_SUFFIX = / \(File 1\)$/;

/** The lowercase text a search matches is built once per game, not per keystroke. */
const newChoice = ({ id, name, platform }: { id: string; name: string; platform: string }): GameChoice => ({
  fileOneId: null,
  id,
  name,
  platform,
  searchText: `${name} ${platformLabel(platform)}`.toLowerCase(),
});

/**
 * One choice per game. The catalog lists a game's File 1 profile as a separate
 * entry named "<game> (File 1)"; fold it into the game it belongs to so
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
      choices.push(
        newChoice({ id: entry.identity.id, name: entry.identity.name, platform: canonicalPlatform(entry.platform) }),
      );
  }
  const grouped = choices.map((choice) => {
    const id = fileOne.get(choice.name)?.id ?? null;
    fileOne.delete(choice.name);
    return { ...choice, fileOneId: id };
  });
  // A File 1 profile with no all-files twin stays reachable under the game's own name.
  for (const [name, profile] of fileOne) grouped.push(newChoice({ id: profile.id, name, platform: profile.platform }));
  return grouped;
};

const filterGames = (games: GameChoice[], system: string, needle: string) =>
  games.filter((game) => (!system || game.platform === system) && game.searchText.includes(needle));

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

/** Loads every supported game from the wasm worker, and reports a failed load through `onError`. `generationIds` marks the profiles that can also start a fresh save. */
const useSaveGames = (onError: (message: string) => void) => {
  const [games, setGames] = useState<GameChoice[] | null>(null);
  const [generationIds, setGenerationIds] = useState<ReadonlySet<string>>(new Set());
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
        setGenerationIds(new Set(result.generationGames ?? []));
        setGames(groupGames(result.games ?? []));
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
  return { failed, games, generationIds };
};

type GameCardProps = { disabled: boolean; game: GameChoice; onPick: (gameId: string, name: string) => void };

/** Memoized so a keystroke re-renders only the cards that appear, not every card that stays. */
const GameCard = memo(({ disabled, game, onPick }: GameCardProps) => {
  const localizer = useUiLocalizer();
  return (
    <div className="save-editor-pick">
      <button
        className="save-editor-record"
        disabled={disabled}
        onClick={() => onPick(game.id, game.name)}
        type="button"
      >
        <span>{game.name}</span>
        <span className="mono">{platformLabel(game.platform)}</span>
      </button>
      {game.fileOneId ? (
        <button
          aria-label={`${game.name}: ${localizer.message("ui.saves.generator.fileOneOnly")}`}
          className="btn slim ghost"
          disabled={disabled}
          onClick={() => onPick(game.fileOneId as string, game.name)}
          type="button"
        >
          {localizer.message("ui.saves.generator.fileOneOnly")}
        </button>
      ) : null}
    </div>
  );
});

/** The matching games as cards; pressing one opens its editor. A game with a File 1 profile gets a second button for it. */
const GameCardList = ({ disabled, games, onPick }: { games: GameChoice[] } & Omit<GameCardProps, "game">) => {
  const localizer = useUiLocalizer();
  if (!games.length) return null;
  return (
    <fieldset aria-label={localizer.message("ui.saves.generator.gameLabel")} className="save-editor-records">
      <div className="save-editor-candidate-list">
        {games.map((game) => (
          <GameCard disabled={disabled} game={game} key={game.id} onPick={onPick} />
        ))}
      </div>
    </fieldset>
  );
};

/** Search and system filter over every supported game.
 * The list comes from the wasm worker. It loads when the tab is first opened. */
const GameBrowserPanel = ({
  disabled,
  filter,
  onError,
  onFilterChange,
  onGenerate,
  onOpenProfile,
  onRetry,
}: {
  disabled: boolean;
  filter: BrowseFilter;
  onFilterChange: (filter: BrowseFilter) => void;
  onError: (message: string) => void;
  onGenerate: (game: string) => Promise<void>;
  /** A game without fresh-save generation: open the drop flow with this profile preselected. */
  onOpenProfile: (id: string, name: string) => void;
  onRetry: () => void;
}) => {
  const localizer = useUiLocalizer();
  const { failed, games, generationIds } = useSaveGames(onError);
  const { query, system } = filter;

  const systems = useMemo(
    () => [...new Set((games ?? []).map((game) => game.platform).filter(Boolean))].sort(),
    [games],
  );
  const deferredQuery = useDeferredValue(query);
  const visible = useMemo(
    () => filterGames(games ?? [], system, deferredQuery.trim().toLowerCase()),
    [deferredQuery, games, system],
  );
  // The parent recreates its handlers every render; a stable pickGame keeps the memoized cards from re-rendering.
  const handlers = useLatestRef({ generationIds, onGenerate, onOpenProfile });
  const pickGame = useCallback(
    (gameId: string, name: string) => {
      const current = handlers.current;
      if (current.generationIds.has(gameId)) void current.onGenerate(gameId);
      else current.onOpenProfile(gameId, name);
    },
    [handlers],
  );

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
      <GameCardList disabled={disabled} games={visible} onPick={pickGame} />
      <p className="drop-tray-note" role="status">
        {visible.length ? "" : localizer.message("ui.saves.browse.noMatch")}
      </p>
    </div>
  );
};

type SaveGameBrowserProps = Omit<Parameters<typeof GameBrowserPanel>[0], "onRetry">;

export const EMPTY_BROWSE_FILTER: BrowseFilter = { query: "", system: "" };
export type { BrowseFilter };

/** Remounts the panel to retry a failed load; the search and system filter stay. */
export const SaveGameBrowser = (props: SaveGameBrowserProps) => {
  const [attempt, setAttempt] = useState(0);
  return <GameBrowserPanel {...props} key={attempt} onRetry={() => setAttempt((count) => count + 1)} />;
};
