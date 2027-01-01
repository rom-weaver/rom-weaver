use crate::chd_rs::Result;
use num_traits::ToPrimitive;

use crate::chd_rs::Error;

#[allow(unused_imports)]
use crc::{CRC_16_IBM_3740, CRC_32_ISO_HDLC, Crc};

// CRC16 table in hashing.cpp indicates CRC16/CCITT, but constants
// are consistent with CRC16/CCITT-FALSE, which is CRC-16/IBM-3740
pub(crate) const CRC16: Crc<u16> = Crc::<u16>::new(&CRC_16_IBM_3740);

// The polynomial matches up (0x04c11db7 reflected = 0xedb88320), and
// checking with zlib crc32.c matches the check 0xcbf43926 for
// "12345678".
const CRC32: Crc<u32> = Crc::<u32>::new(&CRC_32_ISO_HDLC);

/// Crate-private trait for the implementation of a CHD-compatible CRC instance for
/// CRC bit widths.
pub(crate) trait BlockChecksum {
    /// Checks the integrity of the decompressed data with the CHD hunk checksum for
    /// the given bit width using the CHD-native CRC instance for that bit width.
    ///
    /// If the `crc` provided is `None`, this function always returns `Ok`.
    ///
    /// This function should only be used to verify decompressed hunks.
    fn verify_block_checksum<C: ToPrimitive, R>(crc: Option<C>, buf: &[u8], result: R)
    -> Result<R>;
}

impl BlockChecksum for Crc<u16> {
    #[inline(always)]
    #[allow(unused_variables)]
    fn verify_block_checksum<C: ToPrimitive, R>(
        crc: Option<C>,
        buf: &[u8],
        result: R,
    ) -> Result<R> {
        match crc.and_then(|f| f.to_u16()) {
            Some(crc) if CRC16.checksum(buf) != crc => Err(Error::DecompressionError),
            _ => Ok(result),
        }
    }
}

impl BlockChecksum for Crc<u32> {
    #[inline(always)]
    #[allow(unused_variables)]
    fn verify_block_checksum<C: ToPrimitive, R>(
        crc: Option<C>,
        buf: &[u8],
        result: R,
    ) -> Result<R> {
        match crc.and_then(|f| f.to_u32()) {
            Some(crc) if CRC32.checksum(buf) != crc => Err(Error::DecompressionError),
            _ => Ok(result),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The published check values of both algorithms for "123456789".
    const DATA: &[u8] = b"123456789";

    #[test]
    fn a_crc16_mismatch_is_a_decompression_error() {
        let verify = |crc: Option<u32>| Crc::<u16>::verify_block_checksum(crc, DATA, 7);
        assert_eq!(verify(Some(0x29b1)).unwrap(), 7);
        assert_eq!(verify(None).unwrap(), 7);
        assert!(matches!(
            verify(Some(0x29b0)),
            Err(Error::DecompressionError)
        ));
    }

    #[test]
    fn a_crc32_mismatch_is_a_decompression_error() {
        let verify = |crc: Option<u32>| Crc::<u32>::verify_block_checksum(crc, DATA, 7);
        assert_eq!(verify(Some(0xcbf4_3926)).unwrap(), 7);
        assert_eq!(verify(None).unwrap(), 7);
        assert!(matches!(
            verify(Some(0xcbf4_3927)),
            Err(Error::DecompressionError)
        ));
    }
}
