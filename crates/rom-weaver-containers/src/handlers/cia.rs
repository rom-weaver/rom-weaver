//! Nintendo 3DS CIA packages, converted to CCI cartridge images.
//!
//! A CIA is an install package: certificates, a ticket, title metadata (TMD), then one NCCH
//! partition per content. A CCI holds the same NCCH partitions behind an NCSD header at fixed
//! cartridge offsets, so the conversion copies the partitions byte for byte and writes new
//! headers. Layouts: <https://www.3dbrew.org/wiki/CIA>, <https://www.3dbrew.org/wiki/TMD>,
//! <https://www.3dbrew.org/wiki/NCSD>, <https://www.3dbrew.org/wiki/NCCH>.
//!
//! rom-weaver ships no console keys, so only decrypted packages convert.

use super::*;
use rom_weaver_core::{
    ERROR_CODE_CIA_ENCRYPTED, ERROR_CODE_CIA_UNSUPPORTED_TITLE, ValidationCodeError,
};
use sha2::{Digest as _, Sha256};
use std::ops::Range;
use tracing::debug;

/// A CIA starts with its little-endian header size, 0x2020.
pub(crate) const CIA_HEADER_SIZE_BYTES: [u8; 4] = [0x20, 0x20, 0, 0];
const CIA_HEADER_SIZE: usize = 0x2020;
const CIA_CONTENT_INDEX_OFFSET: usize = 0x20;
/// Each CIA section starts on a 64-byte boundary.
const CIA_SECTION_ALIGNMENT: u64 = 64;

const TMD_HEADER_SIZE: usize = 0xC4;
const TMD_CONTENT_INFO_SIZE: usize = 64 * 0x24;
const TMD_CONTENT_RECORD_SIZE: usize = 0x30;
const TMD_CONTENT_ENCRYPTED: u16 = 0x0001;
/// Signature, header, content info records, and 65,535 content records fit well within this.
const TMD_MAX_SIZE: u64 = 4 * 1024 * 1024;

const MEDIA_UNIT: u64 = 0x200;
/// The largest exponent whose unit fits in 32 bits.
const MEDIA_UNIT_MAX_SHIFT: u8 = 22;
const NCCH_HEADER_SIZE: usize = 0x200;
const NCCH_FLAG_NO_CRYPTO: u8 = 0x04;

const NCSD_PARTITION_COUNT: usize = 8;
/// Cartridge headers fill everything before the first partition.
const CCI_HEADER_SIZE: usize = 0x4000;
const CCI_CARD_INFO_OFFSET: usize = 0x200;
const CCI_USED_SIZE_OFFSET: usize = 0x300;
const CCI_TITLE_VERSION_OFFSET: usize = 0x310;
const CCI_INITIAL_DATA_OFFSET: usize = 0x1000;
const CCI_NCCH_COPY_OFFSET: usize = 0x1100;
/// Game cards hold 128 MiB to 8 GiB in powers of two.
const CCI_MIN_CARD_SIZE: u64 = 128 * 1024 * 1024;
const CCI_MAX_CARD_SIZE: u64 = 8 * 1024 * 1024 * 1024;

pub(crate) struct CiaContainerHandler;

/// One content of the package, in file order.
#[derive(Clone, Copy, Debug)]
struct CiaContent {
    /// The TMD content index, which is also the cartridge partition number.
    index: u16,
    /// Where the content starts in the CIA.
    offset: u64,
    size: u64,
    sha256: [u8; 32],
    ncch_header: [u8; NCCH_HEADER_SIZE],
}

#[derive(Debug)]
struct CiaPackage {
    title_id: u64,
    title_version: u16,
    save_data_size: u32,
    contents: Vec<CiaContent>,
}

/// A content's place in the CCI, in media units.
#[derive(Clone, Copy, Debug)]
struct CciPartition {
    offset: u32,
    size: u32,
}

