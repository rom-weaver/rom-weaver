use super::checked_file::{Sum, runtime};
use super::*;

// Layout and fields follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/theatrhythm-final-fantasy-curtain-call/saveEditor
// The decrypted `savedata.bk` is read. Upstream defines no checksum for it, so none is written. Profile names, items, and
// songs are not exposed. Nothing in the file names the game, so the caller must pick it.
const SLOTS: usize = 2;
const SLOT_SIZE: usize = 0x3a48;
const SAVE_SIZE: usize = SLOTS * SLOT_SIZE + 8;
const USED: usize = 8;
const RHYTHMIA: usize = 0x2c;
const PLAYTIME: usize = 0x38;
const PLAYTIME_LIMIT: i64 = 999 * 3600 + 59 * 60 + 59;

fn fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for slot in 0..SLOTS {
        let base = slot * SLOT_SIZE;
        let used = rules::Condition::new(move |bytes| Ok(bytes[base + USED] != 0));
        for (id, label, offset, max) in [
            ("rhythmia", "Rhythmia", RHYTHMIA, 999_999),
            (
                "playtime_seconds",
                "playtime in seconds",
                PLAYTIME,
                PLAYTIME_LIMIT,
            ),
        ] {
            let mut field = catalog_field(
                &format!("slot{}.{id}", slot + 1),
                &format!("Slot {} {label}", slot + 1),
                base + offset,
                Storage::U32Le,
            )
            .min(0)
            .max(max);
            field.behavior.present_when = Some(used.clone());
            fields.push(field);
        }
    }
    fields
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits the Rhythmia and playtime of each used profile in a decrypted Theatrhythm Final Fantasy Curtain Call savedata.bk. Names, items, and songs are unsupported.".into(),
        runtime: runtime(
            "theatrhythm",
            "Theatrhythm Final Fantasy Curtain Call",
            |_| true,
            Vec::<Sum>::new(),
        ),
        ..GameDefinition::new(
            "theatrhythm-final-fantasy-curtain-call".into(),
            "Theatrhythm Final Fantasy Curtain Call".into(),
            "nintendo-3ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_unsigned_contract;
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[USED] = 1;
        bytes[SLOT_SIZE + USED] = 1;
        bytes[SAVE_SIZE - 1] = 0x42;
        bytes
    }

    #[test]
    fn contract_holds() {
        let second = SLOT_SIZE;
        assert_unsigned_contract(
            schemas,
            &save(),
            &[],
            &[
                (
                    "slot1.rhythmia",
                    SaveValue::U32(999_999),
                    RHYTHMIA..RHYTHMIA + 4,
                ),
                (
                    "slot2.playtime_seconds",
                    SaveValue::U32(PLAYTIME_LIMIT as u32),
                    second + PLAYTIME..second + PLAYTIME + 4,
                ),
            ],
        );
    }

    #[test]
    fn an_empty_profile_has_no_editable_fields() {
        let mut bytes = save();
        bytes[SLOT_SIZE + USED] = 0;
        let input = SaveDetectionInput {
            bytes,
            selected_game: Some("theatrhythm-final-fantasy-curtain-call".into()),
            rom_sha1: None,
        };
        assert!(test_run(schemas, 0, &input, &[("slot2.rhythmia", SaveValue::U32(1))]).is_err());
    }
}
