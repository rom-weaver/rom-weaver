pub mod basis_probe;
pub mod n64_order_probe;
pub mod xdelta;

mod aps_n64;
mod apsgba;
mod bdf;
mod bps;
mod bsp;
mod bsp_native_vm;
mod dldi;
mod dps;
mod gdiff;
mod hdiffpatch;
mod ips;
mod ninja1;
mod pat;
mod pmsr;
mod ppf;
mod probe_reader;
mod qbsdiff_support;
mod rup;
mod shared;
mod solid;
#[cfg(test)]
mod test_support;
mod ups;
mod varint;
mod yay0;

use std::{
    fs::{self, File, OpenOptions},
    io::{BufWriter, Read, Seek, SeekFrom},
    path::Path,
    sync::Arc,
};

use crate::shared::checked::bytes_available;
use crate::xdelta::VcdiffPatchHandler;
use aps_n64::ApsN64PatchHandler;
use apsgba::ApsGbaPatchHandler;
use bdf::BdfPatchHandler;
use bps::BpsPatchHandler;
pub use bps::{BPS_CREATE_MAX_COMBINED_INPUT_BYTES, bps_create_inputs_fit};
use bsp::BspPatchHandler;
use dldi::DldiPatchHandler;
use dps::DpsPatchHandler;
use gdiff::GdiffPatchHandler;
use hdiffpatch::HdiffPatchHandler;
use ips::IpsPatchHandler;
use ninja1::Ninja1PatchHandler;
use pat::{PatPatchHandler, has_pat_record_signature};
use pmsr::PmsrPatchHandler;
use ppf::PpfPatchHandler;
pub use ppf::undo_ppf;
use rom_weaver_core::{
    FormatDescriptor, IoOp, IoResultExt, OperationContext, OperationFamily, OperationReport,
    PatchCapabilities, PatchHandler, Result, RomWeaverError, ThreadExecution, ValidationCodeError,
};
use rup::RupPatchHandler;
use solid::SolidPatchHandler;
use tracing::trace;
use ups::UpsPatchHandler;

pub(crate) const IN_MEMORY_APPLY_LIMIT_BYTES: u64 = 256 * 1024 * 1024;

/// Effective in-memory apply cap. Defaults to [`IN_MEMORY_APPLY_LIMIT_BYTES`]
/// and accepts `ROM_WEAVER_PATCH_IN_MEMORY_LIMIT` in bytes.
pub(crate) fn in_memory_apply_limit_bytes() -> u64 {
    rom_weaver_core::env_u64(
        "ROM_WEAVER_PATCH_IN_MEMORY_LIMIT",
        IN_MEMORY_APPLY_LIMIT_BYTES,
    )
}

/// The original/modified file pair (with cached lengths) that a parallel/streaming patch-create
/// pipeline diffs. Groups the four values that otherwise thread through every create helper.
#[derive(Clone, Copy)]
pub(crate) struct PatchCreateSources<'a> {
    pub(crate) original_path: &'a Path,
    pub(crate) original_len: u64,
    pub(crate) modified_path: &'a Path,
    pub(crate) modified_len: u64,
}

pub(crate) fn can_apply_in_memory(a: u64, b: u64) -> bool {
    let limit = in_memory_apply_limit_bytes();
    a <= limit && b <= limit
}

/// Select the in-memory path when the source and target fit the configured cap.
/// A cap of `0` selects streaming unless both lengths are zero.
pub(crate) fn can_apply_in_memory_on_apply(context: &OperationContext, a: u64, b: u64) -> bool {
    let limit = context
        .patch_apply_in_memory_limit()
        .unwrap_or_else(in_memory_apply_limit_bytes);
    a <= limit && b <= limit
}

pub(crate) struct SparseStreaming {
    min_bytes: u64,
    max_records: usize,
}

pub(crate) const SPARSE_STREAMING: SparseStreaming = SparseStreaming {
    min_bytes: 32 * 1024 * 1024,
    max_records: 4096,
};
pub(crate) const PAT_SPARSE_STREAMING: SparseStreaming = SparseStreaming {
    min_bytes: 64 * 1024 * 1024,
    ..SPARSE_STREAMING
};
pub(crate) const APSGBA_SPARSE_STREAMING: SparseStreaming = SparseStreaming {
    max_records: 256,
    ..SPARSE_STREAMING
};

