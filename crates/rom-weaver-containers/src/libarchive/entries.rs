use super::*;
use std::collections::BTreeMap;
use tracing::{debug, trace};

const REGULAR_ARCHIVE_READ_BLOCK_BYTES: usize = 2 * 1024 * 1024;

/// The last listing, keyed by source, format, length, and modification time. Planning and then
/// extracting one archive lists it twice, and listing a compressed tar decodes all of it.
type ListingKey = (std::path::PathBuf, String, u64, std::time::SystemTime);
static LAST_LISTING: std::sync::Mutex<Option<(ListingKey, Vec<RegularArchiveEntryMetadata>)>> =
    std::sync::Mutex::new(None);

fn listing_key(source: &Path, format_name: &str) -> Option<ListingKey> {
    let metadata = std::fs::metadata(source).ok()?;
    Some((
        source.to_path_buf(),
        format_name.to_string(),
        metadata.len(),
        metadata.modified().ok()?,
    ))
}
#[derive(Clone, Debug)]
pub struct RegularArchiveFileEntry {
    pub index: usize,
    pub name: String,
    pub size: Option<u64>,
}

#[derive(Clone, Debug)]
pub struct RegularArchiveEntryMetadata {
    pub index: usize,
    pub path: String,
    pub is_dir: bool,
    pub size: Option<u64>,
    // 7z solid-block (folder) index; `None` for every other format and for entries with no
    // stream. Extract chunking uses it to keep one solid block on one worker.
    pub solid_block: Option<u64>,
    // Decoder memory that solid block needs; `None` exactly when `solid_block` is.
    pub decoder_bytes: Option<u64>,
}

#[derive(Clone, Debug)]
pub struct RegularArchiveProbeSummary {
    pub entries_total: usize,
    pub files: usize,
    pub directories: usize,
    pub archive_bytes: u64,
    pub logical_bytes: u64,
}

#[derive(Clone, Copy, Debug)]
pub enum RegularArchiveProbeFormat {
    Zip,
    SevenZ,
    Rar,
    Tar,
}

pub enum SelectedRegularArchiveEntry<'a> {
    Directory {
        entry: RegularArchiveEntryMetadata,
    },
    File {
        entry: RegularArchiveEntryMetadata,
        reader: &'a mut dyn Read,
    },
}
pub fn list_regular_archive_file_entries(
    source: &Path,
    format_name: &str,
) -> Result<Vec<RegularArchiveFileEntry>> {
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<Vec<RegularArchiveFileEntry>> {
        let mut entries = Vec::new();
        let mut index = 0usize;

        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} list failed while reading entry {index}"),
            )
        })? {
            if entry.is_file() {
                let entry_path = entry.pathname().map_err(|error| {
                    entry_read_error(
                        error,
                        format!("{format_name} list failed while decoding entry {index}"),
                    )
                })?;
                // Legacy ZIP directories may still end in `\`; libarchive only rewrites flagged names.
                let is_dir_name = entry_path.ends_with('\\');
                if let Some(name) = normalize_archive_name(&entry_path).filter(|_| !is_dir_name) {
                    entries.push(RegularArchiveFileEntry {
                        index,
                        name,
                        size: entry.size(),
                    });
                }
            }
            index = index.saturating_add(1);
        }

        Ok(entries)
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(entries), Ok(())) => Ok(entries),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}

pub fn probe_regular_archive_format(
    source: &Path,
    format_name: &str,
    expected: RegularArchiveProbeFormat,
) -> Result<bool> {
    Ok(regular_archive_format_matches(
        detect_regular_archive_format(source, format_name)?,
        expected,
    ))
}

