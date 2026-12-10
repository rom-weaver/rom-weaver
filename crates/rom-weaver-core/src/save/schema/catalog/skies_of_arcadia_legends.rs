//! Skies of Arcadia Legends (GameCube `.gci`, Europe, USA, and Japan).
//!
//! Fields and the XOR checksum follow the pinned layout.
//! The save keeps no other integrity data.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/skies-of-arcadia-legends/saveEditor>

use super::gamecube_card::{self, Region};
use super::*;

const CHECKSUM: usize = 0x467c;
const CHECKED: std::ops::Range<usize> = 0x1480..CHECKSUM;
const PLAYTIME: usize = 0x466c;
const CHARACTERS: usize = 6;
const CHARACTER_STRIDE: usize = 0x5c;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "skies-of-arcadia-legends",
    title: "Skies of Arcadia Legends",
    description: "Edits playtime, gold, Swashbuckler rating, and each character's level and experience in a GameCube .gci save and repairs its XOR checksum. Europe, USA, and Japan.",
    prefixes: &[b"GEAP8P\xff", b"GEAE8P\xff", b"GEAJ8P\xff"],
    size: gamecube_card::file_size(3),
    extra: None,
};

fn checksum(bytes: &[u8]) -> u32 {
    bytes[CHECKED].chunks_exact(4).fold(0, |xor, word| {
        xor ^ u32::from_be_bytes([word[0], word[1], word[2], word[3]])
    })
}

fn fields() -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field(
            "playtime_seconds",
            "Playtime seconds",
            PLAYTIME,
            Storage::U32Be,
        )
        .max(999 * 3600 + 3599),
        catalog_field("gold", "Gold", 0x17dc, Storage::U32Be).max(99_999_999),
        catalog_field(
            "swashbuckler_rating",
            "Swashbuckler rating",
            0x17d8,
            Storage::U16Be,
        )
        .max(255),
    ];
    for index in 0..CHARACTERS {
        let number = index + 1;
        let stride = index * CHARACTER_STRIDE;
        fields.push(
            catalog_field(
                &format!("character_{number}.level"),
                &format!("Character {number} level"),
                0x149b + stride,
                Storage::U8,
            )
            .min(1)
            .max(99),
        );
        fields.push(
            catalog_field(
                &format!("character_{number}.experience"),
                &format!("Character {number} experience"),
                0x14b4 + stride,
                Storage::U32Be,
            )
            .max(99_999_999),
        );
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(&SPEC, fields());
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "skies_of_arcadia_checksum",
            message: "the Skies of Arcadia Legends checksum is invalid",
            stored: &[(CHECKSUM, Storage::U32Be)],
        },
        |_| true,
        |bytes| vec![checksum(bytes)],
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{FieldCase, Subject, fixture, put, real_save};
    use super::*;

    const ID: &str = "skies-of-arcadia-legends";

    fn fix(bytes: &mut [u8]) {
        let mut xor = 0u32;
        for offset in (0x1480..0x467c).step_by(4) {
            xor ^= u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap());
        }
        put(bytes, CHECKSUM, 4, xor);
    }

    fn cases() -> Vec<FieldCase> {
        let case = |field, offset, width, value| FieldCase {
            field,
            offset,
            width,
            value,
        };
        vec![
            case("playtime_seconds", 0x466c, 4, 123_456),
            case("gold", 0x17dc, 4, 99_999_999),
            case("swashbuckler_rating", 0x17d8, 2, 200),
            case("character_1.level", 0x149b, 1, 77),
            case("character_1.experience", 0x14b4, 4, 12_345),
            case("character_6.level", 0x149b + 5 * 0x5c, 1, 3),
            case("character_6.experience", 0x14b4 + 5 * 0x5c, 4, 99),
        ]
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        let mut input = fixture(b"GEAE8P\xff", SPEC.size);
        fix(&mut input);
        let subject = Subject {
            schemas,
            id: ID,
            input: &input,
            damage: &[0x2000],
        };
        subject.check_fields(&cases(), fix);
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in ["europe.gci", "japan.gci", "usa.gci"] {
            let input = real_save(ID, name);
            assert_eq!(
                checksum(&input),
                gamecube_card::be32(&input, CHECKSUM),
                "{name}"
            );
            let subject = Subject {
                schemas,
                id: ID,
                input: &input,
                damage: &[0x2000],
            };
            subject.check_fields(&cases(), fix);
        }
    }

    #[test]
    fn the_xor_checksum_guards_exactly_its_range() {
        let mut save = gamecube_card::testing::blank(b"GEAE8P\xff", SPEC.size);
        // 0x01020304 ^ 0xf0f0f0f0 ^ 0x00000001.
        // These are the first two words and the last word of the range.
        gamecube_card::testing::put(&mut save, 0x1480, 4, 0x0102_0304);
        gamecube_card::testing::put(&mut save, 0x1484, 4, 0xf0f0_f0f0);
        gamecube_card::testing::put(&mut save, 0x4678, 4, 1);
        gamecube_card::testing::put(&mut save, 0x467c, 4, 0xf1f2_f3f5);
        gamecube_card::testing::Subject::of(schemas, ID, &save)
            .assert_guarded_range(0x1480..0x467c, &[0x147f]);
    }
}
