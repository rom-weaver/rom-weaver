use super::*;
use crate::nod::io::wbfs::DEFAULT_BLOCK_SIZE as WBFS_BLOCK_SIZE;
use crate::nod_shared::{cancel_nod_write, display_input_name, nod_create_error};
use rom_weaver_core::{
    IoOp, IoResultExt, StagedOutput, ensure_output_available, paths_refer_to_same_file,
};
use tracing::{debug, trace};

const WBFS_NOD_CORE: NodHandlerCore = NodHandlerCore::new(&WBFS, NodFormat::Wbfs);

/// FAT32-safe WBFS split boundary: 4 GiB minus 32 KiB (`0xFFFF_8000` bytes).
/// It matches `wbfs_file`, `wit`, Wii Backup Manager, TinyWiiBackupManager, and USB Loader GX.
/// It stays below FAT32's file size limit and aligned to 32 KiB Wii sectors.
pub const WBFS_FAT32_SPLIT_SIZE: u64 = (4 * 1024 * 1024 * 1024) - (32 * 1024);

/// Maximum logical disc size a 2 MiB-block WBFS container can map (`143432 * 2` Wii sectors).
const WBFS_MAX_BLOCKS: u64 = (143_432 * 2) >> (21 - 15);
const WBFS_MAX_DISC_SIZE: u64 = WBFS_MAX_BLOCKS * (WBFS_BLOCK_SIZE as u64);

#[cfg(debug_assertions)]
const WBFS_WII_SECTOR_SIZE: u64 = 32 * 1024;
#[cfg(debug_assertions)]
const WBFS_TEST_MIN_SPLIT_SIZE: u64 = 128 * 1024;

/// Active split threshold for WBFS creation. Debug builds honor `ROM_WEAVER_TEST_WBFS_SPLIT_BYTES`
/// (a multiple of 32 KiB, at least 128 KiB) so tests exercise real FAT32 split geometry without
/// writing multi-gigabyte fixtures.
pub fn wbfs_split_size() -> u64 {
    #[cfg(debug_assertions)]
    if let Some(value) = std::env::var("ROM_WEAVER_TEST_WBFS_SPLIT_BYTES")
        .ok()
        .and_then(|raw| raw.trim().parse::<u64>().ok())
        .filter(|&bytes| {
            bytes >= WBFS_TEST_MIN_SPLIT_SIZE && bytes.is_multiple_of(WBFS_WII_SECTOR_SIZE)
        })
    {
        return value;
    }
    WBFS_FAT32_SPLIT_SIZE
}

/// Path of part `index` (0-based) for a WBFS output rooted at `first_part`.
/// For `.wbfs` names (ASCII case-insensitive), continuation parts replace the final `s`/`S` with
/// `1`, `2`, ... (`.wbf1`, `.wbf2`, ...). Other output names append `.1`, `.2`, ... so `nod`'s
/// split reader still joins them.
pub fn wbfs_split_part_path(first_part: &Path, index: u32) -> PathBuf {
    if index == 0 {
        return first_part.to_path_buf();
    }
    let is_wbfs = first_part
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("wbfs"));
    if is_wbfs && let Some(file_name) = first_part.file_name().and_then(|name| name.to_str()) {
        let prefix = &file_name[..file_name.len() - 1];
        return first_part.with_file_name(format!("{prefix}{index}"));
    }
    let mut path = first_part.as_os_str().to_os_string();
    path.push(format!(".{index}"));
    PathBuf::from(path)
}

/// Every part path a WBFS output of `total_bytes` will write under `split_size`.
pub fn wbfs_planned_part_paths(
    first_part: &Path,
    total_bytes: u64,
    split_size: u64,
) -> Vec<PathBuf> {
    let split_size = split_size.max(1);
    let count = total_bytes.max(1).div_ceil(split_size);
    (0..count)
        .filter_map(|index| u32::try_from(index).ok())
        .map(|index| wbfs_split_part_path(first_part, index))
        .collect()
}

fn wbfs_continuation_prefix(first_part: &Path) -> Option<String> {
    let file_name = first_part.file_name()?.to_str()?;
    if file_name.is_empty() {
        return None;
    }
    let is_wbfs = first_part
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("wbfs"));
    Some(if is_wbfs {
        file_name[..file_name.len() - 1].to_string()
    } else {
        format!("{file_name}.")
    })
}