/// Probe confidence for a libarchive "regular" format, distinguishing a clean
/// miss from a format that matched but could not be fully read.
///
/// `Signature` means this format owns the file; `Extension` leaves it to a
/// weaker (e.g. extension-only) match. Beyond a clean match, two damaged cases
/// still report `Signature` so the file is handled by its real format and a
/// corrupt archive surfaces an error instead of being silently handed to a
/// weaker single-codec handler that would emit raw, undecoded bytes:
///
///   * libarchive opened the file and chose a format, but reading the first
///     header failed (corrupt data, or a split volume whose data is seeked
///     past) - reported as `Signature` only when the chosen format is the one
///     being probed, so a 7z volume probed as zip is not misclaimed.
///   * opening failed outright because a nested decompression filter decoded
///     into corrupt data (e.g. a damaged xz stream inside a gzip wrapper),
///     where no format is chosen yet - reported as `Signature` for the
///     compression-wrapper format. libarchive 3.8.12 surfaces this at open
///     time for small streams, where 3.8.7 only reached it during extraction.
pub fn probe_regular_archive_confidence(
    source: &Path,
    format_name: &str,
    expected: RegularArchiveProbeFormat,
) -> rom_weaver_core::ProbeConfidence {
    let mut reader = match open_regular_archive_reader(source, format_name) {
        Ok(reader) => reader,
        Err(error) => {
            // Open failed before libarchive chose a format. A clean "not this
            // format" miss (or a storage/allocation problem any handler would
            // hit) is left to a weaker handler. Anything else coded as a read
            // failure means a filter in this format's chain engaged and the
            // payload could not be decoded - a corrupt or incomplete instance
            // of this format - so claim it and let the handler surface the
            // error, rather than ceding to a single-codec handler that would
            // write out the raw, undecoded bytes with a success exit code.
            return if open_error_is_format_miss(&error) {
                rom_weaver_core::ProbeConfidence::Extension
            } else {
                rom_weaver_core::ProbeConfidence::Signature
            };
        }
    };
    // Read the first header so libarchive commits to a format; the entry data
    // itself is not needed. A clean match and a damaged archive of this format
    // both report Signature; a different format (or none) is left to its own
    // handler.
    let _ = reader.next_entry();
    if regular_archive_format_matches(reader.format(), expected) {
        rom_weaver_core::ProbeConfidence::Signature
    } else {
        rom_weaver_core::ProbeConfidence::Extension
    }
}

/// True when an open failure is a clean "not this format" miss (or a storage or
/// allocation problem any handler would hit), rather than a decode failure that
/// means a corrupt instance of this format. libarchive reports a miss with the
/// fixed strings "Unrecognized archive format" / "No formats registered"; a
/// read failure with any other message (e.g. "Corrupted input data",
/// "Insufficient compressed data", a filter decompression or truncation error)
/// means this format's filter chain engaged on data it could not decode.
/// Storage and out-of-memory failures carry their own error codes, so they are
/// treated as misses here and left to the normal error path.
fn open_error_is_format_miss(error: &RomWeaverError) -> bool {
    if error.code() != Some(rom_weaver_core::ERROR_CODE_ARCHIVE_READ_FAILED) {
        return true;
    }
    let message = error.to_string();
    message.contains("Unrecognized archive format") || message.contains("No formats registered")
}

pub fn probe_regular_archive(
    source: &Path,
    format_name: &str,
) -> Result<RegularArchiveProbeSummary> {
    trace!(
        format = format_name,
        source = %source.display(),
        "regular archive probe start"
    );
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<RegularArchiveProbeSummary> {
        let mut summary = RegularArchiveProbeSummary {
            entries_total: 0,
            files: 0,
            directories: 0,
            archive_bytes: fs::metadata(source)?.len(),
            logical_bytes: 0,
        };
        let mut index = 0usize;

        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} probe failed while reading entry {index}"),
            )
        })? {
            let entry_path = entry.pathname().map_err(|error| {
                entry_read_error(
                    error,
                    format!("{format_name} probe failed while decoding entry {index}"),
                )
            })?;
            if normalize_archive_name_relaxed(&entry_path).is_empty() {
                index = index.saturating_add(1);
                continue;
            }

            summary.entries_total = summary.entries_total.saturating_add(1);
            if entry.is_dir() || entry_path.ends_with('\\') {
                summary.directories = summary.directories.saturating_add(1);
            } else {
                summary.files = summary.files.saturating_add(1);
                if let Some(size) = entry.size() {
                    summary.logical_bytes = summary.logical_bytes.saturating_add(size);
                }
            }
            index = index.saturating_add(1);
        }

        trace!(
            format = format_name,
            entries = summary.entries_total,
            files = summary.files,
            directories = summary.directories,
            archive_bytes = summary.archive_bytes,
            logical_bytes = summary.logical_bytes,
            "regular archive probe result"
        );
        Ok(summary)
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(summary), Ok(())) => Ok(summary),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}

pub fn list_regular_archive_entries(
    source: &Path,
    format_name: &str,
) -> Result<Vec<RegularArchiveEntryMetadata>> {
    let key = listing_key(source, format_name);
    if let Some(key) = &key
        && let Ok(cache) = LAST_LISTING.lock()
        && let Some((cached_key, entries)) = cache.as_ref()
        && cached_key == key
    {
        trace!(format = format_name, source = %source.display(), "regular archive list reused");
        return Ok(entries.clone());
    }
    let entries = list_regular_archive_entries_uncached(source, format_name)?;
    if let Some(key) = key
        && let Ok(mut cache) = LAST_LISTING.lock()
    {
        *cache = Some((key, entries.clone()));
    }
    Ok(entries)
}

