use super::*;
use std::sync::Mutex;

use crate::chd_rs::Chd;
use crate::chd_rs::header::CodecType;
use crate::chd_rs::write::{ChdWriteOptions, ChdWriter, HunkCompressor};
use num_traits::FromPrimitive as _;

#[derive(Clone, Copy)]
pub(super) struct CompressedCreateParams<'a> {
    pub(super) output: &'a Path,
    pub(super) logical_bytes: u64,
    pub(super) create_kind: &'a ChdCreateKind,
    pub(super) codecs: [ChdCodec; CHD_MAX_COMPRESSORS],
    /// The level for every codec that has levels, clamped to each codec's range; `None`
    /// compresses at the levels chdman uses.
    pub(super) compression_level: Option<i32>,
    pub(super) thread_count: usize,
    pub(super) parent_source: Option<&'a Path>,
    pub(super) on_progress: Option<&'a Arc<dyn Fn(u64) + Send + Sync>>,
    pub(super) cancel: &'a CancellationToken,
}

#[derive(Clone, Copy)]
pub(super) struct UncompressedCreateParams<'a> {
    pub(super) output: &'a Path,
    pub(super) logical_bytes: u64,
    pub(super) create_kind: &'a ChdCreateKind,
    pub(super) on_progress: Option<&'a Arc<dyn Fn(u64) + Send + Sync>>,
    pub(super) cancel: &'a CancellationToken,
}

/// The CHD file being written: buffered for the header, metadata, and map writes. chd-rs
/// seeks before every stored hunk, which flushes the buffer, so hunks are written one by one.
type ChdOutput = BufWriter<File>;

impl ChdContainerHandler {
    pub(super) fn create_uncompressed_rust_raw(
        &self,
        input: &Path,
        params: UncompressedCreateParams<'_>,
    ) -> Result<ChdHeader> {
        let mut source = BufReader::new(File::open(input).map_err(|error| {
            RomWeaverError::Validation(format!("failed to open `{}`: {error}", input.display()))
        })?);
        let source_label = input.display().to_string();
        self.create_uncompressed_rust_stream(&mut source, &source_label, params)
    }

    pub(super) fn create_uncompressed_rust_stream(
        &self,
        source: &mut dyn Read,
        source_label: &str,
        params: UncompressedCreateParams<'_>,
    ) -> Result<ChdHeader> {
        let UncompressedCreateParams {
            output,
            logical_bytes,
            create_kind,
            on_progress,
            cancel,
        } = params;
        if matches!(create_kind, ChdCreateKind::Av(_)) {
            return Err(RomWeaverError::Unsupported(UnsupportedOp::ChdStoreModeOnly));
        }

        let hunk_bytes = self.hunk_bytes(create_kind);
        let unit_bytes = self.unit_bytes(create_kind);
        let hunk_count = Self::create_hunk_count(hunk_bytes, unit_bytes, logical_bytes)?;
        debug!(
            hunk_count,
            hunk_bytes, unit_bytes, "chd uncompressed create start"
        );

        // Unlike chdman, uncompressed CHDs carry the data and overall SHA-1s.
        let options = ChdWriteOptions::new(hunk_bytes, unit_bytes)
            .logical_bytes(logical_bytes)
            .hash_uncompressed(true);
        let mut writer = ChdWriter::new(Self::create_output_file(output)?, options)
            .map_err(|error| Self::chd_write_error(output, error))?;
        self.add_create_metadata(&mut writer, output, create_kind)?;

        let hunk_bytes_usize = usize::try_from(hunk_bytes).map_err(|_| {
            RomWeaverError::Validation("CHD hunk size exceeded addressable memory".to_string())
        })?;
        let mut remaining = logical_bytes;
        for _ in 0..hunk_count {
            let hunk = read_source_hunk(
                source,
                source_label,
                &mut remaining,
                hunk_bytes,
                hunk_bytes_usize,
                on_progress,
                cancel,
            )?;
            writer
                .write_hunk(&hunk)
                .map_err(|error| Self::chd_write_error(output, error))?;
        }
        Self::finish_chd_output(writer, output)?;
        debug!(hunk_count, "chd uncompressed create done");

        Ok(ChdHeader {
            version: 5,
            logical_bytes,
            hunk_bytes,
            hunk_count,
            unit_bytes,
            unit_count: logical_bytes.div_ceil(u64::from(unit_bytes)),
            compressed: false,
            compression: [ChdCodec::NONE; CHD_MAX_COMPRESSORS],
            sha1: None,
            raw_sha1: None,
            parent_sha1: None,
        })
    }

