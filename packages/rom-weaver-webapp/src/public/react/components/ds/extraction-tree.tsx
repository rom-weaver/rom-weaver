import { Archive, ScanSearch } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { getBaseFileName } from "../../../../lib/input/path-utils.ts";
import { createTiming, formatTiming } from "../../../../storage/shared/timing.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { Drawer, DrawerReadout } from "./drawer.tsx";

/**
 * Nested-extraction view. The extracted file leads as the card's name line;
 * The full source chain (including a raw file's single level) lives in a
 * collapsible Files drawer rendered as the loom tree. Shared by every
 * workflow's file card.
 */

type ExtractionLevel = {
  depth?: number;
  name: string;
  sizeLabel?: string;
  sizeBytes?: number;
  timing?: string;
};

type ExtractionParentLevel = {
  fileName: string;
  sourceSize?: number;
  outputSize?: number;
  decompressionTimeMs?: number;
};

type ExtractionFileEntry = {
  fileName: string;
  fileSize?: number;
  decompressionTimeMs?: number;
};

type ExtractPanelProps = {
  decompressionTimeMs?: number;
  fileName: string;
  fileSize?: number;
  /** Short file type shown in the Files drawer header. */
  typeLabel?: string;
  /** Folder path within the source archive (e.g. "patches › v1.2"), shown as a
   * muted prefix on the name line. The archive itself is intentionally omitted. */
  folderPath?: string;
  fileEntries?: ExtractionFileEntry[];
  parentCompressions?: ExtractionParentLevel[];
  timing?: string;
  /** Render as a flush section of the enclosing card (see Drawer). */
  integrated?: boolean;
};

type ExtractNameProps = Pick<ExtractPanelProps, "fileName" | "folderPath"> & {
  displayName?: string;
  identified?: boolean;
};

/** Card display name: basename without the extension (the format badge carries the type). */
const getDisplayName = (fileName: string) => {
  const base = getBaseFileName(fileName) || fileName;
  const withoutExtension = base.replace(/\.[^.]+$/, "");
  return withoutExtension || base;
};

const formatExtractionElapsedMs = (ms?: number) =>
  typeof ms === "number" && Number.isFinite(ms) ? formatTiming(createTiming(ms)) : undefined;

const formatExtractionTimingLabel = (timing?: string) => (timing ? `Extract ${timing}` : undefined);

