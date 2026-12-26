import type { N64ByteOrderTarget, RomHeaderInfo } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import type { RomHeaderEdit } from "../runtime/wasm-rom-header-commands.ts";

/** One header edit the ROM supports, with the name its output gets. */
type RomHeaderAction = { edit: RomHeaderEdit; id: string; outputName: string };

const N64_ORDERS: readonly { id: N64ByteOrderTarget; order: NonNullable<RomHeaderInfo["byte_order"]> }[] = [
  { id: "z64", order: "big-endian" },
  { id: "v64", order: "byte-swapped" },
  { id: "n64", order: "little-endian" },
];

const splitFileName = (fileName: string) => {
  const dot = fileName.lastIndexOf(".");
  return dot > 0
    ? { extension: fileName.slice(dot + 1), stem: fileName.slice(0, dot) }
    : { extension: "", stem: fileName || "rom" };
};

const withExtension = (stem: string, extension: string) => (extension ? `${stem}.${extension}` : stem);

/** A new name in another extension, or the same extension with a suffix when that would be the input's own name. */
const renamed = (fileName: string, extension: string, suffix: string) => {
  const parts = splitFileName(fileName);
  return parts.extension.toLowerCase() === extension
    ? withExtension(`${parts.stem} (${suffix})`, parts.extension)
    : withExtension(parts.stem, extension);
};

const suffixed = (fileName: string, suffix: string) => {
  const parts = splitFileName(fileName);
  return withExtension(`${parts.stem} (${suffix})`, parts.extension);
};

const STREAM_CODEC_EXTENSION = /(?<!\.tar)\.(?:gz|bz2|xz|zst|lz4)$/i;

/**
 * The file name of the ROM a header was read from, which outputs are named after. A compressed
 * stream is named after itself: the name inside it follows the staged copy, which can differ.
 */
const romFileName = (fileName: string, extractedName: string | undefined) =>
  STREAM_CODEC_EXTENSION.test(fileName) ? fileName.replace(STREAM_CODEC_EXTENSION, "") : (extractedName ?? fileName);

/**
 * The header edits that change this ROM: remove its removable header, add a blank SNES copier
 * header, fix a wrong checksum, or write an N64 ROM in another byte order.
 */
const romHeaderActions = (info: RomHeaderInfo, fileName: string): RomHeaderAction[] => {
  const actions: RomHeaderAction[] = [];
  const header = info.removable_header;
  if (header) {
    actions.push({
      edit: { tool: "remove" },
      id: "header-remove",
      outputName:
        header.kind === "snes-copier" ? renamed(fileName, "sfc", "no header") : suffixed(fileName, "no header"),
    });
  } else if (info.system === "snes" && !info.has_copier_header_size) {
    actions.push({
      edit: { blank: "snes", tool: "add" },
      id: "header-add",
      outputName: renamed(fileName, "smc", "header"),
    });
  }
  if (info.checksum && !info.checksum.valid) {
    actions.push({
      edit: { tool: "repair" },
      id: "repair-checksum",
      outputName: suffixed(fileName, "fixed checksum"),
    });
  }
  if (info.system === "n64" && info.byte_order) {
    for (const { id, order } of N64_ORDERS) {
      if (order === info.byte_order) continue;
      actions.push({
        edit: { to: id, tool: "n64-byte-order" },
        id: `n64-byte-order-${id}`,
        outputName: renamed(fileName, id, id),
      });
    }
  }
  return actions;
};

/** The `.z64`/`.v64`/`.n64` name of an N64 byte order. */
const n64OrderExtension = (order: RomHeaderInfo["byte_order"]) => N64_ORDERS.find((entry) => entry.order === order)?.id;

export { n64OrderExtension, romFileName, romHeaderActions };
export type { RomHeaderAction };
