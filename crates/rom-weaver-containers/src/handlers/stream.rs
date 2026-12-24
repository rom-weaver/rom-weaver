use super::*;
use crate::ecm::{ECM_MAGIC, EcmDecoder, ecm_decoded_size};
use crate::extract_support::{ExtractHasher, emit_extract_identity, emit_variant_plan};
use rom_weaver_core::StagedOutput;
use tracing::{debug, trace};

#[derive(Clone, Copy, Debug)]
pub(crate) enum StreamCompression {
    Gzip,
    Bzip2,
    Xz,
    Zstd,
    Lz4,
    /// ECM CD images, decoded natively rather than through libarchive.
    Ecm,
}

pub(crate) struct StreamContainerHandler {
    descriptor: &'static FormatDescriptor,
    compression: StreamCompression,
}

/// True when `output` already exists and is the file `source` names (same path, canonical path, or
/// device/inode). An extension-less wrapper extracts to its own name, so extracting into its own
/// directory would truncate the stream being read.
fn output_is_source(source: &Path, output: &Path) -> bool {
    if source == output {
        return true;
    }
    if !output.exists() {
        return false;
    }
    if matches!(
        (fs::canonicalize(source), fs::canonicalize(output)),
        (Ok(left), Ok(right)) if left == right
    ) {
        return true;
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        same_file::is_same_file(source, output).unwrap_or(false)
    }
    #[cfg(target_arch = "wasm32")]
    {
        false
    }
}

fn ensure_output_is_not_source(source: &Path, output: &Path) -> Result<()> {
    if output_is_source(source, output) {
        return Err(RomWeaverError::Validation(format!(
            "refusing to write the extracted payload over its own source file `{}`; choose a different output directory",
            source.display()
        )));
    }
    Ok(())
}

impl StreamContainerHandler {
    pub(crate) const fn new(
        descriptor: &'static FormatDescriptor,
        compression: StreamCompression,
    ) -> Self {
        Self {
            descriptor,
            compression,
        }
    }

    /// The libarchive filter that decodes this stream, or `None` for ECM.
    fn libarchive_read_filter(&self) -> Option<LibarchiveReadFilter> {
        match self.compression {
            StreamCompression::Gzip => Some(LibarchiveReadFilter::Gzip),
            StreamCompression::Bzip2 => Some(LibarchiveReadFilter::Bzip2),
            StreamCompression::Xz => Some(LibarchiveReadFilter::Xz),
            StreamCompression::Zstd => Some(LibarchiveReadFilter::Zstd),
            StreamCompression::Lz4 => Some(LibarchiveReadFilter::Lz4),
            StreamCompression::Ecm => None,
        }
    }

    fn extract_thread_capability(&self) -> ThreadCapability {
        match self.compression {
            StreamCompression::Lz4 | StreamCompression::Ecm => ThreadCapability::single_threaded(),
            StreamCompression::Gzip
            | StreamCompression::Bzip2
            | StreamCompression::Xz
            | StreamCompression::Zstd => ThreadCapability::parallel(None),
        }
    }

