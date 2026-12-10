//! Resident Evil Zero (GameCube `.gci`, Europe, USA, and Japan).
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/resident-evil-zero/saveEditor>

use super::gamecube_card::{self, Region};
use super::*;

const CHECKED_START: usize = 0x40;
/// One CRC-32/BZIP2 checksum sits here and covers `CHECKED_START..CHECKSUM`.
/// Its polynomial is 0x04c11db7, with initial value and final xor 0xffffffff.
/// It is computed most significant bit first.
const CHECKSUM: usize = 0x1203c;
const TITLE: &str = "Resident Evil Zero";

struct Release {
    label: &'static str,
    /// Bytes below the offsets of the Europe layout.
    /// Each release is its own profile because field offsets move by this shift.
    shift: usize,
    spec: &'static gamecube_card::Spec,
}

const DESCRIPTION: &str = "Edits Rebecca's and Billy's health and the playtime in a GameCube .gci save and repairs its CRC-32 checksum.";

static EUROPE: gamecube_card::Spec = gamecube_card::Spec {
    id: "resident-evil-zero-europe",
    title: "Resident Evil Zero (Europe)",
    description: DESCRIPTION,
    prefixes: &[b"GBZP08\xff"],
    size: gamecube_card::file_size(9),
    extra: None,
};
static USA: gamecube_card::Spec = gamecube_card::Spec {
    id: "resident-evil-zero-usa",
    title: "Resident Evil Zero (USA)",
    description: DESCRIPTION,
    prefixes: &[b"GBZE08\xff"],
    size: gamecube_card::file_size(9),
    extra: None,
};
static JAPAN: gamecube_card::Spec = gamecube_card::Spec {
    id: "resident-evil-zero-japan",
    title: "Resident Evil Zero (Japan)",
    description: DESCRIPTION,
    prefixes: &[b"GBZJ08\xff"],
    size: gamecube_card::file_size(9),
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
        shift: 4,
        spec: &USA,
    },
    Release {
        label: "Japan",
        shift: 0x204,
        spec: &JAPAN,
    },
];

fn crc32_bzip2(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for byte in bytes {
        crc ^= u32::from(*byte) << 24;
        for _ in 0..8 {
            crc = if crc & 0x8000_0000 != 0 {
                (crc << 1) ^ 0x04c1_1db7
            } else {
                crc << 1
            };
        }
    }
    !crc
}

fn fields(shift: usize) -> Vec<FieldDefinition> {
    vec![
        catalog_field(
            "health_rebecca",
            "Rebecca health",
            0x22c8 - shift,
            Storage::U32Be,
        )
        .max(150),
        catalog_field(
            "health_billy",
            "Billy health",
            0x2388 - shift,
            Storage::U32Be,
        )
        .max(250),
        catalog_field(
            "playtime_frames",
            "Playtime frames",
            0x16b4 - shift,
            Storage::U32Be,
        )
        .max(99 * 216_000 + 59 * 3600 + 59 * 60 + 59)
        .description(
            "The game counts 60 frames per second; the maximum is 99 hours 59 minutes 59 seconds."
                .into(),
        ),
    ]
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = RELEASES
        .iter()
        .map(|release| {
            let mut game = gamecube_card::definition(release.spec, fields(release.shift))
                .variant_of(TITLE, release.label.into());
            gamecube_card::integrity(
                &mut game,
                &Region {
                    code: "resident_evil_zero_checksum",
                    message: "the Resident Evil Zero checksum is invalid",
                    stored: &[(CHECKSUM, Storage::U32Be)],
                },
                |_| true,
                |bytes| vec![crc32_bzip2(&bytes[CHECKED_START..CHECKSUM])],
            );
            game
        })
        .collect();
    build(games, BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{FieldCase, Subject, fixture, put, real_save};
    use super::*;

    const GAME_DIRECTORY: &str = "resident-evil-zero";

    #[test]
    fn crc32_bzip2_matches_its_published_check_value() {
        assert_eq!(crc32_bzip2(b"123456789"), 0xfc89_1918);
    }

    fn fix(bytes: &mut [u8]) {
        let checksum = crc32_bzip2(&bytes[0x40..0x1203c]);
        put(bytes, 0x1203c, 4, checksum);
    }

    fn cases(shift: usize) -> Vec<FieldCase> {
        let case = |field, offset: usize, value| FieldCase {
            field,
            offset: offset - shift,
            width: 4,
            value,
        };
        vec![
            case("health_rebecca", 0x22c8, 77),
            case("health_billy", 0x2388, 250),
            case("playtime_frames", 0x16b4, 123_456),
        ]
    }

    #[test]
    fn every_release_edits_round_trip_and_inputs_are_validated() {
        for release in &RELEASES {
            let mut input = fixture(&release.spec.prefixes[0][..6], release.spec.size);
            input[6] = 0xff;
            fix(&mut input);
            Subject {
                schemas,
                id: release.spec.id,
                input: &input,
                damage: &[0x4000],
            }
            .check_fields(&cases(release.shift), fix);
        }
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for release in &RELEASES {
            let input = real_save(
                GAME_DIRECTORY,
                &format!("{}.gci", release.label.to_lowercase()),
            );
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{} checksum", release.label);
            Subject {
                schemas,
                id: release.spec.id,
                input: &input,
                damage: &[0x4000],
            }
            .check_fields(&cases(release.shift), fix);
        }
    }

    #[test]
    fn the_crc_guards_exactly_its_range() {
        let mut save = gamecube_card::testing::blank(b"GBZP08\xff", EUROPE.size);
        save[0x40] = 1;
        save[0x1203b] = 2;
        // This is CRC-32/BZIP2 of 0x11ffc bytes, computed in Python.
        // Byte 0x40 is the first of them and 0x1203b the last.
        gamecube_card::testing::put(&mut save, CHECKSUM, 4, 0x21ed_add2);
        gamecube_card::testing::Subject::of(schemas, EUROPE.id, &save)
            .assert_guarded_range(0x40..CHECKSUM, &[0x3f]);
    }
}
