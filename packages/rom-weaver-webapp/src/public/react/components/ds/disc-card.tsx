import type { ReactNode } from "react";
import type { Disc, DiscOrigin, DiscPlan } from "../../../../lib/disc/disc-model.ts";
import { discSize, hasSplitChoice, isDiscSheetName, planDiscLayout } from "../../../../lib/disc/disc-model.ts";
import type { Localizer } from "../../../../presentation/localization/index.ts";
import { formatByteSize } from "../../../../presentation/workflow-presentation.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { Notice } from "./feedback.tsx";
import { FileCard } from "./file-card.tsx";

const binCountText = (localizer: Localizer, count: number): string => localizer.messageCount("ui.disc.bins", count);

const describeSheetSet = (localizer: Localizer, disc: Disc): string => {
  const count = disc.referenced.length;
  if (disc.missing.length)
    return localizer.message("ui.disc.fromPartial", { count, present: count - disc.missing.length });
  if (disc.sheetKind === "gdi") return localizer.messageCount("ui.disc.fromGdi", count);
  return localizer.messageCount("ui.disc.fromCue", count);
};

const describeOrigin = (localizer: Localizer, disc: Disc, origin: DiscOrigin | undefined): string => {
  if (!origin) return describeSheetSet(localizer, disc);
  if (origin.kind !== "archive") return localizer.message("ui.disc.fromFile", { name: origin.fileName });
  const source = describeSheetSet(localizer, disc).replace(localizer.message("ui.disc.fromPrefix"), "");
  return localizer.message("ui.disc.fromArchive", { name: origin.fileName, source });
};

const getTitleId = (disc: Disc, origin: DiscOrigin | undefined) => {
  if (disc.dreamcast) return "ui.disc.dreamcastTitle";
  return origin?.kind === "pbp" ? "ui.disc.ps1Title" : "ui.disc.title";
};

const MissingNotice = ({ disc }: { disc: Disc }) => {
  const localizer = useUiLocalizer();
  const names = new Intl.ListFormat(localizer.locale, { type: "conjunction" }).format(disc.missing);
  return (
    <Notice level="error">
      {localizer.messageCount("ui.disc.missingCount", disc.missing.length)}{" "}
      {localizer.message("ui.disc.add", { names })}
    </Notice>
  );
};

/** One disc as one card listing its tracks. */
/** A disc's track rows and the files they came from. */
const DiscTracks = ({ disc, origin }: { disc: Disc; origin?: DiscOrigin }) => {
  const localizer = useUiLocalizer();
  return (
    <>
      <ul className="disc-tracks mono">
        {disc.tracks.map((track) => (
          <li key={track.number}>
            <span>{localizer.message("ui.disc.track", { number: track.number })}</span>
            <span>{localizer.message(track.audio ? "ui.disc.audio" : "ui.disc.data")}</span>
            <span className={track.size === null ? "disc-track-missing" : undefined}>
              {track.size === null ? localizer.message("ui.disc.missing") : formatByteSize(track.size)}
            </span>
          </li>
        ))}
      </ul>
      <p className="disc-origin">{describeOrigin(localizer, disc, origin)}</p>
    </>
  );
};

const DiscCard = ({ disc, origin, onRemove }: { disc: Disc; origin?: DiscOrigin; onRemove?: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <FileCard
      className="disc-card"
      meta={
        <span className="fsize mono">
          {localizer.messageCount(getTitleId(disc, origin), disc.tracks.length, {
            size: formatByteSize(discSize(disc)),
          })}
        </span>
      }
      name={<span className="nm mono">{disc.name}</span>}
      onRemove={onRemove}
      removeLabel={localizer.message("ui.compress.removeFile", { name: disc.name })}
    >
      <DiscTracks disc={disc} origin={origin} />
      {disc.missing.length ? <MissingNotice disc={disc} /> : null}
    </FileCard>
  );
};