fn wbfs_continuation_index(entry_name: &str, prefix: &str) -> Option<u32> {
    let rest = entry_name.strip_prefix(prefix)?;
    if rest.is_empty() || !rest.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let index = rest.parse::<u32>().ok()?;
    (index > 0).then_some(index)
}

/// Existing continuation parts (`*.wbf1`, `*.wbf2`, ..., or `*.ext.1`, ...) beside `first_part`,
/// sorted by part number.
pub fn wbfs_existing_continuation_parts(first_part: &Path) -> Result<Vec<PathBuf>> {
    let Some(prefix) = wbfs_continuation_prefix(first_part) else {
        return Ok(Vec::new());
    };
    let parent = first_part
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let entries = match fs::read_dir(parent) {
        Ok(entries) => entries,
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
            ) =>
        {
            return Ok(Vec::new());
        }
        Err(error) => return Err(error.into()),
    };
    let prefix_lower = prefix.to_ascii_lowercase();
    let mut parts = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(entry_name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let entry_lower = entry_name.to_ascii_lowercase();
        let Some(index) = wbfs_continuation_index(&entry_lower, &prefix_lower) else {
            continue;
        };
        parts.push((index, entry.path()));
    }
    parts.sort_unstable_by_key(|(index, _)| *index);
    Ok(parts.into_iter().map(|(_, path)| path).collect())
}

/// Continuation parts (`.wbf1`, `.wbf2`, ...) beside `first_part` that its header's declared total
/// size accounts for.
pub fn wbfs_declared_continuation_parts(first_part: &Path) -> Vec<PathBuf> {
    let Ok(mut file) = File::open(first_part) else {
        return Vec::new();
    };
    let mut header = [0u8; 9];
    if file.read_exact(&mut header).is_err() || &header[..4] != b"WBFS" || header[8] >= 64 {
        return Vec::new();
    }
    let num_sectors = u64::from(u32::from_be_bytes([
        header[4], header[5], header[6], header[7],
    ]));
    let Some(expected) = num_sectors.checked_shl(u32::from(header[8])) else {
        return Vec::new();
    };
    let mut covered = fs::metadata(first_part).map_or(0, |meta| meta.len());
    let mut parts = Vec::new();
    for index in 1u32.. {
        if covered >= expected {
            break;
        }
        let part = wbfs_split_part_path(first_part, index);
        let Ok(metadata) = fs::metadata(&part) else {
            break;
        };
        if !metadata.is_file() {
            break;
        }
        covered = covered.saturating_add(metadata.len());
        parts.push(part);
    }
    parts
}

fn is_part_index(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit())
}

fn is_split_sibling_name(candidate: &str, input: &str) -> bool {
    if candidate == input {
        return false;
    }
    if let Some(rest) = candidate
        .strip_prefix(input)
        .and_then(|rest| rest.strip_prefix('.'))
        && is_part_index(rest)
    {
        return true;
    }
    if let Some(prefix) = input.get(..input.len().saturating_sub(1))
        && let Some(rest) = candidate.strip_prefix(prefix)
        && is_part_index(rest)
    {
        return true;
    }
    let input_path = Path::new(input);
    let extension = input_path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("iso");
    let stem = input_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or(input);
    let base = stem
        .rsplit_once(".part")
        .filter(|(_, suffix)| is_part_index(suffix))
        .map_or(stem, |(base, _)| base);
    let prefix = format!("{base}.part");
    let suffix = format!(".{extension}");
    candidate
        .strip_prefix(&prefix)
        .and_then(|rest| rest.strip_suffix(&suffix))
        .is_some_and(is_part_index)
}

fn same_split_parent(candidate: &Path, input: &Path) -> bool {
    let candidate_parent = candidate
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let input_parent = input
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    candidate_parent == input_parent || paths_refer_to_same_file(candidate_parent, input_parent)
}

fn is_wbfs_source_file(path: &Path) -> bool {
    if path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("wbfs"))
    {
        return true;
    }
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic).is_ok() && &magic == b"WBFS"
}