/// Native warm-cache measurements favor streaming sparse patches above these sizes
/// for speed and far lower memory use; dense patches stay buffered within the cap.
/// Browser OPFS streaming of many small record writes measured slower than one
/// buffered read/write, so the browser keeps the in-memory tier.
pub(crate) fn can_apply_sparse_in_memory(
    context: &OperationContext,
    a: u64,
    b: u64,
    record_count: usize,
    streaming: SparseStreaming,
) -> bool {
    can_apply_in_memory_on_apply(context, a, b)
        && (cfg!(target_family = "wasm")
            || a < streaming.min_bytes
            || record_count > streaming.max_records)
}

/// Existing outputs MUST retain their inode and permissions. New copies use native
/// fast paths, gaining owner read/write on Unix or clearing Windows READONLY;
/// wasm skips permission changes.
pub fn copy_input_to_output(input: &Path, output: &Path) -> Result<File> {
    trace!(input = %input.display(), output = %output.display(), "seeding writable output");
    if output.exists() {
        let mut input = File::open(input).io_op(IoOp::Open, input)?;
        let mut output = OpenOptions::new()
            .read(true)
            .write(true)
            .truncate(true)
            .open(output)
            .io_op(IoOp::Write, output)?;
        rom_weaver_core::copy_retrying_interrupted(&mut input, &mut output)?;
        return Ok(output);
    }
    rom_weaver_core::copy_file_naming_paths(input, output)?;
    #[cfg(not(target_family = "wasm"))]
    {
        #[cfg(unix)]
        use std::os::unix::fs::PermissionsExt;

        let mut permissions = fs::metadata(output)
            .io_op(IoOp::Inspect, output)?
            .permissions();
        #[cfg(unix)]
        let writable_mode = permissions.mode() | 0o600;
        #[cfg(unix)]
        let needs_permissions = writable_mode != permissions.mode();
        #[cfg(not(unix))]
        let needs_permissions = permissions.readonly();
        if needs_permissions {
            #[cfg(unix)]
            {
                permissions.set_mode(writable_mode);
            }
            #[cfg(not(unix))]
            {
                #[expect(
                    clippy::permissions_set_readonly_false,
                    reason = "on Windows this only clears the read-only attribute so the output can be patched"
                )]
                permissions.set_readonly(false);
            }
            fs::set_permissions(output, permissions).io_op(IoOp::Write, output)?;
        }
    }
    OpenOptions::new()
        .read(true)
        .write(true)
        .open(output)
        .io_op(IoOp::Open, output)
}

/// Read a chunk from both paths. `original_bytes` is zero-filled past
/// `original_len`. Callers MUST ensure `end <= modified_len`.
pub(crate) fn read_original_modified_chunk(
    original_path: &Path,
    original_len: u64,
    modified_path: &Path,
    start: u64,
    end: u64,
) -> Result<(Vec<u8>, Vec<u8>)> {
    let chunk_len = usize::try_from(end - start).map_err(|_| {
        RomWeaverError::Validation("create chunk length exceeded addressable memory".into())
    })?;

    let mut original_bytes = vec![0u8; chunk_len];
    let readable = bytes_available(original_len, start, chunk_len);
    if readable > 0 {
        let mut f = fs::File::open(original_path)?;
        f.seek(SeekFrom::Start(start))?;
        f.read_exact(&mut original_bytes[..readable])?;
    }

    let mut modified_bytes = vec![0u8; chunk_len];
    let mut f = fs::File::open(modified_path)?;
    f.seek(SeekFrom::Start(start))?;
    f.read_exact(&mut modified_bytes)?;

    Ok((original_bytes, modified_bytes))
}

