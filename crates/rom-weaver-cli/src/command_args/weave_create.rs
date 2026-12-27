use super::*;

/// The `--patch-*` metadata flags on `weave create` all bind positionally to
/// the `--patch` before them, so every one of them repeats the same rule. This
/// appends it to the flag's own long help.
#[cfg(not(target_arch = "wasm32"))]
macro_rules! patch_adjacency_long_help {
    ($help:literal) => {
        concat!(
            $help,
            "\n\nThis flag describes the most recent preceding --patch. ",
            "Before the first --patch, it describes that first patch. ",
            "You may leave metadata out for any patch.\n\n  ",
            "--patch a.bps --patch-name \"First\" --patch b.ups --patch-name \"Second\""
        )
    };
}

/// One normalized `weave create` patch entry, bound from the per-patch
/// metadata flags (native argv alignment) or from index-aligned vectors on
/// the wasm JSON path.
#[derive(Clone, Debug, Default)]
pub struct WeaveCreatePatchSpec {
    pub path: PathBuf,
    pub id: Option<String>,
    pub version: Option<String>,
    pub author: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub label: Option<String>,
    pub optional: Option<bool>,
    /// Emitted `url` source override for the entry.
    pub source_url: Option<String>,
    pub header: Option<PatchApplyHeaderMode>,
    /// Emitted `basis` for the entry (`None` omits the field).
    pub basis: Option<PatchInputBasis>,
    /// Concrete execution target for this patch. This stays separate from the
    /// authored `basis` declaration.
    pub input: Option<WeavePatchInput>,
    /// Cumulative execution lane for this patch.
    pub target: Option<WeavePatchInput>,
    /// Expected pre-apply ROM checksums for this entry (`algo=hex` tokens).
    pub input_checks: Vec<String>,
    /// Original named state from `--from`; it proves intentional sharing.
    pub input_checks_ref: Option<String>,
    /// Expected post-apply ROM checksums for this entry.
    pub output_checks: Vec<String>,
    /// Original named state from `--from`; it proves intentional sharing.
    pub output_checks_ref: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct WeaveCreateCommand {
    // Field/wire name stays `rom` (the weave's rom entry); only the CLI flag
    // mirrors apply's `-i/--input` so the webapp wasm wire is untouched.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "ROM the patches apply to. Its checksums and size are read from the file and recorded in the weave"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom: Option<PathBuf>,
    /// Trusted ROM checksum/size values from a prior staging pass, so weave
    /// export skips re-hashing the same prepared leaf. `algo=hex` tokens supply
    /// the emitted rom checks; a `size=N` token supplies the prepared size.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "assume-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_expect_token,
            help = "Take the ROM's checksum and size on trust rather than reading it, as in crc32=1234abcd,size=1048576 (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assume_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rom-url",
            value_name = "URL",
            help = "Where the ROM can be downloaded from. With --input, the local file still supplies the checksums; on its own, the weave records only this url"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_url: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rom-name",
            value_name = "NAME",
            help = "Expected source ROM file name to show and use for output naming; a mismatch is advisory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_name: Option<String>,
    /// Exact member/track selected from the ROM source before patching. The
    /// wasm JSON surface uses the same field.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rom-member",
            value_name = "NAME",
            help = "Use this exact archive member or disc track as the weave ROM target"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_member: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
            value_name = "PATCH",
            help = "Patch to list in the weave. Repeat once per patch, in the order they should be applied",
            long_help = "\
Patch to list in the weave. Repeat once per patch, in the order they should be
applied.

Every --patch-* flag describes the --patch before it, so metadata for several
patches reads left to right:

  --patch tl.bps  --patch-name 'Translation' --patch-author 'Team A' \\
  --patch fix.ips --patch-name 'Bugfixes'    --patch-optional true"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-id",
            value_name = "ID",
            help = "Identifier for the preceding --patch that stays the same across releases, so a replacement keeps its settings",
            long_help = patch_adjacency_long_help!("Identifier for the preceding --patch that stays the same across releases, so a replacement keeps its settings")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_id: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-version",
            value_name = "VERSION",
            help = "Version of the preceding --patch, in whatever form its author uses",
            long_help = patch_adjacency_long_help!("Version of the preceding --patch, in whatever form its author uses")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_version: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-name",
            value_name = "NAME",
            help = "Name to show for the preceding --patch",
            long_help = patch_adjacency_long_help!("Name to show for the preceding --patch")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_name: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-description",
            value_name = "TEXT",
            help = "What the preceding --patch does",
            long_help = patch_adjacency_long_help!("What the preceding --patch does")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_description: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-author",
            value_name = "NAME",
            help = "Who made the preceding --patch",
            long_help = patch_adjacency_long_help!("Who made the preceding --patch")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_author: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-label",
            value_name = "TEXT",
            help = "Short status note for the preceding --patch, such as beta or recommended",
            long_help = patch_adjacency_long_help!("Short status note for the preceding --patch, such as beta or recommended")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_label: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-optional",
            help = "Mark the preceding --patch optional, so it starts switched off and needs --with to run",
            long_help = patch_adjacency_long_help!("Mark the preceding --patch optional, so it starts switched off and needs --with to run")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_optional: Vec<bool>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-source-url",
            value_name = "URL",
            help = "Where the preceding --patch can be downloaded from. The local file is still read to build the weave",
            long_help = patch_adjacency_long_help!("Where the preceding --patch can be downloaded from. The local file is still read to build the weave")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_source_url: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-header",
            value_enum,
            help = "Whether the preceding --patch applies to the ROM with or without its copier header: auto, keep, or strip",
            long_help = patch_adjacency_long_help!("Whether the preceding --patch applies to the ROM with or without its copier header: auto, keep, or strip")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_header: Vec<PatchApplyHeaderMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-basis",
            value_enum,
            help = "Override the preceding --patch input rule: base or previous. auto keeps the shared --default-patch-basis rule, unlike in `patch apply`",
            long_help = patch_adjacency_long_help!("Override the preceding --patch input rule: base (the weave's ROM) or previous (the patch before it). auto keeps the shared --default-patch-basis rule: a weave has no per-patch auto. In `patch apply`, auto ignores the shared rule instead")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_basis: Vec<PatchBasisMode>,
    /// Index-aligned concrete execution inputs from the JSON/WASM surface.
    /// Native flags currently author the legacy ordered chain.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input: Vec<Option<WeavePatchInput>>,
    /// Index-aligned cumulative execution targets from the JSON/WASM surface.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_target: Vec<Option<WeavePatchInput>>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "default-patch-basis",
            value_enum,
            help = "Shared input ROM rule recorded in the v2 weave: auto, base, or previous [default: auto]",
            long_help = "\
Record one input ROM rule for every patch. An individual --patch-basis overrides it.

  base      Every patch was made from the original ROM.
  previous  Each later patch was made from the previous result.
  auto      Infer the input ROM from checksums (the default)."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub default_patch_basis: Option<PatchBasisMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-input-check",
            alias = "patch-expect-in",
            value_name = "ALGO=HEX",
            help = "Checksum the ROM should have before the preceding --patch runs. Recorded only when it differs from the weave's ROM checksums (repeatable, comma-separable)",
            long_help = patch_adjacency_long_help!("Checksum the ROM should have before the preceding --patch runs. Recorded only when it differs from the weave's ROM checksums (repeatable, comma-separable)")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-output-check",
            alias = "patch-expect-out",
            value_name = "ALGO=HEX",
            help = "Checksum the ROM should have after the preceding --patch runs. Recorded only when it differs from the final output checksums (repeatable, comma-separable)",
            long_help = patch_adjacency_long_help!("Checksum the ROM should have after the preceding --patch runs. Recorded only when it differs from the final output checksums (repeatable, comma-separable)")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_output_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "expect-out",
            value_name = "ALGO=HEX",
            help = "Checksum the ROM should have once every patch has run, so users can confirm they got the right result (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub output_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "output-name",
            value_name = "NAME",
            help = "File name the weave suggests for the patched ROM"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output_name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "output-header",
            value_enum,
            help = "Whether the patched ROM should keep its copier header: auto, keep, or strip"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output_header: Option<PatchApplyOutputHeaderMode>,
    /// Cheat selections to record in the weave. The wasm/JSON boundary sets
    /// this directly; the native CLI fills it from `--cheat`/`--cht`.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub cheats: Vec<crate::WeaveCheatEntry>,
    /// Native cheat-database selection; see `PatchApplyCommand::cheat_selection`.
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub cheat_selection: CheatSelectionArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long,
            value_name = "PATH",
            help = "Where to write the weave. Name it rom-weaver-weave.json, or add .gz or .zst to compress it"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "weave",
            value_name = "ARCHIVE",
            visible_alias = "bundle",
            help = "Also pack the weave and its ROM and patches into one shareable archive, such as release.zip"
        )
    )]
    #[serde(default, alias = "weave")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "weave"))]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub bundle: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "PATH",
            requires = "bundle",
            help = "Pack MSU-1 files into --weave. Pass a folder, .zip or .msu1 archive, or repeat for individual .msu and .pcm files"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub msu1: Vec<PathBuf>,
    /// Optional packaged ROM payload. Checks are still calculated from `rom`.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "weave-rom",
            value_name = "ROM",
            visible_alias = "bundle-rom",
            conflicts_with = "no_bundle_rom",
            help = "Pack this file into --weave as the ROM, while --input supplies the checksums and metadata"
        )
    )]
    #[serde(default, alias = "weave_rom")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "weave_rom"))]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub bundle_rom: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-weave-rom",
            visible_alias = "no-bundle-rom",
            help = "Keep the ROM out of --weave and record only its checksums, so whoever applies the weave brings their own copy"
        )
    )]
    #[serde(default, alias = "no_weave_rom")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "no_weave_rom"))]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_bundle_rom: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'a',
            long = "checksum",
            visible_alias = "algo",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = checksum_algorithm_parser(),
            help = "Which checksums to record for the ROM (repeatable, comma-separable) [default: crc32,md5,sha1]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum: Vec<String>,
    // Native-only authoring front door: read a hand-authored weave spec (a
    // RomWeaverWeave with local `path`s and optional/omitted checks) and bake
    // it into the canonical checksummed weave. `serde(skip)`/`ts(skip)` keep
    // it off the wasm wire and out of the generated TS types (the webapp builds
    // the command directly). `-` reads the spec from stdin.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "FILE",
            help = "Build the weave from a hand-written rom-weaver-weave.json instead of flags. Use - to read it from stdin",
            long_help = "\
Build the weave from a hand-written rom-weaver-weave.json instead of flags.
Use - to read it from stdin.