fn is_nod_disc_source_file(path: &Path) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut header = [0u8; 32];
    let Ok(read) = file.read(&mut header) else {
        return false;
    };
    let bytes = &header[..read];
    let has_container_magic = bytes.starts_with(b"RVZ\x01")
        || bytes.starts_with(b"WIA\x01")
        || bytes.starts_with(&[0x01, 0xC0, 0x0B, 0xB1]);
    if has_container_magic {
        return true;
    }
    if bytes.len() >= 8 && bytes.starts_with(b"CISO") {
        let block_size = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        return block_size > 0 && block_size.is_multiple_of(32 * 1024);
    }
    bytes.len() >= 32
        && (bytes[0x18..0x1C] == [0x5D, 0x1C, 0x9E, 0xA3]
            || bytes[0x1C..0x20] == [0xC2, 0x33, 0x9F, 0x3D])
}

/// Whether `source` and `destination` would collide through WBFS split output or `nod` split-disc
/// sibling reads.
pub fn is_split_disc_collision(
    source: &Path,
    destination: &Path,
    output_format: Option<&str>,
) -> bool {
    if output_format.is_some_and(|format| format.eq_ignore_ascii_case("wbfs")) {
        return is_split_sibling_path(destination, source)
            || is_split_sibling_path(source, destination);
    }
    if is_wbfs_source_file(source) {
        return is_split_sibling_path(destination, source);
    }
    is_nod_disc_source_file(source)
        && destination.exists()
        && is_split_sibling_path(destination, source)
}

/// Whether `candidate` names a split continuation sibling of `input` under any naming
/// convention `SplitFileReader` recognizes (`.ext.N`, `.partN.ext`, or replacing the last
/// character with a number).
fn is_split_sibling_path(candidate: &Path, input: &Path) -> bool {
    if !same_split_parent(candidate, input) {
        return false;
    }
    let (Some(candidate_name), Some(input_name)) = (
        candidate.file_name().and_then(|name| name.to_str()),
        input.file_name().and_then(|name| name.to_str()),
    ) else {
        return false;
    };
    is_split_sibling_name(
        &candidate_name.to_ascii_lowercase(),
        &input_name.to_ascii_lowercase(),
    )
}

fn ensure_wbfs_part_available(path: &Path, overwrite: bool) -> Result<()> {
    if fs::symlink_metadata(path).is_err() {
        return Ok(());
    }
    rom_weaver_core::ensure_output_not_dangling(path, overwrite)?;
    ensure_output_available(path, overwrite)
}

/// Runs the continuation-part refusals of a real create over the parts already on disk, for a
/// dry run. `planned_parts` is empty when the output size is not known yet.
pub fn wbfs_check_continuation_parts(
    first_part: &Path,
    planned_parts: &[PathBuf],
    overwrite: bool,
) -> Result<()> {
    let existing_parts = wbfs_existing_continuation_parts(first_part)?;
    for part in &existing_parts {
        ensure_wbfs_part_available(part, overwrite)?;
    }
    if !overwrite {
        return Ok(());
    }
    let declared_parts = wbfs_declared_continuation_parts(first_part);
    wbfs_ensure_existing_parts_accounted(
        first_part,
        planned_parts,
        &existing_parts,
        &declared_parts,
    )
}

pub fn wbfs_ensure_existing_parts_accounted(
    first_part: &Path,
    planned_parts: &[PathBuf],
    existing_parts: &[PathBuf],
    declared_parts: &[PathBuf],
) -> Result<()> {
    let unaccounted = existing_parts.iter().find(|part| {
        !planned_parts
            .iter()
            .any(|candidate| paths_refer_to_same_file(candidate, part))
            && !declared_parts
                .iter()
                .any(|candidate| paths_refer_to_same_file(candidate, part))
    });
    if let Some(part) = unaccounted {
        return Err(RomWeaverError::Validation(format!(
            "cannot safely overwrite `{}` because `{}` is a continuation part not declared by the replaced WBFS header; remove it or choose a different output path",
            first_part.display(),
            part.display()
        )));
    }
    Ok(())
}

struct StagedWbfsPart {
    target: PathBuf,
    staged: StagedOutput,
    created_new: bool,
    bytes_written: u64,
}

struct SplitWbfsConfig<'a> {
    first_part: &'a Path,
    input: &'a Path,
    split_size: u64,
    overwrite: bool,
}