const IPS: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "IPS",
    aliases: &[],
    extensions: &[".ips"],
};
const IPS32: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "IPS32",
    aliases: &[],
    extensions: &[".ips32"],
};
const SOLID: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "SOLID",
    aliases: &["solidpatch", "solid-patch"],
    extensions: &[".solid"],
};
const BPS: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "BPS",
    aliases: &[],
    extensions: &[".bps"],
};
const UPS: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "UPS",
    aliases: &[],
    extensions: &[".ups"],
};
const VCDIFF: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "VCDIFF",
    aliases: &["vcdiff"],
    extensions: &[".vcdiff"],
};
const XDELTA: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "xdelta",
    aliases: &["xdelta3"],
    extensions: &[".xdelta", ".delta", ".dat"],
};
const GDIFF: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "GDIFF",
    aliases: &["gdiff"],
    extensions: &[".gdiff", ".gdf"],
};
const HDIFFPATCH: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "HDiffPatch/HPatchZ",
    aliases: &["hdiffpatch", "hpatchz", "hdiff", "hpatch"],
    extensions: &[".hdiff", ".hpatchz"],
};
const APS: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "APS",
    aliases: &[],
    extensions: &[".aps"],
};
const APSGBA: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "APSGBA",
    aliases: &["aps-gba"],
    extensions: &[".apsgba"],
};
const NINJA1: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "NINJA1",
    aliases: &["ninja1"],
    extensions: &[],
};
const RUP: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "RUP",
    aliases: &[],
    extensions: &[".rup"],
};
const PPF: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "PPF",
    aliases: &[],
    extensions: &[".ppf"],
};
const PAT: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "PAT",
    aliases: &["ffp", "fireflower"],
    extensions: &[".pat", ".ffp"],
};
const EBP: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "EBP",
    aliases: &[],
    extensions: &[".ebp"],
};
const BDF_BSDIFF40: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "BDF/BSDIFF40",
    aliases: &["bdf", "bsdiff", "bsdiff40"],
    extensions: &[".bdf", ".bsdiff", ".bsdiff40"],
};
const BSP: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "BSP",
    aliases: &["bspatch"],
    extensions: &[".bsp", ".bspatch"],
};
const MOD: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "MOD",
    aliases: &["pmsr"],
    extensions: &[".mod", ".pmsr"],
};
const DLDI: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "DLDI",
    aliases: &[],
    extensions: &[".dldi"],
};
const DPS: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Patch,
    name: "DPS",
    aliases: &[],
    extensions: &[".dps"],
};

const BPS_SIGNATURE: &[u8] = b"BPS1";
const UPS_SIGNATURE: &[u8] = b"UPS1";
const VCDIFF_SIGNATURE: [u8; 3] = [0xD6, 0xC3, 0xC4];
const GDIFF_SIGNATURE: [u8; 5] = [0xD1, 0xFF, 0xD1, 0xFF, 4];
const APS_N64_SIGNATURE: &[u8] = b"APS10";
const APS_GBA_SIGNATURE: &[u8] = b"APS1";
const NINJA1_SIGNATURE: &[u8] = b"NINJA1";
const RUP_SIGNATURE: &[u8] = b"NINJA2";
const PPF1_SIGNATURE: &[u8] = b"PPF1";
const PPF2_SIGNATURE: &[u8] = b"PPF2";
const PPF3_SIGNATURE: &[u8] = b"PPF3";
const IPS_SIGNATURE: &[u8] = b"PATCH";
const IPS32_SIGNATURE: &[u8] = b"IPS32";
const SOLID_SIGNATURE: &[u8] = b"SP";
const MOD_SIGNATURE: &[u8] = b"PMSR";
/// Bytes [`PatchRegistry::probe_signature_prefix`] needs to recognize every leading-magic format.
pub const SIGNATURE_PREFIX_LEN: usize = DLDI_SIGNATURE.len();
const DLDI_SIGNATURE: [u8; 12] = [
    0xED, 0xA5, 0x8D, 0xBF, b' ', b'C', b'h', b'i', b's', b'h', b'm', 0x00,
];
const BSDIFF_SIGNATURE: &[u8] = b"BSDIFF40";
const HDIFF_SIGNATURE: &[u8] = b"HDIFF";
const PDS_UNSUPPORTED_REASON: &str =
    "PDS is explicitly unsupported because no surviving ecosystem patches are known";
/// Build a structured validation error carrying a stable, machine-matchable
/// `code` plus a human-readable `message`. Prefer this over `Validation(String)`
/// for genuine format-validation failures (bad magic, malformed header, ...) so
/// callers can match on `code()` instead of brittle message-string comparisons.
pub(crate) fn coded_validation(code: &'static str, message: &'static str) -> RomWeaverError {
    RomWeaverError::ValidationCode(ValidationCodeError::new(code).with_message(message))
}