fn list_regular_archive_entries_uncached(
    source: &Path,
    format_name: &str,
) -> Result<Vec<RegularArchiveEntryMetadata>> {
    trace!(
        format = format_name,
        source = %source.display(),
        "regular archive list start"
    );
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<Vec<RegularArchiveEntryMetadata>> {
        let mut entries = Vec::new();
        let mut index = 0usize;

        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} list failed while reading entry {index}"),
            )
        })? {
            let entry_path = entry.pathname().map_err(|error| {
                entry_read_error(
                    error,
                    format!("{format_name} list failed while decoding entry {index}"),
                )
            })?;
            entries.push(RegularArchiveEntryMetadata {
                index,
                is_dir: entry.is_dir() || entry_path.ends_with('/') || entry_path.ends_with('\\'),
                solid_block: entry.solid_block(),
                decoder_bytes: entry.decoder_bytes(),
                path: entry_path,
                size: entry.size(),
            });
            index = index.saturating_add(1);
        }

        trace!(
            format = format_name,
            entries = entries.len(),
            "regular archive list result"
        );
        Ok(entries)
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(entries), Ok(())) => Ok(entries),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}

pub fn visit_selected_regular_archive_entries<F>(
    source: &Path,
    format_name: &str,
    selected_indices: &BTreeSet<usize>,
    visit_entry: F,
) -> Result<usize>
where
    F: FnMut(SelectedRegularArchiveEntry<'_>) -> Result<()>,
{
    if selected_indices.is_empty() {
        return Ok(0);
    }
    let reader = open_regular_archive_reader(source, format_name)?;
    visit_selected_regular_archive_entries_with_reader(
        reader,
        format_name,
        selected_indices,
        visit_entry,
    )
}

fn visit_selected_regular_archive_entries_with_reader<F>(
    mut reader: ReadArchive,
    format_name: &str,
    selected_indices: &BTreeSet<usize>,
    mut visit_entry: F,
) -> Result<usize>
where
    F: FnMut(SelectedRegularArchiveEntry<'_>) -> Result<()>,
{
    trace!(
        format = format_name,
        selected = selected_indices.len(),
        "regular archive visit-selected start"
    );
    let result = (|| -> Result<usize> {
        let mut index = 0usize;
        let mut matched = 0usize;

        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} extract failed while reading entry {index}"),
            )
        })? {
            if !selected_indices.contains(&index) {
                index = index.saturating_add(1);
                continue;
            }

            let entry_path = entry.pathname().map_err(|error| {
                entry_read_error(
                    error,
                    format!("{format_name} extract failed while decoding entry {index}"),
                )
            })?;
            let entry_info = RegularArchiveEntryMetadata {
                index,
                is_dir: entry.is_dir() || entry_path.ends_with('/') || entry_path.ends_with('\\'),
                solid_block: entry.solid_block(),
                decoder_bytes: entry.decoder_bytes(),
                path: entry_path,
                size: entry.size(),
            };
            trace!(
                format = format_name,
                index = entry_info.index,
                name = %entry_info.path,
                is_dir = entry_info.is_dir,
                size = entry_info.size.unwrap_or(0),
                "regular archive visit entry"
            );

            if entry_info.is_dir {
                visit_entry(SelectedRegularArchiveEntry::Directory { entry: entry_info })?;
            } else {
                let mut entry_reader = entry.into_reader();
                visit_entry(SelectedRegularArchiveEntry::File {
                    entry: entry_info,
                    reader: &mut entry_reader,
                })?;
            }

            matched = matched.saturating_add(1);
            if matched == selected_indices.len() {
                break;
            }
            index = index.saturating_add(1);
        }

        Ok(matched)
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(count), Ok(())) => Ok(count),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}

