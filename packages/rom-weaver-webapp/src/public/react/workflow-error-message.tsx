import { STORAGE_FULL_MESSAGE_REGEX } from "../../lib/errors.ts";
import { getDisplayedErrorCode } from "../../presentation/errors.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { resolveAssetUrl } from "./asset-url.ts";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "./settings-context.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";
import { guideLink } from "./workflow-guides.ts";

/** Recovery steps for errors readers paste into Find, in the browser app guide. */
const FIX_GUIDE_SECTIONS = {
  archive: "docs/browser-settings#this-archive-is-damaged-or-unsupported",
  memory: "docs/browser-settings#there-wasnt-enough-memory-to-finish-this",
  storage: "docs/browser-settings#browser-storage-is-full",
} as const;

const RecoveryGuideLink = ({ label, path }: { label: MessageId; path: string }) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const { hrefLang, text } = guideLink(path, localizer.message(label), localizer);
  return (
    <a href={resolveAssetUrl(assetBaseUrl, path)} hrefLang={hrefLang} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
};

const FixGuideLink = ({ section }: { section: keyof typeof FIX_GUIDE_SECTIONS }) => (
  <RecoveryGuideLink label="ui.errorRecovery.fixGuide" path={FIX_GUIDE_SECTIONS[section]} />
);

const getRecoveryAdvice = (code: string | undefined) => {
  switch (code) {
    case "OUT_OF_MEMORY":
      return "memory";
    case "ARCHIVE_DEPTH_EXCEEDED":
      return "archiveDepth";
    case "SELECTION_NOT_FOUND":
    case "NO_SELECTABLE_CANDIDATE":
      return "selection";
    default:
      return null;
  }
};

/**
 * Display coded workflow errors with recovery guidance. The workflow code comes from `code`, else from the
 * `CODE: ` prefix `formatCodedErrorForDisplay` writes; engine failures carry theirs from the Rust error code.
 * A message without either falls back to its text for storage-full recovery only.
 */
const WorkflowErrorMessage = ({
  code: codeProp,
  message,
  onRetry,
}: {
  code?: string;
  message: string;
  onRetry?: () => void;
}) => {
  const localizer = useUiLocalizer();
  const code = getDisplayedErrorCode(message, codeProp);
  const memory = code === "OUT_OF_MEMORY";
  const storageFull = code ? code === "STORAGE_FULL" : STORAGE_FULL_MESSAGE_REGEX.test(message);
  if (code === "ARCHIVE_READ_FAILED") {
    return (
      <>
        {localizer.message("ui.errorRecovery.archiveRead")} <FixGuideLink section="archive" />
        <details>
          <summary>{localizer.message("ui.errorRecovery.details")}</summary>
          {message}
        </details>
      </>
    );
  }
  const recovery = getRecoveryAdvice(code);
  return (
    <>
      {message}
      <StorageFullRecovery code={code} message={message} onRetry={onRetry} />
      {storageFull ? (
        <>
          <br />
          <FixGuideLink section="storage" />
        </>
      ) : null}
      {recovery ? (
        <>
          <br />
          {localizer.message(`ui.errorRecovery.${recovery}`)}{" "}
          <RecoveryGuideLink
            label={memory ? "ui.errorRecovery.cliGuide" : "ui.errorRecovery.archiveGuide"}
            path={memory ? "docs/cli-get-started" : "docs/extract-files-browser"}
          />
          {memory ? (
            <>
              {" "}
              <FixGuideLink section="memory" />
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
};

export { WorkflowErrorMessage };
