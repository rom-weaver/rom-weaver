/// Help for `--parent` on commands that read a CHD.
pub const CHD_PARENT_READ_HELP: &str = "Parent CHD of a differential CHD input, which stores only what differs from it. Needed to read the input's data";

/// Help for `--parent` on `compress`.
pub const CHD_PARENT_CREATE_HELP: &str = "Write a differential CHD that stores only what differs from this parent CHD. The parent needs the same hunk and unit size";

/// Shared wording for the archive-lookup flags. Every command that can reach
/// inside a container takes the same four, so they read the same everywhere.
pub const SELECT_HELP: &str =
    "Pick which file inside the archive to use, by exact name, folder, or glob (repeatable)";

/// [`SELECT_HELP`] for a command that takes the flag once.
#[cfg(not(target_arch = "wasm32"))]
pub const SELECT_ONE_HELP: &str =
    "Pick which file inside the archive to use, by exact name, folder, or glob";

pub const FILTER_HELP: &str = "Consider only files that look like a ROM or a patch, judged by extension (repeatable, comma-separable)";

pub const NO_IGNORE_HELP: &str = "Also consider files normally skipped inside archives: readmes, images, checksum sidecars, and OS clutter such as .DS_Store";

pub const THREADS_HELP: &str =
    "How many threads to use at most. auto uses every core; a format may still use fewer";

pub const REPLACE_CHAR_HELP: &str = "Write this character for each one that Windows or an SD card refuses in a file name, such as `:` or `?` [default: ` - ` for `:`, a space for the others]";
pub const KEEP_NAMES_HELP: &str = "Keep file names as they are, even ones that Windows or an SD card refuses. Such a file can fail to copy there, and on Windows a name with `:` can lose its data";

/// `compress` and `patch apply` both choose an output container, so the format
/// and codec flags say the same thing in both places.
pub const FORMAT_HELP: &str = "Output format, such as zip, 7z, chd, pbp, rvz, wbfs, z3ds, cso, or zso [default: from the --output extension]";

pub const FORMAT_LONG_HELP: &str = "\
Output format, such as zip, 7z, chd, pbp, rvz, wbfs, z3ds, cso, or zso.

Normally you do not need this: the format comes from the --output extension.
Pass it when the output name has no usable extension. If it disagrees with the
extension, this flag wins and a warning is printed.

Common alternate spellings are accepted, so `7zip` works as well as `7z` and
`3ds` as well as `z3ds`. Run `rom-weaver formats` for every format, and
`rom-weaver formats NAME` for its other spellings.";

/// `convert` also writes uncompressed outputs, so its format names are wider than `compress`'s.
pub const CONVERT_FORMAT_LONG_HELP: &str = "\
Output format: zip, 7z, chd, pbp, rvz, wbfs, z3ds, cso, zso, or the extension of an
uncompressed output such as iso, gcm, cue, gdi, cci, or z64.

Normally you do not need this: the format comes from the --output extension.
Pass it when the output name has no usable extension. If it disagrees with the
extension, this flag wins and a warning is printed.

`3ds` means an uncompressed .3ds image here; use `z3ds` for the compressed one.";

pub const CODEC_HELP: &str =
    "Compression method to use, as codec or codec:level (repeatable, comma-separable)";

pub const CODEC_LONG_HELP: &str = "\
Compression method to use, written as codec or codec:level.

Each format has its own codecs, and each picks a sensible one on its own, so
this is only for overriding that choice. CHD takes a list, tried in order:

  --codec cdzs:19,cdzl,cdfl

Without :level, a codec follows the --level profile.

Only the codec names a format actually supports are accepted; there are no
cross-format synonyms. Run `rom-weaver formats` for the list per format.";

/// `--assume-in` means the same thing on apply, validate, and create: trust
/// this checksum rather than reading the file to compute it.
pub const ASSUME_IN_HELP: &str = "Take this checksum on trust instead of reading the ROM to compute it, as in crc32=1234abcd (repeatable, comma-separable)";

pub const ASSUME_IN_LONG_HELP: &str = "\
Take this checksum on trust instead of reading the ROM to compute it, as in
crc32=1234abcd. Repeatable and comma-separable.

This is a speed option for scripts that already know the checksum: it skips a
full read of a large ROM. It does not verify anything. To check a ROM against a
checksum, use --expect-in.";

pub(super) const IDENTIFY_DATABASE_HELP: &str =
    "Identify pack file (.pack or .pack.br) to search instead of the built-in data (repeatable)";
pub(super) const IDENTIFY_SYSTEM_HELP: &str =
    "Search only this system. Takes its full name or a common short name, such as `snes` or `psx`";
pub(super) const IDENTIFY_DATABASE_DIR_HELP: &str = "Directory of installed identify packs (.pack files and an optional catalog.json). Defaults to the per-user data directory";
