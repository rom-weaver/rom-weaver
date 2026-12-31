use std::ffi::c_void;
use std::fs::File;
use std::{
    collections::BTreeSet,
    ffi::{CStr, CString},
    fs,
    io::{self, Read, Write},
    path::Path,
    ptr::{self, NonNull},
};

use rom_weaver_core::{Result, RomWeaverError};

mod deflate64;
pub mod sys;

#[cfg(windows)]
use sys::archive_entry_copy_pathname_w;
#[cfg(not(windows))]
use sys::archive_entry_set_pathname;
use sys::{
    ARCHIVE_EOF, ARCHIVE_FILTER_BZIP2, ARCHIVE_FILTER_GZIP, ARCHIVE_FILTER_LZ4, ARCHIVE_FILTER_XZ,
    ARCHIVE_FILTER_ZSTD, ARCHIVE_FORMAT_7ZIP, ARCHIVE_FORMAT_BASE_MASK, ARCHIVE_FORMAT_RAR,
    ARCHIVE_FORMAT_RAR_V5, ARCHIVE_FORMAT_TAR, ARCHIVE_FORMAT_ZIP, ARCHIVE_OK, ARCHIVE_WARN,
    archive, archive_entry, archive_entry_filetype, archive_entry_pathname,
    archive_entry_pathname_utf8, archive_entry_size, archive_entry_size_is_set, archive_errno,
    archive_error_string, archive_filter_code, archive_format, archive_read_close,
    archive_read_data, archive_read_free, archive_read_new, archive_read_next_header,
    archive_read_support_filter_bzip2, archive_read_support_filter_compress,
    archive_read_support_filter_gzip, archive_read_support_filter_lz4,
    archive_read_support_filter_lzip, archive_read_support_filter_lzma,
    archive_read_support_filter_rpm, archive_read_support_filter_uu,
    archive_read_support_filter_xz, archive_read_support_filter_zstd,
    archive_read_support_format_7zip, archive_read_support_format_ar,
    archive_read_support_format_cab, archive_read_support_format_cpio,
    archive_read_support_format_empty, archive_read_support_format_iso9660,
    archive_read_support_format_lha, archive_read_support_format_mtree,
    archive_read_support_format_rar, archive_read_support_format_rar5,
    archive_read_support_format_tar, archive_read_support_format_warc,
    archive_read_support_format_zip,
};
use sys::{
    archive_entry_free, archive_entry_new2, archive_entry_set_filetype, archive_entry_set_perm,
    archive_entry_set_size, archive_write_add_filter_none, archive_write_close, archive_write_data,
    archive_write_fail, archive_write_finish_entry, archive_write_free, archive_write_header,
    archive_write_new, archive_write_open, archive_write_set_bytes_in_last_block,
    archive_write_set_filter_option, archive_write_set_format_7zip,
    archive_write_set_format_7zip_progress_callback, archive_write_set_format_7zip_size_hint,
    archive_write_set_format_option, archive_write_set_format_zip,
};
#[cfg(feature = "libarchive-write-extra")]
use sys::{
    archive_write_add_filter_bzip2, archive_write_add_filter_gzip, archive_write_add_filter_xz,
    archive_write_add_filter_zstd, archive_write_set_format_pax_restricted,
    archive_write_set_format_raw,
};

#[cfg(any(not(windows), test))]
use ffi::path_to_cstring;
#[cfg(any(not(windows), test))]
use std::borrow::Cow;

mod entries;
mod ffi;
mod legacy_pathname;
mod read;
mod write;

pub(crate) use ffi::{
    check_free_status, check_status_for_ptr, error_from_archive, read_error_from_archive,
};