Write the file with local paths and leave the checksums out; they are filled in
from the real files. Get the schema with `rom-weaver weave schema` so your
editor can check the file as you write it.

Any flag you also pass overrides what the file says."
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub from: Option<PathBuf>,
    // Native-only: stamp a `$schema` reference into the emitted weave so
    // editors bind validation. Never auto-set (would change output bytes).
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "schema-ref",
            value_name = "URL",
            help = "Record this $schema URL in the weave so editors can validate it. Left out unless asked for"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub schema_ref: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'j',
            long,
            default_value = "auto",
            value_name = "auto|N",
            help = THREADS_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub threads: ThreadBudget,
    /// Normalized per-patch specs; filled natively by argv alignment, and on
    /// the wasm path from the index-aligned metadata vectors.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub patch_specs: Vec<WeaveCreatePatchSpec>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
    /// Set by `patch apply --emit-weave`, where `output` is the emit path, so
    /// source-protection errors name `--emit-weave` instead of `--output`.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub output_is_emit_weave: bool,
}

#[cfg(not(target_arch = "wasm32"))]
impl WeaveCreateCommand {
    /// Bind each per-patch metadata occurrence to the most recent preceding
    /// `--patch` (clap's parsed `Vec`s lose the interleave order, so this
    /// re-derives it from the raw argv indices). The last occurrence bound to
    /// a patch wins; an occurrence before any `--patch` binds to the first.
    pub fn align_bundle_patch_metadata(&mut self, matches: &clap::ArgMatches) {
        self.align_weave_patch_metadata(matches);
    }

