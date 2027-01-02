import { Download } from "lucide-react";
import { useState } from "react";
import {
  buildLplPlaylist,
  type LplFile,
  type LplPlaylistPlan,
  lplDbName,
  lplDevicePath,
} from "../../lib/retroarch/lpl-playlist.ts";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import { SecondaryOutputJob } from "../../public/react/apply-output-fields.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { OutputField } from "../../public/react/components/ds/output-card.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { ParsedIdentifyResult } from "../../types/identify.ts";

/** A staged file and what Identify made of it. `result` is null while it runs or when it failed. */
type IdentifiedFile = { busy: boolean; file: File; result: ParsedIdentifyResult | null };

// RetroArch's own names, shown as examples; they are file names, not prose to translate.
const DB_NAME_EXAMPLE = "Nintendo - Super Nintendo Entertainment System";
const PATH_PREFIX_EXAMPLE = "/storage/roms/snes";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const lplFile = ({ file, result }: IdentifiedFile, pathPrefix: string): LplFile => ({
  input: file.name,
  path: lplDevicePath(pathPrefix, file.name),
  roms: (result?.candidates ?? []).map((candidate) => ({
    crc32: candidate.checksums.crc32 ?? null,
    titles: candidate.matches.map((match) => match.name),
  })),
});

/** A file still being identified, or one whose databases could not load, has no answer yet. */
const isAwaitingIdentify = ({ busy, result }: IdentifiedFile) => busy || result?.status === "unavailable";

/** The files Identify could not name, whether the plan refused them or lists them by file name. */
const unidentifiedFiles = (plan: LplPlaylistPlan | null): string[] => {
  if (plan?.status === "unidentified") return plan.files;
  if (plan?.status === "ready") return plan.unidentified;
  return [];
};

const TextField = ({
  id,
  label,
  mono,
  onChange,
  placeholder,
  value,
}: {
  id: string;
  label: string;
  mono: boolean;
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
}) => (
  <OutputField label={label}>
    <input
      aria-label={label}
      className={mono ? "input mono" : "input"}
      id={id}
      onChange={(event) => onChange(event.currentTarget.value)}
      placeholder={placeholder}
      value={value}
    />
  </OutputField>
);

const UnidentifiedNotice = ({
  allowed,
  files,
  onAllowedChange,
}: {
  allowed: boolean;
  files: readonly string[];
  onAllowedChange: (allowed: boolean) => void;
}) => {
  const localizer = useUiLocalizer();
  if (files.length === 0) return null;
  return (
    <Notice level="warn">
      <p>{localizer.messageCount("ui.lpl.unidentified", files.length)}</p>
      <ul className="info-list">
        {files.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <label className="checkrow warn">
        <input
          checked={allowed}
          id="rom-weaver-lpl-allow-unidentified"
          onChange={(event) => onAllowedChange(event.currentTarget.checked)}
          type="checkbox"
        />
        <span>{localizer.messageCount("ui.lpl.allowUnidentified", files.length)}</span>
      </label>
    </Notice>
  );
};

/** The playlist the job's settings give. It is null until both fields are valid and every file has an answer. */
const planLplPlaylist = ({
  allowUnidentified,
  dbName,
  files,
  pathPrefix,
}: {
  allowUnidentified: boolean;
  dbName: string | null;
  files: readonly IdentifiedFile[];
  pathPrefix: string;
}): LplPlaylistPlan | null => {
  if (dbName === null || pathPrefix.trim() === "" || files.some(isAwaitingIdentify)) return null;
  return buildLplPlaylist({ allowUnidentified, dbName, files: files.map((file) => lplFile(file, pathPrefix)) });
};

/** The playlist file ready to download, or null while the plan cannot be written. */
const downloadablePlaylist = (plan: LplPlaylistPlan | null, dbName: string | null) =>
  plan?.status === "ready" && dbName ? { fileName: dbName, text: plan.text } : null;

const LplDownload = ({ playlist }: { playlist: { fileName: string; text: string } | null }) => {
  const localizer = useUiLocalizer();
  const [downloadError, setDownloadError] = useState("");

  // The download runs in the tap itself: an iOS share sheet needs the tap's user activation.
  const download = () => {
    if (!playlist) return;
    setDownloadError("");
    const blob = new Blob([playlist.text], { type: "application/json" });
    void triggerBrowserDownload(blob, playlist.fileName, { interactive: true }).catch((error: unknown) =>
      setDownloadError(errorMessage(error)),
    );
  };

  return (
    <>
      {downloadError ? (
        <Notice copyDetails level="error">
          {downloadError}
        </Notice>
      ) : null}
      <button
        className="btn primary slim weave-share"
        disabled={!playlist}
        id="rom-weaver-lpl-download"
        onClick={download}
        type="button"
      >
        <Download aria-hidden="true" />
        {playlist
          ? localizer.message("ui.lpl.downloadFile", { fileName: playlist.fileName })
          : localizer.message("ui.lpl.download")}
      </button>
    </>
  );
};

/** The Identify page's job that writes the identified files into a RetroArch `.lpl` playlist. */
export const IdentifyLplJob = ({ files }: { files: readonly IdentifiedFile[] }) => {
  const localizer = useUiLocalizer();
  const [dbNameInput, setDbNameInput] = useState("");
  const [pathPrefix, setPathPrefix] = useState("");
  const [allowUnidentified, setAllowUnidentified] = useState(false);
  const dbName = lplDbName(dbNameInput);
  const plan = planLplPlaylist({ allowUnidentified, dbName, files, pathPrefix });

  return (
    <SecondaryOutputJob
      id="rom-weaver-lpl-job"
      label={{ full: localizer.message("ui.result.playlist") }}
      title={localizer.message("ui.lpl.title")}
    >
      <p>{localizer.message("ui.lpl.description")}</p>
      <div className="weave-job-fields">
        <TextField
          id="rom-weaver-lpl-db-name"
          label={localizer.message("ui.lpl.dbName")}
          mono={false}
          onChange={setDbNameInput}
          placeholder={DB_NAME_EXAMPLE}
          value={dbNameInput}
        />
        <TextField
          id="rom-weaver-lpl-path-prefix"
          label={localizer.message("ui.lpl.pathPrefix")}
          mono
          onChange={setPathPrefix}
          placeholder={PATH_PREFIX_EXAMPLE}
          value={pathPrefix}
        />
      </div>
      {dbNameInput.trim() && !dbName ? <Notice level="error">{localizer.message("ui.lpl.badDbName")}</Notice> : null}
      {plan?.status === "duplicate" ? (
        <Notice level="error">{localizer.message("ui.lpl.duplicate", { path: plan.path })}</Notice>
      ) : null}
      <UnidentifiedNotice
        allowed={allowUnidentified}
        files={unidentifiedFiles(plan)}
        onAllowedChange={setAllowUnidentified}
      />
      <LplDownload playlist={downloadablePlaylist(plan, dbName)} />
    </SecondaryOutputJob>
  );
};
