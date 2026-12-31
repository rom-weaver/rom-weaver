import { describe, expect, it, vi } from "vitest";
import {
  getWorkbenchActivity,
  setWorkbenchActivity,
  subscribeWorkbenchActivity,
  subscribeWorkbenchRunFinish,
  subscribeWorkbenchRunStart,
} from "../../src/lib/activity-store.ts";
import { configureLogger } from "../../src/lib/logging.ts";
import { createReactWorkflowId } from "../../src/public/react/workflow-form-utils.ts";

/**
 * Workbench activity store: forms publish job state, the selvage subscribes.
 * Equal states must not notify (the publishing effects run on every render).
 */

describe("activity store", () => {
  it("tells run-start listeners each time a workflow starts a run", () => {
    const started = vi.fn();
    const unsubscribe = subscribeWorkbenchRunStart(started);
    setWorkbenchActivity("compress", { state: "staging", tool: "test" });
    setWorkbenchActivity("compress", { state: "running", tool: "test" });
    setWorkbenchActivity("compress", { stage: "Compress - 50%", state: "running", tool: "test" });
    // The published state is already running, but this is still a new run.
    setWorkbenchActivity("checksum", { state: "running", tool: "test" });
    setWorkbenchActivity("compress", { state: "done", tool: "test" });
    setWorkbenchActivity("compress", { state: "running", tool: "test" });
    unsubscribe();
    setWorkbenchActivity("checksum", { state: "idle" });
    setWorkbenchActivity("checksum", { state: "running", tool: "test" });
    setWorkbenchActivity("compress", { state: "idle" });
    setWorkbenchActivity("checksum", { state: "idle" });

    expect(started.mock.calls).toEqual([["compress"], ["checksum"], ["compress"]]);
  });

  it("publishes state changes to subscribers and resets the stage line", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWorkbenchActivity(listener);
    setWorkbenchActivity("apply", { stage: "Apply - track 1", state: "running", tool: "test" });
    expect(getWorkbenchActivity()).toEqual({ stage: "Apply - track 1", state: "running" });
    expect(listener).toHaveBeenCalledTimes(1);
    // omitting stage clears it
    setWorkbenchActivity("apply", { state: "done", tool: "test" });
    expect(getWorkbenchActivity()).toEqual({ stage: "", state: "done" });
    unsubscribe();
    setWorkbenchActivity("apply", { state: "idle" });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("short-circuits identical updates", () => {
    setWorkbenchActivity("apply", { state: "idle" });
    const listener = vi.fn();
    const unsubscribe = subscribeWorkbenchActivity(listener);
    setWorkbenchActivity("apply", { state: "idle" });
    setWorkbenchActivity("apply", { stage: "", state: "idle" });
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("keeps a live run published when another workflow settles to idle", () => {
    // An idle sibling MUST NOT clear a running workflow's activity or release its wake lock.
    setWorkbenchActivity("apply", { state: "idle" });
    setWorkbenchActivity("trim", { state: "idle" });
    setWorkbenchActivity("trim", { stage: "Trim", state: "running", tool: "test" });
    expect(getWorkbenchActivity().state).toBe("running");
    // Make Patch tab mounts with busy=false and publishes idle - must NOT win.
    setWorkbenchActivity("create", { state: "idle" });
    expect(getWorkbenchActivity().state).toBe("running");
    setWorkbenchActivity("trim", { state: "idle" });
    expect(getWorkbenchActivity().state).toBe("idle");
  });

  it("shows the most urgent workflow, and the next one down when it settles", () => {
    const states = ["done", "ready", "failed", "staging", "running"] as const;
    for (const state of states) {
      setWorkbenchActivity(state, { stage: `${state} stage`, state, tool: "test" });
      expect(getWorkbenchActivity()).toEqual({ stage: `${state} stage`, state });
    }
    for (const state of [...states].reverse()) {
      expect(getWorkbenchActivity().state).toBe(state);
      setWorkbenchActivity(state, { state: "idle" });
    }
    expect(getWorkbenchActivity()).toEqual({ stage: "", state: "idle" });
  });

  it("notifies when only the stage line changes, and not for a less urgent workflow", () => {
    setWorkbenchActivity("apply", { stage: "Apply - 10%", state: "running", tool: "test" });
    const listener = vi.fn();
    const unsubscribe = subscribeWorkbenchActivity(listener);
    setWorkbenchActivity("apply", { stage: "Apply - 20%", state: "running", tool: "test" });
    expect(getWorkbenchActivity().stage).toBe("Apply - 20%");
    setWorkbenchActivity("trim", { stage: "Reading", state: "staging", tool: "test" });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setWorkbenchActivity("apply", { state: "idle" });
    setWorkbenchActivity("trim", { state: "idle" });
  });

  it("reports a finished run only for a run that succeeded, and only once nothing else runs", () => {
    const finished = vi.fn();
    const unsubscribe = subscribeWorkbenchRunFinish(finished);
    const publish = (id: string, state: "done" | "failed" | "idle" | "ready" | "running", saving = false) =>
      setWorkbenchActivity(id, { saving, state, tool: "test" });
    publish("apply", "running");
    publish("apply", "failed");
    publish("apply", "done");
    publish("apply", "running");
    publish("apply", "idle");
    expect(finished).not.toHaveBeenCalled();

    // A save in another workflow is not a run. So it does not hold the report back.
    publish("trim", "running", true);
    publish("apply", "running");
    publish("create", "running");
    publish("apply", "done");
    expect(finished).not.toHaveBeenCalled();
    publish("create", "done");
    expect(finished.mock.calls).toEqual([["create"]]);

    publish("trim", "done");
    unsubscribe();
    publish("create", "running");
    publish("create", "done");
    expect(finished).toHaveBeenCalledTimes(1);
    for (const id of ["apply", "create", "trim"]) publish(id, "idle");
  });

  it("starts no run for a save, and reports a run that a save turns into", () => {
    const started = vi.fn();
    const finished = vi.fn();
    const unsubscribe = [subscribeWorkbenchRunStart(started), subscribeWorkbenchRunFinish(finished)];
    setWorkbenchActivity("convert", { saving: true, state: "running", tool: "test" });
    setWorkbenchActivity("convert", { state: "running", tool: "test" });
    expect(started).not.toHaveBeenCalled();
    setWorkbenchActivity("convert", { state: "done", tool: "test" });
    expect(finished.mock.calls).toEqual([["convert"]]);
    for (const stop of unsubscribe) stop();
    setWorkbenchActivity("convert", { state: "idle" });
  });

  it("notifies when only the state changes, and keeps the first of two equal workflows", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWorkbenchActivity(listener);
    setWorkbenchActivity("apply", { state: "staging", tool: "test" });
    setWorkbenchActivity("apply", { state: "running", tool: "test" });
    expect(listener).toHaveBeenCalledTimes(2);
    setWorkbenchActivity("trim", { stage: "Trimming", state: "running", tool: "test" });
    expect(getWorkbenchActivity()).toEqual({ stage: "", state: "running" });
    unsubscribe();
    setWorkbenchActivity("apply", { state: "idle" });
    expect(getWorkbenchActivity().stage).toBe("Trimming");
    setWorkbenchActivity("trim", { state: "idle" });
  });

  const collectSteps = (publish: () => void) => {
    const steps: string[] = [];
    configureLogger({
      level: "info",
      sink: ({ message, namespace }) => steps.push(`${namespace}: ${message}`),
    });
    publish();
    configureLogger({ level: "warn", sink: null });
    return steps;
  };

  it("logs only the start of a save while the state changes under it", () => {
    const tool = "extract";
    const steps = collectSteps(() => {
      setWorkbenchActivity("extract", { saving: true, state: "done", tool });
      setWorkbenchActivity("extract", { saving: true, state: "failed", tool });
      setWorkbenchActivity("extract", { state: "idle" });
    });
    expect(steps).toEqual(["run: extract: saving the output"]);
  });

  it("logs each step of a run, without its stage text or the visitor's own edits", () => {
    const tool = "extract";
    const steps = collectSteps(() => {
      setWorkbenchActivity("extract", { state: "ready", tool });
      setWorkbenchActivity("extract", { stage: "Extract - 5%", state: "running", tool });
      setWorkbenchActivity("extract", { stage: "Extract - 50%", state: "running", tool });
      setWorkbenchActivity("extract", { state: "failed", tool });
      setWorkbenchActivity("extract", { state: "idle" });
      setWorkbenchActivity("extract", { saving: true, state: "running", tool });
      setWorkbenchActivity("extract", { state: "idle" });
    });
    expect(steps).toEqual(["run: extract: running", "run: extract: failed", "run: extract: saving the output"]);
  });

  it("logs a save that leaves the state at done, when the save starts", () => {
    const tool = "extract";
    const steps = collectSteps(() => {
      for (const saving of [false, true, false]) {
        setWorkbenchActivity("extract", { saving, state: "done", tool });
      }
      setWorkbenchActivity("extract", { state: "idle" });
    });
    expect(steps).toEqual(["run: extract: done", "run: extract: saving the output"]);
  });

  it("logs the tool in place of a generated workflow ID", () => {
    const workflowId = createReactWorkflowId("react-checksum");
    const steps = collectSteps(() => {
      setWorkbenchActivity(workflowId, { state: "running", tool: "checksum" });
      setWorkbenchActivity(workflowId, { state: "idle" });
    });
    expect(steps).toEqual(["run: checksum: running"]);
  });

  it("logs a remote file as downloading", () => {
    const steps = collectSteps(() => {
      setWorkbenchActivity("remote", { downloading: true, state: "staging", tool: "remote file" });
      setWorkbenchActivity("remote", { state: "idle" });
    });
    expect(steps).toEqual(["run: remote file: downloading"]);
  });
});