    fn extract_payload(
        &self,
        request: &ContainerExtractRequest,
        output_path: &Path,
        context: &OperationContext,
        execution: &ThreadExecution,
    ) -> Result<(u64, Option<ExtractedFileChecksum>)> {
        let format_name = self.descriptor.name;
        let source = request.source.as_path();
        // The uncompressed size is unknown without decoding the whole stream, and a probe pass to
        // learn it would decompress the payload a second time - emit indeterminate progress instead.
        debug!(
            format = format_name,
            compression = ?self.compression,
            used_parallelism = execution.used_parallelism,
            "stream extract start"
        );
        emit_container_indeterminate_progress(
            context,
            "extract",
            format_name,
            "extract",
            format!("extracting `{}`", format_name),
            Some(execution),
        );
        let Some(filter) = self.libarchive_read_filter() else {
            let mut decoder = EcmDecoder::new(open_buffered(source)?)?;
            let (output, output_file) = PayloadOutput::open(output_path, request.overwrite)?;
            let result = self.copy_payload(&output, output_file, context, |buffer| {
                decoder.read_decoded(buffer)
            });
            return output.finish(result, context);
        };
        let mut archive = libarchive_open_read_stream(source, format_name, filter)?;
        let mut output = None;
        let result = (|| -> Result<(u64, Option<ExtractedFileChecksum>)> {
            if !archive.next_header(&format!(
                "{format_name} extract failed while reading header"
            ))? {
                return Err(RomWeaverError::Validation(format!(
                    "{format_name} extract found no compressed payload entries"
                )));
            }
            let (opened, output_file) = PayloadOutput::open(output_path, request.overwrite)?;
            let read_message = format!("{format_name} extract failed while reading payload");
            let copied = self.copy_payload(&opened, output_file, context, |buffer| {
                archive.read_data(buffer, &read_message)
            });
            output = Some(opened);
            copied
        })();

        let result = match (result, libarchive_close_read_stream(archive, format_name)) {
            (Ok(bytes), Ok(())) => Ok(bytes),
            (Err(error), _) => Err(error),
            (Ok(_), Err(error)) => Err(error),
        };
        match output {
            Some(output) => output.finish(result, context),
            None => result,
        }
    }

    /// Write the chunks `read_chunk` yields into `output_file` while hashing them, until it
    /// returns 0.
    fn copy_payload(
        &self,
        output: &PayloadOutput,
        output_file: File,
        context: &OperationContext,
        mut read_chunk: impl FnMut(&mut [u8]) -> Result<usize>,
    ) -> Result<(u64, Option<ExtractedFileChecksum>)> {
        let format_name = self.descriptor.name;
        let output_path = output.target.as_path();
        let mut writer = BufWriter::new(output_file);
        let mut hasher = ExtractHasher::new(context, None, output_path, 1)?;
        let mut copied = 0_u64;
        let mut buffer = vec![0_u8; LIBARCHIVE_EXTRACT_IO_BUFFER_BYTES];
        loop {
            context.cancel().check()?;
            let read = read_chunk(&mut buffer)?;
            if read == 0 {
                break;
            }
            writer.write_all(&buffer[..read])?;
            hasher.update(&buffer[..read])?;
            if let Some(identity) = hasher.take_ready_identity(output_path) {
                emit_extract_identity(context, format_name, &identity);
            }
            if let Some(plan) = hasher.take_ready_variant_plan() {
                emit_variant_plan(context, format_name, output_path, &plan);
            }
            copied = copied.saturating_add(read as u64);
            trace!(format = format_name, copied, "stream extract progress");
        }
        writer.flush()?;
        drop(writer);
        // PBP identity is read back from disk, so hash the file just written, not the one a
        // staged output will replace.
        let mut checksum = hasher.finish(&output.write_path)?;
        if let Some(checksum) = checksum.as_mut() {
            checksum.path = output.target.clone();
        }
        Ok((copied, checksum))
    }

    fn output_name(&self, source: &Path) -> String {
        let file_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or(self.descriptor.name);
        let file_name_lower = file_name.to_ascii_lowercase();
        let mut longest_extension = 0usize;
        for extension in self.descriptor.extensions {
            let extension_lower = extension.to_ascii_lowercase();
            if file_name_lower.ends_with(&extension_lower)
                && extension_lower.len() > longest_extension
            {
                longest_extension = extension_lower.len();
            }
        }

        let trimmed = if longest_extension > 0 && longest_extension < file_name.len() {
            file_name[..file_name.len() - longest_extension].to_string()
        } else {
            Path::new(file_name)
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or(file_name)
                .to_string()
        };

        let normalized = trimmed.trim().trim_matches('.');
        if normalized.is_empty() {
            format!("{}.out", self.descriptor.name)
        } else {
            normalized.to_string()
        }
    }

    fn matches_signature(&self, source: &Path) -> bool {
        match self.compression {
            StreamCompression::Gzip => file_starts_with(source, &GZIP_SIGNATURE),
            StreamCompression::Bzip2 => file_starts_with(source, &BZIP2_SIGNATURE),
            StreamCompression::Xz => file_starts_with(source, &XZ_SIGNATURE),
            StreamCompression::Zstd => file_starts_with(source, &ZSTD_SIGNATURE),
            StreamCompression::Lz4 => lz4_signature_matches(source),
            StreamCompression::Ecm => file_starts_with(source, &ECM_MAGIC),
        }
    }
}

