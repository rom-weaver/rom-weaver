import { X } from "lucide-react";
import { useUiLocalizer } from "../settings-context.tsx";

/** The X that closes one of the player's own messages. */
const EmulatorDismissButton = ({ onDismiss }: { onDismiss: () => void }) => {
  const label = useUiLocalizer().message("ui.common.dismiss");
  return (
    <button aria-label={label} className="emulator-pending-discard" onClick={onDismiss} title={label} type="button">
      <X aria-hidden="true" />
    </button>
  );
};

export { EmulatorDismissButton };
