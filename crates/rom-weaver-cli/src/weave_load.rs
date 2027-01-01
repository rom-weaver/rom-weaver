use rom_weaver_containers::libarchive::RegularArchiveFileEntry;

use super::weave_apply::resolve_weave_checks;
use super::weave_parse::{
    WEAVE_BASE_FILE_NAME, is_weave_json_candidate, weave_bytes_are_valid, weave_file_name_codec,
    weave_validation,
};
use super::*;

/// Limit plain and decompressed weave JSON to bound metadata allocations.
pub(crate) const WEAVE_MAX_BYTES: u64 = 4 * 1024 * 1024;

/// Container-registry format names that are single-payload stream codecs.
const STREAM_CODEC_FORMAT_NAMES: [&str; 5] = ["gz", "bz2", "xz", "zst", "lz4"];

pub(crate) fn is_stream_codec_format_name(name: &str) -> bool {
    STREAM_CODEC_FORMAT_NAMES
        .iter()
        .any(|codec| codec.eq_ignore_ascii_case(name))
}

/// Container-registry format names that can hold a weave as a member.
const WEAVE_ARCHIVE_FORMAT_NAMES: [&str; 8] = [
    "zip", "zipx", "7z", "rar", "tar", "tar.gz", "tar.bz2", "tar.xz",
];

pub(crate) fn is_weave_archive_format_name(name: &str) -> bool {
    WEAVE_ARCHIVE_FORMAT_NAMES
        .iter()
        .any(|archive| archive.eq_ignore_ascii_case(name))
}

/// A weave's raw JSON bytes plus where they came from.
pub(crate) struct LoadedWeaveSource {
    pub bytes: Vec<u8>,
    pub kind: WeaveSourceKind,
    /// Container-registry format name when `kind` is `Archive`.
    pub archive_format: Option<&'static str>,
    /// Entry name of the weave member when `kind` is `Archive`.
    pub archive_member: Option<String>,
    /// Full entry listing when `kind` is `Archive` (reused to resolve `path`
    /// entries without re-listing).
    pub archive_entries: Vec<RegularArchiveFileEntry>,
    pub warnings: Vec<String>,
}

/// Forward-slash-normalize an archive entry name for comparisons.
fn normalize_entry_name(name: &str) -> String {
    let normalized = name.replace('\\', "/");
    normalized
        .strip_prefix("./")
        .map(str::to_owned)
        .unwrap_or(normalized)
}

impl LoadedWeaveSource {
    pub(super) fn msu1_entries<'a>(
        &'a self,
        members: &[String],
    ) -> Result<Vec<&'a RegularArchiveFileEntry>> {
        if members.is_empty() {
            return Ok(Vec::new());
        }
        let mut entries = BTreeMap::new();
        for entry in &self.archive_entries {
            let name = normalize_entry_name(&entry.name);
            entries
                .entry(name)
                .and_modify(|entry| *entry = None)
                .or_insert(Some(entry));
        }
        members
            .iter()
            .map(|member| match entries.get(member) {
                Some(Some(entry)) => Ok(*entry),
                Some(None) => Err(RomWeaverError::Validation(format!(
                    "MSU-1 member `{member}` matches more than one archive file"
                ))),
                None => Err(RomWeaverError::Validation(format!(
                    "MSU-1 member `{member}` is missing from the weave archive"
                ))),
            })
            .collect()
    }
}

