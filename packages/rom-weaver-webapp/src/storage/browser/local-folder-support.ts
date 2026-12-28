type LocalFolderPermissionMode = "read" | "readwrite";
type LocalFolderPermissionState = "denied" | "granted" | "prompt";

type LocalFolderDirectoryHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission?: (descriptor: { mode: LocalFolderPermissionMode }) => Promise<LocalFolderPermissionState>;
  requestPermission?: (descriptor: { mode: LocalFolderPermissionMode }) => Promise<LocalFolderPermissionState>;
};

type LocalFolderPickerOptions = {
  id?: string;
  mode?: LocalFolderPermissionMode;
  startIn?: FileSystemHandle | string;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: LocalFolderPickerOptions) => Promise<FileSystemDirectoryHandle>;
};

/**
 * Whether this browser can pick a local folder, persist its handle in IndexedDB,
 * and serialize access across tabs. Safari and Firefox return false here.
 */
const isLocalFolderSupported = (): boolean =>
  typeof window !== "undefined" &&
  typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function" &&
  typeof indexedDB !== "undefined" &&
  Boolean(globalThis.navigator?.locks);

export type {
  DirectoryPickerWindow,
  LocalFolderDirectoryHandle,
  LocalFolderPermissionMode,
  LocalFolderPermissionState,
};
export { isLocalFolderSupported };