/// Read at most `max_len` leading bytes of each file entry that `entry_key` maps to a key, in
/// one forward pass that stops once `expected` keys are filled. Nothing is extracted to disk and
/// an entry whose data cannot be read is skipped, so one unreadable entry never hides the rest.
pub fn read_regular_archive_entry_prefixes<F>(
    source: &Path,
    format_name: &str,
    expected: usize,
    max_len: usize,
    entry_key: F,
) -> Result<BTreeMap<String, Vec<u8>>>
where
    F: Fn(&str) -> Option<String>,
{
    trace!(
        format = format_name,
        source = %source.display(),
        expected,
        max_len,
        "regular archive prefix read start"
    );
    let mut prefixes = BTreeMap::new();
    if expected == 0 || max_len == 0 {
        return Ok(prefixes);
    }
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<()> {
        let mut index = 0usize;
        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} prefix read failed while reading entry {index}"),
            )
        })? {
            index = index.saturating_add(1);
            if !entry.is_file() {
                continue;
            }
            let Ok(entry_path) = entry.pathname() else {
                continue;
            };
            let Some(key) = entry_key(&entry_path).filter(|key| !prefixes.contains_key(key)) else {
                continue;
            };
            match rom_weaver_core::read_up_to(entry.into_reader(), max_len) {
                Ok(bytes) => {
                    trace!(
                        format = format_name,
                        entry = %key,
                        bytes = bytes.len(),
                        "regular archive prefix read entry"
                    );
                    prefixes.insert(key, bytes);
                }
                Err(error) => {
                    trace!(
                        format = format_name,
                        entry = %key,
                        error = %error,
                        "regular archive prefix read skipped an unreadable entry"
                    );
                }
            }
            if prefixes.len() == expected {
                break;
            }
        }
        Ok(())
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(()), Ok(())) => Ok(prefixes),
        (Err(error), _) => Err(error),
        (Ok(()), Err(error)) => Err(error),
    }
}

pub fn with_regular_archive_file_entry_reader<T, F>(
    source: &Path,
    format_name: &str,
    expected_index: usize,
    expected_name: &str,
    read_entry: F,
) -> Result<T>
where
    F: FnOnce(&mut dyn Read) -> Result<T>,
{
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<T> {
        let mut index = 0usize;

        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} read failed while reading entry {index}"),
            )
        })? {
            if index != expected_index {
                index = index.saturating_add(1);
                continue;
            }

            if !entry.is_file() {
                return Err(RomWeaverError::Validation(format!(
                    "{format_name} entry `{expected_name}` is no longer a file entry"
                )));
            }

            let entry_path = entry.pathname().map_err(|error| {
                entry_read_error(
                    error,
                    format!("{format_name} read failed while decoding entry {index}"),
                )
            })?;
            let entry_name = normalize_archive_name(&entry_path).ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "{format_name} read failed because entry {index} could not be normalized"
                ))
            })?;
            if entry_name != expected_name {
                return Err(RomWeaverError::Validation(format!(
                    "{format_name} entry changed while reading: expected `{expected_name}`, found `{entry_name}`"
                )));
            }

            let mut entry_reader = entry.into_reader();
            return read_entry(&mut entry_reader);
        }

        Err(RomWeaverError::Validation(format!(
            "{format_name} entry `{expected_name}` was not found"
        )))
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(value), Ok(())) => Ok(value),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}
/// List the archives stored in the file entries `member_key` maps to a key, in one forward pass
/// that stops once `expected` keys are seen: each member's data is streamed into a second reader,
/// and `visitor` decides per inner entry whether to read at most `max_len` leading bytes or to
/// stop that member's listing. Inner directories end with `/`. Nothing is extracted. A member whose
/// key is duplicated or whose data cannot be safely listed without seeking is left out of the result.
pub fn read_nested_regular_archive_entry_prefixes(
    source: &Path,
    format_name: &str,
    member_key: &dyn Fn(&str) -> Option<String>,
    expected: usize,
    max_len: usize,
    visitor: &rom_weaver_core::NestedEntryVisitor<'_>,
) -> Result<BTreeMap<String, rom_weaver_core::NestedArchiveListing>> {
    trace!(
        format = format_name,
        source = %source.display(),
        expected,
        max_len,
        "nested archive prefix read start"
    );
    let mut listings = BTreeMap::new();
    if expected == 0 {
        return Ok(listings);
    }
    // A name-keyed listing MUST NOT decide for distinct payloads extracted to the same path.
    let mut unique = std::collections::BTreeSet::new();
    let mut ambiguous = std::collections::BTreeSet::new();
    for entry in list_regular_archive_entries(source, format_name)? {
        if !entry.is_dir
            && let Some(key) = member_key(&entry.path)
            && !unique.insert(key.clone())
        {
            ambiguous.insert(key);
        }
    }
    if !ambiguous.is_empty() {
        trace!(
            format = format_name,
            members = ambiguous.len(),
            "nested archive prefix read omitted ambiguous member names"
        );
    }
    unique.retain(|key| !ambiguous.contains(key));
    let expected = expected.min(unique.len());
    if expected == 0 {
        return Ok(listings);
    }
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<()> {
        let mut seen = std::collections::BTreeSet::new();
        let mut index = 0usize;
        while let Some(entry) = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} nested read failed while reading entry {index}"),
            )
        })? {
            index = index.saturating_add(1);
            if !entry.is_file() {
                continue;
            }
            let Some(key) = entry
                .pathname()
                .ok()
                .and_then(|path| member_key(&path))
                .filter(|key| unique.contains(key) && !seen.contains(key))
            else {
                continue;
            };
            seen.insert(key.clone());
            let mut member = entry.into_reader();
            match with_streamed_regular_archive(
                &mut member,
                64 * 1024,
                &format!("{format_name} nested archive read"),
                max_len,
                visitor,
            ) {
                Ok(listing) => {
                    trace!(
                        format = format_name,
                        member = %key,
                        entries = listing.entries.len(),
                        stopped = listing.stopped,
                        "nested archive prefix read member"
                    );
                    let end_pass = listing.stopped && visitor.end_pass_on_stop;
                    listings.insert(key, listing);
                    if end_pass {
                        break;
                    }
                }
                Err(error) => {
                    debug!(
                        format = format_name,
                        member = %key,
                        %error,
                        "nested archive could not be streamed; the member must be extracted"
                    );
                }
            }
            if seen.len() == expected {
                break;
            }
        }
        Ok(())
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(()), Ok(())) => Ok(listings),
        (Err(error), _) => Err(error),
        (Ok(()), Err(error)) => Err(error),
    }
}

