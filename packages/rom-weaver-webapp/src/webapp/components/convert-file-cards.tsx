import { getDiscOrigin } from "../../lib/disc/disc-model.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { DiscCard, NoCueCard } from "../../public/react/components/ds/disc-card.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { StageStatus, stageBarValue } from "../../public/react/components/ds/staging-meta.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { canTestOriginal, testOriginal } from "../../public/react/test-original.ts";
import { isOpenableCompressInput } from "../compress-service.ts";
import { ROM_WEAVER_CONTAINER_FORMATS } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import type { PendingArchive } from "./compress-archive-inputs.tsx";
import type { useConvertDisc } from "./convert-disc.ts";

/** `sourceName` is the archive a file came from. `packed` marks an archive to keep as it is. */
type StagedFile = { file: File; id: number; packed?: boolean; sourceName?: string };

/** Containers that hold one image, so there is nothing inside to choose from. */
const SINGLE_IMAGE_FORMATS: ReadonlySet<string> = new Set([
  "chd",
  "cso",
  "ecm",
  "gc-ciso",
  "gcz",
  "nfs",
  "pbp",
  "rvz",
  "tgc",
  "wbfs",
  "wia",
  "z3ds",
  "zso",
]);
const SINGLE_IMAGE_EXTENSIONS = ROM_WEAVER_CONTAINER_FORMATS.filter((format) =>
  SINGLE_IMAGE_FORMATS.has(format.name),
).flatMap((format) => [...format.extensions]);

/** A whole archive, which can also open to choose the files inside. */
const canChooseInside = ({ file, packed }: StagedFile): boolean =>
  !packed &&
  isOpenableCompressInput(file) &&
  !SINGLE_IMAGE_EXTENSIONS.some((extension) => file.name.toLowerCase().endsWith(extension));

const StagedFileCard = ({
  disabled,
  entry,
  onChooseInside,
  onRemove,
}: {
  disabled: boolean;
  entry: StagedFile;
  onChooseInside: (entry: StagedFile) => void;
  onRemove: (files: File[]) => void;
}) => {
  const localizer = useUiLocalizer();
  const { file } = entry;
  return (
    <FileCard
      menu={
        !disabled && canChooseInside(entry) ? (
          <button className="btn slim ghost" onClick={() => onChooseInside(entry)} type="button">
            {localizer.message("ui.convert.chooseInside")}
          </button>
        ) : undefined
      }
      meta={<span className="fsize mono">{formatByteSize(file.size)}</span>}
      name={<span className="nm mono">{file.name}</span>}
      {...(canTestOriginal(undefined, file.name)
        ? { onTest: () => void testOriginal(file), testLabel: localizer.message("ui.apply.testOriginal") }
        : {})}
      onRemove={disabled ? undefined : () => onRemove([file])}
      removeLabel={localizer.message("ui.compress.removeFile", { name: file.name })}
    />
  );
};

const PendingArchiveCard = ({ archive, onCancel }: { archive: PendingArchive; onCancel: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <FileCard
      className="pending-card"
      meta={
        <>
          <span className="fsize mono">{formatByteSize(archive.size)}</span>
          <StageStatus
            id={`compress-open-${archive.id}`}
            label={localizer.message(archive.phase === "reading" ? "ui.compress.reading" : "ui.compress.opening")}
            percent={archive.percent}
          />
        </>
      }
      name={<span className="nm mono">{archive.name}</span>}
      onRemove={onCancel}
      removeLabel={localizer.message("ui.compress.removeFile", { name: archive.name })}
      stageBar={stageBarValue(true, archive.percent)}
    />
  );
};

/** A card per disc, one per file no disc card shows, then the archives that are still opening. */
const ConvertFileCards = ({
  disabled,
  disc,
  onCancelOpening,
  onChooseInside,
  onRemove,
  pendingArchives,
  stagedFiles,
}: {
  disabled: boolean;
  disc: ReturnType<typeof useConvertDisc>;
  onCancelOpening: (id: number) => void;
  onChooseInside: (entry: StagedFile) => void;
  onRemove: (files: File[]) => void;
  pendingArchives: PendingArchive[];
  stagedFiles: StagedFile[];
}) => {
  const { binWithoutCue, container, discs } = disc;
  const isShownOnDiscCard = (file: File) =>
    container
      ? file === container.file || container.companions.includes(file)
      : discs.some((entry) => entry.sheet === file || entry.files.includes(file));
  const isOpening = ({ id }: StagedFile) => pendingArchives.some((archive) => archive.replaces === id);
  return (
    <div className="cards compress-files">
      {discs.map((entry) => (
        <DiscCard
          disc={entry}
          key={entry.sheet.name}
          onRemove={disabled ? undefined : () => onRemove(container ? [container.file] : [entry.sheet, ...entry.files])}
          origin={container ? getDiscOrigin(container.file.name) : undefined}
        />
      ))}
      {binWithoutCue ? (
        <NoCueCard file={binWithoutCue} />
      ) : (
        stagedFiles
          .filter((entry) => !(isShownOnDiscCard(entry.file) || isOpening(entry)))
          .map((entry) => (
            <StagedFileCard
              disabled={disabled}
              entry={entry}
              key={entry.id}
              onChooseInside={onChooseInside}
              onRemove={onRemove}
            />
          ))
      )}
      {pendingArchives.map((archive) => (
        <PendingArchiveCard archive={archive} key={archive.id} onCancel={() => onCancelOpening(archive.id)} />
      ))}
    </div>
  );
};

export { ConvertFileCards, type StagedFile };