    pub fn align_weave_patch_metadata(&mut self, matches: &clap::ArgMatches) {
        let patch_indices: Vec<usize> = matches
            .indices_of("patch")
            .map(Iterator::collect)
            .unwrap_or_default();
        if patch_indices.is_empty() {
            return;
        }
        let mut specs: Vec<WeaveCreatePatchSpec> = self
            .patch
            .iter()
            .map(|path| WeaveCreatePatchSpec {
                path: path.clone(),
                ..WeaveCreatePatchSpec::default()
            })
            .collect();
        let patch_position = |value_index: usize| -> usize {
            patch_indices
                .partition_point(|patch_index| *patch_index < value_index)
                .saturating_sub(1)
        };
        let bind = |specs: &mut Vec<WeaveCreatePatchSpec>,
                    id: &str,
                    count: usize,
                    assign: &mut dyn FnMut(&mut WeaveCreatePatchSpec, usize)| {
            let indices: Vec<usize> = matches
                .indices_of(id)
                .map(Iterator::collect)
                .unwrap_or_default();
            if indices.len() != count {
                return;
            }
            for (occurrence, value_index) in indices.into_iter().enumerate() {
                let position = patch_position(value_index);
                assign(&mut specs[position], occurrence);
            }
        };
        let ids = self.patch_id.clone();
        bind(&mut specs, "patch_id", ids.len(), &mut |spec, index| {
            spec.id = Some(ids[index].clone());
        });
        let versions = self.patch_version.clone();
        bind(
            &mut specs,
            "patch_version",
            versions.len(),
            &mut |spec, index| {
                spec.version = Some(versions[index].clone());
            },
        );
        let names = self.patch_name.clone();
        bind(&mut specs, "patch_name", names.len(), &mut |spec, index| {
            spec.name = Some(names[index].clone());
        });
        let descriptions = self.patch_description.clone();
        bind(
            &mut specs,
            "patch_description",
            descriptions.len(),
            &mut |spec, index| {
                spec.description = Some(descriptions[index].clone());
            },
        );
        let authors = self.patch_author.clone();
        bind(
            &mut specs,
            "patch_author",
            authors.len(),
            &mut |spec, index| {
                spec.author = Some(authors[index].clone());
            },
        );
        let labels = self.patch_label.clone();
        bind(
            &mut specs,
            "patch_label",
            labels.len(),
            &mut |spec, index| {
                spec.label = Some(labels[index].clone());
            },
        );
        let optionals = self.patch_optional.clone();
        bind(
            &mut specs,
            "patch_optional",
            optionals.len(),
            &mut |spec, index| {
                spec.optional = Some(optionals[index]);
            },
        );
        let source_urls = self.patch_source_url.clone();
        bind(
            &mut specs,
            "patch_source_url",
            source_urls.len(),
            &mut |spec, index| {
                spec.source_url = Some(source_urls[index].clone());
            },
        );
        let headers = self.patch_header.clone();
        bind(
            &mut specs,
            "patch_header",
            headers.len(),
            &mut |spec, index| {
                spec.header = Some(headers[index]);
            },
        );
        let bases = self.patch_basis.clone();
        bind(
            &mut specs,
            "patch_basis",
            bases.len(),
            &mut |spec, index| {
                spec.basis = bases[index].declared();
            },
        );
        // Checks accumulate (a patch may pin several algorithms) instead of
        // last-occurrence-wins like the scalar metadata above.
        let input_checks = self.patch_input_check.clone();
        bind(
            &mut specs,
            "patch_input_check",
            input_checks.len(),
            &mut |spec, index| {
                spec.input_checks.push(input_checks[index].clone());
            },
        );
        let output_checks = self.patch_output_check.clone();
        bind(
            &mut specs,
            "patch_output_check",
            output_checks.len(),
            &mut |spec, index| {
                spec.output_checks.push(output_checks[index].clone());
            },
        );
        self.patch_specs = specs;
    }
}
