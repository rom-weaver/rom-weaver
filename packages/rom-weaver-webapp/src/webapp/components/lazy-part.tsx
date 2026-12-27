import { Component, type ComponentType, type ErrorInfo, lazy, type ReactNode, Suspense } from "react";
import { createLogger } from "../../lib/logging.ts";
import { Modal } from "../../public/react/components/ds/modal.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { LoadRetryNotice } from "./load-retry-notice.tsx";

const logger = createLogger("lazy-part");

type LazySource<Props> = {
  /** Replaced after a failure, because `lazy` keeps a rejected import for good. */
  current: ComponentType<Props>;
  load: () => Promise<{ default: ComponentType<Props> }>;
};

const createLazySource = <Props,>(load: LazySource<Props>["load"]): LazySource<Props> => ({
  current: lazy(load) as unknown as ComponentType<Props>,
  load,
});

type LazyPartProps<Props> = {
  /** Names the part in the log. */
  area: string;
  children: (Part: ComponentType<Props>) => ReactNode;
  renderFailure: (retry: () => void) => ReactNode;
  source: LazySource<Props>;
};

/** Renders a lazy part, and on a failure shows its own replacement, so the page and its staged files stay. */
class LazyPart<Props> extends Component<LazyPartProps<Props>, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    const { area, source } = this.props;
    // Replaced here and not on Retry, so closing and opening the part again retries too.
    source.current = createLazySource(source.load).current;
    logger.warn("Lazy part failed to render", {
      area,
      componentStack: info.componentStack ?? "",
      message: error instanceof Error ? error.message : String(error || ""),
    });
  }

  retry = () => {
    logger.debug("Lazy part retried", { area: this.props.area });
    this.setState({ failed: false });
  };

  override render() {
    if (this.state.failed) return this.props.renderFailure(this.retry);
    return <Suspense fallback={null}>{this.props.children(this.props.source.current)}</Suspense>;
  }
}

type LazyDialogProps<Props> = Omit<LazyPartProps<Props>, "renderFailure"> & {
  onClose: () => void;
  onReload: () => void;
};

/** A dialog whose code loads when it opens. If that fails, a dialog with Retry opens in its place. */
const LazyDialog = <Props,>({ onClose, onReload, ...part }: LazyDialogProps<Props>) => {
  const localizer = useUiLocalizer();
  return (
    <LazyPart
      {...part}
      renderFailure={(retry) => (
        <Modal onClose={onClose} open title={localizer.message("ui.loadFailed.dialogTitle")}>
          <LoadRetryNotice onReload={onReload} onRetry={retry} />
        </Modal>
      )}
    />
  );
};

export { createLazySource, LazyDialog, LazyPart };
