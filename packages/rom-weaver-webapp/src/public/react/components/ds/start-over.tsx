import { RotateCcw } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { ConfirmDialog } from "./modal.tsx";
import { ResultButton } from "./result-actions.tsx";

const StartOverContext = createContext<(() => void) | null>(null);

type StartOverProviderProps = {
  children: ReactNode;
  onStartOver: () => void;
};

const StartOverProvider = ({ children, onStartOver }: StartOverProviderProps) => (
  <StartOverContext.Provider value={onStartOver}>{children}</StartOverContext.Provider>
);

const useStartOver = (): (() => void) | null => useContext(StartOverContext);

type StartOverButtonProps = {
  className?: string;
  disabled?: boolean;
  onStartOver?: () => void;
  show: boolean;
};

/** Offered once a workflow finishes; clears inputs and output after the user confirms. */
const StartOverButton = ({ className, disabled, onStartOver, show }: StartOverButtonProps) => {
  const localizer = useUiLocalizer();
  const contextStartOver = useStartOver();
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!show) setConfirming(false);
  }, [show]);
  const handleStartOver = onStartOver ?? contextStartOver;
  if (!(show && handleStartOver)) return null;
  return (
    <>
      <ResultButton
        className={join("start-over", className)}
        disabled={disabled}
        icon={<RotateCcw aria-hidden="true" />}
        label={{ full: localizer.message("ui.result.clear") }}
        note={{ full: localizer.message("ui.result.clearNote") }}
        onClick={() => setConfirming(true)}
      />
      <ConfirmDialog
        body={localizer.message("ui.workflow.startOverBody")}
        cancelLabel={localizer.message("ui.common.cancel")}
        confirmLabel={localizer.message("ui.workflow.startOver")}
        danger
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          handleStartOver();
        }}
        open={confirming}
        title={localizer.message("ui.workflow.startOverTitle")}
      />
    </>
  );
};

export { StartOverButton, StartOverProvider };