    /// The `(hunk, unit)` sizes of a compressed create.
    pub(super) fn create_geometry(
        &self,
        create_kind: &ChdCreateKind,
        parent_source: Option<&Path>,
        logical_bytes: u64,
    ) -> (u32, u32) {
        parent_source
            .and_then(|parent| Self::raw_geometry_from_parent(create_kind, parent, logical_bytes))
            .unwrap_or_else(|| (self.hunk_bytes(create_kind), self.unit_bytes(create_kind)))
    }

    /// A raw image has no fixed sector size, so a differential raw CHD takes its hunk and unit
    /// size from the parent, as `chdman createraw --outputparent` children must match them. This
    /// lets a child be written against a parent made with any `chdman createraw --unitsize`.
    /// `None` keeps the default geometry: other media fix their own, and a parent whose unit
    /// does not divide the input (or that cannot be read) is reported by the parent check.
    fn raw_geometry_from_parent(
        create_kind: &ChdCreateKind,
        parent_source: &Path,
        logical_bytes: u64,
    ) -> Option<(u32, u32)> {
        if !matches!(create_kind, ChdCreateKind::Raw) {
            return None;
        }
        let parent = ChdReadSession::open_rust_chd(parent_source, None).ok()?;
        let header = parent.header();
        let (hunk_bytes, unit_bytes) = (header.hunk_size(), header.unit_bytes());
        let fits = unit_bytes > 0
            && hunk_bytes.is_multiple_of(unit_bytes)
            && logical_bytes.is_multiple_of(u64::from(unit_bytes));
        trace!(
            parent = %parent_source.display(),
            hunk_bytes,
            unit_bytes,
            logical_bytes,
            fits,
            "chd raw create geometry from parent"
        );
        fits.then_some((hunk_bytes, unit_bytes))
    }

    /// Opens the parent of a differential create, which must not be differential itself and must
    /// have a SHA-1 and the same unit and hunk sizes as the child.
    pub(super) fn open_create_parent(
        &self,
        parent_source: &Path,
        expected_unit_bytes: u32,
        expected_hunk_bytes: u32,
    ) -> Result<Chd<BufReader<File>>> {
        let parent = ChdReadSession::open_rust_chd(parent_source, None).map_err(|error| {
            RomWeaverError::Validation(format!(
                "failed to open parent chd `{}` for differential create: {error}",
                parent_source.display()
            ))
        })?;
        let parent_header = parent.header();
        if parent_header.has_parent() {
            return Err(RomWeaverError::Validation(format!(
                "parent chd `{}` is itself a differential chd, which is not supported as a parent",
                parent_source.display()
            )));
        }
        if parent_header.sha1().is_none() {
            return Err(RomWeaverError::Validation(format!(
                "parent chd `{}` does not expose a sha1 in its header",
                parent_source.display()
            )));
        }
        if parent_header.unit_bytes() != expected_unit_bytes {
            return Err(RomWeaverError::Validation(format!(
                "parent chd `{}` unit size {} does not match child unit size {}",
                parent_source.display(),
                parent_header.unit_bytes(),
                expected_unit_bytes
            )));
        }
        if parent_header.hunk_size() != expected_hunk_bytes {
            return Err(RomWeaverError::Validation(format!(
                "parent chd `{}` hunk size {} does not match child hunk size {}",
                parent_source.display(),
                parent_header.hunk_size(),
                expected_hunk_bytes
            )));
        }
        if expected_unit_bytes == 0 || !expected_hunk_bytes.is_multiple_of(expected_unit_bytes) {
            return Err(RomWeaverError::Validation(
                "invalid parent/child geometry for differential create".to_string(),
            ));
        }
        Ok(parent)
    }

