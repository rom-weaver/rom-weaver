//! `convert`: read one ROM, disc image, or archive and write it in another format.
//!
//! A container input is unpacked to its one payload in the run's private temp directory. The
//! payload is then packed again ([`ConvertTarget::Container`]) or written uncompressed
//! ([`ConvertTarget::Raw`]). An archive converted to an archive keeps every member instead.

use rom_weaver_checksum::platform_detection::platform;
use rom_weaver_containers::chd::ChdContainerHandler;
use rom_weaver_containers::{
    cue_is_pbp_compatible, ensure_split_wbfs_inputs_complete, supported_create_formats_text,
    three_ds_image_extension, z3ds_subtype_metadata,
};
use rom_weaver_core::{
    N64ByteOrder, copy_cancelable, enumerate_disc_sheet_file_names, paths_refer_to_same_file,
};

use super::compress_trim_batch::{
    CompressPlan, ensure_compress_preserves_inputs, ensure_output_is_not_a_sheet_file,
    ensure_output_is_not_parent, is_xdvdfs_image, source_track_is_output,
};
use super::compression_planning::is_gamecube_or_wii;
use super::convert_iso::{IsoTrack, iso_track, write_iso};
use super::extract_command::{missing_dirs_to_create, remove_created_empty_dirs};
use super::playlist::{disc_files, refuse_reference_outside_folder};
use super::selection_resolution::SelectionExtract;
use super::source_resolution::ConvertPayloadOptions;
use super::weave_load::is_stream_codec_format_name;
use super::*;

pub(super) const COMMAND: &str = "convert";

/// What the output extension or `--format` asks for.
#[derive(Clone, Debug, PartialEq, Eq)]
enum ConvertTarget {
    /// A container `compress` can create, by its canonical name.
    Container(&'static str),
    /// A rebuilt Xbox image without its padding.
    Xiso,
    /// An uncompressed file with this lowercase extension.
    Raw(String),
}

impl ConvertTarget {
    fn is_archive(&self) -> bool {
        matches!(self, Self::Container("zip" | "7z"))
    }

    fn name(&self) -> &str {
        match self {
            Self::Container(name) => name,
            Self::Xiso => "xiso",
            Self::Raw(extension) => extension,
        }
    }
}

/// How an uncompressed output is written from its payload.
#[derive(Clone, Debug, PartialEq, Eq)]
enum RawStep {
    /// The payload already has the right bytes.
    Copy,
    /// A disc sheet, copied with its tracks renamed after the output.
    Sheet(PathBuf),
    /// The user data of the only track.
    Iso(IsoTrack),
    /// A `.cue` that names a copy of an `.iso` as its one track.
    CueForIso,
    /// An XDVDFS filesystem rebuilt without padding.
    Xiso,
    /// A Nintendo 64 ROM in another byte order.
    N64 {
        from: N64ByteOrder,
        to: N64ByteOrder,
    },
    /// A Nintendo 3DS CIA package rebuilt as a cartridge image.
    Cci,
}

/// The ROM or disc image being converted.
#[derive(Clone, Debug)]
struct Payload {
    path: PathBuf,
    /// Unpacked by this run, so its file may be moved instead of copied.
    unpacked: bool,
}

/// What `--dry-run` reports.
pub(super) struct ConvertPlan {
    pub(super) format: String,
    pub(super) writes: Vec<PathBuf>,
    pub(super) notes: Vec<String>,
    pub(super) warnings: Vec<String>,
}

/// The resolved request shared by the stages of [`CliApp::run_convert`].
struct ConvertRun<'a> {
    args: &'a ConvertCommand,
    target: ConvertTarget,
    /// The `--format` and output extension mismatch, for an uncompressed output.
    warning: Option<String>,
    /// The `--select` patterns, plus the files a selected disc sheet needs.
    select: Vec<String>,
    /// Says which files `select` gained.
    select_note: Option<String>,
    context: &'a OperationContext,
}

impl ConvertRun<'_> {
    fn payload_options(&self) -> ConvertPayloadOptions<'_> {
        ConvertPayloadOptions {
            select: &self.select,
            no_ignore: self.args.no_ignore,
            split_bin: self.args.split_bin,
            one_layer: false,
            parent: self.args.parent.as_deref(),
        }
    }
}

fn extension_of(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_str()?.to_ascii_lowercase();
    if name.ends_with(".xiso.iso") {
        return Some("xiso".to_string());
    }
    Path::new(&name)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_string)
}

fn n64_order_of_extension(extension: &str) -> Option<N64ByteOrder> {
    match extension {
        "z64" => Some(N64ByteOrder::BigEndian),
        "v64" => Some(N64ByteOrder::ByteSwapped),
        "n64" => Some(N64ByteOrder::LittleEndian),
        _ => None,
    }
}

/// The payload type a specific Z3DS output extension (`.zcci`, `.zcxi`, ...) promises.
fn z3ds_payload_of_extension(output: &Path) -> Option<&'static str> {
    let extension = extension_of(output)?;
    z3ds_subtype_metadata()
        .iter()
        .find(|subtype| {
            subtype.underlying_magic.is_some() && subtype.compressed_extension == extension
        })
        .map(|subtype| subtype.underlying_extension)
}

/// The `.cci` (and the like) that `--format` and the output name promise inside a Z3DS file.
fn promised_z3ds_payloads(args: &ConvertCommand) -> impl Iterator<Item = &'static str> {
    let requested = args.format.as_deref().and_then(z3ds_payload_of_format);
    requested
        .into_iter()
        .chain(z3ds_payload_of_extension(&args.output))
}

/// Like [`z3ds_payload_of_extension`], for `--format zcci` and the like.
fn z3ds_payload_of_format(format: &str) -> Option<&'static str> {
    let extension = format.trim().trim_start_matches('.');
    z3ds_payload_of_extension(Path::new(&format!("output.{extension}")))
}

fn is_wii_disc(path: &Path) -> bool {
    let identity = rom_weaver_checksum::rom_identity::detect_rom_identity_for_path(path);
    identity.platform == Some(platform::WII)
}

fn is_nod_disc_container(handler: &dyn ContainerHandler) -> bool {
    matches!(
        handler.descriptor().name,
        "rvz" | "wia" | "gcz" | "wbfs" | "gc-ciso" | "tgc" | "nfs"
    )
}

pub(super) fn validation(message: impl Into<String>) -> RomWeaverError {
    RomWeaverError::Validation(message.into())
}

