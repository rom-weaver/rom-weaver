import { RotateCcw } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";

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

/** Offered once a workflow finishes so the user can clear inputs and output and start fresh. */
const StartOverButton = ({ className, disabled, onStartOver, show }: StartOverButtonProps) => {
  const localizer = useUiLocalizer();
  const contextStartOver = useStartOver();
  const handleStartOver = onStartOver ?? contextStartOver;
  if (!(show && handleStartOver)) return null;
  return (
    <button className={join("btn start-over", className)} disabled={disabled} onClick={handleStartOver} type="button">
      <RotateCcw aria-hidden="true" size={16} />
      {localizer.message("ui.workflow.startOver")}
    </button>
  );
};

export { StartOverButton, StartOverProvider };