    pub(super) fn create_compressed_rust_raw(
        &self,
        input: &Path,
        params: CompressedCreateParams<'_>,
    ) -> Result<ChdHeader> {
        let mut source = BufReader::new(File::open(input).map_err(|error| {
            RomWeaverError::Validation(format!("failed to open `{}`: {error}", input.display()))
        })?);
        let source_label = input.display().to_string();
        self.create_compressed_rust_stream(&mut source, &source_label, params)
    }

    pub(super) fn create_compressed_rust_stream(
        &self,
        source: &mut (dyn Read + Send),
        source_label: &str,
        params: CompressedCreateParams<'_>,
    ) -> Result<ChdHeader> {
        let CompressedCreateParams {
            output,
            logical_bytes,
            create_kind,
            codecs,
            compression_level,
            thread_count,
            parent_source,
            on_progress,
            cancel,
        } = params;
        let mut codec_types = arrayvec::ArrayVec::<CodecType, CHD_MAX_COMPRESSORS>::new();
        let mut codec_levels = [None; CHD_MAX_COMPRESSORS];
        for codec in codecs
            .into_iter()
            .take_while(|codec| *codec != ChdCodec::NONE)
        {
            let codec_type = CodecType::from_u32(codec.raw())
                .filter(|_| {
                    self.supports_create_codec(create_kind, codec)
                        && self.supports_rust_encode_codec(create_kind, codec)
                })
                .ok_or_else(|| {
                    RomWeaverError::Unsupported(UnsupportedOp::ChdCodecInvalidForMedia {
                        codec: self.codec_label(codec).to_string(),
                        media: self
                            .media_label(self.media_kind_from_create_kind(create_kind))
                            .to_string(),
                    })
                })?;
            codec_levels[codec_types.len()] =
                compression_level.and_then(|level| Self::chd_rs_codec_level(codec, level));
            codec_types.push(codec_type);
        }
        let Some(&primary_codec) = codecs.first().filter(|_| !codec_types.is_empty()) else {
            return Err(RomWeaverError::Validation(
                "compressed rust CHD create requires at least one codec".to_string(),
            ));
        };

        let (hunk_bytes, unit_bytes) =
            self.create_geometry(create_kind, parent_source, logical_bytes);
        let hunk_count = Self::create_hunk_count(hunk_bytes, unit_bytes, logical_bytes)?;
        let hunk_count_usize = usize::try_from(hunk_count).map_err(|_| {
            RomWeaverError::Validation("CHD hunk count exceeded addressable memory".to_string())
        })?;
        let hunk_bytes_usize = usize::try_from(hunk_bytes).map_err(|_| {
            RomWeaverError::Validation("CHD hunk size exceeded addressable memory".to_string())
        })?;

        let options = ChdWriteOptions::new(hunk_bytes, unit_bytes)
            .logical_bytes(logical_bytes)
            .compression(&codec_types)
            .compression_levels(codec_levels);
        let mut parent = parent_source
            .map(|parent_source| self.open_create_parent(parent_source, unit_bytes, hunk_bytes))
            .transpose()?;
        let output_file = Self::create_output_file(output)?;
        let mut writer = match parent.as_mut() {
            Some(parent) => ChdWriter::with_parent(output_file, options, parent),
            None => ChdWriter::new(output_file, options),
        }
        .map_err(|error| Self::chd_write_error(output, error))?;
        drop(parent);
        self.add_create_metadata(&mut writer, output, create_kind)?;

        let effective_threads = thread_count.max(1).min(hunk_count_usize.max(1));
        debug!(
            primary_codec = ?primary_codec,
            codecs = codec_types.len(),
            ?codec_levels,
            hunk_count,
            hunk_bytes,
            unit_bytes,
            requested_threads = thread_count,
            effective_threads,
            has_parent = parent_source.is_some(),
            "chd compressed create start"
        );

        let mut remaining = logical_bytes;
        if effective_threads <= 1 {
            // Sequential path: no worker threads are spawned, so this also serves targets
            // without thread support.
            trace!(hunk_count, "chd compressed create sequential path");
            for _ in 0..hunk_count {
                let hunk = read_source_hunk(
                    source,
                    source_label,
                    &mut remaining,
                    hunk_bytes,
                    hunk_bytes_usize,
                    on_progress,
                    cancel,
                )?;
                writer
                    .write_hunk(&hunk)
                    .map_err(|error| Self::chd_write_error(output, error))?;
            }
        } else {
            // The coordinator reads hunks and writes results in order while workers
            // compress; the pipeline bounds buffered work and drains producers on error
            // before joining their threads. The compressors are made up front because the
            // writer is borrowed mutably to write the results.
            trace!(
                hunk_count,
                effective_threads, "chd compressed create streaming pipeline path"
            );
            let compressors = (0..effective_threads)
                .map(|_| writer.compressor())
                .collect::<std::result::Result<Vec<_>, _>>()
                .map_err(|error| Self::chd_write_error(output, error))?;
            let compressors = Mutex::new(compressors);
            ordered_streaming_compress(
                0..hunk_count_usize,
                effective_threads,
                OrderedStreamingMessages {
                    worker_closed: "chd compression workers ended before all hunks were consumed",
                    result_closed: "chd compression pipeline ended before all hunks were produced",
                },
                |_, _| {
                    read_source_hunk(
                        source,
                        source_label,
                        &mut remaining,
                        hunk_bytes,
                        hunk_bytes_usize,
                        on_progress,
                        cancel,
                    )
                },
                || -> Option<HunkCompressor> {
                    compressors
                        .lock()
                        .unwrap_or_else(|error| error.into_inner())
                        .pop()
                },
                |compressor, _, hunk| {
                    compressor
                        .as_mut()
                        .ok_or_else(|| {
                            RomWeaverError::Validation(
                                "chd compression pipeline started more workers than compressors"
                                    .to_string(),
                            )
                        })?
                        .compress_owned(hunk)
                        .map_err(|error| Self::chd_write_error(output, error))
                },
                |_, compressed| {
                    writer
                        .write_compressed_hunk(compressed)
                        .map_err(|error| Self::chd_write_error(output, error))
                },
            )?;
        }
        Self::finish_chd_output(writer, output)?;
        debug!(hunk_count, "chd compressed create done");

        Ok(ChdHeader {
            version: 5,
            logical_bytes,
            hunk_bytes,
            hunk_count,
            unit_bytes,
            unit_count: logical_bytes.div_ceil(u64::from(unit_bytes)),
            compressed: true,
            compression: codecs,
            sha1: None,
            raw_sha1: None,
            parent_sha1: None,
        })
    }