impl CliApp {
    /// Load weave JSON bytes from `source`: a plain JSON file (any name - its
    /// bytes are read verbatim and validated by the caller), a
    /// stream-codec-compressed one (`rom-weaver-weave.json.gz`/`.bz2`/`.xz`/`.zst`), or an
    /// archive carrying a weave at its root. Inside archives a root-level
    /// `rom-weaver-weave.json` is the trusted fast-path; failing that, every
    /// other root-level `*.json` is content-probed and the first that validates
    /// as a weave wins (so pre-rename `rw.json` archives keep working).
    pub(super) fn load_weave_source(&self, source: &Path) -> Result<LoadedWeaveSource> {
        let Some(handler) = self.containers.probe(source) else {
            let size = fs::metadata(source)?.len();
            if size > WEAVE_MAX_BYTES {
                return Err(weave_too_large(source.to_string_lossy().as_ref(), size));
            }
            trace!(source = %source.display(), size, "loading plain weave file");
            return Ok(LoadedWeaveSource {
                bytes: fs::read(source)?,
                kind: WeaveSourceKind::Json,
                archive_format: None,
                archive_member: None,
                archive_entries: Vec::new(),
                warnings: Vec::new(),
            });
        };

        let format_name = handler.descriptor().name;
        if is_stream_codec_format_name(format_name) {
            let filter = Self::libarchive_read_filter_for_stream_format(format_name)?;
            trace!(
                source = %source.display(),
                format = format_name,
                "loading stream-codec-compressed weave"
            );
            let bytes = with_raw_stream_reader(source, format_name, filter, 64 * 1024, |reader| {
                read_weave_bytes_capped(reader, source.to_string_lossy().as_ref())
            })?;
            return Ok(LoadedWeaveSource {
                bytes,
                kind: WeaveSourceKind::CompressedJson,
                archive_format: None,
                archive_member: None,
                archive_entries: Vec::new(),
                warnings: Vec::new(),
            });
        }

        let entries = list_regular_archive_file_entries(source, format_name)?;
        let mut warnings = Vec::new();
        // A root-level `rom-weaver-weave.json` is the trusted fast-path: its
        // name alone marks it, and its own parse errors surface downstream.
        // Any other root-level `*.json` is only a *candidate* - it is read and
        // must parse+validate as a weave to be accepted (content probing), so
        // pre-rename `rw.json` weaves and other names keep working without
        // misclassifying a stray JSON.
        let read_member = |entry: &RegularArchiveFileEntry| -> Result<Vec<u8>> {
            with_regular_archive_file_entry_reader(
                source,
                format_name,
                entry.index,
                &entry.name,
                |reader| read_weave_bytes_capped(reader, &entry.name),
            )
        };

        let mut root_canonical: Option<&RegularArchiveFileEntry> = None;
        let mut root_candidates: Vec<&RegularArchiveFileEntry> = Vec::new();
        for entry in &entries {
            let normalized = normalize_entry_name(&entry.name);
            let (directory, base_name) = match normalized.rsplit_once('/') {
                Some((directory, base_name)) => (Some(directory), base_name),
                None => (None, normalized.as_str()),
            };
            if let Some(codec) = weave_file_name_codec(base_name) {
                if directory.is_some() {
                    warnings.push(format!(
                        "ignoring `{}`: only a root-level rom-weaver-weave.json is recognized",
                        entry.name
                    ));
                    continue;
                }
                if codec.is_some() {
                    return Err(weave_validation(
                        "bundle.member.unsupported",
                        "compressed weave members inside archives are not supported; store rom-weaver-weave.json uncompressed",
                    ));
                }
                if let Some(existing) = root_canonical {
                    let prefer_new = base_name.eq_ignore_ascii_case(WEAVE_BASE_FILE_NAME)
                        && !normalize_entry_name(&existing.name)
                            .eq_ignore_ascii_case(WEAVE_BASE_FILE_NAME);
                    let (ignored, selected) = if prefer_new {
                        (existing, entry)
                    } else {
                        (entry, existing)
                    };
                    let selected_name = normalize_entry_name(&selected.name);
                    let ignored_name = normalize_entry_name(&ignored.name);
                    let identical_legacy_alias = selected_name
                        .eq_ignore_ascii_case(WEAVE_BASE_FILE_NAME)
                        && ignored_name.eq_ignore_ascii_case("rom-weaver-bundle.json")
                        && matches!((read_member(selected), read_member(ignored)), (Ok(selected), Ok(ignored)) if selected == ignored);
                    if !identical_legacy_alias {
                        warnings.push(format!(
                            "ignoring extra weave member `{}`: using `{}`",
                            ignored.name, selected.name
                        ));
                    }
                    root_canonical = Some(selected);
                    continue;
                }
                root_canonical = Some(entry);
            } else if directory.is_none() && is_weave_json_candidate(base_name) {
                root_candidates.push(entry);
            }
        }

        let (member, bytes) = if let Some(entry) = root_canonical {
            trace!(
                source = %source.display(),
                format = format_name,
                member = %entry.name,
                entries = entries.len(),
                "loading canonical weave member from archive"
            );
            (entry, read_member(entry)?)
        } else {
            // No canonical name: content-probe each root-level `*.json`, in
            // listing order, and take the first that validates as a weave.
            let mut chosen: Option<(&RegularArchiveFileEntry, Vec<u8>)> = None;
            for candidate in &root_candidates {
                let bytes = read_member(candidate)?;
                if weave_bytes_are_valid(&bytes) {
                    trace!(
                        source = %source.display(),
                        format = format_name,
                        member = %candidate.name,
                        "content-probed weave member from archive"
                    );
                    chosen = Some((candidate, bytes));
                    break;
                }
                trace!(
                    source = %source.display(),
                    member = %candidate.name,
                    "skipping JSON member: not a valid weave"
                );
            }
            let Some((entry, bytes)) = chosen else {
                return Err(RomWeaverError::ValidationCode(
                    rom_weaver_core::ValidationCodeError::new("bundle.missing")
                        .with_message("archive contains no rom-weaver-weave.json weave at its root")
                        .with_field("source", source.to_string_lossy().into_owned()),
                ));
            };
            (entry, bytes)
        };

        let archive_member = Some(member.name.clone());
        Ok(LoadedWeaveSource {
            bytes,
            kind: WeaveSourceKind::Archive,
            archive_format: Some(format_name),
            archive_member,
            archive_entries: entries,
            warnings,
        })
    }