/// Stable code of the validation error for a patch that declares more output
/// than a format allows. Two uses:
/// - the whole declared output exceeds `plausible_output_limit`; carries
///   `format`, `output_size`, `limit`, `source_size` and `patch_size` fields;
/// - a VCDIFF window declares a target over the per-window cap; carries only
///   `format`, `output_size` (the window size) and `limit` (the cap).
pub const VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE: &str = "patch.output_size_implausible";

/// Outputs up to this many bytes are always plausible (largest cartridge and
/// disc-image targets these formats patch sit well below it).
const PLAUSIBLE_OUTPUT_FLOOR_BYTES: u64 = 1 << 30;
/// Beyond the floor, an output may be at most this many times the source plus
/// patch bytes (IPS RLE records already expand 8 patch bytes to 64 KiB, so
/// the factor is generous while still rejecting corrupt 4 GiB..1 TB sizes).
const PLAUSIBLE_OUTPUT_FACTOR: u64 = 64;

/// Largest output a patch of `patch_len` bytes may declare for `source_len` source bytes.
pub(crate) fn plausible_output_limit(source_len: u64, patch_len: u64) -> u64 {
    source_len
        .saturating_add(patch_len)
        .saturating_mul(PLAUSIBLE_OUTPUT_FACTOR)
        .max(PLAUSIBLE_OUTPUT_FLOOR_BYTES)
}

/// Fail before any output is created when a (typically corrupt) offset or size
/// field makes the declared output implausibly large for formats that carry no
/// checksum to catch it.
pub(crate) fn ensure_plausible_output_size(
    format: &str,
    output_size: u64,
    source_len: u64,
    patch_path: &Path,
) -> Result<()> {
    let patch_len = std::fs::metadata(patch_path)?.len();
    ensure_plausible_output_len(format, output_size, source_len, patch_len)
}

/// [`ensure_plausible_output_size`] for a patch already held in memory.
pub(crate) fn ensure_plausible_output_len(
    format: &str,
    output_size: u64,
    source_len: u64,
    patch_len: u64,
) -> Result<()> {
    let limit = plausible_output_limit(source_len, patch_len);
    if output_size <= limit {
        return Ok(());
    }
    trace!(
        format,
        output_size, limit, source_len, patch_len, "patch declared an implausible output size"
    );
    Err(RomWeaverError::ValidationCode(
        ValidationCodeError::new(VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE)
            .with_message(format!(
                "{format} patch would write a {output_size} byte output, more than the {limit} byte limit for a {source_len} byte source and {patch_len} byte patch; the patch is probably corrupt"
            ))
            .with_field("format", format.to_string())
            .with_field("output_size", output_size)
            .with_field("limit", limit)
            .with_field("source_size", source_len)
            .with_field("patch_size", patch_len),
    ))
}

// `require_single_patch_file` and `checksum_validation_suffix` are shared with
// the `xdelta` module and live in the foundation crate so the error/label wording
// stays identical across every patch format.
pub(crate) use rom_weaver_core::{checksum_validation_suffix, require_single_patch_file};

pub(crate) fn patch_success_report(
    descriptor: &'static FormatDescriptor,
    stage: &'static str,
    label: impl Into<String>,
    thread_execution: Option<ThreadExecution>,
) -> OperationReport {
    OperationReport::succeeded(
        OperationFamily::Patch,
        Some(descriptor.name.to_string()),
        stage,
        label,
        Some(100.0),
        thread_execution,
    )
}

/// Create `path`, truncating an existing file, after creating its parent directory.
pub(crate) fn create_buffered_output(path: &Path) -> Result<BufWriter<File>> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
    }
    Ok(BufWriter::new(
        File::create(path).io_op(IoOp::Create, path)?,
    ))
}

/// Capabilities for a fully-featured patch format that parses, applies, and creates, with the
/// create-side diff and the output stage both parallelized. This is the common case shared by
/// most create-capable handlers (IPS/UPS/APS/DLDI/DPS/GDIFF/PAT/PMSR/RUP/SOLID/BDF).
pub(crate) fn threaded_create_capabilities() -> PatchCapabilities {
    PatchCapabilities {
        parse: true,
        apply: true,
        create: true,
        threaded_scan: false,
        threaded_diff: true,
        threaded_output: true,
    }
}

