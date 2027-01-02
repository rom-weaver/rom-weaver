import { useEffect, useState } from "react";
import { useUiLocalizer } from "./settings-context.tsx";
import { toWorkflowFileProgressProps, type WorkflowFormProgressState } from "./workflow-run-hooks.ts";

/** The label `BpsCreateProgress` emits in `crates/rom-weaver-patches/src/bps.rs`. */
const BPS_INDEXING_LABEL = "indexing BPS copy candidates";

const formatClock = (totalSeconds: number) =>
  `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;

/**
 * Progress props for a patch creation. The engine sends nothing while it sorts the BPS index, so
 * that step shows an indeterminate meter and a running clock instead of a stalled percentage.
 */
const useIndexingProgressProps = (progress: WorkflowFormProgressState | null) => {
  const localizer = useUiLocalizer();
  const isIndexing = progress?.stage === "create" && progress.label === BPS_INDEXING_LABEL;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!isIndexing) return;
    const startedAt = performance.now();
    // Polls faster than the clock's 1s step so a late timer cannot skip a second on screen.
    const timer = setInterval(() => setElapsedSeconds(Math.floor((performance.now() - startedAt) / 1000)), 250);
    return () => {
      clearInterval(timer);
      setElapsedSeconds(0);
    };
  }, [isIndexing]);

  const props = toWorkflowFileProgressProps(progress);
  if (!(props && isIndexing)) return props;
  return {
    ...props,
    indeterminate: true,
    label: localizer.message("ui.create.indexingPatchData"),
    percent: null,
    value: formatClock(elapsedSeconds),
  };
};

export { useIndexingProgressProps };