fn open_buffered(source: &Path) -> Result<BufReader<File>> {
    File::open(source)
        .map(BufReader::new)
        .map_err(|error| RomWeaverError::io_path(rom_weaver_core::IoOp::Open, source, error))
}

/// The file a stream payload is written to. With overwrite, [`StagedOutput`] writes a sibling
/// and renames it over an existing output only once the payload decodes, so a failed extract
/// keeps that output. When it must write in place, a failed extract leaves the output truncated.
struct PayloadOutput {
    target: PathBuf,
    write_path: PathBuf,
    is_created: bool,
    replacement: Option<StagedOutput>,
}

impl PayloadOutput {
    /// Create the output file, or with overwrite the file that will replace an existing one.
    fn open(output_path: &Path, overwrite: bool) -> Result<(Self, File)> {
        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent)?;
        }
        if !overwrite {
            let file = create_extract_output_file(output_path, false)?;
            let output = Self {
                target: output_path.to_path_buf(),
                write_path: output_path.to_path_buf(),
                is_created: true,
                replacement: None,
            };
            return Ok((output, file));
        }
        let replacement = StagedOutput::new(output_path)?;
        let write_path = replacement.path().to_path_buf();
        let (file, is_created) = match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&write_path)
        {
            Ok(file) => (file, true),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                (create_extract_output_file(&write_path, true)?, false)
            }
            Err(error) => {
                return Err(RomWeaverError::io_path(
                    rom_weaver_core::IoOp::Create,
                    &write_path,
                    error,
                ));
            }
        };
        let output = Self {
            target: output_path.to_path_buf(),
            write_path,
            is_created,
            replacement: Some(replacement),
        };
        Ok((output, file))
    }

    /// Move the output into place after a successful extract, or remove the file this
    /// extract created after a failed or cancelled one.
    fn finish<T>(self, result: Result<T>, context: &OperationContext) -> Result<T> {
        let result = result.and_then(|value| context.cancel().check().map(|()| value));
        let value = match result {
            Ok(value) => value,
            Err(error) => {
                if self.is_created {
                    let _ = fs::remove_file(&self.write_path);
                }
                return Err(error);
            }
        };
        if let Some(replacement) = self.replacement {
            replacement.commit()?;
        }
        Ok(value)
    }
}

/// Mirror libarchive's lz4 bidder: skip leading skippable frames (also zstd's skippable magic,
/// so a real lz4 frame must follow), then require a modern or legacy (`lz4 -l`) frame magic.
fn lz4_signature_matches(source: &Path) -> bool {
    const SKIPPABLE_MASK: u32 = 0xFFFF_FFF0;
    const SKIPPABLE_START: u32 = 0x184D_2A50;
    const MAX_LOOKAHEAD: u64 = 64 * 1024;
    let Ok(mut file) = fs::File::open(source) else {
        return false;
    };
    let read_u32 = |file: &mut fs::File| -> Option<u32> {
        let mut bytes = [0u8; 4];
        file.read_exact(&mut bytes).ok()?;
        Some(u32::from_le_bytes(bytes))
    };
    let mut offset = 0u64;
    loop {
        let Some(magic) = read_u32(&mut file) else {
            return false;
        };
        if magic & SKIPPABLE_MASK != SKIPPABLE_START {
            return magic == u32::from_le_bytes(LZ4_SIGNATURE)
                || magic == u32::from_le_bytes(LZ4_LEGACY_SIGNATURE);
        }
        let Some(size) = read_u32(&mut file) else {
            return false;
        };
        offset += 8 + u64::from(size);
        if offset + 8 > MAX_LOOKAHEAD || file.seek(SeekFrom::Start(offset)).is_err() {
            return false;
        }
    }
}

