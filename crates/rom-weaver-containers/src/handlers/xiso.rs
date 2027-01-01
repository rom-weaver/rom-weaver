use super::*;
use crate::xdvdfs::blockdev::BlockDeviceWrite as XdvdfsBlockDeviceWrite;
use rom_weaver_core::{CancellationToken, IoOp, IoResultExt};
use tracing::debug;

type XisoSourceDevice = XdvdfsOffsetWrapper<BufReader<File>, io::Error>;
type XisoSourceFilesystem = XdvdfsFilesystem<io::Error, XisoSourceDevice>;

/// The rebuilt image's writer. Each write fails once `cancel` trips, so a cancelled
/// extract stops within one copied block.
struct CancelCheckedImage<'a, W> {
    inner: W,
    cancel: &'a CancellationToken,
}

#[maybe_async::maybe_async]
impl<W: XdvdfsBlockDeviceWrite<io::Error>> XdvdfsBlockDeviceWrite<io::Error>
    for CancelCheckedImage<'_, W>
{
    async fn write(&mut self, offset: u64, buffer: &[u8]) -> io::Result<()> {
        if self.cancel.is_cancelled() {
            return Err(io::Error::other("operation cancelled"));
        }
        self.inner.write(offset, buffer).await
    }

    async fn len(&mut self) -> io::Result<u64> {
        self.inner.len().await
    }
}

/// What writing an XISO loses. The rebuild keeps the files, so the source image cannot be made
/// again from the output.
pub const XISO_REBUILD_WARNING: &str = "the XISO drops the video partition and unused space, which cannot be restored; keep the original";

/// Entry totals of one rebuild.
#[derive(Default)]
struct XisoRebuildCounts {
    files: usize,
    directories: usize,
}

/// One XDVDFS image rebuild and the progress it reports.
struct XisoRebuild<'a> {
    context: &'a OperationContext,
    command: &'static str,
    stage: &'static str,
    label: String,
    execution: &'a ThreadExecution,
}

impl XisoRebuild<'_> {
    /// Writes the files of `source` to `output` as a new XDVDFS image.
    fn run(
        &self,
        source: &mut XisoSourceFilesystem,
        output: File,
    ) -> std::result::Result<XisoRebuildCounts, String> {
        let mut output = CancelCheckedImage {
            inner: BufWriter::new(output),
            cancel: self.context.cancel(),
        };
        let mut counts = XisoRebuildCounts::default();
        let mut completed_steps = 0usize;
        // On error `output` is dropped on return, before the caller removes the file: Windows
        // cannot remove an open file.
        crate::xdvdfs::write::img::create_xdvdfs_image(source, &mut output, |progress| {
            use crate::xdvdfs::write::img::ProgressInfo;
            match progress {
                ProgressInfo::FileCount(count) => counts.files = count,
                ProgressInfo::DirCount(count) => counts.directories = count,
                ProgressInfo::DirAdded(_, _) | ProgressInfo::FileAdded(_, _) => {
                    completed_steps = completed_steps.saturating_add(1);
                }
                ProgressInfo::DiscoveredDirectory(_) | ProgressInfo::FinishedPacking => return,
            }
            emit_container_step_progress(
                &ContainerProgressContext {
                    context: self.context,
                    command: self.command,
                    format: XISO.name,
                    stage: self.stage,
                    thread_execution: Some(self.execution),
                },
                completed_steps,
                counts.files.saturating_add(counts.directories),
                self.label.as_str(),
            );
        })
        .map_err(|error| error.to_string())?;
        output.inner.flush().map_err(|error| error.to_string())?;
        Ok(counts)
    }
}

pub(crate) struct XisoContainerHandler;

impl XisoContainerHandler {
    fn open_source_filesystem(&self, source_path: &Path) -> Result<XisoSourceFilesystem> {
        let source_file = File::options()
            .read(true)
            .open(source_path)
            .map_err(|error| {
                RomWeaverError::Validation(format!(
                    "failed to open xiso source `{}`: {error}",
                    source_path.display()
                ))
            })?;
        let source_reader = BufReader::new(source_file);
        let source_device = XdvdfsOffsetWrapper::new(source_reader).map_err(|error| {
            RomWeaverError::Validation(format!(
                "source `{}` is not an Xbox XDVDFS image (raw/XGD probe failed: {error})",
                source_path.display()
            ))
        })?;
        XdvdfsFilesystem::new(source_device).ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "source `{}` could not be read as an XDVDFS filesystem",
                source_path.display()
            ))
        })
    }

    /// The one Xbox disc image a `create` request names. An XISO is not compressed, so it takes no
    /// codec or level.
    fn open_create_source<'a>(
        &self,
        request: &'a ContainerCreateRequest,
    ) -> Result<(&'a Path, XisoSourceFilesystem)> {
        let [input] = request.inputs.as_slice() else {
            return Err(RomWeaverError::Validation(
                "xiso create requires exactly one Xbox disc image, such as an .iso".into(),
            ));
        };
        if request.codec.is_some() || request.level.is_some() {
            return Err(RomWeaverError::Validation(
                "xiso is not compressed, so it takes no codec or level".into(),
            ));
        }
        if !input.is_file() {
            return Err(RomWeaverError::Validation(format!(
                "`{}` is not a file; xiso create reads one Xbox disc image",
                input.display()
            )));
        }
        let source = self.open_source_filesystem(input)?;
        Ok((input.as_path(), source))
    }

    fn output_name(&self, source: &Path) -> String {
        let file_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or(XISO.name);
        let file_name_lower = file_name.to_ascii_lowercase();

        let trimmed = if file_name_lower.ends_with(".xiso.iso") {
            file_name[..file_name.len() - ".xiso.iso".len()].to_string()
        } else if file_name_lower.ends_with(".xiso") {
            file_name[..file_name.len() - ".xiso".len()].to_string()
        } else {
            Path::new(file_name)
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or(file_name)
                .to_string()
        };

        let normalized = trimmed.trim().trim_matches('.');
        if normalized.is_empty() {
            "xiso.iso".to_string()
        } else {
            format!("{normalized}.iso")
        }
    }
}

