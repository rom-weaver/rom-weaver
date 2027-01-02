//! rom-weaver-weave.json-driven `patch apply`: detection, selection, and merging of weave
//! defaults into a plain [`PatchApplyCommand`]. Precedence is decided by field
//! shape - an explicit CLI value (`Some`/non-empty) always wins over the
//! weave, which wins over built-in defaults.

use std::{collections::HashMap, ffi::OsStr};

use rom_weaver_core::ValidationCodeError;

use super::identify_command::{IdentifyDatabaseSet, IdentifyStatus};
use super::patch_filename_checksum::FilenameRequirements;
use super::selection_resolution::MEMBER_ARCHIVE_FORMATS;
use super::weave_load::{LoadedWeaveSource, is_stream_codec_format_name};
use super::weave_parse::{
    is_weave_json_candidate, parse_weave_bytes, weave_bytes_are_valid, weave_file_name_codec,
};
use super::*;
use crate::path_access::path_basename;

pub(super) fn is_canonical_weave_input(input: &Path) -> bool {
    let input_name = input
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    weave_file_name_codec(input_name)
        .is_some_and(|codec| codec.is_none_or(is_stream_codec_format_name))
}

/// Temp directory that holds everything extracted from one weave archive.
const WEAVE_EXTRACT_PREFIX: &str = "patch-apply-weave";
/// Private directory under it for one read of one archive member.
const WEAVE_MEMBER_PREFIX: &str = "weave-member";

/// The name to show a user for `path`: the member path inside the weave archive for an
/// extracted copy, otherwise `path` itself.
pub(super) fn weave_display_path(path: &Path) -> &Path {
    let is_temp = |name: &std::ffi::OsStr, prefix: &str| {
        name.to_str()
            .and_then(|name| name.strip_prefix(prefix))
            .is_some_and(|rest| rest.starts_with('-'))
    };
    let mut components = path.components();
    let mut in_extract_root = false;
    while let Some(component) = components.next() {
        let name = component.as_os_str();
        if in_extract_root && is_temp(name, WEAVE_MEMBER_PREFIX) {
            return components.as_path();
        }
        in_extract_root = is_temp(name, WEAVE_EXTRACT_PREFIX);
    }
    path
}

/// What a weave contributed beyond the merged command fields: expected
/// input-ROM requirements enforced after the CLI checksum flags parse, and
/// the expected checksums of the final output for this selection.
pub(super) struct WeaveApplyResolution {
    pub warnings: Vec<String>,
    /// Effective shared rule for the resolved weave. Version 1 forces auto;
    /// version 2 supplies `patchBasis`; an explicit CLI shared rule wins.
    pub patch_basis: PatchBasisMode,
    /// `(source label, requirements)`, merged in order after CLI flags.
    pub checks: Vec<NamedCheck>,
    /// `rom.checks`: the supplied ROM file as resolved (root or `rom.member`),
    /// before any header strip or byte-order conversion. They MUST be
    /// compared against those raw bytes first, and a raw match MUST NOT steer
    /// the header or N64 byte-order decision. When only the header-stripped or
    /// another N64 byte-order form matches, that form decides the layout only
    /// when the first patch gives no clue of its own: no checksum or declared
    /// check, and no decisive structural evidence (record geometry, the
    /// ROM-header tiebreak, or the N64 boot-checksum tiebreak).
    pub rom_checks: Option<NamedCheck>,
    /// Advisory file-name expectation for a ROM supplied separately from the
    /// weave. Compared after auto-extraction resolves the logical ROM leaf.
    pub expected_rom_name: Option<String>,
    /// `(source label, requirements)` for the final output: the last selected
    /// patch's `outputChecks`, or the weave's `output.checks` when the
    /// selection ends the full chain.
    pub output_checks: Option<(String, FilenameRequirements)>,
    /// Per selected patch declarations and concrete execution selectors.
    pub steps: Vec<patch_apply::PatchApplyStepMetadata>,
    /// The name to show a user for each patch downloaded from a weave `url`, keyed by its
    /// temporary path.
    pub downloaded_patch_names: HashMap<PathBuf, PathBuf>,
    /// Weave-authored ROM member selector. It applies only while resolving
    /// the ROM source; patch archives keep the caller's selections.
    pub rom_member: Option<String>,
    pub msu1: Option<super::msu1::Msu1Pack>,
    /// The weave's cheat entries, resolved once the input ROM is known.
    #[cfg(not(target_arch = "wasm32"))]
    pub cheats: Vec<WeaveCheatEntry>,
}

pub(super) enum WeaveApplySource {
    /// `--weave <path>`; the positional input stays the ROM.
    Explicit(PathBuf),
    /// The positional input IS the weave (`rom-weaver-weave.json[.codec]`).
    InputIsWeave,
    /// The positional input is an archive carrying a root `rom-weaver-weave.json`.
    InputArchive(Box<LoadedWeaveSource>),
}

struct WeaveApplySourceContext {
    mode: WeaveApplySourceKind,
    loaded: Box<LoadedWeaveSource>,
    archive_source: PathBuf,
    weave_dir: PathBuf,
    weave_base_url: Option<String>,
}

struct ResolveWeaveApplyEntryInputs<'a> {
    url: Option<&'a str>,
    path: Option<&'a str>,
    loaded: &'a LoadedWeaveSource,
    archive_source: &'a Path,
    weave_dir: &'a Path,
    weave_base_url: Option<&'a str>,
    extract_root: &'a mut Option<PathBuf>,
    context: &'a OperationContext,
    entry_label: &'a str,
}

fn read_weave_apply_msu1_pack(
    members: &[String],
    source: &WeaveApplySourceContext,
    context: &OperationContext,
) -> Result<Option<super::msu1::Msu1Pack>> {
    if members.is_empty() {
        return Ok(None);
    }
    let format = source.loaded.archive_format.ok_or_else(|| {
        RomWeaverError::Validation(
            "this weave declares an MSU-1 pack; use its archive or pass --msu1".to_string(),
        )
    })?;
    let staging = context.temp_paths().next_path("weave-msu1", None);
    let paths = source
        .loaded
        .msu1_entries(members)?
        .into_iter()
        .map(|entry| {
            CliApp::extract_weave_archive_member(&source.archive_source, format, entry, &staging)
        })
        .collect::<Result<Vec<_>>>()?;
    CliApp::read_apply_msu1_pack(&paths)
}

type NamedCheck = (String, FilenameRequirements);

/// Mutable state that weave patch selection adds to.
struct WeaveApplyAccumulators<'a> {
    extract_root: &'a mut Option<PathBuf>,
    checks: &'a mut Vec<NamedCheck>,
    warnings: &'a mut Vec<String>,
    downloaded_patch_names: &'a mut HashMap<PathBuf, PathBuf>,
}

