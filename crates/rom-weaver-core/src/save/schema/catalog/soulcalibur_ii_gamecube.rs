//! SoulCalibur II (GameCube `.gci`, Europe, USA, and Japan).
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/soulcalibur-ii/saveEditor>

use super::gamecube_card::{self, Region};
use super::soulcalibur_ii_cipher as cipher;
use super::*;

/// Start of the 0x2000-byte save, which is obfuscated with a stream xor.
/// The PlayStation 2 release is separate.
const DATA: usize = 0x4040;
const KEY: usize = DATA + cipher::KEY;
const MAIN: usize = DATA + cipher::MAIN;
const TITLE: &str = "SoulCalibur II (GameCube)";
const DESCRIPTION: &str = "Edits gold and the clear count in a GameCube .gci save and repairs its key and main checksums.";

struct Release {
    label: &'static str,
    /// Bytes added to the Europe offsets.
    /// Each release is its own profile because field offsets move by this shift.
    shift: isize,
    spec: &'static gamecube_card::Spec,
}

static EUROPE: gamecube_card::Spec = gamecube_card::Spec {
    id: "soulcalibur-ii-gamecube-europe",
    title: "SoulCalibur II (GameCube, Europe)",
    description: DESCRIPTION,
    prefixes: &[b"GRSPAF\xff"],
    size: gamecube_card::file_size(4),
    extra: None,
};
static USA: gamecube_card::Spec = gamecube_card::Spec {
    id: "soulcalibur-ii-gamecube-usa",
    title: "SoulCalibur II (GameCube, USA)",
    description: DESCRIPTION,
    prefixes: &[b"GRSEAF\xff"],
    size: gamecube_card::file_size(4),
    extra: None,
};
static JAPAN: gamecube_card::Spec = gamecube_card::Spec {
    id: "soulcalibur-ii-gamecube-japan",
    title: "SoulCalibur II (GameCube, Japan)",
    description: DESCRIPTION,
    prefixes: &[b"GRSJAF\xff"],
    size: gamecube_card::file_size(4),
    extra: None,
};

const RELEASES: [Release; 3] = [
    Release {
        label: "Europe",
        shift: 0,
        spec: &EUROPE,
    },
    Release {
        label: "USA",
        shift: -1,
        spec: &USA,
    },
    Release {
        label: "Japan",
        shift: -3,
        spec: &JAPAN,
    },
];

