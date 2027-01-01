import { Archive, Download, FolderPen, Save } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { DrawerReadout } from "../../public/react/components/ds/drawer.tsx";
import { DropdownSelect } from "../../public/react/components/ds/dropdown-select.tsx";
import { PathTreeDrawer } from "../../public/react/components/ds/extraction-tree.tsx";
import { InfoPopover } from "../../public/react/components/ds/layout.tsx";
import type { FileProgressProps } from "../../public/react/components/ds/feedback.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { OutputField } from "../../public/react/components/ds/output-card.tsx";
import { OutputRunAction, WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { BrowserPlaylistPlan } from "../../platform/browser/browser-playlist-api.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { PlaylistLayout } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import type { GameNameProblem } from "../../storage/browser/playlist-game-name.ts";
import { getGameName } from "../playlist-planning.ts";
import { type PlaylistFormat, type PlaylistTree, textBytes } from "../playlist-trees.ts";

// Frontend names are not translated.
const PLAYLIST_LAYOUTS: ReadonlyArray<{
  frontends: string;
  label: MessageId;
  layout: PlaylistLayout;
  where: MessageId;
}> = [
  {
    frontends: "RetroArch, Batocera, Recalbox",
    label: "ui.playlist.layoutFlat",
    layout: "flat",
    where: "ui.playlist.layoutFlatWhere",
  },
  {
    frontends: "MinUI, muOS",
    label: "ui.playlist.layoutFolder",
    layout: "folder",
    where: "ui.playlist.layoutFolderWhere",
  },
  {
    frontends: "ES-DE, RetroDECK",
    label: "ui.playlist.layoutM3uFolder",
    layout: "m3u-folder",
    where: "ui.playlist.layoutM3uFolderWhere",
  },
  {
    frontends: "igir",
    label: "ui.playlist.layoutDiscFolders",
    layout: "disc-folders",
    where: "ui.playlist.layoutDiscFoldersWhere",
  },
];

type PlaylistOptionsProps = {
  format: PlaylistFormat;
  rename: boolean;
  compress: boolean;
  layout: PlaylistLayout;
  /** Whether Identify supplies the game's name. If so, Rename names the discs after the identified title. */
  nameFromIdentify: boolean;
  locked: boolean;
  onRename: (rename: boolean) => void;
  onCompress: (compress: boolean) => void;
  onLayout: (layout: PlaylistLayout) => void;
};

type OptionChoice = { label: string; value: string };

type OptionFieldProps = {
  label: string;
  choices: readonly OptionChoice[];
  value: string;
  disabled: boolean;
  /** Why the field is disabled. */
  title?: string;
  onChange: (value: string) => void;
};

/** One select of the options grid, sized to fit its longest choice. */
const OptionField = ({ choices, disabled, label, onChange, title, value }: OptionFieldProps) => (
  <OutputField
    label={label}
    style={{ "--ofld-ch": Math.max(...choices.map((choice) => choice.label.length)) } as CSSProperties}
    title={title}
  >
    <DropdownSelect
      aria-label={label}
      className="select"
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value)}
      value={value}
    >
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </DropdownSelect>
  </OutputField>
);