impl CliApp {
    /// Route a `patch apply` through its weave when one is present. Mutates
    /// `args` into a fully-resolved plain command (input/patches/output merged)
    /// and returns the leftover weave contribution.
    /// Extracted archive members land in `context`'s temp namespace - the
    /// caller must keep that context alive until the apply completes.
    pub(super) fn resolve_weave_apply(
        &self,
        args: &mut PatchApplyCommand,
        context: &OperationContext,
    ) -> Result<Option<WeaveApplyResolution>> {
        let Some(source) = self.detect_weave_apply_source(args)? else {
            ensure_no_weave_only_flag(args)?;
            return Ok(None);
        };
        let source = self.load_weave_apply_source(source, args, context)?;
        let weave = parse_weave_bytes(&source.loaded.bytes)?;
        let patch_basis = args.default_patch_basis.unwrap_or_else(|| {
            if weave.version == 1 {
                PatchBasisMode::Auto
            } else {
                weave.patch_basis.unwrap_or(PatchBasisMode::Auto)
            }
        });
        let expected_rom_name = matches!(source.mode, WeaveApplySourceKind::Explicit)
            .then(|| {
                weave
                    .rom
                    .as_ref()?
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_owned)
            })
            .flatten();
        let rom_member = weave.rom.as_ref().and_then(|rom| rom.member.clone());
        for warning in &source.loaded.warnings {
            warn!(weave = %source.archive_source.display(), "{warning}");
        }
        let mut warnings = source.loaded.warnings.clone();
        trace!(
            weave = %source.archive_source.display(),
            kind = ?source.loaded.kind,
            patches = weave.patches.len(),
            cheats = weave.cheats.len(),
            has_rom = weave.rom.is_some(),
            explicit_patches = args.patches.len(),
            "resolving weave-driven patch apply"
        );

        // Lazily-created root for archive-member extraction, inside the
        // caller-owned temp namespace.
        let mut extract_root: Option<PathBuf> = None;
        let mut checks: Vec<NamedCheck> = Vec::new();
        let mut downloaded_patch_names = HashMap::new();

        let rom_checks =
            self.merge_weave_apply_rom(args, &weave, &source, &mut extract_root, context)?;

        // Explicit --patch flags replace the weave patch list wholesale;
        // the weave still contributes rom checks and output defaults.
        let mut output_checks: Option<(String, FilenameRequirements)> = None;
        let mut steps: Vec<patch_apply::PatchApplyStepMetadata> = Vec::new();
        if args.patches.is_empty() {
            (steps, output_checks) = self.select_weave_apply_patches(
                args,
                &weave,
                &source,
                WeaveApplyAccumulators {
                    extract_root: &mut extract_root,
                    checks: &mut checks,
                    warnings: &mut warnings,
                    downloaded_patch_names: &mut downloaded_patch_names,
                },
                context,
            )?;
        } else {
            ensure_weave_patches_not_replaced(args)?;
            trace!(
                explicit_patches = args.patches.len(),
                "explicit --patch flags replace the weave patch list"
            );
        }

        if let Some(output) = &weave.output {
            if args.output.is_none()
                && let Some(name) = &output.name
            {
                args.output = Some(PathBuf::from(name));
            }
            if args.output_header.is_none() {
                args.output_header = output.header;
            }
        }

