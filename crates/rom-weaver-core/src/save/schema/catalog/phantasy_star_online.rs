//! Phantasy Star Online Episode I & II (GameCube `.gci` character file).
//!
//! The file layout, cipher, field offsets, and limits are facts from
//! [newserv](https://github.com/fuzziqersoftware/newserv/tree/4443ae975a291571f0cb8c5a99912eeaa2381d42):
//! `src/SaveFileFormats.hh` (`PSOGCIFileHeader`, `PSOGCCharacterFile`), `src/SaveFileFormats.cc`,
//! `src/PSOEncryption.cc`, `src/PlayerInventory.hh`, `src/LevelTable.hh`, and
//! `src/StaticGameData.cc`. No code was copied.
//! Decryption, both checksums, and re-encryption are confirmed on the real Japanese save that
//! newserv keeps as a test file. No other region's save was found.
//!
//! The game derives the outer key from its system file, which is not part of this `.gci`.
//! Every stream word is linear in the key, and the serial number is padded with zeros.
//! So one zero word yields the key from the character file alone.

use super::gamecube_card::{self, Region, be32};
use super::*;

/// The comment, banner, icon, data length, and header checksum come before the data.
const DATA: usize = 0x2088;
const DATA_LENGTH_AT: usize = 0x2080;
const HEADER_CHECKSUM: usize = 0x2084;
const LENGTH: usize = 0x1156c;
const FILE: usize = gamecube_card::file_size(11);
/// Only whole blocks of this size are shuffled. The rest stays in place.
const SHUFFLE_BLOCK: usize = 0x100;
/// Words that are zero in every file: serial number and access key padding.
const ZERO_WORDS: [usize; 3] = [0x11534, 0x11538, 0x11548];
/// Most solutions tried for one zero word.
const MAX_KEY_DOUBLINGS: u32 = 8;
/// The decoded image keeps the key in the file's unused last bytes.
const MARKER: usize = FILE - 8;
const MARKER_TAG: &[u8] = b"PSOK";

const CHARACTERS: usize = 4;
const CHARACTER_LENGTH: usize = 0x2798;
/// The first character follows the data's checksum word.
const FIRST_CHARACTER: usize = DATA + 4;
const MESETA: usize = 0x36c;
const SECTION_ID: usize = 0x3a0;
/// A fixed nonzero word in every used character.
const SIGNATURE: usize = 0x424;
const BANK_MESETA: usize = 0x668;
const SECTION_IDS: [&str; 10] = [
    "Viridia",
    "Greenill",
    "Skyly",
    "Bluefull",
    "Purplenum",
    "Pinkal",
    "Redria",
    "Oran",
    "Yellowboze",
    "Whitill",
];

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "phantasy-star-online-episode-i-and-ii",
    title: "Phantasy Star Online Episode I & II",
    description: "Edits each character's meseta, bank meseta, and section ID in a GameCube \
        character file (PSO_CHARACTER .gci) and repairs its checksum and encryption. The serial \
        number, access key, level, items, and Guild Card file stay unchanged.",
    prefixes: &[b"GPOE8P\xff", b"GPOJ8P\xff", b"GPOP8P\xff"],
    size: FILE,
    extra: Some(|bytes| bytes[8..].starts_with(b"PSO_CHARACTER\0")),
};

/// The game's pseudorandom word stream for `seed`.
fn stream(seed: u32) -> impl Iterator<Item = u32> {
    const SIZE: usize = 56;
    let mut state = [0u32; SIZE];
    state[SIZE - 1] = seed;
    let (mut current, mut following) = (1u32, seed);
    for step in 1..SIZE - 1 {
        state[step * 21 % (SIZE - 1)] = current;
        (current, following) = (following.wrapping_sub(current), current);
    }
    let refill = |state: &mut [u32; SIZE]| {
        for index in 1..25 {
            state[index] = state[index].wrapping_sub(state[index + 31]);
        }
        for index in 25..SIZE {
            state[index] = state[index].wrapping_sub(state[index - 24]);
        }
    };
    for _ in 0..5 {
        refill(&mut state);
    }
    let mut next = 1;
    std::iter::from_fn(move || {
        if next == SIZE {
            refill(&mut state);
            next = 1;
        }
        next += 1;
        Some(state[next - 1])
    })
}

/// Where each byte of a shuffled block comes from.
fn shuffle_table(seed: u32) -> [u8; SHUFFLE_BLOCK] {
    let mut table: [u8; SHUFFLE_BLOCK] = std::array::from_fn(|index| index as u8);
    for (index, word) in (0..SHUFFLE_BLOCK).rev().zip(stream(seed)) {
        let other = ((index as u32 + 1) * (word >> 16)) >> 16;
        table.swap(index, other as usize);
    }
    table
}