    /// Find the archive entry a weave `path` value refers to.
    pub(super) fn find_weave_archive_entry<'entries>(
        entries: &'entries [RegularArchiveFileEntry],
        path: &str,
    ) -> Option<&'entries RegularArchiveFileEntry> {
        let wanted = normalize_entry_name(path);
        entries
            .iter()
            .find(|entry| normalize_entry_name(&entry.name) == wanted)
            .or_else(|| {
                entries
                    .iter()
                    .find(|entry| normalize_entry_name(&entry.name).eq_ignore_ascii_case(&wanted))
            })
    }

    /// Find the archive member that stands in for a weave `rom.path` the archive does not bundle,
    /// by content: the first regular member (archive order) whose size and every listed checksum
    /// match the weave's resolved rom checks. This skips patch members, MSU-1 members, and
    /// the weave JSON. Size-only (or absent) checks never bind.
    pub(super) fn find_weave_rom_by_checks(
        archive: &Path,
        loaded: &LoadedWeaveSource,
        weave: &RomWeaverWeave,
        context: &OperationContext,
    ) -> Result<Option<RegularArchiveFileEntry>> {
        let Some(rom) = &weave.rom else {
            return Ok(None);
        };
        let Some(checks) =
            resolve_weave_checks(weave, rom.checks.as_ref(), rom.checks_ref.as_deref())?
        else {
            return Ok(None);
        };
        let Some(format_name) = loaded.archive_format else {
            return Ok(None);
        };
        if checks.checksums.is_empty() {
            trace!("weave rom checks carry no checksum; not searching archive members by content");
            return Ok(None);
        }
        let algorithms = checks.checksums.keys().cloned().collect::<Vec<String>>();
        let patch_members = weave
            .patches
            .iter()
            .filter_map(|patch| patch.path.as_deref())
            .filter_map(|path| Self::find_weave_archive_entry(&loaded.archive_entries, path.trim()))
            .map(|entry| entry.index)
            .collect::<BTreeSet<usize>>();
        let msu1_members = weave
            .msu1
            .iter()
            .map(String::as_str)
            .collect::<BTreeSet<_>>();
        let mut found = None;
        for entry in &loaded.archive_entries {
            if loaded.archive_member.as_deref() == Some(entry.name.as_str()) {
                trace!(member = %entry.name, "skipping rom candidate: weave JSON member");
                continue;
            }
            if patch_members.contains(&entry.index) || msu1_members.contains(entry.name.as_str()) {
                trace!(member = %entry.name, "skipping rom candidate: patch or MSU-1 member");
                continue;
            }
            if let (Some(expected), Some(actual)) = (checks.size, entry.size)
                && expected != actual
            {
                trace!(member = %entry.name, expected, actual, "skipping rom candidate: size differs");
                continue;
            }
            // Hash the member straight from the archive stream: probing writes nothing to disk.
            debug!(member = %entry.name, "hashing rom candidate archive member");
            let hashed = with_regular_archive_file_entry_reader(
                archive,
                format_name,
                entry.index,
                &entry.name,
                |reader| {
                    let mut counted = CountingReader {
                        inner: reader,
                        bytes: 0,
                    };
                    let values = checksum_reader_values_with_progress(
                        &mut counted,
                        &algorithms,
                        context,
                        &mut |_| {},
                    )?;
                    Ok((counted.bytes, values.values))
                },
            );
            let (size, actual) = match hashed {
                Ok(hashed) => hashed,
                Err(error) => {
                    debug!(member = %entry.name, %error, "skipping rom candidate: cannot read");
                    continue;
                }
            };
            let matches = checks.size.is_none_or(|expected| expected == size)
                && checks.checksums.iter().all(|(algorithm, expected)| {
                    actual
                        .get(algorithm)
                        .is_some_and(|value| value.eq_ignore_ascii_case(expected))
                });
            if matches {
                debug!(member = %entry.name, "weave rom bound to archive member by checksum");
                found = Some(entry.clone());
                break;
            }
            trace!(member = %entry.name, size, "rom candidate checksums do not match");
        }
        Ok(found)
    }

    /// Extract one weave-referenced archive member below `extract_dir`,
    /// preserving its (validated-relative) archive path.
    pub(super) fn extract_weave_archive_member(
        archive: &Path,
        format_name: &str,
        entry: &RegularArchiveFileEntry,
        extract_dir: &Path,
    ) -> Result<PathBuf> {
        let target = weave_archive_target(entry, extract_dir)?;
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        // Recheck after creating parents; create_new also protects existing and
        // dangling-symlink leaf destinations atomically.
        weave_archive_target(entry, extract_dir)?;
        let mut outputs = WeaveOutputGuard::default();
        with_regular_archive_file_entry_reader(
            archive,
            format_name,
            entry.index,
            &entry.name,
            |reader| {
                let mut file = outputs.create(&target)?;
                io::copy(reader, &mut file)?;
                file.flush()?;
                Ok(())
            },
        )?;
        outputs.commit()?;
        trace!(
            archive = %archive.display(),
            member = %entry.name,
            target = %target.display(),
            "extracted weave-referenced archive member"
        );
        Ok(target)
    }
}