        let msu1 = if args.msu1.is_empty() {
            read_weave_apply_msu1_pack(&weave.msu1, &source, context)?
        } else {
            None
        };
        Ok(Some(WeaveApplyResolution {
            warnings,
            patch_basis,
            checks,
            rom_checks,
            expected_rom_name,
            output_checks,
            steps,
            downloaded_patch_names,
            rom_member,
            msu1,
            // `--without-cheats` runs the patch chain alone.
            #[cfg(not(target_arch = "wasm32"))]
            cheats: if args.without_cheats {
                Vec::new()
            } else {
                weave.cheats.clone()
            },
        }))
    }

    /// Resolves the selected weave patches into `args.patches` and returns their step
    /// metadata and the selected output check.
    fn select_weave_apply_patches(
        &self,
        args: &mut PatchApplyCommand,
        weave: &RomWeaverWeave,
        source: &WeaveApplySourceContext,
        acc: WeaveApplyAccumulators<'_>,
        context: &OperationContext,
    ) -> Result<(Vec<patch_apply::PatchApplyStepMetadata>, Option<NamedCheck>)> {
        let mut steps: Vec<patch_apply::PatchApplyStepMetadata> = Vec::new();
        let selected =
            self.select_weave_patches(weave, &args.with_patches, &args.without_patches)?;
        let selected_set: BTreeSet<usize> = selected.iter().copied().collect();
        // A cheats-only weave legitimately selects no patch - unless the
        // caller dropped the cheats too, leaving nothing to run.
        if selected.is_empty() && (weave.cheats.is_empty() || args.without_cheats) {
            return Err(RomWeaverError::Validation(
                "no weave patches selected (all are optional or disabled); pass --with <glob> to include some"
                    .to_string(),
            ));
        }
        validate_weave_patch_producers(weave, &selected)?;
        for (position, index) in selected.iter().enumerate() {
            let entry = &weave.patches[*index];
            let entry_label = format!("patches[{index}]");
            let resolved = self
                .resolve_weave_apply_entry(ResolveWeaveApplyEntryInputs {
                    url: entry.url.as_deref(),
                    path: entry.path.as_deref(),
                    loaded: &source.loaded,
                    archive_source: &source.archive_source,
                    weave_dir: &source.weave_dir,
                    weave_base_url: source.weave_base_url.as_deref(),
                    extract_root: acc.extract_root,
                    context,
                    entry_label: &entry_label,
                })?
                .expect("patch entries always carry a source");
            // Only the FIRST applied patch's inputChecks describe the bytes
            // the chain starts from, so they join the expected input checks,
            // which the header and byte-order decision may use. They describe
            // the patch's input, which can be headerless; rom.checks describe
            // the file as supplied and are verified separately. Later
            // patches' inputChecks are mid-chain states, validated by
            // construction of the chain.
            let input_checks = resolve_weave_checks(
                weave,
                entry.input_checks.as_ref(),
                entry.input_checks_ref.as_deref(),
            )?;
            let input_is_root_rom = entry.target.is_none()
                && match entry.input.as_ref() {
                    None => true,
                    Some(WeavePatchInput::Rom { member, .. }) => {
                        member == &weave.rom.as_ref().and_then(|rom| rom.member.clone())
                    }
                    Some(WeavePatchInput::Patch { .. }) => false,
                };
            if position == 0
                && input_is_root_rom
                && let Some(entry_checks) = &input_checks
            {
                acc.checks.push((
                    format!("weave {entry_label}.inputChecks"),
                    FilenameRequirements {
                        checksums: entry_checks.checksums.clone(),
                        size: entry_checks.size,
                    },
                ));
            }
            // Warn instead of failing so intentionally reordered/partial
            // selections still run.
            if position > 0 && weave_chain_mismatch(weave, &selected, position, entry)? {
                warn!(
                    entry = %entry_label,
                    "weave chain mismatch: this patch's inputChecks differ from the previous selected patch's outputChecks"
                );
                acc.warnings.push(format!(
                    "weave chain mismatch at {entry_label}: this patch's inputChecks differ from the previous selected patch's outputChecks"
                ));
            }
            let (step, effective_basis, is_chain_prefix) = weave_patch_step_metadata(
                weave,
                entry,
                *index,
                &selected_set,
                input_checks.as_ref(),
                args.default_patch_basis,
            )?;
            steps.push(step);
            trace!(
                patch = %resolved.display(),
                optional = entry.optional,
                header = ?entry.header,
                basis = ?effective_basis,
                is_chain_prefix,
                "selected weave patch"
            );
            record_downloaded_patch_name(entry, &resolved, acc.downloaded_patch_names);
            args.patches.push(resolved);
        }
        fill_member_lane_checks(weave, &mut steps)?;
        // Only pin per-patch header modes when the weave sets any;
        // otherwise the all-auto default (empty list) applies. Explicit
        // --patch-header flags win untouched.
        if args.patch_header.is_empty()
            && steps
                .iter()
                .any(|step| step.header_mode != PatchApplyHeaderMode::Auto)
        {
            args.patch_header = steps.iter().map(|step| step.header_mode).collect();
        }
        let output_checks = resolve_selected_weave_output_check(weave, &selected, &selected_set)?;
        Ok((steps, output_checks))
    }

    fn merge_weave_apply_rom(
        &self,
        args: &mut PatchApplyCommand,
        weave: &RomWeaverWeave,
        source: &WeaveApplySourceContext,
        extract_root: &mut Option<PathBuf>,
        context: &OperationContext,
    ) -> Result<Option<NamedCheck>> {
        let Some(rom) = &weave.rom else {
            if matches!(source.mode, WeaveApplySourceKind::InputIsWeave) {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("bundle.rom.missing").with_message(
                        "weave defines no rom entry; pass the ROM as the apply input and the weave via --weave",
                    ),
                ));
            }
            return Ok(None);
        };
        let rom_checks =
            resolve_weave_checks(weave, rom.checks.as_ref(), rom.checks_ref.as_deref())?.map(
                |rom_checks| {
                    (
                        "weave rom.checks".to_string(),
                        FilenameRequirements {
                            checksums: rom_checks.checksums.clone(),
                            size: rom_checks.size,
                        },
                    )
                },
            );
        if matches!(source.mode, WeaveApplySourceKind::Explicit) {
            trace!("weave rom source ignored: the apply input supplies the ROM directly");
            return Ok(rom_checks);
        }
        // A `path` the archive does not bundle (a hand-zipped `weave create` JSON) is treated
        // like a `name`: the applying user supplies the ROM.
        let mut rom_unbundled = rom.url.is_none()
            && source.loaded.kind == WeaveSourceKind::Archive
            && rom.path.as_deref().is_some_and(|path| {
                Self::find_weave_archive_entry(&source.loaded.archive_entries, path.trim())
                    .is_none()
            });
        let mut bound_path: Option<String> = None;
        if rom_unbundled {
            match Self::find_weave_rom_by_checks(
                &source.archive_source,
                &source.loaded,
                weave,
                context,
            )? {
                Some(entry) => {
                    trace!(member = %entry.name, "weave rom.path is not bundled; bound to archive member by checksum");
                    bound_path = Some(entry.name);
                    rom_unbundled = false;
                }
                None => {
                    trace!(
                        "weave rom.path is not bundled in the archive; the ROM is user-supplied"
                    );
                }
            }
        }
        if (rom.url.is_some() || rom.path.is_some()) && !rom_unbundled {
            if let Some(resolved) =
                self.resolve_weave_apply_entry(ResolveWeaveApplyEntryInputs {
                    url: rom.url.as_deref(),
                    path: bound_path.as_deref().or(rom.path.as_deref()),
                    loaded: &source.loaded,
                    archive_source: &source.archive_source,
                    weave_dir: &source.weave_dir,
                    weave_base_url: source.weave_base_url.as_deref(),
                    extract_root,
                    context,
                    entry_label: "rom",
                })?
            {
                args.input = resolved;
            }
            return Ok(rom_checks);
        }

        let mut coded = ValidationCodeError::new("bundle.rom.missing").with_message(if rom_unbundled {
            "weave rom path is not bundled in the archive; pass the ROM as the apply input and the weave via --weave"
        } else {
            "weave rom entry provides no source; pass the ROM as the apply input and the weave via --weave"
        });
        // An unbundled `rom.path` without a `rom.name` still names the expected file by its basename.
        let unbundled_name = rom
            .path
            .as_deref()
            .filter(|_| rom_unbundled)
            .map(|path| path_basename(path.trim()));
        if let Some(name) = rom
            .name
            .as_deref()
            .or(unbundled_name)
            .map(str::trim)
            .filter(|name| !name.is_empty())
        {
            coded.push_field("expected_name", name.to_owned());
        }
        if let Some(rom_checks) =
            resolve_weave_checks(weave, rom.checks.as_ref(), rom.checks_ref.as_deref())?
        {
            if !rom_checks.checksums.is_empty() {
                coded.push_field(
                    "expected_checksums",
                    format_weave_checksums(&rom_checks.checksums),
                );
            }
            if let Some(size) = rom_checks.size {
                coded.push_field("expected_size", size);
            }
            describe_expected_state(&rom_checks.checksums, rom_checks.size, &mut coded);
        }
        Err(RomWeaverError::ValidationCode(coded))
    }

    fn load_weave_apply_source(
        &self,
        source: WeaveApplySource,
        args: &PatchApplyCommand,
        _context: &OperationContext,
    ) -> Result<WeaveApplySourceContext> {
        let mode = match &source {
            WeaveApplySource::Explicit(_) => WeaveApplySourceKind::Explicit,
            WeaveApplySource::InputIsWeave => WeaveApplySourceKind::InputIsWeave,
            WeaveApplySource::InputArchive(_) => WeaveApplySourceKind::InputArchive,
        };
        let (loaded, archive_source, weave_dir, weave_base_url) = match source {
            WeaveApplySource::Explicit(path) => {
                if let Some(url) = weave_ref_as_url(&path) {
                    #[cfg(target_arch = "wasm32")]
                    {
                        return Err(weave_url_unsupported("--weave", url));
                    }
                    #[cfg(not(target_arch = "wasm32"))]
                    {
                        let base = super::weave_download::weave_url_base(url);
                        let local = self.download_weave_url(url, "--weave", _context)?;
                        let dir = parent_dir(&local);
                        (
                            Box::new(self.load_weave_source(&local)?),
                            local,
                            dir,
                            Some(base),
                        )
                    }
                } else {
                    if !path.exists() {
                        return Err(RomWeaverError::coded(
                            rom_weaver_core::ERROR_CODE_INPUT_NOT_FOUND,
                            format!("weave path does not exist: `{}`", path.display()),
                        ));
                    }
                    let dir = parent_dir(&path);
                    (Box::new(self.load_weave_source(&path)?), path, dir, None)
                }
            }
            WeaveApplySource::InputIsWeave => {
                if !args.input.exists() {
                    return Err(rom_weaver_core::input_not_found(&args.input));
                }
                let dir = parent_dir(&args.input);
                (
                    Box::new(self.load_weave_source(&args.input)?),
                    args.input.clone(),
                    dir,
                    None,
                )
            }
            WeaveApplySource::InputArchive(loaded) => {
                (loaded, args.input.clone(), parent_dir(&args.input), None)
            }
        };
        Ok(WeaveApplySourceContext {
            mode,
            loaded,
            archive_source,
            weave_dir,
            weave_base_url,
        })
    }

    pub(super) fn detect_weave_apply_source(
        &self,
        args: &PatchApplyCommand,
    ) -> Result<Option<WeaveApplySource>> {
        if let Some(weave) = &args.bundle {
            return Ok(Some(WeaveApplySource::Explicit(weave.clone())));
        }
        if is_canonical_weave_input(&args.input) {
            return Ok(Some(WeaveApplySource::InputIsWeave));
        }
        let input_name = args
            .input
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default();
        // Archive / non-canonical-JSON auto-detection is guarded on "no
        // explicit --patch": a user patching an archive that happens to carry a
        // weave (or naming a `.json` input) keeps today's behavior by naming
        // their patches.
        if !args.patches.is_empty() || !args.input.exists() {
            return Ok(None);
        }
        let Some(handler) = self.containers.probe(&args.input) else {
            // A plain, non-canonically-named `*.json` may still be a weave:
            // content-probe it (a stray JSON simply fails to validate).
            if is_weave_json_candidate(input_name)
                && let Ok(loaded) = self.load_weave_source(&args.input)
                && weave_bytes_are_valid(&loaded.bytes)
            {
                return Ok(Some(WeaveApplySource::InputIsWeave));
            }
            return Ok(None);
        };
        if !MEMBER_ARCHIVE_FORMATS.contains(&handler.descriptor().name) {
            return Ok(None);
        }
        match self.load_weave_source(&args.input) {
            Ok(loaded) if loaded.kind == WeaveSourceKind::Archive => {
                Ok(Some(WeaveApplySource::InputArchive(Box::new(loaded))))
            }
            Ok(_) => Ok(None),
            Err(RomWeaverError::ValidationCode(coded)) if coded.code() == "bundle.missing" => {
                Ok(None)
            }
            // A malformed bundled weave (compressed member, size cap) is a
            // real error the user meant us to read.
            Err(error @ RomWeaverError::ValidationCode(_)) => Err(error),
            // Listing failures fall through to the normal apply path, which
            // reports archive problems with better context.
            Err(error) => {
                trace!(
                    input = %args.input.display(),
                    %error,
                    "weave auto-detection skipped: archive listing failed"
                );
                Ok(None)
            }
        }
    }

    /// Resolve one weave entry to a local file; native builds download URL entries.
    /// Returns `Ok(None)` when both sources are absent or blank.
    fn resolve_weave_apply_entry(
        &self,
        inputs: ResolveWeaveApplyEntryInputs<'_>,
    ) -> Result<Option<PathBuf>> {
        let ResolveWeaveApplyEntryInputs {
            url,
            path,
            loaded,
            archive_source,
            weave_dir,
            weave_base_url,
            extract_root,
            context,
            entry_label,
        } = inputs;
        if let Some(url) = url.map(str::trim).filter(|value| !value.is_empty()) {
            #[cfg(target_arch = "wasm32")]
            {
                let _ = weave_base_url;
                return Err(weave_url_unsupported(entry_label, url));
            }
            #[cfg(not(target_arch = "wasm32"))]
            {
                let absolute = super::weave_download::resolve_weave_entry_url(
                    url,
                    weave_base_url,
                    entry_label,
                )?;
                return Ok(Some(self.download_weave_url(
                    &absolute,
                    entry_label,
                    context,
                )?));
            }
        }
        let Some(path) = path.map(str::trim).filter(|value| !value.is_empty()) else {
            return Ok(None);
        };
        if loaded.kind == WeaveSourceKind::Archive {
            let format_name = loaded
                .archive_format
                .expect("archive kind always carries a format name");
            let Some(entry) = Self::find_weave_archive_entry(&loaded.archive_entries, path) else {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("bundle.path.unresolved")
                        .with_message("weave path entry matches no archive member")
                        .with_field("entry", entry_label.to_owned())
                        .with_field("path", path.to_owned()),
                ));
            };
            let root = match extract_root {
                Some(root) => root.clone(),
                None => {
                    let root = context.temp_paths().next_path(WEAVE_EXTRACT_PREFIX, None);
                    fs::create_dir_all(&root).io_op(IoOp::CreateDir, &root)?;
                    *extract_root = Some(root.clone());
                    root
                }
            };
            // The same archive member can occur more than once in a patch chain.
            // Give every read its own private directory rather than overwriting.
            let member_path = context.temp_paths().next_path(WEAVE_MEMBER_PREFIX, None);
            let member_root = root.join(member_path.file_name().expect("allocated file name"));
            let target = Self::extract_weave_archive_member(
                archive_source,
                format_name,
                entry,
                &member_root,
            )?;
            return Ok(Some(target));
        }
        let resolved = weave_dir.join(path);
        if !resolved.is_file() {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("bundle.path.unresolved")
                    .with_message("weave path entry matches no file next to the weave")
                    .with_field("entry", entry_label.to_owned())
                    .with_field("path", path.to_owned()),
            ));
        }
        Ok(Some(resolved))
    }

    /// Decide which weave patches apply this run, ordered by weave
    /// index. Non-optional entries seed the selection; `--with`/`--without`
    /// override it; an interactive session may toggle every entry.
    pub(super) fn select_weave_patches(
        &self,
        weave: &RomWeaverWeave,
        with_patterns: &[String],
        without_patterns: &[String],
    ) -> Result<Vec<usize>> {
        let mut with_matcher =
            (!with_patterns.is_empty()).then(|| SelectionMatcher::new(with_patterns));
        let mut without_matcher =
            (!without_patterns.is_empty()).then(|| SelectionMatcher::new(without_patterns));
        let mut selected = Vec::new();
        for (index, entry) in weave.patches.iter().enumerate() {
            let excluded = matches_weave_entry(&mut without_matcher, entry);
            let included = matches_weave_entry(&mut with_matcher, entry);
            let apply = !excluded && (!entry.optional || included);
            if apply {
                selected.push(index);
            }
        }

        // A pattern that names no weave entry is almost always a typo; running
        // anyway would silently apply the wrong set of patches.
        for (flag, matcher) in [("--with", &with_matcher), ("--without", &without_matcher)] {
            if let Some(matcher) = matcher {
                matcher.ensure_all_matched().map_err(|error| match error {
                    RomWeaverError::Validation(message) => RomWeaverError::Validation(format!(
                        "{flag} matched no weave patch name or file name ({message})"
                    )),
                    other => other,
                })?;
            }
        }

        // Interactive refinement only when the flags left room for it.
        if with_patterns.is_empty()
            && without_patterns.is_empty()
            && self.interactive_selection_enabled
        {
            let prompt_indices: Vec<usize> = (0..weave.patches.len()).collect();
            if !prompt_indices.is_empty() {
                let candidates: Vec<PromptCandidate> = prompt_indices
                    .iter()
                    .map(|index| {
                        let entry = &weave.patches[*index];
                        PromptCandidate {
                            value: weave_entry_display_name(entry).to_owned(),
                            label: weave_entry_prompt_label(entry),
                            size: None,
                        }
                    })
                    .collect();
                match self
                    .prompter
                    .select_many("Select weave patches to apply", &candidates)
                {
                    SelectionList::Selected(picked) => {
                        let picked: BTreeSet<usize> = picked
                            .into_iter()
                            .filter_map(|position| prompt_indices.get(position).copied())
                            .collect();
                        selected = picked.into_iter().collect();
                    }
                    // Cancel (or an empty pick, which the protocol folds into
                    // Cancelled) keeps the non-interactive defaults.
                    // Deselecting everything is legitimate,
                    // so cancelling must not abort the run.
                    SelectionList::Cancelled => {
                        trace!("weave patch prompt cancelled; applying default patches");
                    }
                }
            }
        }
        Ok(selected)
    }
}