#[derive(Debug)]
struct CciLayout {
    /// Parallel to `CiaPackage::contents`.
    partitions: Vec<CciPartition>,
    file_size: u64,
    card_size: u64,
}

fn invalid(message: impl Into<String>) -> RomWeaverError {
    RomWeaverError::Validation(format!("invalid CIA: {}", message.into()))
}

fn encrypted_error() -> RomWeaverError {
    RomWeaverError::coded(
        ERROR_CODE_CIA_ENCRYPTED,
        "this CIA is encrypted, and rom-weaver has no console keys. Decrypt it first, then convert it",
    )
}

fn array_at<const N: usize>(bytes: &[u8], offset: usize) -> Result<[u8; N]> {
    offset
        .checked_add(N)
        .and_then(|end| bytes.get(offset..end))
        .and_then(|slice| slice.try_into().ok())
        .ok_or_else(|| invalid("a header ends early"))
}

fn u32_le(bytes: &[u8], offset: usize) -> Result<u32> {
    array_at(bytes, offset).map(u32::from_le_bytes)
}

fn u16_be(bytes: &[u8], offset: usize) -> Result<u16> {
    array_at(bytes, offset).map(u16::from_be_bytes)
}

fn u64_be(bytes: &[u8], offset: usize) -> Result<u64> {
    array_at(bytes, offset).map(u64::from_be_bytes)
}

fn align_up(value: u64, alignment: u64) -> Result<u64> {
    value
        .checked_next_multiple_of(alignment)
        .ok_or_else(|| invalid("a section size is out of range"))
}

/// Bytes a signature takes, with its type field and padding, before the signed data starts.
fn signature_size(signature_type: u32) -> Result<usize> {
    match signature_type {
        0x0001_0000 | 0x0001_0003 => Ok(0x240),
        0x0001_0001 | 0x0001_0004 => Ok(0x140),
        0x0001_0002 | 0x0001_0005 => Ok(0x80),
        other => Err(invalid(format!("unknown signature type 0x{other:08X}"))),
    }
}

/// Refuse titles that do not run from a cartridge image. The low half of the title ID's upper
/// word is the category: <https://www.3dbrew.org/wiki/Titles#Title_IDs>.
fn require_cartridge_title(title_id: u64) -> Result<()> {
    let kind = match (title_id >> 32) as u32 {
        // Applications, download play children, and demos.
        0x0004_0000..=0x0004_0002 => return Ok(()),
        0x0004_000E => "an update",
        0x0004_008C => "downloadable content",
        0x0004_8004 | 0x0004_8005 | 0x0004_800F => "a DSi title",
        upper if upper >> 16 == 0x0004 => "a system title",
        _ => "not a Nintendo 3DS game",
    };
    Err(RomWeaverError::ValidationCode(ValidationCodeError::new(ERROR_CODE_CIA_UNSUPPORTED_TITLE)
        .with_message(format!(
            "this CIA is {kind} (title ID {title_id:016X}), which has no cartridge image form. Only games, demos, and homebrew convert to CCI"
        ))
        .with_field("title_id", format!("{title_id:016X}"))))
}

/// The bytes in one size unit of a Nintendo 3DS NCSD or NCCH header. Sizes MUST use the unit
/// exponent in the header's flags, rather than assuming 512-byte units:
/// <https://www.3dbrew.org/wiki/NCSD#Partition_Flags>, <https://www.3dbrew.org/wiki/NCCH#NCCH_Flags>.
pub fn three_ds_media_unit(header: &[u8; NCCH_HEADER_SIZE]) -> Result<u64> {
    let shift = header[0x18E];
    if shift > MEDIA_UNIT_MAX_SHIFT {
        return Err(RomWeaverError::Validation(
            "invalid 3DS media unit size".into(),
        ));
    }
    Ok(MEDIA_UNIT << shift)
}

