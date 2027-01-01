import type { ReactNode } from "react";
import type { IdentifyRecordChecks } from "../../../../lib/identify/identify-record-checks.ts";
import type { ChecksumVariant, ExtractTiming } from "../../../../types/checksum.ts";
import type { ParsedIdentifyLookupResult } from "../../../../types/identify.ts";
import { useRomWeaverSettings, useUiLocalizer } from "../../settings-context.tsx";
import { DiscSheetsPanel } from "./cue-panel.tsx";
import { DrawerReadout } from "./drawer.tsx";
import { RomIdentificationReadouts } from "./rom-identification-readouts.tsx";
import { IdentifyDrawer, PendingIdentifyDrawer } from "../../../../webapp/components/identify-drawer.tsx";
import {
  type ChecksumPendingGroup,
  type DiscTrackPanelInfo,
  DiscTracksPanel,
  type SourceInfoChecksums,
  type SourceInfoExpectedChecks,
  SourceInfoList,
  type SourceInfoProgress,
  type TrimFixDetails,
} from "./source-info-list.tsx";

type RomInputInfoPanelProps = {
  bytes?: number;
  checksums?: SourceInfoChecksums | null;
  checksumVariants?: ChecksumVariant[];
  /** Identify-record checks that fill the rows the run did not compute. */
  database?: IdentifyRecordChecks;
  defaultOpen?: boolean;
  /** Weave-expected ROM checks, rendered as an "Expected" group with match marks. */
  expected?: SourceInfoExpectedChecks;
  extractTiming?: ExtractTiming;
  /** Leave out the checksums that neither the run nor the database supplies. */
  hideEmptyRows?: boolean;
  lead?: ReactNode;
  onToggle?: (open: boolean) => void;
  open?: boolean;
  /** With `open` unset, open the Properties drawer only in the Detailed view. */
  openFollowsView?: boolean;
  pending?: ChecksumPendingGroup[];
  progress?: SourceInfoProgress | null;
  timing?: ReactNode;
  /** Trim-padding probe; surfaces a "Trim" group in Properties only when detected. */
  trim?: TrimFixDetails | null;
};

type RomInputPanelsProps = {
  info?: RomInputInfoPanelProps;
  identification?: ParsedIdentifyLookupResult;
  /** Open the Identify drawer on arrival (the identify page's product view). */
  identifyDefaultOpen?: boolean;
  /** The file is still staging, so no lookup result exists yet: hold the Identify
   * slot with a placeholder instead of letting the drawer appear late. */
  identifyPending?: boolean;
  /** Detected system tag (e.g. "PSX · CD") for the Identify drawer; shown even without a lookup result. */
  platformTag?: string;
  /**
   * Per-track checksums for a multi-track disc. When present, the disc's tracks
   * are listed under one "Tracks" section instead of the single `info` panel.
   */
  tracks?: DiscTrackPanelInfo[];
  cue?: { cueText: string };
  /** A GD-ROM `.gdi` sheet shown as its own section, separate from the cue. */
  gdi?: { gdiText: string };
  showInfo?: boolean;
  showCue?: boolean;
};

/** The Identify drawer, or its placeholder while the file is still staging. */
const IdentifySlot = ({
  identification,
  identifyDefaultOpen,
  identifyPending,
  platformTag,
}: Pick<RomInputPanelsProps, "identification" | "identifyDefaultOpen" | "identifyPending" | "platformTag">) => {
  if (identifyPending) return <PendingIdentifyDrawer integrated platformTag={platformTag} />;
  if (!(identification || platformTag)) return null;
  return (
    <IdentifyDrawer
      defaultOpen={identifyDefaultOpen}
      identification={identification}
      integrated
      platformTag={platformTag}
    />
  );
};

/** Characters of a SHA-1 the closed drawer shows; a CRC32 is this long in full. */
const QUICK_CHECKSUM_CHARS = 8;

/**
 * The file's own checksum, readable without opening the drawer. The open drawer lists it in full, so the chip hides
 * then. A database's claimed checksums stay out: only their rows can mark them as such.
 */
const quickChecksum = ({ crc32, sha1 }: SourceInfoChecksums) => {
  if (!(crc32 || sha1)) return null;
  return (
    <DrawerReadout className="quick-sum">
      {/* A phone drops the algorithm, so the value stays whole. */}
      <span className="quick-sum-name">{crc32 ? "CRC32 " : "SHA-1 "}</span>
      {crc32 || `${sha1?.slice(0, QUICK_CHECKSUM_CHARS)}…`}
    </DrawerReadout>
  );
};

const RomInputPanels = ({
  info = {},
  identification,
  identifyDefaultOpen,
  identifyPending,
  platformTag,
  tracks,
  cue,
  gdi,
  showInfo = true,
  showCue = true,
}: RomInputPanelsProps) => {
  const localizer = useUiLocalizer();
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  const isDisc = Array.isArray(tracks) && tracks.length > 0;
  const conditionNote =
    !(detailedViewEnabled || identifyPending) && identification?.condition ? (
      <p className="pdesc identify-drawer-condition">
        <b>{localizer.message(`ui.identifyDrawer.condition.${identification.condition}`)}.</b>{" "}
        {identification.hint || localizer.message("ui.identifyDrawer.unsupported")}
      </p>
    ) : null;
  const checksLead =
    info.lead || conditionNote ? (
      <>
        {info.lead}
        {conditionNote}
      </>
    ) : undefined;
  const summary = detailedViewEnabled ? undefined : (
    <RomIdentificationReadouts
      identification={identification}
      identifyPending={identifyPending}
      platformTag={platformTag}
    />
  );
  const renderInfo = () => {
    if (isDisc)
      return <DiscTracksPanel integrated lead={checksLead} summary={summary} timing={info.timing} tracks={tracks} />;
    if (showInfo) {
      const { openFollowsView, ...sourceInfo } = info;
      const openByView = detailedViewEnabled || conditionNote !== null;
      const open = sourceInfo.open ?? (openFollowsView ? openByView : undefined);
      const checksum = quickChecksum(sourceInfo.checksums ?? {});
      return (
        <SourceInfoList
          {...sourceInfo}
          {...(open === undefined ? {} : { open })}
          integrated
          lead={checksLead}
          summary={
            checksum ? (
              <>
                {summary}
                {checksum}
              </>
            ) : (
              summary
            )
          }
        />
      );
    }
    return null;
  };
  // Shared card drawer order: the disc index sheets, then the single Properties
  // panel. The Files drawer leads above these, rendered by the card row.
  return (
    <>
      {detailedViewEnabled && showCue ? (
        <DiscSheetsPanel integrated cueText={cue?.cueText} gdiText={gdi?.gdiText} />
      ) : null}
      {detailedViewEnabled ? (
        <IdentifySlot
          identification={identification}
          identifyDefaultOpen={identifyDefaultOpen}
          identifyPending={identifyPending}
          platformTag={platformTag}
        />
      ) : null}
      {renderInfo()}
    </>
  );
};

export { RomInputPanels };