/// Streams a WBFS output across FAT32-sized parts (`.wbfs`, `.wbf1`, ...). It stages replaced
/// parts. Errors or cancellation before commit then keep existing files and remove new ones.
struct SplitWbfsWriter {
    first_part: PathBuf,
    input: PathBuf,
    input_parts: Vec<PathBuf>,
    split_size: u64,
    overwrite: bool,
    parts: Vec<StagedWbfsPart>,
    active: Option<BufWriter<File>>,
    total_bytes: u64,
}

impl SplitWbfsWriter {
    fn open(config: SplitWbfsConfig<'_>) -> Result<Self> {
        let input_parts = wbfs_existing_continuation_parts(config.input)?;
        let mut writer = Self {
            first_part: config.first_part.to_path_buf(),
            input: config.input.to_path_buf(),
            input_parts,
            split_size: config.split_size,
            overwrite: config.overwrite,
            parts: Vec::new(),
            active: None,
            total_bytes: 0,
        };
        writer.open_next_part()?;
        Ok(writer)
    }

    fn open_next_part(&mut self) -> Result<()> {
        if let Some(mut active) = self.active.take() {
            active.flush()?;
        }
        let index = u32::try_from(self.parts.len())
            .map_err(|_| RomWeaverError::Validation("too many WBFS split parts".to_string()))?;
        let target = wbfs_split_part_path(&self.first_part, index);
        if fs::symlink_metadata(&target).is_ok()
            && let Some(input) = std::iter::once(&self.input)
                .chain(self.input_parts.iter())
                .find(|input| paths_refer_to_same_file(input, &target))
        {
            return Err(RomWeaverError::Validation(format!(
                "compression output `{}` refers to input `{}`; choose a separate output file",
                target.display(),
                input.display()
            )));
        }
        ensure_wbfs_part_available(&target, self.overwrite)?;
        let created_new = !target.exists();
        let staged = StagedOutput::new(&target)?;
        let file = File::create(staged.path()).io_op(IoOp::Create, staged.path())?;
        trace!(
            part = index,
            target = %target.display(),
            staged = staged.is_staged(),
            "opened WBFS output part"
        );
        self.parts.push(StagedWbfsPart {
            target,
            staged,
            created_new,
            bytes_written: 0,
        });
        self.active = Some(BufWriter::new(file));
        Ok(())
    }

    fn write_all(&mut self, mut bytes: &[u8]) -> Result<()> {
        while !bytes.is_empty() {
            let current_written = self.parts.last().map_or(0, |part| part.bytes_written);
            let remaining = self.split_size.saturating_sub(current_written);
            if remaining == 0 {
                self.open_next_part()?;
            }
            let current_written = self.parts.last().map_or(0, |part| part.bytes_written);
            let remaining = self.split_size.saturating_sub(current_written);
            let take = bytes
                .len()
                .min(usize::try_from(remaining).unwrap_or(usize::MAX));
            let active = self.active.as_mut().expect("active WBFS part writer");
            active.write_all(&bytes[..take])?;
            let part = self.parts.last_mut().expect("active WBFS part metadata");
            part.bytes_written = part.bytes_written.saturating_add(take as u64);
            self.total_bytes = self.total_bytes.saturating_add(take as u64);
            bytes = &bytes[take..];
        }
        Ok(())
    }

    fn finalize_header(&mut self, mut header: &[u8]) -> Result<()> {
        if header.is_empty() {
            return Ok(());
        }
        // Fast path: single-part output keeps part 0 open so we rewind in place without reopening.
        if self.parts.len() == 1
            && let Some(active) = self.active.as_mut()
        {
            active.flush()?;
            active.seek(SeekFrom::Start(0))?;
            active.write_all(header)?;
            active.flush()?;
            return Ok(());
        }
        if let Some(mut active) = self.active.take() {
            active.flush()?;
        }
        for part in &self.parts {
            if header.is_empty() {
                break;
            }
            let take = header
                .len()
                .min(usize::try_from(part.bytes_written).unwrap_or(usize::MAX));
            if take == 0 {
                continue;
            }
            let mut file = OpenOptions::new()
                .write(true)
                .open(part.staged.path())
                .io_op(IoOp::Open, part.staged.path())?;
            file.seek(SeekFrom::Start(0))?;
            file.write_all(&header[..take])?;
            file.flush()?;
            header = &header[take..];
        }
        Ok(())
    }

    fn target_paths(&self) -> Vec<PathBuf> {
        self.parts.iter().map(|part| part.target.clone()).collect()
    }

