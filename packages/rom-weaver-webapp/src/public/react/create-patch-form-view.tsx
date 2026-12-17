import type { ComponentProps, ReactNode } from "react";
import { RelatedStrip } from "../../webapp/components/related-strip.tsx";
import { GhostSteps } from "./components/ds/ghost-steps.tsx";
import { SwapIcon } from "./components/ds/swap-icon.tsx";
import { UnifiedDropZone } from "./components/ds/unified-drop-zone.tsx";
import { WorkflowOutputStep } from "./components/ds/workflow-output-step.tsx";
import { StartOverButton } from "./components/ds/start-over.tsx";
import { WorkflowRomInputStep } from "./components/ds/workflow-rom-input-step.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/**
 * Presentational shell for the create-rom-patch workflow. The stateful
 * CreatePatchForm controller builds these prop bundles and hands them over; the
 * view owns nothing but layout - the page section, the unified drop zone, the
 * empty vs. staged source branch, the swap row, the output step and any active
 * dialog. Keeping the markup here lets it be exercised inert (a11y / state
 * galleries) without booting the workflow, wasm or worker pool.
 */
type CreatePatchFormViewModel = {
  /** False while Patches & cheats is the visible Create mode. */
  active?: boolean;
  /** Active candidate-selection dialog (or nothing). */
  dialog?: ReactNode;
  /** True once a create run has produced a downloadable patch. */
  done?: boolean;
  /** Unified ROM/archive drop zone (step 1). */
  dropZone: ComponentProps<typeof UnifiedDropZone>;
  /** Modified source (step 3). */
  modifiedStep: ComponentProps<typeof WorkflowRomInputStep>;
  /** The nav's own tab-switch handler, threaded down for the related-links strip. */
  onSelectTab?: (id: string) => void;
  /** Original source (step 2). */
  originalStep: ComponentProps<typeof WorkflowRomInputStep>;
  /** Output (step 4): patch type, filename, compression, run action. */
  output: ComponentProps<typeof WorkflowOutputStep>;
  /** No source staged yet - show only the hero. */
  sourcesEmpty: boolean;
  sourceModeControls?: ReactNode;
  /** Swap original/modified - present only when both sources are staged. */
  swap: { disabled: boolean; onSwap: () => void } | null;
};

const CreatePatchFormView = ({
  active,
  dialog,
  done,
  dropZone,
  modifiedStep,
  onSelectTab,
  originalStep,
  output,
  sourcesEmpty,
  sourceModeControls,
  swap,
}: CreatePatchFormViewModel) => {
  const localizer = useUiLocalizer();
  return (
    <section className="panel" id="patch-builder-container">
      <UnifiedDropZone
        {...dropZone}
        beforeDropZone={sourceModeControls}
        heading={active !== false}
        lead={{
          line1: "ui.hero.createThesis",
          description: "ui.hero.createDescription",
        }}
      />
      {sourcesEmpty ? (
        <GhostSteps
          steps={[
            { num: "2", title: localizer.message("ui.step.original") },
            { num: "3", title: localizer.message("ui.step.modified") },
            { num: "4", title: localizer.message("ui.step.output") },
          ]}
        />
      ) : (
        <>
          <WorkflowRomInputStep {...originalStep} />
          {swap ? (
            <div className="swap-row">
              <button
                className="btn swap-btn"
                disabled={swap.disabled}
                id="patch-builder-button-swap-sources"
                onClick={swap.onSwap}
                title="Swap original and modified"
                type="button"
              >
                <SwapIcon />
                Swap
              </button>
            </div>
          ) : null}
          <WorkflowRomInputStep {...modifiedStep} />
          <WorkflowOutputStep
            {...output}
            secondary={
              <>
                {output.secondary}
                <StartOverButton disabled={output.disabled} show={Boolean(done)} />
              </>
            }
          />
          {done && onSelectTab ? <RelatedStrip entryKey="creator" onSelectTab={onSelectTab} /> : null}
        </>
      )}
      {dialog}
    </section>
  );
};

export { CreatePatchFormView, type CreatePatchFormViewModel };