impl ContainerHandlerOperations for StreamContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.descriptor
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        if self.matches_signature(source) {
            ProbeConfidence::Signature
        } else {
            ProbeConfidence::Extension
        }
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        let compressed_bytes = fs::metadata(&request.source)?.len();
        let logical_bytes = match self.libarchive_read_filter() {
            Some(filter) => {
                probe_stream_with_libarchive(&request.source, self.descriptor.name, filter)?
            }
            None => ecm_decoded_size(&mut open_buffered(&request.source)?)?,
        };
        trace!(
            format = self.descriptor.name,
            compression = ?self.compression,
            compressed_bytes,
            logical_bytes,
            "stream probe"
        );

        Ok(OperationReport::succeeded(
            OperationFamily::Container,
            Some(self.descriptor.name.to_string()),
            "probe",
            format!(
                "{}: {} bytes compressed, {} bytes uncompressed",
                self.descriptor.name, compressed_bytes, logical_bytes
            ),
            Some(100.0),
            None,
        ))
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(vec![self.output_name(&request.source)])
    }

    /// The single payload's leading bytes, decompressing only that far.
    fn read_entry_prefixes(
        &self,
        request: &ContainerProbeRequest,
        entries: &[String],
        max_len: usize,
        _context: &OperationContext,
    ) -> Result<BTreeMap<String, Vec<u8>>> {
        let name = self.output_name(&request.source);
        if max_len == 0 || !entries.contains(&name) {
            return Ok(BTreeMap::new());
        }
        let prefix = match self.libarchive_read_filter() {
            Some(filter) => crate::libarchive::with_raw_stream_reader(
                &request.source,
                self.descriptor.name,
                filter,
                64 * 1024,
                |reader| Ok(rom_weaver_core::read_up_to(reader, max_len)?),
            )?,
            None => {
                let decoder = EcmDecoder::new(open_buffered(&request.source)?)?;
                rom_weaver_core::read_up_to(decoder, max_len)?
            }
        };
        trace!(
            format = self.descriptor.name,
            entry = %name,
            bytes = prefix.len(),
            "stream prefix read"
        );
        Ok(BTreeMap::from([(name, prefix)]))
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let execution = context.plan_threads(self.extract_thread_capability());
        fs::create_dir_all(&request.out_dir)?;

        let output_name = self.output_name(&request.source);
        let mut selections = SelectionMatcher::new(&request.selections);
        if !selections.matches(&output_name) {
            selections.ensure_all_matched()?;
        }
        // Unknown suffixes MUST reach content classification, including dots within game titles.
        if !request
            .kind_filter
            .matches_payload_or_container_name(&output_name)
        {
            return Err(RomWeaverError::no_matching_extract_entries(
                &request.source,
                &request.kind_filter.flag_label(),
                "",
            ));
        }

        trace!(
            format = self.descriptor.name,
            payload = %output_name,
            filter = %request.kind_filter.flag_label(),
            "stream payload accepted by kind filter"
        );
        let output_path = request.out_dir.join(&output_name);
        ensure_output_is_not_source(&request.source, &output_path)?;
        let (written, checksum) =
            self.extract_payload(request, &output_path, context, &execution)?;
        selections.ensure_all_matched()?;

        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(self.descriptor.name.to_string()),
            "extract",
            format!(
                "extracted `{}` to `{}` (1 file, {} bytes written)",
                request.source.display(),
                output_path.display(),
                written
            ),
            Some(100.0),
            Some(execution),
        );
        let report = attach_emitted_file_paths(report, &[output_path]);
        Ok(attach_extract_checksum_details(
            report,
            checksum.into_iter().collect(),
        ))
    }

    fn validate_extract(
        &self,
        request: &ContainerExtractRequest,
        _context: &OperationContext,
    ) -> Result<()> {
        let output_name = self.output_name(&request.source);
        request.ensure_single_output_selected(&output_name)?;
        let output_path = request.out_dir.join(output_name);
        ensure_output_is_not_source(&request.source, &output_path)?;
        check_output_available(&output_path, request.overwrite)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let _ = (request, context);
        Err(extract_only_create_error(self.descriptor.name))
    }
}