fn map_words(bytes: &mut [u8], keys: impl Iterator<Item = u32>, apply: fn(u32, u32) -> u32) {
    for (word, key) in bytes.chunks_exact_mut(4).zip(keys) {
        let value = apply(key, be32(word, 0));
        word.copy_from_slice(&value.to_be_bytes());
    }
}

/// The inner layer: an xor keyed by the data's last word. It is its own inverse.
fn inner_layer(data: &mut [u8]) {
    let (body, seed) = data.split_at_mut(LENGTH - 4);
    map_words(body, stream(be32(seed, 0)), |key, word| key ^ word);
}

/// The outer layer: each word is subtracted from its key. It is its own inverse.
fn outer_layer(data: &mut [u8], seed: u32) {
    map_words(data, stream(seed), u32::wrapping_sub);
}

fn encrypt(data: &mut [u8], seed: u32) {
    inner_layer(data);
    outer_layer(data, seed);
    let table = shuffle_table(seed);
    for block in data.chunks_exact_mut(SHUFFLE_BLOCK) {
        let source: [u8; SHUFFLE_BLOCK] = std::array::from_fn(|index| block[index]);
        for (byte, &to) in source.into_iter().zip(&table) {
            block[usize::from(to)] = byte;
        }
    }
}

fn decrypt(data: &mut [u8], seed: u32) {
    let table = shuffle_table(seed);
    for block in data.chunks_exact_mut(SHUFFLE_BLOCK) {
        let source: [u8; SHUFFLE_BLOCK] = std::array::from_fn(|index| block[index]);
        for (byte, &from) in block.iter_mut().zip(&table) {
            *byte = source[usize::from(from)];
        }
    }
    outer_layer(data, seed);
    inner_layer(data);
}

/// CRC-32 of the data with its own checksum word taken as zero.
fn data_checksum(data: &[u8]) -> u32 {
    let mut crc = flate2::Crc::new();
    crc.update(&[0; 4]);
    crc.update(&data[4..]);
    crc.sum()
}

fn is_plain(data: &[u8]) -> bool {
    ZERO_WORDS.iter().all(|&offset| be32(data, offset) == 0) && data_checksum(data) == be32(data, 0)
}

/// The key under which `data` decrypts to a valid character file.
///
/// Key stream word `i` is `rate[i] * seed + base[i]`, for both layers.
/// A zero word `i` under the last word `l` gives
/// `seed * rate[i] * (1 - rate[l]) = rate[i] * (base[l] - stored[l]) + stored[i]`.
fn recover_seed(data: &[u8]) -> Option<u32> {
    let words = LENGTH / 4;
    let base: Vec<u32> = stream(0).take(words).collect();
    let rate: Vec<u32> = stream(1)
        .zip(&base)
        .map(|(one, &zero)| one.wrapping_sub(zero))
        .collect();
    let last = words - 1;
    let key_seed = base[last].wrapping_sub(be32(data, last * 4));
    ZERO_WORDS.iter().find_map(|&offset| {
        let index = offset / 4;
        let factor = rate[index].wrapping_mul(1u32.wrapping_sub(rate[last]));
        let target = rate[index]
            .wrapping_mul(key_seed)
            .wrapping_add(be32(data, offset));
        solve(factor, target).find(|&seed| {
            let mut candidate = data.to_vec();
            decrypt(&mut candidate, seed);
            is_plain(&candidate)
        })
    })
}

/// Every `x` with `factor * x == target` modulo 2^32, when there are few.
fn solve(factor: u32, target: u32) -> impl Iterator<Item = u32> {
    let twos = factor.trailing_zeros();
    let solvable = twos <= MAX_KEY_DOUBLINGS && target.trailing_zeros() >= twos;
    let odd = factor.checked_shr(twos).unwrap_or(0);
    // Newton's method doubles the correct low bits of an inverse each round.
    let inverse = (0..5).fold(odd, |inverse, _| {
        inverse.wrapping_mul(2u32.wrapping_sub(odd.wrapping_mul(inverse)))
    });
    let count = if solvable { 1u32 << twos } else { 0 };
    (0..count).map(move |multiple| {
        let period = u32::MAX >> twos;
        let first = (target >> twos).wrapping_mul(inverse) & period;
        first.wrapping_add(multiple.wrapping_mul(period.wrapping_add(1)))
    })
}

