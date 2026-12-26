import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { BannerDismissButton, Reveal, useReturnFocus } from "../components/shell.tsx";
import type { UrlSessionBootState } from "./use-url-session-boot.ts";

function formatMebibytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/**
 * Status banner for URL-driven sessions (`?weave=` / `?rom=&patch=`):
 * download progress while sources stream in, and a retryable error when a
 * host refuses (CORS) or a download fails. It also says so when the visitor's
 * own ROM was kept instead of the link's.
 */
const UrlSessionBanner = ({
  state,
  onDismiss,
  onRetry,
}: {
  state: UrlSessionBootState;
  onDismiss?: () => void;
  onRetry: () => void;
}) => {
  const localizer = useUiLocalizer();
  const { ref, returnFocus } = useReturnFocus();
  const open = state.phase === "fetching" || state.phase === "error" || !!state.romLeftOut;
  // The status region stays mounted for the Reveal animation, so an idle banner renders nothing for screen readers to announce.
  const progressText =
    state.totalBytes === null
      ? formatMebibytes(state.loadedBytes)
      : `${formatMebibytes(state.loadedBytes)} / ${formatMebibytes(state.totalBytes)}`;
  return (
    <Reveal open={open}>
      <div className="updates" data-testid="rom-weaver-url-session-banner" ref={ref} role="status">
        {state.phase === "error" ? (
          <>
            <span className="updates-text">
              <b>{localizer.message("ui.urlSession.error")}</b> <span className="mono">{state.errorDetail}</span>
              {state.errorKind === "blocked" ? <> {localizer.message("ui.urlSession.corsHint")}</> : null}
            </span>
            <button className="btn slim primary" onClick={onRetry} type="button">
              {localizer.message("ui.common.retry")}
            </button>
          </>
        ) : state.phase === "fetching" ? (
          <>
            <span aria-hidden="true" className="updates-pulse" />
            <span className="updates-text">
              <b>{localizer.message("ui.urlSession.loading")}</b>{" "}
              <span className="mono">
                {state.weaveName ? `${state.weaveName} - ` : ""}
                {progressText}
              </span>
            </span>
          </>
        ) : state.romLeftOut ? (
          <>
            <span className="updates-text">
              <b>{localizer.message("ui.urlSession.romKept")}</b> {localizer.message("ui.urlSession.romKeptDetail")}
            </span>
            <BannerDismissButton
              label={localizer.message("ui.common.dismiss")}
              onDismiss={() => {
                returnFocus();
                onDismiss?.();
              }}
            />
          </>
        ) : null}
      </div>
    </Reveal>
  );
};

export { UrlSessionBanner };