fn validate_weave_patch_producers(weave: &RomWeaverWeave, selected: &[usize]) -> Result<()> {
    let selected_ids: BTreeMap<&str, usize> = selected
        .iter()
        .enumerate()
        .filter_map(|(position, index)| {
            weave.patches[*index].id.as_deref().map(|id| (id, position))
        })
        .collect();
    for (position, index) in selected.iter().enumerate() {
        for (selector_name, selector) in [
            ("input", weave.patches[*index].input.as_ref()),
            ("target", weave.patches[*index].target.as_ref()),
        ] {
            let Some(WeavePatchInput::Patch {
                patch: producer, ..
            }) = selector
            else {
                continue;
            };
            if selected_ids
                .get(producer.as_str())
                .is_none_or(|producer_position| *producer_position >= position)
            {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new(match selector_name {
                        "input" => "bundle.patch.input.patch.unavailable",
                        "target" => "bundle.patch.target.patch.unavailable",
                        _ => unreachable!("only input and target selectors are checked"),
                    })
                    .with_message("patch selector references an earlier patch that is not selected")
                    .with_field("entry", format!("patches[{index}]"))
                    .with_field("patch", producer.clone()),
                ));
            }
        }
    }
    Ok(())
}

/// A skipped chain step is detectable when both sides declare their state.
fn weave_chain_mismatch(
    weave: &RomWeaverWeave,
    selected: &[usize],
    position: usize,
    entry: &WeavePatchEntry,
) -> Result<bool> {
    let Some(previous_output) = selected
        .get(position - 1)
        .map(|previous| &weave.patches[*previous])
        .map(|previous| {
            resolve_weave_checks(
                weave,
                previous.output_checks.as_ref(),
                previous.output_checks_ref.as_deref(),
            )
        })
        .transpose()?
        .flatten()
    else {
        return Ok(false);
    };
    let Some(entry_input) = resolve_weave_checks(
        weave,
        entry.input_checks.as_ref(),
        entry.input_checks_ref.as_deref(),
    )?
    else {
        return Ok(false);
    };
    Ok(!weave_checks_agree(&previous_output, &entry_input))
}

