import type { ReactNode } from "react";
import { useTimedDismiss } from "../use-timed-dismiss.ts";
import { Notice } from "./ds/feedback.tsx";

/** A row over the picture. It closes by itself, as if the visitor had dismissed it. */
const EmulatorPlayerNotice = ({
  children,
  id,
  onDismiss,
  subject,
}: {
  children: ReactNode;
  id: string;
  onDismiss: () => void;
  /** What the row is about. A new subject gets the full time again. Undefined keeps the row open. */
  subject: string | undefined;
}) => {
  const noticeRef = useTimedDismiss<HTMLDivElement>(onDismiss, subject);
  return (
    <Notice className="emulator-save-offer" id={id} level="info" onDismiss={onDismiss} ref={noticeRef}>
      {children}
    </Notice>
  );
};

export { EmulatorPlayerNotice };
