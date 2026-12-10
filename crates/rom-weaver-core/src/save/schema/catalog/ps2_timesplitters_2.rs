use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::rules::Condition;
use super::timesplitters_2_counters::COUNTERS;
use super::*;

// Fields and the checksum MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/timesplitters-2/saveEditor
// The edited file is the save directory's file named like the directory (Europe `BESLES-50877-TS2-OPT`, USA
// `BASLUS-20314-TS2-OPT`, Japan `BISLPS-25207-TS2-OPT`). It starts with `TS2!`, holds the profile count at
// 4, and then up to 16 profiles of 0x20d4 bytes from offset 0, so the first profile overlaps the header.
// A standard CRC-32 over 4..0x20f50 is stored little-endian at 0x20f50. The GameCube profile
// (`timesplitters_2_gamecube.rs`) shares the counter table through `timesplitters_2_counters.rs`. The real GTC
// saves hold zero in every counter, so the counter offsets are taken from the template, not from sample data.
const SAVE_SIZE: usize = 0x20f54;
const PROFILE_COUNT_OFFSET: usize = 4;
const PROFILE_SIZE: usize = 0x20d4;
const MAX_PROFILES: usize = 16;
const CHECKSUM_START: usize = 4;
const CHECKSUM_OFFSET: usize = 0x20f50;

fn profile_exists(profile: usize) -> Condition {
    Condition::new(move |bytes| Ok(usize::from(bytes[PROFILE_COUNT_OFFSET]) > profile))
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "timesplitters-2-ps2".into(),
        "TimeSplitters 2 (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits each profile's game, kill, loss, and destruction counters in the options file of a PlayStation 2 save (memory card, .psu, or .psv). The CRC-32 is validated and rewritten. Requires a game-made save.".into();
    game.signatures = vec![SignatureDefinition {
        offset: 0,
        bytes: b"TS2!".to_vec(),
    }];
    for profile in 0..MAX_PROFILES {
        let exists = profile_exists(profile);
        for &(id, label, offset) in COUNTERS {
            let mut field = catalog_field(
                &format!("profile_{}.{id}", profile + 1),
                &format!("Profile {}: {label}", profile + 1),
                profile * PROFILE_SIZE + offset,
                Storage::U32Le,
            )
            .min(0)
            .max(i64::from(i32::MAX));
            field.behavior.present_when = Some(exists.clone());
            game.fields.push(field);
        }
    }
    stored_checksum(
        &mut game,
        StoredChecksum::new(
            "the TimeSplitters 2 checksum is invalid",
            at(CHECKSUM_OFFSET, Storage::U32Le),
        ),
        |bytes| i64::from(crc32(&bytes[CHECKSUM_START..CHECKSUM_OFFSET])),
    );
    build(vec![game], BTreeMap::new(), true)
}