/// Builds one selected patch's step metadata, with its effective basis and whether it
/// is a chain prefix.
fn weave_patch_step_metadata(
    weave: &RomWeaverWeave,
    entry: &WeavePatchEntry,
    index: usize,
    selected_set: &BTreeSet<usize>,
    input_checks: Option<&WeaveChecks>,
    default_patch_basis: Option<PatchBasisMode>,
) -> Result<(patch_apply::PatchApplyStepMetadata, PatchBasisMode, bool)> {
    // A declared state gates only when every earlier entry in its
    // own execution lane is selected. Other ROM/member lanes do
    // not change these bytes.
    let is_chain_prefix = (0..=index)
        .filter(|candidate| weave.patches[*candidate].target == entry.target)
        .all(|candidate| selected_set.contains(&candidate));
    let entry_basis = entry.basis.map(|basis| match basis {
        PatchInputBasis::Base => PatchBasisMode::Base,
        PatchInputBasis::Previous => PatchBasisMode::Previous,
    });
    let weave_basis = (weave.version != 1).then_some(weave.patch_basis).flatten();
    let effective_basis = default_patch_basis
        .or(entry_basis)
        .or(weave_basis)
        .unwrap_or(PatchBasisMode::Auto);
    let output_checks = resolve_weave_checks(
        weave,
        entry.output_checks.as_ref(),
        entry.output_checks_ref.as_deref(),
    )?;
    let verification = patch_plan::PatchStepVerification {
        execution: None,
        base_variant: None,
        base_representation: None,
        basis: effective_basis.declared(),
        basis_source: effective_basis
            .declared()
            .map(|_| PatchBasisSource::Declared),
        declared_input: input_checks.map(patch_plan::PlanState::from_weave_checks),
        declared_output: output_checks
            .as_ref()
            .map(patch_plan::PlanState::from_weave_checks),
        is_chain_prefix,
        lane_source_input: false,
        enforce_declared_checks: false,
    };
    let step = patch_apply::PatchApplyStepMetadata {
        input: entry.input.clone(),
        target: entry.target.clone(),
        id: entry.id.clone(),
        verification: Some(verification),
        header_mode: entry.header.unwrap_or_default(),
        ..patch_apply::PatchApplyStepMetadata::default()
    };
    Ok((step, effective_basis, is_chain_prefix))
}

pub(super) fn resolve_weave_checks(
    weave: &RomWeaverWeave,
    inline: Option<&WeaveChecks>,
    reference: Option<&str>,
) -> Result<Option<WeaveChecks>> {
    if let Some(checks) = inline {
        return Ok(Some(checks.clone()));
    }
    let Some(reference) = reference else {
        return Ok(None);
    };
    weave
        .check_states
        .iter()
        .find(|state| state.id == reference)
        .map(|state| state.checks.clone())
        .map(Some)
        .ok_or_else(|| {
            RomWeaverError::ValidationCode(
                ValidationCodeError::new("bundle.checks.reference.unresolved")
                    .with_message("checks reference matches no weave checkStates id")
                    .with_field("ref", reference.to_owned()),
            )
        })
}

/// Which resolution mode the weave came from (mirrors
/// [`WeaveApplySource`] after the source value has been consumed).
#[derive(Clone, Copy)]
enum WeaveApplySourceKind {
    Explicit,
    InputIsWeave,
    InputArchive,
}