/// Swaps a `.gci` between its stored and decoded forms.
/// The function is its own inverse, so it both decodes and encodes.
fn transcode(file: &mut [u8]) {
    let character_file = file.starts_with(b"GPO")
        && file[4..6] == *b"8P"
        && be32(file, DATA_LENGTH_AT) as usize == LENGTH;
    if !character_file {
        return;
    }
    let (head, marker) = file.split_at_mut(MARKER);
    let data = &mut head[DATA..DATA + LENGTH];
    if marker.starts_with(MARKER_TAG) && is_plain(data) {
        encrypt(data, be32(marker, 4));
        marker.fill(0);
    } else if marker.iter().all(|&byte| byte == 0) {
        let Some(seed) = recover_seed(data) else {
            tracing::debug!("no key decrypts this Phantasy Star Online character file");
            return;
        };
        decrypt(data, seed);
        marker[..4].copy_from_slice(MARKER_TAG);
        marker[4..].copy_from_slice(&seed.to_be_bytes());
    }
}

/// The header checksum covers the comment, banner, icon, and data length, not the data.
fn header_valid(bytes: &[u8]) -> bool {
    let mut crc = flate2::Crc::new();
    crc.update(&bytes[gamecube_card::HEADER_SIZE..HEADER_CHECKSUM]);
    crc.update(&[0; 4]);
    crc.sum() == be32(bytes, HEADER_CHECKSUM)
}

