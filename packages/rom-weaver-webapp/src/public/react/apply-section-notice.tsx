import { WorkflowErrorMessage } from "./workflow-error-message.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import type { NoticeState } from "./patcher-ui-state.ts";

export const SectionNotice = ({
  id,
  onDismiss,
  onRetry,
  state,
}: {
  id?: string;
  onDismiss?: () => void;
  onRetry?: () => void;
  state: NoticeState;
}) => {
  if (!state.visible) return null;
  return (
    <Notice
      copyDetails
      id={id}
      level={state.level === "warning" ? "warn" : "error"}
      onDismiss={state.dismissible ? onDismiss : undefined}
    >
      <WorkflowErrorMessage message={state.message} onRetry={onRetry} />
    </Notice>
  );
};
