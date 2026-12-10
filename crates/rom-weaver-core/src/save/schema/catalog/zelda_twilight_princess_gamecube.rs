//! The Legend of Zelda: Twilight Princess (GameCube `.gci`, Europe, USA, and Japan).
//!
//! Three slots of 0xa94 bytes each end in a 64-bit checksum: the byte sum, then the sum of the
//! complemented bytes. A slot is empty while its first name byte is zero. Only fields without
//! cross-field rules are exposed. The Wii release is a different save format and is not covered.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/legend-of-zelda-the-twilight-princess/saveEditor>

use super::gamecube_card::{self, Groups, Region, SlotField, SlotTable};
use super::*;

const SLOTS: usize = 3;
const STRIDE: usize = 0xa94;
const FIRST_NAME_BYTE: usize = 0x41fc;
const CHECKED_START: usize = 0x4048;
const CHECKSUM: usize = 0x4ad4;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "legend-of-zelda-the-twilight-princess-gamecube",
    title: "The Legend of Zelda: Twilight Princess (GameCube)",
    description: "Edits each used slot's death count and slingshot seeds in a GameCube .gci save and repairs the slot's 64-bit checksum. Europe, USA, and Japan.",
    prefixes: &[b"GZ2P01\xff", b"GZ2E01\xff", b"GZ2J01\xff"],
    size: gamecube_card::file_size(4),
    extra: None,
};

const SLOT_FIELDS: &[SlotField] = &[
    SlotField {
        id: "death_count",
        label: "death count",
        offset: 0x41fa,
        storage: Storage::U16Be,
        min: 0,
        max: 65535,
    },
    SlotField {
        id: "seeds",
        label: "seeds",
        offset: 0x413c,
        storage: Storage::U8,
        min: 0,
        max: 50,
    },
];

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
                code: "twilight_princess_checksum",
                message: "a Twilight Princess slot checksum is invalid",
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

    const ID: &str = "legend-of-zelda-the-twilight-princess-gamecube";
    const GAME_DIRECTORY: &str = "legend-of-zelda-the-twilight-princess";

    fn fix(bytes: &mut [u8]) {
        for slot in 0..SLOTS {
            let shift = slot * STRIDE;
            if bytes[FIRST_NAME_BYTE + shift] == 0 {
                continue;
            }
            let region = &bytes[0x4048 + shift..0x4ad4 + shift];
            let sum = region
                .iter()
                .map(|byte| u32::from(*byte))
                .fold(0u32, u32::wrapping_add);
            // The sum of (0xffffffff - byte) over n bytes is n * 0xffffffff - sum, modulo 2^32.
            let complement = (region.len() as u32)
                .wrapping_mul(0xffff_ffff)
                .wrapping_sub(sum);
            put(bytes, 0x4ad4 + shift, 4, sum);
            put(bytes, 0x4ad4 + shift + 4, 4, complement);
        }
    }

    fn subject<'a>(input: &'a [u8], damage: &'a [usize]) -> Subject<'a> {
        Subject {
            schemas,
            id: ID,
            input,
            damage,
        }
    }

    fn cases(slot: usize) -> Vec<FieldCase> {
        let shift = slot * STRIDE;
        vec![
            FieldCase {
                field: [
                    "slot_1.death_count",
                    "slot_2.death_count",
                    "slot_3.death_count",
                ][slot],
                offset: 0x41fa + shift,
                width: 2,
                value: 1234,
            },
            FieldCase {
                field: ["slot_1.seeds", "slot_2.seeds", "slot_3.seeds"][slot],
                offset: 0x413c + shift,
                width: 1,
                value: 50,
            },
        ]
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        let mut input = fixture(b"GZ2E01\xff", SPEC.size);
        fix(&mut input);
        let all: Vec<FieldCase> = (0..SLOTS).flat_map(cases).collect();
        subject(&input, &[0x4100]).check_fields(&all, fix);
    }

    #[test]
    #[ignore = "reads GTC_SAVES_DIR"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in ["empty.gci", "deleted.gci", "deleted-slot1.gci"] {
            let input = real_save(GAME_DIRECTORY, name);
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{name} checksums");
        }
        for name in ["europe.gci", "japan.gci", "usa.gci"] {
            let input = real_save(GAME_DIRECTORY, name);
            let used = (0..SLOTS)
                .find(|slot| input[FIRST_NAME_BYTE + slot * STRIDE] != 0)
                .unwrap();
            subject(&input, &[0x4100 + used * STRIDE]).check_fields(&cases(used), fix);
        }
    }
}