    fn commit(mut self, superseded_parts: &[PathBuf]) -> Result<(Vec<PathBuf>, u64)> {
        if let Some(mut active) = self.active.take()
            && let Err(error) = active.flush()
        {
            self.abort();
            return Err(error.into());
        }
        let total_bytes = self.total_bytes;
        let targets: Vec<PathBuf> = self.parts.iter().map(|part| part.target.clone()).collect();
        let mut committed_new = Vec::new();
        let commit_result = self.commit_parts(&mut committed_new);
        if let Err(error) = commit_result {
            self.abort();
            for target in committed_new {
                let _ = fs::remove_file(target);
            }
            return Err(error);
        }
        self.remove_superseded_parts(&targets, superseded_parts)?;
        Ok((targets, total_bytes))
    }

    /// Commit continuation parts before part 0 so part 0 never points at an uncommitted part.
    fn commit_parts(&mut self, committed_new: &mut Vec<PathBuf>) -> Result<()> {
        while let Some(part) = self.parts.pop() {
            let target = part.target.clone();
            let created_new = part.created_new;
            part.staged.commit()?;
            if created_new {
                committed_new.push(target);
            }
        }
        Ok(())
    }

    fn remove_superseded_parts(
        &self,
        targets: &[PathBuf],
        superseded_parts: &[PathBuf],
    ) -> Result<()> {
        for stale in superseded_parts {
            if targets.iter().any(|kept| kept == stale) {
                continue;
            }
            match fs::remove_file(stale) {
                Ok(()) => debug!(path = %stale.display(), "removed superseded WBFS split part"),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => {
                    return Err(RomWeaverError::Validation(format!(
                        "failed to remove superseded WBFS split part `{}`: {error}",
                        stale.display()
                    )));
                }
            }
        }
        Ok(())
    }

    fn abort(mut self) {
        // Close open handles first so Windows can remove newly created files.
        drop(self.active.take());
        for part in self.parts.drain(..) {
            if part.created_new && !part.staged.is_staged() {
                let _ = fs::remove_file(&part.target);
            }
        }
    }
}

pub(crate) struct WbfsContainerHandler;

