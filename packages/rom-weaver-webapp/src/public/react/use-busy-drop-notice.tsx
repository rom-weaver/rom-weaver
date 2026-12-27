import { useCallback, useEffect, useState } from "react";
import { Notice } from "./components/ds/feedback.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/**
 * A page drop reaches a form even while its own drop zone is disabled. A form that is busy refuses the
 * files and shows this notice, which goes away once the job ends.
 */
const useBusyDropNotice = (busy: boolean) => {
  const localizer = useUiLocalizer();
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!busy) setRefused(false);
  }, [busy]);
  const refuseDrop = useCallback(() => setRefused(true), []);
  const busyDropNotice =
    busy && refused ? (
      <Notice level="warn" onDismiss={() => setRefused(false)}>
        {localizer.message("ui.playlist.waitToAdd")}
      </Notice>
    ) : null;
  return { busyDropNotice, refuseDrop };
};

export { useBusyDropNotice };
