import { ExternalLink } from "lucide-react";
import { Modal } from "../../public/react/components/ds/modal.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { guardExternalClick } from "./runtime-status.tsx";
import { SUPPORT_OPTIONS } from "./support-options.ts";

/** The ways to support the project, each a plain link that opens the other site in a new tab. */
const SupportDialog = ({
  confirmExternalNavigation,
  onClose,
  open,
}: {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
  onClose: () => void;
  open: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <Modal
      onClose={onClose}
      open={open}
      subtitle={localizer.message("ui.support.dialogSubtitle")}
      title={localizer.message("ui.support.promptLabel")}
      variant="support-modal"
    >
      <ul className="support-options">
        {SUPPORT_OPTIONS.map((option, index) => (
          <li key={option.id}>
            <a
              className={index === 0 ? "support-option is-featured" : "support-option"}
              href={option.href}
              onClick={(event) => guardExternalClick(event, option.href, confirmExternalNavigation)}
              rel="noreferrer"
              target="_blank"
            >
              <span className="support-option-icon">
                <option.icon aria-hidden="true" />
              </span>
              <span className="support-option-text">
                <span className="support-option-label">{localizer.message(option.label)}</span>
                <span className="support-option-note">{localizer.message(option.note)}</span>
              </span>
              <ExternalLink aria-hidden="true" className="support-option-out" />
            </a>
          </li>
        ))}
      </ul>
    </Modal>
  );
};

export { SupportDialog };