pub(crate) fn patch_parse_report_with(
    descriptor: &'static FormatDescriptor,
    build_label: impl FnOnce() -> Result<String>,
) -> Result<OperationReport> {
    let label = build_label()?;
    Ok(patch_success_report(descriptor, "parse", label, None))
}

pub fn explicitly_unsupported_patch_reason_for_name(name: &str) -> Option<&'static str> {
    if name.eq_ignore_ascii_case("pds") {
        return Some(PDS_UNSUPPORTED_REASON);
    }
    None
}

pub fn explicitly_unsupported_patch_reason_for_path(path: &Path) -> Option<&'static str> {
    let file_name = path.file_name().and_then(|value| value.to_str())?;
    if file_name.to_ascii_lowercase().ends_with(".pds") {
        return Some(PDS_UNSUPPORTED_REASON);
    }
    None
}

pub struct PatchRegistry {
    handlers: Vec<Arc<dyn PatchHandler>>,
}

impl Default for PatchRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl PatchRegistry {
    pub fn new() -> Self {
        let mut handlers: Vec<Arc<dyn PatchHandler>> = vec![
            Arc::new(IpsPatchHandler::new(&IPS)),
            Arc::new(IpsPatchHandler::new_ips32(&IPS32)),
            Arc::new(SolidPatchHandler::new(&SOLID)),
            Arc::new(BpsPatchHandler::new(&BPS)),
            Arc::new(UpsPatchHandler::new(&UPS)),
        ];
        handlers.push(Arc::new(VcdiffPatchHandler::new(&VCDIFF)));
        handlers.push(Arc::new(VcdiffPatchHandler::new(&XDELTA)));
        handlers.push(Arc::new(GdiffPatchHandler::new(&GDIFF)));
        handlers.push(Arc::new(HdiffPatchHandler::new(&HDIFFPATCH)));
        handlers.push(Arc::new(ApsN64PatchHandler::new(&APS)));
        handlers.push(Arc::new(ApsGbaPatchHandler::new(&APSGBA)));
        handlers.push(Arc::new(Ninja1PatchHandler::new(&NINJA1)));
        handlers.push(Arc::new(RupPatchHandler::new(&RUP)));
        handlers.push(Arc::new(PpfPatchHandler::new(&PPF)));
        handlers.push(Arc::new(PatPatchHandler::new(&PAT)));
        handlers.push(Arc::new(IpsPatchHandler::new_ebp(&EBP)));
        handlers.push(Arc::new(BdfPatchHandler::new(&BDF_BSDIFF40)));
        handlers.push(Arc::new(BspPatchHandler::new(&BSP)));
        handlers.push(Arc::new(PmsrPatchHandler::new(&MOD)));
        handlers.push(Arc::new(DldiPatchHandler::new(&DLDI)));
        handlers.push(Arc::new(DpsPatchHandler::new(&DPS)));
        Self {
            handlers: handlers
                .into_iter()
                .map(rom_weaver_core::traced_patch_handler)
                .collect(),
        }
    }

    /// A registry holding exactly `handlers`, for hosts that supply their own.
    pub fn from_handlers(handlers: Vec<Arc<dyn PatchHandler>>) -> Self {
        Self { handlers }
    }

    pub fn handlers(&self) -> &[Arc<dyn PatchHandler>] {
        &self.handlers
    }

    pub fn probe(&self, path: &Path) -> Option<Arc<dyn PatchHandler>> {
        let ebp_extension = is_ebp_extension(path);
        let xdelta_extension = is_xdelta_extension(path);
        // No "start" line: each branch below logs exactly one outcome, so a probe is a single line.
        let signature_match = self.probe_by_signature(path, ebp_extension, xdelta_extension);
        if let Some(signature_match) = signature_match {
            trace!(
                patch = %path.display(),
                format = signature_match.descriptor().name,
                "patch registry probe matched by signature"
            );
            return Some(signature_match);
        }

        let extension_match = self
            .handlers
            .iter()
            .find(|handler| handler.descriptor().matches_path(path))
            .cloned();
        if let Some(handler) = extension_match.as_ref() {
            trace!(
                patch = %path.display(),
                format = handler.descriptor().name,
                "patch registry probe matched by extension fallback"
            );
        } else {
            trace!(
                patch = %path.display(),
                "patch registry probe found no matching handler"
            );
        }
        extension_match
    }

