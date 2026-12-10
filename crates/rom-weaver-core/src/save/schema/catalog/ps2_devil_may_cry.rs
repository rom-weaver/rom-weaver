use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::*;

// Fields and both checksums MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/devil-may-cry/saveEditor
// A save directory (Europe `BESLES-50358`, USA `BASLUS-20216`, Japan `BISLPM-65038`, Korea `BISLPM-67502`)
// holds the system file, named like the directory, and ten slot files `SaveData-00`..`SaveData-09`. Each
// file is its own profile and has its own checksum, so no edit crosses files; the container layer extracts
// the one the selected profile names. A checksum is the sum of the bytes it covers: the system file's covers
// 4..0x104 and is stored at 0, a slot's covers 0x10..0x970 and is stored at 8, both as 32-bit little-endian
// values. The HD Collection is skipped. Orb-style records, weapons, missions, and options are not exposed.
const TITLE: &str = "Devil May Cry (PlayStation 2)";
const SLOTS: usize = 10;
const SLOT_SIZE: usize = 0x970;
const SYSTEM_SIZE: usize = 0x104;

fn byte_sum(bytes: &[u8], start: usize, end: usize) -> i64 {
    bytes[start..end].iter().map(|byte| i64::from(*byte)).sum()
}

fn slot(number: usize) -> GameDefinition {
    let mut game = GameDefinition::new(
        format!("devil-may-cry-ps2-slot-{number}"),
        format!("Devil May Cry (PlayStation 2, File {number})"),
        "playstation-2".into(),
        SLOT_SIZE,
    )
    .file_of(TITLE, number);
    game.description = "Edits orbs, the clear count, style counters, and the difficulty and character in one slot file of a PlayStation 2 save (memory card, .psu, or .psv). The checksum is validated and rewritten. Requires a game-made save.".into();
    let counters = [
        ("clear_count", "Clear count", 0x22, Storage::U16Le, 99),
        ("red_orbs", "Red orbs", 0x634, Storage::U32Le, 999_999_999),
        ("yellow_orbs", "Yellow orbs", 0x620, Storage::U16Le, 999),
        (
            "blue_orb_fragments",
            "Blue orb fragments",
            0x638,
            Storage::U32Le,
            3,
        ),
        (
            "purchased_blue_orbs",
            "Purchased blue orbs",
            0x626,
            Storage::U8,
            7,
        ),
        (
            "purchased_purple_orbs",
            "Purchased purple orbs",
            0x627,
            Storage::U8,
            7,
        ),
        ("style_dull", "Style: Dull", 0x4d8, Storage::U32Le, 99_999),
        ("style_cool", "Style: Cool", 0x4dc, Storage::U32Le, 99_999),
        ("style_bravo", "Style: Bravo", 0x4e0, Storage::U32Le, 99_999),
        (
            "style_absolute",
            "Style: Absolute",
            0x4e4,
            Storage::U32Le,
            99_999,
        ),
        (
            "style_stylish",
            "Style: Stylish",
            0x4e8,
            Storage::U32Le,
            99_999,
        ),
    ];
    for (id, label, offset, storage, max) in counters {
        game.fields
            .push(catalog_field(id, label, offset, storage).min(0).max(max));
    }
    game.fields.push(
        catalog_field("difficulty", "Difficulty", 0x26, Storage::U8)
            .min(2)
            .max(6)
            .choices(choices(&[
                ("Easy Automatic", 2),
                ("Normal", 3),
                ("Hard", 5),
                ("Dante Must Die!", 6),
            ])),
    );
    game.fields.push(
        catalog_field("character", "Character", 0x27, Storage::U8)
            .min(0)
            .max(2)
            .choices(choices(&[
                ("Dante", 0),
                ("Legendary Dark Knight", 1),
                ("Super Dante", 2),
            ])),
    );
    stored_checksum(
        &mut game,
        StoredChecksum::new(
            "a Devil May Cry slot checksum is invalid",
            at(8, Storage::U32Le),
        ),
        |bytes| byte_sum(bytes, 0x10, SLOT_SIZE),
    );
    game
}

fn system() -> GameDefinition {
    let mut game = GameDefinition::new(
        "devil-may-cry-ps2-system".into(),
        "Devil May Cry (PlayStation 2, system, File 11)".into(),
        "playstation-2".into(),
        SYSTEM_SIZE,
    )
    .file_of(TITLE, SLOTS + 1);
    game.description = "Edits the unlocked characters and the Easy Automatic difficulty in the system file of a PlayStation 2 save (memory card, .psu, or .psv). The checksum is validated and rewritten. Requires a game-made save.".into();
    for (id, label, bit) in [
        ("legendary_dark_knight", "Legendary Dark Knight unlocked", 5),
        ("super_dante", "Super Dante unlocked", 4),
        ("easy_automatic", "Easy Automatic unlocked", 2),
    ] {
        game.fields
            .push(catalog_field(id, label, 0xb, Storage::Bit).bit(bit));
    }
    stored_checksum(
        &mut game,
        StoredChecksum::new(
            "the Devil May Cry system checksum is invalid",
            at(0, Storage::U32Le),
        ),
        |bytes| byte_sum(bytes, 4, SYSTEM_SIZE),
    );
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut games: Vec<GameDefinition> = (1..=SLOTS).map(slot).collect();
    games.push(system());
    build(games, BTreeMap::new(), true)
}
