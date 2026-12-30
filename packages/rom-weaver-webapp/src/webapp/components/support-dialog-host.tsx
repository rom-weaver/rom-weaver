import { useSyncExternalStore } from "react";
import { createLazySource, LazyDialog } from "./lazy-part.tsx";

// Opened from a click, so the dialog's code stays out of the entry chunk until then.
const loadSupportDialog = () => import("./support-dialog.tsx").then((module) => ({ default: module.SupportDialog }));
const SUPPORT_DIALOG = createLazySource(loadSupportDialog);

let supportDialogOpen = false;
const listeners = new Set<() => void>();

const setSupportDialogOpen = (open: boolean) => {
  supportDialogOpen = open;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Opens the support dialog wherever its host is mounted. */
const openSupportDialog = () => setSupportDialogOpen(true);

/** Renders the support dialog while it is open; mount it once. */
const SupportDialogHost = ({ onReload }: { onReload: () => void }) => {
  const open = useSyncExternalStore(
    subscribe,
    () => supportDialogOpen,
    () => false,
  );
  if (!open) return null;
  const close = () => setSupportDialogOpen(false);
  return (
    <LazyDialog area="support" onClose={close} onReload={onReload} source={SUPPORT_DIALOG}>
      {(SupportDialog) => <SupportDialog onClose={close} open />}
    </LazyDialog>
  );
};

export { openSupportDialog, SupportDialogHost };
