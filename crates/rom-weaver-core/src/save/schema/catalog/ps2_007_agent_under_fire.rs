use super::rules::Condition;
use super::*;

// Slot layout, rewards, mission records, and options MUST follow this MIT-licensed source
// (Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/007-agent-under-fire/saveEditor
// The edited file is the `Savegame` file of the game's PlayStation 2 save directory; the container layer
// extracts it. The template defines no PlayStation 2 checksum (its GameCube checksum section is removed for
// PlayStation 2), so none is checked or written. The filenames, music volume, and the ninth record are not exposed.
const SAVE_SIZE: usize = 0x1690;
const SLOTS: usize = 8;
const SLOT_SIZE: usize = 0xf8;
const MISSIONS: [&str; 12] = [
    "Trouble in Paradise",
    "Precious Cargo",
    "Dangerous Pursuit",
    "Bad Diplomacy",
    "Cold Reception",
    "Night of the Jackal",
    "Streets of Bucharest",
    "Fire & Water",
    "Forbidden Depths",
    "Poseidon",
    "Mediterranean Crisis",
    "Evil Summit",
];
const GOLD_REWARDS: [&str; 12] = [
    "Golden Gun",
    "Golden CH-6",
    "Unlimited Missiles",
    "Golden Accuracy",
    "Golden Clip",
    "Golden Grenades",
    "Lotus Esprit",
    "Rapid Fire",
    "Golden Armor",
    "Golden Bullets",
    "Regenerative Armor",
    "Unlimited Ammo",
];
const PLATINUM_REWARDS: [&str; 12] = [
    "MP Map - Rocket Manor",
    "MP Game Mode - Golden Gun",
    "MP Model - Stealth Bond",
    "MP Powerup - Gravity Boots",
    "MP Model - Guard",
    "MP Weapon - Viper",
    "MP Model - Alpine Guard",
    "MP Weapon - Calypso",
    "MP Modifier - Full Arsenal",
    "MP Model - Cyclops Oil Guard",
    "MP Model - Poseidon Guard",
    "MP Model - Carrier Guard",
];
const MEDALS: [(&str, i64); 5] = [
    ("-", 0),
    ("Bronze", 1),
    ("Silver", 2),
    ("Gold", 3),
    ("Platinum", 4),
];
const DIFFICULTIES: [(&str, i64); 3] = [("Operative", 0), ("Agent", 1), ("00 Agent", 2)];
const CONTROLLER_SETUPS: [(&str, i64); 4] = [
    ("Setup 1", 0),
    ("Setup 2", 1),
    ("Setup 3", 2),
    ("Setup 4", 3),
];
const OPTION_FLAGS: usize = 0x15ec;
const OPTION_BITS: [(&str, &str, u8); 5] = [
    ("invert_pitch", "Invert Pitch", 0),
    ("cross_hair", "Cross Hair", 1),
    ("hud_always_visible", "HUD Always Visible", 2),
    ("vibration", "Vibration", 3),
    ("gold_rewards", "Gold Rewards", 4),
];

/// A slot is empty or deleted when its filename starts with `[` or its second letter is `m`
/// (`Empty`).
fn slot_in_use(base: usize) -> Condition {
    Condition::new(move |bytes| Ok(bytes[base + 0x10] != 0x5b && bytes[base + 0x11] != 0x6d))
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let base = slot * SLOT_SIZE;
    let number = slot + 1;
    let in_use = slot_in_use(base);
    let mut fields = vec![
        catalog_field(
            &format!("slot_{number}.current_mission"),
            &format!("Slot {number}: Current mission"),
            base + 0x24,
            Storage::U32Le,
        )
        .min(0)
        .max(MISSIONS.len() as i64 - 1)
        .choices(
            MISSIONS
                .iter()
                .enumerate()
                .map(|(index, name)| FieldChoice {
                    name: (*name).into(),
                    value: index as i64,
                })
                .collect(),
        ),
    ];
    for (group, offset, labels) in [
        ("gold_reward", 0xb8, GOLD_REWARDS),
        ("platinum_reward", 0x88, PLATINUM_REWARDS),
    ] {
        for (index, label) in labels.iter().enumerate() {
            fields.push(
                catalog_field(
                    &format!("slot_{number}.{group}_{index}"),
                    &format!("Slot {number}: {label}"),
                    base + offset + index * 4,
                    Storage::Bit,
                )
                .bit(0),
            );
        }
    }
    for (index, mission) in MISSIONS.iter().enumerate() {
        fields.push(
            catalog_field(
                &format!("slot_{number}.mission_{}.high_score", index + 1),
                &format!("Slot {number}: {mission} high score"),
                base + 0x28 + index * 4,
                Storage::U32Le,
            )
            .min(0)
            .max(999_999_999),
        );
        fields.push(
            catalog_field(
                &format!("slot_{number}.mission_{}.medal", index + 1),
                &format!("Slot {number}: {mission} medal"),
                base + 0x78 + index,
                Storage::U8,
            )
            .min(0)
            .max(4)
            .choices(choices(&MEDALS)),
        );
    }
    for field in &mut fields {
        field.behavior.present_when = Some(in_use.clone());
    }
    fields
}

fn option_fields() -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("options.difficulty", "Difficulty", 0x15f4, Storage::U32Le)
            .min(0)
            .max(2)
            .choices(choices(&DIFFICULTIES)),
        catalog_field(
            "options.controller_setup",
            "Controller setup",
            0x15e4,
            Storage::U32Le,
        )
        .min(0)
        .max(3)
        .choices(choices(&CONTROLLER_SETUPS)),
        catalog_field(
            "options.sound_effects",
            "Sound effects volume",
            0x15dc,
            Storage::U32Le,
        )
        .min(0)
        .max(128),
    ];
    for (id, label, bit) in OPTION_BITS {
        fields.push(
            catalog_field(&format!("options.{id}"), label, OPTION_FLAGS, Storage::Bit).bit(bit),
        );
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "007-agent-under-fire-ps2".into(),
        "007: Agent Under Fire (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits the eight slots' current mission, rewards, high scores, and medals, and the shared options, in the Savegame file of a PlayStation 2 save (memory card, .psu, or .psv). Requires a game-made save; the game has no checksum in this layout.".into();
    game.signatures = vec![SignatureDefinition {
        offset: 0,
        bytes: b"Version 1.".to_vec(),
    }];
    game.fields = option_fields();
    for slot in 0..SLOTS {
        game.fields.extend(slot_fields(slot));
    }
    build(vec![game], BTreeMap::new(), true)
}
