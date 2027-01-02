/** Picks the file that the core opens from those in the game's download. */

const extensionOf = (name: string): string => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

const DISC_IMAGES: ReadonlySet<string> = new Set(["chd", "cso", "elf", "iso"]);
const DISC_LISTS: ReadonlySet<string> = new Set(["ccd", "cue", "m3u", "toc"]);
const PLAYSTATION_CORES: ReadonlySet<string> = new Set(["pcsx_rearmed", "psx"]);

/** A PlayStation game on several discs comes with a playlist. A cue sheet would load only one of them. */
const preferredLists = (core: string): readonly string[] => (PLAYSTATION_CORES.has(core) ? ["m3u"] : ["ccd", "cue"]);

const pickDiscList = (names: readonly string[], core: string): string | undefined => {
  const lists = names.filter((name) => DISC_LISTS.has(extensionOf(name)));
  return lists.find((name) => preferredLists(core).includes(extensionOf(name))) ?? lists[0];
};

const pickGameFile = (names: readonly string[], core: string, extensions: readonly string[]): string => {
  const isReadable = (name: string | undefined): name is string => !!name && extensions.includes(extensionOf(name));
  const list = pickDiscList(names, core);
  if (isReadable(list)) return list;
  const image = names.find((name) => DISC_IMAGES.has(extensionOf(name)));
  if (isReadable(image)) return image;
  return names.find(isReadable) ?? names[0] ?? "";
};

export { pickGameFile };
