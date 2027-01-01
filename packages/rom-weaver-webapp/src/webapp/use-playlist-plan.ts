import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../lib/errors.ts";
import type { BrowserPlaylistPlan, PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import { isAbort, type PlaylistChoices, planPlaylistSource } from "./playlist-planning.ts";
import { useFileNameSettings } from "./use-file-name-settings.ts";
import { usePlaylistIdentity } from "./use-playlist-identity.ts";

const PLAN_DELAY_MS = 250;

type PlaylistPlanInput = {
  choices: PlaylistChoices;
  /** The files the playlist is made from; nothing is planned without them. */
  source: { files: PlaylistSourceFile[] } | null;
  /** The game name the user typed. Empty when none exists or it cannot name a file. */
  typedName: string;
  /** Discs the user took out of an opened folder. */
  removed: ReadonlySet<string>;
};

/**
 * Plans the playlist again when the files, name, or choices change; the newest run wins.
 * New files plan at once, and later changes wait for typing to pause.
 */
const usePlaylistPlan = ({ choices, removed, source, typedName }: PlaylistPlanInput) => {
  const { canRename, compress, format, layout, rename } = choices;
  const [survey, setSurvey] = useState<BrowserPlaylistPlan | null>(null);
  const [refused, setRefused] = useState<string[]>([]);
  const [plan, setPlan] = useState<BrowserPlaylistPlan | null>(null);
  const [outputPlan, setOutputPlan] = useState<BrowserPlaylistPlan | null>(null);
  const [outputReason, setOutputReason] = useState("");
  // Whether the plan behind `outputReason` renamed the discs without compressing them.
  // The choices may have changed since.
  const [reasonFromRename, setReasonFromRename] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState("");
  const fileNames = useFileNameSettings();
  const surveyFileNamesRef = useRef(fileNames);
  const planRunRef = useRef(0);
  const surveyRef = useRef<BrowserPlaylistPlan | null>(null);
  const gameRef = useRef("");
  const plannedSourceRef = useRef<unknown>(null);
  const { forgetIdentity, identification, identifiedName } = usePlaylistIdentity(
    source?.files,
    plan?.discs[0]?.path ?? "",
  );
  const plannedName = typedName || identifiedName;

  useEffect(() => {
    if (surveyFileNamesRef.current !== fileNames) {
      // The cached survey holds names made under the last choices.
      surveyFileNamesRef.current = fileNames;
      surveyRef.current = null;
    }
    if (!source) return;
    const delay = plannedSourceRef.current === source ? PLAN_DELAY_MS : 0;
    plannedSourceRef.current = source;
    const run = planRunRef.current + 1;
    planRunRef.current = run;
    const abort = new AbortController();
    const isCurrent = () => planRunRef.current === run;
    // The shown plan is stale from here on, so actions wait for the new one.
    setPlanning(true);
    const timer = setTimeout(() => {
      const request = { files: source.files, game: gameRef.current, name: plannedName, removed, signal: abort.signal };
      planPlaylistSource(
        {
          cachedSurvey: surveyRef.current,
          choices: { canRename, compress, format, layout, rename },
          isCurrent,
          request,
        },
        {
          onOutput: ({ outputPlan: planned, reason, reasonFromRename: fromRename }) => {
            setOutputPlan(planned);
            setOutputReason(reason);
            setReasonFromRename(fromRename);
          },
          onPlan: (next) => {
            setPlan(next);
            if (!next) setOutputPlan(null);
            setPlanError("");
          },
          onSurvey: (all, chosen) => {
            // A survey planned with a name is not cached. The name may change what it holds.
            if (!request.name) surveyRef.current = all;
            gameRef.current = chosen.game;
            setSurvey(all);
            setRefused(chosen.refused);
          },
        },
      )
        .catch((cause: unknown) => {
          if (!isCurrent() || isAbort(cause)) return;
          setPlan(null);
          setOutputPlan(null);
          setOutputReason("");
          setPlanError(getErrorMessage(cause));
        })
        .finally(() => {
          if (isCurrent()) setPlanning(false);
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [canRename, compress, fileNames, format, layout, plannedName, removed, rename, source]);

  /** Forgets every plan, for files that have nothing to do with the last ones. */
  const resetPlan = useCallback(() => {
    planRunRef.current += 1;
    surveyRef.current = null;
    gameRef.current = "";
    setSurvey(null);
    setPlan(null);
    setOutputPlan(null);
    setOutputReason("");
    setRefused([]);
    setPlanError("");
    setPlanning(false);
    forgetIdentity();
  }, [forgetIdentity]);

  /** Keeps the plans and game on show, but reads the next files' discs again. */
  const forgetSurvey = useCallback(() => {
    surveyRef.current = null;
    setPlanError("");
  }, []);

  const clearPlanError = useCallback(() => setPlanError(""), []);

  return {
    clearPlanError,
    forgetSurvey,
    identification,
    identifiedName,
    outputPlan,
    outputReason,
    plan,
    planError,
    planning,
    reasonFromRename,
    refused,
    resetPlan,
    survey,
  };
};

export { usePlaylistPlan };
