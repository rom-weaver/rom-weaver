use super::ps2_checksum::{at, stored_checksum};
use super::rules::Condition;
use super::*;

// Slot layout, fields, and the slot checksum MUST follow this MIT-licensed source (Game Tools
// Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/bouncer-the/saveEditor
// The edited file is the save directory's file named like the directory (Europe `BESCES-50241`,
// USA `BASLUS-20069`, Japan `BISLPS-25023`); the container layer extracts it. It holds 16 slots of
// 0x400 bytes. A slot is in use when byte 0x20 is not 0. Its checksum is a big-endian CRC-32
// (polynomial 0x04c11db7, start 0xffffffff, final inversion) over bytes 0..0x1e0 without the checksum
// itself, stored little-endian at 0x2c. Floating-point fields, the nibble stats, skills, survival
// records, and button settings are not exposed.
const SLOTS: usize = 16;
const SLOT_SIZE: usize = 0x400;
const SAVE_SIZE: usize = SLOTS * SLOT_SIZE;
const CHECKSUM_OFFSET: usize = 0x2c;
const CHECKSUM_END: usize = 0x1e0;
const POLYNOMIAL: u32 = 0x04c1_1db7;
const CHARACTERS: [(&str, &str, usize); 3] = [
    ("sion", "Sion Barzahd", 0x148),
    ("volt", "Volt Krueger", 0x150),
    ("kou", "Kou Leifoh", 0x158),
];
const UNLOCKED: [(&str, &str, usize, u8); 25] = [
    ("stage_fate", "Stage: Bar - \"Fate\"", 0x100, 4),
    ("stage_central_square", "Stage: Central Square", 0x100, 5),
    ("stage_central_station", "Stage: Central Station", 0x100, 6),
    ("stage_msd_cargo_train", "Stage: MSD Cargo Train", 0x100, 7),
    ("stage_air_carrier", "Stage: Air-Carrier", 0x101, 0),
    (
        "stage_hanging_garden",
        "Stage: Mikado Bldg. - Hanging Garden",
        0x101,
        1,
    ),
    ("stage_crystal_dome", "Stage: Crystal Dome", 0x101, 2),
    (
        "stage_robot_factory",
        "Stage: Mikado Bldg. - Robot Factory",
        0x101,
        3,
    ),
    (
        "stage_rocket_tower_deck",
        "Stage: Rocket Tower - Deck",
        0x101,
        4,
    ),
    (
        "stage_air_carrier_galeos",
        "Stage: Air-Carrier (over the Galeos)",
        0x101,
        5,
    ),
    (
        "stage_galeos_control_room",
        "Stage: Galeos - Control Room",
        0x101,
        6,
    ),
    ("character_echidna", "Character: Echidna", 0x101, 7),
    (
        "character_dauragon_one_handed",
        "Character: Dauragon (One-handed)",
        0x102,
        0,
    ),
    (
        "character_dauragon_two_handed",
        "Character: Dauragon (Two-handed)",
        0x102,
        1,
    ),
    (
        "character_dauragon_shirtless",
        "Character: Dauragon (Shirtless)",
        0x102,
        2,
    ),
    (
        "character_dauragon_tattoo",
        "Character: Dauragon (Tattoo)",
        0x102,
        3,
    ),
    ("character_mugetsu", "Character: Mugetsu", 0x102, 4),
    (
        "character_mugetsu_unmasked",
        "Character: Mugetsu (Unmasked)",
        0x102,
        5,
    ),
    ("character_pd_4", "Character: PD-4", 0x102, 6),
    ("character_dominique", "Character: Dominique", 0x102, 7),
    ("character_kaldea", "Character: Kaldea", 0x103, 0),
    ("character_wong", "Character: Wong", 0x103, 1),
    ("character_leann", "Character: Leann", 0x103, 2),
    (
        "costume_black_hooded_sion",
        "Costume: Black-Hooded Sion",
        0x103,
        3,
    ),
    ("costume_msf_kou", "Costume: MSF Kou", 0x103, 4),
];

fn crc_table() -> [u32; 256] {
    let mut table = [0u32; 256];
    for (index, entry) in table.iter_mut().enumerate() {
        let mut value = (index as u32) << 24;
        for _ in 0..8 {
            value = if value & 0x8000_0000 != 0 {
                (value << 1) ^ POLYNOMIAL
            } else {
                value << 1
            };
        }
        *entry = value;
    }
    table
}

fn slot_checksum(slot: &[u8]) -> u32 {
    let table = crc_table();
    let mut crc = 0xffff_ffffu32;
    for (offset, byte) in slot[..CHECKSUM_END].iter().enumerate() {
        if !(CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4).contains(&offset) {
            let index = (u32::from(*byte) ^ (crc >> 24)) & 0xff;
            crc = (crc << 8) ^ table[index as usize];
        }
    }
    !crc
}

fn slot_in_use(base: usize) -> Condition {
    Condition::new(move |bytes| Ok(bytes[base + 0x20] != 0))
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "the-bouncer-ps2".into(),
        "The Bouncer (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits playtime, bouncer points, and unlocked stages, characters, and costumes in each used slot of the save file of a PlayStation 2 save (memory card, .psu, or .psv). Each slot's CRC-32 is validated and rewritten. Requires a game-made save.".into();
    for slot in 0..SLOTS {
        let base = slot * SLOT_SIZE;
        let number = slot + 1;
        let in_use = slot_in_use(base);
        let mut fields = vec![
            catalog_field(
                &format!("slot_{number}.playtime_ticks"),
                &format!("Slot {number}: Playtime (50 ticks per second)"),
                base + 0x70,
                Storage::U32Le,
            )
            .min(0),
        ];
        for (id, name, offset) in CHARACTERS {
            fields.push(
                catalog_field(
                    &format!("slot_{number}.points_{id}"),
                    &format!("Slot {number}: {name} bouncer points"),
                    base + offset,
                    Storage::U32Le,
                )
                .min(0)
                .max(99_999),
            );
        }
        for (id, label, offset, bit) in UNLOCKED {
            fields.push(
                catalog_field(
                    &format!("slot_{number}.{id}"),
                    &format!("Slot {number}: {label}"),
                    base + offset,
                    Storage::Bit,
                )
                .bit(bit),
            );
        }
        for field in &mut fields {
            field.behavior.present_when = Some(in_use.clone());
        }
        game.fields.extend(fields);
        stored_checksum(
            &mut game,
            format!("The Bouncer slot {number} checksum is invalid"),
            Some(in_use),
            at(base + CHECKSUM_OFFSET, Storage::U32Le),
            move |bytes| i64::from(slot_checksum(&bytes[base..base + SLOT_SIZE])),
        );
    }
    build(vec![game], BTreeMap::new(), true)
}
