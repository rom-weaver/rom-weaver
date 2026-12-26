use super::checked_file::{Sum, runtime};
use super::*;

// Offsets and checksum ranges follow this MIT editor at revision 6b9dcc9:
// https://github.com/Brionjv/TLOZ-A-Link-Between-Worlds-Save-Editor/blob/6b9dcc9/TLOZ-A-Link-Between-Worlds-Save-Editor/Form1.vb
// One decrypted `Save_N.bin` holds one save file.
const SAVE_SIZE: usize = 0x1604;
// Each CRC-32 covers the bytes from its block start up to itself.
const BLOCKS: [(usize, usize); 3] = [(0, 0xdfc), (0xe00, 0x13fc), (0x1400, 0x15fc)];
const HEALTH: usize = 0xc0;
const MAX_HEALTH: usize = 0xc1;

fn fields() -> Vec<FieldDefinition> {
    let mut fields: Vec<_> = [
        ("rupees", "Rupees", 0x18e, Storage::U16Le, 9999),
        (
            "health",
            "Health in quarter hearts",
            HEALTH,
            Storage::U8,
            80,
        ),
        ("monster_tails", "Monster tails", 0x18b, Storage::U8, 99),
        ("monster_guts", "Monster guts", 0x18c, Storage::U8, 99),
        ("monster_horns", "Monster horns", 0x18d, Storage::U8, 99),
        ("maiamai", "Lost Maiamai found", 0x190, Storage::U8, 100),
    ]
    .map(|(id, label, offset, storage, max)| {
        catalog_field(id, label, offset, storage).min(0).max(max)
    })
    .into();
    // Three hearts is the starting maximum.
    fields.push(
        catalog_field(
            "max_health",
            "Maximum health in quarter hearts",
            MAX_HEALTH,
            Storage::U8,
        )
        .min(12)
        .max(80),
    );
    fields
}

fn game() -> GameDefinition {
    let sums = BLOCKS
        .map(|(start, end)| {
            Sum::new(end, Storage::U32Le, move |bytes| {
                i64::from(crc32(&bytes[start..end]))
            })
        })
        .into();
    let mut runtime = runtime(
        "zelda_link_between_worlds",
        "A Link Between Worlds",
        |_| true,
        sums,
    );
    runtime.after_edit.insert(
        0,
        within_maximum(
            scalar(HEALTH, Storage::U8),
            scalar(MAX_HEALTH, Storage::U8),
            "zelda_link_between_worlds_health",
            "health cannot exceed maximum health",
        ),
    );
    GameDefinition {
        fields: fields(),
        description: "Edits the rupees, health, monster parts, and Maiamai count of a decrypted The Legend of Zelda: A Link Between Worlds Save_N.bin.".into(),
        runtime,
        ..GameDefinition::new(
            "legend-of-zelda-a-link-between-worlds".into(),
            "The Legend of Zelda: A Link Between Worlds".into(),
            "nintendo-3ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::{assert_contract, assert_refuses_blank};
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 5636];
        bytes[0xc0] = 12;
        bytes[0xc1] = 12;
        for (start, end) in [(0, 0xdfc), (0xe00, 0x13fc), (0x1400, 0x15fc)] {
            let crc = crc32(&bytes[start..end]);
            bytes[end..end + 4].copy_from_slice(&crc.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[(0xdfc, 4), (0x13fc, 4), (0x15fc, 4)],
            &[
                ("rupees", SaveValue::U32(9999), 0x18e..0x190),
                ("health", SaveValue::U32(11), 0xc0..0xc1),
                ("max_health", SaveValue::U32(80), 0xc1..0xc2),
                ("monster_tails", SaveValue::U32(99), 0x18b..0x18c),
                ("monster_guts", SaveValue::U32(99), 0x18c..0x18d),
                ("monster_horns", SaveValue::U32(99), 0x18d..0x18e),
                ("maiamai", SaveValue::U32(100), 0x190..0x191),
            ],
        );
        assert_refuses_blank(schemas, 5636);
    }

    #[test]
    fn health_is_held_to_the_maximum_in_either_order() {
        let input = test_input(&save());
        let over = [("health", SaveValue::U32(16))];
        assert!(test_run(schemas, 0, &input, &over).is_err());
        let both = [
            ("health", SaveValue::U32(16)),
            ("max_health", SaveValue::U32(16)),
        ];
        assert!(test_run(schemas, 0, &input, &both).is_ok());
    }
}