/** The Rename, Discs, and Layout selects, and where the layout puts the files. */
const PlaylistOptionFields = ({
  compress,
  format,
  layout,
  locked,
  nameFromIdentify,
  onCompress,
  onLayout,
  onRename,
  rename,
}: PlaylistOptionsProps) => {
  const localizer = useUiLocalizer();
  const inFolder = format === "folder";
  const zipOnly = inFolder ? localizer.message("ui.playlist.zipOnly") : undefined;
  const chosen = PLAYLIST_LAYOUTS.find((option) => option.layout === layout) ?? PLAYLIST_LAYOUTS[0];
  return (
    <>
      {inFolder ? <p className="pdesc playlist-options-note">{localizer.message("ui.playlist.inFolderNote")}</p> : null}
      <OptionField
        choices={[
          { label: localizer.message("ui.playlist.renameKeep"), value: "keep" },
          {
            label: localizer.message(nameFromIdentify ? "ui.playlist.renameIdentified" : "ui.playlist.renameGame"),
            value: "on",
          },
        ]}
        disabled={locked}
        label={localizer.message("ui.playlist.rename")}
        onChange={(value) => onRename(value === "on")}
        value={rename ? "on" : "keep"}
      />
      <OptionField
        choices={[
          { label: localizer.message("ui.playlist.discsKeep"), value: "keep" },
          { label: localizer.message("ui.playlist.discsCompress"), value: "compress" },
        ]}
        disabled={locked || inFolder}
        label={localizer.message("ui.playlist.discs")}
        onChange={(value) => onCompress(value === "compress")}
        title={zipOnly}
        value={compress ? "compress" : "keep"}
      />
      <OptionField
        choices={PLAYLIST_LAYOUTS.map((option) => ({
          label: `${localizer.message(option.label)}: ${option.frontends}`,
          value: option.layout,
        }))}
        disabled={locked || inFolder}
        label={localizer.message("ui.playlist.layout")}
        onChange={(value) => onLayout(value as PlaylistLayout)}
        title={zipOnly}
        value={layout}
      />
      {inFolder || !chosen ? null : <p className="pdesc playlist-options-note">{localizer.message(chosen.where)}</p>}
    </>
  );
};

/** The chips on the Options drawer's head, so the choices read while it is shut. */
const PlaylistOptionReadouts = ({
  compress,
  format,
  layout,
  nameFromIdentify,
  rename,
}: Pick<PlaylistOptionsProps, "compress" | "format" | "layout" | "nameFromIdentify" | "rename">) => {
  const localizer = useUiLocalizer();
  const renameOnValue = nameFromIdentify ? "ui.playlist.readoutIdentified" : "ui.playlist.readoutOn";
  const renameValue = rename ? renameOnValue : "ui.playlist.readoutOff";
  const layoutLabel =
    format === "folder"
      ? localizer.message("ui.playlist.readoutInPlace")
      : localizer.message(
          PLAYLIST_LAYOUTS.find((option) => option.layout === layout)?.label ?? "ui.playlist.layoutFlat",
        );
  return (
    <>
      <DrawerReadout label={localizer.message("ui.playlist.rename")}>{localizer.message(renameValue)}</DrawerReadout>
      <DrawerReadout label={localizer.message("ui.playlist.discs")}>
        {localizer.message(compress ? "ui.playlist.readoutCompressed" : "ui.playlist.readoutAsIs")}
      </DrawerReadout>
      <DrawerReadout label={localizer.message("ui.playlist.layout")}>{layoutLabel}</DrawerReadout>
    </>
  );
};

/** The Output step's help: what each format saves, and where saving into a folder works. */
const PlaylistFormatInfo = ({ canWriteFolders }: { canWriteFolders: boolean }) => {
  const localizer = useUiLocalizer();
  return (
    <InfoPopover title={localizer.message("ui.playlist.infoTitle")}>
      <p>{localizer.message("ui.playlist.infoFormats")}</p>
      <p>{localizer.message(canWriteFolders ? "ui.playlist.infoInFolder" : "ui.playlist.supportNote")}</p>
    </InfoPopover>
  );
};

/** What the playlist will save, drawn as a file tree. */
const PlaylistPreview = ({ showTotal, tree }: { showTotal: boolean; tree: PlaylistTree }) => {
  const localizer = useUiLocalizer();
  return (
    <PathTreeDrawer
      integrated
      label={localizer.message("ui.playlist.preview")}
      labelIcon={<Archive aria-hidden="true" />}
      readouts={
        <>
          <DrawerReadout>{localizer.messageCount("ui.patch.fileCount", tree.fileCount)}</DrawerReadout>
          {showTotal && tree.totalBytes !== undefined ? (
            <DrawerReadout>{localizer.formatBytes(tree.totalBytes)}</DrawerReadout>
          ) : null}
        </>
      }
      rows={tree.rows}
    />
  );
};

