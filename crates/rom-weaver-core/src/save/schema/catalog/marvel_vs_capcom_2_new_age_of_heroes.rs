use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and checksum follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/marvel-vs-capcom-2-new-age-of-heroes/saveEditor
// The save is a 2560-byte Visual Memory System file (VMS).
// It is `MVLVSCP2_SYS` (Europe, USA) or `MVLVS.C2_SYS` (Japan).
// The Dreamcast container reads it from a Visual Memory Unit (VMU) image or a `.dci`.
// That container also refreshes the VMS CRC-16.
// Upstream's character, color, ranking, and option tabs are not exposed.
// The same word holds Points on a Western save and D-pts. on a Japanese one.
// MvC2 below stands for Marvel vs. Capcom 2.
const SAVE_SIZE: usize = 0xa00;
const CHECKSUM_OFFSET: usize = 0x9a4;
const CHECKSUM_START: usize = 0x280;
const CHECKSUM_END: usize = 0x9a8;

/// Both regions start the VMS description with this text.
fn signature(bytes: &[u8]) -> bool {
    bytes.starts_with(b"MVS.C2_")
}

fn checksum(bytes: &[u8]) -> i64 {
    let (mut sum_words, mut sum_bytes) = (0u32, 0u32);
    for (index, pair) in bytes[CHECKSUM_START..CHECKSUM_END]
        .chunks_exact(2)
        .enumerate()
    {
        let offset = CHECKSUM_START + index * 2;
        // The stored checksum is part of the range and counts as zero.
        let (low, high) = if (CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4).contains(&offset) {
            (0, 0)
        } else {
            (pair[0], pair[1])
        };
        sum_words = sum_words.wrapping_add(u32::from(u16::from_le_bytes([low, high])));
        sum_bytes = sum_bytes.wrapping_add(u32::from(low) + u32::from(high));
    }
    i64::from((sum_words & 0xffff) | ((sum_bytes & 0xffff) << 16))
}

/// Wraps game scalar fields: `(id, label, offset, storage, max)`, each limited to `0..=max`.
fn scalar_fields(entries: &[(&str, &str, usize, Storage, i64)]) -> Vec<FieldDefinition> {
    entries
        .iter()
        .map(|(id, label, offset, storage, max)| {
            catalog_field(id, label, *offset, *storage).min(0).max(*max)
        })
        .collect()
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: scalar_fields(&[
            ("level", "Level", 0x28c, Storage::U8, 99),
            ("experience", "Experience", 0x28d, Storage::U8, 99),
            ("points", "Points (D-pts. on a Japanese save)", 0x28e, Storage::U16Le, 9999),
            ("stage", "Stage", 0x2a4, Storage::U8, 7),
            ("playtime.hours", "Playtime hours", 0x2a5, Storage::U8, 99),
            ("playtime.minutes", "Playtime minutes", 0x2a6, Storage::U8, 59),
            ("playtime.seconds", "Playtime seconds", 0x2a7, Storage::U8, 59),
        ])
        .into_iter()
        .map(|field| if field.id == "level" { field.min(1) } else { field })
        .collect(),
        description: "Edits the level, experience, points, stage, and playtime of a Marvel vs. Capcom 2 system file from a VMU image or .dci and repairs its checksum. Characters, colors, and rankings are unsupported.".into(),
        runtime: runtime(
            "marvel_vs_capcom_2",
            "Marvel vs. Capcom 2",
            signature,
            vec![Sum::new(CHECKSUM_OFFSET, Storage::U32Le, checksum)],
        ),
        ..GameDefinition::new(
            "marvel-vs-capcom-2-new-age-of-heroes".into(),
            "Marvel vs. Capcom 2: New Age of Heroes".into(),
            "dreamcast".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[..13].copy_from_slice(b"MVS.C2_SYSTEM");
        bytes[0x28c] = 5;
        bytes[0x28e..0x290].copy_from_slice(&1234u16.to_le_bytes());
        bytes[0x300] = 0x77;
        let sum = checksum(&bytes) as u32;
        bytes[CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4].copy_from_slice(&sum.to_le_bytes());
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[(CHECKSUM_OFFSET, 4)],
            &[
                ("level", SaveValue::U32(99), 0x28c..0x28d),
                ("points", SaveValue::U32(9999), 0x28e..0x290),
                ("playtime.seconds", SaveValue::U32(59), 0x2a7..0x2a8),
            ],
        );
    }

    #[test]
    fn checksum_matches_a_hand_computed_value() {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[0x280] = 0x01;
        bytes[0x281] = 0x02;
        bytes[0x282] = 0xff;
        // words: 0x0201 + 0x00ff = 0x0300; byte sums: 3 + 255 = 258 = 0x102
        assert_eq!(checksum(&bytes), 0x0102_0300);
    }

    #[test]
    fn checksum_range_and_stored_field_are_fixed() {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[0x27f] = 0x55; // before the range
        bytes[0x280] = 0x01;
        bytes[0x281] = 0x02;
        bytes[0x9a3] = 0x07; // last counted byte
        bytes[0x9a4] = 0xff; // the stored value counts as zero
        bytes[0x9a8] = 0x66; // after the range
        // words: 0x0201 + 0x0700 = 0x0901; byte sums: 3 + 7 = 10 = 0xa
        assert_eq!(checksum(&bytes), 0x000a_0901);
    }
}
