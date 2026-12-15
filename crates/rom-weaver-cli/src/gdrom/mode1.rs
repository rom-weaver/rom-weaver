//! Encode a cooked 2048-byte ISO9660 logical sector as a raw `MODE1/2352`
//! physical sector. Framing is regenerated, so damaged EDC/ECC bytes from an
//! input read through [`super::sector`] are not preserved.
//!
//! Regenerates sync, BCD address, mode, EDC, and P/Q ECC around 2048 user bytes.

use rom_weaver_containers::cd_sector::{SYNC_PATTERN, fill_mode1_edc_ecc};

pub use rom_weaver_containers::cd_sector::RAW_SECTOR_SIZE;

/// The size of one cooked logical sector (the user-data payload), in bytes.
pub const USER_DATA_SIZE: usize = 2048;

/// The LBA-to-address bias: physical address frame count = LBA + 150 (a
/// 2-second / 150-frame lead-in offset).
const ADDRESS_LBA_BIAS: u32 = 150;

/// Encode a byte as packed BCD: `((v / 10) << 4) | (v % 10)`.
fn to_bcd(v: u8) -> u8 {
    ((v / 10) << 4) | (v % 10)
}

/// Compute the 3-byte BCD MIN/SEC/FRAME address for an absolute `lba`.
///
/// GD-ROM minutes MUST continue into the high nibbles A..F beyond 99 minutes
/// (100 encodes as 0xA0). EDC/ECC covers the resulting address bytes.
fn address_bcd(lba: u32) -> [u8; 3] {
    let total_frames = lba.wrapping_add(ADDRESS_LBA_BIAS);
    let minute = total_frames / (75 * 60);
    let second = (total_frames / 75) % 60;
    let frame = total_frames % 75;
    [
        to_bcd(minute as u8),
        to_bcd(second as u8),
        to_bcd(frame as u8),
    ]
}

/// Encode a 2048-byte cooked sector into a 2352-byte raw `MODE1` physical
/// sector for the given absolute `lba`.
///
/// Emits sync, BCD address, mode, user data, EDC, zero field, and P/Q ECC.
pub fn encode_mode1_sector(lba: u32, user_data: &[u8; USER_DATA_SIZE]) -> [u8; RAW_SECTOR_SIZE] {
    let mut sector = [0u8; RAW_SECTOR_SIZE];

    // bytes 0..12: sync pattern.
    sector[0..12].copy_from_slice(&SYNC_PATTERN);

    // bytes 12..15: BCD address; byte 15: mode = 0x01.
    let addr = address_bcd(lba);
    sector[12..15].copy_from_slice(&addr);
    sector[15] = 0x01;

    // bytes 16..2064: the 2048 user-data bytes.
    sector[16..16 + USER_DATA_SIZE].copy_from_slice(user_data);

    // bytes 2064..2352: EDC, zero intermediate field, then P and Q Reed-Solomon parity.
    fill_mode1_edc_ecc(&mut sector);

    sector
}

#[cfg(test)]
mod private_tests {
    use super::*;

    #[test]
    fn bcd_encoding() {
        assert_eq!(to_bcd(0), 0x00);
        assert_eq!(to_bcd(9), 0x09);
        assert_eq!(to_bcd(10), 0x10);
        assert_eq!(to_bcd(59), 0x59);
        assert_eq!(to_bcd(74), 0x74);
    }

    #[test]
    fn address_for_lba_zero() {
        // LBA 0 -> frame 150 -> 00:02:00.
        assert_eq!(address_bcd(0), [0x00, 0x02, 0x00]);
    }

    #[test]
    fn address_for_lba_45000() {
        // 45000 + 150 = 45150 frames. 45150 / 4500 = 10 min; rem 150.
        // 150 / 75 = 2 sec; frame 0.
        assert_eq!(address_bcd(45000), [0x10, 0x02, 0x00]);
    }
}
