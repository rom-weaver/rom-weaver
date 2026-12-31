import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatCodedErrorForDisplay } from "../../presentation/errors.ts";
import { FileProgress, Notice } from "../../public/react/components/ds/feedback.tsx";
import { useApplySettings, useUiLocalizer } from "../../public/react/settings-context.tsx";
import { useWorkbenchActivity } from "../../public/react/workflow-form-effects.ts";
import { createReactWorkflowId } from "../../public/react/workflow-form-utils.ts";
import type { CompressionVerifyResult } from "../../types/workflow-runtime-types.ts";

type CheckState =
  | { status: "idle" }
  | { status: "running"; percent: number | null }
  | { status: "done"; result: CompressionVerifyResult }
  | { status: "failed"; reason: string }
  | { status: "unchecked"; reason: string };

const IDLE: CheckState = { status: "idle" };

const loadCompressionRuntime = async () =>
  (await import("../../platform/browser/workflow-runtime.ts")).browserRuntime.compression;

const isChdFile = (file: File) => /\.chd$/i.test(file.name);

/** The outcome of a check: intact, failed, readable without a SHA-1, or not checked. */
const ChdCheckVerdict = ({ name, state }: { name: string; state: CheckState }) => {
  const localizer = useUiLocalizer();
  if (state.status === "failed")
    return (
      <Notice copyDetails level="error">
        {localizer.message("ui.checksum.chdCheckFailed", { name, reason: state.reason })}
      </Notice>
    );
  if (state.status === "unchecked")
    return (
      <Notice level="warn">{localizer.message("ui.checksum.chdCheckNotRun", { name, reason: state.reason })}</Notice>
    );
  if (state.status !== "done") return null;
  return state.result.sha1Verified ? (
    <p className="pdesc checksum-verdict">{localizer.message("ui.checksum.chdCheckPassed", { name })}</p>
  ) : (
    <Notice level="warn">{localizer.message("ui.checksum.chdCheckNoSha", { name })}</Notice>
  );
};

/** Checks the dropped CHD itself, like `chdman verify`. It decodes every hunk and writes nothing. */
const ChecksumChdCheck = ({ file }: { file: File }) => {
  const localizer = useUiLocalizer();
  const settings = useApplySettings();
  const [state, setState] = useState<CheckState>(IDLE);
  const abortRef = useRef<AbortController | null>(null);
  const workflowIdRef = useRef(createReactWorkflowId("react-chd-check"));
  const running = state.status === "running";

  useWorkbenchActivity(workflowIdRef.current, {
    busy: running,
    completed: state.status === "done",
    failed: state.status === "failed" || state.status === "unchecked",
    queued: false,
    tool: "chd check",
  });
  // A removed or replaced file stops its check.
  useEffect(() => () => abortRef.current?.abort(), []);

  const check = async () => {
    const abort = new AbortController();
    abortRef.current = abort;
    setState({ percent: null, status: "running" });
    let started = false;
    try {
      const compression = await loadCompressionRuntime();
      if (!compression.verify) throw new Error("CHD checking is unavailable");
      started = true;
      const result = await compression.verify({
        options: {
          logLevel: settings.logging?.level,
          onLog: settings.logging?.sink,
          onProgress: (progress) => {
            if (!abort.signal.aborted) setState({ percent: progress.percent ?? null, status: "running" });
          },
          signal: abort.signal,
          threads: settings.workers?.threads,
        },
        source: file,
      });
      if (!abort.signal.aborted) setState({ result, status: "done" });
    } catch (cause) {
      if (abort.signal.aborted) return;
      // A differential CHD without its parent, or a runtime that did not load, proves nothing.
      const checked = started && !(cause instanceof Error && cause.message.includes("differential chd"));
      setState({ reason: formatCodedErrorForDisplay(cause, localizer), status: checked ? "failed" : "unchecked" });
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    setState(IDLE);
  };

  return (
    <div className="checksum-chd-check">
      {running ? (
        <FileProgress
          cancelLabel={localizer.message("ui.checksum.chdCheckCancel")}
          indeterminate={state.percent === null}
          label={localizer.message("ui.checksum.chdCheckRunning", { name: file.name })}
          onCancel={cancel}
          percent={state.percent}
          value={state.percent === null ? undefined : `${Math.round(state.percent)}%`}
        />
      ) : (
        <button className="btn slim ghost" onClick={() => void check()} type="button">
          <ShieldCheck aria-hidden="true" />
          {localizer.message("ui.checksum.chdCheck")}
        </button>
      )}
      <ChdCheckVerdict name={file.name} state={state} />
    </div>
  );
};

export { ChecksumChdCheck, isChdFile };