/// Validate the actual archive name, not only the manifest reference. Never
/// follow a symlink at the output root, within it, or at the destination leaf.
/// Ancestors of the user-supplied root may be platform aliases (e.g. macOS /tmp).
pub(super) fn weave_archive_target(
    entry: &RegularArchiveFileEntry,
    extract_dir: &Path,
) -> Result<PathBuf> {
    WeaveDestination {
        dir: extract_dir,
        overwrite: false,
    }
    .target(entry)
}

/// Where archive members are written, and whether they may replace files there.
#[derive(Clone, Copy)]
pub(super) struct WeaveDestination<'a> {
    pub(super) dir: &'a Path,
    pub(super) overwrite: bool,
}

impl WeaveDestination<'_> {
    /// The checked path of `entry`, as [`weave_archive_target`] describes.
    pub(super) fn target(&self, entry: &RegularArchiveFileEntry) -> Result<PathBuf> {
        checked_weave_target(entry, self.dir, self.overwrite)
    }
}

fn checked_weave_target(
    entry: &RegularArchiveFileEntry,
    extract_dir: &Path,
    overwrite: bool,
) -> Result<PathBuf> {
    let normalized = normalize_entry_name(&entry.name);
    let relative = Path::new(&normalized);
    if normalized.is_empty()
        || normalized.contains(':')
        || relative
            .components()
            .any(|part| !matches!(part, std::path::Component::Normal(_)))
    {
        return Err(weave_validation(
            "bundle.path.invalid",
            "weave archive member must have a safe relative path",
        ));
    }
    // Trailing separators and dots make symlink_metadata follow a root symlink.
    // Components remove those aliases while preserving parent traversal.
    let extract_dir: PathBuf = extract_dir.components().collect();
    let target = extract_dir.join(relative);
    let mut current = extract_dir;
    check_weave_destination(&current, false, overwrite)?;
    for component in relative.components() {
        current.push(component);
        check_weave_destination(&current, current == target, overwrite)?;
    }
    Ok(target)
}

fn check_weave_destination(path: &Path, leaf: bool, overwrite: bool) -> Result<()> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => Err(RomWeaverError::Validation(
            format!("refusing symlink weave output `{}`", path.display()),
        )),
        Ok(metadata) if leaf && metadata.is_dir() => Err(RomWeaverError::Validation(format!(
            "weave output `{}` is a directory",
            path.display()
        ))),
        Ok(_) if leaf && overwrite => Ok(()),
        Ok(_) if leaf => Err(RomWeaverError::coded(
            rom_weaver_core::ERROR_CODE_OUTPUT_EXISTS,
            format!(
                "refusing to overwrite existing weave output `{}` (pass --force to overwrite it)",
                path.display()
            ),
        )),
        Ok(metadata) if !metadata.is_dir() => Err(RomWeaverError::Validation(format!(
            "weave output parent is not a directory: `{}`",
            path.display()
        ))),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