fn open_regular_archive_reader(source: &Path, format_name: &str) -> Result<ReadArchive> {
    let mut reader = ReadArchive::new(&format!("{format_name} archive reader allocation failed"))?;
    reader.support_regular_archives(&format!("{format_name} archive setup failed"))?;
    reader.open_filename(
        source,
        "archive source",
        REGULAR_ARCHIVE_READ_BLOCK_BYTES,
        &format!("{format_name} archive is invalid"),
    )?;
    Ok(reader)
}

fn close_regular_archive_reader(reader: ReadArchive, format_name: &str) -> Result<()> {
    reader.close(
        &format!("{format_name} archive close failed"),
        &format!("{format_name} archive release failed"),
    )
}

fn detect_regular_archive_format(source: &Path, format_name: &str) -> Result<i32> {
    let mut reader = open_regular_archive_reader(source, format_name)?;
    let result = (|| -> Result<i32> {
        let _ = reader.next_entry().map_err(|error| {
            entry_read_error(
                error,
                format!("{format_name} probe failed while reading header"),
            )
        })?;
        Ok(reader.format())
    })();

    match (result, close_regular_archive_reader(reader, format_name)) {
        (Ok(format), Ok(())) => Ok(format),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}

fn regular_archive_format_matches(format: i32, expected: RegularArchiveProbeFormat) -> bool {
    let base_format = format & ARCHIVE_FORMAT_BASE_MASK;
    match expected {
        RegularArchiveProbeFormat::Zip => base_format == ARCHIVE_FORMAT_ZIP,
        RegularArchiveProbeFormat::SevenZ => base_format == ARCHIVE_FORMAT_7ZIP,
        RegularArchiveProbeFormat::Rar => {
            base_format == ARCHIVE_FORMAT_RAR || base_format == ARCHIVE_FORMAT_RAR_V5
        }
        RegularArchiveProbeFormat::Tar => base_format == ARCHIVE_FORMAT_TAR,
    }
}

fn normalize_archive_name(name: &str) -> Option<String> {
    let normalized = name.trim().replace('\\', "/");
    if normalized.starts_with('/') {
        return None;
    }

    let mut parts = Vec::new();
    for segment in normalized.split('/') {
        let segment = segment.trim();
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return None;
        }
        parts.push(segment);
    }

    (!parts.is_empty()).then(|| parts.join("/"))
}

fn normalize_archive_name_relaxed(name: &str) -> String {
    name.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_matches('/')
        .to_string()
}

#[cfg(test)]
#[path = "../../tests/unit/libarchive_entries.rs"]
mod tests;

/// An entry read or decode failure as an archive read error. A coded libarchive
/// failure carried inside the `io::Error` keeps its code (storage failures stay
/// storage failures).
fn entry_read_error(error: io::Error, context: String) -> RomWeaverError {
    match error.downcast::<RomWeaverError>() {
        Ok(RomWeaverError::Cancelled) => RomWeaverError::Cancelled,
        Ok(inner) => inner.with_context(
            context,
            Some(rom_weaver_core::ERROR_CODE_ARCHIVE_READ_FAILED),
        ),
        Err(error) => RomWeaverError::coded(
            rom_weaver_core::ERROR_CODE_ARCHIVE_READ_FAILED,
            format!("{context}: {error}"),
        ),
    }
}
