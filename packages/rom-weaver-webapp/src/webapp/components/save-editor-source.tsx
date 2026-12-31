import { Save } from "lucide-react";
import type { SaveCandidate, SaveDocument, SaveRecognition } from "../../lib/runtime/save-editor-result.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { join } from "../../public/react/components/ds/cx.ts";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { EmulatorSaveRecord } from "../../storage/browser/emulator-saves.ts";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { BackToResultsButton, RequestedProfileNotice } from "./save-editor-parts.tsx";
import { platformLabel } from "./save-platform.ts";

const INTEGRITY_STATE: Record<string, { state: "ok" | "warn" | "bad"; labelId: MessageId }> = {
  invalid: { labelId: "ui.saves.editor.integrity.invalid", state: "bad" },
  partially_recoverable: { labelId: "ui.saves.editor.integrity.partial", state: "bad" },
  unsupported: { labelId: "ui.runtime.headerUnsupported", state: "bad" },
  valid: { labelId: "ui.saves.editor.integrity.valid", state: "ok" },
  valid_with_warnings: { labelId: "ui.saves.editor.integrity.warnings", state: "warn" },
};

// A directory-selected save is named "<game id>@<directory>"; the profile list uses the bare game id.
const gameIdOf = (identityId?: string): string | undefined => identityId?.split("@", 1)[0];

// These cards list one candidate per save on them, so several candidates are saves on one card.
const MEMORY_CARD_CONTAINERS = new Set(["dreamcast_vmu", "ps2_memory_card"]);

// A directory-selected save is "<game id>@<directory>", which only a memory card produces.
const isMemoryCardChoice = (candidates: SaveCandidate[], containerKind?: string): boolean =>
  (containerKind !== undefined && MEMORY_CARD_CONTAINERS.has(containerKind)) ||
  candidates.every((candidate) => candidate.identity.id.includes("@"));

const candidateHintId = (candidates: SaveCandidate[], containerKind?: string): MessageId => {
  if (!isMemoryCardChoice(candidates, containerKind)) return "ui.saves.editor.chooseFormatHint";
  const games = new Set(candidates.map((candidate) => gameIdOf(candidate.identity.id)));
  return games.size === 1 ? "ui.saves.editor.chooseSlotHint" : "ui.saves.editor.chooseCardHint";
};

const candidateHint = (candidates: SaveCandidate[], containerKind: string | undefined, localizer: Localizer): string =>
  localizer.messageCount(candidateHintId(candidates, containerKind), candidates.length);

/** What the engine reported about the file around the save. */
type SaveContainer = { kind?: string; name?: string; potentialFormat?: string };

const SaveIdentity = ({ document }: { document: SaveDocument }) => {
  const localizer = useUiLocalizer();
  return (
    <p aria-live="polite" className="save-editor-identity">
      <strong>{document.identity.name}</strong>
      <span>{platformLabel(document.platform)}</span>
      {document.counter ? (
        <span className="mono">
          {localizer.message("ui.saves.editor.slotIndex", {
            index: document.counter,
            slot: document.active_slot,
          })}
        </span>
      ) : (
        <span className="mono">
          {localizer.messageCount("ui.saves.editor.checkedCopies", document.sections.length)}
        </span>
      )}
    </p>
  );
};