/// The bytes an NCCH partition says it holds, and proof that it is readable without keys.
fn check_ncch_header(index: u16, header: &[u8; NCCH_HEADER_SIZE], size: u64) -> Result<()> {
    // An encrypted content has a clear flag in neither place, so its magic is noise.
    if &header[0x100..0x104] != b"NCCH" {
        return Err(invalid(format!("content {index} is not an NCCH partition")));
    }
    if header[0x18F] & NCCH_FLAG_NO_CRYPTO == 0 {
        debug!(index, "cia content is an encrypted NCCH");
        return Err(encrypted_error());
    }
    let media_unit = three_ds_media_unit(header)
        .map_err(|_| invalid(format!("content {index} has a bad media unit size")))?;
    let ncch_size = u64::from(u32_le(header, 0x104)?)
        .checked_mul(media_unit)
        .ok_or_else(|| invalid(format!("content {index} has a bad size")))?;
    if ncch_size < NCCH_HEADER_SIZE as u64 || ncch_size > size {
        return Err(invalid(format!(
            "content {index} holds {size} bytes, but its partition needs {ncch_size}"
        )));
    }
    Ok(())
}

impl CiaPackage {
    fn read(source: &Path, file: &mut File) -> Result<Self> {
        let file_size = file.metadata()?.len();
        let mut header = vec![0_u8; CIA_HEADER_SIZE];
        if file_size < header.len() as u64 {
            return Err(invalid("the file ends inside its header"));
        }
        file.seek(SeekFrom::Start(0))?;
        file.read_exact(&mut header)?;
        if header[..4] != CIA_HEADER_SIZE_BYTES {
            return Err(invalid("the header size is not 0x2020"));
        }

        let certificates_size = u64::from(u32_le(&header, 0x08)?);
        let ticket_size = u64::from(u32_le(&header, 0x0C)?);
        let tmd_size = u64::from(u32_le(&header, 0x10)?);
        let content_size = array_at(&header, 0x18).map(u64::from_le_bytes)?;
        // Four u32 sizes cannot overflow a u64.
        let mut tmd_offset = align_up(CIA_HEADER_SIZE as u64, CIA_SECTION_ALIGNMENT)?;
        tmd_offset = align_up(tmd_offset + certificates_size, CIA_SECTION_ALIGNMENT)?;
        tmd_offset = align_up(tmd_offset + ticket_size, CIA_SECTION_ALIGNMENT)?;
        let content_offset = align_up(tmd_offset + tmd_size, CIA_SECTION_ALIGNMENT)?;
        let content_end = content_offset
            .checked_add(content_size)
            .ok_or_else(|| invalid("a section size is out of range"))?;
        if content_end > file_size {
            return Err(invalid(format!(
                "the file is cut short: it holds {file_size} bytes, but its contents end at {content_end}"
            )));
        }
        if tmd_size > TMD_MAX_SIZE {
            return Err(invalid("the title metadata is too large"));
        }

        file.seek(SeekFrom::Start(tmd_offset))?;
        let mut tmd = vec![0_u8; tmd_size as usize];
        file.read_exact(&mut tmd)?;
        let package = Self::from_tmd(file, &header, &tmd, content_offset..content_end)?;
        debug!(
            source = %source.display(),
            title_id = %format!("{:016X}", package.title_id),
            contents = package.contents.len(),
            content_offset,
            content_size,
            "cia parsed"
        );
        Ok(package)
    }