const NAME_PROBLEM_MESSAGES: Record<GameNameProblem, MessageId> = {
  characters: "ui.playlist.nameCharacters",
  dot: "ui.playlist.nameDot",
  length: "ui.playlist.nameLength",
  separators: "ui.playlist.nameSeparators",
  windows: "ui.playlist.nameWindows",
};

type PlaylistRunActionProps = {
  format: PlaylistFormat;
  plan: BrowserPlaylistPlan;
  rename: boolean;
  /** Whether the action can run now. */
  ready: boolean;
  progress: FileProgressProps | undefined;
  /** The ZIP written for the current choices, which waits for its download tap. */
  writtenZip: PublicOutput | null;
  onCreateZip: () => void;
  onDownloadZip: () => void;
  onRenameDiscs: () => void;
  onSaveToFolder: () => void;
  onDownloadPlaylist: () => void;
};

const ZipAction = ({
  onCreateZip,
  onDownloadZip,
  plan,
  progress,
  ready,
  writtenZip,
}: Pick<PlaylistRunActionProps, "onCreateZip" | "onDownloadZip" | "plan" | "progress" | "ready" | "writtenZip">) => {
  const localizer = useUiLocalizer();
  return (
    <OutputRunAction
      disabled={!ready}
      download={writtenZip ? { name: writtenZip.fileName, size: formatByteSize(writtenZip.size) } : undefined}
      icon={writtenZip ? <Download aria-hidden="true" /> : <Archive aria-hidden="true" />}
      id={writtenZip ? "playlist-download-zip" : "playlist-create-zip"}
      onClick={writtenZip ? onDownloadZip : onCreateZip}
      progress={progress}
      // The tap that writes the ZIP is too old for iOS's share sheet. This tap downloads it (#1893).
      title={writtenZip ? localizer.message("ui.playlist.zipDownloadHint") : undefined}
    >
      {localizer.message("ui.playlist.zipCreate", { fileName: `${getGameName(plan)}.zip` })}
    </OutputRunAction>
  );
};

/** Renames the discs in the opened folder and saves the playlist there. It can also save the playlist alone. */
const FolderAction = ({
  onRenameDiscs,
  onSaveToFolder,
  progress,
  ready,
  rename,
}: Pick<PlaylistRunActionProps, "onRenameDiscs" | "onSaveToFolder" | "progress" | "ready" | "rename">) => {
  const localizer = useUiLocalizer();
  return (
    <OutputRunAction
      disabled={!ready}
      icon={rename ? <FolderPen aria-hidden="true" /> : <Save aria-hidden="true" />}
      id={rename ? "playlist-rename" : "playlist-save-folder"}
      onClick={rename ? onRenameDiscs : onSaveToFolder}
      progress={progress}
    >
      {localizer.message(rename ? "ui.playlist.renameAndSave" : "ui.playlist.saveToFolder")}
    </OutputRunAction>
  );
};

/** The step's main button. It creates or downloads the ZIP, saves into the folder, or downloads the playlist. */
const PlaylistRunAction = ({ format, plan, ...props }: PlaylistRunActionProps) => {
  if (format === "folder") return <FolderAction {...props} />;
  if (format === "zip") return <ZipAction plan={plan} {...props} />;
  return (
    <OutputRunAction
      disabled={!props.ready}
      download={{ name: plan.file_name, size: formatByteSize(textBytes(plan.text)) }}
      icon={<Download aria-hidden="true" />}
      id="playlist-download-m3u"
      onClick={props.onDownloadPlaylist}
      progress={props.progress}
    >
      {plan.file_name}
    </OutputRunAction>
  );
};