/// Roll back only files this operation created, never pre-existing outputs.
/// Empty directories can remain after failure; extraction is not a filesystem
/// transaction against other processes concurrently changing directory entries.
#[derive(Default)]
pub(super) struct WeaveOutputGuard {
    paths: Vec<PathBuf>,
    /// Files `--force` replaces, kept as they were until [`Self::commit`].
    replacements: Vec<rom_weaver_core::StagedOutput>,
}

impl WeaveOutputGuard {
    pub(super) fn create(&mut self, target: &Path) -> Result<File> {
        let file = rom_weaver_core::create_extract_output_file(target, false)?;
        self.paths.push(target.to_path_buf());
        Ok(file)
    }

    /// Like [`Self::create`], but a file already at `target` is replaced on commit.
    pub(super) fn create_or_replace(&mut self, target: &Path) -> Result<File> {
        if fs::symlink_metadata(target).is_err() {
            return self.create(target);
        }
        let staged = rom_weaver_core::StagedOutput::new(target)?;
        tracing::debug!(target = %target.display(), staged = staged.is_staged(), "replacing weave output");
        let file = File::create(staged.path()).map_err(|error| {
            RomWeaverError::io_path(rom_weaver_core::IoOp::Create, target, error)
        })?;
        self.replacements.push(staged);
        Ok(file)
    }

    pub(super) fn commit(mut self) -> Result<()> {
        rom_weaver_core::StagedOutput::commit_all(std::mem::take(&mut self.replacements))?;
        self.paths.clear();
        Ok(())
    }
}

impl Drop for WeaveOutputGuard {
    fn drop(&mut self) {
        for path in self.paths.iter().rev() {
            let _ = fs::remove_file(path);
        }
    }
}

fn weave_too_large(label: &str, size: u64) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        rom_weaver_core::ValidationCodeError::new("bundle.parse")
            .with_message("weave exceeds the maximum supported size")
            .with_field("source", label.to_owned())
            .with_field("size", size)
            .with_field("limit", WEAVE_MAX_BYTES),
    )
}

fn read_weave_bytes_capped(reader: &mut dyn Read, label: &str) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(WEAVE_MAX_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > WEAVE_MAX_BYTES {
        return Err(weave_too_large(label, bytes.len() as u64));
    }
    Ok(bytes)
}

/// Counts the bytes read through it, so a streamed member's size is known without its metadata.
struct CountingReader<'reader> {
    inner: &'reader mut dyn Read,
    bytes: u64,
}

impl Read for CountingReader<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let read = self.inner.read(buf)?;
        self.bytes += read as u64;
        Ok(read)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(index: usize, name: &str) -> RegularArchiveFileEntry {
        RegularArchiveFileEntry {
            index,
            name: name.to_string(),
            size: None,
        }
    }

    #[test]
    fn find_weave_archive_entry_normalizes_and_falls_back_case_insensitively() {
        let entries = vec![entry(3, "./roms\\Game.BIN"), entry(7, "readme.txt")];

        assert_eq!(
            CliApp::find_weave_archive_entry(&entries, "roms/Game.BIN")
                .expect("normalized archive path should match")
                .index,
            3
        );
        assert_eq!(
            CliApp::find_weave_archive_entry(&entries, "ROMS/game.bin")
                .expect("archive path lookup should ignore case")
                .index,
            3
        );
        assert!(CliApp::find_weave_archive_entry(&entries, "roms/missing.bin").is_none());
    }
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn weave_output_guard_removes_only_new_files_on_failure() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        let existing = temp.path().join("existing");
        let created = temp.path().join("created");
        fs::write(&existing, b"keep").expect("existing file");
        {
            let mut guard = WeaveOutputGuard::default();
            guard
                .create(&created)
                .expect("new file")
                .write_all(b"partial")
                .expect("partial write");
            assert!(guard.create(&existing).is_err());
        }
        assert!(!created.exists());
        assert_eq!(fs::read(existing).expect("existing file"), b"keep");
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn weave_output_rejects_unsafe_archive_names() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        for name in ["../escape", "/absolute", "C:/drive", "a/../../escape", ""] {
            assert!(
                weave_archive_target(&entry(0, name), temp.path()).is_err(),
                "{name}"
            );
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn weave_output_accepts_dot_prefix_and_normalized_separators() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        assert_eq!(
            weave_archive_target(&entry(0, "./patches\\main.ips"), temp.path()).expect("safe path"),
            temp.path().join("patches/main.ips"),
        );
    }
}