    fn from_tmd(
        file: &mut File,
        cia_header: &[u8],
        tmd: &[u8],
        content_section: Range<u64>,
    ) -> Result<Self> {
        let signature = signature_size(array_at(tmd, 0).map(u32::from_be_bytes)?)?;
        let body = tmd
            .get(signature..)
            .ok_or_else(|| invalid("the title metadata ends early"))?;
        let title_id = u64_be(body, 0x4C)?;
        // Named before the encryption check: decrypting an update would not make it convert.
        require_cartridge_title(title_id)?;
        let save_data_size = u32_le(body, 0x5A)?;
        let title_version = u16_be(body, 0x9C)?;
        let content_count = usize::from(u16_be(body, 0x9E)?);

        let mut contents = Vec::new();
        let mut offset = content_section.start;
        for record_index in 0..content_count {
            let record: [u8; TMD_CONTENT_RECORD_SIZE] = array_at(
                body,
                TMD_HEADER_SIZE + TMD_CONTENT_INFO_SIZE + record_index * TMD_CONTENT_RECORD_SIZE,
            )?;
            let index = u16_be(&record, 0x04)?;
            // The header's bitmap lists the contents this package carries, highest bit first.
            let present = cia_header[CIA_CONTENT_INDEX_OFFSET + usize::from(index / 8)]
                & (0x80 >> (index % 8))
                != 0;
            if !present {
                debug!(index, "cia leaves out an optional content");
                continue;
            }
            if usize::from(index) >= NCSD_PARTITION_COUNT {
                return Err(invalid(format!(
                    "content {index} has no cartridge partition; a CCI holds partitions 0 to 7"
                )));
            }
            if contents
                .iter()
                .any(|content: &CiaContent| content.index == index)
            {
                return Err(invalid(format!("content {index} is listed twice")));
            }
            if u16_be(&record, 0x06)? & TMD_CONTENT_ENCRYPTED != 0 {
                debug!(index, "cia content is encrypted with the title key");
                return Err(encrypted_error());
            }
            let size = u64_be(&record, 0x08)?;
            let end = offset
                .checked_add(size)
                .filter(|end| *end <= content_section.end)
                .ok_or_else(|| invalid(format!("content {index} runs past the content section")))?;
            if size < NCCH_HEADER_SIZE as u64 {
                return Err(invalid(format!("content {index} is too small")));
            }
            let mut ncch_header = [0_u8; NCCH_HEADER_SIZE];
            file.seek(SeekFrom::Start(offset))?;
            file.read_exact(&mut ncch_header)?;
            check_ncch_header(index, &ncch_header, size)?;
            contents.push(CiaContent {
                index,
                offset,
                size,
                sha256: array_at(&record, 0x10)?,
                ncch_header,
            });
            offset = end;
        }
        if !contents.iter().any(|content| content.index == 0) {
            return Err(invalid("it has no game partition (content 0)"));
        }
        Ok(Self {
            title_id,
            title_version,
            save_data_size,
            contents,
        })
    }

    /// Partitions follow each other from 0x4000 in content order, on media unit boundaries.
    fn cci_layout(&self) -> Result<CciLayout> {
        let too_large = || invalid("its contents do not fit on an 8 GiB game card");
        let mut offset = CCI_HEADER_SIZE as u64;
        let mut partitions = Vec::with_capacity(self.contents.len());
        for content in &self.contents {
            let size = align_up(content.size, MEDIA_UNIT)?;
            partitions.push(CciPartition {
                offset: u32::try_from(offset / MEDIA_UNIT).map_err(|_| too_large())?,
                size: u32::try_from(size / MEDIA_UNIT).map_err(|_| too_large())?,
            });
            offset = offset
                .checked_add(size)
                .filter(|end| *end <= CCI_MAX_CARD_SIZE)
                .ok_or_else(too_large)?;
        }
        Ok(CciLayout {
            partitions,
            file_size: offset,
            card_size: offset.next_power_of_two().max(CCI_MIN_CARD_SIZE),
        })
    }