impl CliApp {
    pub(super) fn run_convert(&self, args: ConvertCommand) -> AppRunOutcome {
        trace!(
            source = %args.input.display(),
            output = %args.output.display(),
            format = ?args.format,
            selections = args.select.len(),
            codec = ?args.codec,
            level = ?args.level,
            split_bin = args.split_bin,
            force = args.force,
            threads = %args.threading.threads,
            original = ?args.original,
            "starting convert command"
        );
        if let Some(original) = &args.original {
            return self.run_convert_patch(&args, original);
        }
        let context = self.context(args.threading.threads);
        let run = match self.prepare_convert(&args, &context) {
            Ok(run) => run,
            Err(report) => return self.finish(COMMAND, *report),
        };
        let format = Some(run.target.name().to_string());
        let created_dirs = args
            .output
            .parent()
            .map(missing_dirs_to_create)
            .unwrap_or_default();
        if let Some(report) = self.require_writable_output_parent(
            COMMAND,
            OperationFamily::Container,
            format.clone(),
            &args.output,
            context.single_thread_execution(),
        ) {
            return self.finish(COMMAND, report);
        }
        let report = ensure_output_available(&args.output, args.force)
            .and_then(|()| self.convert_input(&run))
            .map(|mut report| {
                if let Some(note) = &run.select_note
                    && report.status == OperationStatus::Succeeded
                {
                    report.label = format!("{}; {note}", report.label);
                }
                report
            })
            .unwrap_or_else(|error| {
                debug!(source = %args.input.display(), target = run.target.name(), %error, "convert failed");
                OperationReport::failed_with_error(
                    OperationFamily::Container,
                    format,
                    COMMAND,
                    error,
                    context.single_thread_execution(),
                )
            });
        if report.status != OperationStatus::Succeeded {
            remove_created_empty_dirs(&created_dirs);
        }
        self.finish(COMMAND, report)
    }