impl WbfsContainerHandler {
    fn validate_create_options<'a>(&self, request: &'a ContainerCreateRequest) -> Result<&'a Path> {
        ContainerCreateRequest::validate_rvz_block_size(WBFS.name, request.rvz_block_size)?;
        let [input] = request.inputs.as_slice() else {
            return Err(RomWeaverError::Validation(
                "wbfs create requires exactly one Wii disc image (such as .iso, .rvz, or .wbfs)"
                    .to_string(),
            ));
        };
        if request.codec.is_some() || request.level.is_some() {
            return Err(RomWeaverError::Validation(
                "wbfs is not compressed, so it takes no codec or level".to_string(),
            ));
        }
        if is_split_disc_collision(input, &request.output, Some("wbfs")) {
            return Err(RomWeaverError::Validation(format!(
                "compression output `{}` refers to input `{}`; choose a separate output file",
                request.output.display(),
                input.display()
            )));
        }
        if !request.overwrite {
            for continuation in wbfs_existing_continuation_parts(&request.output)? {
                ensure_wbfs_part_available(&continuation, false)?;
            }
        }
        Ok(input.as_path())
    }

    fn wbfs_open_error(&self, input: &Path, error: &str) -> RomWeaverError {
        let name = display_input_name(input);
        if !error.contains("Unknown disc format") {
            return RomWeaverError::Validation(format!(
                "failed to open input `{name}` for wbfs create: {error}"
            ));
        }
        let identity = rom_weaver_checksum::detect_rom_identity_for_path(input);
        let detected = match (identity.platform, identity.disc_format) {
            (Some(platform), Some(disc)) => {
                format!(" (detected: {platform}, {} disc)", disc.label())
            }
            (Some(platform), None) => format!(" (detected: {platform})"),
            (None, Some(disc)) => format!(" (detected: {} disc)", disc.label()),
            (None, None) => String::new(),
        };
        RomWeaverError::Validation(format!(
            "`{name}` is not a Wii disc image{detected}; wbfs create only supports Wii disc images"
        ))
    }

    fn open_wii_disc(&self, input: &Path, preloader_threads: usize) -> Result<NodDiscReader> {
        let read_options = WBFS_NOD_CORE.read_options(preloader_threads);
        let disc = WBFS_NOD_CORE
            .open_disc_from_path_or_stream(input, &read_options)
            .map_err(|error| self.wbfs_open_error(input, &error))?;
        let header = disc.header();
        if !header.is_wii() {
            let name = display_input_name(input);
            if header.is_gamecube() {
                return Err(RomWeaverError::Validation(format!(
                    "`{name}` is a GameCube disc image, not a Wii disc image; wbfs create only supports Wii disc images"
                )));
            }
            return Err(RomWeaverError::Validation(format!(
                "`{name}` is not a Wii disc image; wbfs create only supports Wii disc images"
            )));
        }
        let disc_size = disc.disc_size();
        if disc_size > WBFS_MAX_DISC_SIZE {
            let name = display_input_name(input);
            return Err(RomWeaverError::Validation(format!(
                "`{name}` is {disc_size} bytes, which exceeds the maximum WBFS disc size ({WBFS_MAX_DISC_SIZE} bytes)"
            )));
        }
        Ok(disc)
    }

    fn format_options() -> NodFormatOptions {
        NodFormatOptions {
            format: NodFormat::Wbfs,
            compression: NodCompression::None,
            block_size: WBFS_BLOCK_SIZE,
        }
    }

    fn create_with_split_size(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
        split_size: u64,
    ) -> Result<OperationReport> {
        let input = self.validate_create_options(request)?;
        let execution = context.plan_threads(ThreadCapability::parallel(None));
        let thread_plan = WBFS_NOD_CORE.create_thread_plan(&execution);
        let input_bytes = fs::metadata(input)?.len();
        let disc = self.open_wii_disc(input, thread_plan.preloader_threads)?;
        let options = Self::format_options();
        let writer = NodDiscWriter::new(disc, &options).map_err(|error| {
            RomWeaverError::Validation(format!("failed to initialize wbfs writer: {error}"))
        })?;
        debug!(
            format = WBFS.name,
            input = %input.display(),
            input_bytes,
            split_size,
            preloader_threads = thread_plan.preloader_threads,
            processor_threads = thread_plan.processor_threads,
            "wbfs create start"
        );

        let existing_parts = if request.overwrite {
            wbfs_existing_continuation_parts(&request.output)?
        } else {
            Vec::new()
        };
        let superseded_parts = if request.overwrite {
            wbfs_declared_continuation_parts(&request.output)
        } else {
            Vec::new()
        };
        if let Some(part) = existing_parts
            .iter()
            .find(|part| paths_refer_to_same_file(input, part))
        {
            return Err(RomWeaverError::Validation(format!(
                "compression output continuation `{}` refers to input `{}`; choose a different output file",
                part.display(),
                input.display()
            )));
        }
        WBFS_NOD_CORE.ensure_create_output_parent(&request.output)?;
        let mut split_writer = SplitWbfsWriter::open(SplitWbfsConfig {
            first_part: &request.output,
            input,
            split_size,
            overwrite: request.overwrite,
        })?;
        let mut split_error: Option<RomWeaverError> = None;
        let mut last_emitted_percent = 0_u8;
        let process_options = NodProcessOptions {
            processor_threads: thread_plan.processor_threads,
            ..Default::default()
        };
        let process_result = writer.process(
            |data, processed, total| {
                cancel_nod_write(context.cancel())?;
                if let Err(error) = split_writer.write_all(data.as_ref()) {
                    split_error = Some(error);
                    return Err(io::Error::other("wbfs split write failed"));
                }
                if total > 0 {
                    WBFS_NOD_CORE.maybe_emit_create_progress(
                        context,
                        CreateProgress {
                            total_units: total,
                            processed_units: processed.min(total),
                            last_emitted_percent: &mut last_emitted_percent,
                            execution: &execution,
                        },
                    );
                }
                Ok(())
            },
            &process_options,
        );
        let finalization = match (split_error, process_result) {
            (Some(error), _) => {
                split_writer.abort();
                return context.cancel().or_cancelled(Err(error));
            }
            (None, Err(error)) => {
                split_writer.abort();
                return context
                    .cancel()
                    .or_cancelled(Err(nod_create_error(WBFS.name, &error)));
            }
            (None, Ok(finalization)) => finalization,
        };
        let planned_parts = split_writer.target_paths();
        if let Err(error) = wbfs_ensure_existing_parts_accounted(
            &request.output,
            &planned_parts,
            &existing_parts,
            &superseded_parts,
        ) {
            split_writer.abort();
            return Err(error);
        }
        if let Err(error) = context
            .cancel()
            .check()
            .and_then(|()| split_writer.finalize_header(finalization.header.as_ref()))
        {
            split_writer.abort();
            return Err(error);
        }
        let (written_paths, output_bytes) = split_writer.commit(&superseded_parts)?;
        debug!(
            format = WBFS.name,
            parts = written_paths.len(),
            output_bytes,
            "wbfs create complete"
        );
        let label = if written_paths.len() > 1 {
            format!(
                "created wbfs `{}` from `{}` ({} parts, {output_bytes} bytes)",
                request.output.display(),
                input.display(),
                written_paths.len()
            )
        } else {
            format!(
                "created wbfs `{}` from `{}` ({output_bytes} bytes)",
                request.output.display(),
                input.display()
            )
        };
        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(WBFS.name.to_string()),
            "create",
            label,
            Some(100.0),
            Some(execution.clone()),
        );
        let report = attach_compression_details(report, "none", None, input_bytes, &execution);
        Ok(attach_emitted_file_paths(report, &written_paths))
    }
}