    fn cci_header(&self, layout: &CciLayout) -> Result<Vec<u8>> {
        let mut header = vec![0_u8; CCI_HEADER_SIZE];
        let mut put = |offset: usize, bytes: &[u8]| {
            header[offset..offset + bytes.len()].copy_from_slice(bytes);
        };
        // The RSA signature at 0x00 stays zero: only Nintendo can sign a cartridge header.
        put(0x100, b"NCSD");
        let card_units = u32::try_from(layout.card_size / MEDIA_UNIT)
            .map_err(|_| invalid("its card size is out of range"))?;
        put(0x104, &card_units.to_le_bytes());
        put(0x108, &self.title_id.to_le_bytes());
        for (content, partition) in self.contents.iter().zip(&layout.partitions) {
            let slot = usize::from(content.index);
            put(0x120 + slot * 8, &partition.offset.to_le_bytes());
            put(0x124 + slot * 8, &partition.size.to_le_bytes());
            put(0x190 + slot * 8, &content.ncch_header[0x108..0x110]);
        }
        // Card flags: save chip (1 NOR flash, 2 none), CTR platform, Card1 media.
        put(0x18B, &[if self.save_data_size == 0 { 2 } else { 1 }]);
        put(0x18C, &[1, 1]);
        // Card1 keeps its save outside the image, so it has no writable address.
        put(CCI_CARD_INFO_OFFSET, &u32::MAX.to_le_bytes());
        put(CCI_USED_SIZE_OFFSET, &layout.file_size.to_le_bytes());
        put(CCI_TITLE_VERSION_OFFSET, &self.title_version.to_le_bytes());
        put(CCI_INITIAL_DATA_OFFSET, &self.title_id.to_le_bytes());
        if let Some(program) = self.contents.iter().find(|content| content.index == 0) {
            put(CCI_NCCH_COPY_OFFSET, &program.ncch_header[0x100..]);
        }
        Ok(header)
    }
}

/// A conversion that passed every check, with its output not yet written.
struct CciPlan {
    source_file: File,
    package: CiaPackage,
    layout: CciLayout,
    output_path: PathBuf,
}

impl CiaContainerHandler {
    fn output_name(source: &Path) -> String {
        let stem = source
            .file_stem()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or("output");
        format!("{stem}.cci")
    }

    fn read_package(source: &Path) -> Result<(File, CiaPackage)> {
        let mut file = File::open(source)?;
        let package = CiaPackage::read(source, &mut file)?;
        Ok((file, package))
    }

    /// Everything that can refuse the conversion before any output exists.
    fn plan_extract(request: &ContainerExtractRequest) -> Result<CciPlan> {
        let output_name = Self::output_name(&request.source);
        request.ensure_single_output_selected(&output_name)?;
        let (source_file, package) = Self::read_package(&request.source)?;
        let layout = package.cci_layout()?;
        let output_path = request.out_dir.join(output_name);
        ensure_output_is_not_source(CIA.name, &request.source, &output_path)?;
        Ok(CciPlan {
            source_file,
            package,
            layout,
            output_path,
        })
    }
}

impl CciPlan {
    /// Writes the CCI in one forward pass and returns a warning for each content whose bytes do
    /// not match the hash in the title metadata.
    fn write_cci(
        &mut self,
        progress: &ContainerProgressContext<'_>,
        mut write: impl FnMut(&[u8]) -> Result<()>,
    ) -> Result<Vec<String>> {
        let Self {
            source_file,
            package,
            layout,
            ..
        } = self;
        let context = progress.context;
        let label = format!("extracting `{}`", CIA.name);
        let bucket = AtomicU8::new(0);
        write(&package.cci_header(layout)?)?;
        let mut written = CCI_HEADER_SIZE as u64;
        let mut buffer = vec![0_u8; copy_progress_buffer_size(layout.file_size)];
        let mut warnings = Vec::new();
        for (content, partition) in package.contents.iter().zip(&layout.partitions) {
            source_file.seek(SeekFrom::Start(content.offset))?;
            let mut digest = Sha256::new();
            let mut remaining = content.size;
            while remaining > 0 {
                context.cancel().check()?;
                let wanted = remaining.min(buffer.len() as u64) as usize;
                source_file.read_exact(&mut buffer[..wanted])?;
                digest.update(&buffer[..wanted]);
                write(&buffer[..wanted])?;
                remaining -= wanted as u64;
                written += wanted as u64;
                maybe_emit_container_byte_progress(
                    context,
                    written,
                    layout.file_size,
                    ContainerByteProgress {
                        command: progress.command,
                        format: progress.format,
                        stage: progress.stage,
                        label: &label,
                        thread_execution: progress.thread_execution,
                        emitted_progress_bucket: &bucket,
                    },
                );
            }
            let padding = u64::from(partition.size) * MEDIA_UNIT - content.size;
            write(&[0_u8; MEDIA_UNIT as usize][..padding as usize])?;
            written += padding;
            if digest.finalize().as_slice() != content.sha256 {
                debug!(index = content.index, "cia content hash mismatch");
                warnings.push(format!(
                    "content {} does not match its SHA-256 in the CIA's title metadata; the CIA may be damaged, or decrypted by a tool that kept the old hash",
                    content.index
                ));
            }
        }
        Ok(warnings)
    }
}

