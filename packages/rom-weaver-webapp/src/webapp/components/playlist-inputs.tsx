import { FolderOpen, FolderTree } from "lucide-react";
import type { RefObject } from "react";
import type { ParsedIdentifyCandidate } from "../../types/identify.ts";
import { DrawerReadout } from "../../public/react/components/ds/drawer.tsx";
import { PathTreeDrawer } from "../../public/react/components/ds/extraction-tree.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import type { PlaylistTree } from "../playlist-trees.ts";
import { IdentifyDrawer } from "./identify-drawer.tsx";
import { PLAYLIST_DISC_EXTENSIONS } from "../../public/react/page-supported-files.ts";

type PlaylistFile = { path: string; bytes: number };

type PlaylistDisc = PlaylistFile & { number: number };

type DiscCardsProps = {
  discs: readonly PlaylistDisc[];
  /** What Identify found for the disc at `path`. */
  identification: { path: string; candidate: ParsedIdentifyCandidate } | null;
  locked: boolean;
  onRemove: (path: string) => void;
};

/** One card per disc in playlist order. Each card has a button that leaves the disc out. */
const DiscCards = ({ discs, identification, locked, onRemove }: DiscCardsProps) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {discs.map((disc) => (
        <FileCard
          key={disc.path}
          meta={
            <>
              <span className="meta-fmt mono">{localizer.message("ui.playlist.discNumber", { n: disc.number })}</span>
              <span className="fsize mono">{localizer.formatBytes(disc.bytes)}</span>
            </>
          }
          name={<span className="nm mono">{disc.path}</span>}
          onRemove={locked ? undefined : () => onRemove(disc.path)}
          removeLabel={localizer.message("ui.playlist.removeDisc", { name: disc.path })}
        >
          {identification?.path === disc.path ? (
            <IdentifyDrawer
              identification={identification.candidate}
              integrated
              platformTag={identification.candidate.detectedPlatform}
            />
          ) : null}
        </FileCard>
      ))}
    </>
  );
};

type LooseFileCardsProps = { files: readonly PlaylistFile[]; locked: boolean; onRemove: (path: string) => void };

/** One card per added file that makes no playlist. Each can still be taken out. */
const LooseFileCards = ({ files, locked, onRemove }: LooseFileCardsProps) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {files.map((file) => (
        <FileCard
          key={file.path}
          meta={<span className="fsize mono">{localizer.formatBytes(file.bytes)}</span>}
          name={<span className="nm mono">{file.path}</span>}
          onRemove={locked ? undefined : () => onRemove(file.path)}
          removeLabel={localizer.message("ui.playlist.removeDisc", { name: file.path })}
        />
      ))}
    </>
  );
};

type FolderCardProps = {
  folderName: string;
  tree: PlaylistTree;
  /** Whether the browser can write to the folder. */
  canRename: boolean;
  locked: boolean;
  onClose: () => void;
};

/** The opened folder as one card, with a Files drawer of everything in it. */
const FolderCard = ({ canRename, folderName, locked, onClose, tree }: FolderCardProps) => {
  const localizer = useUiLocalizer();
  return (
    <FileCard
      meta={<span className="meta-fmt mono">{localizer.message("ui.playlist.gameFolder")}</span>}
      name={<span className="nm mono">{folderName}</span>}
      onRemove={locked ? undefined : onClose}
      removeLabel={localizer.message("ui.playlist.closeFolder")}
    >
      <PathTreeDrawer
        integrated
        label={localizer.message("ui.file.files")}
        labelIcon={<FolderTree aria-hidden="true" />}
        readouts={
          <>
            <DrawerReadout>{localizer.messageCount("ui.patch.fileCount", tree.fileCount)}</DrawerReadout>
            {tree.totalBytes === undefined ? null : (
              <DrawerReadout>{localizer.formatBytes(tree.totalBytes)}</DrawerReadout>
            )}
            {canRename ? <DrawerReadout>{localizer.message("ui.playlist.canRenameHere")}</DrawerReadout> : null}
          </>
        }
        rows={tree.rows}
      />
    </FileCard>
  );
};