impl ContainerHandlerOperations for WbfsContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        &WBFS
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        WBFS_NOD_CORE.probe(source)
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        WBFS_NOD_CORE.probe_details(request, context)
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(WBFS_NOD_CORE.list_entries(&request.source))
    }

    fn list_entry_records(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        WBFS_NOD_CORE.list_entry_records_for_probe(&request.source)
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        WBFS_NOD_CORE.extract_with_standard_copy(request, context)
    }

    fn validate_create(
        &self,
        request: &ContainerCreateRequest,
        _context: &OperationContext,
    ) -> Result<()> {
        let input = self.validate_create_options(request)?;
        self.open_wii_disc(input, 0).map(drop)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.create_with_split_size(request, context, wbfs_split_size())
    }

    fn create_dry_run_size(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<u64> {
        let input = self.validate_create_options(request)?;
        let execution = context.plan_threads(ThreadCapability::parallel(None));
        let thread_plan = WBFS_NOD_CORE.create_thread_plan(&execution);
        let disc = self.open_wii_disc(input, thread_plan.preloader_threads)?;
        let options = Self::format_options();
        let writer = NodDiscWriter::new(disc, &options).map_err(|error| {
            RomWeaverError::Validation(format!("failed to initialize wbfs writer: {error}"))
        })?;
        let mut output_bytes = 0_u64;
        let mut last_emitted_percent = 0_u8;
        let process_options = NodProcessOptions {
            processor_threads: thread_plan.processor_threads,
            ..Default::default()
        };
        let finalization = writer
            .process(
                |data, processed, total| {
                    cancel_nod_write(context.cancel())?;
                    output_bytes = output_bytes.saturating_add(data.as_ref().len() as u64);
                    if total > 0 {
                        WBFS_NOD_CORE.maybe_emit_create_progress(
                            context,
                            CreateProgress {
                                total_units: total,
                                processed_units: processed.min(total),
                                last_emitted_percent: &mut last_emitted_percent,
                                execution: &execution,
                            },
                        );
                    }
                    Ok(())
                },
                &process_options,
            )
            .map_err(|error| nod_create_error(WBFS.name, &error));
        let finalization = context.cancel().or_cancelled(finalization)?;
        if !finalization.header.is_empty() {
            output_bytes = output_bytes.max(finalization.header.len() as u64);
        }
        let planned_parts =
            wbfs_planned_part_paths(&request.output, output_bytes, wbfs_split_size());
        for part in &planned_parts {
            ensure_wbfs_part_available(part, request.overwrite)?;
        }
        if request.overwrite {
            let existing_parts = wbfs_existing_continuation_parts(&request.output)?;
            let declared_parts = wbfs_declared_continuation_parts(&request.output);
            wbfs_ensure_existing_parts_accounted(
                &request.output,
                &planned_parts,
                &existing_parts,
                &declared_parts,
            )?;
        }
        Ok(output_bytes)
    }
}

#[cfg(test)]
#[path = "../../tests/unit/wbfs_create.rs"]
mod tests;
