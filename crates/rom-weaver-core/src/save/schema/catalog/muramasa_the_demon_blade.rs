use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and checksum follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/muramasa-the-demon-blade/saveEditor
// Only the decrypted `save.dat` is read; the console-encrypted `data.bin` is not. Each slot's total playtime and save date
// are exposed. Upstream's level, location, inventory, and difficulty edits are not (their writes change several linked values).
const SAVE_SIZE: usize = 0x91c0;
const SLOTS: usize = 5;
const SLOT_SIZE: usize = 0x1d20;
const CHECKSUM_OFFSET: usize = 8;
const PLAYTIME: usize = 0x30;
/// One big-endian date word after the playtime, limited to `min..=max`.
struct DatePart {
    id: &'static str,
    label: &'static str,
    offset: usize,
    min: i64,
    max: i64,
}

/// Year, month, day, hour, and minute.
const DATE: [DatePart; 5] = [
    DatePart {
        id: "year",
        label: "year saved",
        offset: 0x34,
        min: 2000,
        max: 9999,
    },
    DatePart {
        id: "month",
        label: "month saved",
        offset: 0x38,
        min: 1,
        max: 12,
    },
    DatePart {
        id: "day",
        label: "day saved",
        offset: 0x3c,
        min: 1,
        max: 31,
    },
    DatePart {
        id: "hour",
        label: "hour saved",
        offset: 0x40,
        min: 0,
        max: 23,
    },
    DatePart {
        id: "minute",
        label: "minute saved",
        offset: 0x44,
        min: 0,
        max: 59,
    },
];
/// 99 hours, 59 minutes, 59 seconds.
const PLAYTIME_LIMIT: i64 = 99 * 3600 + 59 * 60 + 59;

fn signature(bytes: &[u8]) -> bool {
    bytes.starts_with(b"NPSD")
}

/// CRC-32 of the whole save with the stored checksum read as zero.
fn checksum(bytes: &[u8]) -> i64 {
    let mut zeroed = bytes.to_vec();
    zeroed[CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4].fill(0);
    i64::from(crc32(&zeroed))
}

fn fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for slot in 0..SLOTS {
        let base = slot * SLOT_SIZE;
        let number = slot + 1;
        let used = rules::Condition::new(move |bytes| {
            Ok(bytes[base + PLAYTIME..base + PLAYTIME + 4] != [0; 4])
        });
        let mut slot_fields = vec![
            catalog_field(
                &format!("slot{number}.playtime_seconds"),
                &format!("Slot {number} playtime in seconds"),
                base + PLAYTIME,
                Storage::U32Be,
            )
            .min(1)
            .max(PLAYTIME_LIMIT),
        ];
        for date in &DATE {
            slot_fields.push(
                catalog_field(
                    &format!("slot{number}.{}", date.id),
                    &format!("Slot {number} {}", date.label),
                    base + date.offset,
                    Storage::U32Be,
                )
                .min(date.min)
                .max(date.max),
            );
        }
        fields.extend(slot_fields.into_iter().map(|mut field| {
            field.behavior.present_when = Some(used.clone());
            field
        }));
    }
    fields
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits the playtime and save date of each used slot in a decrypted Muramasa: The Demon Blade save.dat and repairs its CRC-32. Levels, locations, and inventory are unsupported.".into(),
        runtime: runtime(
            "muramasa",
            "Muramasa: The Demon Blade",
            signature,
            vec![Sum::new(CHECKSUM_OFFSET, Storage::U32Be, checksum)],
        ),
        ..GameDefinition::new(
            "muramasa-the-demon-blade".into(),
            "Muramasa: The Demon Blade".into(),
            "wii".into(),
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
        bytes[..4].copy_from_slice(b"NPSD");
        let slot = SLOT_SIZE;
        bytes[slot + PLAYTIME..slot + PLAYTIME + 4].copy_from_slice(&6u32.to_be_bytes());
        bytes[slot + 0x34..slot + 0x38].copy_from_slice(&2025u32.to_be_bytes());
        bytes[slot + 0x38..slot + 0x3c].copy_from_slice(&6u32.to_be_bytes());
        let sum = checksum(&bytes) as u32;
        bytes[CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4].copy_from_slice(&sum.to_be_bytes());
        bytes
    }

    #[test]
    fn contract_holds() {
        let slot = SLOT_SIZE;
        assert_contract(
            schemas,
            &save(),
            &[(CHECKSUM_OFFSET, 4)],
            &[
                (
                    "slot2.playtime_seconds",
                    SaveValue::U32(359_999),
                    slot + 0x30..slot + 0x34,
                ),
                ("slot2.year", SaveValue::U32(2030), slot + 0x34..slot + 0x38),
                ("slot2.minute", SaveValue::U32(59), slot + 0x44..slot + 0x48),
            ],
        );
    }

    #[test]
    fn an_unused_slot_has_no_editable_fields() {
        let edit = [("slot1.year", SaveValue::U32(2030))];
        let input = SaveDetectionInput {
            bytes: save(),
            selected_game: None,
            rom_sha1: None,
        };
        assert!(test_run(schemas, 0, &input, &edit).is_err());
    }

    #[test]
    fn checksum_is_the_standard_crc32_with_the_field_zeroed() {
        // `python3 -c 'import zlib;print(hex(zlib.crc32(bytes(0x91c0))))'`
        let mut bytes = vec![0u8; SAVE_SIZE];
        assert_eq!(checksum(&bytes), 0x8e4c_d708);
        bytes[CHECKSUM_OFFSET] = 0xaa;
        assert_eq!(checksum(&bytes), 0x8e4c_d708);
    }

    #[test]
    fn checksum_covers_the_first_and_last_bytes() {
        // `python3 -c 'import zlib;b=bytearray(0x91c0);b[0]=1;b[-1]=2;print(hex(zlib.crc32(bytes(b))))'`
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[0] = 1;
        bytes[SAVE_SIZE - 1] = 2;
        bytes[CHECKSUM_OFFSET] = 0xaa;
        assert_eq!(checksum(&bytes), 0xbede_36b6);
    }
}
