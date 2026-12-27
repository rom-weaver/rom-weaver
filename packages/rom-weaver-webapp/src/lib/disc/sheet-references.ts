import { MAX_SHEET_BYTES, replaceCueFileReferences } from "../../workers/protocol/cue-file-utils.ts";
import { replaceGdiFileReferences } from "../../workers/protocol/gdi-file-utils.ts";

// CUE text is decoded one byte per character so every byte the rewrite does not touch round-trips
// exactly, whatever code page the sheet was written in. Replacement names outside Latin-1 are UTF-8.
const decodeBytes = (bytes: Uint8Array): string => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
const encodeBytes = (text: string): Uint8Array<ArrayBuffer> => {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 256) bytes.push(code);
    else bytes.push(...new TextEncoder().encode(character));
  }
  return new Uint8Array(bytes);
};

/**
 * `sheet` with each track file reference `resolveName` names anew. It gets the references one byte per character,
 * and a sheet with nothing to change is returned as it is.
 */
const rewriteSheetReferences = async (
  sheet: File,
  resolveName: (reference: string) => string | undefined,
): Promise<File> => {
  if (sheet.size > MAX_SHEET_BYTES) return sheet;
  const text = decodeBytes(new Uint8Array(await sheet.arrayBuffer()));
  let changed = false;
  const replaceReferences = /\.gdi$/i.test(sheet.name) ? replaceGdiFileReferences : replaceCueFileReferences;
  const rewritten = replaceReferences(text, (reference) => {
    const name = resolveName(reference);
    if (!name || name === reference) return undefined;
    changed = true;
    return name;
  });
  if (!changed) return sheet;
  return new File([encodeBytes(rewritten)], sheet.name, { lastModified: sheet.lastModified, type: sheet.type });
};

export { decodeBytes, rewriteSheetReferences };