    /// Positively identify a patch by its leading magic alone (no extension fallback).
    ///
    /// Confirmed patch magic skips the container-probe cascade. Unlike [`Self::probe`],
    /// extension-only matches return `None`, so ambiguous extension-only formats
    /// still receive container probing. A `.dcp` is excluded earlier by name, so
    /// nested extraction treats it as a patch leaf and never probes it.
    pub fn probe_signature(&self, path: &Path) -> Option<Arc<dyn PatchHandler>> {
        let ebp_extension = is_ebp_extension(path);
        let xdelta_extension = is_xdelta_extension(path);
        self.probe_by_signature(path, ebp_extension, xdelta_extension)
    }

    pub fn find_by_name(&self, name: &str) -> Option<Arc<dyn PatchHandler>> {
        self.handlers
            .iter()
            .find(|handler| handler.descriptor().matches_name(name))
            .cloned()
    }

    /// The rejection message for a create format no handler answers to: the
    /// requested value, the create-capable names, and the closest one when
    /// `requested` looks like a typo. Apply-only formats are never listed or
    /// suggested: retrying with one of them would fail again.
    pub fn unregistered_create_format_message(&self, requested: &str) -> String {
        let create_handlers = || {
            self.handlers
                .iter()
                .filter(|handler| handler.capabilities().create)
        };
        let supported = create_handlers()
            .map(|handler| handler.descriptor().name)
            .collect::<Vec<_>>()
            .join(", ");
        let candidates =
            create_handlers().flat_map(|handler| handler.descriptor().name_spellings());
        format!(
            "requested patch format is not registered: `{requested}`; supported create formats are {supported}{}",
            rom_weaver_core::did_you_mean_suffix(requested, candidates)
        )
    }

    /// Resolve a handler purely from an output path's extension, without opening the file.
    ///
    /// Used when choosing the patch format for `patch create` from the output filename. Returns
    /// the first registered handler whose descriptor extensions match `path`; the caller checks
    /// create capability so it can surface the right error for apply-only formats.
    pub fn find_by_output_extension(&self, path: &Path) -> Option<Arc<dyn PatchHandler>> {
        self.handlers
            .iter()
            .find(|handler| handler.descriptor().matches_path(path))
            .cloned()
    }

    fn probe_by_signature(
        &self,
        path: &Path,
        ebp_extension: bool,
        xdelta_extension: bool,
    ) -> Option<Arc<dyn PatchHandler>> {
        let Some(prefix) = read_signature_prefix(path, SIGNATURE_PREFIX_LEN) else {
            trace!(
                patch = %path.display(),
                "patch signature probe skipped (unable to read signature bytes)"
            );
            return None;
        };

        if prefix.starts_with(APS_N64_SIGNATURE) && is_apsgba_with_aps10_magic(path) {
            return self.probe_signature_match(path, "APS GBA", "apsgba");
        }
        if let Some(handler) =
            self.probe_prefix_signature(path, &prefix, ebp_extension, xdelta_extension)
        {
            return Some(handler);
        }
        if has_pat_record_signature(path) {
            return self.probe_signature_match(path, "PAT record", "pat");
        }

        trace!(
            patch = %path.display(),
            "patch signature probe found no signature match"
        );
        None
    }

    /// Identify a patch from its leading bytes alone, for callers that hold a prefix but no file.
    ///
    /// `prefix` SHOULD hold [`SIGNATURE_PREFIX_LEN`] bytes. The PAT format has no leading magic
    /// (it is recognized by parsing the whole file), so it is never reported here; `label` only
    /// names the payload in traces.
    pub fn probe_signature_prefix(
        &self,
        label: &Path,
        prefix: &[u8],
    ) -> Option<Arc<dyn PatchHandler>> {
        self.probe_prefix_signature(label, prefix, false, false)
    }