const isValidExtractionSize = (value: number | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const formatExtractionSize = (value: number | undefined, formatBytes: (bytes: number) => string) =>
  isValidExtractionSize(value) ? formatBytes(value) : undefined;

const getEntryTotalSize = (entries: ExtractionFileEntry[] | undefined) => {
  if (!entries?.length) return undefined;
  const sizes = entries
    .map((entry) => entry.fileSize)
    .filter((size): size is number => typeof size === "number" && Number.isFinite(size));
  return sizes.length ? sizes.reduce((total, size) => total + size, 0) : undefined;
};

const addMissingLeafSize = (
  levels: ExtractionLevel[],
  fileName: string,
  fileSize: number | undefined,
  formatBytes: (bytes: number) => string,
) => {
  const last = levels.at(-1);
  if (
    !last ||
    getBaseFileName(last.name) !== getBaseFileName(fileName) ||
    typeof last.sizeBytes === "number" ||
    typeof fileSize !== "number" ||
    !Number.isFinite(fileSize)
  ) {
    return levels;
  }
  return [
    ...levels.slice(0, -1),
    { ...last, sizeBytes: fileSize, sizeLabel: formatExtractionSize(fileSize, formatBytes) },
  ];
};

const buildExtractionLevels = (
  fileName: string,
  fileSize: number | undefined,
  fileEntries: ExtractionFileEntry[] | undefined,
  parentCompressions: ExtractionParentLevel[] | undefined,
  formatBytes: (bytes: number) => string,
): ExtractionLevel[] => {
  const levels: ExtractionLevel[] = (parentCompressions || []).map((entry) => {
    const sizeBytes = entry.sourceSize ?? entry.outputSize;
    return {
      name: entry.fileName,
      sizeBytes,
      sizeLabel: formatExtractionSize(sizeBytes, formatBytes),
      timing: formatExtractionElapsedMs(entry.decompressionTimeMs),
    };
  });
  if (fileEntries?.length) {
    const depth = levels.length;
    levels.push(
      ...fileEntries.map((entry) => ({
        depth,
        name: entry.fileName,
        sizeBytes: entry.fileSize,
        sizeLabel: formatExtractionSize(entry.fileSize, formatBytes),
        timing: formatExtractionElapsedMs(entry.decompressionTimeMs),
      })),
    );
    return addMissingLeafSize(levels, fileName, fileSize, formatBytes);
  }
  // Compare by basename: when the chain already ends with the extracted leaf (whose name may carry
  // its full in-archive path), don't append a duplicate bare-basename level for the same file.
  const last = levels.at(-1);
  if (!last || getBaseFileName(last.name) !== getBaseFileName(fileName)) {
    levels.push({
      name: fileName,
      sizeBytes: fileSize,
      sizeLabel: formatExtractionSize(fileSize, formatBytes),
    });
  }
  return addMissingLeafSize(levels, fileName, fileSize, formatBytes);
};

/** Row depth travels twice: `data-depth` selects, `--d` does the indent arithmetic. */
const TreeRow = ({
  level,
  depth,
  leaf,
  last,
}: {
  level: ExtractionLevel;
  depth: number;
  leaf: boolean;
  last: boolean;
}) => (
  <div
    className={join("tree-row", leaf && "is-leaf", last && "is-last")}
    data-depth={depth}
    style={{ "--d": depth } as CSSProperties}
  >
    <span className="tree-name">{level.name}</span>
    <span className="tree-size" data-size-bytes={level.sizeBytes}>
      {level.sizeLabel || ""}
    </span>
    <span className="tree-time">{level.timing || ""}</span>
  </div>
);

/** The row for the file the card is about - the chain's last level, or the archive entry that
 * matches it by basename. The tree lights this one so the accent lands on the extracted file
 * rather than the container it arrived in. */
const findLeafIndex = (levels: ExtractionLevel[], fileName: string) => {
  const base = getBaseFileName(fileName);
  let leaf = levels.length - 1;
  levels.forEach((level, index) => {
    if (getBaseFileName(level.name) === base) leaf = index;
  });
  return leaf;
};

/** True when no later row shares this row's depth, which is where the guide line stops. */
const isLastAtDepth = (depths: number[], index: number) => {
  const depth = depths[index] ?? 0;
  const next = depths.slice(index + 1).find((value) => value <= depth);
  return next === undefined || next < depth;
};

const isCueLevel = (level: ExtractionLevel) => /\.cue$/i.test(level.name);

const formatRatio = (first: ExtractionLevel, last: ExtractionLevel) => {
  if (isCueLevel(last)) return "";
  if (!(isValidExtractionSize(first.sizeBytes) && isValidExtractionSize(last.sizeBytes))) return "";
  if (!(first.sizeBytes && last.sizeBytes)) return "";
  const ratio = Math.round((first.sizeBytes / last.sizeBytes) * 100);
  return Number.isFinite(ratio) ? ` (${ratio}%)` : "";
};

/** The card name line. */
const ExtractName = ({ displayName, fileName, folderPath, identified }: ExtractNameProps) => {
  const localizer = useUiLocalizer();
  return (
    <div className="nmline" data-file-name={fileName}>
      {/* Assistive technology gets the identified title and full filename; the visible face
        drops the extension because the format badge carries it. */}
      <span className="sr-only">
        {displayName?.trim() ? `${displayName.trim()}: ${fileName}` : fileName}
        {identified ? ` · ${localizer.message("ui.file.identified")}` : ""}
      </span>
      <span
        aria-hidden="true"
        className="nm"
        title={[displayName?.trim(), folderPath ? `${folderPath} › ${fileName}` : fileName].filter(Boolean).join(": ")}
      >
        {folderPath ? <span className="nm-folder">{folderPath} › </span> : null}
        {displayName?.trim() || getDisplayName(fileName)}
      </span>
      {identified ? (
        <span aria-hidden="true" className="nm-identified" title={localizer.message("ui.file.identified")}>
          <ScanSearch />
        </span>
      ) : null}
    </div>
  );
};

type DrawerSizes = { outputSize?: number; ratioText: string; sourceSize?: number };

/** The sizes the drawer header reads out. Archive entries report their combined size, a plain chain its own ends. */
const getDrawerSizes = ({
  fileEntries,
  fileSize,
  last,
  levels,
  parentCompressions,
}: Pick<ExtractPanelProps, "fileEntries" | "fileSize" | "parentCompressions"> & {
  last: ExtractionLevel;
  levels: ExtractionLevel[];
}): DrawerSizes => {
  const first = levels[0];
  const hasFileEntries = !!fileEntries?.length;
  const entriesSize = typeof fileSize === "number" ? fileSize : getEntryTotalSize(fileEntries);
  const outputSize = hasFileEntries ? entriesSize : last.sizeBytes;
  const hasSource = hasFileEntries ? !!parentCompressions?.length : levels.length > 1;
  const sourceSize = hasSource ? first?.sizeBytes : undefined;
  const sizes = {
    outputSize: isValidExtractionSize(outputSize) ? outputSize : undefined,
    sourceSize: isValidExtractionSize(sourceSize) ? sourceSize : undefined,
  };
  if (!hasFileEntries && first) return { ...sizes, ratioText: formatRatio(first, last) };
  const ratioText =
    sizes.sourceSize && sizes.outputSize ? ` (${Math.round((sizes.sourceSize / sizes.outputSize) * 100)}%)` : "";
  return { ...sizes, ratioText };
};

const ExtractSizeReadout = ({ outputSize, ratioText, sourceSize }: DrawerSizes) => {
  const { formatBytes } = useUiLocalizer();
  const outputSizeLabel = formatExtractionSize(outputSize, formatBytes) || "";
  if (!outputSizeLabel) return null;
  return (
    <DrawerReadout>
      {sourceSize && outputSize ? (
        <>
          <span className="extract-size-source">{formatExtractionSize(sourceSize, formatBytes)}</span>
          <span aria-hidden="true"> → </span>
          {outputSizeLabel}
          {ratioText}
        </>
      ) : (
        outputSizeLabel
      )}
    </DrawerReadout>
  );
};

/** Just the Files drawer (no name line) - for cards that render the name separately. */
const ExtractDrawer = ({
  decompressionTimeMs,
  fileName,
  fileSize,
  fileEntries,
  integrated,
  parentCompressions,
  timing,
  typeLabel,
}: ExtractPanelProps) => {
  const localizer = useUiLocalizer();
  const levels = buildExtractionLevels(fileName, fileSize, fileEntries, parentCompressions, localizer.formatBytes);
  const resolvedTiming = timing ?? formatExtractionElapsedMs(decompressionTimeMs);
  const timingLabel = formatExtractionTimingLabel(resolvedTiming);
  const last = levels.at(-1);
  if (!last) return null;
  const depths = levels.map((level, index) => level.depth ?? index);
  const leafIndex = findLeafIndex(levels, fileName);
  const typeText = typeLabel?.trim();
  const sizes = getDrawerSizes({ fileEntries, fileSize, last, levels, parentCompressions });
  return (
    <Drawer
      bodyClassName="taskbody"
      className="extract-d"
      integrated={integrated}
      label={localizer.message("ui.file.files")}
      labelIcon={<Archive aria-hidden="true" />}
      readouts={
        <>
          <ExtractSizeReadout {...sizes} />
          {typeText ? <DrawerReadout>{typeText}</DrawerReadout> : null}
          {timingLabel ? <DrawerReadout time>{timingLabel}</DrawerReadout> : null}
        </>
      }
    >
      <div className="tree mono">
        {levels.map((level, index) => (
          <TreeRow
            depth={depths[index] ?? index}
            key={`${level.name}:${level.sizeBytes ?? ""}:${level.timing ?? ""}`}
            last={isLastAtDepth(depths, index)}
            leaf={index === leafIndex}
            level={level}
          />
        ))}
      </div>
    </Drawer>
  );
};

/** A row of a file tree: a folder or file a card or output holds. */
type PathTreeRow = {
  depth: number;
  /** Unique among the rows. */
  key: string;
  name: string;
  /** The right-hand note, such as what happens to the file. */
  note?: string;
  size?: string;
  /** Lit in the accent colour. */
  leaf?: boolean;
};

type PathTreeDrawerProps = {
  label: ReactNode;
  labelIcon: ReactNode;
  readouts?: ReactNode;
  rows: readonly PathTreeRow[];
  integrated?: boolean;
};

/** A Files-style drawer over rows the caller built, each with a note. The rows are not an archive's levels. */
const PathTreeDrawer = ({ integrated, label, labelIcon, readouts, rows }: PathTreeDrawerProps) => {
  const depths = rows.map((row) => row.depth);
  return (
    <Drawer
      bodyClassName="taskbody"
      className="extract-d"
      defaultOpen
      integrated={integrated}
      label={label}
      labelIcon={labelIcon}
      readouts={readouts}
    >
      <div className="tree mono">
        {rows.map((row, index) => (
          <TreeRow
            depth={row.depth}
            key={row.key}
            last={isLastAtDepth(depths, index)}
            leaf={!!row.leaf}
            level={{ name: row.name, sizeLabel: row.size, timing: row.note }}
          />
        ))}
      </div>
    </Drawer>
  );
};

export { ExtractDrawer, ExtractName, type ExtractPanelProps, PathTreeDrawer, type PathTreeRow };
