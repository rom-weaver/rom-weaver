use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet, HashSet, VecDeque},
    fs,
    fs::File,
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    process::ExitCode,
    sync::{Arc, OnceLock},
    time::{Instant, SystemTime, UNIX_EPOCH},
};

extern crate self as rom_weaver_app;

#[cfg(not(target_arch = "wasm32"))]
mod checksum_output;
mod cli;
#[cfg(not(target_arch = "wasm32"))]
mod cli_inputs;
mod display_text;
#[cfg(not(target_arch = "wasm32"))]
mod emulator_runtime;
#[cfg(not(target_arch = "wasm32"))]
mod env_paths;
#[cfg(not(target_arch = "wasm32"))]
mod formats_command;
#[cfg(not(target_arch = "wasm32"))]
mod interactive;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod manpages;
#[cfg(not(target_arch = "wasm32"))]
mod native_output;
#[cfg(not(target_arch = "wasm32"))]
mod render;
#[cfg(not(target_arch = "wasm32"))]
mod rom_test;
mod save_command;
mod save_convert;
#[cfg(not(target_arch = "wasm32"))]
mod stdout_output;
#[cfg(not(target_arch = "wasm32"))]
mod streams;

pub use cli::*;
#[cfg(not(target_arch = "wasm32"))]
pub use manpages::generated_man_pages;

#[cfg(not(target_arch = "wasm32"))]
use clap::{ArgAction, Args, Subcommand, ValueEnum};
use rom_weaver_checksum::rom_headers::{
    A78_HEADER_MAGIC, FDS_HEADER_MAGIC, GAME_BOY_NINTENDO_LOGO, GBA_HEADER_MAGIC,
    INES_HEADER_MAGIC, KnownRomHeader, KnownRomHeaderMatch, LNX_HEADER_MAGIC, NGP_COPYRIGHT_MAGIC,
    PCE_COPIER_HEADER_MODULUS, ROM_HEADER_BYTES, ROM_HEADER_SCAN_BYTES, SMS_TMR_SEGA_MAGIC,
    SNES_COPIER_HEADER_MODULUS, StripHeaderResult,
    detect_known_rom_header_from_prefix as detect_known_header_from_prefix,
    detect_strippable_rom_header_from_prefix, header_has_gba_boot_signature,
    header_has_nsrt_metadata,
};
use rom_weaver_checksum::{
    ChecksumProgress, IdentityPrefix, N64Cic, NativeChecksumEngine, StreamingVariantChecksums,
    VariantOutput, VariantRow, checksum_file_values, detect_n64_cic, finish_deferred_fix_header,
    n64_byte_order_from_row_id, parallel_hashing_pays_off, supported_algorithms,
    unsupported_checksum_algorithm, unsupported_checksum_algorithm_message,
};
use rom_weaver_checksum::{checksum_reader_execution, checksum_reader_values_with_progress};
use rom_weaver_containers::{
    CompressFormatRecommendation, ContainerRegistry, GAMECUBE_WII_DISC_HEADER_LEN,
    XISO_REBUILD_WARNING, ensure_split_wbfs_inputs_complete,
    extract_only_create_validation_message, is_ambiguous_disc_image_extension,
    is_gamecube_wii_disc_header, unregistered_output_format_message,
};
pub use rom_weaver_core::N64ByteOrder;
use rom_weaver_core::{
    ArchiveEntryKindFilter, ChecksumRequest, ContainerCreateRequest, ContainerExtractRequest,
    ContainerHandler, ContainerListEntry, ContainerProbeRequest, CreateInputOverride,
    CreateInputSource, DiscSheetKind, FormatOperationKind, IoOp, IoResultExt, OperationContext,
    OperationFamily, OperationReport, OperationStatus, PatchApplyRequest, PatchCheckScopes,
    PatchChecksumValidation, PatchCreateFormatOptions, PatchCreateRequest, PatchEndpointSelection,
    PatchValidateRequest, ProgressEvent, ProgressSink, PromptCandidate, Result, RomWeaverError,
    Selection, SelectionList, SelectionMatcher, SelectionPrompter, SolidPatchMetadata,
    StagedOutput, ThreadBudget, ThreadCapability, ThreadExecution, UnsupportedOp,
    ValidationCodeError, XdeltaSecondaryMode, check_output_available, detect_disc_sheet,
    discard_in_progress_output, emit_variant_plan, ensure_output_available,
    enumerate_disc_sheet_refs, env_u64, is_container_filter_passthrough_candidate_name,
    is_dcp_patch_name, is_patch_filter_candidate_name, is_rom_filter_candidate_name,
    normalize_archive_name, operation_report_details, overwrite_refusal,
    process_cancellation_token, should_ignore_common_container_file, sibling_gdi_path,
};
use rom_weaver_save::{SaveLayout, SaveSystem};
// The selection-input parser moved to core; the app keeps a thin wrapper only so the existing unit
// test in `tests.rs` can exercise it through `CliApp`.
use rom_weaver_containers::libarchive::{
    ReadFilter as LibarchiveReadFilter, list_regular_archive_file_entries, with_raw_stream_reader,
    with_regular_archive_file_entry_reader,
};
use rom_weaver_containers::xdvdfs::{
    blockdev::{BlockDeviceWrite as XdvdfsBlockDeviceWrite, OffsetWrapper as XdvdfsOffsetWrapper},
    write::{fs::XDVDFSFilesystem as XdvdfsFilesystem, img::create_xdvdfs_image},
};
#[cfg(test)]
use rom_weaver_core::{ParsedSelectionInput, parse_selection_input};
use rom_weaver_patches::{
    PatchRegistry, explicitly_unsupported_patch_reason_for_name,
    explicitly_unsupported_patch_reason_for_path,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tracing::{debug, info, trace, warn};
use tracing_subscriber::{filter::Targets, fmt, layer::SubscriberExt, util::SubscriberInitExt};
#[cfg(feature = "typescript-types")]
use ts_rs::TS;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum Commands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            visible_alias = "inspect",
            about = "Identify a file: its format, its platform, and any header it carries",
            long_about = "\
Identify a file. Reports what format it is, which console it is for, whether it
carries a copier header, and what is inside it if it is an archive.

For a cartridge ROM it also shows the internal header: title, region, cartridge
type, save type, and whether the header's checksum is valid. `header` changes it.

`rom-weaver inspect` runs this same command under another name.

Archives are opened automatically, so pointing this at a .zip describes the ROM
inside rather than the zip itself. Pass --no-extract to describe the file as it
sits on disk.

Nothing is written; this only reads."
        )
    )]
    Probe(ProbeCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Unpack an archive or single-payload compressed format",
            long_about = "\
Unpack an archive or single-payload compressed format into a directory.

Archives found inside the input are unpacked too, up to eight levels deep. Pass
--no-nested-extract to stop after the first layer.

A decrypted Nintendo 3DS .cia file becomes a .cci cartridge image.

Existing files are never overwritten: if any output file is already there, the
whole extraction stops before writing. Pass --force to overwrite instead."
        )
    )]
    Extract(ExtractCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Compute checksums for a file, or for a ROM inside an archive",
            long_about = "\
Compute checksums for a file, so you can tell one dump from another.

Archives are opened automatically, so this hashes the ROM inside a .zip rather
than the zip itself. Pass --no-extract to hash the file as it sits on disk.

Alongside the plain checksum, rom-weaver reports how the same ROM would hash in
its other common forms: with and without a copier header, in each N64 byte
order, and trimmed or padded. That is what lets a checksum from a database
match a file that is stored slightly differently."
        )
    )]
    Checksum(ChecksumCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Identify a ROM title from its checksums",
            long_about = "\
Identify a ROM title from its checksums, using title data on this computer.

Archives are opened automatically. The command checks the raw ROM and its
common header and byte-order variants. Repeat --database to search more than
one system pack, or install packs with `database` and let the
detected platform pick the pack. Nothing is uploaded."
        )
    )]
    // Boxed: by far the widest command struct, and an unboxed one sets the
    // size of every `Commands` value the dispatcher moves.
    Identify(Box<IdentifyCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Install the offline identify and cheat databases",
            long_about = "\
Install the identify database this build's `identify` command searches, plus
the cheat shards that `cheat` and weave cheat steps read.

Release binaries have this data built in, so `setup` reports it and downloads
nothing. Run it once after building rom-weaver from source, such as with
`cargo install`.

A build without the data downloads it from this version's GitHub release into
the per-user data directory, and repeating setup reports that copy. --force
installs a per-user copy on any build. `database install-all` is the same
command, and `database install-group` adds the optional packs."
        )
    )]
    // Database installation uses native data directories; the browser stages packs separately.
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    Setup(SetupCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(subcommand, about = "Manage the installed identify database packs")
    )]
    // The browser stages packs separately.
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    Database(IdentifyDatabaseCommands),

    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            // Webapp plumbing: the browser drop handler runs this. It stays
            // functional on the CLI but is not part of the advertised surface.
            hide = true,
            about = "Sort a file into ROMs and patches, unpacking and hashing along the way",
            long_about = "\
Sort a file into ROMs and patches, unpacking archives and hashing the ROMs as
it goes.