    /// The level of `codec` for a requested level, clamped to the codec's range, or `None`
    /// for codecs without levels.
    fn chd_rs_codec_level(codec: ChdCodec, level: i32) -> Option<i32> {
        let (min, max) = match codec {
            ChdCodec::ZLIB | ChdCodec::CD_ZLIB => (Self::ZLIB_LEVEL_MIN, Self::ZLIB_LEVEL_MAX),
            ChdCodec::LZMA | ChdCodec::CD_LZMA => (Self::LZMA_LEVEL_MIN, Self::LZMA_LEVEL_MAX),
            ChdCodec::FLAC | ChdCodec::CD_FLAC => (Self::FLAC_LEVEL_MIN, Self::FLAC_LEVEL_MAX),
            ChdCodec::ZSTD | ChdCodec::CD_ZSTD => (
                zstd::zstd_safe::min_c_level(),
                zstd::zstd_safe::max_c_level(),
            ),
            _ => return None,
        };
        Some(level.clamp(min, max))
    }

    fn create_hunk_count(hunk_bytes: u32, unit_bytes: u32, logical_bytes: u64) -> Result<u32> {
        if hunk_bytes == 0 || unit_bytes == 0 || !hunk_bytes.is_multiple_of(unit_bytes) {
            return Err(RomWeaverError::Validation(
                "invalid CHD geometry for rust create".into(),
            ));
        }
        u32::try_from(logical_bytes.div_ceil(u64::from(hunk_bytes))).map_err(|_| {
            RomWeaverError::Validation(
                "input is too large for CHD v5 hunk table limits".to_string(),
            )
        })
    }

