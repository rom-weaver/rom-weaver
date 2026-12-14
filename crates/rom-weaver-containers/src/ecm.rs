//! Decoder for ECM (Error Code Modeler) CD images, the format of Neill Corlett's `ecm`/`unecm`
//! tools. ECM drops the sync, header, EDC, and ECC bytes that can be recomputed from a sector's
//! user data, and stores everything else verbatim.
//!
//! Layout: the magic `ECM\0`, then records of one type (raw bytes, mode 1, mode 2 form 1, or
//! mode 2 form 2 sectors) with a repeat count, an end marker, and the EDC of the whole decoded
//! output as a little-endian `u32`.

use std::io::{self, Read, Seek};
use std::ops::Range;

use rom_weaver_core::{Result, RomWeaverError};
use tracing::{debug, trace};

use crate::cd_sector::{
    RAW_SECTOR_SIZE, SYNC_PATTERN, edc_update, fill_mode1_edc_ecc, fill_mode2_form1_edc_ecc,
    fill_mode2_form2_edc,
};

pub(crate) const ECM_MAGIC: [u8; 4] = *b"ECM\0";

/// Stored count that marks the end of the records.
const END_OF_RECORDS: u32 = 0xFFFF_FFFF;

const MODE1_ADDRESS: Range<usize> = 0x0C..0x0F;
const MODE1_MODE_OFFSET: usize = 0x0F;
const MODE1_USER_DATA: Range<usize> = 0x10..0x810;
const MODE2_SUBHEADER: Range<usize> = 0x10..0x14;
const MODE2_SUBHEADER_COPY: Range<usize> = 0x14..0x18;
const MODE2_FORM1_STORED: Range<usize> = 0x14..0x818;
const MODE2_FORM2_STORED: Range<usize> = 0x14..0x92C;
/// Mode 2 sectors decode without the sync and header, as 2336-byte `MODE2/2336` sectors.
const MODE2_DECODED: Range<usize> = 0x10..RAW_SECTOR_SIZE;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RecordKind {
    Raw,
    Mode1,
    Mode2Form1,
    Mode2Form2,
}

impl RecordKind {
    fn from_type_bits(bits: u8) -> Self {
        match bits & 3 {
            0 => Self::Raw,
            1 => Self::Mode1,
            2 => Self::Mode2Form1,
            _ => Self::Mode2Form2,
        }
    }

    /// Bytes one counted unit (a byte for raw records, a sector otherwise) takes in the ECM file.
    fn encoded_unit_bytes(self) -> u64 {
        match self {
            Self::Raw => 1,
            Self::Mode1 => (MODE1_ADDRESS.len() + MODE1_USER_DATA.len()) as u64,
            Self::Mode2Form1 => MODE2_FORM1_STORED.len() as u64,
            Self::Mode2Form2 => MODE2_FORM2_STORED.len() as u64,
        }
    }