This is what the webapp runs when you drop a file on it, and it is the command
to reach for when you do not know what you have. For a description without the
unpacking, use `probe`."
        )
    )]
    Ingest(IngestCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Write an .m3u playlist for a multi-disc game",
            long_about = "\
Write an .m3u playlist for a multi-disc game, so an emulator such as RetroArch
can change discs.

Repeat --input for each disc (.cue, .gdi, .chd, .iso, .pbp, ...). Discs are
ordered by the number in names such as `Disc 1`, `(Disc 2)`, and `.disc02`;
--no-sort keeps the order given instead. Each playlist line is a path
relative to the playlist. Without --output, the playlist is `<game>.m3u`
beside the first disc, where the game is the disc name without its number.

  rom-weaver playlist -i Game.disc02.cue -i Game.disc01.cue -o Game.m3u

A .zip --output holds the playlist and its discs, with the files each .cue,
.gdi, .ccd, or .mds needs, and a same-named LibCrypt .sbi. A folder --output
(ending in `/`, or without an extension) holds the same files. The discs are
copied into it; --mode move moves them and --mode hardlink links them. --layout
arranges both for a frontend, --rename names the discs `<game> (Disc N)` keeping
each disc's number, and --compress compresses each disc, to RVZ for GameCube and
Wii and to CHD for other discs:

  rom-weaver playlist -i 'FF7 (Disc 1).cue' -i 'FF7 (Disc 2).cue' \\
    -o roms/psx --layout folder

A .lpl --output instead writes a RetroArch playlist that lists each game under
the name Identify finds, with its CRC32. It only reads the games, and takes the
RetroArch .lpl options and --threads. Name the playlist after the RetroArch
database the games belong to, or give that name with --db-name, so RetroArch
finds their thumbnails. --path-prefix sets the folder the games are in on the
device that runs RetroArch; without it, each entry is the file's full path on
this computer. A file Identify cannot name stops the command, and nothing is
written; --allow-unidentified lists it under its file name instead.

  rom-weaver playlist roms/snes/*.sfc \\
    -o 'Nintendo - Super Nintendo Entertainment System.lpl' \\
    --path-prefix /storage/roms/snes

An existing file stops the command unless --force is given."
        )
    )]
    Playlist(PlaylistCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Rename discs or an MSU-1 audio pack to a new name",
            long_about = "\
Rename the discs of a game, or an MSU-1 audio pack, where they are.

Discs become `<name> (Disc N)` and keep the number in their file name. Discs
without one take the lowest free numbers. Their track files and a LibCrypt
.sbi follow, and the names inside each .cue and .gdi change to match:

  rom-weaver rename -i d1.cue -i d2.cue --name 'FF7' --playlist

An MSU-1 pack takes the ROM's name: `Game.msu`, `Game-1.pcm`, and so on:

  rom-weaver rename -i 'Pack/' --rom 'Game (Hack).sfc' -o roms/snes

The originals move. --mode copy or hardlink leaves them, and a ZIP or .msu1
input needs --mode copy. -o puts the files in another folder. --dry-run lists
each old and new name. A file that already has a new name stops the command
without --force, and a failed run puts every file back. --force never replaces
a track of the disc that its sheet does not list."
        )
    )]
    // Renaming originals uses native filesystem moves; the browser renames its own files.
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    Rename(RenameCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Check a CHD's stored checksums without extracting it",
            long_about = "\
Check a CHD's integrity without extracting it, like `chdman verify`. Only CHD
files are supported.

Every hunk is decoded, which checks each compressed hunk's CRC, and the data is
hashed and compared with the SHA-1s stored in the CHD header: the data SHA-1 and
the overall SHA-1, which also covers the metadata. Nothing is written.

  rom-weaver verify --input 'Game.chd'

A differential CHD needs its parent: add --parent 'Parent.chd'. The command
fails on the first hunk that does not decode or on a SHA-1 that does not match."
        )
    )]
    Verify(ChdVerifyCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "List the cheat database's entries for a ROM",
            long_about = "\
List the cheat database's entries for a ROM.

`cheat list` identifies the ROM's system, loads that system's shard from the
cheat-database directory, matches the game by checksum and then by title, and
prints every cheat, or only those --cheat names, with whether it can be baked
into the ROM.

To use a cheat, bake it into the ROM with `patch apply --cheat`, or make a
patch from it with `patch create --cheat`. Both take the ID printed here.",
            subcommand_required = true,
            arg_required_else_help = true
        )
    )]
    // Boxed like the other large command structs so `CliCommand`'s flattened
    // `App` variant stays small.
    Cheat(Box<CheatCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Pack files into an archive, disc image, or ROM-specific compressed format",
            long_about = "\
Pack files into an archive, disc image, or ROM-specific compressed format.

The format comes from the --output extension, so `--output game.chd` writes a
CHD. Formats that can be written: zip, 7z, chd, pbp, rvz, wbfs, z3ds, cso, zso,
and xiso.

Repeat --input to put several files in one archive. Single-payload formats take
one input instead: point --input at the .cue or .gdi for a disc image, at a
Wii disc image for WBFS, at a single 3DS ROM for Z3DS, at a PSP or PS2 .iso for
CSO or ZSO, or at an Xbox disc image for XISO.

  rom-weaver compress --input game.cue --output game.chd

Each compressed format picks a suitable codec on its own; --codec and --level
override that where supported. WBFS and XISO are uncompressed and take neither."
        )
    )]
    Compress(CompressCommand),
    // Native-only: the browser's Convert page composes `extract` and `compress` itself.
    #[cfg(not(target_arch = "wasm32"))]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    #[command(
        about = "Turn a ROM, disc image, archive, or patch into another format",
        long_about = "\
Turn a ROM, disc image, archive, or patch into another format in one step.

The format comes from the --output extension:

  rom-weaver convert game.cso -o game.chd
  rom-weaver convert game.rvz -o game.iso
  rom-weaver convert game.cia -o game.cci
  rom-weaver convert roms.rar -o roms.7z

A compressed or archived input is unpacked first, up to eight levels deep, so a
disc inside a .zip converts straight to .chd. Pass --select when an archive
holds more than one ROM. An archive converted to .zip or .7z keeps every file.

Formats that can be written: zip, 7z, chd, pbp, rvz, wbfs, z3ds, cso, zso, and the
uncompressed form of what is inside, such as .iso, .gcm, .cue, .gdi, .cci, .z64,
or .xiso. A conversion that makes no sense, such as a cartridge ROM to .chd or
.iso, stops with the formats that file can become.

A patch converts to another patch format when you pass the ROM it was made for:

  rom-weaver convert hack.ips --original game.sfc -o hack.bps

--codec, --level, and --rvz-block-size work as they do for `compress`."
    )]
    Convert(ConvertCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Cut the padding off a ROM, or put it back",
            long_about = "\
Cut the unused padding off the end of a ROM, making the file smaller without
changing what a console or emulator reads from it.

Works on NDS-family ROMs (.nds, .dsi, .srl), GBA (.gba), 3DS (.3ds, .cci, .cxi,
and compressed Z3DS), and XISO images. GameCube/Wii discs are not supported
here; use `rom-weaver compress` to convert them to RVZ.

By default a new file is written. --in-place overwrites the original, and
-n/--dry-run reports what would change without touching anything.

--revert pads a trimmed file back out (NDS, GBA, and 3DS only). To make that
exact rather than approximate, trim with --revert-marker, which stores a small
footer recording what was cut."
        )
    )]
    Trim(TrimCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(subcommand, about = "Apply, create, check, or undo ROM patches")
    )]
    Patch(PatchCommands),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            subcommand,
            name = "weave",
            visible_alias = "bundle",
            about = "Build and read rom-weaver-weave.json patch recipes"
        )
    )]
    #[serde(alias = "weave")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "weave"))]
    Bundle(WeaveCommands),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(subcommand, about = "Inspect, edit, create, and convert game saves")
    )]
    Save(SaveCommands),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            subcommand,
            about = "Remove, add, or repair a ROM's header",
            long_about = "\
Remove, add, or repair a ROM's header without a patch.

`probe` shows the header a ROM has. Each command here writes a new file and
leaves the input as it is."
        )
    )]
    Header(HeaderCommands),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(subcommand, hide = true, about = "One-off recovery tools")
    )]
    Tools(ToolsCommands),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            name = "plan-extract-batch",
            hide = true,
            about = "Plan a memory-/thread-aware concurrent extraction schedule from per-job source sizes (no I/O)"
        )
    )]
    PlanExtractBatch(PlanExtractBatchCommand),
}

impl Commands {
    /// Maps an old `tools` spelling to its current command, so callers see one command shape.
    #[must_use]
    pub fn with_current_name(self) -> Self {
        match self {
            Self::Tools(ToolsCommands::PpfUndo(args)) => Self::Patch(PatchCommands::Undo(args)),
            Self::Tools(ToolsCommands::ChdVerify(args)) => Self::Verify(args),
            other => other,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum PatchCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            alias = "weave",
            about = PATCH_APPLY_ABOUT,
            long_about = PATCH_APPLY_LONG_ABOUT,
            after_help = PATCH_APPLY_AFTER_HELP,
            after_long_help = PATCH_APPLY_AFTER_LONG_HELP,
            help_template = PATCH_APPLY_HELP_TEMPLATE,
        )
    )]
    // Accepts the `weave` spelling on the wire too; always serializes as `apply`,
    // so the generated TS union stays single-spelled.
    #[serde(alias = "weave")]
    Apply(Box<PatchApplyCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Check that patches would apply cleanly, without writing anything",
            long_about = "\
Check that patches would apply cleanly to a ROM, without writing anything.

This runs the same checks apply does: it parses each patch and verifies every
checksum the format carries. Use --expect-in to also confirm the ROM itself is
the one you think it is, by checksum or by size.

Patches are checked as a chain by default, each against the output of the one
before it. Pass --independent to check each one against the original ROM
instead and get a verdict per patch.

What the exit status means:

  (no flag)   Every patch is checked. Exit 0 means they all passed; a failed
              check exits 1.
  --dry-run   Nothing is validated. It only checks that the ROM and patches
              can be read, and exits 0 even when a patch would fail.
  --plan      Each patch gets a passed, failed, or deferred verdict, but the
              exit status reports whether planning succeeded, not whether the
              patches passed. A failed verdict still exits 0, so read the
              verdicts from the summary or from details.patch_validation in
              --json output.

A script that decides whether to apply a patch should run without --dry-run
or --plan and check for exit 0."
        )
    )]
    Validate(Box<PatchValidateCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Build a patch from an original ROM and a changed one",
            long_about = "\
Build a patch from an original ROM and a changed one, so you can share the
change without sharing the ROM.

The format comes from the --output extension, so `--output hack.bps` writes a
BPS patch. Use --plan to see which formats suit these two files before
committing to one.

Inputs are compared as raw files, including any archive or compressed container.
Extract both ROMs first to create a patch for their payloads. For a raw container
patch, apply with --no-extract --no-compress to reconstruct Modified exactly.

Instead of a second ROM, --patch converts an existing patch to the output
format, --code builds the patch from Game Genie or GameShark/Pro Action
Replay codes, and --cheat builds it from cheats that `cheat list` prints."
        )
    )]
    Create(Box<PatchCreateCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Undo a PPF3 patch, using the undo data stored inside it",
            long_about = "\
Undo a PPF3 patch, turning a patched ROM back into the original.

Only works when the patch was written with undo data, which is optional in the
PPF3 format. Without it there is nothing to reverse from."
        )
    )]
    Undo(Box<PpfUndoCommand>),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum WeaveCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Write a rom-weaver-weave.json recipe from local ROM and patch files",
            long_about = "\
Write a rom-weaver-weave.json recipe from local ROM and patch files.

A weave records which ROM the patches are for, what order they run in, and
what the result should hash to. Hand it to someone else and
`rom-weaver patch apply --weave` reproduces your exact result.

Checksums come from the real files, so nothing here is taken on faith. Every
--patch-* flag describes the --patch before it.

--output names the recipe itself; add .gz or .zst to compress it. --weave
additionally packs the recipe and its files into one shareable archive."
        )
    )]
    Create(Box<WeaveCreateCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Read a rom-weaver-weave.json recipe and report what it points at",
            long_about = "\
Read a rom-weaver-weave.json recipe, check that it is valid, and report the
ROM and patches it points at.

The input can be a plain rom-weaver-weave.json, a compressed one (.gz, .bz2,
.xz, or .zst), or an archive with the recipe at its root alongside the files it
names.

Entries that name a file are looked for in the archive, or next to the recipe.
Pass --output to write those files out and get real paths back. Entries that
name a url are reported as they are; nothing is downloaded.

To actually run a weave, use `rom-weaver patch apply --weave` instead."
        )
    )]
    Parse(WeaveParseCommand),
    // CLI-only: the webapp never dispatches `weave schema` (the CLI prints the
    // schema before dispatch), so keep it out of the generated TS command union
    // where a variant without `args` would break the command-branch types.
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Print the rom-weaver-weave.json JSON Schema, for editors and hand-authoring",
            long_about = "\
Print the rom-weaver-weave.json JSON Schema to stdout.

Save it and point your editor at it, and the editor will check and autocomplete
a weave as you write it:

  rom-weaver weave schema > rom-weaver-weave-v2.schema.json

Then `weave create --from <your file>` turns what you wrote into a finished
weave with the checksums filled in."
        )
    )]
    Schema,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum ToolsCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(hide = true, about = "Old spelling of `patch undo`")
    )]
    PpfUndo(Box<PpfUndoCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(hide = true, about = "Old spelling of `verify`")
    )]
    ChdVerify(ChdVerifyCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            hide = true,
            about = "Rename an MSU-1 audio pack to match a ROM, and check its tracks",
            long_about = "\
Copy an MSU-1 audio pack under the names a ROM needs, and check each track.

Emulators and flash carts load a pack only when its files follow the ROM's
name: `Game.sfc` needs `Game.msu` and `Game-1.pcm`, `Game-2.pcm`, and so on.
Pass a folder, ZIP, .msu1 archive or individual files with --input and the ROM
with --rom. Copies go beside the ROM or in --output. Originals stay untouched.

  rom-weaver tools msu1 --input 'Pack/' --rom 'Game (Hack).sfc'

Warnings cover missing tracks, the .msu data file, invalid track headers,
incomplete audio frames and loop points outside the track.
`patch apply --msu1 PACK` does the same for the ROM it writes."
        )
    )]
    Msu1(Msu1Command),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(hide = true, about = "Old spelling of `playlist` with a `.lpl` output")
    )]
    Lpl(LplCommand),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum HeaderCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Remove a copier or format header from a ROM",
            long_about = "\
Remove a copier or format header from a ROM.

Covers the headers `patch apply --output-header strip` removes: SNES and PC
Engine copier headers, Game Doctor headers, iNES, fwNES (FDS), Atari 7800 A78
and Atari Lynx LNX. The output has the same bytes as that option with no patch.
A ROM with no removable header is an error, and nothing is written."
        )
    )]
    Remove(HeaderRemoveCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Put a header back on a headerless ROM",
            long_about = "\
Put a header back on a headerless ROM.

--from copies the header of another headered ROM, the way `patch apply
--output-header keep` restores the header it stripped to patch. --blank snes or
--blank pce writes a blank 512-byte copier header, which is all copier headers
need. A ROM that already has a removable header is refused, and so is a file
whose size shows a copier header that is not recognised."
        )
    )]
    Add(HeaderAddCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Repair the checksum in a ROM's internal header",
            long_about = "\
Repair the checksum in a ROM's internal header, so a console or emulator does
not reject it.

Runs the same repair as `patch apply --repair-checksum` and writes the same
bytes. Supported: SNES, NES, Game Boy, GBA, Mega Drive, Master System and Game
Gear, N64, NDS and the other systems that option covers. A ROM no repair
matches is copied unchanged, with a warning."
        )
    )]
    Repair(HeaderRepairCommand),
    /// Webapp plumbing. `convert` changes the byte order in a terminal, but it is native only.
    #[cfg_attr(not(target_arch = "wasm32"), command(skip))]
    N64ByteOrder(N64ByteOrderCommand),
}

/// A blank copier header `header add --blank` can write.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum BlankCopierHeader {
    /// A 512-byte SNES copier header
    Snes,
    /// A 512-byte PC Engine copier header
    #[cfg_attr(not(target_arch = "wasm32"), value(alias = "pc-engine"))]
    Pce,
}

/// The byte order [`HeaderCommands::N64ByteOrder`] writes.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum N64ByteOrderTarget {
    /// Big-endian (.z64)
    #[serde(alias = "big-endian")]
    Z64,
    /// Byte-swapped (.v64)
    #[serde(alias = "byte-swapped")]
    V64,
    /// Little-endian (.n64)
    #[serde(alias = "little-endian")]
    N64,
}

impl N64ByteOrderTarget {
    const fn order(self) -> N64ByteOrder {
        match self {
            Self::Z64 => N64ByteOrder::BigEndian,
            Self::V64 => N64ByteOrder::ByteSwapped,
            Self::N64 => N64ByteOrder::LittleEndian,
        }
    }

    const fn from_order(order: N64ByteOrder) -> Self {
        match order {
            N64ByteOrder::BigEndian => Self::Z64,
            N64ByteOrder::ByteSwapped => Self::V64,
            N64ByteOrder::LittleEndian => Self::N64,
        }
    }

    const fn id(self) -> &'static str {
        match self {
            Self::Z64 => "z64",
            Self::V64 => "v64",
            Self::N64 => "n64",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum SaveCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "List supported games and whether each can be created without a template")
    )]
    ListGames(SaveListGamesCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Create a fresh save or a copy of an existing save template")
    )]
    Create(SaveCreateCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Identify a supported game save without changing it")
    )]
    Identify(SaveIdentifyCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Show the sections and fields in a supported game save")
    )]
    Inspect(SaveInspectCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Read one field from a supported game save")
    )]
    Get(SaveGetCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Write validated field changes to a new game save")
    )]
    Set(SaveSetCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Print the generic field schema for a supported game save")
    )]
    ExportSchema(SaveExportSchemaCommand),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Convert a save between emulator and flashcart layouts",
            long_about = "\
Convert a save between emulator and flashcart layouts, without changing the
game's data.

  rom-weaver save convert game.dsv --format raw
  rom-weaver save convert game.sav --format raw --size 512K
  rom-weaver save convert game.eep game.mpk --format n64-srm
  rom-weaver save convert game.srm --format n64-files --output saves

The source layout is detected. Converting to a layout with a header writes a new
header. Pass the original file as --template to get its exact bytes back."
        )
    )]
    Convert(SaveConvertCommand),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomWeaverRunRequest {
    pub command: Commands,
    /// Plan a command without changing files or downloading data.
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub output: RomWeaverRunOutputOptions,
}

/// A [`RomWeaverRunRequest`] whose command is a save command. The JSON is the same.
/// The separate type keeps every other command out of the save module.
#[derive(Clone, Debug, Deserialize)]
pub struct SaveRunRequest {
    pub command: SaveRunCommand,
    #[serde(default)]
    pub dry_run: bool,
    #[serde(default)]
    pub output: RomWeaverRunOutputOptions,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "type", content = "args", rename_all = "kebab-case")]
pub enum SaveRunCommand {
    Save(SaveCommands),
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomWeaverRunOutputOptions {
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub json: bool,
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub progress: Option<bool>,
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub log_level: Option<LogLevel>,
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dep_trace: bool,
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub interactive_selection_enabled: bool,
    /// `--yes`: answer every yes/no confirmation with yes instead of asking or
    /// refusing. Never picks between candidates - only confirms.
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assume_yes: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "lowercase"))]
pub enum LogLevel {
    Off,
    Error,
    Warn,
    Info,
    Debug,
    Trace,
}

impl LogLevel {
    const fn filter_name(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Error => "error",
            Self::Warn => "warn",
            Self::Info => "info",
            Self::Debug => "debug",
            Self::Trace => "trace",
        }
    }
}

impl RomWeaverRunOutputOptions {
    pub fn emit_progress_events(self, stdout_is_tty: bool) -> bool {
        self.progress.unwrap_or(self.json || stdout_is_tty)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct AppRunOptions {
    pub emit_progress_events: bool,
    pub interactive_selection_enabled: bool,
    pub assume_yes: bool,
    pub dry_run: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct AppRunOutcome {
    pub status: OperationStatus,
    pub exit_code: u8,
}

pub struct RomWeaverApp;

impl RomWeaverApp {
    pub fn run(
        command: Commands,
        options: AppRunOptions,
        reporter: Arc<dyn ProgressSink>,
        prompter: Arc<dyn SelectionPrompter>,
    ) -> AppRunOutcome {
        let reporter = Arc::new(TimingProgressSink::new(reporter));
        // The hidden `tools lpl` spelling runs as `playlist`.
        let command = match command {
            Commands::Tools(ToolsCommands::Lpl(args)) => Commands::Playlist(args.into()),
            command => command,
        };
        // A `.lpl` run never asks which ROM to use in a multi-ROM archive.
        // It counts the archive as unidentified.
        let prompts_allowed = !matches!(&command, Commands::Playlist(args) if args.writes_lpl());
        let app = CliApp::new_with_dry_run(
            reporter,
            prompter,
            options.emit_progress_events,
            options.interactive_selection_enabled && prompts_allowed,
            options.assume_yes,
            options.dry_run,
        );
        app.run(command)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct RunCommandOptions {
    pub json: bool,
    pub log_level: Option<LogLevel>,
    pub dep_trace: bool,
    pub emit_progress_events: bool,
    pub interactive_selection_enabled: bool,
    pub assume_yes: bool,
    pub dry_run: bool,
}

impl RunCommandOptions {
    pub fn from_output(output: RomWeaverRunOutputOptions, stdout_is_tty: bool) -> Self {
        Self {
            json: output.json,
            log_level: output.log_level,
            dep_trace: output.dep_trace,
            emit_progress_events: output.emit_progress_events(stdout_is_tty),
            interactive_selection_enabled: output.interactive_selection_enabled,
            assume_yes: output.assume_yes,
            dry_run: false,
        }
    }
}

/// Browser selection channel. WASM serializes requests and blocks until JS
/// returns indices or cancellation. Pure request/response helpers live here so
/// native tests cover shape, bounds, and cancellation without compiling them
/// into native releases.
#[cfg(any(target_arch = "wasm32", test))]
mod wasm_host_prompt_protocol {
    use rom_weaver_core::{PromptCandidate, Selection, SelectionList};
    use serde_json::json;

    /// Serialize a selection request to the JSON the browser host consumes. `mode` is the
    /// discriminant (`"single"`/`"many"`) the React layer routes on to pick the single- vs
    /// multi-select dialog.
    pub(super) fn serialize_request(
        mode: &str,
        heading: &str,
        candidates: &[PromptCandidate],
    ) -> String {
        json!({
            "mode": mode,
            "heading": heading,
            "candidates": candidates
                .iter()
                .map(|candidate| json!({ "value": candidate.value, "label": candidate.label, "size": candidate.size }))
                .collect::<Vec<_>>(),
        })
        .to_string()
    }

    /// Decode the host's single-select reply: a 0-based index in range, or anything else (negative
    /// sentinel, out-of-range) as a cancel.
    pub(super) fn decode_single(selected: i32, candidate_count: usize) -> Selection {
        match usize::try_from(selected) {
            Ok(index) if index < candidate_count => Selection::Selected(index),
            _ => Selection::Cancelled,
        }
    }

    /// Decode the host's multi-select reply. `written` is the host's return value (negative =
    /// cancel, otherwise the number of indices it wrote); `out` is the caller-owned buffer the host
    /// filled. Indices are clamped to what was actually written, bounds-checked against the
    /// candidate count, deduplicated, and sorted. An empty result decodes to cancel - selecting
    /// nothing is never a valid outcome.
    pub(super) fn decode_many(written: i32, out: &[u32], candidate_count: usize) -> SelectionList {
        let Ok(count) = usize::try_from(written) else {
            return SelectionList::Cancelled;
        };
        let count = count.min(out.len());
        if count == 0 {
            return SelectionList::Cancelled;
        }
        let mut indexes = out[..count]
            .iter()
            .filter_map(|index| usize::try_from(*index).ok())
            .filter(|index| *index < candidate_count)
            .collect::<Vec<_>>();
        indexes.sort_unstable();
        indexes.dedup();
        if indexes.is_empty() {
            SelectionList::Cancelled
        } else {
            SelectionList::Selected(indexes)
        }
    }

    #[cfg(test)]
    mod tests {
        use super::{decode_many, decode_single, serialize_request};
        use rom_weaver_core::{PromptCandidate, Selection, SelectionList};

        fn candidates(count: usize) -> Vec<PromptCandidate> {
            (0..count)
                .map(|index| PromptCandidate {
                    value: format!("value-{index}"),
                    label: format!("label-{index}"),
                    size: Some(index as u64),
                })
                .collect()
        }

        #[test]
        fn serializes_mode_heading_and_candidates() {
            let request = serialize_request("many", "pick", &candidates(2));
            let parsed: serde_json::Value = serde_json::from_str(&request).unwrap();
            assert_eq!(parsed["mode"], "many");
            assert_eq!(parsed["heading"], "pick");
            assert_eq!(parsed["candidates"].as_array().unwrap().len(), 2);
            assert_eq!(parsed["candidates"][0]["value"], "value-0");
            assert_eq!(parsed["candidates"][1]["label"], "label-1");
            assert_eq!(parsed["candidates"][0]["size"], 0);
        }

        #[test]
        fn decode_single_accepts_in_range_and_cancels_otherwise() {
            assert_eq!(decode_single(0, 3), Selection::Selected(0));
            assert_eq!(decode_single(2, 3), Selection::Selected(2));
            assert_eq!(decode_single(-1, 3), Selection::Cancelled);
            assert_eq!(decode_single(3, 3), Selection::Cancelled);
        }

        #[test]
        fn decode_many_returns_sorted_deduped_indexes() {
            assert_eq!(
                decode_many(3, &[2, 0, 2], 3),
                SelectionList::Selected(vec![0, 2])
            );
        }

        #[test]
        fn decode_many_clamps_count_above_written_capacity() {
            // The host claims more than the buffer holds; only the buffered slots are trusted.
            assert_eq!(
                decode_many(5, &[1, 0], 3),
                SelectionList::Selected(vec![0, 1])
            );
        }

        #[test]
        fn decode_many_drops_out_of_range_indexes() {
            assert_eq!(decode_many(2, &[1, 9], 3), SelectionList::Selected(vec![1]));
        }

        #[test]
        fn decode_many_cancels_on_negative_count() {
            assert_eq!(decode_many(-1, &[0, 1], 3), SelectionList::Cancelled);
        }

        #[test]
        fn decode_many_cancels_on_empty_selection() {
            assert_eq!(decode_many(0, &[0, 0], 3), SelectionList::Cancelled);
            // All indices out of range collapse to an empty, hence cancelled, result.
            assert_eq!(decode_many(2, &[7, 8], 3), SelectionList::Cancelled);
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm_host_prompt {
    use std::sync::Arc;

    use rom_weaver_core::{PromptCandidate, Selection, SelectionList, SelectionPrompter};
    use tracing::trace;

    use super::wasm_host_prompt_protocol::{decode_many, decode_single, serialize_request};

    #[link(wasm_import_module = "env")]
    unsafe extern "C" {
        fn rom_weaver_host_select(request_ptr: *const u8, request_len: usize) -> i32;
        /// Multi-select counterpart. The host fills `out_indices` (a caller-owned `u32` buffer of
        /// `out_capacity` slots) with the chosen 0-based indices and returns the count written, or a
        /// negative value to cancel. The host MUST write no more than `out_capacity` indices.
        fn rom_weaver_host_select_many(
            request_ptr: *const u8,
            request_len: usize,
            out_indices: *mut u32,
            out_capacity: usize,
        ) -> i32;
    }

    /// Prompter that delegates list selection to the browser host. Confirmation
    /// prompts are declined; only candidate selection is interactive.
    pub struct WasmHostPrompter;

    impl SelectionPrompter for WasmHostPrompter {
        fn select(&self, heading: &str, candidates: &[PromptCandidate]) -> Selection {
            let request = serialize_request("single", heading, candidates);
            let bytes = request.as_bytes();
            trace!(
                heading,
                candidate_count = candidates.len(),
                mode = "single",
                "wasm host select request serialized"
            );
            // SAFETY: the pointer and length describe a live byte slice for the duration of the
            // call; the host reads it synchronously before returning.
            let selected = unsafe { rom_weaver_host_select(bytes.as_ptr(), bytes.len()) };
            trace!(selected, "wasm host select returned");
            decode_single(selected, candidates.len())
        }

        fn select_many(&self, heading: &str, candidates: &[PromptCandidate]) -> SelectionList {
            if candidates.is_empty() {
                return SelectionList::Cancelled;
            }
            let request = serialize_request("many", heading, candidates);
            let bytes = request.as_bytes();
            // The host can return at most one index per candidate, so the candidate count bounds the
            // output buffer. A pre-zeroed Vec gives the host a stable, owned region to write into.
            let mut out_indices = vec![0u32; candidates.len()];
            trace!(
                heading,
                candidate_count = candidates.len(),
                mode = "many",
                "wasm host select_many request serialized"
            );
            // SAFETY: the request slice is live for the call; `out_indices` owns `candidates.len()`
            // contiguous `u32` slots, exactly the capacity passed to the host, which writes only
            // within that bound before returning.
            let written = unsafe {
                rom_weaver_host_select_many(
                    bytes.as_ptr(),
                    bytes.len(),
                    out_indices.as_mut_ptr(),
                    out_indices.len(),
                )
            };
            trace!(written, "wasm host select_many returned");
            let resolved = decode_many(written, &out_indices, candidates.len());
            trace!(selected = ?resolved, "wasm host select_many resolved indexes");
            resolved
        }

        fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
            false
        }
    }

    pub fn prompter() -> Arc<dyn SelectionPrompter> {
        Arc::new(WasmHostPrompter)
    }
}

/// Entrypoint for headless callers (wasm). Always emits the JSON event stream. On wasm it routes
/// interactive selection back to the browser host; elsewhere it never prompts.
pub fn run_request(request: RomWeaverRunRequest, stdout_is_tty: bool) -> ExitCode {
    let output = request.output;
    let dry_run = request.dry_run;
    #[cfg(target_arch = "wasm32")]
    let prompter: Arc<dyn SelectionPrompter> = wasm_host_prompt::prompter();
    #[cfg(not(target_arch = "wasm32"))]
    let prompter: Arc<dyn SelectionPrompter> = Arc::new(rom_weaver_core::NoninteractivePrompter);
    run_command(
        request.command.with_current_name(),
        RunCommandOptions {
            dry_run,
            ..RunCommandOptions::from_output(output, stdout_is_tty)
        },
        Arc::new(JsonProgressSink),
        prompter,
    )
}

/// [`run_request`] for the save module. It links no container, patch, or checksum command.
/// Save commands never ask for a selection, so it takes no prompter.
pub fn run_save_request(request: SaveRunRequest) -> ExitCode {
    let SaveRunCommand::Save(command) = request.command;
    let options = RunCommandOptions {
        dry_run: request.dry_run,
        ..RunCommandOptions::from_output(request.output, false)
    };
    start_command(CliApp::save_command_name(&command), &command, &options);
    let app = CliApp::new_for_saves(
        Arc::new(TimingProgressSink::new(Arc::new(DiagnosticProgressSink {
            inner: Arc::new(JsonProgressSink),
        }))),
        Arc::new(rom_weaver_core::NoninteractivePrompter),
        options.emit_progress_events,
        options.interactive_selection_enabled,
        options.assume_yes,
        options.dry_run,
    );
    ExitCode::from(app.run_save_command(command).exit_code)
}

/// Run one command with caller-provided terminal IO. The front-end injects the `reporter` (JSON or
/// a human renderer) and the `prompter` (stdin-backed or non-interactive), so this crate stays free
/// of presentation concerns.
pub fn run_command(
    command: Commands,
    options: RunCommandOptions,
    reporter: Arc<dyn ProgressSink>,
    prompter: Arc<dyn SelectionPrompter>,
) -> ExitCode {
    ExitCode::from(run_command_outcome(command, options, reporter, prompter).exit_code)
}

/// Like [`run_command`] but returns the full [`AppRunOutcome`] so callers that
/// chain commands (for example `apply --tui`, which applies then writes a
/// weave) can gate on success. Logging init is idempotent across calls.
pub fn run_command_outcome(
    command: Commands,
    options: RunCommandOptions,
    reporter: Arc<dyn ProgressSink>,
    prompter: Arc<dyn SelectionPrompter>,
) -> AppRunOutcome {
    start_command(CliApp::command_name(&command), &command, &options);
    let reporter = Arc::new(DiagnosticProgressSink { inner: reporter });
    RomWeaverApp::run(
        command,
        AppRunOptions {
            emit_progress_events: options.emit_progress_events,
            interactive_selection_enabled: options.interactive_selection_enabled,
            assume_yes: options.assume_yes,
            dry_run: options.dry_run,
        },
        reporter,
        prompter,
    )
}

/// Sets up logging, then logs the command and its options.
fn start_command(
    command_name: &str,
    command: &(impl Serialize + std::fmt::Debug),
    options: &RunCommandOptions,
) {
    init_logging(options.log_level, options.dep_trace, options.json);
    info!(
        command = command_name,
        version = rom_weaver_core::app_version().unwrap_or("unknown"),
        dry_run = options.dry_run,
        interactive = options.interactive_selection_enabled,
        "starting command"
    );
    log_command_options(command);
    debug!(
        json = options.json,
        emit_progress_events = options.emit_progress_events,
        log_level = ?options.log_level,
        command = ?command,
        "running rom-weaver command"
    );
}

fn log_command_options(command: &impl Serialize) {
    if !tracing::enabled!(tracing::Level::INFO) {
        return;
    }
    let Ok(mut args) = serde_json::to_value(command) else {
        return;
    };
    while let Some(nested) = args.get_mut("args") {
        args = nested.take();
    }
    for option in [
        "input", "inputs", "original", "modified", "patches", "weave", "output", "format", "algo",
        "threads",
    ] {
        let Some(value) = args.get(option).filter(|value| !value.is_null()) else {
            continue;
        };
        if value.as_array().is_some_and(Vec::is_empty) {
            continue;
        }
        // Render strings bare: `Value`'s Display is JSON, which would quote the
        // text and double every backslash in a Windows path.
        let rendered = match value {
            serde_json::Value::String(text) => text.clone(),
            other => other.to_string(),
        };
        info!(option, value = %rendered, "using command option");
    }
}

struct DiagnosticProgressSink {
    inner: Arc<dyn ProgressSink>,
}

impl ProgressSink for DiagnosticProgressSink {
    fn emit(&self, event: ProgressEvent) {
        if !matches!(
            event.status,
            OperationStatus::Pending | OperationStatus::Running
        ) {
            #[cfg(not(target_arch = "wasm32"))]
            let elapsed = event.elapsed_ms.map(crate::render::format_elapsed_ms);
            #[cfg(target_arch = "wasm32")]
            let elapsed: Option<String> = None;
            info!(
                command = %event.command,
                stage = %event.stage,
                format = event.format.as_deref(),
                status = ?event.status,
                effective_threads = event.effective_threads,
                thread_fallback_reason = event.thread_fallback_reason.as_deref(),
                elapsed_ms = event.elapsed_ms,
                elapsed = elapsed.as_deref(),
                "completed operation"
            );
        }
        self.inner.emit(event);
    }
}

const APP_LOG_TARGETS: &str = "rom_weaver_app,rom_weaver_core,rom_weaver_containers,rom_weaver_patches,rom_weaver_checksum,rom_weaver_save";
const DEP_TRACE_FILTER: &str = "nod=trace";

fn log_filter_spec(
    log_level: Option<LogLevel>,
    dep_trace: bool,
    configured_filter: Option<String>,
) -> Option<String> {
    let mut directives = Vec::new();
    if let Some(log_level) = log_level {
        if log_level == LogLevel::Off {
            directives.push("off".to_string());
        } else {
            directives.push(
                APP_LOG_TARGETS
                    .split(',')
                    .map(|target| format!("{target}={}", log_level.filter_name()))
                    .collect::<Vec<_>>()
                    .join(","),
            );
        }
    } else if let Some(configured_filter) = configured_filter {
        directives.push(configured_filter);
    } else if dep_trace {
        // Keep application warnings visible while dependency tracing is enabled.
        directives.push("warn".to_string());
    }
    if dep_trace {
        directives.push(DEP_TRACE_FILTER.to_string());
    }
    (!directives.is_empty()).then(|| directives.join(","))
}

fn configured_trace_filter() -> Option<String> {
    std::env::var("ROM_WEAVER_LOG")
        .ok()
        .and_then(trim_non_empty)
        .or_else(|| std::env::var("RUST_LOG").ok().and_then(trim_non_empty))
}

#[cfg(not(target_arch = "wasm32"))]
fn init_logging(log_level: Option<LogLevel>, dep_trace: bool, json_mode: bool) {
    static TRACE_LOGGING_INIT: OnceLock<()> = OnceLock::new();
    TRACE_LOGGING_INIT.get_or_init(|| {
        let configured = configured_trace_filter();
        let developer_diagnostics = matches!(log_level, Some(LogLevel::Debug | LogLevel::Trace))
            || (log_level.is_none() && configured.is_some())
            || dep_trace;
        let filter_spec = log_filter_spec(log_level, dep_trace, configured);

        let Some(filter_spec) = filter_spec else {
            return;
        };

        let filter = match filter_spec.parse::<Targets>() {
            Ok(filter) => filter,
            Err(error) => {
                let message = format!("invalid log filter `{filter_spec}` ({error}); using off");
                if json_mode {
                    crate::render::write_stderr(format_args!(
                        "{}\n",
                        json!({
                            "level": "WARN",
                            "target": "rom_weaver_app",
                            "fields": { "message": message },
                        })
                    ));
                } else {
                    crate::render::write_stderr(format_args!(
                        "warning: {}\n",
                        crate::render::display_text(&message)
                    ));
                }
                Targets::default()
            }
        };

        if json_mode {
            let _ = tracing_subscriber::registry()
                .with(filter)
                .with(
                    fmt::layer()
                        .json()
                        .with_ansi(false)
                        .with_writer(|| NativeLogWriter),
                )
                .try_init();
        } else if developer_diagnostics {
            let _ = tracing_subscriber::registry()
                .with(filter)
                .with(
                    fmt::layer()
                        .with_ansi(false)
                        .with_writer(|| NativeLogWriter)
                        .compact(),
                )
                .try_init();
        } else {
            let _ = tracing_subscriber::registry()
                .with(filter)
                .with(
                    fmt::layer()
                        .without_time()
                        .with_target(false)
                        .with_ansi(false)
                        .with_writer(|| NativeLogWriter)
                        .compact(),
                )
                .try_init();
        }
    });
}

#[cfg(not(target_arch = "wasm32"))]
struct NativeLogWriter;

#[cfg(not(target_arch = "wasm32"))]
impl Write for NativeLogWriter {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        let record = String::from_utf8_lossy(buffer);
        let (message, newline) = record
            .strip_suffix('\n')
            .map_or((record.as_ref(), ""), |message| (message, "\n"));
        let message = crate::render::display_text(message);
        crate::render::with_progress_suspended(|| {
            io::stderr().write_all(format!("{message}{newline}").as_bytes())
        })?;
        Ok(buffer.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        io::stderr().flush()
    }
}

#[cfg(target_arch = "wasm32")]
fn init_logging(log_level: Option<LogLevel>, dep_trace: bool, _json_mode: bool) {
    static TRACE_LOGGING_INIT: OnceLock<()> = OnceLock::new();
    TRACE_LOGGING_INIT.get_or_init(|| {
        let Some(filter_spec) = log_filter_spec(log_level, dep_trace, configured_trace_filter())
        else {
            return;
        };
        let filter = match filter_spec.parse::<Targets>() {
            Ok(filter) => filter,
            Err(error) => {
                eprintln!("warning: invalid log filter `{filter_spec}` ({error}); using off");
                Targets::default()
            }
        };
        let _ = tracing_subscriber::registry()
            .with(filter)
            .with(
                fmt::layer()
                    .with_ansi(false)
                    .with_writer(io::stderr)
                    .compact(),
            )
            .try_init();
    });
}

fn trim_non_empty(value: String) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Progress sink that serializes each event to a stdout JSON line. Used by the wasm entrypoint
/// (whose worker parses the JSON stream) and by the native CLI's `--json` mode. Human-readable
/// rendering lives in the native `render` module and the webapp.
pub struct JsonProgressSink;

impl ProgressSink for JsonProgressSink {
    fn emit(&self, event: ProgressEvent) {
        match serde_json::to_string(&event) {
            Ok(serialized) => {
                #[cfg(not(target_arch = "wasm32"))]
                crate::stdout_output::write(format_args!("{serialized}\n"));
                #[cfg(target_arch = "wasm32")]
                {
                    println!("{serialized}");
                    let _ = io::Write::flush(&mut io::stdout());
                }
            }
            Err(error) => {
                #[cfg(not(target_arch = "wasm32"))]
                crate::render::write_stderr(format_args!(
                    "failed to serialize progress event: {error}\n"
                ));
                #[cfg(target_arch = "wasm32")]
                eprintln!("failed to serialize progress event: {error}");
            }
        }
    }
}

struct TimingProgressSink {
    inner: Arc<dyn ProgressSink>,
    started_at: Instant,
}

impl TimingProgressSink {
    fn new(inner: Arc<dyn ProgressSink>) -> Self {
        Self {
            inner,
            started_at: Instant::now(),
        }
    }

    fn elapsed_ms(&self) -> u32 {
        self.started_at.elapsed().as_millis().min(u32::MAX as u128) as u32
    }
}

impl ProgressSink for TimingProgressSink {
    fn emit(&self, mut event: ProgressEvent) {
        event.elapsed_ms.get_or_insert_with(|| self.elapsed_ms());
        self.inner.emit(event);
    }
}

struct CliApp {
    reporter: Arc<dyn ProgressSink>,
    prompter: Arc<dyn SelectionPrompter>,
    emit_progress_events: bool,
    interactive_selection_enabled: bool,
    assume_yes: bool,
    dry_run: bool,
    containers: ContainerRegistry,
    patches: PatchRegistry,
    checksum: NativeChecksumEngine,
    extraction_warnings: std::sync::Mutex<Vec<String>>,
}

const MAX_NESTED_EXTRACT_DEPTH: usize = 8;
const MAX_NESTED_EXTRACT_ARCHIVES: usize = 256;
const NDS_HEADER_TOTAL_BYTES: usize = 0x1000;
const NDS_HEADER_UNIT_CODE_OFFSET: usize = 0x12;
const NDS_HEADER_NTR_ROM_SIZE_OFFSET: usize = 0x80;
const NDS_HEADER_HEADER_SIZE_OFFSET: usize = 0x84;
const NDS_HEADER_LOGO_OFFSET: usize = 0x0C0;
const NDS_HEADER_LOGO_LENGTH: usize = 156;
const NDS_HEADER_LOGO_CRC_OFFSET: usize = 0x15C;
const NDS_HEADER_CRC_OFFSET: usize = 0x15E;
const NDS_HEADER_NTR_TWL_ROM_SIZE_OFFSET: usize = 0x210;
const NDS_DOWNLOAD_PLAY_CERT_MAGIC: [u8; 2] = [0x61, 0x63];
const NDS_DOWNLOAD_PLAY_CERT_SIZE_BYTES: u64 = 0x88;
const TRIM_BINARY_SCAN_CHUNK_BYTES: usize = 128 * 1024;
const XISO_TRIM_TEMP_SUFFIX: &str = "rom-weaver-trim-xiso.tmp";

type XisoTrimSourceDevice = XdvdfsOffsetWrapper<BufReader<File>, io::Error>;
type XisoTrimSourceFilesystem = XdvdfsFilesystem<io::Error, XisoTrimSourceDevice>;

#[derive(Default)]
struct XisoMeasuredLengthSink {
    output_len: u64,
}

impl XisoMeasuredLengthSink {
    const fn output_len(&self) -> u64 {
        self.output_len
    }
}

impl XdvdfsBlockDeviceWrite<io::Error> for XisoMeasuredLengthSink {
    fn write(&mut self, offset: u64, buffer: &[u8]) -> std::result::Result<(), io::Error> {
        let end = offset
            .checked_add(buffer.len() as u64)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "xiso output overflow"))?;
        self.output_len = self.output_len.max(end);
        Ok(())
    }

    fn len(&mut self) -> std::result::Result<u64, io::Error> {
        Ok(self.output_len)
    }
}

struct NdsTrimPlan {
    trimmed_size: u64,
    dsi_mode: bool,
    preserved_download_play_cert: bool,
}

struct NdsTrimOutcome {
    original_size: u64,
    result_size: u64,
    output_path: PathBuf,
    mode: &'static str,
    preserved_download_play_cert: bool,
    already_target_size: bool,
    revert_supported: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct TrimSource {
    path: PathBuf,
    kind: TrimInputKind,
    /// When the trim payload was extracted from an archive, the original archive path. Used to
    /// place side-by-side output next to the archive and to drive `--in-place` repacking.
    archive_origin: Option<PathBuf>,
    /// For `--in-place` archive inputs, the temp directory holding the archive's full extracted
    /// contents. The trimmed ROM is written back here and the directory is recompressed over the
    /// original archive. `None` for direct files and side-by-side archive output.
    repack_root: Option<PathBuf>,
}

/// Shared options threaded through trim input collection so archive payloads can be auto-extracted
/// and filtered to trim-supported types.
#[derive(Clone, Copy)]
struct TrimCollectOptions<'a> {
    recursive: bool,
    rom_filter: bool,
    no_extract: bool,
    in_place: bool,
    selection: &'a RefCell<TrimSelection>,
    context: &'a OperationContext,
}

/// The `--select` picks among the ROMs inside the archives trim opens, and what they reached.
struct TrimSelection {
    matcher: SelectionMatcher,
    opened_archive: bool,
    /// Trim-eligible members no pattern picked.
    passed_over: usize,
}

impl TrimSelection {
    fn new(select: &[String]) -> Self {
        Self {
            matcher: SelectionMatcher::new(select),
            opened_archive: false,
            passed_over: 0,
        }
    }

    /// Whether the member `path`, extracted under `root`, is one to trim.
    fn takes(&mut self, path: &Path, root: &Path) -> bool {
        let member = path.strip_prefix(root).unwrap_or(path);
        let taken = self.matcher.matches(&member.to_string_lossy());
        if !taken {
            self.passed_over += 1;
        }
        taken
    }
}

/// Inputs trim collected but did not trim. `unsupported` counts every skipped item;
/// `gamecube_wii` counts the GameCube/Wii discs among them (top-level or inside archives) so
/// the report can point at `rom-weaver compress`.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
struct TrimSkips {
    unsupported: usize,
    gamecube_wii: usize,
}

impl TrimSkips {
    fn skip_unsupported(&mut self) {
        self.unsupported = self.unsupported.saturating_add(1);
    }

    fn skip_gamecube_wii(&mut self) {
        self.skip_unsupported();
        self.gamecube_wii = self.gamecube_wii.saturating_add(1);
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum TrimOperation {
    Trim,
    Revert,
}

impl TrimOperation {
    const fn stage(self) -> &'static str {
        "trim"
    }

    const fn running_label(self, dry_run: bool) -> &'static str {
        match (self, dry_run) {
            (Self::Trim, false) => "trimming",
            (Self::Trim, true) => "simulating trim for",
            (Self::Revert, false) => "reverting trim for",
            (Self::Revert, true) => "simulating trim revert for",
        }
    }

    const fn summary_label(self, dry_run: bool) -> &'static str {
        match (self, dry_run) {
            (Self::Trim, false) => "trim complete",
            (Self::Trim, true) => "trim simulation complete",
            (Self::Revert, false) => "trim revert complete",
            (Self::Revert, true) => "trim revert simulation complete",
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum TrimInputKind {
    NdsFamily,
    Gba,
    ThreeDs,
    Xiso,
}

/// Path-recognized trim extensions (lowercase, no dot) and the kind each selects.
/// `xiso` kinds match the whole file name suffix (`game.xiso.iso`); the rest match
/// the final extension.
const TRIM_PATH_EXTENSIONS: &[(&str, TrimInputKind)] = &[
    ("nds", TrimInputKind::NdsFamily),
    ("dsi", TrimInputKind::NdsFamily),
    ("srl", TrimInputKind::NdsFamily),
    ("gba", TrimInputKind::Gba),
    ("3ds", TrimInputKind::ThreeDs),
    ("cci", TrimInputKind::ThreeDs),
    ("cxi", TrimInputKind::ThreeDs),
    ("xiso", TrimInputKind::Xiso),
    ("xiso.iso", TrimInputKind::Xiso),
];

/// Extensions trim accepts only after sniffing the file's contents (an Xbox `.iso`).
const TRIM_CONTENT_SNIFFED_EXTENSIONS: &[&str] = &["iso"];

/// Extensions (lowercase, no dot) used only by GameCube/Wii disc images, so trim counts an archive
/// member with one of them as a disc without extracting it.
const GAMECUBE_WII_DISC_EXTENSIONS: &[&str] = &["gcm", "gcz", "rvz", "tgc", "wbfs", "wia"];

/// Disc container extensions that never hold a trim-eligible ROM. CHD and CSO are absent: either
/// can store an Xbox XISO.
const TRIM_NON_ARCHIVE_DISC_EXTENSIONS: &[&str] = &["nfs", "pbp"];

/// Every extension (lowercase, no dot) a trim input can carry, for the web UI's
/// supported-files list: path-recognized, then content-sniffed.
pub fn trim_input_extensions() -> Vec<&'static str> {
    TRIM_PATH_EXTENSIONS
        .iter()
        .map(|(extension, _)| *extension)
        .chain(TRIM_CONTENT_SNIFFED_EXTENSIONS.iter().copied())
        .collect()
}

impl TrimInputKind {
    fn from_path(path: &Path) -> Option<Self> {
        let file_name = path.file_name()?.to_string_lossy().to_ascii_lowercase();
        for (extension, kind) in TRIM_PATH_EXTENSIONS {
            if *kind == Self::Xiso && file_name.ends_with(&format!(".{extension}")) {
                return Some(*kind);
            }
        }

        let path_extension = path.extension()?.to_string_lossy();
        TRIM_PATH_EXTENSIONS
            .iter()
            .find(|(extension, kind)| {
                *kind != Self::Xiso && path_extension.eq_ignore_ascii_case(extension)
            })
            .map(|(_, kind)| *kind)
    }

    const fn mode_label(self) -> &'static str {
        match self {
            Self::NdsFamily => "nds",
            Self::Gba => "gba",
            Self::ThreeDs => "3ds",
            Self::Xiso => "xiso",
        }
    }

    /// What a trim output of this kind is called in an error message.
    const fn output_subject(self) -> &'static str {
        match self {
            Self::NdsFamily => "NDS/DSi ROMs",
            Self::Gba => "GBA ROMs",
            Self::ThreeDs => "3DS ROMs",
            Self::Xiso => "Xbox XISO discs",
        }
    }

    /// The container format a trim writes straight to its destination, with no packing step:
    /// an XISO rebuild is an XISO.
    const fn direct_output_format(self) -> Option<&'static str> {
        match self {
            Self::Xiso => Some("xiso"),
            Self::NdsFamily | Self::Gba | Self::ThreeDs => None,
        }
    }

    /// The container formats a trimmed file of this kind can be packed into. Archives take any
    /// kind; Z3DS is for 3DS ROMs. An XISO is not storable as CHD, so it is not packable there.
    const fn packable_output_formats(self) -> &'static [&'static str] {
        match self {
            Self::NdsFamily | Self::Gba => &["zip", "7z"],
            Self::ThreeDs => &["zip", "7z", "z3ds"],
            Self::Xiso => &["zip", "7z"],
        }
    }

    const fn default_padding_byte(self) -> u8 {
        match self {
            // Without a footer, restore GBA and 3DS padding using the conventional 0xFF fill.
            Self::ThreeDs | Self::Gba => 0xFF,
            Self::NdsFamily | Self::Xiso => 0x00,
        }
    }
}

#[derive(Clone, Debug)]
struct ChecksumExtractCandidate {
    source: PathBuf,
    display_name: String,
    ignored: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum ProfileCodecKind {
    Standard,
    Zstd,
    NoLevel,
}

#[derive(Clone, Debug)]
struct PatchApplyCompressionOptions {
    enabled: bool,
    requested_format: Option<String>,
    codec: Option<String>,
    level: Option<i32>,
    level_explicit: bool,
    profile: CompressionLevelProfile,
}

#[derive(Clone, Debug)]
struct PatchApplyCompressionPlan {
    format: String,
    codec: Option<String>,
    level: Option<i32>,
    output_path: PathBuf,
    extension_appended: bool,
    overwrite: bool,
    note: String,
    warning: Option<String>,
}

/// Outcome of resolving an output format from an explicit flag and/or the output extension. Used
/// for both container formats ([`CliApp::resolve_container_output_format`]) and patch formats
/// ([`CliApp::resolve_patch_create_format`]).
#[derive(Clone, Debug)]
struct FormatResolution {
    format: String,
    note: String,
    warning: Option<String>,
}

struct PatchApplyFinalizeResult {
    repaired_profiles: Vec<&'static str>,
    repair_warning: Option<String>,
}

#[derive(Debug)]
struct HeaderRepairOutcome {
    repaired_profiles: Vec<&'static str>,
    matched_without_changes: Vec<&'static str>,
    /// Set for an N64 ROM whose boot chip the checksum repair cannot compute.
    unsupported_n64_cic: Option<N64Cic>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum HeaderRepairStatus {
    NotMatched,
    MatchedNoChange,
    Repaired,
    UnsupportedN64Cic(N64Cic),
}

/// Which N64 byte order a patch should see. `Auto` matches the patch's required
/// source CRC32 against the three byte-order checksum variants; `Keep` leaves
/// the current chain bytes untouched. Concrete modes are explicit overrides.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum PatchN64ByteOrderMode {
    #[default]
    Auto,
    Keep,
    BigEndian,
    LittleEndian,
    ByteSwapped,
}

impl PatchN64ByteOrderMode {
    const fn id(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Keep => "keep",
            Self::BigEndian => "big-endian",
            Self::LittleEndian => "little-endian",
            Self::ByteSwapped => "byte-swapped",
        }
    }

    const fn target(self) -> Option<N64ByteOrder> {
        match self {
            Self::Auto | Self::Keep => None,
            Self::BigEndian => Some(N64ByteOrder::BigEndian),
            Self::LittleEndian => Some(N64ByteOrder::LittleEndian),
            Self::ByteSwapped => Some(N64ByteOrder::ByteSwapped),
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct N64ByteOrderTransform {
    from: N64ByteOrder,
    to: N64ByteOrder,
}

/// Which bytes a patch consumes. `Auto` chooses headered or headerless bytes for each chain step
/// from the patch's own source checksum, falling back to the patch's record layout when it has no
/// checksum to offer.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum PatchApplyHeaderMode {
    Keep,
    Strip,
    #[default]
    Auto,
}

/// Whether a detected ROM header appears on output. `Auto` restores required format headers and
/// drops optional copier headers; `Strip` always removes one.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum PatchApplyOutputHeaderMode {
    Keep,
    Strip,
    #[default]
    Auto,
}

/// Payload class kept during automatic container extraction. `--filter rom`
/// keeps ROM-like candidates, `--filter patch` keeps patch-like candidates;
/// the flag is repeatable and comma-separable so both may be requested. An
/// empty filter list means "no class filter" (keep everything).
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum FilterKind {
    Rom,
    Patch,
}

/// Where a `.zip` or folder `playlist` output puts the playlist and discs, matching what each
/// frontend expects of a multi-disc game.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum PlaylistLayout {
    /// `<game>.m3u` beside the discs (RetroArch, Batocera, Recalbox)
    #[default]
    Flat,
    /// A `<game>` folder holding `<game>.m3u` and the discs (MinUI, muOS)
    Folder,
    /// A `<game>.m3u` folder holding `<game>.m3u` and the discs (ES-DE, RetroDECK)
    M3uFolder,
    /// `<game>.m3u` beside one folder per disc (igir)
    DiscFolders,
}

#[path = "command_dispatch.rs"]
mod command_dispatch;

#[path = "dry_run.rs"]
mod dry_run;

#[path = "probe_command.rs"]
mod probe_command;

#[path = "extract_command.rs"]
mod extract_command;

#[path = "checksum_command.rs"]
mod checksum_command;

#[path = "identify_command.rs"]
mod identify_command;
pub use identify_command::{
    IdentifyComponent, IdentifyDatabaseInfo, IdentifyEvidence, IdentifyLookupResult, IdentifyMedia,
    IdentifyProvenance, IdentifyResult, IdentifyStatus, IdentifyTitleMatch,
};

#[path = "identify_name_search.rs"]
mod identify_name_search;

mod identify_title_search;

mod identify_hack_links;
pub use identify_hack_links::{IdentifyHackLink, IdentifyHackLinkKind};
pub use identify_title_search::{IdentifyTitleSearchMatch, IdentifyTitleSearchResult};

#[cfg(not(target_arch = "wasm32"))]
mod builtin_data;

#[path = "identify_builtin.rs"]
mod identify_builtin;

#[path = "identify_database.rs"]
mod identify_database;

#[path = "playlist.rs"]
mod playlist;

#[path = "msu1.rs"]
mod msu1;
#[path = "relocate.rs"]
mod relocate;
#[path = "rename.rs"]
mod rename;
pub use msu1::{Msu1PackPlan, Msu1PlannedFile, Msu1TrackProblem};

#[path = "lpl.rs"]
mod lpl;
pub use lpl::{RetroArchPlaylist, RetroArchPlaylistItem};
mod rom_header_info;
pub use rom_header_info::{RomHeaderChecksum, RomHeaderField, RomHeaderInfo, RomRemovableHeader};
mod rom_header_tools;

#[path = "ingest_command.rs"]
mod ingest_command;
pub use ingest_command::{IngestKind, IngestResult, IngestRomAsset, PatchDescriptor};
pub use playlist::{PlaylistBundleFile, PlaylistDryRunPlan, PlaylistPlannedDisc, PlaylistRename};

#[path = "source_resolution.rs"]
mod source_resolution;
use source_resolution::*;

#[path = "checksum_streaming.rs"]
mod checksum_streaming;

#[path = "checksum_variants.rs"]
mod checksum_variants;

#[path = "selection_resolution.rs"]
mod selection_resolution;

#[path = "output_details.rs"]
mod output_details;

mod command_result_details;
pub use command_result_details::CommandResultDetails;

#[path = "extract_progress.rs"]
mod extract_progress;
use extract_progress::*;
pub use extract_progress::{ExtractStepDetails, ExtractedFileEntry};

#[path = "compress_trim_batch.rs"]
mod compress_trim_batch;

#[cfg(not(target_arch = "wasm32"))]
mod convert_command;
#[cfg(not(target_arch = "wasm32"))]
mod convert_iso;
#[cfg(not(target_arch = "wasm32"))]
mod convert_patch;
#[cfg(not(target_arch = "wasm32"))]
mod convert_sheet_select;

// Pure planning (no threads/fs), so it compiles on wasm too - the browser calls `plan-extract-batch`
// to schedule its multi-worker pool with the same Rust policy the native executor uses.
#[path = "extract_batch_plan.rs"]
mod extract_batch_plan;

// Native-only: the executor spawns OS threads (`std::thread::scope`) per job.
// The browser uses the shared planner with its command worker pool.
#[cfg(not(target_arch = "wasm32"))]
#[path = "extract_batch.rs"]
mod extract_batch;

#[path = "cheat_command.rs"]
mod cheat_command;
#[cfg(not(target_arch = "wasm32"))]
mod cheat_database;
#[cfg(not(target_arch = "wasm32"))]
mod cheat_resolution;
mod cheats;
mod cheats_apply;
pub use cheat_command::{CheatCommandResult, CheatPatchSnapshot};
pub use cheats::{
    CheatKind, CheatRecord, CheatResolution, CheatSystem, CheatTarget, CheatWrite,
    CheatWriteConflict, ClassifiedCheatRecord,
};
pub mod dcp;
pub mod gdrom;
mod patch_apply;
mod patch_apply_dcp;
mod patch_apply_disc;
mod patch_basis_decision;
#[path = "patch_commands.rs"]
mod patch_commands;
mod patch_create;
mod patch_n64_order_decision;
mod patch_validate;
mod tools;
pub use patch_commands::{PatchCreateFormatPolicyMetadata, patch_create_format_policy_metadata};

#[path = "patch_filename_checksum.rs"]
mod patch_filename_checksum;
use patch_filename_checksum::{embed_checksum_in_filename, parse_filename_requirements};

#[cfg(not(target_arch = "wasm32"))]
mod weave_cheats;
mod weave_schema;
pub use weave_schema::{
    RomWeaverWeave, WEAVE_JSON_SCHEMA, WEAVE_JSON_SCHEMA_URL, WEAVE_VERSION, WeaveCheatEntry,
    WeaveCheckState, WeaveChecks, WeaveOutput, WeavePatchEntry, WeavePatchInput, WeaveRom,
};

mod patch_plan;
pub use patch_plan::{
    OutputEnforceableEntry, PatchBasisMode, PatchBasisSource, PatchInputBasis, PatchInputMatch,
    PatchInputVerdict, PatchPlanVerdict, PatchValidationPlan,
};

mod weave_parse;
pub use weave_parse::{BUNDLE_BASE_FILE_NAME, WEAVE_BASE_FILE_NAME};

/// Production weave parsing seam for the owned fuzz harness only.
#[cfg(feature = "fuzzing")]
pub fn parse_weave_for_fuzzing(bytes: &[u8]) -> Result<RomWeaverWeave> {
    weave_parse::parse_weave_bytes(bytes)
}

mod weave_load;

mod weave_apply;

#[cfg(not(target_arch = "wasm32"))]
mod download;

#[cfg(not(target_arch = "wasm32"))]
mod weave_download;

mod weave_command;
pub use weave_command::{WeaveParseResult, WeavePatchSource, WeaveSourceKind, WeaveSourceRef};

mod weave_create;
pub use weave_create::WeaveCreateResult;

pub use self::{
    RomWeaverWeave as RomWeaverBundle, WEAVE_VERSION as BUNDLE_VERSION,
    WeaveCheatEntry as BundleCheatEntry, WeaveCheckState as BundleCheckState,
    WeaveChecks as BundleChecks, WeaveCommands as BundleCommands,
    WeaveCreateCommand as BundleCreateCommand, WeaveCreatePatchSpec as BundleCreatePatchSpec,
    WeaveCreateResult as BundleCreateResult, WeaveOutput as BundleOutput,
    WeaveParseCommand as BundleParseCommand, WeaveParseResult as BundleParseResult,
    WeavePatchEntry as BundlePatchEntry, WeavePatchInput as BundlePatchInput,
    WeavePatchSource as BundlePatchSource, WeaveRom as BundleRom,
    WeaveSourceKind as BundleSourceKind, WeaveSourceRef as BundleSourceRef,
};

#[cfg(feature = "fuzzing")]
pub use parse_weave_for_fuzzing as parse_bundle_for_fuzzing;

mod command_args;
#[cfg(not(target_arch = "wasm32"))]
pub use command_args::ConvertCommand;
pub use command_args::{
    ArchiveSelectionArgs, ChdVerifyCommand, CheatAction, CheatCommand, CheatListArgs,
    CheatSelectionArgs, CheatSubcommand, ChecksumCommand, CompressCommand, ExtractCommand,
    HeaderAddCommand, HeaderCommonArgs, HeaderRemoveCommand, HeaderRepairCommand, IdentifyCommand,
    IdentifyDatabaseCommands, IdentifyDatabaseDirCommand, IdentifyDatabaseGroupCommand,
    IdentifyDatabaseImportCommand, IdentifyDatabaseInstallCommand, IdentifyDatabaseSystemCommand,
    IdentifyDatabaseUpdateCommand, IdentifySubcommands, IngestCommand, LplCommand, LplOptions,
    Msu1Command, N64ByteOrderCommand, PATCH_APPLY_ABOUT, PATCH_APPLY_AFTER_HELP,
    PATCH_APPLY_AFTER_LONG_HELP, PATCH_APPLY_HELP_TEMPLATE, PATCH_APPLY_LONG_ABOUT,
    PatchApplyCommand, PatchCreateCommand, PatchValidateCommand, PlanExtractBatchCommand,
    PlaylistCommand, PpfUndoCommand, ProbeCommand, RecipeRom, RecipeRomChecks, RenameCommand,
    SaveConvertCommand, SaveCreateCommand, SaveDetectionArgs, SaveExportSchemaCommand,
    SaveGetCommand, SaveIdentifyCommand, SaveInspectCommand, SaveListGamesCommand, SaveSetCommand,
    SetupCommand, ThreadArgs, TransferMode, TrimCommand, WeaveCreateCommand, WeaveCreatePatchSpec,
    WeaveParseCommand,
};

mod expect_tokens;
pub use expect_tokens::{ExpectSpec, ExpectToken, parse_expect_token, parse_expect_tokens};

#[cfg(not(target_arch = "wasm32"))]
pub use extract_batch::{ExtractBatchOptions, ExtractBatchReport, run_extract_batch};

mod compression;
pub use compression::{
    CompressionCodecFieldMetadata, CompressionCodecLevelMetadata, CompressionCodecMetadata,
    CompressionDefaultsMetadata, CompressionLevelProfile, CompressionMetadata,
    CompressionProfileMetadata, compression_metadata,
};

mod compression_planning;
use compression_planning::*;

#[path = "trim_detection.rs"]
mod trim_detection;

#[path = "trim_execution.rs"]
mod trim_execution;
use trim_execution::*;

#[path = "revert_footer.rs"]
mod revert_footer;

#[path = "probe_details.rs"]
mod probe_details;

#[path = "header_detection_and_finalize.rs"]
mod header_detection_and_finalize;

#[path = "header_repair_byte_io.rs"]
mod header_repair_byte_io;
pub(crate) use header_repair_byte_io::{
    read_exact_at, read_vec_at, remove_prefix_in_place, sum_range_with_zeroed, sum_sega_words,
    write_all_at,
};

#[path = "header_repair_n64.rs"]
mod header_repair_n64;

#[path = "header_repair_systems.rs"]
mod header_repair_systems;

#[path = "header_repair.rs"]
mod header_repair;

#[path = "nested_extract.rs"]
mod nested_extract;
mod path_access;
mod stdin_input;

struct ProgressFilterReporter {
    inner: Arc<dyn ProgressSink>,
    allow_running: bool,
}

impl ProgressFilterReporter {
    fn suppress_running(inner: Arc<dyn ProgressSink>) -> Self {
        Self {
            inner,
            allow_running: false,
        }
    }
}

impl ProgressSink for ProgressFilterReporter {
    fn emit(&self, event: ProgressEvent) {
        if !self.allow_running && event.status == OperationStatus::Running {
            return;
        }
        self.inner.emit(event);
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod header_repair_tests;

#[cfg(test)]
#[path = "../tests/unit/cli.rs"]
mod cli_tests;

pub const BUNDLE_JSON_SCHEMA: &str = include_str!("../rom-weaver-bundle-v2.schema.json");
pub const BUNDLE_JSON_SCHEMA_URL: &str = "https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/docs/rom-weaver-bundle-v2.schema.json";
