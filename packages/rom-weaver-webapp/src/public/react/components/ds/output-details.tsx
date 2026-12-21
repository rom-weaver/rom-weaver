import { useUiLocalizer } from "../../settings-context.tsx";
import { DrawerReadout } from "./drawer.tsx";

type OutputDetailsValues = {
  /** Input size, shown when it differs from the output size. */
  fromSize?: string;
  size?: string;
  ratio?: string;
  /** Pre-formatted "from → to (ratio)" line for the header chip. */
  sizeText?: string;
  compressTiming?: string;
  totalTiming?: string;
};

/** Header chips of the collapsed Details drawer. Total time lives on the Options chips. */
const OutputDetailsReadouts = ({ compressTiming, sizeText }: OutputDetailsValues) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {sizeText ? <DrawerReadout>{sizeText}</DrawerReadout> : null}
      {compressTiming ? (
        <DrawerReadout label={localizer.message("ui.apply.compress")} time>
          {compressTiming}
        </DrawerReadout>
      ) : null}
    </>
  );
};

/** The opened Details drawer: one labelled row per size and time of the finished run. */
const OutputDetailsRows = ({ compressTiming, fromSize, ratio, size, totalTiming }: OutputDetailsValues) => {
  const localizer = useUiLocalizer();
  const rows: [string, string | undefined][] = [
    [localizer.message("ui.output.originalSize"), fromSize],
    [localizer.message("ui.output.finalSize"), size],
    [localizer.message("ui.output.ratio"), ratio],
    [localizer.message("ui.output.compressTime"), compressTiming],
    [localizer.message("ui.output.totalTime"), totalTiming],
  ];
  return (
    <dl className="outdetails-rows mono">
      {rows.map(([label, value]) =>
        value ? (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
};

export { OutputDetailsReadouts, OutputDetailsRows, type OutputDetailsValues };
