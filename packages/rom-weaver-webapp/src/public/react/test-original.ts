import { getFileNameWithoutExtension } from "../../lib/path-utils.ts";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";

type TestOriginalHandler = (files: File[]) => void;

let handler: TestOriginalHandler | null = null;

/** The app shell registers how a file reaches the Test tab (the same hand-off as dropping it there). */
export const setTestOriginalHandler = (next: TestOriginalHandler): (() => void) => {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
};

/** A Test button is offered only when the shell can route the file and a core can play it. */
export const canTestOriginal = (platform: string | undefined, fileName: string | undefined): boolean =>
  handler !== null && !!getEmulatorJsCore(platform?.trim() || undefined, fileName);

/** Which ROM of an archive the visitor picked. */
export type PickedEntry = {
  entryPath?: string;
  directRom?: boolean;
  sha1?: string;
};

type ChainEntry = { fileName: string; kind?: string };
const discKind = /^(?:chd|pbp|rvz|cso|zso|z3ds|gc-ciso|gcz|wia|tgc|nfs|wbfs|ecm|cia|xiso)$/i;

const pickedDiscPath = (chain: readonly ChainEntry[]) => {
  const discs = chain.filter((entry) => discKind.test(entry.kind ?? ""));
  if (discs.length === 1) return discs[0]?.fileName;
  // Sibling containers share the chain. Only a unique match to the decoded leaf identifies its source.
  const leaf = chain.at(-1);
  if (leaf?.kind !== "rom") return undefined;
  const stem = getFileNameWithoutExtension(leaf.fileName);
  const matches = discs.filter((disc) => getFileNameWithoutExtension(disc.fileName) === stem);
  return matches.length === 1 ? matches[0]?.fileName : undefined;
};

export const toPickedEntry = (chain: readonly ChainEntry[] | undefined, sha1: string | undefined): PickedEntry => {
  const picked: PickedEntry = sha1 ? { sha1 } : {};
  if (!(chain && /^(?:zip|7z|rar|tar)/i.test(chain[0]?.kind ?? ""))) return picked;
  const first = chain[1];
  if (first?.kind === "rom") return { ...picked, entryPath: first.fileName, directRom: true };
  const entryPath = pickedDiscPath(chain);
  return entryPath ? { ...picked, entryPath } : picked;
};

const pickedEntries = new WeakMap<Blob, PickedEntry>();

/** The pick of a source that was sent to the Test tab. */
export const getPickedEntry = (source: Blob): PickedEntry | undefined => pickedEntries.get(source);

/** Open a staged source in the Test tab exactly as loaded. `picked` names the ROM to play from an archive. */
export const testOriginal = async (source: File | FileSystemFileHandle, picked?: PickedEntry): Promise<void> => {
  const file = source instanceof File ? source : await source.getFile();
  if (picked?.entryPath || picked?.sha1) pickedEntries.set(file, picked);
  else pickedEntries.delete(file);
  handler?.([file]);
};
