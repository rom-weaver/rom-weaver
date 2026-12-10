use super::checked_file::{Sum, runtime};
use super::*;

// Layout and fields follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/half-minute-hero/saveEditor
// The PSP `SAVEDATA` file is read after it was decrypted; the file holds no checksum of its own, so a
// re-encrypting tool must sign it again. Names, quests, and unlocks are not exposed.
const SAVE_SIZE: usize = 10568;
const GOLD: usize = 0xa0;
const PLAYTIME: usize = 0xa8;
const HERO_30_INITIALIZED: usize = 0x22;
const HERO_30_CLEARED: usize = 0x40;
const HERO_30_PLAYTIME: usize = 0x924;
/// 99 hours, 59 minutes, 59 seconds at 60 frames per second, plus the last frame.
const PLAYTIME_LIMIT: i64 = (99 * 3600 + 59 * 60 + 59) * 60 + 59;
/// 999 hours, 59 minutes, 59 seconds in milliseconds.
const HERO_30_PLAYTIME_LIMIT: i64 = (999 * 3600 + 59 * 60 + 59) * 1000;

fn fields() -> Vec<FieldDefinition> {
    // The gold counter is 64 bits wide upstream; only the low word is edited and its high word must stay zero.
    let mut gold = catalog_field("gold", "Gold", GOLD, Storage::U32Le).max(99_999_999);
    gold.behavior.editable_when = Some(rules::Condition::new(|bytes| {
        Ok(bytes[GOLD + 4..GOLD + 8] == [0; 4])
    }));
    let mut hero_30 = vec![
        catalog_field(
            "hero_30.cleared_count",
            "Hero 30 cleared count",
            HERO_30_CLEARED,
            Storage::U32Le,
        ),
        catalog_field(
            "hero_30.playtime_ms",
            "Hero 30 playtime in milliseconds",
            HERO_30_PLAYTIME,
            Storage::U32Le,
        )
        .max(HERO_30_PLAYTIME_LIMIT),
    ];
    for field in &mut hero_30 {
        field.behavior.present_when = Some(rules::Condition::new(|bytes| {
            Ok(bytes[HERO_30_INITIALIZED] != 0)
        }));
    }
    let mut fields = vec![
        gold,
        catalog_field(
            "playtime_frames",
            "Playtime in frames (60 per second)",
            PLAYTIME,
            Storage::U32Le,
        )
        .max(PLAYTIME_LIMIT),
    ];
    fields.extend(hero_30);
    fields
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits the gold, playtime, and Hero 30 progress counters of a decrypted Half-Minute Hero save. Names, quests, and unlocks are unsupported.".into(),
        runtime: runtime(
            "half_minute_hero",
            "Half-Minute Hero",
            |bytes| bytes.starts_with(b"hspk"),
            Vec::<Sum>::new(),
        ),
        ..GameDefinition::new(
            "half-minute-hero".into(),
            "Half-Minute Hero".into(),
            "psp".into(),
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
        bytes[..4].copy_from_slice(b"hspk");
        bytes[PLAYTIME..PLAYTIME + 4].copy_from_slice(&3106u32.to_le_bytes());
        bytes[HERO_30_INITIALIZED] = 1;
        bytes[SAVE_SIZE - 1] = 0x42;
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[],
            &[
                ("gold", SaveValue::U32(99_999_999), GOLD..GOLD + 4),
                (
                    "playtime_frames",
                    SaveValue::U32(PLAYTIME_LIMIT as u32),
                    PLAYTIME..PLAYTIME + 4,
                ),
                (
                    "hero_30.cleared_count",
                    SaveValue::U32(7),
                    HERO_30_CLEARED..HERO_30_CLEARED + 4,
                ),
            ],
        );
    }

    #[test]
    fn gold_with_a_high_word_is_not_editable() {
        let mut bytes = save();
        bytes[GOLD + 5] = 1;
        let edit = [("gold", SaveValue::U32(5))];
        let input = SaveDetectionInput {
            bytes,
            selected_game: None,
            rom_sha1: None,
        };
        assert!(test_run(schemas, 0, &input, &edit).is_err());
    }
}
