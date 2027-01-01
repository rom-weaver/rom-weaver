import { useSyncExternalStore } from "react";
import { getFileNameSettings, subscribeFileNameSettings } from "../lib/file-name-rule.ts";

/** The file name choices now in use. The object changes only when a choice does. */
const useFileNameSettings = () =>
  useSyncExternalStore(subscribeFileNameSettings, getFileNameSettings, getFileNameSettings);

export { useFileNameSettings };
