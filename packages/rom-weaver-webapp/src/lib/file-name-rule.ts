/**
 * One rule for the file names rom-weaver makes.
 * Any name it returns works on Windows, macOS, Linux, and FAT or exFAT SD cards.
 *
 * The CLI has the same rule in `crates/rom-weaver-core/src/file_name.rs`. Both MUST pass
 * `crates/rom-weaver-core/tests/fixtures/file-name-rule.json`.
 */

/** Longest name most file systems take, in UTF-8 bytes. */
const FILE_NAME_BYTE_LIMIT = 255;
/** A longer "extension" is part of the title, as in `Vol. 2 The Long Way Home`. */
const EXTENSION_BYTE_LIMIT = 16;
const CONTROL_CHARACTERS = /\p{Cc}/gu;
/** A character no file name can hold. */
const REFUSED_CHARACTER = /[<>:"/\\|?*\p{Cc}]/u;
/** Refused characters with the spaces around them. The lookbehind keeps long runs of spaces linear. */
const REFUSED_RUN = /(?<!\p{White_Space})\p{White_Space}*[<>:"/\\|?*][<>:"/\\|?*\p{White_Space}]*/gu;
/** Windows drops these from the end of a name. */
const TRAILING_DOTS_AND_SPACES = /(?<![.\p{White_Space}])[.\p{White_Space}]+$/u;
/** Names Windows keeps for devices, with any extension. It reads superscript digits as 1, 2, and 3. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|(?:com|lpt)[1-9\u00b9\u00b2\u00b3])(?= *(?:\.|$))/i;
/**
 * The `:` of the `[crc32:1a2b3c4d]` tokens that patch commands read from a file name. It becomes
 * `=`, which they also take, so a patch keeps its check.
 */
const TOKEN_SEPARATOR = /(?<![a-z0-9])(crc32|md5|sha1|sha256|blake3|crc32c|crc16|adler32|bytes|size):(?=[0-9a-f])/gi;

const FOLDER_SEPARATORS = /[/\\]/g;
/** Each refused character on its own, for a replacement written one for one. */
const EACH_REFUSED = /[<>:"/\\|?*]/g;

/** The user's file name choices. They match the CLI's `--keep-names` and `--replace-char`. */
type FileNameSettings = {
  /** Keep names as spelled, except for what no single file name can hold. */
  keepNames: boolean;
  /** One character written for each refused one. Empty for the readable default. */
  replaceChar: string;
};

let fileNameSettings: FileNameSettings = { keepNames: false, replaceChar: "" };
const fileNameListeners = new Set<() => void>();
const getFileNameSettings = (): FileNameSettings => fileNameSettings;
/** Set on the main thread. Workers get the choices as command arguments, from {@link fileNameArguments}. */
const setFileNameSettings = (next: FileNameSettings): void => {
  if (next.keepNames === fileNameSettings.keepNames && next.replaceChar === fileNameSettings.replaceChar) return;
  fileNameSettings = next;
  for (const listener of fileNameListeners) listener();
};
const subscribeFileNameSettings = (listener: () => void) => {
  fileNameListeners.add(listener);
  return () => {
    fileNameListeners.delete(listener);
  };
};

/** Whether a file name can hold `text` in place of each refused character. */
const isReplaceChar = (text: string): boolean => Array.from(text).length === 1 && !REFUSED_CHARACTER.test(text);

/** The choices as engine arguments for the commands that name files. */
const fileNameArguments = (): { keep_names?: boolean; replace_char?: string } => {
  const { keepNames, replaceChar } = fileNameSettings;
  if (keepNames) return { keep_names: true };
  return replaceChar ? { replace_char: replaceChar } : {};
};

const textEncoder = new TextEncoder();
const byteLength = (text: string): number => textEncoder.encode(text).length;

/** `name` with its stem cut so the whole fits in `limit` bytes. */
const fitFileName = (name: string, limit: number): string => {
  if (byteLength(name) <= limit) return name;
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && byteLength(name.slice(dot)) <= EXTENSION_BYTE_LIMIT ? name.slice(dot) : "";
  let room = limit - byteLength(extension);
  let stem = "";
  for (const character of name.slice(0, name.length - extension.length)) {
    room -= byteLength(character);
    if (room < 0) break;
    stem += character;
  }
  return `${stem.replace(TRAILING_DOTS_AND_SPACES, "")}${extension}`;
};

/**
 * `text`, part of a file name, with `:` as ` - `, or a space beside a `-`.
 * Each other run of refused characters becomes a space. The user's {@link FileNameSettings} can change this.
 */
const replaceRefusedCharacters = (text: string): string => {
  const printable = text.replace(CONTROL_CHARACTERS, "");
  if (fileNameSettings.keepNames) return printable.replace(FOLDER_SEPARATORS, " ");
  const readable = printable.replace(TOKEN_SEPARATOR, "$1=");
  const { replaceChar } = fileNameSettings;
  if (replaceChar) return readable.replace(EACH_REFUSED, () => replaceChar);
  return readable.replace(REFUSED_RUN, (run: string, offset: number) => {
    const before = readable[offset - 1];
    const after = readable[offset + run.length];
    // Nothing to separate at either end, or before an extension.
    if (!(before && after) || after === ".") return "";
    return run.includes(":") && before !== "-" && after !== "-" ? " - " : " ";
  });
};

/**
 * `name`, one file or folder name, as every file system accepts it. A name that is already fine stays
 * as it is. Empty when nothing usable is left.
 */
const cleanFileName = (name: string, byteLimit = FILE_NAME_BYTE_LIMIT): string => {
  if (fileNameSettings.keepNames) {
    const kept = replaceRefusedCharacters(name).trim();
    // These name a folder, not a file.
    return kept === "." || kept === ".." ? "" : fitFileName(kept, byteLimit);
  }
  const { replaceChar } = fileNameSettings;
  // A dot or space cannot stand for a whole name.
  const placeholder = replaceChar && replaceChar !== "." && replaceChar !== " " ? replaceChar : "_";
  const trimmed = replaceRefusedCharacters(name).replace(TRAILING_DOTS_AND_SPACES, "");
  // A stem made only of refused characters would leave a hidden file with no extension.
  const stemmed = trimmed.startsWith(".") && !name.startsWith(".") ? `${placeholder}${trimmed}` : trimmed;
  return fitFileName(
    stemmed.replace(DEVICE_NAME, (device) => `${device}${placeholder}`),
    byteLimit,
  );
};

export {
  cleanFileName,
  DEVICE_NAME,
  fileNameArguments,
  getFileNameSettings,
  isReplaceChar,
  REFUSED_CHARACTER,
  replaceRefusedCharacters,
  setFileNameSettings,
  subscribeFileNameSettings,
};
export type { FileNameSettings };
