const LEADING_DOTS_REGEX = /^\.+/;
const PATH_SEPARATOR_REGEX = /[\\/]+/g;
// Build C0/C1 control ranges with String.fromCharCode because the regex-literal lint rule forbids control bytes.
const CONTROL_FILE_CHARS_REGEX = new RegExp(
  `[${String.fromCharCode(0x00)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]+`,
  "g",
);
// `:` is kept: Rust reads `[md5:...]`-style tokens from the mounted file name (patch_filename_checksum.rs).
const RESERVED_FILE_CHARS_REGEX = /[*?"<>|]+/g;
const EDGE_WHITESPACE_OR_UNDERSCORES_REGEX = /^[_\s]+|[_\s]+$/g;
const textEncoder = new TextEncoder();

const normalizeVirtualFileName = (fileName: string | null | undefined, fallback = "input.bin") =>
  String(fileName || fallback)
    .replace(PATH_SEPARATOR_REGEX, "_")
    .replace(CONTROL_FILE_CHARS_REGEX, "_")
    .replace(RESERVED_FILE_CHARS_REGEX, "_")
    .replace(LEADING_DOTS_REGEX, "")
    .replace(EDGE_WHITESPACE_OR_UNDERSCORES_REGEX, "") || fallback;

/** The longest prefix of whole code points that fits in `maxBytes` of UTF-8. */
const truncateToUtf8Bytes = (text: string, maxBytes: number) => {
  let result = "";
  let used = 0;
  for (const char of text) {
    used += textEncoder.encode(char).byteLength;
    if (used > maxBytes) break;
    result += char;
  }
  return result;
};

const splitVisibleFileName = (fileName: string) => {
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex <= 0) return { extension: "", stem: fileName };
  return {
    extension: fileName.slice(dotIndex),
    stem: fileName.slice(0, dotIndex),
  };
};

const createVisibleCollisionFileName = (fileName: string, suffixIndex: number) => {
  if (suffixIndex <= 1) return fileName;
  const { extension, stem } = splitVisibleFileName(fileName);
  return `${stem}-${suffixIndex}${extension}`;
};

export { createVisibleCollisionFileName, normalizeVirtualFileName, truncateToUtf8Bytes };