    /// The `--dry-run` answer: every check that does not need the input unpacked.
    pub(super) fn plan_convert(
        &self,
        args: &ConvertCommand,
    ) -> std::result::Result<ConvertPlan, Box<OperationReport>> {
        if let Some(original) = &args.original {
            return self.plan_convert_patch(args, original);
        }
        let context = self.context(args.threading.threads);
        let run = self.prepare_convert(args, &context)?;
        self.plan_convert_run(&run).map_err(|error| {
            debug!(source = %args.input.display(), target = run.target.name(), %error, "convert dry run rejected the request");
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Container,
                Some(run.target.name().to_string()),
                COMMAND,
                error,
                context.single_thread_execution(),
            ))
        })
    }

    fn plan_convert_run(&self, run: &ConvertRun<'_>) -> Result<ConvertPlan> {
        let args = run.args;
        let mut plan = ConvertPlan {
            format: run.target.name().to_string(),
            writes: vec![args.output.clone()],
            notes: vec!["destination write access is not validated during dry run".to_string()],
            warnings: run.warning.clone().into_iter().collect(),
        };
        plan.notes.extend(run.select_note.clone());
        let compress = match &run.target {
            ConvertTarget::Container(_) => {
                let compress = self.plan_convert_container(run)?;
                plan.warnings.extend(compress.format_warning.clone());
                Some(compress)
            }
            _ => None,
        };
        if let Some(compress) = &compress {
            ensure_compress_preserves_inputs(
                std::slice::from_ref(&args.input),
                &args.output,
                &compress.resolved_format,
            )?;
        }
        let Some(handler) = self.convertible_container(&args.input, run.context)? else {
            self.plan_convert_unpacked(&mut plan, run, compress.as_ref())?;
            self.plan_split_wbfs_writes(&mut plan, run, compress.as_ref())?;
            return Ok(plan);
        };
        let decodes_directly = compress
            .as_ref()
            .is_some_and(|compress| self.reads_input_directly(compress, &args.input, run));
        if decodes_directly {
            self.plan_split_wbfs_writes(&mut plan, run, compress.as_ref())?;
        } else {
            self.plan_convert_indirect(&mut plan, run, compress.as_ref(), handler.as_ref())?;
        }
        Ok(plan)
    }

    /// Dry run for an input that is the payload itself, with no container.
    fn plan_convert_unpacked(
        &self,
        plan: &mut ConvertPlan,
        run: &ConvertRun<'_>,
        compress: Option<&CompressPlan>,
    ) -> Result<()> {
        let args = run.args;
        Self::refuse_select_without_archive(args)?;
        let payload = Payload {
            path: args.input.clone(),
            unpacked: false,
        };
        match compress {
            Some(compress) if run.target.is_archive() => {
                let (inputs, _) = Self::archive_inputs(&payload.path)?;
                ensure_compress_preserves_inputs(&inputs, &args.output, &compress.resolved_format)?;
            }
            Some(compress) => {
                if Self::needs_cci(&payload.path, args)? {
                    self.validate_cia(&payload.path, run.context)?;
                } else if Self::track_for_block_image(compress, &payload.path)?.is_none() {
                    Self::check_z3ds_output_type(&payload.path, args)?;
                    self.validate_convert_create(compress, &payload.path, run)?;
                }
            }
            None => {
                self.plan_unpacked_raw(plan, &payload, run)?;
            }
        }
        Ok(())
    }

    fn plan_unpacked_raw(
        &self,
        plan: &mut ConvertPlan,
        payload: &Payload,
        run: &ConvertRun<'_>,
    ) -> Result<()> {
        let args = run.args;
        let step = self.plan_raw_step(payload, run)?;
        if step == RawStep::Cci {
            self.validate_cia(&payload.path, run.context)?;
        }
        let tracks: Vec<(PathBuf, PathBuf)> = match &step {
            RawStep::Sheet(sheet) => disc_files(sheet, Some(&Self::output_stem(&args.output)?))?
                .companions
                .into_iter()
                .map(|(source, name)| (source, args.output.with_file_name(name)))
                .collect(),
            RawStep::CueForIso => {
                vec![(payload.path.clone(), args.output.with_extension("bin"))]
            }
            _ => Vec::new(),
        };
        Self::refuse_disc_set_clashes(&tracks, &args.output)?;
        for (_, track) in tracks {
            check_output_available(&track, args.force)?;
            plan.writes.push(track);
        }
        Ok(())
    }

    fn plan_convert_indirect(
        &self,
        plan: &mut ConvertPlan,
        run: &ConvertRun<'_>,
        compress: Option<&CompressPlan>,
        handler: &dyn ContainerHandler,
    ) -> Result<()> {
        if let Some(compress) = compress
            && self.targets_nod_container(compress)
            && is_nod_disc_container(handler)
        {
            self.validate_convert_create(compress, &run.args.input, run)?;
        }
        if let Some(compress) = compress
            && compress.resolved_format.eq_ignore_ascii_case("wbfs")
        {
            rom_weaver_containers::wbfs_check_existing_outputs(&run.args.output, run.args.force)?;
        }
        self.check_convert_input(handler, run.args, &run.select, run.context)?;
        self.plan_lone_track_clash(handler, run)?;
        if !run.target.is_archive() {
            plan.notes.push(format!(
                "what `{}` holds is checked only when the conversion runs",
                run.args.input.display()
            ));
        }
        Ok(())
    }

    /// Refuse, from the listing alone, a sheet output whose name its one track would take.
    fn plan_lone_track_clash(
        &self,
        handler: &dyn ContainerHandler,
        run: &ConvertRun<'_>,
    ) -> Result<()> {
        let ConvertTarget::Raw(target) = &run.target else {
            return Ok(());
        };
        if !matches!(target.as_str(), "cue" | "gdi") {
            return Ok(());
        }
        let args = run.args;
        let entries = handler.list_entries(
            &ContainerProbeRequest {
                source: args.input.clone(),
                split_bin: args.split_bin,
                parent: args.parent.clone(),
            },
            run.context,
        )?;
        let mut matcher = SelectionMatcher::new(&run.select);
        let entries: Vec<PathBuf> = entries
            .iter()
            .filter(|entry| matcher.matches(entry))
            .map(PathBuf::from)
            .collect();
        let has_sheet = entries
            .iter()
            .any(|entry| detect_disc_sheet(entry).is_some());
        let tracks: Vec<String> = entries
            .iter()
            .filter_map(|entry| extension_of(entry))
            .filter(|extension| matches!(extension.as_str(), "bin" | "img" | "iso"))
            .collect();
        match tracks.as_slice() {
            // An `.iso` becomes the `.bin` track of a new sheet.
            [extension] if extension == "iso" => {
                Self::refuse_track_over_sheet(&args.output.with_extension("bin"), &args.output)
            }
            [extension] if has_sheet => {
                Self::refuse_track_over_sheet(&args.output.with_extension(extension), &args.output)
            }
            _ => Ok(()),
        }
    }

    /// Lists every split WBFS output part a dry run will write for direct-decoding input.
    fn plan_split_wbfs_writes(
        &self,
        plan: &mut ConvertPlan,
        run: &ConvertRun<'_>,
        compress: Option<&CompressPlan>,
    ) -> Result<()> {
        let Some(compress) = compress else {
            return Ok(());
        };
        if !compress.resolved_format.eq_ignore_ascii_case("wbfs")
            || self
                .validate_convert_create(compress, &run.args.input, run)
                .is_err()
        {
            return Ok(());
        }
        let request = ContainerCreateRequest {
            rvz_block_size: None,
            archive_names: None,
            inputs: vec![run.args.input.clone()],
            output: run.args.output.clone(),
            format: compress.resolved_format.clone(),
            codec: compress.codec.clone(),
            level: compress.level,
            parent: None,
            overwrite: compress.force,
        };
        let estimated = compress
            .handler
            .create_dry_run_size(&request, run.context)?;
        plan.writes = rom_weaver_containers::wbfs_planned_part_paths(
            &run.args.output,
            estimated,
            rom_weaver_containers::wbfs_split_size(),
        );
        Ok(())
    }

    /// Fail a plan whose `--select` patterns match nothing in the input, without unpacking it.
    pub(super) fn check_convert_input(
        &self,
        handler: &dyn ContainerHandler,
        args: &ConvertCommand,
        select: &[String],
        context: &OperationContext,
    ) -> Result<()> {
        // The CHD check also refuses a differential child without --parent, so it always runs.
        if select.is_empty() && handler.descriptor().name != "chd" {
            return Ok(());
        }
        handler.validate_extract(
            &ContainerExtractRequest {
                source: args.input.clone(),
                selections: select.to_vec(),
                kind_filter: ArchiveEntryKindFilter::default(),
                out_dir: context.temp_paths().next_path("convert-plan", None),
                split_bin: false,
                ignore_common_files: false,
                overwrite: true,
                parent: args.parent.clone(),
                containing_archive: None,
            },
            context,
        )
    }

    /// Resolves the target and runs the checks that need nothing written.
    fn prepare_convert<'a>(
        &self,
        args: &'a ConvertCommand,
        context: &'a OperationContext,
    ) -> std::result::Result<ConvertRun<'a>, Box<OperationReport>> {
        let threads = context.single_thread_execution();
        let fail = |format: Option<String>, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Container,
                format,
                "validate",
                error,
                threads.clone(),
            ))
        };
        let (target, warning) = self
            .resolve_convert_target(args)
            .map_err(|error| fail(None, error))?;
        let format = Some(target.name().to_string());
        if !matches!(target, ConvertTarget::Container(_))
            && (!args.codec.is_empty() || args.level.is_some() || args.rvz_block_size.is_some())
        {
            return Err(fail(
                format,
                RomWeaverError::usage(format!(
                    "--codec, --level, and --rvz-block-size apply to a compressed output, and .{} is not compressed",
                    target.name()
                )),
            ));
        }
        if args.split_bin && !(target.is_archive() || target == ConvertTarget::Raw("cue".into())) {
            return Err(fail(
                format,
                RomWeaverError::usage(format!(
                    "--split-bin applies to a .cue, .zip, or .7z output, not .{}",
                    target.name()
                )),
            ));
        }
        if let Some(report) = self.require_readable_file(
            OperationFamily::Container,
            format.clone(),
            &args.input,
            threads.clone(),
        ) {
            return Err(Box::new(report));
        }
        if let Some(parent) = args.parent.as_deref()
            && let Some(report) = self
                .require_readable_file(
                    OperationFamily::Container,
                    format.clone(),
                    parent,
                    threads.clone(),
                )
                .or_else(|| {
                    Self::reject_chd_parent_for_non_chd(
                        COMMAND,
                        self.containers.probe(&args.input).as_deref(),
                        Some(parent),
                        &args.input,
                    )
                })
        {
            return Err(Box::new(report));
        }
        if args.output.exists() && paths_refer_to_same_file(&args.input, &args.output) {
            return Err(fail(
                format,
                validation(format!(
                    "`{}` is both the input and the output; choose a different --output",
                    args.input.display()
                )),
            ));
        }
        ensure_output_is_not_parent(args.parent.as_deref(), &args.output)
            .map_err(|error| fail(format.clone(), error))?;
        ensure_output_is_not_a_sheet_file(&args.input, &args.output)
            .and_then(|()| check_output_available(&args.output, args.force))
            .map_err(|error| fail(format.clone(), error))?;
        let selection = self
            .select_sheet_files(args, context)
            .map_err(|error| fail(format, error))?;
        Ok(ConvertRun {
            args,
            target,
            warning,
            select: selection.patterns,
            select_note: selection.note,
            context,
        })
    }

    fn resolve_convert_target(
        &self,
        args: &ConvertCommand,
    ) -> Result<(ConvertTarget, Option<String>)> {
        let requested = args
            .format
            .as_deref()
            .map(|format| format.trim().trim_start_matches('.').to_ascii_lowercase());
        if requested.as_deref() == Some("") {
            return Err(RomWeaverError::usage("--format cannot be empty"));
        }
        let output_extension = extension_of(&args.output);
        let handler = match &requested {
            // `compress` reads `3ds` as another name for Z3DS. A .3ds file is uncompressed.
            Some(format) if format == "3ds" || format == "cia" => None,
            Some(format) if z3ds_payload_of_format(format).is_some() => {
                self.containers.find_by_name("z3ds")
            }
            Some(format) => self.containers.find_by_name(format),
            None => self.containers.find_by_output_extension(&args.output),
        };
        // XISO stays an uncompressed target here, so `convert` can rebuild one from inside a
        // container.
        if let Some(handler) = handler.filter(|handler| handler.descriptor().name != "xiso") {
            let name = handler.descriptor().name;
            if handler.capabilities().create {
                // `plan_compress` words the mismatch warning for a container.
                return Ok((ConvertTarget::Container(name), None));
            }
            return Err(RomWeaverError::unsupported(format!(
                "rom-weaver can read {name} but not write it; it can write {}, or an uncompressed output such as .iso, .cue, or .cci",
                supported_create_formats_text()
            )));
        }
        let Some(extension) = requested.clone().or_else(|| output_extension.clone()) else {
            return Err(RomWeaverError::usage(
                "output has no file extension; pass --format <name>, such as chd, zip, or iso",
            ));
        };
        let warning = match (&args.format, &output_extension) {
            (Some(format), Some(written)) if *written != extension => Some(format!(
                "output extension `.{written}` does not match --format `{format}`; writing `{extension}`"
            )),
            _ => None,
        };
        let target = if extension == "xiso" {
            ConvertTarget::Xiso
        } else {
            ConvertTarget::Raw(extension)
        };
        Ok((target, warning))
    }

    fn convert_input(&self, run: &ConvertRun<'_>) -> Result<OperationReport> {
        if run.target.is_archive() {
            return self.convert_to_archive(run);
        }
        if let ConvertTarget::Container(_) = run.target {
            return self.convert_to_rom_container(run);
        }
        let payload = self.unpack_convert_input(run)?;
        let step = self.plan_raw_step(&payload, run)?;
        debug!(payload = %payload.path.display(), ?step, "convert: writing uncompressed output");
        let written = self.write_raw_step(&payload, step, run)?;
        let mut report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(run.target.name().to_string()),
            COMMAND,
            format!(
                "converted `{}` to `{}`",
                run.args.input.display(),
                run.args.output.display()
            ),
            Some(100.0),
            run.context.single_thread_execution(),
        );
        if let Some(warning) = &run.warning {
            Self::append_report_warnings(&mut report, [warning.clone()]);
        }
        Ok(Self::attach_emitted_files_details(report, written, None))
    }

    fn unpack_convert_input(&self, run: &ConvertRun<'_>) -> Result<Payload> {
        let resolved =
            self.resolve_convert_payload(&run.args.input, run.payload_options(), run.context)?;
        if resolved.extracted_archives == 0 {
            Self::refuse_select_without_archive(run.args)?;
        }
        if resolved.extracted_archives > 0 {
            Self::refuse_unpacked_sheet_escapes(&resolved.source)?;
        }
        Ok(Payload {
            path: resolved.source,
            unpacked: resolved.extracted_archives > 0,
        })
    }

    /// A sheet out of an archive MUST NOT name files outside the folder it was unpacked to.
    fn refuse_unpacked_sheet_escapes(payload: &Path) -> Result<()> {
        if detect_disc_sheet(payload).is_none() {
            return Ok(());
        }
        for sheet in std::iter::once(payload.to_path_buf()).chain(sibling_gdi_path(payload)) {
            for reference in enumerate_disc_sheet_file_names(&sheet)? {
                refuse_reference_outside_folder(&sheet, &reference)?;
            }
        }
        Ok(())
    }

    pub(super) fn refuse_select_without_archive(args: &ConvertCommand) -> Result<()> {
        if args.select.is_empty() {
            return Ok(());
        }
        Err(super::source_resolution::select_without_archive(
            "--select",
            &args.input,
            false,
        ))
    }

    fn plan_convert_container(&self, run: &ConvertRun<'_>) -> Result<CompressPlan> {
        let args = run.args;
        let requested = args.format.as_deref().map(|format| {
            if z3ds_payload_of_format(format).is_some() {
                "z3ds".to_string()
            } else {
                format.trim().trim_start_matches('.').to_string()
            }
        });
        let mut plan = self
            .plan_compress(
                requested,
                &args.output,
                args.codec.clone(),
                args.level.unwrap_or_default(),
                run.context,
                &run.context.single_thread_execution(),
            )
            .map_err(|report| validation(report.label))?;
        ContainerCreateRequest::validate_rvz_block_size(
            &plan.resolved_format,
            args.rvz_block_size,
        )?;
        if formats_command::codecs_for_format(plan.handler.descriptor().name).is_empty()
            && plan.codec.is_some()
        {
            return Err(validation(format!(
                "{} is not compressed, so it takes no codec or level",
                plan.resolved_format
            )));
        }
        if args.level.is_some()
            && plan.level.is_none()
            && plan.codec.is_none()
            && !Self::takes_level(&plan)
        {
            return Err(RomWeaverError::usage(format!(
                "{} is not compressed, so it takes no --level",
                plan.resolved_format
            )));
        }
        plan.command = COMMAND;
        plan.rvz_block_size = args.rvz_block_size;
        plan.force = args.force;
        Ok(plan)
    }

    fn validate_convert_create(
        &self,
        plan: &CompressPlan,
        input: &Path,
        run: &ConvertRun<'_>,
    ) -> Result<()> {
        // `compress` stores any file as a raw CHD. Nothing plays a cartridge ROM from one, so
        // `convert` asks for that by name.
        if plan.resolved_format.eq_ignore_ascii_case("chd")
            && ChdContainerHandler.infer_create_mode_label(input) == Some("raw")
            && !is_xdvdfs_image(input)
        {
            return Err(validation(format!(
                "`{}` is not a CD, GD-ROM, DVD, or hard disk image, so it has no useful CHD form; pass --format chd-raw to store it as raw data",
                playlist::file_name_of(input)
            )));
        }
        // `compress` packs any file of whole sectors. PSP and PS2 software reads CSO and ZSO, so
        // only a disc of that kind is useful in one.
        if Self::is_iso_block_image_format(&plan.resolved_format)
            && (!matches!(
                ChdContainerHandler.infer_create_mode_label(input),
                Some("cd" | "dvd")
            ) || is_xdvdfs_image(input)
                || is_gamecube_or_wii(input))
        {
            return Err(Self::no_block_image_form(&plan.resolved_format, input));
        }
        plan.handler.validate_create(
            &ContainerCreateRequest {
                inputs: vec![input.to_path_buf()],
                archive_names: None,
                output: run.args.output.clone(),
                format: plan.resolved_format.clone(),
                codec: plan.codec.clone(),
                level: plan.level,
                rvz_block_size: plan.rvz_block_size,
                parent: None,
                overwrite: run.args.force,
            },
            run.context,
        )
    }

    fn targets_nod_container(&self, plan: &CompressPlan) -> bool {
        plan.handler.descriptor().matches_name("rvz")
            || plan.handler.descriptor().matches_name("wbfs")
    }

    /// RVZ and WBFS creation decode containers themselves, so they need no intermediate ISO.
    fn reads_input_directly(
        &self,
        plan: &CompressPlan,
        input: &Path,
        run: &ConvertRun<'_>,
    ) -> bool {
        // Reading the input directly would drop `--select`.
        run.args.select.is_empty()
            && self.targets_nod_container(plan)
            && self
                .validate_convert_create(plan, input, run)
                .inspect_err(|error| {
                    trace!(
                        %error,
                        format = plan.handler.descriptor().name,
                        "convert: input needs unpacking before container create"
                    )
                })
                .is_ok()
    }

    /// The data track a CSO or ZSO takes as an `.iso`. Neither format holds raw CD sectors or a
    /// track list.
    fn track_for_block_image(plan: &CompressPlan, input: &Path) -> Result<Option<IsoTrack>> {
        if !Self::is_iso_block_image_format(plan.handler.descriptor().name) {
            return Ok(None);
        }
        iso_track(input)
    }

    /// CHD, RVZ, WBFS, Z3DS, CSO, and ZSO hold one disc or ROM. PBP holds one to five discs.
    fn convert_to_rom_container(&self, run: &ConvertRun<'_>) -> Result<OperationReport> {
        let plan = self.plan_convert_container(run)?;
        let source = &run.args.input;
        let payload = if self.reads_input_directly(&plan, source, run) {
            Payload {
                path: source.clone(),
                unpacked: false,
            }
        } else {
            if self.targets_nod_container(&plan)
                && let Some(handler) = self.convertible_container(source, run.context)?
                && is_nod_disc_container(handler.as_ref())
            {
                self.validate_convert_create(&plan, source, run)?;
            }
            self.unpack_convert_input(run)?
        };
        let input = if Self::needs_cci(&payload.path, run.args)? {
            self.convert_cia(&payload.path, run.context)?
        } else if let Some(track) = Self::track_for_block_image(&plan, &payload.path)? {
            let dir = run.context.temp_paths().next_path("convert-iso", None);
            fs::create_dir_all(&dir).io_op(IoOp::CreateDir, &dir)?;
            let iso = dir.join("track.iso");
            write_iso(&track, &iso, run.context)?;
            iso
        } else {
            Self::check_z3ds_output_type(&payload.path, run.args)?;
            payload.path
        };
        ensure_split_wbfs_inputs_complete(std::slice::from_ref(&input), &plan.resolved_format)?;
        let guarded_inputs = vec![input.clone(), run.args.input.clone()];
        ensure_compress_preserves_inputs(&guarded_inputs, &run.args.output, &plan.resolved_format)?;
        // Refuse a payload the format cannot hold before anything is written.
        self.validate_convert_create(&plan, &input, run)?;
        Ok(self.compress_create(plan, vec![input], run.args.output.clone(), run.context))
    }

    /// ZIP and 7z hold any files. An archive keeps its members. Anything else is packed as its ROM
    /// or its disc with every track.
    fn convert_to_archive(&self, run: &ConvertRun<'_>) -> Result<OperationReport> {
        let mut plan = self.plan_convert_container(run)?;
        let mut source = run.args.input.clone();
        for _ in 0..MAX_NESTED_EXTRACT_DEPTH {
            let handler = self.convertible_container(&source, run.context)?;
            match handler {
                // A stream such as .gz wraps one file, which may itself be an archive.
                Some(handler) if is_stream_codec_format_name(handler.descriptor().name) => {
                    source = self
                        .resolve_convert_payload(
                            &source,
                            ConvertPayloadOptions {
                                one_layer: true,
                                no_ignore: true,
                                parent: run.args.parent.as_deref(),
                                ..ConvertPayloadOptions::default()
                            },
                            run.context,
                        )?
                        .source;
                }
                Some(handler) if !handler.is_single_payload_codec_container() => {
                    let inputs = self.unpack_archive_members(handler.as_ref(), &source, run)?;
                    return Ok(self.compress_create(
                        plan,
                        inputs,
                        run.args.output.clone(),
                        run.context,
                    ));
                }
                handler => {
                    if handler.is_none() {
                        Self::refuse_select_without_archive(run.args)?;
                    }
                    let payload = self
                        .resolve_convert_payload(&source, run.payload_options(), run.context)?
                        .source;
                    let (inputs, names) = Self::archive_inputs(&payload)?;
                    ensure_compress_preserves_inputs(
                        &inputs,
                        &run.args.output,
                        &plan.resolved_format,
                    )?;
                    plan.archive_names = Some(names);
                    return Ok(self.compress_create(
                        plan,
                        inputs,
                        run.args.output.clone(),
                        run.context,
                    ));
                }
            }
        }
        Err(validation(format!(
            "`{}` is wrapped in more than {MAX_NESTED_EXTRACT_DEPTH} layers",
            run.args.input.display()
        )))
    }

    /// The files to archive for one ROM or disc, and their names in the archive.
    fn archive_inputs(payload: &Path) -> Result<(Vec<PathBuf>, Vec<String>)> {
        let name = playlist::file_name_of(payload);
        let companions = disc_files(payload, None)?.companions;
        Ok(std::iter::once((payload.to_path_buf(), name))
            .chain(companions)
            .unzip())
    }

    /// Unpack every member, or the `--select`ed ones, without opening archives inside them.
    fn unpack_archive_members(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        run: &ConvertRun<'_>,
    ) -> Result<Vec<PathBuf>> {
        let out_dir = run.context.temp_paths().next_path("convert-members", None);
        fs::create_dir_all(&out_dir).io_op(IoOp::CreateDir, &out_dir)?;
        self.extract_with_selection_fallback(
            handler,
            source,
            SelectionExtract {
                out_dir: &out_dir,
                selections: &run.select,
                kind_filter: ArchiveEntryKindFilter::default(),
                split_bin: false,
                ignore_common_files: false,
                overwrite: true,
                source_label: "convert input",
                allow_multi_select: true,
                parent: None,
            },
            run.context,
        )?;
        let mut inputs = fs::read_dir(&out_dir)?
            .map(|entry| entry.map(|entry| entry.path()))
            .collect::<std::io::Result<Vec<_>>>()?;
        inputs.sort();
        if inputs.is_empty() {
            return Err(validation(format!(
                "`{}` holds no files to convert",
                source.display()
            )));
        }
        Ok(inputs)
    }

    /// Whether a CIA must become a CCI first because the output promises a cartridge image.
    fn needs_cci(payload: &Path, args: &ConvertCommand) -> Result<bool> {
        Ok(promised_z3ds_payloads(args).any(|wanted| wanted == "cci")
            && three_ds_image_extension(payload)? == Some("cia"))
    }

    /// Refuse a `.zcxi` (and the like) that would hold another kind of Nintendo 3DS image.
    fn check_z3ds_output_type(payload: &Path, args: &ConvertCommand) -> Result<()> {
        for wanted in promised_z3ds_payloads(args) {
            if let Some(actual) = three_ds_image_extension(payload)?
                && actual != wanted
            {
                return Err(validation(format!(
                    "`{}` is a .{actual} image, which a .z{wanted} file cannot hold; use .z{actual} or .z3ds",
                    playlist::file_name_of(payload)
                )));
            }
        }
        Ok(())
    }

    fn cia_extract_request(&self, cia: &Path, out_dir: PathBuf) -> ContainerExtractRequest {
        ContainerExtractRequest {
            source: cia.to_path_buf(),
            selections: Vec::new(),
            kind_filter: ArchiveEntryKindFilter::default(),
            out_dir,
            split_bin: false,
            ignore_common_files: false,
            overwrite: true,
            parent: None,
            containing_archive: None,
        }
    }

    fn cia_handler(&self) -> Result<Arc<dyn ContainerHandler>> {
        self.containers
            .find_by_name("cia")
            .ok_or_else(|| validation("CIA conversion is not available in this build"))
    }

    fn validate_cia(&self, cia: &Path, context: &OperationContext) -> Result<()> {
        let out_dir = context.temp_paths().next_path("convert-plan", None);
        self.cia_handler()?
            .validate_extract(&self.cia_extract_request(cia, out_dir), context)
    }

    /// Rebuild a CIA as a CCI in the run's temp directory.
    fn convert_cia(&self, cia: &Path, context: &OperationContext) -> Result<PathBuf> {
        let out_dir = context.temp_paths().next_path("convert-cci", None);
        let report = self.extract_container(
            self.cia_handler()?.as_ref(),
            &self.cia_extract_request(cia, out_dir),
            context,
        )?;
        Self::emitted_file_detail_paths(report.details.as_ref())
            .into_iter()
            .next()
            .ok_or_else(|| validation(format!("`{}` produced no .cci", cia.display())))
    }

    /// Decide how `payload` becomes the uncompressed target, or why it cannot.
    fn plan_raw_step(&self, payload: &Payload, run: &ConvertRun<'_>) -> Result<RawStep> {
        let path = &payload.path;
        let own = extension_of(path);
        let own = own.as_deref();
        let ConvertTarget::Raw(target) = &run.target else {
            return if is_xdvdfs_image(path) {
                Ok(RawStep::Xiso)
            } else {
                Err(self.refuse_conversion(payload, run.target.name()))
            };
        };
        let target = target.as_str();
        // An N64 dump's extension often names the wrong byte order, so go by its content.
        if let Some(to) = n64_order_of_extension(target)
            && let Some(from) = Self::detect_n64_byte_order_path(path)?
        {
            if from != to {
                return Ok(RawStep::N64 { from, to });
            }
            return Self::copy_step(payload, target, own == Some(target));
        }
        if let Some(sheet) = detect_disc_sheet(path)
            && let Some(step) = Self::plan_sheet_step(payload, sheet, target)?
        {
            return Ok(step);
        }
        if let Some(step) = self.plan_image_step(payload, target)? {
            return Ok(step);
        }
        match own {
            Some(own) if own == target => Self::copy_step(payload, target, true),
            // A stream such as `game.gz` can hold a name with no extension.
            None if payload.unpacked => Ok(RawStep::Copy),
            _ => Err(self.refuse_conversion(payload, target)),
        }
    }

    /// A conversion chosen by the input and target extensions. `None` when neither picks one.
    fn plan_image_step(&self, payload: &Payload, target: &str) -> Result<Option<RawStep>> {
        let path = &payload.path;
        let own = extension_of(path);
        let step = match (own.as_deref(), target) {
            (Some("cue" | "gdi" | "bin" | "img"), "iso") => iso_track(path)?.map(RawStep::Iso),
            (Some("iso"), "cue") if Self::is_cd_iso(path)? => Some(RawStep::CueForIso),
            (Some("xiso"), "iso") if is_xdvdfs_image(path) => Some(RawStep::Xiso),
            (Some("iso"), "gcm") | (Some("gcm"), "iso") if is_gamecube_or_wii(path) => {
                Some(RawStep::Copy)
            }
            (_, "cci" | "3ds" | "cxi" | "app" | "cia" | "3dsx") => {
                return self.plan_three_ds_step(payload, target);
            }
            _ => None,
        };
        Ok(step)
    }

    /// A `.cue` or `.gdi` output of a disc sheet. `None` leaves the other targets to the caller.
    fn plan_sheet_step(
        payload: &Payload,
        sheet: DiscSheetKind,
        target: &str,
    ) -> Result<Option<RawStep>> {
        let path = &payload.path;
        match (sheet, target) {
            (DiscSheetKind::Cue, "cue") | (DiscSheetKind::Gdi, "gdi") => {
                if payload.unpacked {
                    Ok(Some(RawStep::Sheet(path.clone())))
                } else {
                    Err(Self::same_format(path, target))
                }
            }
            (DiscSheetKind::Cue, "gdi") | (DiscSheetKind::Gdi, "cue") => {
                let other = path.with_extension(target);
                Ok(other.is_file().then_some(RawStep::Sheet(other)))
            }
            _ => Ok(None),
        }
    }

    /// An uncompressed Nintendo 3DS output. `None` when the payload is not a 3DS image.
    fn plan_three_ds_step(&self, payload: &Payload, target: &str) -> Result<Option<RawStep>> {
        let wanted = match target {
            "3ds" => "cci",
            "app" => "cxi",
            other => other,
        };
        let own = extension_of(&payload.path);
        match three_ds_image_extension(&payload.path)? {
            Some("cia") if wanted == "cci" => Ok(Some(RawStep::Cci)),
            Some(actual) if actual == wanted => {
                Self::copy_step(payload, target, own.as_deref() == Some(target)).map(Some)
            }
            Some(_) => Err(self.refuse_conversion(payload, target)),
            None => Ok(None),
        }
    }

    /// Whether an `.iso` can be the MODE1/2048 track of a CD. `compress` stores the same files as
    /// a CD-format CHD, whose extraction writes the same `.cue`.
    fn is_cd_iso(path: &Path) -> Result<bool> {
        Ok(Self::chd_create_mode_for_path(path) == Some("cd")
            && fs::metadata(path)?.len().is_multiple_of(2048)
            && !is_xdvdfs_image(path)
            && !is_gamecube_or_wii(path))
    }

    /// Copying is a conversion only when the bytes came out of a container or get a new name
    /// for the same content.
    fn copy_step(payload: &Payload, target: &str, same_extension: bool) -> Result<RawStep> {
        if same_extension && !payload.unpacked {
            return Err(Self::same_format(&payload.path, target));
        }
        Ok(RawStep::Copy)
    }

    pub(super) fn same_format(path: &Path, target: &str) -> RomWeaverError {
        validation(format!(
            "`{}` is already a .{target} file, so there is nothing to convert",
            path.display()
        ))
    }

    fn refuse_conversion(&self, payload: &Payload, target: &str) -> RomWeaverError {
        let path = &payload.path;
        let name = playlist::file_name_of(path);
        if self.is_patch_payload(path) {
            return validation(format!(
                "`{name}` is a patch, and changing its format needs the ROM it was made for: pass that ROM with --original"
            ));
        }
        validation(format!(
            "`{name}` cannot be converted to .{target}; it can be written as {}",
            Self::possible_outputs(payload)
                .iter()
                .map(|output| format!(".{output}"))
                .collect::<Vec<_>>()
                .join(", ")
        ))
    }

    fn add_three_ds_outputs(kind: &str, outputs: &mut Vec<String>) {
        let names: &[&str] = match kind {
            "cia" => &["cia", "cci", "3ds", "zcia", "zcci"],
            "cci" => &["cci", "3ds", "zcci"],
            "cxi" => &["cxi", "app", "zcxi"],
            _ => &["3dsx", "z3dsx"],
        };
        outputs.extend(names.iter().map(|name| (*name).to_string()));
    }

    fn add_disc_outputs(path: &Path, own: Option<&str>, outputs: &mut Vec<String>) {
        let one_data_track = matches!(iso_track(path), Ok(Some(_)));
        if one_data_track {
            outputs.push("iso".to_string());
        }
        if is_gamecube_or_wii(path) {
            let wbfs = is_wii_disc(path).then_some("wbfs");
            outputs.extend(
                ["iso", "gcm", "rvz"]
                    .into_iter()
                    .chain(wbfs)
                    .map(String::from),
            );
        } else {
            Self::add_cd_dvd_outputs(path, one_data_track || own == Some("iso"), outputs);
        }
        if own == Some("iso") && Self::is_cd_iso(path).unwrap_or(false) {
            outputs.push("cue".to_string());
        }
    }

    fn add_cd_dvd_outputs(path: &Path, has_one_data_track: bool, outputs: &mut Vec<String>) {
        outputs.push("chd".to_string());
        if has_one_data_track {
            outputs.extend(["cso", "zso"].map(String::from));
        }
        if cue_is_pbp_compatible(path) {
            outputs.push("pbp".to_string());
        }
    }

    /// Every output `convert` can write from `payload`, for a refusal.
    fn possible_outputs(payload: &Payload) -> Vec<String> {
        let path = &payload.path;
        let own = extension_of(path);
        let mut outputs: Vec<String> = Vec::new();
        let n64 = matches!(Self::detect_n64_byte_order_path(path), Ok(Some(_)));
        let three_ds = three_ds_image_extension(path).ok().flatten();
        if n64 {
            outputs.extend(["z64", "v64", "n64"].map(String::from));
        } else if is_xdvdfs_image(path) {
            outputs.extend(["iso", "xiso"].map(String::from));
        } else if let Some(kind) = three_ds {
            Self::add_three_ds_outputs(kind, &mut outputs);
        } else if detect_disc_sheet(path).is_some() || own.as_deref() == Some("iso") {
            Self::add_disc_outputs(path, own.as_deref(), &mut outputs);
        }
        if let Some(own) = own {
            if payload.unpacked {
                outputs.push(own);
            } else {
                outputs.retain(|output| *output != own);
            }
        }
        outputs.extend(["zip".to_string(), "7z".to_string()]);
        let mut seen = HashSet::new();
        outputs.retain(|output| seen.insert(output.clone()));
        outputs
    }

    fn output_stem(output: &Path) -> Result<String> {
        output
            .file_stem()
            .and_then(|stem| stem.to_str())
            .map(str::to_string)
            .ok_or_else(|| validation("a disc sheet's output name must be valid UTF-8"))
    }

    /// Write the uncompressed output and return every file written, the output first.
    fn write_raw_step(
        &self,
        payload: &Payload,
        step: RawStep,
        run: &ConvertRun<'_>,
    ) -> Result<Vec<PathBuf>> {
        let output = &run.args.output;
        let path = &payload.path;
        match step {
            RawStep::Copy => Self::write_converted(output, |staged| {
                Self::place_file(path, staged, payload.unpacked, run.context)
            })?,
            RawStep::Iso(track) => {
                Self::write_converted(output, |staged| write_iso(&track, staged, run.context))?;
            }
            RawStep::Xiso => {
                Self::write_converted(output, |staged| Self::create_trimmed_xiso(path, staged))?;
            }
            RawStep::N64 { from, to } => Self::write_converted(output, |staged| {
                Self::rewrite_n64_byte_order(path, staged, from, to)
            })?,
            RawStep::Cci => {
                let cci = self.convert_cia(path, run.context)?;
                Self::write_converted(output, |staged| {
                    Self::place_file(&cci, staged, true, run.context)
                })?;
            }
            RawStep::Sheet(sheet) => return Self::write_sheet(&sheet, payload.unpacked, run),
            RawStep::CueForIso => {
                let bin = output.with_extension("bin");
                let text = format!(
                    "FILE \"{}\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n",
                    playlist::file_name_of(&bin)
                );
                return Self::write_disc_set(
                    &text,
                    vec![(path.clone(), bin)],
                    payload.unpacked,
                    run,
                );
            }
        }
        Ok(vec![output.clone()])
    }

    fn write_sheet(sheet: &Path, unpacked: bool, run: &ConvertRun<'_>) -> Result<Vec<PathBuf>> {
        let output = &run.args.output;
        let files = disc_files(sheet, Some(&Self::output_stem(output)?))?;
        let text = files
            .sheet
            .ok_or_else(|| validation(format!("`{}` is not a disc sheet", sheet.display())))?;
        let tracks: Vec<(PathBuf, PathBuf)> = files
            .companions
            .into_iter()
            .map(|(source, name)| (source, output.with_file_name(name)))
            .collect();
        Self::write_disc_set(&text, tracks, unpacked, run)
    }

    /// Refuse a sheet output whose name a track of the same disc takes. The names are compared
    /// without case because many file systems ignore it.
    fn refuse_track_over_sheet(track: &Path, sheet: &Path) -> Result<()> {
        let same_name = track.file_name().is_some_and(|name| {
            sheet
                .file_name()
                .is_some_and(|sheet| name.eq_ignore_ascii_case(sheet))
        });
        if !same_name && !(track.exists() && paths_refer_to_same_file(track, sheet)) {
            return Ok(());
        }
        Err(validation(format!(
            "`{}` would hold both the disc sheet and a track; give --output the sheet's own extension, such as .cue or .gdi",
            sheet.display()
        )))
    }

    /// Refuse a disc set where a written file (a track or the sheet) is also a source track, or
    /// where a track takes the sheet's name.
    fn refuse_disc_set_clashes(tracks: &[(PathBuf, PathBuf)], sheet: &Path) -> Result<()> {
        for (_, track) in tracks {
            Self::refuse_track_over_sheet(track, sheet)?;
        }
        let written = tracks
            .iter()
            .map(|(_, track)| track.as_path())
            .chain([sheet])
            .filter(|path| path.exists());
        for path in written {
            if tracks
                .iter()
                .any(|(source, _)| paths_refer_to_same_file(source, path))
            {
                return Err(source_track_is_output(path));
            }
        }
        Ok(())
    }

    /// Write `tracks` (source, destination) and then the sheet that names them.
    fn write_disc_set(
        text: &str,
        tracks: Vec<(PathBuf, PathBuf)>,
        unpacked: bool,
        run: &ConvertRun<'_>,
    ) -> Result<Vec<PathBuf>> {
        let output = &run.args.output;
        Self::refuse_disc_set_clashes(&tracks, output)?;
        for (_, track) in &tracks {
            ensure_output_is_not_parent(run.args.parent.as_deref(), track)?;
            ensure_output_available(track, run.args.force)?;
        }
        let mut written = Vec::with_capacity(tracks.len() + 1);
        let mut staged_set = Vec::with_capacity(tracks.len() + 1);
        let mut stage = |target: &PathBuf, write: &dyn Fn(&Path) -> Result<()>| -> Result<()> {
            if !target.exists() {
                written.push(target.clone());
            }
            let staged = StagedOutput::new(target)?;
            write(staged.path())?;
            staged_set.push(staged);
            Ok(())
        };
        let result = tracks
            .iter()
            .try_for_each(|(source, track)| {
                stage(track, &|staged| {
                    Self::place_file(source, staged, unpacked, run.context)
                })
            })
            .and_then(|()| {
                stage(output, &|staged| {
                    fs::write(staged, text).io_op(IoOp::Write, staged)
                })
            })
            .and_then(|()| StagedOutput::commit_all(staged_set));
        if let Err(error) = result {
            // A set without its sheet is no use, so take back the tracks this run created.
            Self::cleanup_temp_paths(&written);
            return Err(error);
        }
        Ok(std::iter::once(output.clone())
            .chain(tracks.into_iter().map(|(_, track)| track))
            .collect())
    }

    /// Run `write` against a path that replaces `output` only once it succeeds. A failed write
    /// to a new output leaves no partial file.
    fn write_converted(output: &Path, write: impl FnOnce(&Path) -> Result<()>) -> Result<()> {
        let existed = output.exists();
        let staged = StagedOutput::new(output)?;
        let result = write(staged.path());
        if result.is_err() {
            if !existed {
                let _ = fs::remove_file(output);
            }
            return result;
        }
        staged.commit()
    }

    /// Put `source` at `destination`, moving a file this run unpacked when the filesystem allows.
    fn place_file(
        source: &Path,
        destination: &Path,
        movable: bool,
        context: &OperationContext,
    ) -> Result<()> {
        if movable && !destination.exists() && fs::rename(source, destination).is_ok() {
            trace!(source = %source.display(), destination = %destination.display(), "convert: moved unpacked file");
            return Ok(());
        }
        let mut reader = File::open(source).io_op(IoOp::Open, source)?;
        let mut writer = File::create(destination).io_op(IoOp::Create, destination)?;
        copy_cancelable(&mut reader, &mut writer, context.cancel())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_iso_of_whole_cd_sectors_becomes_a_cue() {
        let temp = assert_fs::TempDir::new().expect("temp dir");
        let is_cd = |name: &str, len: usize| {
            let path = temp.path().join(name);
            fs::write(&path, vec![0; len]).expect("iso");
            CliApp::is_cd_iso(&path).expect("readable")
        };
        assert!(is_cd("whole.iso", 20 * 2048));
        assert!(!is_cd("partial.iso", 20 * 2048 + 1));
        assert!(!is_cd("whole.rom", 20 * 2048));
    }
}