/** The saves or formats an ambiguous file could be, one button each. */
const SaveCandidateChoices = ({
  busy,
  candidates,
  containerKind,
  onChoose,
}: {
  busy: boolean;
  candidates: SaveCandidate[];
  containerKind: string | undefined;
  onChoose: (gameId: string) => void;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div aria-live="polite" className="save-editor-candidates">
      <p className="save-editor-candidates-lead">
        <strong>{localizer.message("ui.saves.editor.chooseFormat")}</strong>
        <span>{candidateHint(candidates, containerKind, localizer)}</span>
      </p>
      <div className="save-editor-candidate-list">
        {candidates.map((candidate) => (
          <button
            className="btn slim ghost save-editor-candidate"
            disabled={busy}
            key={candidate.identity.id}
            onClick={() => onChoose(candidate.identity.id)}
            type="button"
          >
            <span>{candidate.identity.name}</span>
            <span className="mono">{platformLabel(candidate.platform)}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

const UnsupportedSaveNotice = ({ container, saveSize }: { container: SaveContainer; saveSize: number | undefined }) => {
  const localizer = useUiLocalizer();
  return (
    <Notice level="warn">
      {localizer.message("ui.saves.editor.unidentified")}{" "}
      {localizer.message(container.name ? "ui.saves.editor.rawSaveSize" : "ui.saves.editor.saveSize")}:{" "}
      {formatByteSize(saveSize, "binary")}
      {container.name ? ` · ${localizer.message("ui.saves.editor.container", { name: container.name })}` : ""}
      {container.potentialFormat
        ? ` · ${localizer.message("ui.saves.editor.potentialFormat", { name: container.potentialFormat })}`
        : ""}
      . {localizer.message("ui.saves.editor.chooseProfileToOpen")}
    </Notice>
  );
};

/** Opens the save as a chosen game. `profiles` is null until they are asked for. */
const SaveProfilePicker = ({
  busy,
  onLoad,
  onOpen,
  onSelect,
  profiles,
  selected,
}: {
  busy: boolean;
  onLoad: () => void;
  onOpen: () => void;
  onSelect: (id: string) => void;
  profiles: SaveGameDefinition[] | null;
  selected: string;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="drop-tray-row">
      <span className="drop-tray-label">{localizer.message("ui.saves.editor.gameProfile")}</span>
      <div className="drop-tray-control">
        {profiles?.length ? (
          <>
            <select
              aria-label={localizer.message("ui.saves.editor.gameProfile")}
              className="select"
              disabled={busy}
              onChange={(event) => onSelect(event.currentTarget.value)}
              value={selected}
            >
              <option value="">{localizer.message("ui.saves.editor.chooseProfile")}</option>
              {profiles.map((profile) => (
                <option key={profile.identity.id} value={profile.identity.id}>
                  {profile.identity.name}
                </option>
              ))}
            </select>
            <button className="btn ghost" disabled={busy || !selected} onClick={onOpen} type="button">
              {localizer.message("ui.saves.editor.openProfile")}
            </button>
          </>
        ) : null}
        {profiles?.length === 0 ? (
          <span className="drop-tray-note">{localizer.message("ui.saves.editor.noProfiles")}</span>
        ) : null}
        {profiles === null ? (
          <button className="btn ghost" disabled={busy} onClick={onLoad} type="button">
            {localizer.message("ui.saves.editor.chooseGameProfile")}
          </button>
        ) : null}
      </div>
    </div>
  );
};

const SaveFileMeta = ({
  containerName,
  document,
  fromEmulator,
  size,
}: {
  containerName: string | undefined;
  document: SaveDocument | null;
  fromEmulator: boolean;
  size: number;
}) => {
  const localizer = useUiLocalizer();
  const integrity = document ? INTEGRITY_STATE[document.integrity.state] : undefined;
  return (
    <>
      <span className="fsize mono">{formatByteSize(size)}</span>
      {document ? <span className="meta-fmt mono">{document.save_format_name}</span> : null}
      {containerName ? <span className="meta-fmt mono">{containerName}</span> : null}
      {integrity ? (
        <span className={join("save-editor-pill", integrity.state)}>{localizer.message(integrity.labelId)}</span>
      ) : null}
      {fromEmulator ? <span className="meta-fmt mono">{localizer.message("ui.saves.editor.emulatorSram")}</span> : null}
    </>
  );
};

/** The opened save: what it is, how healthy it is, and which game reads it. */
const SaveSourceCard = ({
  busy,
  container,
  document,
  fromEmulator,
  kind,
  onBackToResults,
  onChooseCandidate,
  onLoadProfiles,
  onOpenProfile,
  onRemove,
  onSelectProfile,
  openedFromBrowse,
  profiles,
  recognition,
  saveSize,
  selectedProfile,
  source,
}: {
  busy: boolean;
  container: SaveContainer;
  document: SaveDocument | null;
  fromEmulator: boolean;
  kind: "recognized" | "ambiguous" | "unsupported" | "unknown";
  onBackToResults: () => void;
  onChooseCandidate: (gameId: string) => void;
  onLoadProfiles: () => void;
  onOpenProfile: () => void;
  onRemove: () => void;
  onSelectProfile: (id: string) => void;
  /** Whether the save was created from Find & browse. */
  openedFromBrowse: boolean;
  profiles: SaveGameDefinition[] | null;
  recognition: SaveRecognition | undefined;
  saveSize: number | undefined;
  selectedProfile: string;
  source: File;
}) => {
  const localizer = useUiLocalizer();
  const integrity = document ? INTEGRITY_STATE[document.integrity.state] : undefined;
  return (
    <div className="cards save-editor-file">
      {openedFromBrowse ? <BackToResultsButton onClick={onBackToResults} /> : null}
      <FileCard
        meta={
          <SaveFileMeta
            containerName={container.name}
            document={document}
            fromEmulator={fromEmulator}
            size={source.size}
          />
        }
        name={<span className="nm mono">{source.name}</span>}
        onRemove={onRemove}
        removeLabel={localizer.message("ui.saves.editor.removeSave")}
        state={integrity?.state}
      >
        {document ? <SaveIdentity document={document} /> : null}
        {document?.warnings.map((warning) => (
          <Notice key={warning} level="warn">
            {warning}
          </Notice>
        ))}
        {kind === "ambiguous" ? (
          <SaveCandidateChoices
            busy={busy}
            candidates={recognition?.candidates ?? []}
            containerKind={container.kind}
            onChoose={onChooseCandidate}
          />
        ) : null}
        {kind === "unsupported" ? <UnsupportedSaveNotice container={container} saveSize={saveSize} /> : null}
        <SaveProfilePicker
          busy={busy}
          onLoad={onLoadProfiles}
          onOpen={onOpenProfile}
          onSelect={onSelectProfile}
          profiles={profiles}
          selected={selectedProfile}
        />
      </FileCard>
    </div>
  );
};

/** The saves that Test keeps, one button each. */
const EmulatorSaveList = ({
  busy,
  onChoose,
  saves,
}: {
  busy: boolean;
  onChoose: (record: EmulatorSaveRecord) => void;
  saves: EmulatorSaveRecord[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="drop-tray-row save-editor-stash">
      <span className="drop-tray-label" id="save-editor-emulator-title">
        <Save aria-hidden="true" /> {localizer.message("ui.saves.emulator.title")}
      </span>
      {saves.length ? (
        <fieldset aria-labelledby="save-editor-emulator-title" className="drop-tray-control save-editor-records">
          {saves.map((record) => (
            <button
              className="save-editor-record"
              disabled={busy}
              key={record.gameId}
              onClick={() => onChoose(record)}
              type="button"
            >
              <span>{record.label}</span>
              <span className="mono">{formatByteSize(record.sram?.byteLength)}</span>
            </button>
          ))}
        </fieldset>
      ) : (
        <div className="drop-tray-control">
          <p className="drop-tray-note">{localizer.message("ui.saves.editor.noEmulatorSaves")}</p>
        </div>
      )}
    </div>
  );
};

/** What step 1 offers besides the drop zone: the saves that Test keeps. */
const SaveSourcePicker = ({
  busy,
  error,
  errorIsFailure,
  onChooseSave,
  onDismissProfile,
  requestedName,
  saves,
}: {
  busy: boolean;
  error: string;
  errorIsFailure: boolean;
  onChooseSave: (record: EmulatorSaveRecord) => void;
  onDismissProfile: () => void;
  /** The game that Find & browse asked the next dropped save to open with. */
  requestedName: string | undefined;
  saves: EmulatorSaveRecord[];
}) => (
  <>
    <RequestedProfileNotice gameName={requestedName} onDismiss={onDismissProfile} />
    <div className="drop-tray save-editor-sources">
      <EmulatorSaveList busy={busy} onChoose={onChooseSave} saves={saves} />
    </div>
    {error ? (
      <Notice copyDetails={errorIsFailure} level="error">
        {error}
      </Notice>
    ) : null}
  </>
);

export { gameIdOf, SaveSourceCard, SaveSourcePicker };
