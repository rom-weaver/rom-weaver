import { useSyncExternalStore } from "react";
import { isAppleMobileWebKit } from "../../platform/shared/webkit-runtime.ts";

/**
 * iPhone and iPad reopen Files at the last folder after a single-file pick, but were seen to forget it
 * after a pick with `multiple`. A page cannot set the folder. So there an add-files picker takes one file,
 * and `SeveralFilesPicker` offers `multiple` on an input of its own.
 */
const readDevice = () => isAppleMobileWebKit(navigator);
const readServer = () => false;
// The device never changes while the page is open.
const subscribe = () => () => undefined;

/** False in the static HTML and while it hydrates, so the first render matches it. */
const useOneFilePicking = () => useSyncExternalStore(subscribe, readDevice, readServer);

/** `multiple` for the input of a picker that takes one file or several. */
const usePickerMultiple = (multiple: boolean | undefined) => !useOneFilePicking() && multiple;

export { useOneFilePicking, usePickerMultiple };
