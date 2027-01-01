use super::regular_archive::regular_archive_read_operations;
use super::*;
use tracing::trace;

pub(crate) struct TarContainerHandler {
    descriptor: &'static FormatDescriptor,
}

impl TarContainerHandler {
    pub(crate) const fn new(descriptor: &'static FormatDescriptor) -> Self {
        Self { descriptor }
    }

    /// The codec around the tar and its signature, or `None` for a plain tar.
    fn compression(&self) -> Option<(LibarchiveReadFilter, &'static [u8])> {
        match self.descriptor.name {
            "tar.gz" => Some((LibarchiveReadFilter::Gzip, &GZIP_SIGNATURE)),
            "tar.bz2" => Some((LibarchiveReadFilter::Bzip2, &BZIP2_SIGNATURE)),
            "tar.xz" => Some((LibarchiveReadFilter::Xz, &XZ_SIGNATURE)),
            _ => None,
        }
    }

    fn decodes_to_tar_header(&self, source: &Path) -> bool {
        let Some((filter, signature)) = self.compression() else {
            return false;
        };
        if !file_starts_with(source, signature) {
            return false;
        }
        let is_tar = match self.read_first_block(source, filter) {
            Ok(block) => is_ustar_header(&block),
            Err(error) => {
                trace!(source = %source.display(), %error, "compressed tar check could not decode");
                false
            }
        };
        trace!(
            format = self.descriptor.name,
            source = %source.display(),
            is_tar,
            "compressed tar check"
        );
        is_tar
    }

    /// Decode the first tar block. Bytes past the end of a shorter payload stay zero.
    fn read_first_block(
        &self,
        source: &Path,
        filter: LibarchiveReadFilter,
    ) -> Result<[u8; TAR_BLOCK_BYTES]> {
        let name = self.descriptor.name;
        let mut archive = libarchive_open_read_stream(source, name, filter)?;
        let mut block = [0_u8; TAR_BLOCK_BYTES];
        let mut filled = 0;
        if archive.next_header(name)? {
            while filled < block.len() {
                let read = archive.read_data(&mut block[filled..], name)?;
                if read == 0 {
                    break;
                }
                filled += read;
            }
        }
        Ok(block)
    }
}

const TAR_BLOCK_BYTES: usize = 512;
const TAR_CHECKSUM_FIELD: std::ops::Range<usize> = 148..156;
const TAR_MAGIC_OFFSET: usize = 257;

/// True for a POSIX or GNU tar header: the `ustar` magic and a matching checksum.
fn is_ustar_header(block: &[u8; TAR_BLOCK_BYTES]) -> bool {
    if !block[TAR_MAGIC_OFFSET..].starts_with(b"ustar") {
        return false;
    }
    let stored = std::str::from_utf8(&block[TAR_CHECKSUM_FIELD])
        .ok()
        .and_then(|field| u32::from_str_radix(field.trim_matches(['\0', ' ']), 8).ok());
    // The checksum counts its own field as spaces.
    let computed = block
        .iter()
        .enumerate()
        .map(|(index, &byte)| {
            if TAR_CHECKSUM_FIELD.contains(&index) {
                u32::from(b' ')
            } else {
                u32::from(byte)
            }
        })
        .sum::<u32>();
    stored == Some(computed)
}

impl ContainerHandlerOperations for TarContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.descriptor
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        // Libarchive tar probing can succeed on arbitrary binary payloads, so a file without a
        // tar-family extension needs a compressed tar header that passes a stricter check.
        if !self.descriptor.matches_path(source) {
            return if self.decodes_to_tar_header(source) {
                ProbeConfidence::Signature
            } else {
                ProbeConfidence::Extension
            };
        }
        probe_regular_archive_with_libarchive(source, self.descriptor, LibarchiveProbeFormat::Tar)
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        regular_archive_probe_report(request, self.descriptor.name, false)
    }

    regular_archive_read_operations!();

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let _ = (request, context);
        Err(extract_only_create_error(self.descriptor.name))
    }
}
