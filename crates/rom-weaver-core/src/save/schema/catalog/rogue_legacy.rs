use super::checked_file::{Sum, runtime};
use super::*;

// Layout and fields follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/rogue-legacy/saveEditor
// Only the manor file `RogueLegacyBP.rcdat` is read: it has a fixed size and no checksum. The player file
// `RogueLegacyPlayer.rcdat` holds a name and an enemy list whose lengths move every later offset, so it is not supported.
// Equipment choices and blueprint states are not exposed. Nothing in the file names the game, so the caller must pick it.
const SAVE_SIZE: usize = 268;

/// `(id, label, offset, max)` of the 32-bit manor upgrade levels.
const UPGRADES: [(&str, &str, usize, i64); 14] = [
    ("health_up", "Health Up", 0x8c, 75),
    ("attack_up", "Attack Up", 0x98, 75),
    ("down_strike_up", "Down Strike Up", 0x9c, 5),
    ("crit_chance_up", "Crit Chance Up", 0xa0, 25),
    ("crit_damage_up", "Crit Damage Up", 0xa4, 25),
    ("magic_damage_up", "Magic Damage Up", 0xa8, 75),
    ("mana_up", "Mana Up", 0xac, 75),
    ("mana_cost_down", "Mana Cost Down", 0xb0, 5),
    ("equip_up", "Equip Up", 0xc0, 50),
    ("armor_up", "Armor Up", 0xc4, 50),
    ("gold_gain_up", "Gold Gain Up", 0xc8, 5),
    ("potion_up", "Potion Up", 0xd0, 5),
    ("invuln_time_up", "Invuln Time Up", 0x90, 5),
    ("death_defy", "Death Defy", 0x94, 10),
];
/// The haggle level shares the upgrade layout but sits between two other entries.
const HAGGLE: (&str, &str, usize, i64) = ("haggle", "Haggle", 0xcc, 5);

/// `(id, label, offset)` of the one-byte unlock flags.
const FLAGS: [(&str, &str, usize); 17] = [
    ("npc.smithy", "Smithy", 0xb4),
    ("npc.enchantress", "Enchantress", 0xb8),
    ("npc.architect", "Architect", 0xbc),
    ("class.lich", "Lich", 0xd8),
    ("class.miner", "Miner", 0xdc),
    ("class.spellthief", "Spellthief", 0xe0),
    ("class.shinobi", "Shinobi", 0xe4),
    ("class.paladin", "Paladin", 0xe8),
    ("class.archmage", "Archmage", 0xec),
    ("class.assassin", "Assassin", 0xf0),
    ("class.spelunker", "Spelunker", 0xf4),
    ("class.barbarian_king", "Barbarian King/Queen", 0xf8),
    ("class.lich_king", "Lich King/Queen", 0xfc),
    ("class.hokage", "Hokage", 0x100),
    ("class.spellsword", "Spellsword", 0x104),
    ("class.dragon", "Dragon", 0x108),
    ("randomize_children", "Randomize Children", 0xd4),
];

fn fields() -> Vec<FieldDefinition> {
    let mut fields: Vec<_> = UPGRADES
        .iter()
        .chain([&HAGGLE])
        .map(|(id, label, offset, max)| {
            catalog_field(&format!("upgrade.{id}"), label, *offset, Storage::U32Le)
                .min(0)
                .max(*max)
        })
        .collect();
    fields.extend(
        FLAGS
            .iter()
            .map(|(id, label, offset)| catalog_field(id, label, *offset, Storage::Bool)),
    );
    fields
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits the manor upgrade levels, NPC unlocks, and class unlocks of Rogue Legacy's RogueLegacyBP.rcdat. Equipment, blueprints, and the player file are unsupported.".into(),
        runtime: runtime("rogue_legacy", "Rogue Legacy manor", |_| true, Vec::<Sum>::new()),
        ..GameDefinition::new(
            "rogue-legacy".into(),
            "Rogue Legacy (manor file)".into(),
            "steam".into(),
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
        bytes[0] = 1;
        bytes[0x82] = 8;
        bytes[SAVE_SIZE - 1] = 0x42;
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_unsigned_contract(
            schemas,
            &save(),
            &[],
            &[
                ("upgrade.health_up", SaveValue::U32(75), 0x8c..0x90),
                ("upgrade.haggle", SaveValue::U32(5), 0xcc..0xd0),
                ("class.dragon", SaveValue::Bool(true), 0x108..0x109),
            ],
        );
    }

    #[test]
    fn upgrade_levels_above_the_game_cap_are_rejected() {
        let input = SaveDetectionInput {
            bytes: save(),
            selected_game: Some("rogue-legacy".into()),
            rom_sha1: None,
        };
        assert!(
            test_run(
                schemas,
                0,
                &input,
                &[("upgrade.health_up", SaveValue::U32(76))]
            )
            .is_err()
        );
    }
}
