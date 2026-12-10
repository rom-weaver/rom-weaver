//! The Legend of Zelda: The Wind Waker (GameCube `.gci`, Europe, USA/Canada/Korea, and Japan).
//!
//! Three slots of 0x770 bytes each end in a 64-bit checksum: the byte sum, then the sum of the
//! complemented bytes. A slot is empty while its first name byte is zero. Only fields without
//! cross-field rules are exposed.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/legend-of-zelda-the-the-wind-waker/saveEditor>

use super::gamecube_card::{self, Groups, Region, SlotField, SlotTable};
use super::*;

const SLOTS: usize = 3;
const STRIDE: usize = 0x770;
const FIRST_NAME_BYTE: usize = 0x219f;
const CHECKED_START: usize = 0x2048;
const CHECKSUM: usize = 0x27b0;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "legend-of-zelda-the-wind-waker",
    title: "The Legend of Zelda: The Wind Waker",
    description: "Edits each used slot's death count in a GameCube .gci save and repairs the slot's 64-bit checksum. Europe, USA/Canada/Korea, and Japan.",
    prefixes: &[b"GZLP01\xff", b"GZLE01\xff", b"GZLJ01\xff"],
    size: gamecube_card::file_size(12),
    extra: None,
};

const SLOT_FIELDS: &[SlotField] = &[SlotField {
    id: "death_count",
    label: "death count",
    offset: 0x219d,
    storage: Storage::U16Be,
    min: 0,
    max: 9999,
}];

fn slot_active(bytes: &[u8], shift: usize) -> bool {
    bytes[FIRST_NAME_BYTE + shift] != 0
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(
        &SPEC,
        gamecube_card::slot_fields(&SlotTable {
            fields: SLOT_FIELDS,
            slots: SLOTS,
            stride: STRIDE,
            groups: Groups::None,
            active: slot_active,
        }),
    );
    for slot in 0..SLOTS {
        let shift = slot * STRIDE;
        gamecube_card::integrity(
            &mut game,
            &Region {
                code: "wind_waker_checksum",
                message: "a Wind Waker slot checksum is invalid",
                stored: &[
                    (CHECKSUM + shift, Storage::U32Be),
                    (CHECKSUM + shift + 4, Storage::U32Be),
                ],
            },
            move |bytes| slot_active(bytes, shift),
            move |bytes| {
                gamecube_card::byte_sum_pair(&bytes[CHECKED_START + shift..CHECKSUM + shift])
                    .to_vec()
            },
        );
    }
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{FieldCase, Subject, fixture, put, real_save};
    use super::*;

    const ID: &str = "legend-of-zelda-the-wind-waker";

    /// Rewrites each used slot's checksum from its bytes.
    fn fix(bytes: &mut [u8]) {
        for slot in 0..SLOTS {
            let shift = slot * STRIDE;
            if bytes[FIRST_NAME_BYTE + shift] == 0 {
                continue;
            }
            let region = &bytes[0x2048 + shift..0x27b0 + shift];
            let sum = region
                .iter()
                .map(|byte| u32::from(*byte))
                .fold(0u32, u32::wrapping_add);
            // The sum of (0xffffffff - byte) over n bytes is n * 0xffffffff - sum, modulo 2^32.
            let complement = (region.len() as u32)
                .wrapping_mul(0xffff_ffff)
                .wrapping_sub(sum);
            put(bytes, 0x27b0 + shift, 4, sum);
            put(bytes, 0x27b0 + shift + 4, 4, complement);
        }
    }

    fn subject(input: &[u8]) -> Subject<'_> {
        Subject {
            schemas,
            id: ID,
            input,
            damage: &[0x2100],
        }
    }

    fn cases() -> Vec<FieldCase> {
        let case = |field, offset, value| FieldCase {
            field,
            offset,
            width: 2,
            value,
        };
        vec![
            case("slot_1.death_count", 0x219d, 9999),
            case("slot_2.death_count", 0x219d + STRIDE, 17),
            case("slot_3.death_count", 0x219d + 2 * STRIDE, 0),
        ]
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        let mut input = fixture(b"GZLE01\xff", SPEC.size);
        fix(&mut input);
        subject(&input).check_fields(&cases(), fix);
    }

    #[test]
    fn an_empty_slot_is_not_editable() {
        let mut input = fixture(b"GZLE01\xff", SPEC.size);
        input[FIRST_NAME_BYTE + STRIDE] = 0;
        fix(&mut input);
        let edit = gamecube_card::testing::edit("slot_2.death_count", 5);
        assert!(gamecube_card::testing::apply(schemas, ID, &input, &[edit]).is_err());
    }

    #[test]
    #[ignore = "reads GTC_SAVES_DIR"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        let game = "legend-of-zelda-the-the-wind-waker";
        for name in [
            "europe.gci",
            "japan.gci",
            "korea.gci",
            "usa.gci",
            "empty.gci",
            "deleted.gci",
        ] {
            let input = real_save(game, name);
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{name} checksums");
        }
        for name in ["europe.gci", "japan.gci", "korea.gci", "usa.gci"] {
            let input = real_save(game, name);
            let used = (0..SLOTS)
                .find(|slot| input[FIRST_NAME_BYTE + slot * STRIDE] != 0)
                .unwrap();
            let cases: Vec<FieldCase> = cases().into_iter().skip(used).take(1).collect();
            let damage = [0x2100 + used * STRIDE];
            Subject {
                damage: &damage,
                ..subject(&input)
            }
            .check_fields(&cases, fix);
        }
    }
}