    /// Bytes one counted unit decodes to.
    fn decoded_unit_bytes(self) -> u64 {
        match self {
            Self::Raw => 1,
            Self::Mode1 => RAW_SECTOR_SIZE as u64,
            Self::Mode2Form1 | Self::Mode2Form2 => MODE2_DECODED.len() as u64,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Record {
    kind: RecordKind,
    remaining: u64,
}

fn truncated_error() -> RomWeaverError {
    RomWeaverError::Validation("ecm stream ends before its end marker and checksum".to_string())
}

fn read_exact_or_truncated(input: &mut impl Read, buffer: &mut [u8]) -> Result<()> {
    input.read_exact(buffer).map_err(|error| {
        if error.kind() == io::ErrorKind::UnexpectedEof {
            truncated_error()
        } else {
            error.into()
        }
    })
}

fn read_byte(input: &mut impl Read) -> Result<u8> {
    let mut byte = [0u8; 1];
    read_exact_or_truncated(input, &mut byte)?;
    Ok(byte[0])
}

fn read_magic(input: &mut impl Read) -> Result<()> {
    let mut magic = [0u8; ECM_MAGIC.len()];
    read_exact_or_truncated(input, &mut magic)?;
    if magic != ECM_MAGIC {
        return Err(RomWeaverError::Validation(
            "not an ecm image: missing `ECM\\0` signature".to_string(),
        ));
    }
    Ok(())
}

/// Read the next record header, or `None` at the end marker.
///
/// The stored count (one less than the real count) is 5 bits in the first byte plus 7 bits per
/// continuation byte. Like `unecm`, reject a count that does not fit in 32 bits.
fn read_record_header(input: &mut impl Read) -> Result<Option<Record>> {
    let mut byte = read_byte(input)?;
    let kind = RecordKind::from_type_bits(byte);
    let mut stored_count = u32::from((byte >> 2) & 0x1F);
    let mut bits = 5u32;
    while byte & 0x80 != 0 {
        byte = read_byte(input)?;
        let value = u32::from(byte & 0x7F);
        if bits > 31 || value >= 0x8000_0000 >> (bits - 1) {
            return Err(RomWeaverError::Validation(
                "ecm record header is corrupt: count does not fit in 32 bits".to_string(),
            ));
        }
        stored_count |= value << bits;
        bits += 7;
    }
    if stored_count == END_OF_RECORDS {
        return Ok(None);
    }
    Ok(Some(Record {
        kind,
        remaining: u64::from(stored_count) + 1,
    }))
}

fn read_stored_checksum(input: &mut impl Read) -> Result<u32> {
    let mut stored = [0u8; 4];
    read_exact_or_truncated(input, &mut stored)?;
    Ok(u32::from_le_bytes(stored))
}

/// The decoded size of the ECM image in `input`, read from its record headers without decoding.
pub(crate) fn ecm_decoded_size<R: Read + Seek>(input: &mut R) -> Result<u64> {
    read_magic(input)?;
    let mut decoded = 0u64;
    while let Some(record) = read_record_header(input)? {
        let skip = record.remaining * record.kind.encoded_unit_bytes();
        let skip = i64::try_from(skip).map_err(|_| truncated_error())?;
        input.seek_relative(skip)?;
        decoded += record.remaining * record.kind.decoded_unit_bytes();
    }
    read_stored_checksum(input)?;
    Ok(decoded)
}

/// Running EDC over every decoded byte, checked against the value stored after the end marker.
#[derive(Default)]
struct DecodedChecksum {
    edc: u32,
    bytes: u64,
}

impl DecodedChecksum {
    fn update(&mut self, decoded: &[u8]) {
        self.edc = edc_update(self.edc, decoded);
        self.bytes += decoded.len() as u64;
    }
}

/// Streams the decoded image out of an ECM file and verifies its checksum at the end.
pub(crate) struct EcmDecoder<R> {
    input: R,
    sector: [u8; RAW_SECTOR_SIZE],
    pending: Range<usize>,
    record: Option<Record>,
    checksum: DecodedChecksum,
    finished: bool,
}

impl<R: Read> EcmDecoder<R> {
    /// Check the ECM signature at the start of `input`.
    pub(crate) fn new(mut input: R) -> Result<Self> {
        read_magic(&mut input)?;
        Ok(Self {
            input,
            sector: [0u8; RAW_SECTOR_SIZE],
            pending: 0..0,
            record: None,
            checksum: DecodedChecksum::default(),
            finished: false,
        })
    }

    /// Fill `buffer` with decoded bytes. Returns less than its length only at the end of the
    /// image, and 0 once the end marker and a matching checksum have been read.
    pub(crate) fn read_decoded(&mut self, buffer: &mut [u8]) -> Result<usize> {
        let mut filled = 0;
        while filled < buffer.len() {
            let read = self.read_next(&mut buffer[filled..])?;
            if read == 0 {
                break;
            }
            filled += read;
        }
        Ok(filled)
    }

    /// Decode into `buffer` up to the end of the current sector or raw run.
    fn read_next(&mut self, buffer: &mut [u8]) -> Result<usize> {
        if buffer.is_empty() {
            return Ok(0);
        }
        loop {
            if !self.pending.is_empty() {
                let len = self.pending.len().min(buffer.len());
                let start = self.pending.start;
                buffer[..len].copy_from_slice(&self.sector[start..start + len]);
                self.pending.start += len;
                return Ok(len);
            }
            if self.finished {
                return Ok(0);
            }
            let record = match self.record {
                Some(record) if record.remaining > 0 => record,
                _ => match read_record_header(&mut self.input)? {
                    Some(record) => {
                        trace!(kind = ?record.kind, count = record.remaining, "ecm record");
                        record
                    }
                    None => {
                        self.verify_checksum()?;
                        return Ok(0);
                    }
                },
            };
            if record.kind == RecordKind::Raw {
                let len = usize::try_from(record.remaining)
                    .unwrap_or(usize::MAX)
                    .min(buffer.len());
                read_exact_or_truncated(&mut self.input, &mut buffer[..len])?;
                self.checksum.update(&buffer[..len]);
                self.record = Some(Record {
                    remaining: record.remaining - len as u64,
                    ..record
                });
                return Ok(len);
            }
            self.decode_sector(record.kind)?;
            self.record = Some(Record {
                remaining: record.remaining - 1,
                ..record
            });
        }
    }

    fn decode_sector(&mut self, kind: RecordKind) -> Result<()> {
        let sector = &mut self.sector;
        match kind {
            RecordKind::Mode1 => {
                sector[..SYNC_PATTERN.len()].copy_from_slice(&SYNC_PATTERN);
                read_exact_or_truncated(&mut self.input, &mut sector[MODE1_ADDRESS])?;
                sector[MODE1_MODE_OFFSET] = 1;
                read_exact_or_truncated(&mut self.input, &mut sector[MODE1_USER_DATA])?;
                fill_mode1_edc_ecc(sector);
                self.pending = 0..RAW_SECTOR_SIZE;
            }
            RecordKind::Mode2Form1 | RecordKind::Mode2Form2 => {
                let stored = if kind == RecordKind::Mode2Form1 {
                    MODE2_FORM1_STORED
                } else {
                    MODE2_FORM2_STORED
                };
                read_exact_or_truncated(&mut self.input, &mut sector[stored])?;
                sector.copy_within(MODE2_SUBHEADER_COPY, MODE2_SUBHEADER.start);
                if kind == RecordKind::Mode2Form1 {
                    fill_mode2_form1_edc_ecc(sector);
                } else {
                    fill_mode2_form2_edc(sector);
                }
                self.pending = MODE2_DECODED;
            }
            RecordKind::Raw => unreachable!("raw records copy straight to the caller's buffer"),
        }
        self.checksum.update(&self.sector[self.pending.clone()]);
        Ok(())
    }

    fn verify_checksum(&mut self) -> Result<()> {
        let stored = read_stored_checksum(&mut self.input)?;
        debug!(
            decoded_bytes = self.checksum.bytes,
            stored = format_args!("{stored:08x}"),
            computed = format_args!("{:08x}", self.checksum.edc),
            "ecm end of records"
        );
        if stored != self.checksum.edc {
            return Err(RomWeaverError::Validation(format!(
                "ecm checksum mismatch: stored {stored:08x}, decoded data has {:08x}",
                self.checksum.edc
            )));
        }
        self.finished = true;
        Ok(())
    }
}

impl<R: Read> Read for EcmDecoder<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.read_decoded(buffer)
            .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error.to_string()))
    }
}

#[cfg(test)]
#[path = "../tests/unit/ecm.rs"]
mod tests;
