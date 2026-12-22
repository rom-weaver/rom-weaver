import type { useUiLocalizer } from "./settings-context.tsx";
import { DrawerReadout } from "./components/ds/drawer.tsx";
import { OutputDetailsReadouts, OutputDetailsRows, type OutputDetailsPanel } from "./components/ds/output-details.tsx";
import { formatDownloadSizeText, type PatcherOutputState } from "./patcher-presentation.ts";

/** The Details drawer for a finished apply run, or null while no output is pending. */
const buildApplyOutputDetails = (outputState: PatcherOutputState): OutputDetailsPanel | null => {
  const summary = outputState.downloadSummary;
  if (!summary) return null;
  const values = {
    compressTiming: outputState.compressTiming || undefined,
    fromSize: summary.fromSize,
    ratio: summary.ratio,
    size: summary.size,
    sizeText: formatDownloadSizeText(summary),
    totalTiming: outputState.totalTiming || undefined,
  };
  return { children: <OutputDetailsRows {...values} />, readouts: <OutputDetailsReadouts {...values} /> };
};

/** The Options drawer's total-time chip, or null before the run finishes. */
const buildTotalTimeReadout = (totalTiming: string, localizer: ReturnType<typeof useUiLocalizer>) =>
  totalTiming ? (
    <DrawerReadout label={localizer.message("ui.output.total")} time>
      {totalTiming}
    </DrawerReadout>
  ) : null;

export { buildApplyOutputDetails, buildTotalTimeReadout };