fn fields(shift: isize) -> Vec<FieldDefinition> {
    let at = |offset: usize| DATA + offset.checked_add_signed(shift).expect("shifted offset");
    vec![
        catalog_field("gold", "Gold", at(0x283), Storage::U32Be).max(99_999_900),
        catalog_field("clear_count", "Clear count", at(0x287), Storage::U32Be).max(99_999_999),
    ]
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = RELEASES
        .iter()
        .map(|release| {
            let mut game = gamecube_card::definition(release.spec, fields(release.shift))
                .variant_of(TITLE, release.label.into());
            game.runtime.codec = Some(runtime::ByteCodec {
                region: DATA..DATA + cipher::SAVE_SIZE,
                decode: cipher::obfuscate,
                encode: cipher::obfuscate,
            });
            gamecube_card::integrity(
                &mut game,
                &Region {
                    code: "soulcalibur_ii_key_checksum",
                    message: "the SoulCalibur II key checksum is invalid",
                    stored: &[(KEY, Storage::U16Le)],
                },
                |_| true,
                |bytes| vec![u32::from(cipher::key_checksum(&bytes[DATA..]))],
            );
            gamecube_card::integrity(
                &mut game,
                &Region {
                    code: "soulcalibur_ii_main_checksum",
                    message: "the SoulCalibur II main checksum is invalid",
                    stored: &[(MAIN, Storage::U32Le), (MAIN + 4, Storage::U32Le)],
                },
                |_| true,
                |bytes| cipher::main_checksum(&bytes[DATA..]).to_vec(),
            );
            game
        })
        .collect();
    build(games, BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, edit, fixture, real_save, recognized};
    use super::*;

    const GAME_DIRECTORY: &str = "soulcalibur-ii";

    fn reference_key(plain: &[u8]) -> u16 {
        let mut sum = 0xa2f1u32;
        for index in (0..0x1ff6).step_by(2) {
            sum =
                (sum + u32::from(plain[DATA + index]) * 7 + u32::from(plain[DATA + index + 1]) * 7)
                    & 0xffff;
        }
        sum ^= 0xeb7d;
        (((sum << 3) | (sum >> 13)) & 0xffff) as u16
    }

    fn reference_main(key: u16) -> [u8; 8] {
        let mut xor = u32::from(key);
        let mut out = [0u8; 8];
        for (index, letter) in b"BESTGAME".iter().enumerate() {
            let byte = (u32::from(*letter) ^ xor) & 0xff;
            xor = (((xor >> 5) | ((xor & 0x1f) << 11)) * 5 + 1) & 0xffff;
            out[index] = byte as u8;
        }
        out
    }

    fn plain_input(prefix: &[u8], size: usize) -> Vec<u8> {
        let mut plain = fixture(prefix, size);
        let key = reference_key(&plain);
        plain[KEY..KEY + 2].copy_from_slice(&key.to_le_bytes());
        plain[MAIN..MAIN + 8].copy_from_slice(&reference_main(key));
        plain
    }

    fn stored(plain: &[u8]) -> Vec<u8> {
        let mut stored = plain.to_vec();
        cipher::obfuscate(&mut stored[DATA..DATA + cipher::SAVE_SIZE]);
        stored
    }

    fn decoded(stored: &[u8]) -> Vec<u8> {
        let mut plain = stored.to_vec();
        cipher::obfuscate(&mut plain[DATA..DATA + cipher::SAVE_SIZE]);
        plain
    }

    #[test]
    fn the_stream_xor_hides_data_and_is_its_own_inverse() {
        let plain = plain_input(b"GRSEAF\xff", EUROPE.size);
        let hidden = stored(&plain);
        assert_ne!(hidden[DATA..DATA + 0x1ff6], plain[DATA..DATA + 0x1ff6]);
        assert_eq!(decoded(&hidden), plain);
    }

    #[test]
    fn every_release_edits_round_trip_and_inputs_are_validated() {
        for release in &RELEASES {
            let plain = plain_input(&release.spec.prefixes[0][..6], release.spec.size);
            let input = stored(&plain);
            let id = release.spec.id;
            let first = [edit("gold", 1)];
            for (field, offset, value) in [
                ("gold", 0x283usize, 99_999_900u32),
                ("clear_count", 0x287, 7),
            ] {
                let output = apply(schemas, id, &input, &[edit(field, value)]).unwrap();
                let mut expected = plain.clone();
                let at = DATA + offset.checked_add_signed(release.shift).unwrap();
                expected[at..at + 4].copy_from_slice(&value.to_be_bytes());
                let key = reference_key(&expected);
                expected[KEY..KEY + 2].copy_from_slice(&key.to_le_bytes());
                expected[MAIN..MAIN + 8].copy_from_slice(&reference_main(key));
                assert_eq!(decoded(&output), expected, "{id} {field}");
                assert_eq!(
                    apply(schemas, id, &output, &[edit(field, value)]).unwrap(),
                    output
                );
            }
            assert!(recognized(schemas, id, &input));
            let mut short = input.clone();
            short.pop();
            assert!(apply(schemas, id, &short, &first).is_err());
            let garbage: Vec<u8> = (0..input.len())
                .map(|index| (index * 31 + 7) as u8)
                .collect();
            assert!(apply(schemas, id, &garbage, &first).is_err());
            let mut damaged_plain = plain.clone();
            damaged_plain[DATA + 0x500] ^= 0x55;
            assert!(apply(schemas, id, &stored(&damaged_plain), &first).is_err());
            let mut bad_main = plain.clone();
            bad_main[MAIN + 3] ^= 0x55;
            assert!(apply(schemas, id, &stored(&bad_main), &first).is_err());
        }
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_decode_validate_and_edit() {
        for release in &RELEASES {
            let name = format!("{}.gci", release.label.to_lowercase());
            let input = real_save(GAME_DIRECTORY, &name);
            let plain = decoded(&input);
            assert_eq!(stored(&plain), input, "{name} round trip");
            assert_eq!(
                u16::from_le_bytes([plain[KEY], plain[KEY + 1]]),
                reference_key(&plain),
                "{name} key checksum"
            );
            assert_eq!(
                plain[MAIN..MAIN + 8],
                reference_main(reference_key(&plain)),
                "{name} main"
            );
            let id = release.spec.id;
            assert!(recognized(schemas, id, &input), "{name} recognized");
            let output = apply(schemas, id, &input, &[edit("gold", 5000)]).unwrap();
            let mut expected = plain.clone();
            let at = DATA + 0x283usize.checked_add_signed(release.shift).unwrap();
            expected[at..at + 4].copy_from_slice(&5000u32.to_be_bytes());
            let key = reference_key(&expected);
            expected[KEY..KEY + 2].copy_from_slice(&key.to_le_bytes());
            expected[MAIN..MAIN + 8].copy_from_slice(&reference_main(key));
            assert_eq!(decoded(&output), expected, "{name} edit");
        }
    }

    fn known_plain() -> Vec<u8> {
        let mut plain = gamecube_card::testing::blank(b"GRSPAF\xff", EUROPE.size);
        plain[DATA] = 1;
        plain[DATA + 0x1ff5] = 2;
        plain[KEY..KEY + 2].copy_from_slice(&0x43dau16.to_le_bytes());
        plain[MAIN..MAIN + 8].copy_from_slice(&[0x98, 0xd2, 0x76, 0x32, 0x57, 0xb8, 0x39, 0x35]);
        plain
    }

    #[test]
    fn the_key_checksum_guards_exactly_its_range_and_values_are_big_endian() {
        let plain = known_plain();
        let save = stored(&plain);
        gamecube_card::testing::Subject::of(schemas, EUROPE.id, &save)
            .assert_guarded_range(DATA..KEY, &[DATA - 1]);
        // Gold and clear count are stored big endian on GameCube.
        // The checksums stay little endian.
        let mut edited = plain.clone();
        edited[DATA + 0x283..DATA + 0x287].copy_from_slice(&[0x00, 0x01, 0x02, 0x03]);
        edited[DATA + 0x287..DATA + 0x28b].copy_from_slice(&[0x00, 0x00, 0x00, 0x2a]);
        let key = cipher::key_checksum(&edited[DATA..]);
        edited[KEY..KEY + 2].copy_from_slice(&key.to_le_bytes());
        let main = cipher::main_checksum(&edited[DATA..]);
        edited[MAIN..MAIN + 4].copy_from_slice(&main[0].to_le_bytes());
        edited[MAIN + 4..MAIN + 8].copy_from_slice(&main[1].to_le_bytes());
        let handler = gamecube_card::testing::handler(schemas, EUROPE.id);
        let identity = handler.definitions()[0].identity.clone();
        let document = handler
            .parse(
                &SaveDetectionInput {
                    bytes: stored(&edited),
                    selected_game: Some(EUROPE.id.into()),
                    rom_sha1: None,
                },
                &identity,
            )
            .unwrap();
        let read = |field: &str| {
            document
                .fields
                .iter()
                .find(|candidate| candidate.id == field)
                .unwrap()
                .value
                .clone()
        };
        assert_eq!(read("gold"), SaveValue::U32(0x0001_0203));
        assert_eq!(read("clear_count"), SaveValue::U32(42));
    }
}
