import type { ComponentProps, ReactNode } from "react";
import { RelatedStrip } from "../../webapp/components/related-strip.tsx";
import { GhostSteps } from "./components/ds/ghost-steps.tsx";
import { InfoDialog } from "./components/ds/modal.tsx";
import { UnifiedDropZone } from "./components/ds/unified-drop-zone.tsx";
import { WORKFLOW_GUIDES } from "./workflow-guides.ts";
import { WorkflowOutputStep } from "./components/ds/workflow-output-step.tsx";
import { StartOverButton } from "./components/ds/start-over.tsx";
import { WorkflowRomInputStep } from "./components/ds/workflow-rom-input-step.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/**
 * Presentational shell for the trim workflow. The stateful TrimPatchForm
 * controller builds these prop bundles and hands them over; the view owns only
 * layout - the page section, the unified drop zone, the empty vs. staged source
 * branch, the output step and the trim warning. Keeping the markup here
 * lets it be exercised inert (a11y / state galleries) without booting the
 * workflow, wasm or worker pool.
 */
type TrimPatchFormViewModel = {
  /** Informational warning shown while the run proceeds (driven open by the controller). */
  warning: ComponentProps<typeof InfoDialog>;
  /** Active candidate-selection dialog (or nothing). */
  dialog?: ReactNode;
  /** True once a trim run has produced a downloadable ROM. */
  done?: boolean;
  /** Unified ROM/archive drop zone (step 1). */
  dropZone: ComponentProps<typeof UnifiedDropZone>;
  /** The nav's own tab-switch handler, threaded down for the related-links strip. */
  onSelectTab?: (id: string) => void;
  /** Output (step 3): filename, output format, compression, run action. */
  output: ComponentProps<typeof WorkflowOutputStep>;
  /** No source staged yet - show only the hero. */
  sourceEmpty: boolean;
  /** ROM source (step 2). */
  sourceStep: ComponentProps<typeof WorkflowRomInputStep>;
};

const TrimPatchFormView = ({
  warning,
  dialog,
  done,
  dropZone,
  onSelectTab,
  output,
  sourceEmpty,
  sourceStep,
}: TrimPatchFormViewModel) => {
  const localizer = useUiLocalizer();
  return (
    <section className="panel" id="trim-builder-container">
      <UnifiedDropZone
        {...dropZone}
        guide={WORKFLOW_GUIDES.trim}
        lead={{ line1: "ui.hero.trimThesis", description: "ui.hero.trimDescription" }}
      />
      {sourceEmpty ? (
        <GhostSteps
          steps={[
            { num: "2", title: localizer.message("ui.step.rom") },
            { num: "3", title: localizer.message("ui.step.output") },
          ]}
        />
      ) : (
        <>
          <WorkflowRomInputStep {...sourceStep} />
          <WorkflowOutputStep
            {...output}
            secondary={
              <>
                {output.secondary}
                <StartOverButton disabled={output.disabled} show={Boolean(done)} />
              </>
            }
          />
          {done && onSelectTab ? <RelatedStrip entryKey="trim" onSelectTab={onSelectTab} /> : null}
        </>
      )}
      <InfoDialog {...warning} />
      {dialog}
    </section>
  );
};

export { TrimPatchFormView, type TrimPatchFormViewModel };