impl ContainerHandlerOperations for CiaContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        &CIA
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        // The header size, then the package type and version, which are both zero.
        if file_starts_with(source, &[0x20, 0x20, 0, 0, 0, 0, 0, 0]) {
            ProbeConfidence::Signature
        } else {
            ProbeConfidence::Extension
        }
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let (_, package) = Self::read_package(&request.source)?;
        Ok(OperationReport::succeeded(
            OperationFamily::Container,
            Some(CIA.name.to_string()),
            "probe",
            format!(
                "cia: title ID {:016X}, {} content(s)",
                package.title_id,
                package.contents.len()
            ),
            Some(100.0),
            context.single_thread_execution(),
        ))
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(vec![Self::output_name(&request.source)])
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let mut plan = Self::plan_extract(request)?;
        let output_path = plan.output_path.clone();
        let CciLayout {
            file_size,
            card_size,
            ..
        } = plan.layout;
        let execution = context.plan_threads(ThreadCapability::single_threaded());
        debug!(format = CIA.name, file_size, card_size, "cia to cci start");

        fs::create_dir_all(&request.out_dir)?;
        let mut hasher = ExtractHasher::new(context, Some(file_size), &output_path, 1)?;
        let mut output =
            BufWriter::new(create_extract_output_file(&output_path, request.overwrite)?);
        let written = plan
            .write_cci(
                &ContainerProgressContext {
                    context,
                    command: "extract",
                    format: CIA.name,
                    stage: "extract",
                    thread_execution: Some(&execution),
                },
                |bytes| {
                    hasher.update(bytes)?;
                    Ok(output.write_all(bytes)?)
                },
            )
            .and_then(|warnings| {
                output.flush()?;
                Ok(warnings)
            });
        // Close the output first: Windows cannot remove an open file.
        drop(output);
        let finished = written.and_then(|warnings| Ok((warnings, hasher.finish(&output_path)?)));
        let (warnings, checksum) = match finished {
            Ok(finished) => finished,
            Err(error) => {
                let _ = fs::remove_file(&output_path);
                return Err(error);
            }
        };

        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(CIA.name.to_string()),
            "extract",
            format!(
                "converted `{}` to `{}` ({} bytes written)",
                request.source.display(),
                output_path.display(),
                file_size
            ),
            Some(100.0),
            Some(execution.clone()),
        );
        let report = attach_extraction_details(report, 1, 1, file_size, &execution);
        let mut report = attach_extract_checksum_details(report, checksum.into_iter().collect());
        attach_integrity_warnings(&mut report, warnings);
        Ok(attach_emitted_file_paths(report, &[output_path]))
    }

    fn validate_extract(
        &self,
        request: &ContainerExtractRequest,
        _context: &OperationContext,
    ) -> Result<()> {
        let plan = Self::plan_extract(request)?;
        check_output_available(&plan.output_path, request.overwrite)
    }

    fn create(
        &self,
        _request: &ContainerCreateRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        Err(extract_only_create_error(CIA.name))
    }
}

#[cfg(test)]
#[path = "../../tests/unit/cia.rs"]
mod tests;
