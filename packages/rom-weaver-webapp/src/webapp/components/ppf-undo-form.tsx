import { Download, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getLocalizedEngineErrorMessage } from "../../presentation/errors.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { OutputRunAction } from "../../public/react/components/ds/workflow-output-step.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { NeedsInput, StepSection } from "../../public/react/components/ds/layout.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { useBusyDropNotice } from "../../public/react/use-busy-drop-notice.tsx";
import { ARCHIVE_FILE_EXTENSIONS, ROM_FILE_EXTENSIONS } from "../../public/react/file-classification.ts";
import { WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { usePpfUndoInputs } from "./ppf-undo-inputs.tsx";
import { hasDiscImageEvidence, isLikelyDiscImageSource } from "../../lib/compression/disc-image-policy.ts";
import { getFileNameExtension, sanitizeFileNamePart, sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import {
  getLiteralFileNameExtension,
  getOutputExtensions,
  removeKnownOutputExtension,
} from "../../lib/output/output-name-validation.ts";
import { appendFileNameExtension } from "../../lib/input/path-utils.ts";
import OutputCompressionManager from "../../lib/compression/output-compression-manager.ts";
import { CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS } from "../../lib/compression/container-format-registry.ts";
import {
  useRomWeaverSettings,
  toApplyWorkflowSettings,
  getDefaultCompressionMode,
  getDefaultCompressionArchive,
} from "../../public/react/settings-context.tsx";
import { OutputCard } from "../../public/react/components/ds/output-card.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { buildOutputCompressionPanel } from "../../public/react/components/ds/compress-panel.tsx";
import { buildCompressPanel } from "../../public/react/compress-options.ts";
import { createOutputOptions } from "../../public/react/output-view-model.ts";

const PPF_UNDO_ACTIVITY_KEY = "ppf-undo";

// The worker writes the raw restored image, so it MUST carry the prepared input's own extension: a disc
// sheet needs a .cue/.gdi path, and a later container step reads the raw extension. A typed known
// extension is replaced; any other trailing segment (`v1.2`) stays part of the name.
const resolveRestoredOutputName = (name: string, extension: string) =>
  getLiteralFileNameExtension(name) === extension.toLowerCase()
    ? name
    : appendFileNameExtension(removeKnownOutputExtension(name) || name, extension);

const restoredFileName = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)}-restored` : `${name || "rom"}-restored`;
};

const StagedInputStep = ({
  file,
  label,
  noun,
  num,
  onAddInput,
  onRemove,
  title,
}: {
  file: File | null;
  label: string;
  noun: string;
  num: string;
  onAddInput: () => void;
  onRemove: () => void;
  title: string;
}) => (
  <StepSection num={num} title={title}>
    {file ? (
      <div className="cards">
        <FileCard
          meta={
            <>
              <span className="fsize mono">{formatByteSize(file.size)}</span>
              <span className="meta-fmt mono">{label}</span>
            </>
          }
          name={<span className="nm mono">{file.name}</span>}
          onRemove={onRemove}
          removeLabel={`Remove ${title.toLowerCase()}`}
        />
      </div>
    ) : (
      <NeedsInput onClick={onAddInput}>
        Waiting for {noun} - click here or the <b className="stepref">step 1</b> drop zone above to add one
      </NeedsInput>
    )}
  </StepSection>
);

type PreparedInput = ReturnType<ReturnType<typeof usePpfUndoInputs>["getPrepared"]>;

const describeRestoredRom = (rom: File | null, prepared: PreparedInput) => {
  const preparedName = prepared?.output?.fileName;
  const restoredExtension = getLiteralFileNameExtension(preparedName || rom?.name) || "bin";
  if (!rom) return { compressionSource: null, formatLabelSource: null, restoredExtension };
  const compressionSource = { fileName: preparedName || rom.name, size: rom.size, metadata: prepared?.metadata };
  return {
    compressionSource,
    // A disc's prepared output is its sheet, so the format label reads the track type from the staged track.
    formatLabelSource: prepared?.metadata?.cuePath ? { ...compressionSource, fileName: rom.name } : compressionSource,
    restoredExtension,
  };
};

type RestoredSource = ReturnType<typeof describeRestoredRom>["compressionSource"];

const isDiscSource = (source: RestoredSource) =>
  !!source?.metadata?.cuePath ||
  isLikelyDiscImageSource(
    getFileNameExtension(source?.fileName || ""),
    source?.size,
    hasDiscImageEvidence(source?.metadata?.recommendedFormat, source?.metadata?.mode),
  );

const getRestoreFormats = (source: RestoredSource) => [
  "none",
  "zip",
  "7z",
  ...CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS.filter(
    (format) =>
      OutputCompressionManager.supportsOutputCompression(source, format) && (format !== "chd" || isDiscSource(source)),
  ),
];

const getCauseMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const isPpfUndoLocked = (busy: boolean, opening: boolean) => busy || opening;

const RestoreRunAction = ({
  busy,
  canRun,
  onClick,
  output,
  saveStarted,
}: {
  busy: boolean;
  canRun: boolean;
  onClick: () => void;
  output: PublicOutput | null;
  saveStarted: boolean;
}) => {
  const ActionIcon = output ? Download : RotateCcw;
  return (
    <OutputRunAction
      disabled={busy || !(output || canRun)}
      download={output ? { format: "ROM", name: output.fileName, size: formatByteSize(output.size) } : undefined}
      finished={output ? { fileName: output.fileName, saveStarted } : undefined}
      icon={<ActionIcon aria-hidden="true" />}
      onClick={onClick}
    >
      {busy ? "Restoring ROM…" : "Restore original ROM"}
    </OutputRunAction>
  );
};

const getPpfUndoActivity = ({
  busy,
  error,
  hasInput,
  output,
}: {
  busy: boolean;
  error: string;
  hasInput: boolean;
  output: PublicOutput | null;
}): Parameters<typeof setWorkbenchActivity>[1] => {
  if (busy) return { stage: "Restore original ROM", state: "running" };
  if (error) return { state: "failed" };
  if (output) return { stage: "Original ROM restored", state: "done" };
  return { state: hasInput ? "ready" : "idle" };
};

type PpfUndoFormProps = {
  onSessionChange: (active: boolean) => void;
  pageDrop?: PageFileDrop | null;
};

const PpfUndoForm = ({ onSessionChange, pageDrop }: PpfUndoFormProps) => {
  const settings = useRomWeaverSettings();
  const localizer = useUiLocalizer();
  const defaultArchive = getDefaultCompressionArchive(getDefaultCompressionMode(settings));
  const [selectedCompression, setCompression] = useState<string>(defaultArchive || "none");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [rom, setRom] = useState<File | null>(null);
  const [patch, setPatch] = useState<File | null>(null);
  const [outputName, setOutputName] = useState("restored-rom");
  const [output, setOutput] = useState<PublicOutput | null>(null);
  const [saveStarted, setSaveStarted] = useState(false);
  const [error, setError] = useState("");
  const [runtimeWarnings, setRuntimeWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const outputRef = useRef<PublicOutput | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<Promise<void> | null>(null);
  const handledDropRef = useRef(0);
  const workflowEmpty = !(rom || patch);

  useEffect(() => {
    outputRef.current = output;
  }, [output]);
  useEffect(
    () => () => {
      abortRef.current?.abort();
      void outputRef.current?.dispose();
      setWorkbenchActivity(PPF_UNDO_ACTIVITY_KEY, { state: "idle" });
    },
    [],
  );
  useEffect(() => {
    onSessionChange(!!(rom || patch || output));
  }, [onSessionChange, output, patch, rom]);
  useEffect(() => {
    setWorkbenchActivity(
      PPF_UNDO_ACTIVITY_KEY,
      getPpfUndoActivity({ busy, error, hasInput: !!(rom || patch), output }),
    );
  }, [busy, error, output, patch, rom]);

  const afterRun = useCallback((task: () => void) => {
    if (runRef.current) void runRef.current.then(task);
    else task();
  }, []);
  // Every input change comes through here, so a run for the previous inputs stops with it.
  const clearOutput = useCallback(() => {
    abortRef.current?.abort();
    const previous = outputRef.current;
    outputRef.current = null;
    setOutput(null);
    setSaveStarted(false);
    setError("");
    setRuntimeWarnings([]);
    if (previous) void previous.dispose();
  }, []);
  const selectRom = useCallback(
    (file: File) => {
      clearOutput();
      setRom(file);
      setOutputName(restoredFileName(file.name));
    },
    [clearOutput],
  );
  const selectPatch = useCallback(
    (file: File) => {
      clearOutput();
      setPatch(file);
    },
    [clearOutput],
  );
  const acceptInputs = useCallback(
    (droppedRom?: File | null, ppf?: File | null) => {
      if (droppedRom === undefined && ppf === undefined) return;
      clearOutput();
      if (droppedRom === null) setRom(null);
      if (ppf === null) setPatch(null);
      if (droppedRom) selectRom(droppedRom);
      if (ppf) selectPatch(ppf);
    },
    [clearOutput, selectPatch, selectRom],
  );
  const { stage, opening, warnings, dialog, release, getPrepared } = usePpfUndoInputs(acceptInputs, setError, afterRun);
  useEffect(() => () => release(rom), [release, rom]);
  useEffect(() => () => release(patch), [release, patch]);
  const locked = isPpfUndoLocked(busy, opening);
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(locked);
  const stageFiles = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      // Taking out an input already stopped the restore, so its replacement is welcome.
      if (opening || (busy && !abortRef.current?.signal.aborted)) {
        refuseDrop();
        return;
      }
      // The loaded inputs and the restored ROM stay until the new files replace them.
      setError("");
      void stage(files);
    },
    [busy, opening, refuseDrop, stage],
  );
  const prepared = getPrepared(rom);
  const { compressionSource, formatLabelSource, restoredExtension } = describeRestoredRom(rom, prepared);
  const formats = getRestoreFormats(compressionSource);
  const compression = formats.includes(selectedCompression) ? selectedCompression : "none";
  const activeSettings = { ...settings, ...overrides };
  const panel = buildCompressPanel(compression, activeSettings, compressionSource);

  useEffect(() => {
    if (!(pageDrop && pageDrop.id !== handledDropRef.current)) return;
    handledDropRef.current = pageDrop.id;
    stageFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [pageDrop, stageFiles]);

  const canRun = !!(rom && patch && outputName.trim()) && !locked && !output;
  const restore = async () => {
    if (!(canRun && rom && patch)) return;
    clearOutput();
    const abort = new AbortController();
    abortRef.current = abort;
    setBusy(true);
    try {
      const { undoPpf } = await import("../../platform/browser/browser-api.ts");
      const restored = await undoPpf({
        outputName: resolveRestoredOutputName(
          sanitizeTypedOutputName(outputName) || sanitizeFileNamePart(restoredFileName(rom.name), "restored-rom"),
          restoredExtension,
        ),
        onWarning: (message) => {
          if (!abort.signal.aborted) setRuntimeWarnings((previous) => [...previous, message]);
        },
        compression,
        metadata: prepared?.metadata,
        // PPF undo keeps the shared Type setting as saved; only Apply and Create read its default as bare.
        settings: {
          ...toApplyWorkflowSettings(activeSettings),
          defaultCompression: getDefaultCompressionMode(settings),
        },
        patch,
        rom,
        target: prepared?.target,
        companions: prepared?.companions,
        preparedRom: prepared?.output,
        preparedPatch: getPrepared(patch)?.output,
        signal: abort.signal,
      });
      if (abort.signal.aborted) {
        await restored.dispose();
        return;
      }
      outputRef.current = restored;
      setOutput(restored);
      await restored.saveAs();
      if (outputRef.current === restored) setSaveStarted(true);
    } catch (cause) {
      if (!abort.signal.aborted) setError(getLocalizedEngineErrorMessage(cause, localizer) ?? getCauseMessage(cause));
    } finally {
      abortRef.current = null;
      runRef.current = null;
      setBusy(false);
    }
  };
  const run = () => {
    if (canRun) runRef.current = restore();
  };

  const download = async () => {
    if (!output) return;
    setError("");
    try {
      await output.saveAs({ fileName: output.fileName, interactive: true });
      if (outputRef.current === output) setSaveStarted(true);
    } catch (cause) {
      setError(getCauseMessage(cause));
    }
  };

  const runOrDownload = () => void (output ? download() : run());

  useAgentWorkflow("ppf-undo", {
    getState: () => ({
      rom: describeAgentSource(rom),
      patch: describeAgentSource(patch),
      busy,
      error: error || null,
      opening,
      options: { outputName, compression },
      output: output ? { fileName: output.fileName, size: output.size } : null,
    }),
    actions: {
      run: {
        description: "Restore the original ROM from the PPF undo data.",
        enabled: canRun,
        execute: run,
      },
      download: {
        description: "Download the restored ROM again.",
        enabled: !!output && !locked,
        execute: () => void download(),
      },
      cancel: {
        description: "Cancel the active PPF undo operation.",
        enabled: busy,
        execute: () => abortRef.current?.abort(),
      },
    },
  });

  return (
    <section className="panel" id="ppf-undo-container">
      {dialog}
      <UnifiedDropZone
        addLabel="Replace the patched ROM or PPF patch"
        big={workflowEmpty}
        disabled={locked}
        guide={WORKFLOW_GUIDES.ppfUndo}
        heroLabel="Drop a patched ROM and PPF patch"
        heroLabelCoarse="Tap to add a patched ROM and PPF patch"
        info={<p>A PPF3 patch must include undo data to restore the original ROM.</p>}
        inputId="ppf-undo-input-picker"
        lead={{ line1: "ui.hero.toolsThesis", description: "ui.hero.toolsDescription" }}
        onFiles={stageFiles}
        supported={[
          { extensions: ROM_FILE_EXTENSIONS, label: "Patched ROMs" },
          { extensions: ["ppf"], label: "PPF3 patches" },
          { extensions: ARCHIVE_FILE_EXTENSIONS, label: "Archives & containers" },
        ]}
      />
      {busyDropNotice}
      {opening ? <p role="status">Opening ROM and patch inputs…</p> : null}
      {[...warnings, ...runtimeWarnings].map((warning) => (
        <Notice key={warning} level="warn">
          {warning}
        </Notice>
      ))}
      {workflowEmpty ? (
        <GhostSteps
          steps={[
            { num: "2", title: "Patched ROM" },
            { num: "3", title: "PPF patch" },
            { num: "4", title: "Restore" },
          ]}
        />
      ) : (
        <>
          <StagedInputStep
            file={rom}
            label="patched ROM"
            noun="a patched ROM"
            num="2"
            onAddInput={() => document.getElementById("ppf-undo-input-picker")?.click()}
            onRemove={() => {
              clearOutput();
              setRom(null);
            }}
            title="Patched ROM"
          />
          <StagedInputStep
            file={patch}
            label="PPF3"
            noun="a PPF patch"
            num="3"
            onAddInput={() => document.getElementById("ppf-undo-input-picker")?.click()}
            onRemove={() => {
              clearOutput();
              setPatch(null);
            }}
            title="PPF patch"
          />
          <StepSection fault={!!error} num="4" title="Restore" woven={!!output}>
            <OutputCard
              fileName={outputName}
              onFileNameChange={(value) => {
                clearOutput();
                setOutputName(value);
              }}
              format={compression}
              outputExtensions={getOutputExtensions([restoredExtension], compression, {
                inputFileName: rom?.name,
              })}
              formatId="ppf-undo-output-compression"
              formatOptions={createOutputOptions(formats, formatLabelSource)}
              onFormatChange={(value) => {
                clearOutput();
                setCompression(value);
              }}
              disabled={locked}
              compress={buildOutputCompressionPanel({
                disabled: locked,
                fields: panel?.fields,
                note: panel?.note,
                onFieldChange: (key, value, updates) => {
                  clearOutput();
                  setOverrides((previous) => ({ ...previous, ...updates, [key]: value }));
                },
              })}
              action={
                <RestoreRunAction
                  busy={busy}
                  canRun={canRun}
                  onClick={runOrDownload}
                  output={output}
                  saveStarted={saveStarted}
                />
              }
            />
            {error ? (
              <Notice level="error" onDismiss={() => setError("")} onRetry={runOrDownload}>
                {error}
              </Notice>
            ) : null}
            <StartOverButton disabled={locked} show={!!output} />
          </StepSection>
        </>
      )}
    </section>
  );
};

export { PpfUndoForm };
export type { PpfUndoFormProps };