/** A raw BIN added without the CUE that says where its tracks start. */
const NoCueCard = ({ file, onRemove }: { file: File; onRemove?: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <FileCard
      className="disc-card"
      meta={
        <span className="fsize mono">{localizer.message("ui.disc.binFile", { size: formatByteSize(file.size) })}</span>
      }
      name={<span className="nm mono">{file.name}</span>}
      onRemove={onRemove}
      removeLabel={localizer.message("ui.compress.removeFile", { name: file.name })}
    >
      <Notice level="warn">
        <strong>{localizer.message("ui.disc.noCue")}</strong> {localizer.message("ui.disc.addCue")}{" "}
        {localizer.message("ui.disc.cueSays")}
      </Notice>
    </FileCard>
  );
};

/** The header chip of the Options drawer: "BIN merged" or "BIN split". */
const SplitBinReadout = ({ split }: { split: boolean }) => {
  const localizer = useUiLocalizer();
  return (
    <span className="rb mono">
      <span className="k">{localizer.message("ui.disc.binChip")}</span>
      <span className="t">{localizer.message(split ? "ui.disc.chipSplit" : "ui.disc.chipMerged")}</span>
    </span>
  );
};

/** What the run writes for all the discs, with a file that two of them keep listed once. */
// Two sheets can name one file, which is written once.
const listOutputs = (plans: DiscPlan[]): DiscPlan["outputs"] => [
  ...new Map(plans.flatMap((plan) => plan.outputs).map((output) => [output.name, output])).values(),
];

const countOutputBins = (plans: DiscPlan[]): number =>
  listOutputs(plans).filter((output) => !isDiscSheetName(output.name)).length;

/** "3 BINs in, 1 BIN out." A CHD or PBP source is named by its format instead of a BIN count. */
const describeFlow = (localizer: Localizer, plans: { disc: Disc; plan: DiscPlan }[], origin?: DiscOrigin): string => {
  const outputBins = countOutputBins(plans.map(({ plan }) => plan));
  const supplied = new Set(plans.flatMap(({ disc }) => disc.files));
  const inputBins = supplied.size + plans.reduce((total, { disc }) => total + disc.missing.length, 0);
  const sourceFormat = origin && origin.kind !== "archive" ? origin.kind.toUpperCase() : null;
  const flow = localizer.message("ui.disc.flow", {
    input: sourceFormat ?? binCountText(localizer, inputBins),
    output: binCountText(localizer, outputBins),
  });
  const unchanged = !sourceFormat && plans.every(({ plan }) => !plan.changed);
  return unchanged ? `${flow} ${localizer.message("ui.disc.unchanged")}` : flow;
};

/** The "Split BIN by track" switch, the flow it gives, and its warnings. */
const SplitBinField = ({
  discs,
  origin,
  split,
  onChange,
  disabled,
  blocked,
  note,
}: {
  discs: Disc[];
  origin?: DiscOrigin;
  split: boolean;
  onChange: (split: boolean) => void;
  disabled?: boolean;
  /** Why the switch cannot be used yet. */
  blocked?: "cue" | "tracks";
  /** An extra line under the flow text. */
  note?: string;
}) => {
  const localizer = useUiLocalizer();
  const plans = discs.map((disc) => ({ disc, plan: planDiscLayout(disc, split) }));
  const warnings = new Set(plans.flatMap(({ plan }) => plan.warnings));
  const blockedText = blocked
    ? localizer.message(blocked === "cue" ? "ui.disc.needsCue" : "ui.disc.needsTracks")
    : null;
  return (
    <div className="disc-split">
      <label className="checkrow disc-split-switch">
        <input
          aria-checked={split}
          checked={split}
          disabled={disabled || !!blocked}
          onChange={(event) => onChange(event.currentTarget.checked)}
          role="switch"
          type="checkbox"
        />
        <span>{localizer.message("ui.disc.split")}</span>
      </label>
      <p className="disc-flow">{blockedText ?? describeFlow(localizer, plans, origin)}</p>
      {note && !blocked ? <p className="disc-flow">{note}</p> : null}
      {!blocked && warnings.has("dreamcastMerge") ? (
        <Notice level="warn">{localizer.message("ui.disc.dreamcastWarning")}</Notice>
      ) : null}
      {!blocked && warnings.has("noIndex00") ? (
        <Notice level="warn">
          {localizer.message("ui.disc.noIndexWarning")} {localizer.message("ui.disc.noIndexDetail")}
        </Notice>
      ) : null}
    </div>
  );
};