/** Opens the game's folder. The page can then rename its discs and save the playlist into it. */
const OpenFolderButton = ({ locked, onClick }: { locked: boolean; onClick: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="step-head-buttons">
      <button className="btn ghost slim" disabled={locked} id="playlist-open-folder" onClick={onClick} type="button">
        <FolderOpen aria-hidden="true" />
        {localizer.message("ui.playlist.openFolder")}
      </button>
    </div>
  );
};

/** Names the discs of another game that were left out of the playlist. */
const RefusedDiscsNotice = ({ files, onDismiss }: { files: readonly string[]; onDismiss: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <Notice level="warn" onDismiss={onDismiss}>
      {localizer.messageCount("ui.playlist.refusedDiscs", files.length, { files: localizer.formatList([...files]) })}
    </Notice>
  );
};

type PlaylistInputsStepProps = {
  /** Whether any files are on the page; the step is the empty-state hero until then. */
  hasFiles: boolean;
  /** The opened folder's name and tree. */
  folder: { name: string; tree: PlaylistTree } | null;
  canRename: boolean;
  locked: boolean;
  discs: readonly PlaylistDisc[];
  identification: DiscCardsProps["identification"];
  /** Files that make no playlist, shown so they can be taken out. */
  strayFiles: readonly PlaylistFile[];
  /** Whether the discs are still being read. */
  reading: boolean;
  /** The discs of another game the playlist left out. */
  refused: readonly string[];
  folderInputRef: RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
  onOpenFolder: () => void;
  onFolderFiles: (files: FileList) => void;
  onCloseFolder: () => void;
  onRemove: (path: string) => void;
  onDismissRefused: () => void;
};

/** The Inputs step: drop zone, opened folder, disc cards, and refused-disc notice. */
const PlaylistInputsStep = ({
  canRename,
  discs,
  folder,
  folderInputRef,
  hasFiles,
  identification,
  locked,
  onCloseFolder,
  onDismissRefused,
  onFiles,
  onFolderFiles,
  onOpenFolder,
  onRemove,
  reading,
  refused,
  strayFiles,
}: PlaylistInputsStepProps) => {
  const localizer = useUiLocalizer();
  return (
    <>
      <UnifiedDropZone
        addLabel={localizer.message("ui.playlist.addDiscs")}
        afterDropZone={
          hasFiles ? (
            <>
              <div className="cards compress-files">
                {folder ? (
                  <FolderCard
                    canRename={canRename}
                    folderName={folder.name}
                    locked={locked}
                    onClose={onCloseFolder}
                    tree={folder.tree}
                  />
                ) : null}
                <DiscCards discs={discs} identification={identification} locked={locked} onRemove={onRemove} />
                <LooseFileCards files={strayFiles} locked={locked} onRemove={onRemove} />
              </div>
              {reading ? <p role="status">{localizer.message("ui.playlist.readingSheets")}</p> : null}
              {refused.length ? <RefusedDiscsNotice files={refused} onDismiss={onDismissRefused} /> : null}
            </>
          ) : null
        }
        big={!hasFiles}
        disabled={locked}
        guide={WORKFLOW_GUIDES.playlist}
        headerExtra={<OpenFolderButton locked={locked} onClick={onOpenFolder} />}
        heroLabel={localizer.message("ui.playlist.dropDiscs")}
        heroLabelCoarse={localizer.message("ui.playlist.tapDiscs")}
        info={<p>{localizer.message("ui.playlist.dropInfo")}</p>}
        inputId="playlist-input-picker"
        lead={{ description: "ui.hero.playlistDescription", line1: "ui.hero.playlistThesis" }}
        onFiles={onFiles}
        supported={[
          {
            extensions: PLAYLIST_DISC_EXTENSIONS,
            label: localizer.message("ui.playlist.discFiles"),
          },
        ]}
      />
      <input
        aria-hidden="true"
        className="sr-only"
        hidden
        multiple
        onChange={(event) => {
          const list = event.currentTarget.files;
          if (list?.length) onFolderFiles(list);
          event.currentTarget.value = "";
        }}
        ref={(input) => {
          folderInputRef.current = input;
          input?.setAttribute("webkitdirectory", "");
        }}
        tabIndex={-1}
        type="file"
      />
    </>
  );
};

export { PlaylistInputsStep };
export type { PlaylistDisc };
