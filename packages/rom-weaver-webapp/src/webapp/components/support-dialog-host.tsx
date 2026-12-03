import { lazy, Suspense, useSyncExternalStore } from "react";

// Opened from a click, so the dialog's code stays out of the entry chunk until then.
const SupportDialog = lazy(() => import("./support-dialog.tsx").then((module) => ({ default: module.SupportDialog })));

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
const SupportDialogHost = ({
  confirmExternalNavigation,
}: {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
}) => {
  const open = useSyncExternalStore(
    subscribe,
    () => supportDialogOpen,
    () => false,
  );
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <SupportDialog
        confirmExternalNavigation={confirmExternalNavigation}
        onClose={() => setSupportDialogOpen(false)}
        open
      />
    </Suspense>
  );
};

export { openSupportDialog, SupportDialogHost };
