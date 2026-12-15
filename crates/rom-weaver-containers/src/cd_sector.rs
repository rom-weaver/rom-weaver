//! CD-ROM raw sector EDC and P/Q ECC regeneration (ECMA-130).

use crate::chd_rs::cdrom::{CD_MAX_SECTOR_DATA, CD_MODE_OFFSET, CD_SYNC_HEADER, CD_SYNC_NUM_BYTES};
use crate::chd_rs::compression::ecc::ErrorCorrectedSector;

/// The size of one raw CD-ROM sector, in bytes.
pub const RAW_SECTOR_SIZE: usize = CD_MAX_SECTOR_DATA as usize;

/// The CD-ROM sync pattern that opens every data sector: `00 FF*10 00`.
pub const SYNC_PATTERN: [u8; CD_SYNC_NUM_BYTES] = CD_SYNC_HEADER;

const MODE1_EDC_END: usize = 0x810;
const MODE1_ZERO_FIELD: std::ops::Range<usize> = 0x814..0x81C;
const MODE2_SUBHEADER_START: usize = 0x10;
const MODE2_FORM1_EDC_END: usize = 0x818;
const MODE2_FORM2_EDC_END: usize = 0x92C;

/// Reflected CRC-32 table for the EDC polynomial `x^32 + x^31 + x^16 + x^15 + x^4 + x^3 + x + 1`.
const EDC_TABLE: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut index = 0;
    while index < 256 {
        let mut edc = index as u32;
        let mut bit = 0;
        while bit < 8 {
            edc = (edc >> 1) ^ if edc & 1 != 0 { 0xD801_8001 } else { 0 };
            bit += 1;
        }
        table[index] = edc;
        index += 1;
    }
    table
};

/// Continue a CD-ROM EDC (reflected CRC-32, initial value 0, no final xor) over `data`.
pub fn edc_update(edc: u32, data: &[u8]) -> u32 {
    data.iter().fold(edc, |edc, &byte| {
        (edc >> 8) ^ EDC_TABLE[((edc ^ u32::from(byte)) & 0xFF) as usize]
    })
}

fn write_edc(sector: &mut [u8; RAW_SECTOR_SIZE], start: usize, end: usize) {
    let edc = edc_update(0, &sector[start..end]);
    sector[end..end + 4].copy_from_slice(&edc.to_le_bytes());
}

/// Fill the EDC, zero field, and P/Q ECC of a mode 1 sector whose sync, header, mode byte, and
/// 2048 user bytes are already in place.
pub fn fill_mode1_edc_ecc(mut sector: &mut [u8; RAW_SECTOR_SIZE]) {
    write_edc(sector, 0, MODE1_EDC_END);
    sector[MODE1_ZERO_FIELD].fill(0);
    sector.generate_ecc();
}

/// Fill the EDC and P/Q ECC of a mode 2 form 1 sector whose subheader and 2048 user bytes are in
/// place. The ECC treats the four header bytes as zero, so the sector's mode byte is set to 2.
pub(crate) fn fill_mode2_form1_edc_ecc(mut sector: &mut [u8; RAW_SECTOR_SIZE]) {
    sector[CD_MODE_OFFSET] = 2;
    write_edc(sector, MODE2_SUBHEADER_START, MODE2_FORM1_EDC_END);
    sector.generate_ecc();
}

/// Fill the EDC of a mode 2 form 2 sector whose subheader and 2324 user bytes are in place.
pub(crate) fn fill_mode2_form2_edc(sector: &mut [u8; RAW_SECTOR_SIZE]) {
    write_edc(sector, MODE2_SUBHEADER_START, MODE2_FORM2_EDC_END);
}
