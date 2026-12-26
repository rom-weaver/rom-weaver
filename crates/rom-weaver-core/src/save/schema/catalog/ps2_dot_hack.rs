use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::rules::Condition;
use super::*;

// Fields and the slot checksum MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5); the four games share the first one's template.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/dot-hack-infection/saveEditor
// The payload joins the directory's system file (named like the directory, 336 bytes) and the twelve slot
// files `dhdata01`..`dhdata12`, in that order, because a slot's checksum lives in the system file: the
// 16-bit sum of every byte of the slot file, stored little-endian at 0x16 of the slot's 0x1c-byte system
// entry. An entry's first byte is 1 when the slot is in use; unused slots are neither checked nor editable.
// Slot files are 0x8d84 bytes in the extended layout and 0x8530 bytes in the standard one, so each layout is
// its own profile (observed: Infection Europe and the other three games' Europe/USA, Quarantine everywhere,
// are extended). Exposed per slot: progression, parody mode, the Twilight Bracelet, and the experience and
// money of the first 18 party members, plus the last three in the extended layout. Level is skipped because
// the game mirrors it into the system file's save preview.
const SYSTEM_SIZE: usize = 336;
const SLOTS: usize = 12;
const ENTRY_SIZE: usize = 0x1c;
const CHECKSUM_IN_ENTRY: usize = 0x16;
const EXTENDED_SLOT: usize = 0x8d84;
const STANDARD_SLOT: usize = 0x8530;
const PARTY_STRIDE: usize = 0xdc;
const BASE_MEMBERS: usize = 18;
const EXTENDED_MEMBERS: usize = 21;
const EXTENDED_MEMBER_SHIFT: usize = 0x155c;
const EXPERIENCE: usize = 0x7498;
const MONEY: usize = 0x749c;

struct Edition {
    id: &'static str,
    title: &'static str,
    regions: &'static str,
    slot_size: usize,
}

const EDITIONS: [Edition; 7] = [
    Edition {
        id: "dot-hack-infection-ps2-europe",
        title: ".hack//Infection",
        regions: "Europe",
        slot_size: EXTENDED_SLOT,
    },
    Edition {
        id: "dot-hack-infection-ps2-usa-japan",
        title: ".hack//Infection",
        regions: "USA/Japan",
        slot_size: STANDARD_SLOT,
    },
    Edition {
        id: "dot-hack-mutation-ps2-europe-usa",
        title: ".hack//Mutation",
        regions: "Europe/USA",
        slot_size: EXTENDED_SLOT,
    },
    Edition {
        id: "dot-hack-mutation-ps2-japan",
        title: ".hack//Mutation",
        regions: "Japan",
        slot_size: STANDARD_SLOT,
    },
    Edition {
        id: "dot-hack-outbreak-ps2-europe-usa",
        title: ".hack//Outbreak",
        regions: "Europe/USA",
        slot_size: EXTENDED_SLOT,
    },
    Edition {
        id: "dot-hack-outbreak-ps2-japan",
        title: ".hack//Outbreak",
        regions: "Japan",
        slot_size: STANDARD_SLOT,
    },
    Edition {
        id: "dot-hack-quarantine-ps2",
        title: ".hack//Quarantine",
        regions: "Europe/USA/Japan",
        slot_size: EXTENDED_SLOT,
    },
];

fn slot_in_use(slot: usize) -> Condition {
    Condition::new(move |bytes| Ok(bytes[slot * ENTRY_SIZE] != 0))
}

fn member_base(member: usize) -> usize {
    if member < BASE_MEMBERS {
        member * PARTY_STRIDE
    } else {
        EXTENDED_MEMBER_SHIFT + (member - BASE_MEMBERS) * PARTY_STRIDE
    }
}

fn slot_fields(slot: usize, slot_size: usize) -> Vec<FieldDefinition> {
    let base = SYSTEM_SIZE + slot * slot_size;
    let number = slot + 1;
    let mut fields = vec![
        catalog_field(
            &format!("slot_{number}.progression"),
            &format!("Slot {number}: Progression"),
            base + 0x842a,
            Storage::U8,
        )
        .min(0)
        .max(4)
        .choices(choices(&[
            ("None", 0),
            ("Vol.1 clear", 1),
            ("Vol.2 clear", 2),
            ("Vol.3 clear", 3),
            ("Vol.4 clear", 4),
        ])),
        catalog_field(
            &format!("slot_{number}.parody_mode"),
            &format!("Slot {number}: Parody mode"),
            base + 0x842b,
            Storage::Bit,
        )
        .bit(0),
        catalog_field(
            &format!("slot_{number}.twilight_bracelet"),
            &format!("Slot {number}: Twilight Bracelet"),
            base + 0x6771,
            Storage::Bit,
        )
        .bit(0),
    ];
    let members = if slot_size == EXTENDED_SLOT {
        EXTENDED_MEMBERS
    } else {
        BASE_MEMBERS
    };
    for member in 0..members {
        let member_start = base + member_base(member);
        fields.push(
            catalog_field(
                &format!("slot_{number}.member_{}.experience", member + 1),
                &format!("Slot {number}: Party member {} experience", member + 1),
                member_start + EXPERIENCE,
                Storage::U16Le,
            )
            .min(0)
            .max(999),
        );
        fields.push(
            catalog_field(
                &format!("slot_{number}.member_{}.money", member + 1),
                &format!("Slot {number}: Party member {} money", member + 1),
                member_start + MONEY,
                Storage::U32Le,
            )
            .min(0)
            .max(9_999_999),
        );
    }
    let in_use = slot_in_use(slot);
    for field in &mut fields {
        field.behavior.present_when = Some(in_use.clone());
    }
    fields
}

fn edition(edition: &Edition) -> GameDefinition {
    let Edition {
        id,
        title,
        regions,
        slot_size,
    } = *edition;
    let mut game = GameDefinition::new(
        id.into(),
        format!("{title} (PlayStation 2, {regions})"),
        "playstation-2".into(),
        SYSTEM_SIZE + SLOTS * slot_size,
    )
    .variant_of(&format!("{title} (PlayStation 2)"), regions.into());
    game.description = "Edits progression, the Twilight Bracelet, and each party member's experience and money in the used slots of a PlayStation 2 save (memory card, .psu, or .psv), joining the system file and the twelve slot files. Every slot checksum is validated and rewritten. Requires a game-made save.".into();
    for slot in 0..SLOTS {
        let slot_start = SYSTEM_SIZE + slot * slot_size;
        stored_checksum(
            &mut game,
            StoredChecksum::new(
                format!("the slot {} checksum is invalid", slot + 1),
                at(slot * ENTRY_SIZE + CHECKSUM_IN_ENTRY, Storage::U16Le),
            )
            .when(slot_in_use(slot)),
            move |bytes| {
                let sum: u32 = bytes[slot_start..slot_start + slot_size]
                    .iter()
                    .map(|byte| u32::from(*byte))
                    .sum();
                i64::from(sum & 0xffff)
            },
        );
    }
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // Editions with the same slot size have the same fields.
    let games = EDITIONS
        .iter()
        .map(|item| (item.slot_size, edition(item)))
        .collect();
    build_keyed_fields(games, BTreeMap::new(), true, &|index| {
        let slot_size = EDITIONS[index].slot_size;
        (0..SLOTS)
            .flat_map(|slot| slot_fields(slot, slot_size))
            .collect()
    })
}