/// Render an `algorithm -> hex` map as a `algo=hex, algo=hex` display string
/// (error-field payloads shown to the user).
fn format_weave_checksums(checksums: &BTreeMap<String, String>) -> String {
    checksums
        .iter()
        .map(|(algorithm, hex)| format!("{algorithm}={hex}"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Whether two declared chain states agree on every checksum algorithm (and
/// size) they BOTH pin. Disjoint declarations cannot disagree.
fn weave_checks_agree(left: &WeaveChecks, right: &WeaveChecks) -> bool {
    let checksums_agree = left.checksums.iter().all(|(algorithm, hex)| {
        right
            .checksums
            .get(algorithm)
            .is_none_or(|other| other.eq_ignore_ascii_case(hex))
    });
    let sizes_agree = match (left.size, right.size) {
        (Some(left_size), Some(right_size)) => left_size == right_size,
        _ => true,
    };
    checksums_agree && sizes_agree
}

fn resolve_selected_weave_output_check(
    weave: &RomWeaverWeave,
    selected: &[usize],
    selected_set: &BTreeSet<usize>,
) -> Result<Option<(String, FilenameRequirements)>> {
    let Some(last) = selected.last() else {
        return Ok(None);
    };
    let last_entry = &weave.patches[*last];
    let is_chain_prefix = (0..=*last)
        .filter(|candidate| weave.patches[*candidate].target == last_entry.target)
        .all(|candidate| selected_set.contains(&candidate));
    let last_output_checks = resolve_weave_checks(
        weave,
        last_entry.output_checks.as_ref(),
        last_entry.output_checks_ref.as_deref(),
    )?;
    let resolved = match last_output_checks {
        // Target-lane endpoint checks verify inside the apply loop against raw
        // lane bytes. They must not become a check on the command output.
        Some(checks) if is_chain_prefix && last_entry.target.is_none() => {
            Some((format!("weave patches[{last}].outputChecks"), checks))
        }
        Some(_) if last_entry.target.is_some() && selected.len() == weave.patches.len() => weave
            .output
            .as_ref()
            .map(|output| {
                resolve_weave_checks(weave, output.checks.as_ref(), output.checks_ref.as_deref())
            })
            .transpose()?
            .flatten()
            .map(|checks| ("weave output.checks".to_string(), checks)),
        Some(_) if last_entry.target.is_some() => None,
        Some(_) => {
            debug!(
                entry = *last,
                selected = selected.len(),
                "weave outputChecks skipped: selection is not the chain prefix ending at this patch"
            );
            None
        }
        None if selected.len() == weave.patches.len() => weave
            .output
            .as_ref()
            .map(|output| {
                resolve_weave_checks(weave, output.checks.as_ref(), output.checks_ref.as_deref())
            })
            .transpose()?
            .flatten()
            .map(|checks| ("weave output.checks".to_string(), checks)),
        None => None,
    };
    Ok(resolved.map(|(label, checks)| {
        (
            label,
            FilenameRequirements {
                checksums: checks.checksums,
                size: checks.size,
            },
        )
    }))
}

pub(super) fn parent_dir(path: &Path) -> PathBuf {
    path.parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub(super) fn weave_ref_as_url(path: &Path) -> Option<&str> {
    let value = path.to_str()?;
    (value.starts_with("http://") || value.starts_with("https://")).then_some(value)
}

#[cfg(target_arch = "wasm32")]
fn weave_url_unsupported(entry_label: &str, url: &str) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("bundle.url.unsupported")
            .with_message("weave url sources cannot be downloaded here; fetch the file and use a path entry instead")
            .with_field("entry", entry_label.to_owned())
            .with_field("url", url.to_owned()),
    )
}

/// Records the name to show for a patch that `entry` downloads. Without a `name`, it is the
/// downloaded file's, which is the URL's without its query or credentials.
fn record_downloaded_patch_name(
    entry: &WeavePatchEntry,
    download: &Path,
    names: &mut HashMap<PathBuf, PathBuf>,
) {
    if entry.url.is_none() {
        return;
    }
    let name = entry
        .name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(OsStr::new)
        .or_else(|| download.file_name());
    if let Some(name) = name {
        names.insert(download.to_path_buf(), PathBuf::from(name));
    }
}

fn weave_entry_display_name(entry: &WeavePatchEntry) -> &str {
    if let Some(name) = entry
        .name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        return name;
    }
    weave_entry_file_name(entry).unwrap_or("(unnamed patch)")
}

fn weave_entry_file_name(entry: &WeavePatchEntry) -> Option<&str> {
    let source = entry
        .path
        .as_deref()
        .or(entry.url.as_deref())?
        .trim_end_matches(['/', '\\']);
    let name = path_basename(source);
    Some(name.split(['?', '#']).next().unwrap_or(name)).filter(|name| !name.is_empty())
}

fn weave_entry_prompt_label(entry: &WeavePatchEntry) -> String {
    let mut label = weave_entry_display_name(entry).to_string();
    if entry.optional {
        label.push_str(" [optional]");
    }
    if let Some(tag) = entry
        .label
        .as_deref()
        .map(str::trim)
        .filter(|tag| !tag.is_empty())
    {
        label.push_str(&format!(" [{tag}]"));
    }
    if let Some(description) = entry
        .description
        .as_deref()
        .map(str::trim)
        .filter(|description| !description.is_empty())
    {
        label.push_str(&format!(" - {description}"));
    }
    label
}

/// Refuse a flag that picks from the weave's patches when explicit patches replace them.
pub(super) fn ensure_weave_patches_not_replaced(args: &PatchApplyCommand) -> Result<()> {
    if args.patches.is_empty() || (args.with_patches.is_empty() && args.without_patches.is_empty())
    {
        return Ok(());
    }
    let flag = if args.with_patches.is_empty() {
        "--without"
    } else {
        "--with"
    };
    Err(RomWeaverError::usage(format!(
        "{flag} selects patches from the weave, but explicit --patch flags replace the weave's patch list; drop one of them"
    )))
}

/// Refuse a weave-only flag on a command that is not driven by a weave.
pub(super) fn ensure_no_weave_only_flag(args: &PatchApplyCommand) -> Result<()> {
    let flag = if !args.with_patches.is_empty() {
        "--with"
    } else if !args.without_patches.is_empty() {
        "--without"
    } else if args.without_cheats {
        "--without-cheats"
    } else {
        return Ok(());
    };
    Err(RomWeaverError::usage(format!(
        "{flag} only applies to a weave; pass a rom-weaver-weave.json (or an archive containing one) as --input or --weave"
    )))
}

fn matches_weave_entry(matcher: &mut Option<SelectionMatcher>, entry: &WeavePatchEntry) -> bool {
    let Some(matcher) = matcher.as_mut() else {
        return false;
    };
    // Evaluate both so a pattern that only fits the file name is still credited
    // when the entry also has a matching name.
    let by_name = entry
        .name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .is_some_and(|name| matcher.matches(name));
    let by_file = weave_entry_file_name(entry).is_some_and(|name| matcher.matches(name));
    by_name || by_file
}

/// Look a declared state up in the local identify data and add what the
/// database knows to a failure that names it: the title, and the checksums
/// and size the declaration itself did not carry. Best effort - a missing,
/// unreadable, or ambiguous database leaves the declared fields standing
/// alone and never turns into a second failure.
///
/// A bare checksum routes to no platform, so this loads every installed pack.
/// Callers MUST reach it only from a terminal failure, never from a path that
/// goes on to do work.
pub(super) fn describe_expected_state(
    checksums: &BTreeMap<String, String>,
    size: Option<u64>,
    coded: &mut ValidationCodeError,
) {
    if checksums.is_empty() {
        return;
    }
    let Some(databases) = load_installed_identify_databases("expected-state lookup", || {
        IdentifyDatabaseSet::load(&[], None)
    }) else {
        return;
    };
    let checks = WeaveChecks {
        checksums: checksums.clone(),
        size,
    };
    push_expected_state_fields(&checks, &databases, coded);
}

/// The identify packs `load` selects, or nothing when there is none or one
/// fails to load. A broken pack is logged, not raised: these lookups only
/// decorate a failure or add a check, and MUST NOT fail an apply on their own.
fn load_installed_identify_databases(
    purpose: &str,
    load: impl FnOnce() -> Result<Option<IdentifyDatabaseSet>>,
) -> Option<IdentifyDatabaseSet> {
    match load() {
        Ok(Some(databases)) => Some(databases),
        Ok(None) => {
            trace!(purpose, "skipped: no identify database is available");
            None
        }
        Err(error) => {
            debug!(purpose, %error, "skipped: the identify database failed to load");
            None
        }
    }
}

/// The one title a declared state resolves to, or nothing when the database
/// does not know it or cannot settle on one record.
fn lookup_expected_title(
    checks: &WeaveChecks,
    databases: &IdentifyDatabaseSet,
) -> Option<super::identify_command::IdentifyTitleMatch> {
    let variants = vec![serde_json::json!({
        "id": "weave-checks",
        "label": "Weave checks",
        "checksums": checks.checksums,
    })];
    let Ok(lookup) = databases.resolve_variants(&variants, checks.size) else {
        trace!("expected-state lookup failed; reporting the declared checks only");
        return None;
    };
    if lookup.status != IdentifyStatus::Matched {
        trace!(status = ?lookup.status, "expected-state lookup did not settle on one title");
        return None;
    }
    lookup.matches.into_iter().next()
}

/// The lookup half of [`describe_expected_state`], split out so a test can
/// drive it with a pack of its own.
fn push_expected_state_fields(
    checks: &WeaveChecks,
    databases: &IdentifyDatabaseSet,
    coded: &mut ValidationCodeError,
) {
    let Some(matched) = lookup_expected_title(checks, databases) else {
        return;
    };
    coded.push_field("expected_title", matched.name.clone());
    if !matched.platform.is_empty() {
        coded.push_field("expected_platform", matched.platform.clone());
    }
    for (field, value) in [
        ("expected_region", matched.region.as_deref()),
        ("expected_revision", matched.revision.as_deref()),
    ] {
        if let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) {
            coded.push_field(field, value.to_owned());
        }
    }
    // Only one component can describe "the state"; a multi-track disc record
    // has no single expected file, so its extra checksums would be misleading.
    let [component] = matched.expected_components.as_slice() else {
        return;
    };
    let known: BTreeMap<&str, &str> = [
        ("crc32", component.crc32.as_deref()),
        ("md5", component.md5.as_deref()),
        ("sha1", component.sha1.as_deref()),
        ("sha256", component.sha256.as_deref()),
    ]
    .into_iter()
    .filter_map(|(algorithm, value)| value.map(|value| (algorithm, value)))
    .filter(|(algorithm, _)| !checks.checksums.contains_key(*algorithm))
    .collect();
    if !known.is_empty() {
        let rendered = known
            .iter()
            .map(|(algorithm, value)| format!("{algorithm}={value}"))
            .collect::<Vec<_>>()
            .join(", ");
        coded.push_field("database_checksums", rendered);
    }
    if checks.size.is_none() && component.size > 0 {
        coded.push_field("database_size", component.size);
    }
}

/// Give the first selected step of every ROM-member lane that declares no
/// input checks the checks the identify database holds for that member. The
/// weave's rom checks name the title; a per-track record then describes
/// every other track of the disc. Best effort: no database, no single match,
/// a single-file record, or a member the record does not list leaves the step
/// as authored.
fn fill_member_lane_checks(
    weave: &RomWeaverWeave,
    steps: &mut [patch_apply::PatchApplyStepMetadata],
) -> Result<()> {
    let mut seen_lanes: BTreeSet<Option<&WeavePatchInput>> = BTreeSet::new();
    let mut pending: Vec<(String, usize)> = Vec::new();
    for (position, step) in steps.iter().enumerate() {
        let target = &step.target;
        if !seen_lanes.insert(target.as_ref()) {
            continue;
        }
        let Some(WeavePatchInput::Rom {
            member: Some(member),
            ..
        }) = target
        else {
            continue;
        };
        if step.input.is_some()
            || step
                .verification
                .as_ref()
                .is_none_or(|verification| verification.declared_input.is_some())
        {
            continue;
        }
        pending.push((member.clone(), position));
    }
    if pending.is_empty() {
        return Ok(());
    }
    let Some(rom) = &weave.rom else {
        return Ok(());
    };
    let Some(rom_checks) =
        resolve_weave_checks(weave, rom.checks.as_ref(), rom.checks_ref.as_deref())?
    else {
        return Ok(());
    };
    if rom_checks.checksums.is_empty() {
        return Ok(());
    }
    // Only a per-track pack can hold a multi-track record, and loading every
    // installed pack here would tax every disc apply.
    let Some(databases) = load_installed_identify_databases(
        "member lane check fill",
        IdentifyDatabaseSet::load_track_packs,
    ) else {
        return Ok(());
    };
    fill_member_lane_checks_from(&rom_checks, &databases, &pending, steps);
    Ok(())
}

/// The database half of [`fill_member_lane_checks`], split out so a test can
/// drive it with a pack of its own.
fn fill_member_lane_checks_from(
    rom_checks: &WeaveChecks,
    databases: &IdentifyDatabaseSet,
    pending: &[(String, usize)],
    steps: &mut [patch_apply::PatchApplyStepMetadata],
) {
    let Some(matched) = lookup_expected_title(rom_checks, databases) else {
        return;
    };
    if matched.expected_components.len() < 2 {
        trace!(
            title = %matched.name,
            "member lane check fill skipped: the matched record is not a multi-track disc"
        );
        return;
    }
    for (member, position) in pending {
        let Some(component) = member_component(&matched.expected_components, member) else {
            debug!(
                member,
                title = %matched.name,
                "member lane check fill skipped: the record lists no such track"
            );
            continue;
        };
        let Some(state) = component_plan_state(component) else {
            continue;
        };
        debug!(
            member,
            title = %matched.name,
            checksums = state.checksums.len(),
            "filled the ROM member lane's input checks from the identify database"
        );
        let verification = steps[*position]
            .verification
            .get_or_insert_with(patch_plan::PatchStepVerification::default);
        verification.declared_input = Some(state);
        verification.lane_source_input = true;
    }
}

/// The record component a weave member names: by file name first, then by
/// track number, so a renamed track file still finds its record. The webapp's
/// `memberComponent` and `memberTrackNumber` must agree; both run the cases in
/// `tests/fixtures/weave-member-lanes.json`.
fn member_component<'a>(
    components: &'a [super::identify_command::IdentifyComponent],
    member: &str,
) -> Option<&'a super::identify_command::IdentifyComponent> {
    let wanted = member_file_name(member);
    let by_name = components.iter().find(|component| {
        component
            .filename
            .as_deref()
            .map(member_file_name)
            .is_some_and(|name| name.eq_ignore_ascii_case(wanted))
    });
    if by_name.is_some() {
        return by_name;
    }
    let track = member_track_number(wanted)?;
    components
        .iter()
        .find(|component| component.track == Some(track))
}