impl ContainerHandlerOperations for XisoContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        &XISO
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        if self.open_source_filesystem(source).is_ok() {
            ProbeConfidence::Signature
        } else {
            ProbeConfidence::Extension
        }
    }

    fn probe_details(
        &self,
        _request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        Err(RomWeaverError::Validation(
            "xiso probe is not supported yet".into(),
        ))
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(vec![
            context.output_file_name(self.output_name(&request.source)),
        ])
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        fs::create_dir_all(&request.out_dir)?;

        let output_name = context.output_file_name(self.output_name(&request.source));
        request.ensure_single_output_selected(&output_name)?;

        let execution = context.plan_threads(ThreadCapability::single_threaded());
        let mut source_fs = self.open_source_filesystem(&request.source)?;
        debug!(
            format = XISO.name,
            source = %request.source.display(),
            "xiso extract start (rebuild XDVDFS image)"
        );
        let output_path = request.out_dir.join(&output_name);
        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent)?;
        }

        request.ensure_output_is_not_source(&output_path)?;

        let output_file = create_extract_output_file(&output_path, request.overwrite)?;
        let rebuild = XisoRebuild {
            context,
            command: "extract",
            stage: "extract",
            label: format!("extracting `{}`", XISO.name),
            execution: &execution,
        };
        let counts = match rebuild.run(&mut source_fs, output_file) {
            Ok(counts) => counts,
            Err(error) => {
                let _ = fs::remove_file(&output_path);
                return context
                    .cancel()
                    .or_cancelled(Err(RomWeaverError::Validation(format!(
                        "xiso extract failed while rebuilding `{}`: {error}",
                        request.source.display()
                    ))));
            }
        };
        let output_bytes = fs::metadata(&output_path)?.len();
        debug!(
            format = XISO.name,
            output_bytes,
            files = counts.files,
            directories = counts.directories,
            "xiso extract complete"
        );

        // The XDVDFS rebuild writes at seeking offsets, so the bytes cannot be hashed in flight.
        let checksum = match hash_extracted_file(context, &output_path) {
            Ok(checksum) => checksum,
            Err(error) => {
                let _ = fs::remove_file(&output_path);
                return Err(error);
            }
        };

        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(XISO.name.to_string()),
            "extract",
            format!(
                "extracted `{}` to `{}` (1 file, {} bytes written)",
                request.source.display(),
                output_path.display(),
                output_bytes
            ),
            Some(100.0),
            Some(execution),
        );
        let report = attach_extract_checksum_details(report, checksum.into_iter().collect());
        Ok(attach_emitted_file_paths(report, &[output_path]))
    }

    fn validate_extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<()> {
        let output_name = context.output_file_name(self.output_name(&request.source));
        request.ensure_single_output_selected(&output_name)?;
        let output_path = request.out_dir.join(output_name);
        request.check_output(&output_path)
    }

    fn validate_create(
        &self,
        request: &ContainerCreateRequest,
        _context: &OperationContext,
    ) -> Result<()> {
        self.open_create_source(request).map(drop)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let (input, mut source_fs) = self.open_create_source(request)?;
        let execution = context.plan_threads(ThreadCapability::single_threaded());
        debug!(
            format = XISO.name,
            source = %input.display(),
            output = %request.output.display(),
            "xiso create start (rebuild XDVDFS image)"
        );
        if let Some(parent) = request.output.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        let output_file = File::create(&request.output).io_op(IoOp::Create, &request.output)?;
        let rebuild = XisoRebuild {
            context,
            command: "compress",
            stage: "create",
            label: format!("creating `{}`", XISO.name),
            execution: &execution,
        };
        let counts = match rebuild.run(&mut source_fs, output_file) {
            Ok(counts) => counts,
            Err(error) => {
                let _ = fs::remove_file(&request.output);
                return context
                    .cancel()
                    .or_cancelled(Err(RomWeaverError::Validation(format!(
                        "xiso create failed while rebuilding `{}`: {error}",
                        input.display()
                    ))));
            }
        };
        let output_bytes = fs::metadata(&request.output)?.len();
        debug!(
            format = XISO.name,
            output_bytes,
            files = counts.files,
            directories = counts.directories,
            "xiso create done"
        );
        let mut report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(XISO.name.to_string()),
            "create",
            format!(
                "created {} `{}` from `{}` ({output_bytes} bytes)",
                XISO.name,
                request.output.display(),
                input.display()
            ),
            Some(100.0),
            Some(execution),
        );
        attach_report_warnings(&mut report, vec![XISO_REBUILD_WARNING.to_string()]);
        Ok(report)
    }
}