type PlaylistOutputStepProps = {
  /** Null while the discs make no plan yet. The name is then left to type and nothing runs. */
  plan: BrowserPlaylistPlan | null;
  tree: PlaylistTree | null;
  options: PlaylistOptionsProps;
  action: ReactNode;
  name: string;
  nameProblem: GameNameProblem | null;
  canWriteFolders: boolean;
  /** Whether the opened folder can take the playlist and the renamed discs. */
  canSaveInFolder: boolean;
  /** Why the output cannot be made; empty when it can. */
  reason: string;
  /** Whether the plan that failed renamed the discs without compressing them. */
  reasonFromRename: boolean;
  done: string;
  fault: boolean;
  woven: boolean;
  onName: (name: string) => void;
  onFormat: (format: PlaylistFormat) => void;
};

type PlaylistNoticesProps = Pick<
  PlaylistOutputStepProps,
  "done" | "name" | "nameProblem" | "reason" | "reasonFromRename"
>;

/** The step's messages: a bad name, why no output is possible, and what was done. */
const PlaylistNotices = ({ done, name, nameProblem, reason, reasonFromRename }: PlaylistNoticesProps) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {nameProblem ? (
        <Notice level="error">{localizer.message(NAME_PROBLEM_MESSAGES[nameProblem], { name: name.trim() })}</Notice>
      ) : null}
      {reason ? (
        <Notice level="warn">
          {localizer.message(reasonFromRename ? "ui.playlist.cannotRename" : "ui.playlist.cannotZip", { reason })}
        </Notice>
      ) : null}
      {done ? <Notice level="info">{done}</Notice> : null}
    </>
  );
};

/** The Options drawer's content. The .m3u has none, and without a plan there is nothing to choose from. */
const getOptionsDrawer = (plan: BrowserPlaylistPlan | null, options: PlaylistOptionsProps) =>
  options.format === "m3u" || !plan
    ? null
    : { children: <PlaylistOptionFields {...options} />, readouts: <PlaylistOptionReadouts {...options} /> };

/**
 * The Output step: name, format and options, preview, and action.
 * Without a plan, only the name shows, so number-named discs can get one.
 */
const PlaylistOutputStep = ({
  action,
  canSaveInFolder,
  canWriteFolders,
  done,
  fault,
  name,
  nameProblem,
  onFormat,
  onName,
  options,
  plan,
  reason,
  reasonFromRename,
  tree,
  woven,
}: PlaylistOutputStepProps) => {
  const localizer = useUiLocalizer();
  const { format, locked } = options;
  const formatChoices: Array<{ label: string; value: PlaylistFormat }> = [
    { label: ".zip", value: "zip" },
    { label: ".m3u", value: "m3u" },
    ...(canSaveInFolder ? [{ label: localizer.message("ui.playlist.formatFolder"), value: "folder" as const }] : []),
  ];
  return (
    <WorkflowOutputStep
      action={
        tree ? (
          <>
            <PlaylistPreview showTotal={format === "zip" && !options.compress} tree={tree} />
            {action}
          </>
        ) : null
      }
      className="playlist-output"
      compress={getOptionsDrawer(plan, options)}
      disabled={locked}
      fault={fault}
      fileName={name}
      fileNameId="playlist-name"
      fileNameLabel={localizer.message("ui.playlist.gameName")}
      fileNamePlaceholder={getGameName(plan)}
      format={format}
      formatOptions={formatChoices}
      info={<PlaylistFormatInfo canWriteFolders={canWriteFolders} />}
      meta={
        plan ? (
          <span className="rb mono">{localizer.messageCount("ui.playlist.discCount", plan.discs.length)}</span>
        ) : null
      }
      notice={
        <PlaylistNotices
          done={done}
          name={name}
          nameProblem={nameProblem}
          reason={reason}
          reasonFromRename={reasonFromRename}
        />
      }
      num="2"
      onFileNameChange={onName}
      onFormatChange={(value) => onFormat(value as PlaylistFormat)}
      startOver={<StartOverButton disabled={locked} show={woven} />}
      title={localizer.message("ui.apply.outputOptions.output")}
      woven={woven}
    />
  );
};

export { PlaylistOutputStep, PlaylistRunAction };
