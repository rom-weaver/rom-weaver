/** Holds one auto save. Each reader checks whose it is. */
const LEFT_COPY_KEY = "rom-weaver-emulator-left-auto-save";
/** Browsers give a site about 5 million characters, which the settings share. */
const MAX_LEFT_COPY_BYTES = 2 * 1024 * 1024;

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
};

/** A state comes from the player's frame, whose Uint8Array is not this page's. */
const isBytes = (value: unknown): value is Uint8Array =>
  Object.prototype.toString.call(value) === "[object Uint8Array]";

const packBytes = (_key: string, value: unknown) => (isBytes(value) ? { base64: bytesToBase64(value) } : value);

const unpackBytes = (_key: string, value: unknown) => {
  const base64 = (value as { base64?: unknown } | null)?.base64;
  return typeof base64 === "string" ? Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)) : value;
};

/**
 * WebKit drops what a closing page hands to IndexedDB, but keeps what it writes here. So a leaving page writes its auto
 * save in both. A large one, or one that does not fit, goes only to IndexedDB.
 */
const writeLeftCopy = (copy: { blob: { data: Uint8Array }; place: object }) => {
  if (copy.blob.data.length > MAX_LEFT_COPY_BYTES) return;
  try {
    localStorage.setItem(LEFT_COPY_KEY, JSON.stringify(copy, packBytes));
  } catch {
    // The storage is full or blocked.
  }
};

const readLeftCopy = <T>(): T | undefined => {
  try {
    const text = localStorage.getItem(LEFT_COPY_KEY);
    return text ? (JSON.parse(text, unpackBytes) as T) : undefined;
  } catch {
    return undefined;
  }
};

const removeLeftCopy = () => {
  try {
    localStorage.removeItem(LEFT_COPY_KEY);
  } catch {
    // It is blocked, so there is none.
  }
};

export { bytesToBase64, readLeftCopy, removeLeftCopy, writeLeftCopy };
