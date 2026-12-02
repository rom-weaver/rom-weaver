import { getErrorMessage } from "../lib/errors.ts";
import type {
  BrowserPlaylistPlan,
  PlaylistSourceFile,
  PlaylistZipOptions,
  planBrowserPlaylist,
} from "../platform/browser/browser-playlist-api.ts";
import type { PlaylistFormat } from "./playlist-trees.ts";

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

const isAllAtTop = (plan: BrowserPlaylistPlan) => plan.discs.every((disc) => !disc.path.includes("/"));

/** Whether the rename gives its file a new name. The planner also lists files that already have their final name. */
const isNameChange = (rename: BrowserPlaylistPlan["renames"][number]) => rename.from !== rename.to;

/** Whether the plan lists renames and none changes a name, so renaming the discs would change no file. */
const keepsEveryName = (plan: BrowserPlaylistPlan | null) =>
  !!plan && plan.renames.length > 0 && !plan.renames.some(isNameChange);

/** The game's name, which names the playlist and the ZIP. */
const getGameName = (plan: BrowserPlaylistPlan | null) => plan?.file_name.replace(/\.m3u$/i, "") ?? "";

type PlaylistChoices = {
  canRename: boolean;
  compress: boolean;
  /** The format the user picked; "in folder" is only kept where the browser and the discs allow it. */
  format: PlaylistFormat;
  layout: PlaylistZipOptions["layout"];
  rename: boolean;
};

/** Saving into the folder needs a folder the page can write to, with every disc at its top and the playlist beside them. */
const resolveFormat = (
  { canRename, format }: Pick<PlaylistChoices, "canRename" | "format">,
  plan: BrowserPlaylistPlan | null,
) => (format === "folder" && !(canRename && plan && isAllAtTop(plan)) ? "zip" : format);

/** What one planning run reads: the files, the game, the name to plan with, and the planner the run loaded. */
type PlanRequest = {
  files: readonly PlaylistSourceFile[];
  /** The game the playlist holds; empty for the first game the files hold. */
  game: string;
  /** The typed or identified game name; empty when none or when it cannot name a file. */
  name: string;
  /** Discs the user took out of an opened folder. */
  removed: ReadonlySet<string>;
  planPlaylist: typeof planBrowserPlaylist;
  signal: AbortSignal;
};

/** What a planning run changes about the playlist it plans: its output, and the name that output needs. */
type PlannedOutput = { name?: string; renameInPlace?: boolean; zip?: PlaylistZipOptions };

const planPlaylistDiscs = (request: PlanRequest, discs?: string[], output?: PlannedOutput) =>
  request.planPlaylist({
    discs,
    files: request.files,
    name: request.name || undefined,
    signal: request.signal,
    ...output,
  });

type ChosenDiscs = {
  game: string;
  /** The discs to list; undefined when that is every disc of the survey. */
  discs: string[] | undefined;
  /** Discs of other games, which the playlist leaves out. */
  refused: string[];
};

/** A playlist holds one game: the one already listed, else the survey's first. */
const chooseDiscs = (
  survey: BrowserPlaylistPlan,
  { game, removed }: Pick<PlanRequest, "game" | "removed">,
): ChosenDiscs => {
  const chosenGame = game || survey.discs[0]?.game || "";
  const refused = survey.discs.filter((disc) => disc.game !== chosenGame).map((disc) => disc.path);
  const kept = survey.discs.filter((disc) => disc.game === chosenGame && !removed.has(disc.path));
  const keepsAll = kept.length === survey.discs.length;
  return { discs: keepsAll ? undefined : kept.map((disc) => disc.path), game: chosenGame, refused };
};

/** The output a format writes: a ZIP, a rename in place, or nothing yet to plan. */
const getPlannedOutput = (
  format: PlaylistFormat,
  plan: BrowserPlaylistPlan,
  { compress, layout, rename }: PlaylistChoices,
): PlannedOutput | null => {
  if (format === "zip") return { name: getGameName(plan), zip: { compress, layout, rename } };
  return format === "folder" && rename ? { renameInPlace: true } : null;
};

type PlannedOutputResult = {
  outputPlan: BrowserPlaylistPlan | null;
  /** Why the output cannot be made; empty when it can. */
  reason: string;
  /** Whether the plan that failed renamed the discs without compressing them. It picks what the warning calls the failure. */
  reasonFromRename: boolean;
};

type OutputToPlan = {
  /** What the format writes; null when there is nothing to plan. */
  output: PlannedOutput | null;
  /** Whether a failure of it is a failed rename, rather than a failed ZIP. */
  fromRename: boolean;
};

/** Plan the output, or say why it cannot be made; an abort is rethrown. */
const planOutput = async (
  request: PlanRequest,
  plan: BrowserPlaylistPlan,
  { fromRename, output }: OutputToPlan,
): Promise<PlannedOutputResult> => {
  if (!output) return { outputPlan: null, reason: "", reasonFromRename: false };
  try {
    const outputPlan = await planPlaylistDiscs(
      request,
      plan.discs.map((disc) => disc.path),
      output,
    );
    return { outputPlan, reason: "", reasonFromRename: false };
  } catch (cause) {
    if (isAbort(cause)) throw cause;
    return { outputPlan: null, reason: getErrorMessage(cause), reasonFromRename: fromRename };
  }
};

type PlanJob = {
  request: Omit<PlanRequest, "planPlaylist">;
  cachedSurvey: BrowserPlaylistPlan | null;
  choices: PlaylistChoices;
  /** False once a newer run has taken over. */
  isCurrent: () => boolean;
};

type PlanReport = {
  /** Every disc the files hold, the game the playlist keeps, and the discs of other games left out. */
  onSurvey: (survey: BrowserPlaylistPlan, chosen: ChosenDiscs) => void;
  /** The playlist's plan, or null when every disc was taken out. */
  onPlan: (plan: BrowserPlaylistPlan | null) => void;
  onOutput: (output: PlannedOutputResult) => void;
};

/** Plan every disc, then the chosen game's discs, then what the format saves. Each result is reported as it is ready. */
const planPlaylistSource = async (
  { request: given, cachedSurvey, choices, isCurrent }: PlanJob,
  report: PlanReport,
) => {
  const { planBrowserPlaylist } = await import("../platform/browser/browser-playlist-api.ts");
  const request: PlanRequest = { ...given, planPlaylist: planBrowserPlaylist };
  // Discs named only by number give no game name. A survey that failed unnamed runs again with the typed name.
  const survey = cachedSurvey ?? (await planPlaylistDiscs(request));
  if (!isCurrent()) return;
  const chosen = chooseDiscs(survey, request);
  report.onSurvey(survey, chosen);
  if (chosen.discs?.length === 0) {
    report.onPlan(null);
    return;
  }
  // A survey planned with the typed name is already the plan.
  const plan = chosen.discs || (request.name && cachedSurvey) ? await planPlaylistDiscs(request, chosen.discs) : survey;
  if (!isCurrent()) return;
  report.onPlan(plan);
  const format = resolveFormat(choices, plan);
  const fromRename = format === "folder" || (choices.rename && !choices.compress);
  const output = await planOutput(request, plan, { fromRename, output: getPlannedOutput(format, plan, choices) });
  if (isCurrent()) report.onOutput(output);
};

export { getGameName, isAbort, isAllAtTop, isNameChange, keepsEveryName, planPlaylistSource, resolveFormat };
export type { PlaylistChoices };
