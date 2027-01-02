# CLI reference

Every ROM Weaver command and global flag, the archive-selection options, the patching flags, JSON output, exit codes, file permissions, and man pages.

Installation is covered in [Install the CLI](../how-to/install-cli.md), and the tutorial is [Your first apply in the terminal](../tutorials/cli-first-weave.md).

<!-- START doctoc -->
## Table of contents

- [Commands](#commands)
  - [Alternate names](#alternate-names)
- [Binary pipelines](#binary-pipelines)
- [Reaching inside archives](#reaching-inside-archives)
- [File names](#file-names)
- [Convert](#convert)
- [Trim](#trim)
  - [Trim a folder](#trim-a-folder)
- [Native ROM testing](#native-rom-testing)
  - [Runtime cores](#runtime-cores)
- [Identify](#identify)
  - [Identify flags](#identify-flags)
  - [Identify database directory](#identify-database-directory)
  - [`setup`](#setup)
  - [`database` subcommands](#database-subcommands)
  - [Identify result](#identify-result)
- [Audit](#audit)
- [Checksum](#checksum)
- [Verify](#verify)
- [Save Editor](#save-editor)
- [Cheats](#cheats)
- [Patching](#patching)
  - [Inputs](#inputs)
  - [Output and compression](#output-and-compression)
  - [Weave detection](#weave-detection)
  - [Weave execution targets](#weave-execution-targets)
  - [Checksum flags](#checksum-flags)
  - [Header and byte-order flags](#header-and-byte-order-flags)
  - [Extras](#extras)
  - [Device codes](#device-codes)
  - [Validation](#validation)
  - [Undo a PPF3 patch](#undo-a-ppf3-patch)
- [Patch creation metadata](#patch-creation-metadata)
- [Weaves](#weaves)
  - [Weave cheats](#weave-cheats)
- [ROM headers](#rom-headers)
  - [Header fields](#header-fields)
  - [Header commands](#header-commands)
- [Rename](#rename)
- [Playlist](#playlist)
  - [Disc numbers](#disc-numbers)
  - [Unlisted tracks](#unlisted-tracks)
  - [RetroArch playlists](#retroarch-playlists)
- [Supported formats](#supported-formats)
- [JSON output](#json-output)
  - [Exit codes](#exit-codes)
  - [Error object](#error-object)
- [File permissions](#file-permissions)
- [Man pages](#man-pages)

<!-- END doctoc -->

## Commands

| Command | Purpose |
| --- | --- |
| `probe` | Identify a file: its format, its platform, and the [header fields](#header-fields) of a cartridge ROM. |
| `extract` | Unpack an archive or single-payload compressed format. |
| `identify` | Match a ROM checksum, or a game name, to an exact dump name in local title data. |
| `audit` | Check a folder of ROMs against the local title data, and rename matches to their dump names. |
| `checksum` | Hash a file, a byte range, or a ROM inside an archive. |
| `verify` | Check that a CHD's data matches the SHA-1 checksums stored in its header, without writing anything. |
| `formats` | List the formats this build supports, and what it can do with each, or show one named format. |
| `compress` | Pack files into an archive, disc image, or ROM-specific compressed format. |
| `convert` | Turn a ROM, disc image, archive, or patch into another format. |
| `trim` | Cut the padding off a ROM, or put it back. |
| `test` | Start a ROM for a fixed frame count and hash the captured final frame. |
| `emulator install` | Install the optional native ROM test runtime. |
| `emulator info` | Verify and describe the installed native test runtime. |
| `cheat list` | List the cheat database's entries for a ROM, with each one's delivery. |
| `patch apply` | Apply one or more patches to a ROM, in order. |
| `patch create` | Build a patch from an original ROM and a changed one, or convert a patch to another format. |
| `patch validate` | Check patch application without keeping an output ROM. |
| `patch undo` | Undo a PPF3 patch, using the undo data stored inside it. |
| `weave create` | Write a `rom-weaver-weave.json` recipe from local files. |
| `weave parse` | Read a weave recipe and report what it points at. |
| `weave schema` | Print the `rom-weaver-weave.json` JSON Schema to stdout. |
| `save identify` | Report save recognition, format, integrity, and active slot. |
| `save inspect` | Report the sections and generic field schema for a supported save. |
| `save get` | Read one field by its stable field ID. |
| `save set` | Check and apply one or more atomic `FIELD=VALUE` edits. |
| `save export-schema` | Report the generic field schema for a checked save. |
| `save list-games` | List supported games, stable game IDs, and fresh-generation support. |
| `save create` | Write a fresh supported save or a checked copy of an existing template. |
| `save convert` | Write a save in another emulator or flashcart layout, or at another size. |
| `header remove` | Remove a ROM's copier or format header. |
| `header add` | Put a header back on a headerless ROM. |
| `header repair` | Repair the checksums in a ROM's internal header. |
| `playlist` | Write an `.m3u` disc-change playlist for a multi-disc game, or a RetroArch `.lpl` playlist that lists each file under the name Identify finds. |
| `rename` | Rename discs or an MSU-1 audio pack, and check the pack's tracks. |
| `setup` | Install the offline identify and cheat databases. |
| `database` | List, install, update, and remove identify database packs. |
| `completions` | Print a tab-completion script for your shell. |
| `man` | Print one generated manpage or install all generated manpages. |

`-h` prints a one-line summary of each option; `--help` prints the full explanation, including the extra detail on flags like `--patch-header`. `patch apply -h` shows its example first. It lists only the common options. `--help` lists every option.

These commands accept one positional `FILE` instead of `-i`/`--input`:

- `probe`
- `identify`
- `verify`
- `test`
- `extract`
- `convert`
- `patch apply`
- `patch validate`
- `patch undo`
- `weave parse`
- `cheat list`
- the `header` commands
- `save identify`, `save inspect`, `save get`, `save set`, and `save export-schema`

`audit` accepts one positional `DIR`. Patches stay on `--patch`. Supplying both forms is an error.

`compress`, `trim`, `rename`, `save convert`, and `playlist` with a `.lpl` output accept multiple positional files and repeated `--input` values; mixed forms retain their command-line order. `checksum` also accepts several of either form, but not a mix of the two. `save get` and `save set` read a positional file before the field. `save get game.sav trainer.money` and `save get -i game.sav trainer.money` are the same.

`--` ends option parsing for filenames that start with `-`. The native aliases do not change the JSON/WASM command schema.

Output flags remain `-o`/`--output` on commands that accept them. `patch create` takes `--original` with `--modified`, `--patch`, `--code`, or `--cheat`.

The other short flags are:

- `-j` threads
- `-f` format
- `-s` select
- `-a` checksum algorithm (`--algo` or `--checksum`)
- `-d` database
- `-e` extension
- `-n` dry run
- `-v` verbose
- `-q` quiet
- `-y` yes

`rom-weaver <command> --help` lists each command's flags.

`identify`, `probe`, and `checksum` accept `-` as either the positional file or the `--input` value to read from stdin.

Native `extract`, `compress`, and `convert` also accept input `-`. Their [binary pipeline options](#binary-pipelines) control stdin filenames and binary stdout.

`compress --rvz-block-size BYTES` sets the RVZ block size. Values must be powers of two, from 32768 to 1073741824 bytes. The default is 131072 bytes. Other output formats reject this option.

`compress --format pbp` writes one PBP from one to five MODE2/2352 PlayStation 1 discs. Each disc is a `.cue` CUE/BIN set or one raw MODE2/2352 `.bin` identified as PlayStation 1. A `.cue` needs a MODE2/2352 track 1 followed only by AUDIO tracks. Pass each disc with its own `--input`, in disc order. Missing track files, redundant track inputs, and more than five discs fail validation. Other disc formats fail with `disc.not_ps1`. Examples include MODE1/2352 CUEs, `.gdi`, and Dreamcast high-density CUEs. `--level min` (level 0) stores every block without deflate.

`patch apply` and `patch validate` reject a pipe or other non-regular file as `--input` because patches seek within the ROM.

See [Read from a pipeline](../how-to/identify-and-hash-files.md#read-from-a-pipeline) for examples.

### Alternate names

These alternate names invoke the same command or option:

| Canonical | Also accepted |
| --- | --- |
| `rom-weaver probe` | `rom-weaver inspect` |
| `rom-weaver database ...` | `rom-weaver identify database ...` |
| `trim --revert` | `trim --untrim`, `trim --restore` |
| `trim --revert-marker` | `trim --reversible` |

`weave create`, `weave parse`, and `weave schema` manage weave recipes. `patch apply` applies one.

Format names have alternates too, accepted anywhere `--format` is: `7zip` for `7z`, `3ds` for `z3ds` (except on `convert`, where `3ds` is the uncompressed image), `xdelta3` for `xdelta`, `bsdiff` for `bdf`, and more. The [format tables](formats.md) list every one.

Codecs are stricter. Each format accepts only the codec names in its own row of the [codec table](formats.md#create-time-codecs), and the only two alternates are CHD's `huffman` for `huff` and `avhu` for `avhuff`. Passing `--codec zlib` to a ZIP, for instance, is an error rather than a synonym for `deflate`.

Every command accepts these global flags, listed under `Global options` in its help:

- `--json` prints one complete JSON result document to stdout. It contains `schema_version: 1`, `exit_code`, `error`, `warnings`, and the usual report fields and `details`. Asset generators put their result in `details`; `formats --json` keeps its compatible top-level catalog object; `formats --jsonl` emits one succeeded event with the catalog in `details`. `weave schema`, `completions`, and `man` without `--install` use that asset result. `man --install --json` reports the installed page count and output directory.
- `--jsonl` keeps the JSON event stream: it writes one event per line to stdout and includes progress by default. Use `--no-progress` or `--quiet` to suppress running events.
- `--progress` writes progress to stderr. Human output enables progress automatically when stderr is a capable terminal; redirected stderr and `--json` output keep it off by default. With `--json`, progress events and diagnostics are JSON lines on stderr. `--no-progress` hides progress.
- `--log-level off|error|warn|info|debug|trace` sets how much ROM Weaver logs to stderr. The default level is `warn`. Logging is separate from the normal output.
- `-v`/`--verbose` writes concise command summaries to stderr. It is independent of `--progress`. Without `--output` or `--in-place`, `trim` prints the names it chose on stdout. `-v` lists each file it wrote. `-vv` enables debug logging, and `-vvv` enables trace logging.
- `--debug` logs developer diagnostics, including command configuration and internal trace events. It is equivalent to `--log-level trace`. It conflicts with `--verbose`, `--quiet`, and `--log-level`.
- `-q`/`--quiet` hides optional diagnostics and progress, including forced `--progress`. It overrides `--verbose`. It retains requested results, format candidate plans, dry-run previews, warnings, and errors. In JSONL mode it suppresses running events and retains terminal events.
- `--dep-trace` enables bundled-library trace logs (`nod=trace`) for bug reports. ROM Weaver's own logs stay at `warn` (or the configured level).
- `--color` and `--no-color` override colored output, including help and argument errors. The flag wins over the `NO_COLOR` environment variable and the `TERM=dumb` setting. Otherwise, stdout and stderr each use their own terminal status to select colors. `--color` keeps color even when piped; live progress stays terminal-only.

Native human stdout contains only requested results. An explicit file output is silent on stdout. On an interactive stderr, the command prints `wrote PATH (size[, codec])`. Piped stderr, JSON output, `-q`, and `TERM=dumb` omit that line.

When ROM Weaver infers an output name or writes additional files, it prints those names.

On an interactive stderr, a line that already states the result, such as `patch apply: wrote PATH`, replaces the `COMMAND: complete` line. Each of these lines spells a command group and its subcommand with a space, as in `patch apply`. An alias prints its canonical name, such as `probe` for `inspect`.

`--help` wraps to the terminal width, up to 100 columns. When stdout is not a terminal, help keeps its source line breaks.

Progress, errors, and diagnostic logs use stderr. Elapsed time appears in verbose logs and JSON reports. Human output escapes terminal control characters in filenames and other values; JSON retains the original values through JSON escaping.

Explicit logging flags override `ROM_WEAVER_LOG` and `RUST_LOG` without an extra warning. An invalid environment log filter produces a warning on stderr; that warning is a JSON object in JSON mode.

Most commands also accept `-j`/`--threads auto|N`. `auto` uses the available core count as its ceiling; a number sets a lower ceiling, and format or memory limits may still use fewer.

List-valued flags (`--algo`, `--checksum`, `--checksum-rom`, `--filter`, `--codec`, `--expect-in`, `--expect-out`, `--assume-in`, `--patch-input-check`, `--patch-output-check`, and the compression codec flags) accept comma-separated values and can be repeated: `--algo crc32,sha1` and `--algo crc32 --algo sha1` do the same thing. Repeated `--patch-input-check` and `--patch-output-check` flags add checks to the preceding `--patch`. This applies to `patch apply`, `patch validate`, and `weave create`.

`-n`/`--dry-run` is available on every command, before or after the command name. It reports planned changes without writing destination files, changing installed databases, or downloading inputs. Read-only commands report a plan instead of running the operation. A dry run rejects a missing, unreadable, or directory input, as the real run does. A `test` dry run checks the ROM and the screenshot path, but not the runtime. Dry runs do not ask interactive questions.

A dry run refuses an existing output as the real run does, and `--force` lifts the refusal. This covers `compress`, `convert`, `extract`, `trim`, `patch apply`, `patch create`, `weave create`, and `patch undo`. `patch create --checksum-name` is the exception: the final file name depends on a checksum, so its dry run does not check it.

An `extract` dry run also reads the archive listing. It fails when no container matches the input, a `--select` pattern matches no entry, or the filters leave nothing to extract. It checks only the files that the first level of extraction would write, not the contents of nested archives.

Compression, trimming, and explicit patch application retain their detailed plans. A `compress` dry run runs the same codec, level, entry-name, and input checks as the real run for every output format (ZIP, 7z, CHD, PBP, RVZ, Z3DS, CSO, ZSO, XISO). A request that would fail therefore fails the same way, with the same error and exit code. Examples are `--codec bogus`, `--codec zstd:99`, a non-GameCube/Wii input to RVZ, and a non-3DS input to Z3DS. A `patch apply` or `patch undo` dry run with a Z3DS output applies the same 3DS check to a plain input file. Explicit patch application needs `--output` for its dry-run plan. For a plain ROM, the matching output extension selects raw bytes during planning as it does during application; an explicit compression option overrides that selection. For archive members and disc payloads whose raw extension is not yet known, the plan reports an unresolved format instead of rejecting the requested extension.

`playlist`, `save set`, and `save create` dry runs also refuse an existing output without `--force`. An `extract` dry run also refuses `--parent` for an input that is not a CHD.

Other commands report the requested destinations and any unresolved work. Outside `extract`, archive member selection can remain unvalidated, as can remote weave contents, checksums, and destination write access; the plan names these limits. A successful dry run means the plan completed, not that the later operation is guaranteed to succeed. Trimming an archive can use temporary extraction files, which are removed after planning.

In human output, a dry run shows the plan and a no-write notice. JSON plans carry `details.dry_run`, `writes`, `downloads`, and `read_only`; `writes` and `downloads` describe planned actions, not completed actions. Existing detailed plan fields remain available.

`--force` overwrites an output that already exists on commands that support it. Without it, a command that would overwrite stops before writing anything, except that `trim` of a folder keeps existing outputs in real and dry runs, and writes the missing ones. Commands that write a file refuse an output path that is a directory, with or without `--force`. The error reads ``output `PATH` is a directory; choose a different --output path``. Those commands are `compress`, `convert`, `trim`, `patch apply`, `patch create`, `weave create`, `save`, `header`, and `patch undo`. `extract`, `weave parse`, `save convert --format n64-files`, and a `playlist` folder layout write into a directory by design. `--force` overrides this. `-y`/`--yes` answers confirmations with yes; it does not choose between candidates.

`--force` needs room for both files while it writes the replacement beside the existing one. A set of files needs room for every replacement at once. If the volume fills up first, the command fails. It removes the partial replacement and leaves the existing file untouched.

ROM Weaver only asks interactive questions when stdin and stderr are both terminals and neither JSON mode is active. Otherwise, it decides on its own or fails.

When `extract` asks which ROM of an archive to keep, the last choice is `all files`. It extracts what the same command extracts without a prompt. If the list shows ignored files, the choice says it leaves them out.

`rom-weaver formats` prints the [Supported formats](formats.md) tables for the build you are running, except DCP, which uses its own Dreamcast workflow. Add `--json` for a machine-readable copy. Its JSON stays a top-level catalog object for compatibility, rather than a result document.

`rom-weaver formats FORMAT` shows one container or patch format: its operations, extensions, aliases, codecs, and the levels each codec accepts. Names and aliases match in any letter case. An unknown name exits with code 2 and lists the accepted names.

```text
$ rom-weaver formats zip
zip (container format)
  operations: create, extract
  extensions: .zip
  codecs:
    store    no levels
    deflate  levels 0 to 9
    zstd     levels -7 to 22
```

With `--json`, the catalog object keeps `containers`, `patches`, and `codecs`, narrowed to that format, and omits `checksumAlgorithms`.

## Binary pipelines

Native `extract`, `compress`, and `convert` accept `-` as an input path or as `--output`. These native commands also accept `--output -`:

- `patch create`
- `patch apply`
- `weave create`
- `trim`
- `save create`, `save set`, and `save convert`
- `patch undo`
- the `header` commands

`./-` names a literal file called `-`. These conventions do not change the JSON/WASM command schema. Other commands keep their existing output behavior.

| Option or condition | Behavior |
| --- | --- |
| Input `-` | Reads stdin into a private temporary file. Compression accepts one stdin input alongside disk inputs. Repeated stdin inputs are an error. |
| `--stdin-name NAME` | Names the temporary input and its archive entry on `compress`, `convert`, and `extract`. The default is `stdin.bin`. Only valid with input `-`; directory components, `/`, `\`, `:`, `.` and `..` are rejected. The extension can affect format and ROM detection. |
| `compress --output -` | Requires an explicit `--format`. Writes the completed compressed file to stdout. Existing format and codec restrictions apply. |
| `convert --output -` | Requires an explicit `--format`. Writes the converted file to stdout. A CUE or GDI output has companion files and cannot be streamed. |
| `extract --output -` | Writes exactly one final regular file. Nested extraction retains its normal behavior. Zero or multiple final files are an error; `--select` can narrow the selection. CUE/GDI sheets require companion files and cannot be streamed. |
| `patch create --output -` | Requires `--format`. Conflicts with `--plan` and `--checksum-name`. Writes the completed patch. |
| `patch apply --output -` | Requires `--no-compress` for raw bytes or `--compress-format` for compressed output. Conflicts with `--tui`, `--emit-weave`, and `--msu1`. Requires one final regular file; disc sheets with companion files cannot be streamed. |
| `trim --output -` | Requires exactly one trim-eligible source. Conflicts with `--in-place` and `--extension`. Writes the trimmed or restored file. |
| `weave create --output -` | Writes the uncompressed weave JSON, to a terminal too. Conflicts with `--weave`, which writes a second file. |
| `save create --output -` | Writes the new save. |
| `save set --output -` | Writes the edited save, or an unchanged copy when the save already holds the requested values. |
| `save convert --output -` | Writes the converted save. Not available with the formats that can write several files: `n64-files`, `mcs`, `psv`, `psu`, `gci`, and `retroarch` for GameCube. |
| `patch undo --output -` | Requires `--no-compress` for raw bytes or `--compress-format` for compressed output. Requires one final regular file; a raw disc sheet with companion tracks cannot be streamed. |
| `header remove\|add\|repair --output -` | Writes the new ROM. |
| Binary stdout | Refuses terminal output and conflicts with `--json`, `--jsonl`, and `--dry-run`, regardless of flag order. Success summaries are suppressed; progress, warnings, and errors use stderr. Interactive selection is disabled. |
| Stdin with `--dry-run` | `compress`, `convert`, and `extract` fail before reading stdin; their dry runs require an input file. Read-only commands (`identify`, `checksum`, `probe`) do not read stdin during a dry run and report a read-only plan. |

This is disk-backed pipeline support, not incremental streaming. Operations finish in private temporary storage before the CLI copies the result to stdout. It needs space for the input spool, intermediate files, and output.

Normal completion and errors remove the private staging directory; forced termination can leave it behind. The copy uses bounded memory and checks cancellation between reads.

Operation failures and ambiguous extraction produce no binary stdout. A later stdout write failure can leave a partial stream. A closed pipe exits without a panic and retains the successful operation status; other write errors fail. Shell redirection can create or truncate its destination before ROM Weaver runs, independently of `--force`.

Examples are in [Use an archive pipeline](../how-to/work-with-archives.md#use-an-archive-pipeline).

## Reaching inside archives

`probe`, `extract`, `convert`, `identify`, `checksum`, `trim`, `weave parse`, and the patching commands open archives automatically. Five flags control archive selection:

- `-s`/`--select` picks which file to use, by exact name, folder, or glob. On `patch apply` and `patch validate` it applies to the input and to every `--patch` archive alike. `--select` is an error with a non-archive input or with `--no-extract`. `patch apply` and `patch validate` accept it when the input or one patch is an archive.
- `--patch-select` picks the file inside the `--patch` archive it follows, overriding `--select` for that patch. `patch apply`, `patch validate`, and `patch undo` accept it (`patch apply` and `patch validate` repeat it once per `--patch`, in order; `patch undo` refuses it when its patch is not an archive). It is the only way to pick different files from an archive input and an archive patch in one command. When a patch archive without its own `--patch-select` lacks the `--select` name, the error suggests `--patch-select` for that patch.
- `--filter rom` selects ROM candidates; `--filter patch` selects patches. Known extensions determine candidates; stream wrappers use their inferred payload names. The flag accepts repeated or comma-separated values (`--filter rom,patch`).
- `--no-ignore` also considers the files normally skipped: text documents with extensions such as `.txt`, `.nfo`, and `.markdown`, documentation files such as `README`, `LICENSE`, and `README.md`, images, checksum sidecars, and OS clutter such as `.DS_Store`.
- `--no-extract` skips all of this and works on the file itself.

Extension-less payload names and dotted names without a plausible extension pass both name filters, except the documentation names listed below. A plausible extension is a final dotted token of 1–8 ASCII alphanumeric characters, starting with a letter. Numeric tails (`Hack v1.1`), empty tails (`Game.`), and tails containing whitespace, parentheses, commas, or other characters (`Dr. Mario (Japan, USA)`) qualify for content classification. Known ROM, patch, container, and ignored common-file extensions retain their existing rules.

Commands that unpack or pick one payload from an archive classify eligible names using reliable patch signatures. Other bytes remain ROM candidates; `extract` keeps eligible names under either filter. Stream wrappers apply these rules to the inferred payload name: `rom.gz`, `Hack v1.1.gz`, and `Dr. Mario (Japan, USA).gz` qualify. Real-looking extensions such as `.exe`, `.msu`, `.pcm`, and `.srm` do not become ROM or patch candidates. Directory entries never become payload candidates. Eligible names accompany files that match by extension, but never displace nested containers: when no file matches by extension, containers and stream wrappers carry the descent, and eligible bare names are used only when nothing else matches.

The ignore rules recognize these documentation file names, case-insensitively, in any folder, bare or with a `.md` extension (`README`, `LICENSE.md`): `README`, `LICENSE`, `LICENCE`, `COPYING`, `NOTICE`, `AUTHORS`, `CREDITS`, `CHANGELOG`, `CHANGES`, `TODO`, `INSTALL`, `HISTORY`, `CONTRIBUTORS`, and `CONTRIBUTING`. They are skipped like `.txt` files, so they neither make a patch-only archive a ROM source nor make ROM selection ambiguous, and `--no-ignore` stops skipping them (`--filter rom` and `--filter patch` still reject these names). `.md` is also the Mega Drive ROM extension, so it is ignored only behind these names; `sonic.md` stays a ROM. Other Markdown extensions (`.markdown`) are always ignored. Only the whole file name matches: `README.1ST` and `README Hack v1.1` are not recognized, and neither are unignored extension-less tools such as `xdelta3`. Those remain ROM candidates without a reliable patch signature, so they can cause ROM ambiguity or classify an otherwise patch-only archive as a ROM source.

Not every command takes all five. `extract` has no `--no-extract`, since unpacking is the whole job. `weave parse` takes `--select`, `--filter`, and `--no-extract`, which there reports the weave's contents without unpacking them. `convert` takes only `--select` and `--no-ignore`. `trim` always looks for ROMs, adds `--no-filter` to consider every file in an archive, and omits `--no-ignore`. Its `--select` picks among the ROMs inside the archives it opens. Files named or found outside an archive are trimmed as usual. A pattern that picks no ROM is an error. With `--in-place`, it picks the one ROM to trim and the archive keeps the others. It still accepts `--filter rom` for older scripts, but the flag changes nothing and help does not list it; `--filter patch` alone is an error. `rom-weaver <command> --help` is authoritative.

`extract` also unpacks archives found inside the input, up to eight levels deep; `--no-nested-extract` stops after the first layer. If any output file already exists, extraction stops before writing anything, unless `--force` is given. While extracting it can hash what it writes (`--checksum ALGO`, or `--checksum-rom ALGO` for the ROMs only) and report each file's format and platform (`--probe`). Hashing covers the files extracted from the input, including the `.bin` tracks of a CHD or PBP. A `.cue` or `.gdi` sheet that extraction generates for a disc is text ROM Weaver writes, not a file taken from the input, so it is never hashed.

Valid gzip, bzip2, xz, zstd, and LZ4 streams with empty payloads produce empty files. Binary stdout is empty for these payloads. Corrupt or truncated streams cause an error.

Archive symbolic links and hard links are unsupported and skipped with a warning. Multi-volume RAR5 archives are also unsupported and cause an error.

Split 7z volume sets (`.7z.001`, `.7z.002`, and later volumes) are unsupported and cause an error during extraction or automatic extraction. This includes `checksum`, `probe`, `patch apply`, `patch validate`, patch sources, and `patch undo`. The `.7z` suffix is case-insensitive; volume numbers have at least three decimal digits.

Joined archives extract normally, including complete archives with volume-like names. `--no-extract` bypasses automatic extraction and uses the individual volume's raw bytes.

`extract` also reads a `.cue` or `.gdi` disc sheet. It writes the tracks as a CUE plus one merged BIN. CCD and MDS sheets are not read.

`extract --split-bin` writes one Redump-style `<name> (Track N).bin` per track instead of one merged BIN. It applies to a CD-format CHD, a PBP disc, or a CUE disc, and writes a CUE with the tracks. A GDI input gives a GDI plus per-track files. Other input ignores the flag, with a warning. A DVD or GD-ROM CHD fails with it. `convert --split-bin` behaves the same way. `probe --split-bin` lists the per-track BIN files of a CD-format CHD or a PBP. `probe --trim-members` implies `--no-extract`. For a container input, it adds `trim_members` to the JSON details. Nothing is extracted to decide them. `extract` is empty when a `trim` of the input would extract nothing. Otherwise, it names the first member `trim` would extract. The check stops at that member. `gamecube_wii_discs` counts the recognized GameCube/Wii discs. That is every disc only when `extract` is empty. `trim_members` is `null` when the container cannot list its members, and absent for inputs that are not containers.

`extract` rejects an output that refers to its source file, even with `--force`. This includes symbolic links and native hard links.

`--parent CHD` names the parent of a differential CHD, which stores only the hunks that differ from its parent. `probe`, `extract`, `convert`, and `verify` take it to read a differential CHD; `probe` then reports the parent's SHA-1 as `details.chd.parent_sha1`. `compress --format chd --parent CHD` writes a differential CHD against that parent; it needs CHD output and is refused for any other format.

The parent's SHA-1 must match the one the child records. A wrong parent, a parent passed for a CHD that has none, or `--parent` with a non-CHD input is an error. Without `--parent`, `probe` still reports a differential CHD's header and parent SHA-1, but `extract` fails and names the missing parent.

Differential CHDs written by ROM Weaver are read by `chdman extractraw`/`extractcd -ip`, and the reverse. A parent that is itself a differential CHD is not supported.

## File names

`extract`, `rename`, and `playlist` write names that Windows, macOS, Linux, and FAT or exFAT SD cards accept. A name that is already accepted stays as it is. Paths given with `--output` are used as typed. `playlist` without `--rename` keeps the disc files' names.

| In the name | Written as |
| --- | --- |
| `:` | ` - `, so `Zelda: Majora's Mask` becomes `Zelda - Majora's Mask`. A space when a `-` is already beside it. |
| `<`, `>`, `"`, `/`, `\`, `\|`, `?`, `*` | One space for each run. |
| Any of these at the start or end, or before the extension | Nothing. |
| A stem made only of these, as in `?.bin` | `_` as the stem, as in `_.bin`. |
| Control characters | Nothing. |
| Dots and spaces at the end | Nothing. |
| A Windows device name, such as `CON` or `COM1`, with or without an extension | The name with `_`, or the `--replace-char` character, after it, as in `CON_.bin`. |
| More than 255 bytes of UTF-8 | A shorter name with the same extension. |
| `:` in a checksum or size token, such as `[crc32:1a2b3c4d]` | `=`, which the patch commands also read. |

`--replace-char CHAR` writes one character in place of each `<`, `>`, `:`, `"`, `/`, `\`, `|`, `?`, or `*` instead. A `:` in a checksum or size token still becomes `=`. `CHAR` cannot be one of those characters or a control character.

`--keep-names` turns these rules off: `extract` writes names as the input spells them, and its sheets are not changed. `rename` and `playlist` still refuse `/` and `\`, drop control characters, and shorten a name over 255 bytes. Windows and SD cards can refuse the files. On Windows, a name with `:` can lose its data in `extract`; `rename` and `playlist` refuse it. `--keep-names` and `--replace-char` cannot be used together.

The webapp has the same choices under **File names** in its Advanced settings.

A change can give two extracted files one name. The later one then gets ` (2)`, ` (3)`, and so on. So does a changed folder name that a file already has. An extracted `.cue`, `.gdi`, or `.m3u` is updated to name the renamed files. Its checksum is of the changed file. `extract` warns with the number of renamed files and the first old and new name.

`probe` lists names as the input spells them. `extract --select` and `checksum --select` take those names.

An MSU-1 (SNES audio add-on) pack named with `--rom` keeps the ROM's exact name, because emulators match the two.

## Convert

`convert INPUT --output PATH` reads one file and writes it in the format the output extension names. `--format` overrides the extension, with a warning when they disagree. A container input is unpacked first, up to eight levels deep.

| Output | Accepted input |
| --- | --- |
| `.zip`, `.7z` | Any file. An archive keeps every member, including nested archives and the files other commands ignore. A stream wrapper such as `.gz` is unwrapped first. Any other container, such as a CHD, is packed as the ROM or disc inside it. A CUE or GDI is packed with its tracks. |
| `.chd` | A CUE or GDI sheet, a CD or DVD image, a hard disk image, or a container that holds one. Data that is none of these needs `--format chd-raw`. |
| `.pbp` | A PlayStation 1 MODE2/2352 CUE or raw `.bin` image, or a container that holds one. Other disc formats fail with `disc.not_ps1`. |
| `.rvz` | A GameCube or Wii disc in any [format ROM Weaver reads](formats.md#container-and-compression-formats). |
| `.wbfs` | A Wii disc in any [format ROM Weaver reads](formats.md#container-and-compression-formats), or a container holding one. Splits automatically at 4 GiB minus 32 KiB into `.wbfs`, `.wbf1`, ... for FAT32. |
| `.cso`, `.zso` | A CD or DVD image that is not a GameCube, Wii, or Xbox disc; a CUE or BIN with one data track; or a container that holds one of these. |
| `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, `.z3dsx` | A Nintendo 3DS image. Every extension except `.z3ds` accepts only its own kind of image. `.zcci` also accepts a CIA, converted to a CCI first. |
| `.cue` | A CD-format CHD, a PBP disc, or an ISO that fits a CD. The tracks take the output's name, so an output that a track would overwrite, such as `game.bin`, is refused. `--split-bin` writes one BIN per track of a CHD or PBP. |
| `.gdi` | A GD-ROM CHD. |
| `.iso` | A container that holds an ISO; a CUE or BIN with one data track; an XISO, which is rebuilt; or a GameCube or Wii `.gcm`. |
| `.gcm` | A GameCube or Wii `.iso`, or a container that holds one. |
| `.xiso`, `.xiso.iso` | An Xbox image, rebuilt without padding. |
| `.cci`, `.3ds` | A Nintendo 3DS cartridge image, or a [decrypted CIA](formats.md#cia-to-cci). |
| `.z64`, `.v64`, `.n64` | A Nintendo 64 ROM in any byte order. The content decides the source order, not its extension. |
| Any other extension | A container whose ROM or disc already has that extension. |

A single-track CUE or BIN converts to `.iso`, `.cso`, or `.zso`. Every sector must be mode 1 or mode 2 form 1. The ISO keeps each sector's 2048 bytes of user data and drops the raw framing. A disc with audio tracks or a pregap in its track file is refused. So is one with a mode 2 form 2 sector, as streamed audio and video use.

These conversions are refused, with the formats the input can become:

- Between unrelated systems or media, such as a cartridge ROM to `.iso`.
- To a format ROM Weaver reads but cannot write, such as GCZ, WIA, RAR, or TAR.
- From one patch format to another without `--original`, because that needs the ROM.
- To the format the file already has. Containers are the exception: `game.chd` to another `.chd` packs it again, for example with a different `--codec`.

`--original ROM` converts a patch to any patch format that [ROM Weaver can create](formats.md#patch-formats). An example is `convert hack.ips --original game.sfc --output hack.bps`. It runs the same code as [`patch create --patch`](#patch-creation-metadata) and reports it as `convert`. The new patch fits the `--original` file as supplied, and the same inputs are refused. The patch can be inside an archive, where `--select` picks one; the ROM cannot. `--codec`, `--level`, `--rvz-block-size`, `--split-bin`, and `--parent` are refused with it. Use `patch create` to merge patches or to set options such as `--ignore-checksum-validation`.

A differential CHD input needs `--parent PARENT.chd`, as `extract` does. Any other input refuses it.

`--codec`, `--level`, and `--rvz-block-size` have the meaning they have on `compress` and apply only to a compressed output. The compressed bytes match `compress` run on the unpacked input. When an archive holds more than one ROM or disc, `convert` needs `--select`, or asks on a terminal. A selected `.cue` or `.gdi` brings the files it names, and the report lists them. `--select` applies to the input, not to archives or disc images inside it.

A `convert` dry run checks a plain input completely. For a container input it checks the target, `--select`, and the output name, and notes that the contents are checked only by the real run. With `--original`, it also checks the patch format to write and the `--original` file in both cases, but not whether the patch fits the ROM.

`convert` refuses an output that is a file the input `.cue` or `.gdi` names, even with `--force`. It also refuses a sheet from an archive that names a file outside its folder.

Unpacked files go to a private temporary directory in the working directory. A conversion can need free space for the uncompressed disc as well as the output.

## Trim

`trim` cuts the padding off a ROM, or puts it back with `--revert`. [Trim a ROM from the CLI](../how-to/cli-trim.md) has the steps.

| You pass | You get |
| --- | --- |
| `--output game.trim.nds` | The trimmed file. Any name that matches no container works this way. |
| `--output game.zip` or `game.7z` | An archive with the trimmed file inside, named after the output with the file's own extension: `game.nds`. |
| `--output game.z3ds` | A compressed 3DS ROM. `.zcci` works for a cartridge image (NCSD) and `.zcxi` for an NCCH image. |
| `--output game.xiso` or `game.xiso.iso` | A rebuilt Xbox disc, from an XISO only. An XISO is never written as CHD. |
| `-e`, `--extension trim.{ext}` | A copy beside each original: `game.nds` gives `game.trim.nds`. `{ext}` stands for the original extension. |

Any other container extension is an error. So is one that does not suit the input, such as `.rvz` for a DS ROM, `.zcia`, `.z3dsx`, or a 3DS name that does not match the file's payload. An error writes nothing, and a dry run reports it. GameCube and Wii discs are not trim inputs; `compress` writes them as RVZ.

### Trim a folder

`trim` includes subfolders. `--no-recursive` stays at the folder's top level.

A folder run can be repeated. These rules also apply to `--revert` and `--extension`:

- A file that another file in the run would write, such as `game.trim.nds` beside `game.nds`, is not used as input.
- An output that already exists is kept without checking its contents, and its source counts as already trimmed. `--force` writes it again.
- A warning counts the files skipped either way and names the first five.

Files named directly on the command line are always inputs, and their existing outputs are refused as usual. `--force` is refused under an extension that some files already have. With `--extension xiso` over `game.iso` and `game.xiso`, `game.xiso` could be an original.

## Native ROM testing

`rom-weaver test INPUT` (or `test --input INPUT`) runs a bounded emulator smoke test on Linux x86-64 with GNU libc 2.35 or later, macOS Intel/Apple Silicon, and Windows x64. The installed runtime defines the accepted systems and extensions. FCEUmm `.nes` inputs also receive an iNES or NES 2.0 header check.

The command uses a matching optional runtime containing headless RetroArch and libretro cores. The RetroArch frontend is built without networking. It isolates configuration, cache, data, saves, states, system files, and input. A custom `--runtime-dir` can contain a different executable. ROM Weaver does not add an operating-system network sandbox. A successful result means that the core started and produced a PNG after the requested frame budget. It does not guarantee controller input, later gameplay, or game completion.

| `test` option | Value |
| --- | --- |
| `INPUT`, `-i`, `--input` | A ROM, CUE/GDI disc sheet, M3U playlist, or archive containing a supported input. |
| `--frames N` | Requested frame budget. The default is 600; the range is 1–10,000,000. |
| `--timeout SECONDS` | Emulator process wall-clock limit; input extraction and staging precede it. The default is 30; the range is 1–3,600. |
| `--screenshot FILE` | Publish the captured PNG without replacing an existing file. Omit it to capture and hash a temporary image. |
| `--runtime-dir DIR` | Use and verify a runtime at this path instead of the versioned user data directory. |
| `--core ID` | Select an installed core. Without this option, exactly one core must accept the input extension. |
| `--system-dir DIR` | Copy user-supplied firmware and core assets into the isolated system directory. |
| `-s`, `--select GLOB` | Select one archive member by exact name, folder, or glob. An error when the input is not an archive. |
| `--msu1 PACK` | Attach an MSU-1 audio pack: a folder, a `.zip` or `.msu1` archive, or `.msu` and `.pcm` files. Repeat for each file. Requires a SNES core. Replaces the automatic pack. |

Archives are extracted completely before input selection. CUE, GDI, and M3U inputs copy relative companion files recursively. Companion references must stay inside the source directory. Staging accepts at most 1,024 companion files and eight reference levels. Disc sheets and playlists have a 1 MiB text limit.

Without `--msu1`, a SNES test attaches the files beside the input that follow its name: `<name>.msu` with its `<name>-N.pcm` tracks, else `<name>.msu1`. Either pack is copied into the isolated workspace under the input's name.

The system directory accepts regular files and directories only. It rejects symbolic links, traversal, more than 4,096 entries, more than 512 MiB, and nesting deeper than 16 directories. The command fails when a selected core's required firmware paths remain missing.

The JSON result uses `details.status: "smoke-tested"`. It reports `requested_frames`, `timeout_seconds`, `platform`, `core`, `retroarch_revision`, `core_revision`, `elapsed_ms`, `screenshot`, and `screenshot_sha256`. `screenshot` is `null` when the image was captured only for validation. The result does not claim an observed frame count. Bounded RetroArch stdout and stderr are included for diagnostics.

`rom-weaver emulator install` installs the runtime for the current CLI version. With no archive option, it downloads the runtime archive and `.sha256` file from the matching GitHub release. `--runtime-dir DIR` changes the destination. `--archive FILE --sha256 HEX` performs an offline install and requires both options.

A runtime that is already installed is reported and kept. `--force` installs it again, which repairs a damaged runtime. `--archive` replaces it without `--force`. The old runtime stays until the new one is verified.

With or without `--force`, a directory is replaced only if every file in it, at any depth, belongs to its runtime: `manifest.json`, the files the manifest lists, the license files of the pack, and the RetroArch core options files `bin/config/<core>/<core>.opt`. A `.DS_Store` file, which macOS Finder creates, is ignored. Any other file or symbolic link stops the install, and nothing is deleted; move it or choose another `--runtime-dir`. A directory without a readable manifest is replaced only if it holds no files except `.DS_Store`. Installation verifies the archive digest, the strict manifest, and each runtime file before it publishes the directory.

`rom-weaver emulator info` verifies the installed runtime again. It reports the directory, platform, RetroArch revision, and each core's ID, platform, revision, extensions, and firmware paths. It accepts `--runtime-dir DIR`.

The default runtime directory is `emulators/VERSION/PLATFORM` beside the native identify database. The platform is `linux-x64-gnu`, `darwin-x64`, `darwin-arm64`, or `win32-x64`. It follows the CLI architecture, including when the CLI runs under operating-system emulation. See [Test a ROM from the CLI](../how-to/test-roms-cli.md) for the procedure and [Native emulator runtime](../development/emulator-runtime.md) for the build and release contract.

### Runtime cores

The multi-core runtime uses these core and platform IDs. `rom-weaver emulator info` is authoritative for the cores and extensions in an installed runtime.

| Core ID | Platform ID | System |
| --- | --- | --- |
| `fceumm` | `nes` | Nintendo Entertainment System |
| `gambatte` | `gb` | Game Boy and Game Boy Color |
| `mgba` | `gba` | Game Boy Advance |
| `snes9x` | `snes` | Super Nintendo Entertainment System |
| `genesis_plus_gx` | `genesis` | Sega Genesis and Mega Drive |
| `smsplus` | `sms` | Sega Master System and Game Gear |
| `handy` | `lynx` | Atari Lynx |
| `prosystem` | `atari7800` | Atari 7800 |
| `melonds` | `nds` | Nintendo DS |
| `mupen64plus_next` | `n64` | Nintendo 64 |
| `pcsx_rearmed` | `psx` | PlayStation |
| `ppsspp` | `psp` | PlayStation Portable |
| `yabause` | `saturn` | Sega Saturn |
| `stella` | `atari2600` | Atari 2600 |
| `beetle_pce_fast` | `pce` | PC Engine and TurboGrafx-16 |
| `beetle_supergrafx` | `supergrafx` | PC Engine SuperGrafx |
| `beetle_vb` | `virtualboy` | Virtual Boy |
| `beetle_ngp` | `ngp` | Neo Geo Pocket and Neo Geo Pocket Color |
| `beetle_wswan` | `wonderswan` | WonderSwan and WonderSwan Color |
| `pokemini` | `pokemon-mini` | Pokémon Mini |
| `picodrive` | `sega32x` | Sega 32X |
| `azahar` | `3ds` | Nintendo 3DS |

Sega CD inputs need the BIOS for their region: `bios_CD_E.bin`, `bios_CD_U.bin`, or `bios_CD_J.bin`. Famicom Disk System inputs need `disksys.rom`. These conditional files are user-supplied through `--system-dir`; cartridge inputs do not need them.

PC Engine CD inputs use `syscard3.pce` with the packaged Beetle defaults. The SuperGrafx core forces SuperGrafx mode, including for homebrew ROMs without a known game checksum. PicoDrive advertises `.32x` for automatic selection; `.md`, `.gen`, and `.smd` continue to select Genesis Plus GX.

## Identify

`identify` computes CRC32, MD5, and SHA-1. It searches the raw ROM and common checksum variants.

Release binaries have every pack group built in and enable packaged data lookup by default. These are the Libretro packs and OpenGood legacy fallbacks. They also have Libretro cheat shards for the platforms in the [cheat database reference](cheat-database.md). Source builds have none until `setup`. Each pack uses Brotli, and optional groups also ship as separate Brotli-compressed tar archives.

Native identify performs no network access.

### Identify flags

- `--input ROM` names the ROM to hash and identify. Use `-` to read from stdin.
- `--hash HEX` identifies from a checksum instead of a file. The algorithm comes from the length: 8 characters for CRC32, 32 for MD5, 40 for SHA-1, 64 for SHA-256. Repeatable, one value per algorithm. Give exactly one of `--input`, `--hash`, or `--name`; none or two is a usage error.
- `--size BYTES` gives the exact byte size to pair with `--hash`, narrowing the lookup to records of that size. It only applies with `--hash`.
- `--database PACK` searches a local RWFP1 pack instead of the built-in data and the installed packs. The pack may be raw or Brotli compressed (`.pack.br`, as the packaged data ships it). Repeatable.
- `--name QUERY` searches names instead of identifying a file or checksum; it requires `--system`, `--database`, or `--title-index` and cannot be combined with `--input` or `--hash`. Matching ignores case, punctuation, and accents (`asterix` matches `Astérix`), and every query word must match. Literal matches rank before spelling corrections. Pack searches cover each record's name, alternate names, and dump tags.
- `--title-index JSON` selects a `rom-weaver-identify-title-index-v1` file for `--name`. It returns base titles, pack slugs, and scores under `details.identifyTitles.matches` in JSON output. It cannot be combined with `--database`, `--system`, or `--size`.
- `--limit N` caps the number of matches `--name` returns. The default is 50. `N` must be at least 1, and `--limit` without `--name` is an error.
- `--system NAME` searches only one system's pack. It takes a canonical platform name or a common alias (`snes`, `nes`). The names available depend on the installed identify index (for example `psx` resolves only once the index is installed). An unknown name is an error.
- `--database-dir DIR` names the directory of installed packs (`*.pack` plus an optional `catalog.json`, or the `full-v1/` tree installed by `setup`).
- `--exhaustive-database-search` searches every installed pack instead of only the packs the detected platform routes to.
- `--offline` is accepted for compatibility and only adds a debug log line. Identify never uses the network.

### Identify database directory

Installed packs live in one directory. The default is the per-user data directory: `$XDG_DATA_HOME/rom-weaver/identify` on Linux (`~/.local/share` fallback), `~/Library/Application Support/rom-weaver/identify` on macOS, `%APPDATA%\rom-weaver\identify` on Windows. `ROM_WEAVER_DATA_DIR` overrides the base; `--database-dir` overrides the full path. An empty `ROM_WEAVER_DATA_DIR`, `XDG_DATA_HOME`, or `APPDATA` counts as unset, and a relative `XDG_DATA_HOME` is ignored.

### `setup`

`rom-weaver setup` installs the identify packs and the cheat shards into the directory above, downloading them from this version's GitHub release. It is for source builds such as `cargo install`. Release binaries have this data built in, so there `setup` downloads nothing unless you pass `--force` or `--from`.

A per-user copy that another release installed is replaced, not reported as current. `setup` checks the user-installed `full-v1/` database; data beside the executable does not satisfy that check.

- `--database-dir DIR` installs somewhere other than the per-user data directory.
- `--from ARCHIVE` installs a local `rom-weaver-identify-data.tar.br` and makes no network request. Its packs are verified against the index it carries. This check does not establish that the archive came from the same release as the CLI.
- `--force` downloads again even when the database is already installed.

Human output confirms installation or an existing database on stderr; `--quiet` suppresses that confirmation.

Without `--force` an installed database is reported, not re-downloaded, so the command is safe to repeat. `--from` states the intent to install that archive, so it replaces an installed database the way `--force` does. JSON output carries `packs`, `downloaded`, and `database_dir`; `downloaded` is `false` for a `--from` install.

### `database` subcommands

Native builds only; the browser build reports them as unsupported. Every subcommand accepts `--database-dir DIR`.

| Subcommand | Purpose |
| --- | --- |
| `list` | List every catalog platform, its source, and whether its pack is installed. |
| `status` | List the installed pack files: slug, format, size, and sha256. |
| `path` | Print the identify database directory. |
| `remove <SYSTEM>` | Remove one system's installed packs and cheat shards from the user database directory. |
| `install <SYSTEM> [--from <ZIP>]` | Install one Redump system pack, from a download or a local Redump DAT ZIP. |
| `install --from <ZIP>` | Install a pack for every system in a local Redump DAT ZIP. |
| `install --all` | Download and install the pack of every Redump system. With `--from`, the same as `install --from` alone. |
| `install <GROUP> [--from <ARCHIVE>]` | Install one optional pack group, from a download or a local archive: `optional-arcade`, `optional-computers`, `optional-engines`, `optional-mobile`, or `optional-extended`. |
| `update [SYSTEM] [--from <ZIP>]` | Update one or all installed Redump packs. Without `--from`, download current DAT files. |

`status` includes raw packs in the database directory and compressed packs under `full-v1/packs/`. Size and SHA-256 describe the stored file bytes, including compression. When both copies exist for one slug, the raw pack takes precedence. `remove` deletes both copies and their cheat shards; it does not delete data packaged beside the executable.

Each optional pack records its release and sha256 in `index.json`. The CLI uses its built-in copy when the installed entry is older or unmarked and the pack still matches that sha256. It uses the installed pack for equal or newer releases. A pack you imported over an installed one does not match, so the CLI uses your import. It also uses the installed file when the entry has no sha256 or there is no built-in copy.

Lookup leaves installed files in place.

[`setup`](#setup) installs the default database. These subcommands change it afterwards: `install`, `update`, and `remove`. Each prints one line on stderr that says what it did. `-q` hides it. An import that leaves out games over the size limits of a pack also warns with their count, which JSON reports in `details.skipped_over_caps`.

`<SYSTEM>` is a canonical platform name or alias. Platforms that OpenGood covers stay built in and do not install from Redump.

`optional-computers` contains these families:

- Amstrad, Atari computers, Commodore, Enterprise, Memotech, MSX, and SAM Coupé.
- Sharp, Sinclair, Tandy, Tangerine, Thomson, and Videoton.

### Identify result

A match lists pages about the game on ROM hack websites. The text output prints them under `Hack links:`. JSON adds `hack_links` to each match. Each link has a `site`, a `label`, a `url`, and a `kind`. `direct` is a page about that game. `search` is a site search, given when no page is known. The text output leaves the links out of a `--name` search.

The terminal report has the `matched`, `ambiguous`, or `unknown` status. JSON reports put the typed result in `details.identify`. Optional result fields, present when known:

- `quality`: `exact`, `partial`, or `metadata_only`.
- `condition`: `database_required` (no pack is available at all, or the detected platform's pack is not installed) or `unsupported_media_profile` (the detected or `--system` platform's pack expects per-track hashes but the input was hashed as one payload). When packs are available but no platform is detected or requested, identify reports neither condition. Both come with a `hint` naming the cause; identify never downloads a pack itself, so a missing database is installed with `rom-weaver setup`. `status` stays `unknown`.
- `platform_candidates`: detected platforms with `confidence` and `evidence`.
- `media`, `components`: the input's media kind and hashed components.
- `database`: the pack that answered - `source`, `pack_format` (`RWFP1`), and `canonicalization_profile`.
- `matches[].provenance`: every source that contributed the matched hash record.
- `matches[].legacy_variant`: true for an OpenGood-only record.
- `matches[].dump_tags`: preserved GoodTools status tags for a legacy variant.
- `matches[].expected_components`: the matched record's own components - `size` and every checksum the database holds, plus `filename`, `hash_scope`, and the one-based `track` on a per-track disc record. A partial check reads the checksums it does not itself carry from here.
- `matches[].game_id`, `matches[].region`, `matches[].language`, `matches[].disc_number`, `matches[].revision`, `matches[].parent`: record metadata, each present when the pack holds it.
- `evidence`: `required_components_matched`, `required_components_total`, and `layout_matched`.

CUE/GDI/CHD inputs are identified per selected payload track, not yet as complete track sets. A single matched data track reports `quality: "partial"`, with `evidence` counting the required components that did not match.

A `--hash` run has no input components, so `components` reports the matched record's components instead of the input's.

## Audit

`audit` identifies every file in a folder and reports each one. It needs installed identify packs or a `--database` pack, and performs no network access.

| Flag | Meaning |
| --- | --- |
| `-i`, `--input DIR` | Required. The folder to check. A positional `DIR` works too. |
| `--rename` | Rename each `matched` file to its dump name, in its own folder. |
| `--no-recursive` | Check only the folder's top level. |
| `-d`, `--database PACK`, `--system NAME`, `--database-dir DIR` | Choose the identify data, as in [Identify flags](#identify-flags). |
| `-j`, `--threads auto\|N` | Threads for hashing. Default `auto`. |

Each file gets one status:

| Status | Meaning |
| --- | --- |
| `matched` | Its checksums belong to one dump name. |
| `bad_dump` | Its checksums belong to one dump name. The data marks that dump as bad with a `b` tag, such as `[b1]`. OpenGood records and a few Libretro records carry this tag. Most of the data does not mark bad dumps. |
| `ambiguous` | Its checksums belong to dumps with different names. |
| `unknown` | No dump has its checksums, or it could not be checked. `note` gives the reason when there is one. |

A file that matches only in another form gets that form's status. Examples:

- The file without its copier header.
- The file with its header checksum repaired (`fix-header`).

`variant` names the form. With `--rename`, a `matched` one is renamed. Its bytes stay as they are.

Otherwise a damaged or changed file is `unknown`. The exception is an exact copy the data lists. Checksums cannot show how close a file is to a good dump. Other GoodTools tags, such as overdump `[o1]` or trainer `[t1]`, count as `matched`. The stored bytes and another form of them can both match. An example is the ROM without its copier header. The stored bytes then decide.

These files are reported together or not at all:

- A `.cue` or `.gdi` and the track files it names are one entry. It is `matched` when its files include every track the data lists for one title. The sheet's own text is not compared, because it changes with the track names. The built-in data lists only the main data track of most discs. So audio tracks are checked only with an imported Redump pack.
- A CHD or archive that holds one disc is unpacked to a temporary folder. It is then checked the same way. An archive that holds several ROMs is `unknown`.
- One `.bin` that holds several tracks is `unknown`, because the data lists each track by itself.
- Text, pictures, checksum files, and system files such as `.DS_Store` are skipped and listed in `skipped`.
- A `.sbi` that shares its name with another file goes with that file and is not listed.
- Links to folders are not followed. A file or folder that cannot be read, such as a broken link, gives a warning.

`--rename` keeps each file's extension and changes no file inside an archive. A disc's track files, sheet, and LibCrypt `.sbi` are renamed as [`rename`](#rename) does. A track file with no sheet takes the track's own name, such as `Game (Track 2).bin`. Saves, patches, and playlists that use the old name are not changed.

A `matched` file keeps its name, with a warning, in these cases:

- It is a link or the target of one.
- It is one part of a set, such as `.wbfs` with `.wbf1`.
- Another disc sheet names its tracks.
- The [File names](#file-names) rules would change the dump name.

There is no `--force`. If a new name is taken, or two files would share one, nothing is renamed. The command lists every such name and exits with code 1. A failed or cancelled run puts files back under the [`rename`](#rename) rules. `--rename --dry-run` checks the files, lists each old and new name, and reports the same errors. `--dry-run` alone checks only that the folder can be read.

Finding unknown files or bad dumps is not a failure, so the exit code is 0.

The JSON result holds `details.audit` with these fields:

- `folder`.
- The counts `matched`, `bad_dumps`, `ambiguous`, and `unknown`.
- `files`: each entry has `path` and `status`. When known, it also has `names`, `platform`, `variant`, `tracks`, and `note`.
- `skipped`.
- `renames`, only with `--rename`: a list of `from` and `to`.

A run that stops on a taken name still reports `details.audit`, without `renames`.

Procedure: [Check a folder of ROMs](../how-to/identify-and-hash-files.md#check-a-folder-of-roms).

## Checksum

`checksum` computes CRC32, MD5, and SHA-1 when `--algo` is omitted. Passing `--algo` replaces that default set; repeat the flag or separate values with commas to compute multiple algorithms.

`checksum` takes one or more `-i, --input` files, or one or more `FILE` arguments. Several files are hashed in the order given with the same options. Human output prints one block per file, each led by a `File` line naming it. Each block otherwise matches that file's single-file output. JSON output puts each file's details, plus its `path` and `label`, in `details.files`.

A file that fails does not stop the others. Human output prints an error naming the file on stderr. Its `details.files` entry holds `path`, `label`, and `error` instead of the details; `error` has `code`, `kind`, and `message`. The command then exits with a failure.

An unsupported `--algo` or an invalid `--expect-in` fails once, before any file is read.

Human checksum output includes the primary digests and each applicable variant digest. When the hashed bytes come from inside an archive, a `Source` line names the archive and the member, as in `one-rom.zip → game.bin`. With `--no-extract`, the `Source` line names the input alone. `--probe` also reports the detected platform or disc format and ROM header details.

Native `checksum --digest --algo ALGO` prints only the primary checksum in lowercase, followed by one newline. It requires exactly one algorithm and one input file. It prints no filename, label, variant checksums, color, or elapsed time. `--quiet` retains the digest and any warnings; progress, warnings, and errors use stderr. A failed operation prints no digest. `--digest` conflicts with `--json`, `--jsonl`, and `--dry-run`.

`--start BYTE` and `--length BYTES` hash a byte range. Both take a decimal count, or a hexadecimal one with a `0x` prefix. So `--start 0x200` equals `--start 512`. `--no-trim-fix` skips the extra checksums that show how a trimmable ROM hashes trimmed or untrimmed; `identify` accepts it too.

`--expect-in ALGO=HEX` fails unless the hashed bytes have that checksum. It uses the [expected input checksum syntax](#checksum-flags) of the patch commands. It is repeatable and comma-separable, and accepts checksum tokens only. An expected algorithm missing from `--algo` is computed too. The comparison uses the primary checksum of the hashed bytes, after archive extraction and within any `--start`/`--length` range. A mismatch exits 1 with error code `checksum.expect_in_mismatch` and names the algorithm, the expected value, and the actual value; when a variant digest has the expected value, the message names that variant. A match adds a `Verified` line to human output and `details.verified_checksums` to JSON. Without `--expect-in`, output is unchanged.

`--digest` retains the normal input semantics: archives open automatically, `--no-extract` hashes the archive bytes, and `--start`/`--length` select a byte range. It is not a checksum-file verification mode.

## Verify

`verify` checks CHD files only. It decodes every hunk of a CHD and compares the result with the checksums in its header. Those are the data SHA-1 and, for CHD v4 and later, the overall SHA-1. The overall SHA-1 also covers the checksummed metadata. It writes no output file.

| Flag | Meaning |
| --- | --- |
| `-i`, `--input CHD` | Required. The CHD to check. A positional `CHD` works too. |
| `--parent CHD` | The parent of a differential CHD. Required for a differential CHD, refused for any other. |
| `-j`, `--threads auto\|N` | Threads for decoding. Default `auto`. |

On success, `verify` prints the verdict, the size of the data inside the CHD, and each checksum once. When the header stores no SHA-1, it prints the computed data SHA-1.

The command fails, with exit code 1, when a hunk cannot be read or decoded; the error names the hunk. It also fails when a computed SHA-1 differs from the stored one; the error gives both. A CHD whose header stores no SHA-1 passes with a warning. There is nothing to compare. `details.chd` holds `hunks`, `logical_bytes`, `computed_raw_sha1`, `raw_sha1`, `sha1`, `parent_sha1`, and `sha1_verified`.

## Save Editor

`save identify`, `inspect`, `get`, `set`, and `export-schema` take one save: a positional path, or `-i` or `--input`. `identify`, `inspect`, `get`, and `export-schema` do not write a file. `get` also takes one field ID.

`save export-schema` requires a save path, including when `--game` selects the handler. A missing path is a usage error with exit code 2.

`save set` takes one or more `FIELD=VALUE` assignments. It checks all assignments before it changes a copy. `-n` or `--dry-run` returns the change preview and writes nothing. Human output reports on stderr when the requested values already match the save; `--quiet` retains this explanation.

Without `-o` or `--output`, `save set` writes a free sibling name such as `game-edited.sav`. It adds a number when that name exists. It writes nothing when the save already holds the requested values. An explicit output path is always written, with an unchanged copy in that case. A PlayStation 2 export that is only read becomes a `.psu`, as an edit does. The path must not exist unless `--force` is present, and must not name the source file.

`--game GAME_ID` selects a compatible handler when recognition is ambiguous. On a PlayStation 2 memory card, `GAME_ID@DIRECTORY` selects one slot directory. A plain `GAME_ID` selects the first. An unknown directory fails and lists the available ones. An ID that is not in `save list-games` fails with `save_game_unsupported` and names the ID, except in `save identify`, which reports the save as unrecognized. `--rom-sha1 SHA1` supplies a known ROM identity to recognition. The SHA-1 value contains 40 hexadecimal characters.

`save inspect --raw-save` adds `raw_save` to the details. It holds the game's own save bytes as lowercase hex, with no container wrapper. For a Nintendo 64 combined or Controller Pak set file, it holds only the window the game edits, in the game's byte order. A `.psv` reports its 128 KiB card.

[Save Editor support](save-editor.md) lists the accepted game IDs, input layouts, and fields.

`save list-games` returns all supported game definitions and fresh-generation game IDs. `save create` accepts `--game`, `--template`, optional `FIELD=VALUE` assignments, `--output`, `--dry-run`, and `--force`. Without a template, `--game` selects a supported fresh initializer. Output is required unless `--dry-run` is set.

Text-mode `save set` and `save create` print each save warning as a `warning:` line on stderr. Human dry-run output shows field changes and a no-write notice. [Create saves with the CLI](../how-to/create-game-saves-cli.md) gives the procedures.

`save convert` takes one or more saves, as positional paths or repeated `-i` or `--input`. It also requires `-f` or `--format`. Only a Nintendo 64 target takes more than one: `n64-srm`, `n64-files`, or `retroarch` with `--system n64`. The `retroarch` target requires `--system`.

Without `-o` or `--output`, it writes beside the first source, under the same name with the target's extension. It adds `-converted` when that name is the source or already exists. With `n64-files`, or when a memory card holds several saves, `--output` names a folder, and the default is the first source's folder. An explicit output path must not exist unless `--force` is present. It must not name a source, template, or ROM.

JSON details list the source layout, the target, and each output's path and size under `save_convert`. [Save conversion](save-editor.md#save-conversion) lists the targets and options.

The application includes every supported save definition. `save list-games` reports the complete registry. Adding game support requires an application update.

## Cheats

`cheat list --input ROM` detects the system, loads its shard, and matches the game. Each row contains ID, delivery, raw code, and description. `--json` returns these in `details.cheat_list`. `--cheat` lists only the selected cheats.

`rom-weaver setup` installs shards alongside identify packs. The [cheat database reference](cheat-database.md#cli-database-directory) lists filenames and compression precedence.

Without an override, the first matching system shard wins:

1. `<identify database directory>/cheats` (legacy user shards).
2. `<identify database directory>/full-v1/cheats` (the copy installed by `setup` for this release).
3. Built-in shards.
4. `<executable directory>/share/rom-weaver/identify/v1/cheats` (packaged data).
5. `<executable directory>/../share/rom-weaver/identify/v1/cheats` (prefix-installed data).

A `full-v1` copy from another release comes last. An unmarked `full-v1` copy comes last when built-in data exists.

Published release binaries check packaged data beside the executable. Explicit directory and environment overrides win even with a missing shard.

Delivery is `rom` or `unsupported`. Matches are `exact` (checksum), `title` (normalized file name), or `manual` (`--game`). Each run prints CC-BY-SA-4.0 attribution once.

These flags also appear under `Cheats` in `patch apply`, `patch create`, and `weave create` help.

| Flag | Meaning |
| --- | --- |
| `--cheat ID_OR_DESCRIPTION` | Select by record ID or exact description. Repeatable. Multiple description matches fail with `cheat_selector_ambiguous`. |
| `--cheat-database DIR` | Shard directory. Defaults to `$ROM_WEAVER_CHEAT_DATABASE`, then the discovery order above. |
| `--cheat-system SYSTEM` | `nes`, `snes`, `genesis`, `32x`, `sms`, `gamegear`, `sg1000`, `gameboy`, `gameboy-color`, `gba`, or `psx`, when the ROM header does not say. `sg1000` and `psx` decode codes but have no cheat database, so a command that needs the database (such as `cheat list`) fails with exit code 1; a weave with code snapshots still applies. An unknown value is a usage error with exit code 2. |
| `--game ID` | Use this database game ID instead of matching by checksum or title. |
| `--allow-cheat-conflicts` | Later cheats win at conflicting offsets. Otherwise, different `rom` cheat values for one byte fail with `cheat_write_conflict`. No effect on `cheat list`. |

`patch apply --cheat` bakes the selected entries into the output ROM, after the patch chain. Selecting an `unsupported` entry fails the run. `--game` and `--cheat-system` need a `--cheat`, or a weave with cheats. Using either without both is a usage error, exit code 2.

`patch create --cheat` puts the selected `rom` entries in the patch. It names each selected entry it cannot bake in under `details.skipped_cheats`. Without `--cheat`, it requires `--modified`, `--patch`, or `--code`.

The directory layout is in [Cheat database reference](cheat-database.md). The recipes are in [Bake cheat codes into a ROM](../how-to/bake-cheat-codes.md).

## Patching

The flags shared by `patch apply` and `patch validate`. The task-shaped recipes live in [Apply patches from the CLI](../how-to/cli-apply.md).

Under `Basic`, `patch apply --help` puts the common `--input`, `--patch`, and `--output` task first. The complete list uses the `Basic`, `Archives and weaves`, `Checksums`, `Compatibility`, `Cheats`, and `Performance` headings.

### Inputs

Repeat `--patch` to run patches in order. By default (`auto`), ROM Weaver checks checksums to tell whether each patch expects the original ROM (`base`) or the output of the previous patch (`previous`). `--default-patch-basis base` marks all patches as targeting the original ROM, while `previous` marks each patch as depending on the patch before it. `--patch-basis` overrides that shared setting for the `--patch` immediately before it.

`--patch-basis auto` means different things on two commands. On `patch apply` and `patch validate`, it ignores the shared basis. It infers that patch's input from checksums. On `weave create`, it keeps the shared `--default-patch-basis`, because a weave cannot record a per-patch `auto`.

Leave `--patch` out entirely and ROM Weaver looks for RetroArch-style patches sitting next to the ROM inside the input archive. A `rom-weaver-weave.json` can supply the ROM, patch order, input rule, checks, and output name.

For a `.cue` or `.gdi` input, `--target GLOB` names the track that gets the patches. It must match exactly one track. A disc with one track needs no `--target`.

On a disc with several tracks, the first patch's source CRC32 picks the track. When that is missing or matches several tracks, pass `--target`. A DCP patch selects its own track and rejects `--target`.

### Output and compression

For an ordinary file apply, `--output` is optional. Without it, the command writes the raw patched ROM to a sibling named `<input-stem>-patched.<rom-extension>`, including for `.bin` inputs, and adds a numeric suffix when that path already exists. Weave applies keep their weave-provided output behavior.

Without an explicit compression flag, an output extension matching the selected ROM leaf writes raw ROM bytes, except an explicit `.bin` output: it is ambiguous between a raw ROM and a disc image, so it requires `--no-compress` or an explicit `--compress-format`. A registered creatable container extension selects that container. Unknown or ambiguous extensions fail rather than selecting a format silently.

`--no-compress` and its compatibility alias `--raw` force raw output. `--compress-format`, `--compress-codec`, and `--compress-level` remain the canonical compression flags; `--format`, `--codec`, and `--level` are accepted aliases on `patch apply`. `-f` is the short form of `--compress-format` on `patch apply` and `patch undo`. `--no-compress` cannot be combined with `--compress-format`, `--compress-codec`, or `--compress-level`.

DCP patches need a Dreamcast `.cue` or `.gdi` input. They rebuild the GD-ROM data track and reassemble the disc. The rebuilt track uses raw MODE1/2352 sectors, and the output sheet declares that for cooked GDI and non-raw CUE sources.

They cannot chain with another patch or combine with cheats (`--code`, `--cheat`, or required weave cheats), header transforms, or checksum options. They are rejected when a `.gdi` gives the data track a non-zero file offset. See [Apply patches from the CLI](../how-to/cli-apply.md).

With `--no-compress`, a `.cue` or `.gdi` output receives the whole disc, with its tracks beside it; any other output path receives only the rebuilt data track. The JSON result names that track in `details.dcp_data_track`.

<a id="bundle-detection"></a>

### Weave detection

When `patch apply` detects a weave from its positional input, the canonical `rom-weaver-weave.json` name is the fast path. It also content-probes valid plain `.json` files and root-level `.json` members inside archives. A stream-compressed positional weave needs a canonical name such as `rom-weaver-weave.json.gz`; pass a differently named one explicitly with `--weave`.

The legacy `rom-weaver-bundle.json` name and its compressed forms remain readable. Both recipe names use the same version 1 and version 2 fields. Created archives contain identical `rom-weaver-weave.json` and `rom-weaver-bundle.json` members.

`patch apply --with GLOB` and `--without GLOB` match a weave patch's `name` or file name, and both are repeatable. A pattern that matches no patch fails the apply. `--with`, `--without`, and `--without-cheats` fail when the input is not a weave, and `--with` and `--without` also fail alongside explicit `--patch` flags, which replace the weave's patch list.

Weave version 2 requires `patchBasis`. Weave version 1 remains readable and uses automatic inference. Per-entry `basis` values override the shared weave rule.

<a id="bundle-execution-targets"></a>

### Weave execution targets

A version 2 weave patch entry can use `target` and `input` to say which ROM, disc track, or earlier patch output it reads and updates. Both take either a ROM reference (`rom: true`) or the output of an earlier patch (`patch: "producer-id"`), with an optional `member` name for an archive file or disc track. When you pass a single bare file instead of an archive or disc, it always stands in for `rom.member`; any other `member` matches only if its filename or checksums match that single file, and one file cannot stand in for two different members (the command asks for the archive or disc instead).

| Field | Execution behavior |
| --- | --- |
| `target` | Continues the selected patch chain for that ROM or track. The first selected step starts from that target's original bytes. |
| `input` | Reads the exact referenced bytes, such as an earlier patch's output, regardless of optional patches skipped later in a chain. |
| Both | Reads `input` and saves the result onto the `target` chain. |
| Neither | Runs in normal top-to-bottom order on the main ROM. |

When the identify database is installed and `rom.checks` matches a multi-track disc record, ROM Weaver automatically fills in expected `crc32`, `md5`, `sha1`, and `size` checks for the first patch on each disc track that does not declare its own `input` or `inputChecks` (matching by file name first, then track number). Those checks run against the track bytes before the patch applies, while authored `inputChecks` are skipped if an earlier optional patch on the same target was turned off.

A chain check failure (`patch.chain.input_mismatch`, `patch.chain.output_mismatch`, `patch.base.input_mismatch`) also includes the database's `expected_title`, `expected_platform`, `expected_region`, and `expected_revision` when known. Both features are best effort and change nothing if no database is installed.

An earlier patch referenced by `patch: "id"` must be selected and appear before the patch that uses it. Member selection works on both original ROM files and generated outputs, and references read the intermediate patched bytes before final compression or disc rebuilding. `basis` and `patchBasis` control which checksum checks are enforced, not which input bytes are read; `checkStates` and check-reference fields share expected checksum states across patch entries. Output compression remains an apply-time option.

### Checksum flags

- Formats that carry their own checksums are verified strictly. `--ignore-checksum-validation` applies the patch anyway, which can produce a broken ROM.
- An APS (N64) patch also records whether the ROM it was made from was byte-swapped (v64), and `--ignore-checksum-validation` does not skip that check. A v64 source for a patch made from a non-v64 ROM, or the reverse, fails with a message that names `--n64-byte-order byte-swapped` or `--n64-byte-order big-endian`. See [Apply an N64 patch regardless of byte order](../how-to/cli-apply.md#apply-an-n64-patch-regardless-of-byte-order).
- `--expect-in ALGO=HEX` stops unless the ROM about to be patched matches.
- `--expect-out ALGO=HEX` fails unless the finished ROM matches.
- `--assume-in ALGO=HEX` takes a checksum on trust rather than reading the ROM to compute it. It is a speed option for scripts and verifies nothing.
- `--patch-input-check ALGO=HEX` and `--patch-output-check ALGO=HEX` check the bytes before and after the preceding `--patch`. They also accept an exact size, `size=N`.

### Header and byte-order flags

- `--patch-header auto|keep|strip` decides whether each patch applies to the ROM with or without its copier header. Auto compares source checksums per patch. For the first patch only, missing checksum evidence can trigger record, format-validation, and platform-header inference. See [How ROM Weaver picks a patch's bytes](../explanation/patch-formats.md#how-rom-weaver-picks-a-patchs-bytes).
- `--output-header auto|keep|strip` decides whether the finished ROM keeps its header. Auto keeps required format headers and recognized NSRT dump metadata, and removes other supported copier headers.
- `--repair-checksum` repairs supported internal checksums and compatibility header fields after patching. [Header detection and repair](formats.md#header-detection-and-repair) lists the systems and the ROMs it leaves unchanged. With `--output -`, its warnings go to stderr.
- `--n64-byte-order auto|keep|big-endian|little-endian|byte-swapped` puts an N64 ROM in the interleaving a patch expects. Auto matches the patch's source CRC32; for the first patch, a patch that carries no checksum falls back to the shape of its changes, and the report label names an order settled that way. The output is written back in the order the input arrived in. See [How ROM Weaver picks a patch's bytes](../explanation/patch-formats.md#how-rom-weaver-picks-a-patchs-bytes).

### Extras

- `--code` bakes a supported device code into the ROM, as if it were a patch. [Device codes](#device-codes) lists its companion flags and limits.
- `--emit-weave PATH` also writes a `rom-weaver-weave.json` recording the run: the ROM's checksums, the patches in order, database cheats, the output name, the `--output-header` choice, and the result's checksums. Both sets of checksums describe raw ROMs. For an archive input, they are those of the ROM inside it. For a compressed output, they are those of the patched ROM before compression. A disc result gets no checksums. When you pick a ROM inside an archive at the selection prompt, the weave records it as `rom.member`. The exceptions are a nested archive and a name that also matches other entries. For a plain ROM the file is byte-identical to the equivalent `weave create` call. A weave has no place for `--repair-checksum`, `--n64-byte-order`, `--code`, `--allow-cheat-conflicts`, `--ignore-checksum-validation`, `--msu1`, `--no-extract`, `--no-ignore`, or the picks made with `--filter`, `--select`, `--patch-select`, and `--target`. When the run used one of them, the command warns and names it; a replay needs the same option. It carries no per-patch names or authors; for those use `weave create`, `weave create --from`, or `--tui`.

  `PATH` must not exist unless `--force` is present, and must not name the ROM, a patch, a source weave, an `--msu1` path or one of its pack files, or the output. These checks run before patching, and in a dry run. A weave that cannot be written after patching keeps the ROM and reports a warning.
- `--msu1 PACK` also copies an MSU-1 audio pack beside the output, renamed to match it, as [`rename`](#rename) does for a pack. `PACK` is a folder, a `.zip` or `.msu1` archive, or `.msu` and `.pcm` files. Repeat the flag for each file. A pack that `rename` would refuse stops the command before patching. The output must not be an `--msu1` path or one of its pack files, even with `--force`. A copy that fails after the ROM is written keeps the ROM and reports a warning. `--force` also replaces existing pack files. A dry run adds the planned copies to its plan. Without an `-o` file, a `--weave` dry run only notes them, since it does not resolve the output name. `--msu1` cannot be used with `-o -`.
- `--tui` collects each patch's name, version, author, and optional state. It also collects an output name, applies patches, and writes the weave to `rom-weaver-weave.json` in the current folder. The suggested output name is the `--output` file name, or `<input-stem>-patched.<extension>` without `--output`. It records a ROM picked at the selection prompt as `--emit-weave` does. It records `--output-header`, `--default-patch-basis`, `--expect-out`, and each patch’s `--patch-header`, `--patch-basis`, `--patch-input-check`, and `--patch-output-check`. It warns about `--ignore-checksum-validation`, `--msu1`, `--select`, `--patch-select`, and `--target`, which the recipe does not hold. It needs a terminal and explicit `--patch` files. Re-opening a weave (`--weave` or a canonical weave input filename) is rejected before patching. `--emit-weave` is rejected too, because the recipe path is fixed. Cheat settings (`--code` and `--cheat`), `--repair-checksum`, a non-`auto` `--n64-byte-order`, and `--patch-basis auto` beside another shared basis are rejected before patching because the recipe cannot record them. These runs require omitting `--tui`. `--force` permits replacing both the patched ROM and recipe. The recipe destination must differ from the input and every patch. It must also differ from the patched output, including inferred filenames and appended compression extensions. If recipe creation fails after patching succeeds, the command fails and reports the kept output.

### Device codes

| Flag | Values |
| --- | --- |
| `--code CODE` | One or more codes. Repeat the flag, or join codes in one value with `+`, commas, or newlines. |
| `--code-system SYSTEM` | `nes`, `snes`, `genesis`, `32x`, `sms`, `gamegear`, `sg1000`, `gameboy`, `gameboy-color`, `gba`, or `psx`, when the ROM header does not name the console. The `game-boy`, `game-boy-color`, and `game-gear` spellings that `probe` reports also work. An unknown value is a usage error with exit code 2. |
| `--code-kind KIND` | `auto` (default), `game-genie`, `gameshark`/`par`, `xploder`, `pro-action-rocky`, `gold-finger`, `game-shark-v1`, `game-shark-v1-raw`, `action-replay-v3`, or `action-replay-v3-raw`. |

- `auto` detects 14-character SNES Gold Finger codes. Eight-digit NES Pro Action Rocky codes need an explicit `--code-kind`, because their shape is ambiguous.
- GBA defaults to Xploder. Versioned GBA kinds preserve and decode the complete block; raw kinds accept the corresponding decrypted form.
- Only cartridge-ROM writes can bake. Runtime-memory writes, SRAM Gold Finger codes, conditionals, and unsupported device operations are rejected.
- On `patch apply`, `--code-system` without a `--code` is a usage error with exit code 2, and so is `--code-kind` with any value other than the default `auto`.
- Codes are applied after the last `--patch`. They cannot be combined with `--patch-header strip` or `--n64-byte-order`.
- `patch create` takes the same three flags in place of `--modified` and writes a patch holding only the codes' byte writes.

The recipe is [Bake cheat codes into a ROM](../how-to/bake-cheat-codes.md).

### Validation

`patch validate` parses and checks the patch chain without keeping an output ROM. It can write temporary files while applying patches. It verifies the checksums available in each format; formats without result checks cannot establish that the output matches the author's intent. When a chain of more than one patch fails, the error names the failing patch and its position. An example is ``patch 2/2 (`followup.bps`): ...``. `patch apply` uses the same form.

`patch validate` also checks a [weave](#weaves). Pass the weave with `--weave`. A weave that names or holds its own ROM can be the `--input`. The command runs the weave as `patch apply` does, in a temporary folder, and discards the result.

Its verdict matches `patch apply` for the ROM, patches, cheats, and recorded checksums. It does not check the output name or its compression, so a weave needs no output name.

- `--with`, `--without`, and `--without-cheats` choose the parts of the weave to check, as on `patch apply`.
- `--patch`, `--patch-select`, `--patch-basis`, `--patch-input-check`, `--patch-output-check`, `--independent`, and `--plan` cannot be used with a weave.
- `--expect-in` accepts only checksums with a weave.
- `patch validate` has no `--allow-cheat-conflicts`, `--msu1`, `--repair-checksum`, or `--target`. A weave that needs one of them on `patch apply` fails the check.

With `--dry-run`, `patch validate` validates no patches. It checks that the ROM and the patches or weave can be read. It also checks that `--select` has an archive to use. With a weave, `--select` is checked only together with `--no-extract`. It says that no patches were validated and exits `0`.

- `--expect-in` adds a check on the ROM itself, and accepts a checksum (`ALGO=HEX`), an exact size (`size=N`), or a minimum size (`min-size=N`).
- `--patch-header` and `--n64-byte-order` put the ROM in the form the patches expect before checking; N64 byte order defaults to matching the patch's source CRC32.
- `--patch-header auto|keep|strip` checks the ROM with or without its copier header. The default, `auto`, decides for the first patch as `patch apply` does. One value covers the whole chain.
- `--default-patch-basis base|previous|auto` sets the shared input relationship. The default is `auto`.
- `--patch-basis base|previous|auto` overrides one patch. It binds to the preceding `--patch`; the other patches keep the shared basis.
- `--independent` checks each patch separately against the original ROM. It reports every verdict instead of stopping at the first failure, and exits `1` when any patch fails (all passing exits `0`).
- `--plan` reports the order, input basis, and verdict of each patch without applying the chain, so mid-chain patches that depend on earlier output are reported as deferred instead of failed. It only reports: a failed verdict still exits `0`, so read the verdicts from the summary or `details.patch_validation` under `--json`.
- `--patch-input-check ALGO=HEX` and `--patch-output-check ALGO=HEX` supply the checksums the preceding `--patch` should see going in and produce, for formats that do not carry them.
- A mid-chain patch with an original-ROM basis (declared, or inferred from its checksums) is checked against the original ROM and runs without its embedded source and target checks, as `patch apply` runs it.

Under `--plan` and `--independent`, structural parser failures set `unreadable: true` in `details.patch_validation.per_patch`. Messages retain the parser diagnostic. A ROM mismatch does not mark the patch unreadable.

### Undo a PPF3 patch

`patch undo` restores saved bytes from a PPF3 patch with undo data. Any other patch, or a PPF3 patch without undo data, is an error. Required: the patched ROM (`--input` or a positional `FILE`), `--patch`, and `--output`. Output paths must differ from both inputs. An existing output stops the command unless `--force` is given.

Invalid undo data is rejected before writing; failed undo or compression preserves existing outputs. It cannot reverse unrelated later edits.

Inputs support automatic extraction. `--select` chooses the ROM member; `--patch-select` chooses the patch. `--no-extract` disables extraction; `--no-ignore` includes ignored members.

For disc sheets, `--target` selects a track when ambiguous. Raw `.cue`/`.gdi` output includes companion tracks; compression preserves unchanged tracks.

Compression flags and aliases follow [Apply's output policy](#output-and-compression). `.bin` requires `--no-compress` or an explicit format; extension/format disagreement warns. `--threads` controls extraction and compression.

Procedures: [Undo PPF in the browser](../how-to/undo-ppf-browser.md) and [Undo PPF from the CLI](../how-to/cli-apply.md#undo-a-ppf-patch).

## Patch creation metadata

`patch create --patch PATH` takes the place of `--modified`. It applies the patch to a temporary copy of `--original`, as `patch apply` does. It then writes the difference in the output format. Repeated `--patch` flags apply in order and become one patch.

The new patch fits the `--original` file as supplied, with its copier header and N64 byte order. `--ignore-checksum-validation` also covers the source patch's own checks.

The flag cannot be combined with `--modified`, `--code`, `--cheat`, or `--plan`. It rejects an archive, compressed container, or disc sheet as `--original`. It also rejects a `.dcp` patch in `--patch`. [Convert a patch to another format](../how-to/cli-create.md#convert-a-patch-to-another-format) has the recipe.

`patch create` rejects an output that refers to any input file, even with `--force`. That includes symbolic links and native hard links.

`patch create --format bps` indexes both inputs in memory under a 1 GiB suffix-index budget, so the original and modified files can total at most 214,748,364 bytes (about 204.8 MiB). A larger pair fails from file sizes alone, before any input is read, with an error that names this cap and suggests xdelta. With `--code` or `--cheat` the pair is the original twice (cheats patch bytes in place), so an original above 107,374,182 bytes fails before the cheats are applied. `--plan` omits `bps` from the format candidates for such a pair, selects xdelta as the default format, and reports the cap as `limits.bps_max_combined_input_bytes`. The webapp applies the same cap.

`patch create` compares raw input bytes, including archive and compressed-container headers. It does not extract ROM payloads. Creation and `--plan` reports identify inputs that may need `--no-extract` during application. When both inputs have the same bytes, every format still writes its patch and exits 0, and the report carries a warning that the patch will not change the output (PAT is the exception: it rejects identical inputs).

Applying container patches requires `--no-extract --no-compress` for exact reconstruction of Modified.

IPS32 creation rejects targets shorter than the original, including empty targets. IPS32 has no truncation footer. BPS, xdelta, and classic IPS support shrinking targets.

SOLID output accepts `--solid-system`, `--solid-game`, and `--solid-hack` for its three-string header. Any of `--solid-version`, `--solid-author`, `--solid-contact`, or `--solid-comment` selects the seven-string extended header. `--solid-extended` selects the extended header with empty extra fields. When `--code` supplies the changes and the extended header has no `--solid-comment`, the comment records the codes. These options require SOLID output and cannot be combined with `--plan`.

`--ppf-undo` writes PPF3 undo data (the original bytes under every record) so `patch undo` can revert the patch. It requires PPF output. Bytes the modified file adds past the original's end are restored as zeros, because PPF cannot shrink a file.

`--xdelta-secondary none|lzma|djw|fgk|auto` compresses an xdelta patch's own contents with one of xdelta3's secondary compressors. The default is `none`; `auto` keeps whichever of `djw` and `lzma` is smaller. `fgk` is explicit only: xdelta3 3.2 and later leave the FGK decoder out by default, so `auto` never picks it. It applies to xdelta output only: with `--format vcdiff` or any other format, a value other than `none` is an error, because plain VCDIFF has no secondary compression.

[Create patches from the CLI](../how-to/cli-create.md) provides a metadata example and reconstruction check.

<a id="bundles"></a>

## Weaves

`weave schema` prints the JSON Schema. The current schema is [rom-weaver-weave-v2.schema.json](../rom-weaver-weave-v2.schema.json). Version 1 weaves remain readable. Legacy [version 1](../rom-weaver-bundle-v1.schema.json) and [version 2](../rom-weaver-bundle-v2.schema.json) schema URLs remain available.

| Option | Meaning |
| --- | --- |
| `--rom-name`, `--rom-url` | Expected logical ROM name and remote source. A filename mismatch warns; checksum and size mismatches remain strict. |
| `--rom-member PATH` | Exact archive member or disc track recorded as the weave's ROM target. Its checksums describe that member. |
| `--output-name NAME` | File name the weave suggests for the patched ROM. |
| `--default-patch-basis base\|previous\|auto` | Shared input basis recorded as `patchBasis`. The default is `auto`. |
| `--patch-id`, `--patch-version` | Stable patch identity and author-controlled version. |
| `--patch-author`, `--patch-name`, `--patch-description`, `--patch-label` | Patch metadata. |
| `--patch-optional true\|false` | Marks the preceding patch optional; the value is required. |
| `--patch-source-url`, `--patch-header`, `--patch-basis` | Source URL, header policy, and input basis for the preceding patch. |
| `--expect-out` | Expected final result checks. |
| `--output-header auto\|keep\|strip` | Header policy for the finished ROM, recorded in the weave. |
| `--checksum ALGO`, `--algo ALGO` | Checksums to record for the ROM. Repeatable or comma-separated. The default is `crc32,md5,sha1`. |
| `--patch-input-check`, `--patch-output-check` | Expected checks around the preceding patch. The earlier spellings `--patch-expect-in` and `--patch-expect-out` still work but are hidden from `--help`. |
| `--assume-in` | Supplied ROM checksums, and optionally the exact size as `size=N`, used without reading the file to verify them. |
| `--weave ARCHIVE`, `--weave-rom ROM`, `--no-weave-rom` | Archive packaging, the file packed as the ROM, and exclusion of ROM bytes. `--weave-rom` and `--no-weave-rom` conflict. |
| `--msu1 PATH` | Packs MSU-1 audio into the `--weave` archive. Accepts a folder, a `.zip` or `.msu1` archive, or `.msu` and `.pcm` files. Repeat for each file. |
| `--schema-ref URL` | Adds a `$schema` URL; omitted by default. |
| `--from FILE`, `--from -` | Reads a specification from a file or stdin. File paths resolve against the spec directory, or the current directory for stdin. Explicit CLI values override the spec: `--patch` replaces the spec's patch chain and `--cheat` replaces its `cheats` array, in both cases wholesale. |
| `--cheat ID_OR_DESCRIPTION` | Records a cheat selection in the weave's `cheats` array. Needs `--input`. Takes the same selection flags as `patch apply`. |

Patch metadata options bind to the preceding `--patch`; options before the first patch bind to that first patch. Metadata can be omitted independently for each patch. `--from` preserves an existing `$schema`.

For `weave create --from`, a ROM entry needs a local `path` or a `url`; a URL-only ROM supplies `--rom-url`. Patch entries need local paths unless explicit CLI patches replace the spec chain. Checks-only ROM entries are rejected by `--from`, but remain valid in weaves read by `weave parse` and `patch apply`.

Version 2 weaves can record an MSU-1 pack in the optional top-level `msu1` array. Each path names a regular `.msu` or `.pcm` member of the weave archive.

`weave parse --output DIR` extracts those members. `patch apply` copies the pack beside the patched ROM under the ROM's output name. An explicit `patch apply --msu1 PATH` replaces the whole bundled pack.

<a id="bundle-cheats"></a>

### Weave cheats

The optional top-level `cheats` array records the cheat selection that produced a build, in selection order. `weave create --cheat` and `patch apply --emit-weave` write it. A weave needs at least one `patches` entry or one `cheats` entry. `weave create` warns when its `--cheat` selections write different values to one byte. Applying that weave needs `--allow-cheat-conflicts`. It does not check entries that a `--from` spec supplies.

| Field | Meaning |
| --- | --- |
| `id` | Cheat database record ID. Required. An exact description is also accepted; one that matches several records fails with `cheat_selector_ambiguous`. |
| `source`, `revision` | The database the ID belongs to and the revision it was selected against. |
| `description` | The record's description. |
| `code` | Raw code snapshot, so the entry still applies when the database is absent. |
| `codeKind` | Optional decoder for the snapshot. Explicit formats retain their type when the database is absent. |
| `optional` | When true an unresolvable entry is skipped and named in the report; omitted or false makes it fail the apply. |

Applying a weave resolves each entry by `id` through the cheat database at `--cheat-database`, then falls back to `code`. An entry that resolves to nothing, or that the ROM's bytes cannot bake, fails the apply unless it is `optional`. Entries bake after the patch chain, so the result equals the same `patch apply --cheat`. Write conflicts fail with `cheat_write_conflict` unless `--allow-cheat-conflicts` is given.

`patch apply --without-cheats` ignores the whole `cheats` array and runs only the patch chain. It is all-or-nothing; there is no per-cheat filter. A weave with no patches and `--without-cheats` fails, because nothing is left to run.

When every recorded cheat is `optional` and none resolves, a weave with no patches fails and names each skipped entry.

`weave parse` names each cheat and whether it is optional. JSON reports expose both `details.weave` and `details.bundle`; creation reports expose both `details.weave_create` and `details.bundle_create`.

Recipe and output-path fields retain their bundle aliases. Command identifiers and validation codes retain their published `bundle` spellings. Legacy Rust and TypeScript names remain available. The command line accepts only the `weave` names.

`weave parse` accepts archive selection options for packaged weaves. A plain JSON recipe references paths and has no archive members to unpack.

An existing file in the `--output` directory stops the command before it writes. `--force` replaces it, but never the weave archive itself. [Weaves from the CLI](../how-to/cli-bundles.md) gives creation, parsing, and apply examples.

## ROM headers

`probe` shows the internal header of a cartridge ROM, and the `header` commands change one.

### Header fields

`probe` reads the header of a ROM file, or of the ROM inside an archive, for these systems:

| System | `system` | Header read |
| --- | --- | --- |
| NES | `nes` | iNES or NES 2.0 header |
| Famicom Disk System | `fds` | Disk info block, with or without the fwNES header |
| SNES | `snes` | Internal header at LoROM, HiROM, or ExHiROM (past 4 MiB) offsets, after any copier header |
| PC Engine / TurboGrafx-16 | `pc-engine` | Copier header only |
| N64 | `n64` | Cartridge header, in any byte order |
| Game Boy and Game Boy Color | `game-boy`, `game-boy-color` | Cartridge header |
| Game Boy Advance | `gba` | Cartridge header and the library save-type marker |
| Nintendo DS and DSi | `nds` | Cartridge header |
| Mega Drive, Genesis, and 32X | `mega-drive` | Header at `0x100` |
| Master System and Game Gear | `master-system`, `game-gear` | `TMR SEGA` header |
| Neo Geo Pocket and Color | `neo-geo-pocket`, `neo-geo-pocket-color` | Cartridge header |
| Virtual Boy | `virtual-boy` | Header before the vectors |
| Atari 7800 | `atari-7800` | `.a78` header |
| Atari Lynx | `atari-lynx` | `.lnx` header |

In JSON, the fields are under `details.rom_info`. A field that the header does not carry is left out, and `rom_info` is absent for any other file. A WASM host gets it only when it sends `rom_info: true` with `probe`, because checking the checksum reads the whole ROM. A file with no readable header fails with `probe.no_rom_header`.

In an archive, saves and patches beside a single ROM do not stop `probe` reading that ROM. With `--no-ignore`, every file counts. An archive with several ROMs fails from its listing unless `--select` or `--filter` chooses. A zipped disc (a `.cue` or `.gdi` with its tracks) has no cartridge header: the command fails with `probe.no_rom_header`, and its message lists the files `--select` can pick.

A Sega CD image is not read as a Mega Drive cartridge.

| Field | Meaning |
| --- | --- |
| `system`, `system_name` | The system ID above and its display name. |
| `extracted_name`, `extracted_path` | For a ROM read from an archive: its file name, and its path inside the archive, as `--select` takes it. `extracted_path` is left out for a ROM in a nested archive or a single-file codec. |
| `has_copier_header_size` | `true` for a file 512 bytes over a whole number of KiB, to which `header add` adds no copier header. |
| `header_offset` | Byte offset of the internal header in the file. |
| `removable_header` | A copier or format header: `kind`, `bytes`, `kept_by_default` (whether `patch apply --output-header auto` keeps it), and `nsrt` (whether it carries NSRT dump metadata). |
| `title`, `game_code`, `maker`, `region`, `version` | The header's identity fields, as text. |
| `cartridge_type` | Mapper, memory map, or cartridge type. |
| `save_type`, `save_size_bytes` | The save hardware the header declares. |
| `rom_size_bytes` | The ROM size the header declares. |
| `byte_order` | N64 only: `big-endian` (`.z64`), `byte-swapped` (`.v64`), or `little-endian` (`.n64`). |
| `checksum` | The header checksum `header repair` can repair: `stored`, `valid`, and `expected`, the value the ROM's bytes give. `expected` equals `stored` when the checksum is valid, and is left out when it could not be computed. Absent for systems that have none. |
| `fields` | Further header fields as `name` and `value` pairs, such as SNES map mode or N64 CIC-6102 checksum words. |

N64 checksums are checked for CIC-6101, 6102, and 7102 only. For other boot chips, `fields` holds a `Checksum (not checked)` entry instead of `checksum`.

### Header commands

`header remove`, `header add`, and `header repair` each write one new ROM and leave the input as it is. They give the same bytes as the matching `patch apply` option run without a patch. Each takes these flags:

| Flag | Meaning |
| --- | --- |
| `-i`, `--input ROM` | Required. A ROM, or an archive that holds one. A positional file works too. |
| `-o`, `--output PATH` | Required. The ROM to write. It must differ from every input. `-` writes it to stdout, which cannot be a terminal and excludes `--json`, `--jsonl`, and `--dry-run`. |
| `-s`, `--select`, `--no-extract`, `--no-ignore` | Choose the ROM inside an archive, as in [Reaching inside archives](#reaching-inside-archives). |
| `-j`, `--threads auto\|N` | Threads for extraction. Default `auto`. |
| `--force` | Replace an existing output. Without it, an existing output stops the command before it writes. |

The output is always the raw ROM. The commands refuse a disc sheet, also one inside an archive. Each command lists it under `details.emitted_files`.

A dry run plans the output and writes nothing. It fails when the real run would refuse the output path. For a non-archive input, a dry run also fails for a disc sheet. It fails for an empty file given to `header add` or `header repair`. For `header remove`, it fails for a ROM with no removable header.

`header remove` removes the copier or format header that `probe` reports, as `patch apply --output-header strip` does. It fails when the input has no removable header. A file that only starts with 512 zero bytes counts as having one only when its size is 512 bytes over a whole number of KiB. `details.header` holds the `kind` and `bytes` removed.

`header add` puts a header back on a headerless ROM. Exactly one of these is required:

| Flag | Meaning |
| --- | --- |
| `--from ROM` | Copy the header from this headered ROM, as `patch apply --output-header keep` puts it back. |
| `--blank snes\|pce` | Write a 512-byte copier header of zeros. |

It fails when the input is empty or already has a header. It also refuses to add a copier header to a file whose size is 512 bytes over a whole number of KiB.

`header repair` repairs the internal checksums that `patch apply --repair-checksum` repairs. A copier header stays in place. It fails on an empty file. For a header that stores no checksum, such as a Neo Geo Pocket one, the report says there is none to repair.

When no repair matches, the output is an unchanged copy and the command warns; with `--output -`, the warning goes to stderr. An N64 ROM built for CIC-6103, 6105, or 6106 fails, and nothing is written. When the only change is dropping a PC Engine copier header, the report says so.

To change the byte order of an N64 ROM, use [`convert`](#convert) with a `.z64`, `.v64`, or `.n64` output.

## Rename

`rename` gives the discs of a game, or an MSU-1 audio pack, a new name. Required: `--input` or positional files, and `--rom` or `--name`. A folder, ZIP, `.msu1`, `.msu`, or `.pcm` input makes it an MSU-1 rename. Other inputs are discs. One run cannot mix the two.

| Flag | Meaning |
| --- | --- |
| `-i`, `--input PATH` | A disc file, or an MSU-1 folder, ZIP, `.msu1` archive, `.msu` file, or `.pcm` track. Repeat for each. |
| `--rom ROM` | Name the files after this ROM, without its ROM or disc image extension. Any other dot stays, so `Hack v1.2` keeps its name. For a ROM in a `.zip`, `.zipx`, or `.7z` file, both extensions are dropped, so `Game (Hack).sfc.zip` gives `Game (Hack)`. |
| `--name NAME` | The new name. Overrides the `--rom` name. It cannot contain `/` or `\`. Other characters follow [File names](#file-names). |
| `--replace-char CHAR` | The character to write for each one that [File names](#file-names) replaces. |
| `--keep-names` | Write the name without the [File names](#file-names) changes. |
| `-o`, `--output DIR` | The folder to copy the renamed files into. Without it, each file is renamed in its own folder. |
| `--mode MODE` | `move`, `copy`, or `hardlink`. The default is `copy` with `--output` and `move` without it, as for [`playlist`](#playlist). |
| `--playlist` | Also write `<name>.m3u` beside the renamed discs, or in `--output`. Discs only. Discs in different folders need `--output`. |
| `--force` | Replace files that already have the new names, except an [unlisted track](#unlisted-tracks). |
| `--dry-run` | List each old and new name without changing them. A ZIP or `.msu1` input is unpacked to a temporary folder. |

Discs are numbered and renamed as [`playlist --rename`](#playlist) does: `<name> (Disc N)`, with their track files, sheets, and LibCrypt `.sbi`. [Disc numbers](#disc-numbers) sets each `N`. An MSU-1 pack becomes `<name>.msu` for the data file and `<name>-N.pcm` for each track.

All names are checked before any file changes. A failed or cancelled run puts every file back. If a deleted original cannot be restored, its new file stays. A second Ctrl-C before the changes are made stops at once. Originals can then be left beside their old names with `.rw-aside-` in the name. A move that cannot delete an original fails the same way. A file that already has a new name stops the command without `--force`, and a file that takes a new name during the run stops it even with `--force`. Once every change is made, Ctrl-C no longer undoes them: the command lists the files and exits with code 130.

`copy` and `hardlink` leave the originals, so they never replace one. A rewritten sheet is always a new file, never a link. A ZIP or `.msu1` input can only be copied. Without `--output`, it needs `--mode copy`. `hardlink` fails across filesystems. `move` across filesystems copies each file, compares the copy, and then deletes the original. `move` needs permission to delete each original. It does not take a symlinked `.cue` or `.gdi`, or a relative symlink to another folder, where it would break; use `--mode copy`. `hardlink` of a symlink links the file it points to.

An MSU-1 pack renamed without `--output` stays in its folder. If `--rom` is in another folder, the command warns that emulators will not find the pack.

For an MSU-1 pack, the command warns about these and still renames:

- No `.msu` data file. Most emulators turn MSU-1 on only when it exists.
- Missing tracks: the numbers below the highest track that have no file.
- A track with a bad header: shorter than 8 bytes or missing the `MSU1` signature.
- A track with no audio samples, a partial stereo frame, or an out-of-range loop point.
- A `.msu` or `.pcm` file that does not belong to the pack.

`details.rename` lists each old and new name as `from` and `to`. `details.msu1` holds `name`, `pack_name`, `output`, `files`, `has_data_file`, `missing_tracks`, `bad_tracks`, `ignored`, and `skipped`. `skipped` lists the ignored files that look like pack files. Each `files` entry has `source` and `name`, plus `track` and any `problem` for tracks. A `problem` is `truncated`, `no_signature`, `no_samples`, `partial_frame`, or `invalid_loop_point`.

## Playlist

`playlist` writes an `.m3u` for a multi-disc game, a ZIP holding the playlist and its discs, or a folder holding both. Required flag: `--input` (repeat for each disc). The `--output` path picks the form: `.m3u` or `.m3u8` for the playlist alone, `.zip` for the bundle, a folder for both, and `.lpl` for a [RetroArch playlist](#retroarch-playlists) of games. A folder is an existing folder, a path ending in `/`, or a path without an extension. Without `--output`, the playlist is `<game>.m3u` beside the first disc. An existing file stops the command unless you pass `--force`. A `.m3u` or `.zip` output cannot be an input.

A folder output copies the discs into it. `--mode move` moves them and `--mode hardlink` links them. Without a folder or ZIP output, `--rename` renames them where they are, and `--mode copy` or `hardlink` leaves the originals. A plain `.m3u` output without `--rename` does not touch the discs. A ZIP output and `--compress` always write new files, and reject `--mode move` and `hardlink`. A move or rename follows the [`rename`](#rename) rules for checks, rollback, and other filesystems. Except for that plain `.m3u`, `playlist` rejects a `.msu`, `.pcm`, or `.msu1` input, which [`rename`](#rename) handles.

| Flag | Meaning |
| --- | --- |
| `-i`, `--input DISC` | A disc file (`.cue`, `.gdi`, `.chd`, `.iso`, `.pbp`, and so on). Repeat for each disc. |
| `-o`, `--output PATH` | The `.m3u`, `.zip`, or folder to write. |
| `--name GAME` | The game's name. Defaults to the `.zip` name, else the first disc's name without its extension and disc marker. Not valid with an `.m3u` output, which names the playlist itself. |
| `--replace-char CHAR` | The character to write for each one that [File names](#file-names) replaces in the game's name. |
| `--keep-names` | Write the name without the [File names](#file-names) changes. |
| `--layout LAYOUT` | How a ZIP or folder output arranges the files (default `flat`). |
| `--rename` | Name the discs `<game> (Disc N)`, with their track files, sheets, and LibCrypt `.sbi` to match. Without a ZIP or folder output, renames the discs in place. |
| `--mode MODE` | `copy`, `move`, or `hardlink`. The default is `copy` for a folder output and `move` when `--rename` renames the discs in place. A ZIP output and `--compress` only copy. Not allowed for a plain `.m3u` output, or no output, without `--rename`. |
| `-j`, `--threads auto\|N` | Threads for `--compress` and `zstd` ZIP output. Default `auto`. |
| `--compress` | Compress each disc: RVZ for GameCube and Wii, CHD for other discs. Lists the compressed files. Needs a ZIP or folder output. |
| `--codec CODEC` | Compression of a ZIP output: `store`, `deflate`, or `zstd` (default `deflate`). Not valid with another output. |
| `--no-sort` | List the discs in the order given instead of by disc number. |
| `--flat` | Write each disc as its bare file name instead of a path relative to the playlist. |
| `--force` | Replace files that already exist, except an original disc file and an [unlisted track](#unlisted-tracks). |

Disc numbers come from `Disc 1`, `(Disc 2)`, `[Disk 3]`, `CD1`, and `.disc02` in the file name, compared as numbers (`Disc 2` before `Disc 10`). Files without a number follow the numbered ones, in name order. Files that a given `.cue` or `.gdi` names are track files, not discs, and are not listed. An `.sbi` input beside a disc input of the same name is that disc's companion and is not listed either. The playlist uses UTF-8, one `/`-separated path per line, LF line endings, and no `#EXTM3U` header.

The game name drops the disc marker with its brackets, a count such as ` of 2`, and the separators before it. `Game (USA) (Disc 1).cue` gives `Game (USA)`, and `Game (Disc 1 of 2)[!].gdi` gives `Game[!]`. A name with `/` or `\` is rejected. Other characters follow [File names](#file-names).

A ZIP or folder output holds the playlist as `<game>.m3u`, each disc by its file name, and the files each disc needs: the files its `.cue` or `.gdi` names, at their relative paths, the `.img`, `.sub`, or `.mdf` stored with a `.ccd` or `.mds`, and the LibCrypt `.sbi` that shares the disc's name, such as `Game (Disc 1).sbi` beside `Game (Disc 1).cue`. Two different files that would share a path are rejected, and so is a sheet that names two files whose names differ only in case. Each layout places them like this:

| Layout | Files | Playlist lines | Frontends |
| --- | --- | --- | --- |
| `flat` | `<game>.m3u` beside the discs | `<disc>` | RetroArch, Batocera, Recalbox |
| `folder` | `<game>/` holding `<game>.m3u` and the discs | `<disc>` | MinUI, muOS |
| `m3u-folder` | `<game>.m3u/` holding `<game>.m3u` and the discs | `<disc>` | ES-DE, RetroDECK |
| `disc-folders` | `<game>.m3u` beside one `<disc name>/` folder per disc | `<disc name>/<disc>` | igir layouts |

### Disc numbers

A renamed disc keeps the number in its file name. The number follows `Disc` or `Disk`, or `CD` when the name has neither. A `CD` followed by 32 names a platform, not a disc, as in `CD32` and `CD 32X`. Discs without a number take the lowest unused numbers. They take them in name order, or the given order with `--no-sort`. A renamed playlist lists discs by their new numbers. With `--no-sort`, it keeps the given order. Two discs with one number stop the command before any change.

### Unlisted tracks

`rename --force` and `playlist --force` stop when a track would replace an unlisted track. The replaced file counts as one when all of these are true:

- It is in the folder of the disc sheet.
- Its name matches the current name of the sheet or a listed track. The extension, ` (Track N)`, letter case, and Unicode normalization (NFC or NFD) are ignored.
- The disc sheet does not list it, and no renamed file comes from it.

`--force` replaces other files, including ones in another `--output` folder. `--dry-run` reports the same error.

`--rename` sets each [disc number](#disc-numbers) and keeps each extension. A disc's single sheet file takes the disc's name, for example `Game (Disc 1).bin`. The `.sbi` and the `.ccd`/`.mds` data files take the disc's name too, for example `Game (Disc 1).sbi`. Several take `<disc> (Track N)`, zero-padded to the width of the file count, for example `Game (Disc 1) (Track 01).bin`. The rewritten sheet quotes names that contain spaces, and only a move deletes the source sheet. An `.mds` disc cannot be renamed, because it can name its `.mdf` inside.

`--compress` writes GameCube and Wii discs as RVZ and other discs as CHD. Each uses that format's default codecs and level. The file is named `<disc>.rvz` or `<disc>.chd`, or `<game> (Disc N)` with that extension under `--rename`. A CHD holds the files the disc's sheet names, so they are not copied. A `.chd` or `.rvz` disc is copied as it is.

A disc must become a CD, GD-ROM, or DVD CHD, or an RVZ. Otherwise it is rejected before writing. Examples are a `.pbp`, an `.mds`, an Xbox `.iso`, or an `.iso` that is not whole sectors. The error says why. Renaming without a ZIP or folder output does not accept `--compress` or `--layout`.

Procedure: [Make an M3U playlist from the CLI](../how-to/cli-playlist.md).

### RetroArch playlists

`playlist` writes a RetroArch playlist when `--output` ends in `.lpl`, in any letter case. It uses the JSON `.lpl` format, version `1.5`. An existing folder with such a name is still a folder output. It uses two-space indentation and RetroArch's field order. It identifies each input as `identify` does and lists it under the name found.

| Flag | Meaning |
| --- | --- |
| `-i`, `--input FILE` | Required, repeatable. A ROM, or an archive that holds one ROM. Positional `FILE` values work too, for this output only. |
| `-o`, `--output FILE` | Required. The playlist to write. It must end in `.lpl`. |
| `--force` | Replace an existing output. Without it, an existing output stops the command before it identifies the files. |
| `--db-name NAME` | The `db_name` of each entry: RetroArch's name for the system, such as `Nintendo - Super Nintendo Entertainment System`, with `.lpl` added when missing. Defaults to the output file name. A name with `/`, `\`, or a control character is rejected. |
| `--path-prefix DIR` | The folder the files are in on the device that runs RetroArch. Each entry's `path` is `DIR` and the input's file name, joined with `\` when `DIR` holds `\` and no `/`, else with `/`. A separator `DIR` already ends in is not repeated. Defaults to each input's absolute path. |
| `--allow-unidentified` | List a file Identify cannot name under its file name instead of failing. |
| `-d`, `--database PACK`, `--system NAME`, `--database-dir DIR` | Choose the identify data, as in [Identify flags](#identify-flags). |
| `-j`, `--threads auto\|N` | Threads for hashing. Default `auto`. |

It only reads the inputs. It takes none of `--name`, `--layout`, `--mode`, `--rename`, `--compress`, `--codec`, `--no-sort`, or `--flat`. A disc playlist takes none of the flags above except `--input`, `--output`, `--force`, and `--threads`. Giving a flag of the other output is an error.

Identify names a file that holds exactly one ROM. Every match for that ROM has the same name. The entry's `label` is that name, and its `crc32` is the ROM's CRC32 in capitals followed by `|crc`. `core_path` and `core_name` are `DETECT`, the value RetroArch's own scanner writes. Entries keep the input order, and two inputs that give one `path` are rejected.

The command stops before it writes if Identify cannot name a file. The error lists each such file and its reason. Reasons: no match; names that differ; no ROM or several ROMs; or an Identify failure. With `--allow-unidentified`, the command warns instead and lists the file under its name without the last extension, the label RetroArch's manual scan gives. Its `crc32` is the ROM's CRC32 when Identify hashed exactly one ROM in it, else `00000000|crc`.

The JSON result holds the plan under `details.lpl`: `output`, `playlist` (the document written), and `unidentified` (the inputs listed under their file names). A dry run identifies the files, reports the same plan, and writes nothing.

Procedures: [Make a RetroArch playlist in the browser](../how-to/identify-roms-browser.md#make-a-retroarch-playlist) and [from the CLI](../how-to/identify-and-hash-files.md#make-a-retroarch-playlist).

## Supported formats

The full support matrix - every patch format, container and compressed ROM or disc image, create-time codec, checksum algorithm, trim target, and detected header - lives in [Supported formats](formats.md). For picking a format rather than looking one up, see the [archive formats](../how-to/work-with-archives.md) and [compression formats](../explanation/compression-formats.md) guides.

## JSON output

Pass `--json` to make an operation command write one complete JSON result document to stdout, on success or failure. `schema_version` is `1`. `exit_code` and the top-level terminal report describe the final exit status. `error` is `null` on success and an [error object](#error-object) on failure. `warnings` collects unique warnings. Commands with more than one terminal report also include the complete `reports` array. Existing command-specific data stays under `details`. A trim of a folder or of several inputs with no eligible file succeeds with `details.processed`, `trimmed`, and `already_target` set to zero, and `skipped_unsupported` set to the number of unsupported inputs.

Every `trim` report that reached the files, dry run or not, carries `details.trimmed`: how many files were trimmed or restored, or would be. `changed` (a real run) and `would_change` (a dry run with no failed files) hold the same number and stay for older consumers; a dry run with failed files reports `changed` and no `would_change`. `kept_outputs` lists the existing outputs a folder run left alone. `skipped_outputs` lists files not used as input, because they are outputs of other files in the run. Each appears only when it has entries.

When some files fail, `details.failures` has one entry per failed file: `path`, `message`, `error_kind`, and, for a ROM inside an archive, `member`. `details.failed` is their count, and `details.operation` is `trim` or `revert`. Human output prints one `error: PATH: reason` line per failed file (`error: ARCHIVE (MEMBER): reason` inside an archive), then, for more than one input file, a line that counts the failed, trimmed, and already trimmed files.

Use `--jsonl` when a consumer needs the event stream. It writes progress and terminal events as JSON lines to stdout. Failed, unsupported, and cancelled terminal events include `details.error` with the same [error object](#error-object). A final failure or cancellation event records a nonzero exit when earlier events do not reflect it.

`--no-progress` and `--quiet` suppress running events. `--json --progress` instead keeps the single stdout document and writes JSON progress events to stderr. JSON diagnostics also use stderr as JSON lines.

Both JSON modes disable interactive selection, making them stable interfaces for scripts. Commands that generate an asset, such as `weave schema`, `completions`, and `man` without `--install`, return their result in `details`. `weave schema` uses `details.schema`; help, man pages, and completions use `details.content` and `details.content_format`. Version output uses `details.name` and `details.version`. `formats --json` intentionally keeps the top-level catalog object.

A closed stdout pipe does not cause a panic or interrupt file creation. The command finishes its work and retains its operation exit status. Other stdout write errors, including a stdout descriptor that was closed before the process started (`>&-` on Unix), produce an `error: cannot write stdout: ...` diagnostic on stderr and a nonzero exit status.

```bash
rom-weaver --json probe --input game.sfc | jq
```

### Exit codes

`rom-weaver` returns one of four codes:

| Code | Meaning |
| --- | --- |
| `0` | The command succeeded. |
| `1` | The operation failed: a missing or unreadable input, an existing output, a file of the wrong kind, a checksum mismatch, or damaged data. |
| `2` | The command line is wrong whatever the files hold, or asks for something ROM Weaver does not support. The first covers an unknown value, a missing option, and options that exclude each other. The second covers requests such as writing a read-only format. |
| `130` | The run was cancelled. |

The following `patch apply` combinations return `2`.

- A disc sheet (`.cue` or `.gdi`) with `--patch-header strip`, `--output-header`, `--repair-checksum`, `--expect-out`, or an explicit N64 byte-order conversion.
- `--code` with `--patch-header strip` or an explicit N64 byte-order conversion (`--n64-byte-order big-endian`, `little-endian`, or `byte-swapped`).

A file nothing recognizes gives a code that depends on the command:

- `identify` returns `0`. "No match" is an answer, and `details` holds it.
- `save identify`, `inspect`, `get`, `set`, and `export-schema` return `2` for a save no editor supports. A save that several games fit returns `1` until `--game` picks one.
- `trim` returns `1` for a single file or archive with nothing it can trim, and writes nothing. The error code is `trim.unsupported_input`, or `trim.unsupported_disc` for a GameCube or Wii disc. A folder or multi-input run with nothing to trim returns `0`.
- Other commands return `1`.

### Error object

A failure's `error` object holds:

| Field | Value |
| --- | --- |
| `code` | A stable identifier. Scripts match this, not the message. |
| `message` | What went wrong. |
| `exit_code` | The process exit code. |
| `hint` | What to do next. Present only for failures that have a hint. |

An argument error also has `arguments`, `valid_values`, `usage`, and `tips`. `arguments` lists the options or arguments at fault. `valid_values` lists the accepted values or subcommands. `usage` is the usage line, or `null`. `tips` holds suggested corrections. Its `command` is the command that was named, or `cli` when none was recognized.

These codes mean the same in every command:

| Code | Exit | Meaning |
| --- | --- | --- |
| `cli.invalid_arguments` | `2` | The command line is wrong. |
| `operation.unsupported` | `2` | ROM Weaver does not support what was asked. |
| `input.not_found` | `1` | An input path does not exist. |
| `output.exists` | `1` | The output exists and `--force` was not given. |
| `io.permission_denied` | `1` | The system refused access to a file or directory. |
| `io.storage_full` | `1` | The disk is full. |
| `patch.checksum_mismatch` | `1` | The ROM, or the patched result, does not have the expected checksum. |
| `patch.size_mismatch` | `1` | The ROM does not have the size the patch expects. |
| `operation.failed` | `1` | A failure with no code of its own. |

Other codes name one specific failure, such as `disc.not_gamecube_wii` or `save_field_invalid`.

Human output prints `error:` and the message on stderr, then a `hint:` line when there is one. `-v` adds a `code:` line.

## File permissions

During normal execution, inputs are checked for readability before a command does any work. The commands that write large outputs (`extract`, `compress`, `trim`, `patch apply`, and `patch create`) have their destination checked for writability at the same point, so a read-only output directory fails before any output is written. Both checks perform a real open, listing, or create, so ACLs, group membership, and read-only mounts are honored rather than inferred from mode bits.

Denials name the path, the operation, and the identities involved:

```text
error: cannot open `/roms/game.iso`: Permission denied (os error 13)
(`/roms/game.iso` is mode 0600 owned by 0:0; this process runs as 1000:1000)
```

The message identifies what was refused, who owns it, and which identity made the request. Only a genuinely missing path is reported as `input path does not exist`. A directory given where an input file is expected is reported as ``input is a directory, not a file: `PATH` `` (`compress` and `trim` accept directories and walk them). Both preflight messages carry `error_kind` `validation` in JSON, and a missing path has the error code `input.not_found`. A file that exists but cannot be reached, including one behind a directory without search permission, is reported as a denial. [Fix a permission error](../how-to/fix-permission-errors.md) gives the corrective steps.

Permission failures exit `1` with the error code `io.permission_denied`. Under `--json`, the result document has `"status": "failed"` and `"exit_code": 1`, carrying `"stage": "validate"` when the preflight caught them. Under `--jsonl`, they arrive as a terminal event.

## Man pages

The pages under `docs/man` come from the same Clap definitions as `--help`. Release packaging generates them. `rom-weaver man [COMMAND...]` prints a page. `rom-weaver man --install [COMMAND...]` writes all pages, or the named page, to the configured man directory. `--man-dir DIR` and `ROM_WEAVER_MAN_DIR` select that directory.

On Unix, the default install directory is `$XDG_DATA_HOME/man/man1`, with `~/.local/share/man/man1` as the fallback. An empty `ROM_WEAVER_MAN_DIR`, `XDG_DATA_HOME`, or `LOCALAPPDATA` counts as unset, and a relative `XDG_DATA_HOME` is ignored. On Windows, it is `%LOCALAPPDATA%\rom-weaver\docs\man`. When that directory cannot be resolved (no `XDG_DATA_HOME` or `HOME` on Unix, no `LOCALAPPDATA` on Windows), `--install` fails and asks for `--man-dir`.

Homebrew, the macOS/Linux install script, and global npm installs add the pages to a Unix manpath. Windows installers store them under the installed package's `docs/man` directory. Cargo, cargo-binstall, and mise install only the executable. Docker stores the pages under `/usr/local/share/man/man1`, though its minimal container image has no `man` viewer.

[Install the CLI](../how-to/install-cli.md) covers man-page installation. [Generate man pages](../development/development.md#generated-files) covers source builds.
