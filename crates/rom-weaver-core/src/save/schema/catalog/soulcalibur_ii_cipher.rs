//! The SoulCalibur II stream cipher and checksums shared by the GameCube and PlayStation 2 saves.
//! Every function takes the 0x2000-byte save region, not the whole card or memory-card file.
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/soulcalibur-ii/saveEditor>

pub(super) const SAVE_SIZE: usize = 0x2000;
/// A 16-bit key checksum sits here as a little-endian word.
/// The stream xor takes its key from this word and leaves it untouched.
/// So one routine both decodes and encodes.
pub(super) const KEY: usize = 0x1ff6;
/// A 64-bit value derived from the key sits here.
pub(super) const MAIN: usize = 0x1ff8;

/// Applies the stream xor in place.
/// The final ten bytes hold the key and the main checksum.
/// They stay as they are.
pub(super) fn obfuscate(data: &mut [u8]) {
    let key = u16::from_le_bytes([data[KEY], data[KEY + 1]]);
    let mut xor = ((key >> 3) | ((key & 0x7) << 13)) ^ 0xeb7d;
    for byte in &mut data[..SAVE_SIZE - 0xa] {
        *byte ^= xor as u8;
        xor = ((xor >> 1) | ((xor & 1) << 15))
            .wrapping_mul(5)
            .wrapping_add(1);
    }
}

/// The key checksum over the decoded bytes before the key word.
pub(super) fn key_checksum(region: &[u8]) -> u16 {
    let sum = region[..KEY].chunks_exact(2).fold(0xa2f1u16, |sum, pair| {
        sum.wrapping_add(u16::from(pair[0]) * 7)
            .wrapping_add(u16::from(pair[1]) * 7)
    }) ^ 0xeb7d;
    sum.rotate_left(3)
}

/// The two little-endian words of the main checksum: `BESTGAME` xor-ed with a key stream that starts
/// at the key word.
pub(super) fn main_checksum(region: &[u8]) -> [u32; 2] {
    let mut xor = u16::from_le_bytes([region[KEY], region[KEY + 1]]);
    let mut words = [0u32; 2];
    for (index, letter) in b"BESTGAME".iter().enumerate() {
        words[index / 4] |= u32::from(*letter ^ xor as u8) << ((index % 4) * 8);
        xor = ((xor >> 5) | ((xor & 0x1f) << 11))
            .wrapping_mul(5)
            .wrapping_add(1);
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zeros_with_key(key: u16) -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[KEY..KEY + 2].copy_from_slice(&key.to_le_bytes());
        bytes
    }

    fn known_plain() -> Vec<u8> {
        let mut plain = vec![0u8; SAVE_SIZE];
        plain[0] = 1;
        plain[0x1ff5] = 2;
        plain[KEY..KEY + 2].copy_from_slice(&0x43dau16.to_le_bytes());
        plain
    }

    #[test]
    fn the_stream_xor_starts_from_the_key_and_spares_the_last_ten_bytes() {
        // Key 0x43da seeds xor = 0x487b ^ 0xeb7d = 0xa306.
        // So the first stream byte is 0x06.
        let mut data = zeros_with_key(0x43da);
        obfuscate(&mut data);
        assert_eq!(data[..6], [0x06, 0x90, 0xe9, 0x45, 0x2b, 0x6a]);
        assert_eq!(data[KEY..KEY + 2], [0xda, 0x43]);
        assert!(data[MAIN..].iter().all(|byte| *byte == 0));
    }

    #[test]
    fn the_stream_cipher_covers_the_bytes_before_the_key() {
        let mut bytes = zeros_with_key(0x1656);
        obfuscate(&mut bytes);
        assert_eq!(
            bytes[..16],
            [
                0xb7, 0x48, 0xb5, 0xc3, 0x66, 0x80, 0xc1, 0x61, 0x71, 0x99, 0xfd, 0x77, 0xa8, 0x25,
                0xdb, 0x22
            ]
        );
        assert_eq!(bytes[KEY - 2..KEY], [0x27, 0x60]);
        assert_eq!(bytes[KEY..], [0x56, 0x16, 0, 0, 0, 0, 0, 0, 0, 0]);
    }

    #[test]
    fn the_key_checksum_has_hand_computed_values() {
        // Zero data: 0xa2f1 ^ 0xeb7d = 0x498c, rotated left by 3 is 0x4c62.
        assert_eq!(key_checksum(&vec![0; SAVE_SIZE]), 0x4c62);
        // Words (1, 0) and (0, 2) add 7 and 14.
        // So 0xa2f1 + 21 = 0xa306, ^ 0xeb7d = 0x487b, rotated 0x43da.
        assert_eq!(key_checksum(&known_plain()), 0x43da);
        let bytes: Vec<u8> = (0..SAVE_SIZE).map(|index| (index * 31 + 7) as u8).collect();
        assert_eq!(key_checksum(&bytes), 0x06df);
    }

    #[test]
    fn the_main_checksum_xors_bestgame_with_the_key_stream() {
        // With key 0x43da, 'B' ^ 0xda = 0x98.
        // The key stream rotates and multiplies from there.
        assert_eq!(main_checksum(&known_plain()), [0x3276_d298, 0x3539_b857]);
    }

    /// Stored checksums of the real Game Tools Collection saves `soulcalibur-ii/playstation-2/europe.ps2`
    /// and `japan.ps2`: the key word at 0x1ff6 and the checksum bytes at 0x1ff8.
    #[test]
    fn the_main_checksum_matches_real_saves() {
        for (key, stored) in [
            (0x1656u16, [0x14, 0x3e, 0x5b, 0xc5, 0x8a, 0x56, 0xec, 0xe7]),
            (0x0aee, [0xac, 0xf1, 0x91, 0x63, 0x31, 0x99, 0xca, 0x18]),
        ] {
            let words = main_checksum(&zeros_with_key(key));
            let mut bytes = [0u8; 8];
            bytes[..4].copy_from_slice(&words[0].to_le_bytes());
            bytes[4..].copy_from_slice(&words[1].to_le_bytes());
            assert_eq!(bytes, stored, "key {key:#x}");
        }
    }
}
