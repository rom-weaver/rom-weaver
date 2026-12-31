import { createLogger, logStep } from "./logging.ts";

/**
 * Vanilla store for the workbench status strip. Forms publish per-workflow
 * state and optional stage text; React and non-React consumers share it.
 *
 * Mounted sibling forms can publish idle during another workflow's run. Keying
 * by workflow and choosing the highest-priority state preserves live status and
 * the wake lock.
 */

type WorkbenchActivityState = "done" | "failed" | "idle" | "ready" | "running" | "staging";

type WorkbenchActivity = {
  state: WorkbenchActivityState;
  /** Short live description of the active stage; empty when not running. */
  stage: string;
  /** Running only to save an output, so it starts and finishes no run. */
  saving?: boolean;
};

type WorkbenchActivityUpdate = Partial<WorkbenchActivity> & {
  state: WorkbenchActivityState;
  /** The staging is a download, so the logged step says so. */
  downloading?: boolean;
  /** The run that ends with this update failed. Only the logged step reads it. */
  failed?: boolean;
};

const logger = createLogger("activity-store");

// Only running/staging gate behaviour (wake lock, perceived-latency settle); the
// terminal ordering below is cosmetic (which stage line the selvage shows when
// several workflows differ).
const STATE_PRIORITY: Record<WorkbenchActivityState, number> = {
  done: 1,
  failed: 3,
  idle: 0,
  ready: 2,
  running: 5,
  staging: 4,
};

const IDLE: WorkbenchActivity = { stage: "", state: "idle" };

const activities = new Map<string, WorkbenchActivity>();
let published: WorkbenchActivity = IDLE;
const listeners = new Set<() => void>();
const runStartListeners = new Set<(workflowId: string) => void>();
const runFinishListeners = new Set<(workflowId: string) => void>();

const getWorkbenchActivity = (): WorkbenchActivity => published;

const derivePublished = (): WorkbenchActivity => {
  let best: WorkbenchActivity | null = null;
  for (const entry of activities.values()) {
    if (!best || STATE_PRIORITY[entry.state] > STATE_PRIORITY[best.state]) best = entry;
  }
  return best ?? IDLE;
};

const isAnyRunWorking = () =>
  [...activities.values()].some((activity) => activity.state === "running" && !activity.saving);

const notifyRunEdges = (workflowId: string, previous: WorkbenchActivity | undefined, next: WorkbenchActivity) => {
  if (previous?.saving || next.saving) return;
  const from = previous?.state ?? "idle";
  const to = next.state;
  if (to === "running" && from !== "running") {
    for (const listener of runStartListeners) listener(workflowId);
  }
  // Called after the map update, so a run still working belongs to another workflow. That run's end reports instead.
  if (to === "done" && from === "running" && !isAnyRunWorking()) {
    for (const listener of runFinishListeners) listener(workflowId);
  }
};

/** The log list hides the namespace on a phone, so the text of a step MUST make sense alone. */
const RUN_STEPS = { done: "done", failed: "failed", running: "running", staging: "reading files" };

/** The step the log records for this change, if any. */
const describeRunStep = (previous: WorkbenchActivity | undefined, next: WorkbenchActivityUpdate) => {
  // Checked first: saving a finished output again can leave the state at done.
  // A form can change its state under a save, so only the start of the save is a step.
  if (next.saving) return previous?.saving ? null : "saving the output";
  // Some forms settle a failed run at done or idle, so the flag outranks the state.
  if (next.failed && previous?.state === "running") return RUN_STEPS.failed;
  // Idle and ready follow from the visitor's own edits. The other states read, write or finish something.
  if (next.state === previous?.state || next.state === "idle" || next.state === "ready") return null;
  return next.downloading ? "downloading" : RUN_STEPS[next.state];
};

/**
 * `workflowId` is the publisher's slot and can be a generated ID. `tool` is the readable name the log records, so it
 * MUST hold no file name or address. Only an idle publish, which logs nothing, can omit it.
 */
const setWorkbenchActivity = (
  workflowId: string,
  next: WorkbenchActivityUpdate & ({ state: "idle"; tool?: string } | { tool: string }),
) => {
  const merged: WorkbenchActivity = {
    stage: next.stage ?? "",
    state: next.state,
    ...(next.saving ? { saving: true } : {}),
  };
  const previous = activities.get(workflowId);
  const unchanged = previous
    ? previous.state === merged.state && previous.stage === merged.stage && previous.saving === merged.saving
    : merged.state === "idle";
  if (unchanged) return;
  // Idle is the absence of activity: drop the entry so a settled workflow cannot
  // pin the published state above another workflow's live run.
  if (merged.state === "idle") activities.delete(workflowId);
  else activities.set(workflowId, merged);
  const step = describeRunStep(previous, next);
  if (step) logStep("run", `${next.tool}: ${step}`);
  // Checked before the published state: a run that starts while another one runs leaves it unchanged.
  notifyRunEdges(workflowId, previous, merged);
  const nextPublished = derivePublished();
  if (nextPublished.state === published.state && nextPublished.stage === published.stage) return;
  logger.trace("Workbench activity changed", {
    from: published.state,
    stage: nextPublished.stage,
    to: nextPublished.state,
    workflowId,
  });
  published = nextPublished;
  for (const listener of listeners) listener();
};

const subscribeWorkbenchActivity = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Calls `listener` with the workflow's id each time a workflow starts a run. */
const subscribeWorkbenchRunStart = (listener: (workflowId: string) => void) => {
  runStartListeners.add(listener);
  return () => {
    runStartListeners.delete(listener);
  };
};

/**
 * Calls `listener` with the workflow's id when one of its runs succeeds. Skips the call while
 * another run works, so only the last run to end reports.
 */
const subscribeWorkbenchRunFinish = (listener: (workflowId: string) => void) => {
  runFinishListeners.add(listener);
  return () => {
    runFinishListeners.delete(listener);
  };
};

export type { WorkbenchActivityUpdate };
export {
  getWorkbenchActivity,
  setWorkbenchActivity,
  subscribeWorkbenchActivity,
  subscribeWorkbenchRunFinish,
  subscribeWorkbenchRunStart,
};
