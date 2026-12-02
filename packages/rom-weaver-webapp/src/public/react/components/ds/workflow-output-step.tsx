import type { ReactNode } from "react";
import { type DownloadMeta, FileProgress, type FileProgressProps, RunButton } from "./feedback.tsx";
import { StepSection } from "./layout.tsx";
import { OutputCard, type OutputCardProps } from "./output-card.tsx";

type WorkflowOutputStepProps = OutputCardProps & {
  collapse?: {
    collapsed: boolean;
    label: string;
    onToggle: () => void;
  };
  fault?: boolean;
  /** Right-aligned header control, such as a mode toggle. */
  headerExtra?: ReactNode;
  id?: string;
  info?: ReactNode;
  meta?: ReactNode;
  notice?: ReactNode;
  num: string;
  /** A secondary job that follows the primary output action in this step. */
  secondary?: ReactNode;
  title: ReactNode;
  woven?: boolean;
};

type OutputRunActionProps = {
  children: ReactNode;
  disabled?: boolean;
  download?: DownloadMeta;
  icon?: ReactNode;
  id?: string;
  onClick?: () => void;
  progress?: FileProgressProps | null;
  title?: string;
};

const WorkflowOutputStep = ({
  fault,
  collapse,
  headerExtra,
  id,
  info,
  meta,
  notice,
  num,
  secondary,
  title,
  woven,
  ...output
}: WorkflowOutputStepProps) => (
  <StepSection
    collapse={collapse}
    fault={fault}
    headerExtra={headerExtra}
    id={id}
    info={info}
    meta={meta}
    num={num}
    title={title}
    woven={woven}
  >
    <OutputCard {...output} />
    {notice}
    {secondary}
  </StepSection>
);

const OutputRunAction = ({
  children,
  disabled,
  download,
  icon,
  id,
  onClick,
  progress,
  title,
}: OutputRunActionProps) => (
  <>
    {progress ? <FileProgress {...progress} run /> : null}
    {progress ? null : (
      <RunButton disabled={disabled} download={download} icon={icon} id={id} onClick={onClick} title={title}>
        {children}
      </RunButton>
    )}
  </>
);

export { OutputRunAction, WorkflowOutputStep };