    fn create_output_file(output: &Path) -> Result<ChdOutput> {
        let file = File::options()
            .create(true)
            .write(true)
            .read(true)
            .truncate(true)
            .open(output)
            .map_err(|error| {
                RomWeaverError::io_path(rom_weaver_core::IoOp::Create, output, error)
            })?;
        Ok(BufWriter::with_capacity(8 * 1024 * 1024, file))
    }

    /// Adds the media metadata, which goes before the hunks like chdman.
    fn add_create_metadata(
        &self,
        writer: &mut ChdWriter<ChdOutput>,
        output: &Path,
        create_kind: &ChdCreateKind,
    ) -> Result<()> {
        for entry in self.rust_metadata_entries(create_kind)? {
            trace!(
                tag = entry.tag,
                bytes = entry.data.len(),
                "chd create metadata"
            );
            writer
                .add_metadata(
                    entry.tag,
                    entry.data.as_slice(),
                    entry.flags & CHD_METADATA_FLAG_CHECKSUM != 0,
                )
                .map_err(|error| Self::chd_write_error(output, error))?;
        }
        Ok(())
    }

    fn finish_chd_output(writer: ChdWriter<ChdOutput>, output: &Path) -> Result<()> {
        let mut output_file = writer
            .finish()
            .map_err(|error| Self::chd_write_error(output, error))?;
        output_file.flush().map_err(|error| {
            RomWeaverError::from(error)
                .with_context(format!("failed to flush `{}`", output.display()), None)
        })
    }

    fn chd_write_error(output: &Path, error: crate::chd_rs::Error) -> RomWeaverError {
        let context = format!("failed to write CHD `{}`", output.display());
        // Rebuilt as an i/o error so the failure keeps its i/o code.
        let kind = match error {
            crate::chd_rs::Error::StorageFull => std::io::ErrorKind::StorageFull,
            crate::chd_rs::Error::OutOfMemory => std::io::ErrorKind::OutOfMemory,
            error => return RomWeaverError::Validation(format!("{context}: {error}")),
        };
        RomWeaverError::from(std::io::Error::from(kind)).with_context(context, None)
    }
}

#[cfg(test)]
#[path = "../../tests/unit/create_pipeline.rs"]
mod create_pipeline_tests;

/// Reads the next hunk of the create source into a zero-padded hunk buffer, feeding the
/// progress callback with only the bytes read. Every create path reads each hunk here, so
/// this is where a cancelled create stops.
fn read_source_hunk(
    source: &mut dyn Read,
    source_label: &str,
    remaining: &mut u64,
    hunk_bytes: u32,
    hunk_bytes_usize: usize,
    on_progress: Option<&Arc<dyn Fn(u64) + Send + Sync>>,
    cancel: &CancellationToken,
) -> Result<Vec<u8>> {
    cancel.check()?;
    let read_len = usize::try_from((*remaining).min(u64::from(hunk_bytes))).map_err(|_| {
        RomWeaverError::Validation("decoded CHD chunk exceeded addressable memory".to_string())
    })?;
    let mut hunk = vec![0_u8; hunk_bytes_usize];
    source.read_exact(&mut hunk[..read_len]).map_err(|error| {
        RomWeaverError::Validation(format!("failed to read source `{source_label}`: {error}",))
    })?;
    *remaining = remaining.saturating_sub(read_len as u64);
    if let Some(on_progress) = on_progress {
        on_progress(read_len as u64);
    }
    Ok(hunk)
}
