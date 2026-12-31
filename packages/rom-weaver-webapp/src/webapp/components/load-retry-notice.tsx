import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type LoadRetryNoticeProps = {
  /** Names what is missing when nothing around the notice does. */
  message?: string;
  onReload: () => void;
  onRetry: () => void;
};

/**
 * Stands where a part of the page failed to load. Some browsers remember a
 * failed import until the page reloads, so Reload stays beside Retry.
 */
const LoadRetryNotice = ({ message, onReload, onRetry }: LoadRetryNoticeProps) => {
  const localizer = useUiLocalizer();
  return (
    <Notice copyDetails level="error">
      {message ? <b>{message} </b> : null}
      {localizer.message("ui.loadFailed.retryCopy")}
      <br />
      <button className="btn slim ghost" onClick={onRetry} type="button">
        {localizer.message("ui.common.retry")}
      </button>{" "}
      <button className="btn slim ghost" onClick={onReload} type="button">
        {localizer.message("ui.update.reload")}
      </button>
    </Notice>
  );
};

export { LoadRetryNotice };