pub use entries::{
    RegularArchiveEntryMetadata, RegularArchiveFileEntry, RegularArchiveProbeFormat,
    RegularArchiveProbeSummary, SelectedRegularArchiveEntry, list_regular_archive_entries,
    list_regular_archive_file_entries, probe_regular_archive, probe_regular_archive_confidence,
    probe_regular_archive_format, read_nested_regular_archive_entry_prefixes,
    read_regular_archive_entry_prefixes, visit_selected_regular_archive_entries,
    with_regular_archive_file_entry_reader,
};
pub(crate) use read::with_streamed_regular_archive;
pub use read::{ReadArchive, ReadFilter, with_raw_stream_reader};
pub use write::{EntryFileType, EntrySpec, WriteArchive, WriteFilter, WriteFormat};

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        collections::{BTreeMap, BTreeSet},
        fs,
        path::{Path, PathBuf},
        time::{SystemTime, UNIX_EPOCH},
    };

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(tag: &str) -> Result<Self> {
            let mut path = std::env::temp_dir();
            let timestamp_nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(|error| {
                    RomWeaverError::Validation(format!(
                        "failed to compute test timestamp for `{tag}`: {error}"
                    ))
                })?
                .as_nanos();
            path.push(format!(
                "rom-weaver-libarchive-{tag}-{}-{timestamp_nanos}",
                std::process::id()
            ));
            fs::create_dir_all(&path)?;
            Ok(Self { path })
        }

        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn create_zip_fixture(path: &Path) -> Result<()> {
        let mut archive = WriteArchive::new("zip fixture create failed")?;
        archive.set_format(WriteFormat::Zip, "zip fixture format failed")?;
        archive.add_filter(WriteFilter::None, "zip fixture filter failed")?;
        archive.open_filename(path, "zip fixture output", "zip fixture open failed")?;

        archive.start_entry(
            EntrySpec {
                pathname: "dir/",
                file_type: EntryFileType::Directory,
                perm: 0o755,
                size: 0,
            },
            "zip fixture start directory failed",
        )?;
        archive.finish_entry("zip fixture finish directory failed")?;

        let file_payload = b"hello";
        archive.start_entry(
            EntrySpec {
                pathname: "dir/file.txt",
                file_type: EntryFileType::Regular,
                perm: 0o644,
                size: file_payload.len() as u64,
            },
            "zip fixture start file failed",
        )?;
        archive.write_data_all(file_payload, "zip fixture write file failed")?;
        archive.finish_entry("zip fixture finish file failed")?;

        let top_payload = [1_u8, 2_u8, 3_u8];
        archive.start_entry(
            EntrySpec {
                pathname: "./top.bin",
                file_type: EntryFileType::Regular,
                perm: 0o644,
                size: top_payload.len() as u64,
            },
            "zip fixture start top file failed",
        )?;
        archive.write_data_all(&top_payload, "zip fixture write top file failed")?;
        archive.finish_entry("zip fixture finish top file failed")?;

        archive.close("zip fixture close failed", "zip fixture release failed")
    }

    fn normalize_relaxed(name: &str) -> String {
        name.trim()
            .replace('\\', "/")
            .trim_start_matches("./")
            .trim_matches('/')
            .to_string()
    }

    fn run_with_large_stack(
        label: &str,
        test_fn: impl FnOnce() -> Result<()> + Send + 'static,
    ) -> Result<()> {
        std::thread::Builder::new()
            .name(format!("libarchive-test-{label}"))
            .stack_size(8 * 1024 * 1024)
            .spawn(test_fn)
            .map_err(|error| {
                RomWeaverError::Validation(format!(
                    "failed to spawn `{label}` test thread: {error}"
                ))
            })?
            .join()
            .map_err(|_| RomWeaverError::Validation(format!("`{label}` test thread panicked")))?
    }

    #[test]
    fn probe_regular_archive_format_detects_zip() -> Result<()> {
        run_with_large_stack("probe", || {
            let temp_dir = TempDir::new("probe")?;
            let source = temp_dir.path().join("fixture.zip");
            create_zip_fixture(&source)?;

            assert!(probe_regular_archive_format(
                &source,
                "zip",
                RegularArchiveProbeFormat::Zip
            )?);
            assert!(!probe_regular_archive_format(
                &source,
                "zip",
                RegularArchiveProbeFormat::Tar
            )?);
            Ok(())
        })
    }

    #[test]
    fn listing_a_rewritten_archive_reads_it_again() -> Result<()> {
        run_with_large_stack("list-rewrite", || {
            let temp_dir = TempDir::new("list-rewrite")?;
            let source = temp_dir.path().join("fixture.zip");
            create_zip_fixture(&source)?;
            assert_eq!(list_regular_archive_entries(&source, "zip")?.len(), 3);
            assert_eq!(list_regular_archive_entries(&source, "zip")?.len(), 3);

            let mut archive = WriteArchive::new("zip rewrite create failed")?;
            archive.set_format(WriteFormat::Zip, "zip rewrite format failed")?;
            archive.add_filter(WriteFilter::None, "zip rewrite filter failed")?;
            archive.open_filename(&source, "zip rewrite output", "zip rewrite open failed")?;
            archive.start_entry(
                EntrySpec {
                    pathname: "only.bin",
                    file_type: EntryFileType::Regular,
                    perm: 0o644,
                    size: 1,
                },
                "zip rewrite start failed",
            )?;
            archive.write_data_all(b"x", "zip rewrite write failed")?;
            archive.finish_entry("zip rewrite finish failed")?;
            archive.close("zip rewrite close failed", "zip rewrite release failed")?;

            let entries = list_regular_archive_entries(&source, "zip")?;
            assert_eq!(
                entries.len(),
                1,
                "a rewritten archive MUST NOT reuse the old listing"
            );
            assert_eq!(entries[0].path, "only.bin");
            Ok(())
        })
    }

    #[test]
    fn probe_and_list_regular_archive_entries_report_expected_values() -> Result<()> {
        run_with_large_stack("probe-list", || {
            let temp_dir = TempDir::new("probe-list")?;
            let source = temp_dir.path().join("fixture.zip");
            create_zip_fixture(&source)?;

            let summary = probe_regular_archive(&source, "zip")?;
            assert_eq!(summary.entries_total, 3);
            assert_eq!(summary.files, 2);
            assert_eq!(summary.directories, 1);
            assert_eq!(summary.logical_bytes, 8);
            assert!(summary.archive_bytes > 0);

            let entries = list_regular_archive_entries(&source, "zip")?;
            assert_eq!(entries.len(), 3);

            let normalized = entries
                .iter()
                .map(|entry| normalize_relaxed(&entry.path))
                .collect::<Vec<_>>();
            assert!(normalized.contains(&"dir".to_string()));
            assert!(normalized.contains(&"dir/file.txt".to_string()));
            assert!(normalized.contains(&"top.bin".to_string()));

            let directory = entries
                .iter()
                .find(|entry| normalize_relaxed(&entry.path) == "dir")
                .ok_or_else(|| {
                    RomWeaverError::Validation("zip fixture missing `dir` directory entry".into())
                })?;
            assert!(directory.is_dir);
            Ok(())
        })
    }

    #[test]
    fn visit_selected_regular_archive_entries_reads_selected_payloads() -> Result<()> {
        run_with_large_stack("visit-selected", || {
            let temp_dir = TempDir::new("visit-selected")?;
            let source = temp_dir.path().join("fixture.zip");
            create_zip_fixture(&source)?;

            let entries = list_regular_archive_entries(&source, "zip")?;
            let entry_index_by_name = entries
                .iter()
                .map(|entry| (normalize_relaxed(&entry.path), entry.index))
                .collect::<BTreeMap<_, _>>();

            let selected_indices = [
                *entry_index_by_name.get("dir").ok_or_else(|| {
                    RomWeaverError::Validation("zip fixture missing `dir` entry index".into())
                })?,
                *entry_index_by_name.get("dir/file.txt").ok_or_else(|| {
                    RomWeaverError::Validation(
                        "zip fixture missing `dir/file.txt` entry index".into(),
                    )
                })?,
            ]
            .into_iter()
            .collect::<BTreeSet<_>>();

            let mut seen_directories = Vec::new();
            let mut seen_files = BTreeMap::new();
            let matched = visit_selected_regular_archive_entries(
                &source,
                "zip",
                &selected_indices,
                |selected| {
                    match selected {
                        SelectedRegularArchiveEntry::Directory { entry } => {
                            seen_directories.push(normalize_relaxed(&entry.path));
                        }
                        SelectedRegularArchiveEntry::File { entry, reader } => {
                            let mut bytes = Vec::new();
                            reader.read_to_end(&mut bytes).map_err(|error| {
                                RomWeaverError::Validation(format!(
                                    "zip fixture read failed for `{}`: {error}",
                                    entry.path
                                ))
                            })?;
                            seen_files.insert(normalize_relaxed(&entry.path), bytes);
                        }
                    }
                    Ok(())
                },
            )?;

            assert_eq!(matched, 2);
            assert_eq!(seen_directories, vec!["dir".to_string()]);
            assert_eq!(seen_files.get("dir/file.txt"), Some(&b"hello".to_vec()));
            assert!(!seen_files.contains_key("top.bin"));
            Ok(())
        })
    }

    // --- Error-code translation (ffi.rs) ---------------------------------

    #[test]
    fn path_to_cstring_accepts_a_normal_path() {
        let cstring = path_to_cstring(Path::new("archive.zip"), "test path").unwrap();
        assert_eq!(cstring.as_bytes(), b"archive.zip");
    }

    #[test]
    fn path_to_cstring_rejects_interior_nul_byte() {
        #[cfg(unix)]
        {
            use std::{ffi::OsStr, os::unix::ffi::OsStrExt};
            let bytes = b"bad\0name.zip";
            let path = Path::new(OsStr::from_bytes(bytes));
            let err = path_to_cstring(path, "test path").unwrap_err();
            assert!(matches!(err, RomWeaverError::Validation(_)));
            assert!(err.to_string().contains("interior NUL byte"));
        }
    }

    #[test]
    fn check_status_ok_and_warn_are_success() {
        // ARCHIVE_OK and ARCHIVE_WARN both resolve to Ok without needing a
        // live archive pointer to format an error message from.
        assert!(check_free_status(ARCHIVE_OK, "ok status").is_ok());
        assert!(check_free_status(ARCHIVE_WARN, "warn status").is_ok());
    }

    #[test]
    fn check_free_status_translates_a_non_ok_status_to_validation_error() {
        let err = check_free_status(-30 /* ARCHIVE_FATAL */, "free failed").unwrap_err();
        assert!(matches!(err, RomWeaverError::Validation(_)));
        let message = err.to_string();
        assert!(message.contains("free failed"));
        assert!(message.contains("-30"));
    }

    #[test]
    fn read_archive_open_filename_translates_missing_file_error() -> Result<()> {
        run_with_large_stack("missing-file", || {
            let temp_dir = TempDir::new("missing-file")?;
            let missing = temp_dir.path().join("does-not-exist.zip");

            let mut reader = ReadArchive::new("reader alloc")?;
            reader.support_regular_archives("reader setup")?;
            let err = reader
                .open_filename(&missing, "archive source", 2 * 1024 * 1024, "open failed")
                .unwrap_err();
            assert_eq!(
                err.code(),
                Some(rom_weaver_core::ERROR_CODE_ARCHIVE_STORAGE_FAILED)
            );
            assert!(err.to_string().contains("open failed"));
            Ok(())
        })
    }

    #[test]
    fn list_regular_archive_entries_rejects_a_truncated_archive() -> Result<()> {
        run_with_large_stack("truncated", || {
            let temp_dir = TempDir::new("truncated")?;
            let source = temp_dir.path().join("fixture.zip");
            create_zip_fixture(&source)?;

            // Cut the valid zip down to its first few bytes: not a
            // recognizable header, so listing must fail cleanly rather than
            // panic on a partially-decoded structure.
            let truncated_bytes = fs::read(&source)?;
            fs::write(&source, &truncated_bytes[..truncated_bytes.len().min(8)])?;

            let err = list_regular_archive_entries(&source, "zip").unwrap_err();
            assert_eq!(
                err.code(),
                Some(rom_weaver_core::ERROR_CODE_ARCHIVE_READ_FAILED)
            );

            let probe_err =
                probe_regular_archive_format(&source, "zip", RegularArchiveProbeFormat::Zip)
                    .unwrap_err();
            assert_eq!(
                probe_err.code(),
                Some(rom_weaver_core::ERROR_CODE_ARCHIVE_READ_FAILED)
            );
            Ok(())
        })
    }

    #[test]
    fn list_regular_archive_entries_treats_a_zero_byte_file_as_the_empty_format() -> Result<()> {
        // libarchive's "empty format" support (enabled by
        // `support_regular_archives`) recognizes a 0-byte input as a valid,
        // empty archive rather than an error -- unlike a truncated non-empty
        // file, which fails header parsing (see the truncated-archive test).
        run_with_large_stack("empty-file", || {
            let temp_dir = TempDir::new("empty-file")?;
            let source = temp_dir.path().join("empty.zip");
            fs::write(&source, [])?;

            let entries = list_regular_archive_entries(&source, "zip")?;
            assert!(entries.is_empty());
            Ok(())
        })
    }

    #[test]
    fn write_archive_open_filename_rejects_missing_parent_directory() -> Result<()> {
        run_with_large_stack("write-missing-dir", || {
            let temp_dir = TempDir::new("write-missing-dir")?;
            let output = temp_dir.path().join("no/such/dir/out.zip");

            let mut archive = WriteArchive::new("writer alloc")?;
            archive.set_format(WriteFormat::Zip, "format")?;
            archive.add_filter(WriteFilter::None, "filter")?;
            let err = archive
                .open_filename(&output, "archive output", "open failed")
                .unwrap_err();
            assert_eq!(
                err.code(),
                Some(rom_weaver_core::ERROR_CODE_ARCHIVE_STORAGE_FAILED)
            );
            assert!(err.to_string().contains("open failed"));
            Ok(())
        })
    }

    // --- Entry metadata handling -------------------------------------------

    #[test]
    fn entry_metadata_reports_file_sizes_and_no_solid_block_for_zip() -> Result<()> {
        run_with_large_stack("metadata", || {
            let temp_dir = TempDir::new("metadata")?;
            let source = temp_dir.path().join("fixture.zip");
            create_zip_fixture(&source)?;

            let entries = list_regular_archive_entries(&source, "zip")?;
            let file_entry = entries
                .iter()
                .find(|entry| normalize_relaxed(&entry.path) == "dir/file.txt")
                .ok_or_else(|| RomWeaverError::Validation("missing dir/file.txt entry".into()))?;
            assert!(!file_entry.is_dir);
            assert_eq!(file_entry.size, Some(5));
            // Zip has no solid-block concept; only 7z folders populate this.
            assert_eq!(file_entry.solid_block, None);

            let dir_entry = entries
                .iter()
                .find(|entry| normalize_relaxed(&entry.path) == "dir")
                .ok_or_else(|| RomWeaverError::Validation("missing dir entry".into()))?;
            assert!(dir_entry.is_dir);
            Ok(())
        })
    }

    // --- Write -> read round trip through the low-level read.rs API --------

    #[test]
    fn seven_zip_write_then_low_level_read_round_trips_payload() -> Result<()> {
        run_with_large_stack("7z-round-trip", || {
            let temp_dir = TempDir::new("7z-round-trip")?;
            let source = temp_dir.path().join("fixture.7z");

            let mut writer = WriteArchive::new("7z writer alloc")?;
            writer.set_format(WriteFormat::SevenZ, "7z format")?;
            writer.add_filter(WriteFilter::None, "7z filter")?;
            writer.open_filename(&source, "7z output", "7z open")?;

            let payload = b"round trip payload";
            writer.start_entry(
                EntrySpec {
                    pathname: "payload.bin",
                    file_type: EntryFileType::Regular,
                    perm: 0o644,
                    size: payload.len() as u64,
                },
                "7z start entry",
            )?;
            writer.write_data_all(payload, "7z write data")?;
            writer.finish_entry("7z finish entry")?;
            writer.close("7z close", "7z release")?;

            // Read it back with the raw ReadArchive API directly (not the
            // higher-level entries.rs helpers), to exercise read.rs on its own.
            let mut reader = ReadArchive::new("7z reader alloc")?;
            reader.support_regular_archives("7z reader setup")?;
            reader.open_filename(&source, "7z source", 2 * 1024 * 1024, "7z open for read")?;
            assert!(reader.next_header("7z next header")?);

            let mut decoded = Vec::new();
            let copied = reader.read_entry_to_writer(&mut decoded, 4096, "7z read entry")?;
            assert_eq!(copied, payload.len() as u64);
            assert_eq!(decoded, payload);

            assert!(!reader.next_header("7z next header (eof)")?);
            reader.close("7z reader close", "7z reader release")?;
            Ok(())
        })
    }
    #[test]
    fn skipping_an_entry_of_a_compressed_tar_stops_when_cancelled() -> Result<()> {
        run_with_large_stack("tar-skip-cancel", || {
            let temp = TempDir::new("tar-skip-cancel")?;
            let mut tar = tar::Builder::new(Vec::new());
            for (name, len) in [("big.bin", 1 << 20), ("small.bin", 3)] {
                let mut header = tar::Header::new_gnu();
                header.set_size(len);
                header.set_mode(0o644);
                tar.append_data(&mut header, name, io::repeat(7).take(len))?;
            }
            let tar = tar.into_inner()?;
            let mut gzip =
                flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
            gzip.write_all(&tar)?;
            let cancelled = rom_weaver_core::CancellationToken::new();
            cancelled.cancel();
            for (name, bytes, stops) in [
                ("roms.tar.gz", gzip.finish()?, true),
                // A plain tar skips by seeking, which needs no check.
                ("roms.tar", tar, false),
            ] {
                let source = temp.path().join(name);
                fs::write(&source, bytes)?;
                let mut reader = ReadArchive::new("tar reader alloc")?;
                reader.support_regular_archives("tar reader setup")?;
                reader.open_filename(&source, "tar source", 4096, "tar open")?;
                assert!(reader.next_header("tar next header")?);

                let skipped = reader.skip_compressed_entry(&cancelled, "tar skip");

                assert_eq!(
                    matches!(skipped, Err(RomWeaverError::Cancelled)),
                    stops,
                    "{name}: {skipped:?}"
                );
                assert!(reader.next_header("tar second header")?, "{name}");
                assert!(!reader.next_header("tar end")?, "{name}");
                reader.close("tar close", "tar release")?;
                let listed = list_regular_archive_entries(&source, "tar")?;
                assert_eq!(
                    listed.iter().map(|entry| entry.size).collect::<Vec<_>>(),
                    [Some(1 << 20), Some(3)]
                );
            }
            Ok(())
        })
    }

    #[test]
    fn archive_reader_preserves_distinct_unicode_normalizations() -> Result<()> {
        run_with_large_stack("unicode-normalization", || {
            let temp = TempDir::new("unicode-normalization")?;
            for (format, fixture) in [("zip", NORMALIZATION_ZIP), ("7z", NORMALIZATION_7Z)] {
                let input = temp.path().join(format!("café-normalization.{format}"));
                fs::write(&input, fixture)?;
                let mut reader = ReadArchive::new("Unicode reader")?;
                reader.support_regular_archives("Unicode formats")?;
                reader.open_filename(&input, "Unicode fixture", 4096, "Unicode open")?;
                let mut decoded = BTreeMap::new();
                while let Some(entry) = reader.next_entry()? {
                    let name = entry.pathname()?;
                    let mut bytes = Vec::new();
                    entry.into_reader().read_to_end(&mut bytes)?;
                    assert!(
                        decoded.insert(name, bytes).is_none(),
                        "duplicate decoded name in {format}"
                    );
                }
                assert_eq!(
                    decoded,
                    BTreeMap::from([
                        ("cafe\u{301}.bin".to_owned(), b"payload-0".to_vec()),
                        ("café.bin".to_owned(), b"payload-1".to_vec()),
                    ]),
                    "exact names and bytes in {format}"
                );
                reader.close("Unicode close", "Unicode free")?;
            }
            Ok(())
        })
    }

    // The archive writer's sink records a failed write's OS error on the handle; a full disk
    // MUST report `io.storage_full` so the webapp offers its storage recovery.
    #[cfg(unix)]
    #[test]
    fn archive_error_codes_a_storage_full_errno() {
        // ENOSPC on Linux and macOS.
        const ENOSPC: i32 = 28;
        let ptr = unsafe { archive_read_new() };
        assert!(!ptr.is_null());
        unsafe {
            sys::archive_set_error(
                ptr,
                ENOSPC,
                c"%s".as_ptr(),
                c"No space left on device".as_ptr(),
            );
        }
        let error = ffi::error_from_archive(ptr, "zip write failed");
        unsafe { archive_read_free(ptr) };
        assert_eq!(
            error.code(),
            Some(rom_weaver_core::ERROR_CODE_IO_STORAGE_FULL)
        );
    }

    const NORMALIZATION_ZIP: &[u8] = b"\x50\x4b\x03\x04\x14\x00\x00\x08\x00\x00\xd5\x14\x55\x5d\xc2\x54\xf8\xdd\x09\x00\x00\x00\x09\x00\x00\x00\x0a\x00\x00\x00\x63\x61\x66\x65\xcc\x81\x2e\x62\x69\x6e\x70\x61\x79\x6c\x6f\x61\x64\x2d\x30\x50\x4b\x03\x04\x14\x00\x00\x08\x00\x00\xd5\x14\x55\x5d\x54\x64\xff\xaa\x09\x00\x00\x00\x09\x00\x00\x00\x09\x00\x00\x00\x63\x61\x66\xc3\xa9\x2e\x62\x69\x6e\x70\x61\x79\x6c\x6f\x61\x64\x2d\x31\x50\x4b\x01\x02\x14\x03\x14\x00\x00\x08\x00\x00\xd5\x14\x55\x5d\xc2\x54\xf8\xdd\x09\x00\x00\x00\x09\x00\x00\x00\x0a\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xb4\x81\x00\x00\x00\x00\x63\x61\x66\x65\xcc\x81\x2e\x62\x69\x6e\x50\x4b\x01\x02\x14\x03\x14\x00\x00\x08\x00\x00\xd5\x14\x55\x5d\x54\x64\xff\xaa\x09\x00\x00\x00\x09\x00\x00\x00\x09\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xb4\x81\x31\x00\x00\x00\x63\x61\x66\xc3\xa9\x2e\x62\x69\x6e\x50\x4b\x05\x06\x00\x00\x00\x00\x02\x00\x02\x00\x6f\x00\x00\x00\x61\x00\x00\x00\x00\x00";

    const NORMALIZATION_7Z: &[u8] = b"\x37\x7a\xbc\xaf\x27\x1c\x00\x03\xd3\x81\x60\xb4\x84\x00\x00\x00\x00\x00\x00\x00\x21\x00\x00\x00\x00\x00\x00\x00\x23\x80\x5a\x08\x00\x38\x18\x4b\x99\x75\x0f\x46\x08\x6a\xcf\x97\x7a\xe6\xdf\xf1\x27\xff\xfe\xde\xe8\x00\x00\x00\x81\x33\x07\xae\x0f\xcf\x5d\x2f\x0c\x07\xc8\x43\x80\x83\x81\x5b\xff\xac\x76\xcf\x78\x3f\x0e\x79\x6f\x73\xad\xac\xfd\xc5\xbb\x76\xcb\x70\xb6\xd6\xf4\xb2\x4a\x28\xf0\x2d\x5f\x91\x43\x64\x41\xec\x7d\xf2\xa4\xda\x92\xb6\x3f\x68\x78\x76\xf4\x16\x3e\x71\x93\xc9\xc2\x1d\x05\x8a\x0e\x7d\x89\x75\x58\x66\x34\x69\x23\x47\xaf\x2d\xbd\xfe\xa1\xf8\x1d\x96\x57\xa4\x47\x5f\xf3\x65\xe0\xfd\x31\xaf\xfb\xfd\x25\x02\xab\xdf\xff\xff\x87\x08\x00\x00\x17\x06\x16\x01\x09\x6e\x00\x07\x0b\x01\x00\x01\x23\x03\x01\x01\x05\x5d\x00\x00\x80\x00\x0c\x80\xa0\x0a\x01\x8c\xd2\x8a\xc4\x00\x00";
}