fn member_file_name(member: &str) -> &str {
    path_basename(member)
}

/// The N after the first `track` word in a name, case-insensitive, with any
/// spacing before the digits: `track01.bin`, `Game (Track 2).bin`.
fn member_track_number(name: &str) -> Option<u32> {
    let lower = name.to_ascii_lowercase();
    let after = &lower[lower.find("track")? + "track".len()..];
    let digits: String = after
        .trim_start_matches(|character: char| {
            character == ' ' || character == '_' || character == '-'
        })
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

/// The weave-verifiable part of a record component: the algorithms a weave
/// check may carry, plus the size.
fn component_plan_state(
    component: &super::identify_command::IdentifyComponent,
) -> Option<patch_plan::PlanState> {
    let checksums: BTreeMap<String, String> = [
        ("crc32", component.crc32.as_deref()),
        ("md5", component.md5.as_deref()),
        ("sha1", component.sha1.as_deref()),
    ]
    .into_iter()
    .filter_map(|(algorithm, value)| value.map(|value| (algorithm.to_owned(), value.to_owned())))
    .collect();
    if checksums.is_empty() {
        return None;
    }
    Some(patch_plan::PlanState {
        checksums,
        size: (component.size > 0).then_some(component.size),
    })
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use assert_fs::TempDir;
    use rom_weaver_checksum::identify_catalog::IdentifySource;
    use rom_weaver_checksum::identify_pack_types::{
        PackComponent, PackComponentRole, PackGame, UpstreamSource,
    };
    use std::collections::BTreeMap;

    /// A one-title pack whose record knows more than any single check does.
    fn test_pack(temp: &std::path::Path) -> PathBuf {
        let game = PackGame {
            name: "Hello World (USA)".to_string(),
            alternate_names: Vec::new(),
            platform: "Test System".to_string(),
            source: IdentifySource::Libretro,
            upstream_source: UpstreamSource::Libretro,
            provenance: Vec::new(),
            legacy_variant: false,
            dump_tags: Vec::new(),
            game_id: None,
            region: Some("USA".to_string()),
            language: None,
            disc_number: None,
            revision: Some("Rev 1".to_string()),
            parent: None,
            components: vec![PackComponent {
                role: PackComponentRole::PrimaryPayload,
                ordinal: 0,
                hash_scope: "full_file".to_string(),
                filename: None,
                size: 5,
                crc32: Some("3610a686".to_string()),
                md5: Some("5d41402abc4b2a76b9719d911017c592".to_string()),
                sha1: Some("aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d".to_string()),
                sha256: None,
                required: true,
                discriminating: true,
                track: None,
                session: None,
            }],
        };
        let bytes = rom_weaver_checksum::identify_pack_v1::encode(
            "Test System",
            IdentifySource::Libretro,
            "full_file",
            &serde_json::json!([]),
            vec![game],
        )
        .expect("RWFP1 pack");
        let path = temp.join("test.pack");
        fs::write(&path, bytes).expect("write pack");
        path
    }

    fn fields(coded: &ValidationCodeError) -> String {
        format!("{coded}")
    }

    #[test]
    fn expected_rom_fields_add_the_title_and_the_missing_checksums() {
        let temp = TempDir::new().expect("temp dir");
        let databases = IdentifyDatabaseSet::load(&[test_pack(temp.path())], None)
            .expect("load")
            .expect("packs");
        let checks = WeaveChecks {
            checksums: BTreeMap::from([("crc32".to_string(), "3610a686".to_string())]),
            size: Some(5),
        };
        let mut coded = ValidationCodeError::new("bundle.rom.missing");

        push_expected_state_fields(&checks, &databases, &mut coded);

        let rendered = fields(&coded);
        assert!(rendered.contains("Hello World (USA)"), "{rendered}");
        assert!(rendered.contains("Test System"), "{rendered}");
        assert!(rendered.contains("USA"), "{rendered}");
        assert!(rendered.contains("Rev 1"), "{rendered}");
        // The check already carried crc32 and the size, so only what it lacked
        // is reported as coming from the database.
        assert!(
            rendered.contains("md5=5d41402abc4b2a76b9719d911017c592"),
            "{rendered}"
        );
        assert!(!rendered.contains("crc32=3610a686"), "{rendered}");
        assert!(!rendered.contains("database_size"), "{rendered}");
    }

    fn component(
        track: u32,
        filename: &str,
        crc32: &str,
    ) -> super::super::identify_command::IdentifyComponent {
        super::super::identify_command::IdentifyComponent {
            role: rom_weaver_core::ComponentRole::DataTrack,
            ordinal: track - 1,
            size: 2352,
            hash_scope: Some("track_file".to_string()),
            filename: Some(filename.to_string()),
            crc32: Some(crc32.to_string()),
            md5: None,
            sha1: None,
            sha256: None,
            track: Some(track),
        }
    }

    #[test]
    fn member_component_matches_by_file_name_then_by_track_number() {
        let components = vec![
            component(1, "Game (USA) (Track 1).bin", "11111111"),
            component(2, "Game (USA) (Track 2).bin", "22222222"),
        ];
        let by_name = member_component(&components, "discs\\game (usa) (track 2).bin");
        assert_eq!(by_name.and_then(|c| c.crc32.as_deref()), Some("22222222"));
        let by_track = member_component(&components, "track02.bin");
        assert_eq!(by_track.and_then(|c| c.crc32.as_deref()), Some("22222222"));
        assert!(member_component(&components, "track03.bin").is_none());
        assert!(member_component(&components, "disc.cue").is_none());
    }

    #[test]
    fn member_track_number_reads_common_spellings() {
        assert_eq!(member_track_number("track01.bin"), Some(1));
        assert_eq!(member_track_number("Game (Track 12).bin"), Some(12));
        assert_eq!(member_track_number("Track_3.raw"), Some(3));
        assert_eq!(member_track_number("data.bin"), None);
        assert_eq!(member_track_number("soundtrack.bin"), None);
    }

    /// The webapp's `memberTrackNumber` and `memberComponent` run the same
    /// cases, so both sides fill the same member lanes.
    #[test]
    fn member_lanes_match_the_shared_cases() {
        let cases: serde_json::Value =
            serde_json::from_str(include_str!("../tests/fixtures/weave-member-lanes.json"))
                .expect("weave member lane cases");
        let as_u32 = |value: &serde_json::Value| {
            value
                .as_u64()
                .map(|number| u32::try_from(number).expect("u32"))
        };
        for case in cases["trackNumbers"]
            .as_array()
            .expect("track number cases")
        {
            let name = case["name"].as_str().expect("name");
            assert_eq!(
                member_track_number(member_file_name(name)),
                as_u32(&case["track"]),
                "{name}"
            );
        }
        let components: Vec<_> = cases["components"]
            .as_array()
            .expect("components")
            .iter()
            .map(|entry| {
                let mut component =
                    component(as_u32(&entry["track"]).expect("track"), "", "00000000");
                component.filename = entry["filename"].as_str().map(str::to_owned);
                component
            })
            .collect();
        for case in cases["memberMatches"]
            .as_array()
            .expect("member match cases")
        {
            let member = case["member"].as_str().expect("member");
            let found = member_component(&components, member).map(|found| {
                components
                    .iter()
                    .position(|listed| std::ptr::eq(listed, found))
                    .expect("a listed component")
            });
            let expected = case["component"]
                .as_u64()
                .map(|index| usize::try_from(index).expect("index"));
            assert_eq!(found, expected, "{member}");
        }
    }

    #[test]
    fn component_plan_state_keeps_only_weave_algorithms() {
        let mut component = component(1, "a.bin", "11111111");
        component.sha256 = Some("ff".to_string());
        let state = component_plan_state(&component).expect("state");
        assert_eq!(state.checksums.keys().collect::<Vec<_>>(), vec!["crc32"]);
        assert_eq!(state.size, Some(2352));
        component.crc32 = None;
        assert!(component_plan_state(&component).is_none());
    }

    #[test]
    fn a_chain_mismatch_needs_two_declared_states_that_differ() {
        let weave: RomWeaverWeave = serde_json::from_value(serde_json::json!({
            "version": 2,
            "patches": [
                { "path": "a.ips", "outputChecks": { "checksums": { "crc32": "11111111" } } },
                { "path": "b.ips", "inputChecks": { "checksums": { "crc32": "11111111" } } },
                { "path": "c.ips", "inputChecks": { "checksums": { "crc32": "22222222" } } },
                { "path": "d.ips" },
            ],
        }))
        .expect("weave");
        let mismatch = |previous: usize, index: usize| {
            weave_chain_mismatch(&weave, &[previous, index], 1, &weave.patches[index])
                .expect("checks resolve")
        };
        assert!(!mismatch(0, 1), "the declared states agree");
        assert!(mismatch(0, 2), "the declared states differ");
        assert!(!mismatch(0, 3), "the second patch declares no input");
        assert!(!mismatch(3, 2), "the first patch declares no output");
    }

    #[test]
    fn expected_rom_fields_stay_silent_when_nothing_matches() {
        let temp = TempDir::new().expect("temp dir");
        let databases = IdentifyDatabaseSet::load(&[test_pack(temp.path())], None)
            .expect("load")
            .expect("packs");
        let checks = WeaveChecks {
            checksums: BTreeMap::from([("crc32".to_string(), "deadbeef".to_string())]),
            size: Some(5),
        };
        let mut coded = ValidationCodeError::new("bundle.rom.missing");

        push_expected_state_fields(&checks, &databases, &mut coded);

        assert!(!fields(&coded).contains("expected_title"));
    }
}