type YoullGetRow = { name: string; detail: string };

/** The files a run writes. */
const YoullGet = ({ rows }: { rows: YoullGetRow[] }) => {
  const localizer = useUiLocalizer();
  if (!rows.length) return null;
  return (
    <div className="youll-get">
      <p>{localizer.message("ui.disc.youllGet")}</p>
      <ul className="mono">
        {rows.map((row) => (
          <li key={row.name}>
            <span>{row.name}</span>
            <span>{row.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** The "You'll get" rows for discs written as `.bin/.cue`, as one archive, or as CHD. */
const listDiscResults = (
  localizer: Localizer,
  request: Pick<DiscOptionsRequest, "alwaysWritten" | "discs" | "format" | "outputName" | "split" | "unknownSizes">,
): YoullGetRow[] => {
  const { discs, split, format, outputName, alwaysWritten, unknownSizes } = request;
  if (format === "chd") return [{ detail: localizer.message("ui.disc.compressed"), name: `${outputName}.chd` }];
  if (format === "pbp") return [{ detail: localizer.message("ui.disc.compressed"), name: `${outputName}.pbp` }];
  const plans = discs.map((disc) => planDiscLayout(disc, split, alwaysWritten));
  if (format === "zip" || format === "7z") {
    const bins = binCountText(localizer, countOutputBins(plans));
    const detail = localizer.message("ui.disc.holds", { bins });
    return [{ detail, name: `${outputName}.${format}` }];
  }
  return listOutputs(plans).map((output) => ({
    detail: unknownSizes || output.size === null ? "" : formatByteSize(output.size),
    name: output.name,
  }));
};

type DiscOptionsRequest = {
  binWithoutCue?: File;
  disabled?: boolean;
  discs: Disc[];
  format: string;
  onChange: (split: boolean) => void;
  origin?: DiscOrigin;
  outputName: string;
  split: boolean;
  /** An extra line under the flow text. */
  note?: string;
  /** The run writes the disc files anew even when their layout stays the same. */
  alwaysWritten?: boolean;
  /** The run can change file sizes, so none are listed. */
  unknownSizes?: boolean;
};

/** The disc parts of the output step: the switch, its header chip, and the files the run writes. */
type DiscOptions = { field: ReactNode; readout: ReactNode; rows: YoullGetRow[] };

const getBlocked = ({ binWithoutCue, discs }: DiscOptionsRequest) => {
  if (binWithoutCue) return "cue" as const;
  return discs.some((disc) => disc.missing.length) ? ("tracks" as const) : undefined;
};

const buildDiscOptions = (localizer: Localizer, request: DiscOptionsRequest): DiscOptions => {
  const { binWithoutCue, disabled, discs, format, note, onChange, origin, split } = request;
  if (!(discs.length || binWithoutCue)) return { field: null, readout: null, rows: [] };
  const blocked = getBlocked(request);
  const rows = blocked || !discs.length ? [] : listDiscResults(localizer, request);
  if (format === "chd")
    return { field: <p className="disc-flow">{localizer.message("ui.disc.noSwitchChd")}</p>, readout: null, rows };
  if (format === "pbp")
    return { field: <p className="disc-flow">{localizer.message("ui.disc.noSwitchPbp")}</p>, readout: null, rows };
  if (!(binWithoutCue || hasSplitChoice(discs))) return { field: null, readout: null, rows };
  const shown = split && !blocked;
  return {
    field: (
      <SplitBinField
        blocked={blocked}
        disabled={disabled}
        discs={discs}
        note={note}
        onChange={onChange}
        origin={origin}
        split={shown}
      />
    ),
    readout: <SplitBinReadout split={shown} />,
    rows,
  };
};

export type { DiscOptions };
export { buildDiscOptions, DiscCard, DiscTracks, NoCueCard, SplitBinField, SplitBinReadout, YoullGet };