fn character_fields(index: usize) -> Vec<FieldDefinition> {
    let start = FIRST_CHARACTER + index * CHARACTER_LENGTH;
    let number = index + 1;
    let behavior = gamecube_card::when_active(move |bytes| be32(bytes, start + SIGNATURE) != 0);
    let field = |id: &str, label: &str, offset: usize, storage| {
        catalog_field(
            &format!("character_{number}.{id}"),
            &format!("Character {number} {label}"),
            start + offset,
            storage,
        )
        .behavior(behavior.clone())
    };
    let section_ids: Vec<(&str, i64)> = SECTION_IDS.into_iter().zip(0..).collect();
    vec![
        field("meseta", "meseta", MESETA, Storage::U32Be).max(999_999),
        field("bank_meseta", "bank meseta", BANK_MESETA, Storage::U32Be).max(999_999),
        field("section_id", "section ID", SECTION_ID, Storage::U8).choices(choices(&section_ids)),
    ]
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = (0..CHARACTERS).flat_map(character_fields).collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.codec = Some(runtime::ByteCodec {
        region: 0..FILE,
        decode: transcode,
        encode: transcode,
    });
    gamecube_card::register_check(
        &mut game,
        rules::Check::new(
            "phantasy_star_online_header",
            "the Phantasy Star Online file header checksum is invalid",
            header_valid,
        ),
    );
    gamecube_card::register_check(
        &mut game,
        rules::Check::new(
            "phantasy_star_online_decryption",
            "the Phantasy Star Online character data cannot be decrypted",
            |bytes| bytes[MARKER..].starts_with(MARKER_TAG),
        ),
    );
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "phantasy_star_online_checksum",
            message: "the Phantasy Star Online character checksum is invalid",
            stored: &[(DATA, Storage::U32Be)],
        },
        |_| true,
        |bytes| vec![data_checksum(&bytes[DATA..DATA + LENGTH])],
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::put;
    use super::*;

    const SEED: u32 = 0x2c74_afc4;
    /// Data offsets of characters 1 and 3. Characters 2 and 4 stay empty.
    const FIRST: usize = 4;
    const THIRD: usize = 4 + 2 * 0x2798;

    fn crc32_of(bytes: &[u8]) -> u32 {
        let mut crc = flate2::Crc::new();
        crc.update(bytes);
        crc.sum()
    }

    fn plain_data() -> Vec<u8> {
        let mut data = vec![0u8; 0x1156c];
        for (start, meseta, bank, section) in [(FIRST, 300, 0, 4), (THIRD, 5, 999_999, 9)] {
            put(&mut data, start + 0x36c, 4, meseta);
            put(&mut data, start + 0x668, 4, bank);
            data[start + 0x3a0] = section;
            put(&mut data, start + 0x424, 4, 0xabcd_755f);
            // Unknown bytes beside the fields are nonzero.
            data[start + 0x3a1] = 5;
        }
        data[0x1152c..0x11534].copy_from_slice(b"1A2B3C4D");
        data[0x1153c..0x11548].copy_from_slice(b"abcdefgh1234");
        put(&mut data, 0x11564, 4, 7);
        put(&mut data, 0x11568, 4, 0x1234_5678);
        let value = data_checksum(&data);
        put(&mut data, 0, 4, value);
        data
    }

    /// A stored `.gci` around `data`, encrypted with `SEED`.
    fn stored(mut data: Vec<u8>) -> Vec<u8> {
        let mut file = gamecube_card::testing::blank(b"GPOJ8P\xff", 0x16040);
        file[8..21].copy_from_slice(b"PSO_CHARACTER");
        file[0x40..0x52].copy_from_slice(b"PSO EPISODE I & II");
        put(&mut file, 0x2080, 4, 0x1156c);
        let mut header = file[0x40..0x2084].to_vec();
        header.extend([0; 4]);
        put(&mut file, 0x2084, 4, crc32_of(&header));
        encrypt(&mut data, SEED);
        file[0x2088..0x2088 + 0x1156c].copy_from_slice(&data);
        file
    }

    fn input() -> Vec<u8> {
        stored(plain_data())
    }

    fn decrypted(file: &[u8]) -> Vec<u8> {
        let mut data = file[0x2088..0x2088 + 0x1156c].to_vec();
        decrypt(&mut data, SEED);
        data
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn recognized(bytes: &[u8]) -> bool {
        matches!(
            test_handler(schemas, 0)
                .0
                .recognize(&test_input(bytes))
                .outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn the_cipher_matches_a_known_answer() {
        // From a separate Python model that reproduces the real save's decryption.
        assert_eq!(
            stream(SEED).take(3).collect::<Vec<_>>(),
            [0x7587_789e, 0xe826_df1d, 0xfed3_5fbc],
            "stream"
        );
        assert_eq!(
            crc32_of(&input()[0x2088..0x2088 + 0x1156c]),
            0x58a4_9ca1,
            "file"
        );
    }

    #[test]
    fn the_key_is_recovered_from_the_stored_data() {
        for seed in [0, 1, SEED, u32::MAX] {
            let mut data = plain_data();
            encrypt(&mut data, seed);
            assert_eq!(recover_seed(&data), Some(seed), "{seed:#x}");
        }
    }

    #[test]
    fn transcoding_twice_restores_any_input() {
        let original = input();
        let mut bytes = original.clone();
        transcode(&mut bytes);
        assert_ne!(bytes, original);
        transcode(&mut bytes);
        assert_eq!(bytes, original);
        // A crafted decoded image that no key could produce stays as it is.
        transcode(&mut bytes);
        bytes[0x2088 + 0x11534] = 1;
        let checksum = data_checksum(&bytes[0x2088..0x2088 + 0x1156c]);
        put(&mut bytes, 0x2088, 4, checksum);
        let crafted = bytes.clone();
        transcode(&mut bytes);
        assert_eq!(bytes, crafted);
    }

    #[test]
    fn edits_change_only_the_field_and_checksum() {
        let input = input();
        // (field, data offset, width, value)
        let table = [
            ("character_1.meseta", FIRST + 0x36c, 4, 999_999),
            ("character_1.bank_meseta", FIRST + 0x668, 4, 1),
            ("character_3.meseta", THIRD + 0x36c, 4, 0),
            ("character_3.bank_meseta", THIRD + 0x668, 4, 0),
        ];
        for (id, offset, width, value) in table {
            let output = run(&input, &[(id, SaveValue::U32(value))]).unwrap();
            let mut data = plain_data();
            put(&mut data, offset, width, value);
            let checksum = data_checksum(&data);
            put(&mut data, 0, 4, checksum);
            assert_eq!(decrypted(&output), data, "{id}");
            assert_eq!(output, stored(data), "{id}");
        }
    }

    #[test]
    fn every_section_id_is_stored_by_number() {
        let input = input();
        for (value, name) in SECTION_IDS.into_iter().enumerate() {
            let edit = [("character_1.section_id", SaveValue::Enum(name.into()))];
            let output = run(&input, &edit).unwrap();
            assert_eq!(decrypted(&output)[FIRST + 0x3a0], value as u8, "{name}");
        }
    }

    #[test]
    fn current_values_empty_characters_and_limits() {
        let input = input();
        let values = test_values(schemas, 0, &input);
        assert_eq!(values.len(), 6);
        let edits: Vec<(&str, SaveValue)> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&input, &edits).unwrap(), input);
        for (id, value) in [
            ("character_1.meseta", 1_000_000),
            ("character_1.bank_meseta", 1_000_000),
            ("character_2.meseta", 1),
        ] {
            assert!(run(&input, &[(id, SaveValue::U32(value))]).is_err(), "{id}");
        }
    }

    #[test]
    fn unproven_files_are_refused() {
        let valid = input();
        assert!(recognized(&valid));
        for offset in [3, 8, 0x100, 0x2083, 0x2084, 0x2088, 0x135f3, 0x1603f] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(&bytes), "byte {offset:#x}");
        }
        // A file that is already decrypted is not a card save.
        let mut plain = valid.clone();
        plain[0x2088..0x2088 + 0x1156c].copy_from_slice(&plain_data());
        assert!(!recognized(&plain));
        assert!(!recognized(&valid[..valid.len() - 1]));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; valid.len()]), "{fill:#x}");
            let mut bytes = valid.clone();
            bytes[0x40..].fill(fill);
            assert!(!recognized(&bytes), "body {fill:#x}");
        }
    }
}