    fn probe_prefix_signature(
        &self,
        path: &Path,
        prefix: &[u8],
        ebp_extension: bool,
        xdelta_extension: bool,
    ) -> Option<Arc<dyn PatchHandler>> {
        if prefix.starts_with(BPS_SIGNATURE) {
            return self.probe_signature_match(path, "BPS1", "bps");
        }
        if prefix.starts_with(UPS_SIGNATURE) {
            return self.probe_signature_match(path, "UPS1", "ups");
        }
        if prefix.starts_with(&VCDIFF_SIGNATURE) {
            if xdelta_extension {
                return self.probe_signature_match(path, "VCDIFF+xdelta extension", "xdelta");
            }
            return self.probe_signature_match(path, "VCDIFF", "vcdiff");
        }
        if prefix.starts_with(&GDIFF_SIGNATURE) {
            return self.probe_signature_match(path, "GDIFF", "gdiff");
        }
        if prefix.starts_with(HDIFF_SIGNATURE) {
            return self.probe_signature_match(path, "HDIFF", "hdiffpatch");
        }
        if prefix.starts_with(APS_N64_SIGNATURE) {
            return self.probe_signature_match(path, "APS N64", "aps");
        }
        if prefix.starts_with(APS_GBA_SIGNATURE) {
            return self.probe_signature_match(path, "APS GBA", "apsgba");
        }
        if prefix.starts_with(NINJA1_SIGNATURE) {
            return self.probe_signature_match(path, "NINJA1", "ninja1");
        }
        if prefix.starts_with(RUP_SIGNATURE) {
            return self.probe_signature_match(path, "RUP", "rup");
        }
        if prefix.starts_with(PPF1_SIGNATURE)
            || prefix.starts_with(PPF2_SIGNATURE)
            || prefix.starts_with(PPF3_SIGNATURE)
        {
            return self.probe_signature_match(path, "PPF", "ppf");
        }
        if prefix.starts_with(IPS32_SIGNATURE) {
            return self.probe_signature_match(path, "IPS32", "ips32");
        }
        if prefix.starts_with(IPS_SIGNATURE) {
            if ebp_extension {
                return self.probe_signature_match(path, "IPS+ebp extension", "ebp");
            }
            return self.probe_signature_match(path, "IPS", "ips");
        }
        if prefix.starts_with(SOLID_SIGNATURE) {
            return self.probe_signature_match(path, "SOLID", "solid");
        }
        if prefix.starts_with(MOD_SIGNATURE) {
            return self.probe_signature_match(path, "PMSR/MOD", "mod");
        }
        if prefix.starts_with(&DLDI_SIGNATURE) {
            return self.probe_signature_match(path, "DLDI", "dldi");
        }
        if prefix.starts_with(BSDIFF_SIGNATURE) {
            return self.probe_signature_match(path, "BSDIFF40", "bdf");
        }
        None
    }

    fn probe_signature_match(
        &self,
        path: &Path,
        signature: &'static str,
        handler_name: &'static str,
    ) -> Option<Arc<dyn PatchHandler>> {
        let handler = self.find_by_name(handler_name);
        if let Some(resolved) = handler.as_ref() {
            trace!(
                patch = %path.display(),
                signature = signature,
                format = resolved.descriptor().name,
                "patch signature probe matched"
            );
        } else {
            trace!(
                patch = %path.display(),
                signature = signature,
                handler = handler_name,
                "patch signature probe matched bytes but no handler was registered"
            );
        }
        handler
    }
}

fn is_ebp_extension(path: &Path) -> bool {
    path.file_name()
        .and_then(|value| value.to_str())
        .is_some_and(|name| name.to_ascii_lowercase().ends_with(".ebp"))
}

fn is_xdelta_extension(path: &Path) -> bool {
    path.file_name()
        .and_then(|value| value.to_str())
        .is_some_and(|name| {
            let name = name.to_ascii_lowercase();
            name.ends_with(".xdelta") || name.ends_with(".delta") || name.ends_with(".dat")
        })
}

/// An APSGBA patch whose source size has 0x30 as its low byte starts with `APS10`, the N64 magic.
/// It is told apart by structure: the file is a header plus whole 64 KiB records and does not
/// parse as an N64 APS patch.
fn is_apsgba_with_aps10_magic(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };
    apsgba::is_apsgba_record_length(metadata.len()) && !aps_n64::is_aps_n64_patch(path)
}

fn read_signature_prefix(path: &Path, max_len: usize) -> Option<Vec<u8>> {
    let file = fs::File::open(path).ok()?;
    rom_weaver_core::read_up_to(file, max_len).ok()
}

#[cfg(test)]
#[path = "../tests/unit/lib.rs"]
mod tests;
