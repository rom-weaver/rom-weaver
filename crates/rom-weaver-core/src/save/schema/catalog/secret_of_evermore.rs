use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

const SAVE_SIZE: usize = 0x2000;
const SLOT_COUNT: usize = 4;
const SLOT_SIZE: usize = 0x331;
const FIRST_SLOT: usize = 2;
const NAME_LENGTH: u8 = 15;
const NAME_CHARACTERS: &str =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ,.!'\\-&#";
const NAME_CODEC_USA: &str = "secret_of_evermore_usa_name";
const NAME_CODEC_EUROPE: &str = "secret_of_evermore_europe_name";

// Offsets below are relative to the slot.
const BOY: Hero = Hero {
    prefix: "boy",
    label: "Boy",
    name: 0x26,
    hp: 0x6e,
    max_hp: 0x8e,
    experience: 0x9a,
    level: 0x9d,
};
const DOG: Hero = Hero {
    prefix: "dog",
    label: "Dog",
    name: 0x4a,
    hp: 0xaf,
    max_hp: 0xcf,
    experience: 0xdb,
    level: 0xde,
};
const MONEY_OFFSET: usize = 0xfc;
const EQUIPPED_FORMULAS: usize = 0x108;
const EQUIPPED_FORMULA_COUNT: usize = 9;
const EQUIPPED_WEAPON: usize = 0xf0;
const WEAPON_LEVELS: usize = 0x115;
const DOG_ATTACK: usize = 0x13d;
const FORMULA_PROGRESS: usize = 0x155;
const FORMULA_LEVELS: usize = 0x19b;
const KNOWN_FORMULAS: usize = 0x1f7;
const CHARMS: usize = 0x200;
const OWNED_WEAPONS: usize = 0x279;
const INGREDIENTS: usize = 0x289;
const ITEMS: usize = 0x29f;
const ARMOR: usize = 0x2a7;
const AMMUNITION: usize = 0x2cf;
const TRADE_GOODS: usize = 0x315;

const MONEY: [&str; 4] = ["Talons", "Jewels", "Gold Coins", "Credits"];
// Index 20 is the unused Laser formula. Its bit and levels stay untouched.
const FORMULAS: [&str; 35] = [
    "Acid Rain",
    "Atlas",
    "Barrier",
    "Call Up",
    "Corrosion",
    "Crush",
    "Cure",
    "Defend",
    "Double Drain",
    "Drain",
    "Energize",
    "Escape",
    "Explosion",
    "Fireball",
    "Fire Power",
    "Flash",
    "Force Field",
    "Hard Ball",
    "Heal",
    "Lance",
    "Laser",
    "Levitate",
    "Lightning Storm",
    "Miracle Cure",
    "Nitro",
    "One Up",
    "Reflect",
    "Regrowth",
    "Revealer",
    "Revive",
    "Slow Burn",
    "Speed",
    "Sting",
    "Stop",
    "Super Heal",
];
const UNUSED_FORMULA: usize = 20;
// Weapon number `n` (from 1) owns bit `n`; the bazooka has no level.
const WEAPONS: [&str; 13] = [
    "Bone Crusher",
    "Gladiator Sword",
    "Crusader Sword",
    "Neutron Blade",
    "Spider's Claw",
    "Bronze Axe",
    "Knight Basher",
    "Atom Smasher",
    "Horn Spear",
    "Bronze Spear",
    "Lance",
    "Laser Lance",
    "Bazooka",
];
const LEVELLED_WEAPONS: usize = 12;
// Charm `n` owns bit `5 + n` from `CHARMS`. The bits around them are story flags.
const CHARM_NAMES: [&str; 14] = [
    "Armor Polish",
    "Chocobo Egg",
    "Insect Incense",
    "Jade Disk",
    "Jaguar Ring",
    "Magic Gourd",
    "Moxa Stick",
    "Oracle Bone",
    "Ruby Heart",
    "Silver Sheath",
    "Staff of Life",
    "Sun Stone",
    "Thug's Cloak",
    "Wizard's Coin",
];
const FIRST_CHARM_BIT: usize = 5;
const INGREDIENT_NAMES: [&str; 22] = [
    "Wax",
    "Water",
    "Vinegar",
    "Root",
    "Oil",
    "Mushroom",
    "Mud Pepper",
    "Meteorite",
    "Limestone",
    "Iron",
    "Gunpowder",
    "Grease",
    "Feather",
    "Ethanol",
    "Dry Ice",
    "Crystal",
    "Clay",
    "Brimstone",
    "Bone",
    "Atlas Medallion",
    "Ash",
    "Acorn",
];
const ITEM_NAMES: [&str; 8] = [
    "Petal",
    "Nectar",
    "Honey",
    "Dog Biscuit",
    "Wings",
    "Essence",
    "Pixie Dust",
    "Call Bead",
];
const ARMOR_GROUPS: [(&str, &[&str]); 4] = [
    (
        "armor",
        &[
            "Grass Vest",
            "Shell Plate",
            "Dino Skin",
            "Bronze Armor",
            "Stone Vest",
            "Centurion Cape",
            "Silver Mail",
            "Gold Plated Vest",
            "Shining Armor",
            "Magna Mail",
            "Titanium Vest",
            "Virtual Vest",
        ],
    ),
    (
        "helmet",
        &[
            "Grass Hat",
            "Shell Hat",
            "Dino Helm",
            "Bronze Helmet",
            "Obsidian Helm",
            "Centurion Helm",
            "Titan's Crown",
            "Dragon Helm",
            "Knight's Helm",
            "Lightning Helm",
            "Old Reliable",
            "Brainstorm",
        ],
    ),
    (
        "gauntlet",
        &[
            "Vine Bracelet",
            "Mammoth Guard",
            "Claw Guard",
            "Serpent Bracer",
            "Bronze Gauntlet",
            "Gloves of Ra",
            "Iron Bracer",
            "Magician's Ring",
            "Dragon's Claw",
            "Cyberglove",
            "Protector Ring",
            "Virtual Glove",
        ],
    ),
    (
        "collar",
        &[
            "Leather Collar",
            "Spiky Collar",
            "Defender Collar",
            "Spot's Collar",
        ],
    ),
];
const AMMUNITION_NAMES: [&str; 3] = ["Thunderball", "Particle Bomb", "Cryo-Blast"];
const TRADE_GOOD_NAMES: [&str; 13] = [
    "Annihilation Amulet",
    "Beads",
    "Ceramic Pot",
    "Chicken",
    "Golden Jackal",
    "Jeweled Scarab",
    "Limestone Tablet",
    "Perfume",
    "Rice",
    "Spice",
    "Souvenir Spoon",
    "Tapestry",
    "Ticket for Exhibition",
];

#[derive(Clone, Copy)]
struct Hero {
    prefix: &'static str,
    label: &'static str,
    name: usize,
    hp: usize,
    max_hp: usize,
    experience: usize,
    level: usize,
}

#[derive(Clone, Copy)]
struct Region {
    id: &'static str,
    label: &'static str,
    seed: u16,
    codec: &'static str,
}

const REGIONS: [Region; 2] = [
    Region {
        id: "secret-of-evermore",
        label: "USA",
        seed: 0x043f,
        codec: NAME_CODEC_USA,
    },
    Region {
        id: "secret-of-evermore-europe",
        label: "Europe",
        seed: 0x16ff,
        codec: NAME_CODEC_EUROPE,
    },
];

// The game's routine at $8D:B478, listed in https://github.com/jdratlif/soesrame/blob/00a1c444a2674aaf643b6d054dec086added44f9/docs/sram-doc.txt
/// Checksum of the slot at `base`: each shift's carry feeds the next byte's low-byte add.
fn checksum(bytes: &[u8], base: usize, seed: u16) -> u16 {
    let add = |sum: u16, byte: u8, carry: u16| {
        let low = sum.wrapping_add(u16::from(byte)).wrapping_add(carry) & 0x00ff;
        (sum & 0xff00) | low
    };
    let data = &bytes[base + 2..base + SLOT_SIZE];
    data[1..].iter().fold(add(seed, data[0], 0), |sum, &byte| {
        add(sum << 1, byte, sum >> 15)
    })
}

fn bit_field(id: &str, label: &str, offset: usize, bit: usize) -> FieldDefinition {
    catalog_field(id, label, offset + bit / 8, Storage::Bit).bit((bit % 8) as u8)
}

fn count_field(prefix: &str, name: &str, offset: usize, max: i64) -> FieldDefinition {
    catalog_field(
        &format!("{prefix}.{}", id_part(name)),
        name,
        offset,
        Storage::U8,
    )
    .min(0)
    .max(max)
}

fn hero_fields(hero: Hero, base: usize, codec: &str) -> Vec<FieldDefinition> {
    let id = |suffix: &str| format!("{}.{suffix}", hero.prefix);
    let label = |suffix: &str| format!("{} {suffix}", hero.label);
    vec![
        catalog_field(
            &id("name"),
            &label("name"),
            base + hero.name,
            Storage::Ascii,
        )
        .length(NAME_LENGTH + 1)
        .text_codec(codec)
        .presentation(
            field::Presentation::new(0, 0)
                .text_length(NAME_LENGTH)
                .encoding(Some(codec)),
        ),
        catalog_field(
            &id("hp"),
            &label("current HP"),
            base + hero.hp,
            Storage::U16Le,
        )
        .min(1)
        .max(999),
        catalog_field(
            &id("max_hp"),
            &label("maximum HP"),
            base + hero.max_hp,
            Storage::U16Le,
        )
        .editable(false)
        .description("Read-only: the game recalculates it from the level.".into()),
        catalog_field(
            &id("level"),
            &label("level"),
            base + hero.level,
            Storage::U8,
        )
        .min(1)
        .max(99)
        .description("Experience is stored separately and is not changed to match.".into()),
        catalog_field(
            &id("experience"),
            &label("experience"),
            base + hero.experience,
            Storage::U24Le,
        )
        .min(0)
        .max(7_562_471),
    ]
}

fn formula_fields(base: usize) -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (index, name) in FORMULAS.iter().enumerate() {
        if index == UNUSED_FORMULA {
            continue;
        }
        let id = |suffix: &str| format!("alchemy.{}.{suffix}", id_part(name));
        fields.extend([
            bit_field(
                &id("known"),
                &format!("{name} formula known"),
                base + KNOWN_FORMULAS,
                index,
            ),
            catalog_field(
                &id("level"),
                &format!("{name} formula level"),
                base + FORMULA_LEVELS + index * 2,
                Storage::U16Le,
            )
            .min(0)
            .max(9),
            catalog_field(
                &id("progress"),
                &format!("{name} formula progress to next level"),
                base + FORMULA_PROGRESS + index * 2,
                Storage::U16Le,
            )
            .min(0)
            .max(99),
        ]);
    }
    fields
}

/// Level and progress fields of the weapon-style byte pair at `offset`: progress, then level.
fn attack_level_fields(prefix: &str, name: &str, offset: usize) -> [FieldDefinition; 2] {
    [
        catalog_field(
            &format!("{prefix}level"),
            &format!("{name} level"),
            offset + 1,
            Storage::U8,
        )
        .min(1)
        .max(3),
        catalog_field(
            &format!("{prefix}progress"),
            &format!("{name} progress (raw 0-255)"),
            offset,
            Storage::U8,
        )
        .min(0)
        .max(255),
    ]
}

fn weapon_fields(base: usize) -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (index, name) in WEAPONS.iter().enumerate() {
        let prefix = format!("weapon.{}.", id_part(name));
        fields.push(bit_field(
            &format!("{prefix}owned"),
            &format!("{name} owned"),
            base + OWNED_WEAPONS,
            index + 1,
        ));
        if index < LEVELLED_WEAPONS {
            let offset = base + WEAPON_LEVELS + index * 2;
            fields.extend(attack_level_fields(&prefix, name, offset));
        }
    }
    fields.extend(attack_level_fields(
        "dog.attack_",
        "Dog attack",
        base + DOG_ATTACK,
    ));
    fields
}

fn inventory_fields(base: usize) -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (index, name) in INGREDIENT_NAMES.iter().enumerate() {
        let offset = base + INGREDIENTS + index;
        fields.push(count_field("ingredient", name, offset, 99));
    }
    for (index, name) in ITEM_NAMES.iter().enumerate() {
        let max = if *name == "Call Bead" { 99 } else { 6 };
        fields.push(count_field("item", name, base + ITEMS + index, max));
    }
    let armor = ARMOR_GROUPS
        .iter()
        .flat_map(|(prefix, names)| names.iter().map(move |name| (prefix, name)));
    for (index, (prefix, name)) in armor.enumerate() {
        fields.push(count_field(prefix, name, base + ARMOR + index, 6));
    }
    for (index, name) in AMMUNITION_NAMES.iter().enumerate() {
        let offset = base + AMMUNITION + index;
        fields.push(count_field("ammo", name, offset, 99));
    }
    for (index, name) in TRADE_GOOD_NAMES.iter().enumerate() {
        fields.push(
            catalog_field(
                &format!("trade.{}", id_part(name)),
                name,
                base + TRADE_GOODS + index * 2,
                Storage::U16Le,
            )
            .min(0)
            .max(99),
        );
    }
    for (index, name) in CHARM_NAMES.iter().enumerate() {
        fields.push(bit_field(
            &format!("charm.{}", id_part(name)),
            name,
            base + CHARMS,
            FIRST_CHARM_BIT + index,
        ));
    }
    fields
}

fn slot_fields(base: usize, codec: &str) -> Vec<FieldDefinition> {
    let mut fields = hero_fields(BOY, base, codec);
    fields.extend(hero_fields(DOG, base, codec));
    for (index, name) in MONEY.iter().enumerate() {
        fields.push(
            catalog_field(
                &format!("money.{}", id_part(name)),
                name,
                base + MONEY_OFFSET + index * 3,
                Storage::U24Le,
            )
            .min(0)
            .max(0x00ff_ffff),
        );
    }
    fields.extend(formula_fields(base));
    fields.extend(weapon_fields(base));
    fields.extend(inventory_fields(base));
    fields
}

fn rule(code: &str, message: &str, holds: impl Fn(&[u8]) -> bool + Send + Sync + 'static) -> Check {
    Check {
        when: None,
        assert: Condition::new(move |bytes| Ok(holds(bytes))),
        code: code.into(),
        message: message.into(),
        section_id: None,
        warning: None,
    }
}

fn word(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

fn has_bit(bytes: &[u8], offset: usize, bit: usize) -> bool {
    bytes[offset + bit / 8] & (1 << (bit % 8)) != 0
}

// Equipped values are twice the weapon or formula number. Other values are left alone.
fn edit_checks(base: usize) -> Vec<Check> {
    let word_at = |offset| Scalar {
        offset: base + offset,
        storage: Storage::U16Le,
        mask: None,
    };
    vec![
        capacity_check(
            "current HP cannot exceed maximum HP".into(),
            [BOY, DOG]
                .map(|hero| (word_at(hero.hp), word_at(hero.max_hp)))
                .to_vec(),
        ),
        rule("save_name_empty", "a name cannot be empty", move |bytes| {
            [BOY, DOG].iter().all(|hero| bytes[base + hero.name] != 0)
        }),
        rule(
            "save_equipped_weapon",
            "the equipped weapon must stay owned",
            move |bytes| {
                let equipped = usize::from(word(bytes, base + EQUIPPED_WEAPON));
                let number = equipped / 2;
                equipped % 2 != 0
                    || !(1..=WEAPONS.len()).contains(&number)
                    || has_bit(bytes, base + OWNED_WEAPONS, number)
            },
        ),
        rule(
            "save_equipped_formula",
            "a formula on the alchemy ring must stay known",
            move |bytes| {
                let start = base + EQUIPPED_FORMULAS;
                bytes[start..start + EQUIPPED_FORMULA_COUNT]
                    .iter()
                    .map(|&value| usize::from(value))
                    .filter(|value| value % 2 == 0 && value / 2 < FORMULAS.len())
                    .all(|value| has_bit(bytes, base + KNOWN_FORMULAS, value / 2))
            },
        ),
    ]
}

fn slot_game(region: Region, slot: usize) -> GameDefinition {
    let base = FIRST_SLOT + slot * SLOT_SIZE;
    let seed = region.seed;
    let check = rule(
        "secret_of_evermore_checksum",
        "the Secret of Evermore slot checksum is invalid",
        move |bytes| word(bytes, base) == checksum(bytes, base, seed),
    );
    GameDefinition {
        fields: slot_fields(base, region.codec),
        description: format!(
            "Edits {} slot {}: names, HP, levels, experience, money, alchemy, weapons, inventory, \
             and charms. Story flags and locations are left unchanged.",
            region.label,
            slot + 1
        ),
        runtime: runtime::Runtime {
            verifies_checksums: true,
            recognition: Some(runtime::Recognition {
                checks: vec![check.clone()],
                reasons: vec![SaveRecognitionReason::ChecksumValid],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: true,
                empty_top_level_reasons: true,
            }),
            checks: vec![check],
            edit_checks: edit_checks(base),
            after_edit: vec![Store {
                when: None,
                destination: Scalar {
                    offset: base,
                    storage: Storage::U16Le,
                    mask: None,
                },
                value: ReadValue::new(move |bytes| Ok(i64::from(checksum(bytes, base, seed)))),
            }],
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("{}-slot-{}", region.id, slot + 1),
            format!("Secret of Evermore ({}, Slot {})", region.label, slot + 1),
            "snes".into(),
            SAVE_SIZE,
        )
    }
}

// Stored codes are ASCII except the European accented letters.
fn name_codec(accented: &[(char, u32)]) -> TextCodec {
    let mut codec = ascii_name_codec(NAME_CHARACTERS, usize::from(NAME_LENGTH), 0, true, "name");
    if let text::TextMapping::Table { glyphs, .. } = &mut codec.mapping {
        glyphs.extend(accented.iter().copied());
    }
    codec
}

// Field offsets: https://github.com/jdratlif/soesrame/blob/00a1c444a2674aaf643b6d054dec086added44f9/source/model/sramfile.hh (GPL-2.0-or-later)
// Cross-checked with https://github.com/CleanCodeX/RAMsettaStone.SoE/tree/98284d03617d7143c6945d9315db2e3abf6982da (MIT)
pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = REGIONS
        .iter()
        .flat_map(|&region| (0..SLOT_COUNT).map(move |slot| slot_game(region, slot)))
        .collect();
    let codecs = BTreeMap::from([
        (NAME_CODEC_USA.into(), name_codec(&[])),
        // German umlauts and ß, then Spanish ñ.
        (
            NAME_CODEC_EUROPE.into(),
            name_codec(&[
                ('Ä', 0xcb),
                ('Ö', 0xdb),
                ('Ü', 0xdf),
                ('ä', 0xe3),
                ('ö', 0xef),
                ('ü', 0xf3),
                ('ß', 0xc6),
                ('ñ', 0xd7),
            ]),
        ),
    ]);
    build(games, codecs, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A level 5 save in `slot` of region `region`, with known bytes around it.
    fn fixture(region: usize, slot: usize) -> Vec<u8> {
        let base = FIRST_SLOT + slot * SLOT_SIZE;
        let mut bytes = vec![0x60; SAVE_SIZE];
        bytes[base..base + SLOT_SIZE].fill(0);
        for (hero, name) in [(BOY, b"Boy"), (DOG, b"Dog")] {
            bytes[base + hero.name..base + hero.name + 3].copy_from_slice(name);
            bytes[base + hero.hp] = 40;
            bytes[base + hero.max_hp] = 80;
            bytes[base + hero.level] = 5;
        }
        // Neutron Blade equipped and owned; Flash on the ring and known.
        bytes[base + EQUIPPED_WEAPON] = 8;
        bytes[base + OWNED_WEAPONS] = 0x10;
        bytes[base + EQUIPPED_FORMULAS..base + EQUIPPED_FORMULAS + 9].fill(0xff);
        bytes[base + EQUIPPED_FORMULAS] = 30;
        bytes[base + KNOWN_FORMULAS + 1] = 0x80;
        seal(bytes, region, slot)
    }

    fn seal(mut bytes: Vec<u8>, region: usize, slot: usize) -> Vec<u8> {
        let base = FIRST_SLOT + slot * SLOT_SIZE;
        let sum = checksum(&bytes, base, REGIONS[region].seed);
        bytes[base..base + 2].copy_from_slice(&sum.to_le_bytes());
        bytes
    }

    fn input(bytes: Vec<u8>, game: &str) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some(game.into()),
            rom_sha1: None,
        }
    }

    fn index(region: usize, slot: usize) -> usize {
        region * SLOT_COUNT + slot
    }

    fn recognizes(handler: &SchemaSaveHandler, bytes: Vec<u8>, game: &str) -> bool {
        matches!(
            handler.recognize(&input(bytes, game)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    // Expected values come from a separate instruction-level emulation of the 65816 routine.
    #[test]
    fn checksum_matches_game_routine_vectors() {
        let ramp: Vec<u8> = (0..SAVE_SIZE).map(|offset| offset as u8).collect();
        let slot_2 = FIRST_SLOT + SLOT_SIZE;
        for (bytes, base, usa, europe) in [
            (&ramp, FIRST_SLOT, 0x6856, 0x859f),
            (&ramp, slot_2, 0x7f6e, 0xcb5a),
            (&vec![0; SAVE_SIZE], FIRST_SLOT, 0xc10f, 0xc5bf),
            (&vec![0xff; SAVE_SIZE], FIRST_SLOT, 0x4110, 0x45c0),
        ] {
            assert_eq!(checksum(bytes, base, REGIONS[0].seed), usa);
            assert_eq!(checksum(bytes, base, REGIONS[1].seed), europe);
        }
    }

    #[test]
    fn labels_are_unique_in_each_profile() {
        for region in REGIONS {
            let mut labels = std::collections::BTreeSet::new();
            for field in slot_fields(FIRST_SLOT, region.codec) {
                assert!(labels.insert(field.label.clone()), "{}", field.label);
            }
        }
    }

    #[derive(Debug, PartialEq)]
    enum At {
        Bytes(usize),
        Bit(u8),
    }

    // Typed by hand from the pinned documents, never from the module's constants.
    #[test]
    fn fields_sit_at_the_documented_slot_offsets() {
        use At::{Bit, Bytes};
        let expected = [
            ("boy.name", 0x26, Bytes(16)),
            ("boy.hp", 0x6e, Bytes(2)),
            ("boy.max_hp", 0x8e, Bytes(2)),
            ("boy.experience", 0x9a, Bytes(3)),
            ("boy.level", 0x9d, Bytes(1)),
            ("dog.name", 0x4a, Bytes(16)),
            ("dog.hp", 0xaf, Bytes(2)),
            ("dog.max_hp", 0xcf, Bytes(2)),
            ("dog.experience", 0xdb, Bytes(3)),
            ("dog.level", 0xde, Bytes(1)),
            ("money.talons", 0xfc, Bytes(3)),
            ("money.credits", 0x105, Bytes(3)),
            ("alchemy.acid_rain.known", 0x1f7, Bit(0)),
            ("alchemy.acid_rain.level", 0x19b, Bytes(2)),
            ("alchemy.acid_rain.progress", 0x155, Bytes(2)),
            ("alchemy.super_heal.known", 0x1fb, Bit(2)),
            ("alchemy.super_heal.level", 0x1df, Bytes(2)),
            ("alchemy.super_heal.progress", 0x199, Bytes(2)),
            ("weapon.bone_crusher.owned", 0x279, Bit(1)),
            ("weapon.bone_crusher.progress", 0x115, Bytes(1)),
            ("weapon.bone_crusher.level", 0x116, Bytes(1)),
            ("weapon.laser_lance.owned", 0x27a, Bit(4)),
            ("weapon.laser_lance.progress", 0x12b, Bytes(1)),
            ("weapon.laser_lance.level", 0x12c, Bytes(1)),
            ("weapon.bazooka.owned", 0x27a, Bit(5)),
            ("dog.attack_progress", 0x13d, Bytes(1)),
            ("dog.attack_level", 0x13e, Bytes(1)),
            ("ingredient.wax", 0x289, Bytes(1)),
            ("ingredient.acorn", 0x29e, Bytes(1)),
            ("item.petal", 0x29f, Bytes(1)),
            ("item.call_bead", 0x2a6, Bytes(1)),
            ("armor.grass_vest", 0x2a7, Bytes(1)),
            ("armor.virtual_vest", 0x2b2, Bytes(1)),
            ("helmet.grass_hat", 0x2b3, Bytes(1)),
            ("helmet.brainstorm", 0x2be, Bytes(1)),
            ("gauntlet.vine_bracelet", 0x2bf, Bytes(1)),
            ("gauntlet.virtual_glove", 0x2ca, Bytes(1)),
            ("collar.leather_collar", 0x2cb, Bytes(1)),
            ("collar.spot_s_collar", 0x2ce, Bytes(1)),
            ("ammo.thunderball", 0x2cf, Bytes(1)),
            ("ammo.cryo_blast", 0x2d1, Bytes(1)),
            ("trade.annihilation_amulet", 0x315, Bytes(2)),
            ("trade.ticket_for_exhibition", 0x32d, Bytes(2)),
            ("charm.armor_polish", 0x200, Bit(5)),
            ("charm.wizard_s_coin", 0x202, Bit(2)),
        ];
        // Slot 2 starts at 2 + 0x331.
        let fields = slot_fields(0x333, NAME_CODEC_USA);
        for (id, offset, at) in expected {
            let field = fields.iter().find(|field| field.id == id).expect(id);
            let actual = match field.storage {
                Storage::Bit => Bit(field.bit.unwrap_or(0)),
                Storage::Ascii => Bytes(usize::from(field.length.unwrap_or(0))),
                Storage::U16Le => Bytes(2),
                Storage::U24Le => Bytes(3),
                Storage::U8 => Bytes(1),
                _ => Bytes(0),
            };
            assert_eq!((field.offset, actual), (0x333 + offset, at), "{id}");
        }
    }

    #[test]
    fn recognition_requires_the_region_checksum_and_size() {
        for region in 0..REGIONS.len() {
            for slot in 0..SLOT_COUNT {
                let (handler, identity) = test_handler(schemas, index(region, slot));
                let bytes = fixture(region, slot);
                assert!(recognizes(&handler, bytes.clone(), &identity.id));

                let (other, other_identity) = test_handler(schemas, index(1 - region, slot));
                assert!(!recognizes(&other, bytes.clone(), &other_identity.id));
                assert!(!recognizes(
                    &handler,
                    bytes[..SAVE_SIZE - 1].to_vec(),
                    &identity.id
                ));
                assert!(!recognizes(
                    &handler,
                    [bytes, vec![0]].concat(),
                    &identity.id
                ));
                for fill in [0x00, 0x60, 0xff] {
                    assert!(!recognizes(&handler, vec![fill; SAVE_SIZE], &identity.id));
                }
            }
        }
    }

    #[test]
    fn bad_checksum_blocks_editing() {
        let (handler, identity) = test_handler(schemas, 0);
        let mut bytes = fixture(0, 0);
        bytes[FIRST_SLOT] ^= 1;
        assert!(!recognizes(&handler, bytes.clone(), &identity.id));
        let edits = [("money.talons", SaveValue::U32(1))];
        assert!(test_run(schemas, 0, &input(bytes, &identity.id), &edits).is_err());
    }

    /// The lowest and highest values a field accepts, leaving out ones an equip rule rejects.
    fn accepted_values(field: &FieldDefinition) -> Vec<SaveValue> {
        match field.storage {
            // Unequipping rules are covered by their own test.
            Storage::Bit
                if ["weapon.neutron_blade.owned", "alchemy.flash.known"]
                    .contains(&field.id.as_str()) =>
            {
                vec![SaveValue::Bool(true)]
            }
            Storage::Bit => vec![SaveValue::Bool(false), SaveValue::Bool(true)],
            Storage::Ascii => ["A", "Az09 ,.!'\\-&#Zz"]
                .map(|text| SaveValue::Text(text.into()))
                .to_vec(),
            _ => [field.min, field.max]
                .map(|limit| SaveValue::U32(limit.unwrap() as u32))
                .to_vec(),
        }
    }

    fn assert_edit_is_local(
        (region, slot): (usize, usize),
        start: &[u8],
        field: &FieldDefinition,
        value: SaveValue,
    ) {
        let base = FIRST_SLOT + slot * SLOT_SIZE;
        let (handler, identity) = test_handler(schemas, index(region, slot));
        let edits = [(field.id.as_str(), value.clone())];
        let request = input(start.to_vec(), &identity.id);
        let output = test_run(schemas, index(region, slot), &request, &edits).unwrap();
        let width = match field.storage {
            Storage::Ascii => usize::from(NAME_LENGTH) + 1,
            Storage::U16Le => 2,
            Storage::U24Le => 3,
            _ => 1,
        };
        let changed = field.offset..field.offset + width;
        for (offset, (old, new)) in start.iter().zip(&output).enumerate() {
            let allowed = (base..base + 2).contains(&offset) || changed.contains(&offset);
            assert!(old == new || allowed, "{} changed {offset:#x}", field.id);
        }
        assert!(recognizes(&handler, output.clone(), &identity.id));
        let document = handler
            .parse(&input(output, &identity.id), &identity)
            .unwrap();
        let stored = document.fields.iter().find(|item| item.id == field.id);
        assert_eq!(stored.unwrap().value, value, "{}", field.id);
    }

    #[test]
    fn every_field_edits_its_own_bytes_within_its_limits() {
        for (region, profile) in REGIONS.iter().enumerate() {
            let slot = SLOT_COUNT - 1;
            let base = FIRST_SLOT + slot * SLOT_SIZE;
            // The highest current HP needs a matching stored maximum.
            let mut start = fixture(region, slot);
            for hero in [BOY, DOG] {
                start[base + hero.max_hp..base + hero.max_hp + 2]
                    .copy_from_slice(&999u16.to_le_bytes());
            }
            let start = seal(start, region, slot);
            let fields = slot_fields(base, profile.codec);
            for field in fields.iter().filter(|field| field.editable != Some(false)) {
                for value in accepted_values(field) {
                    assert_edit_is_local((region, slot), &start, field, value);
                }
            }
        }
    }

    #[test]
    fn out_of_range_values_are_rejected() {
        let (_, identity) = test_handler(schemas, 0);
        let bytes = fixture(0, 0);
        for field in slot_fields(FIRST_SLOT, NAME_CODEC_USA)
            .iter()
            .filter(|field| field.editable != Some(false))
        {
            let values: Vec<SaveValue> = match field.storage {
                Storage::Bit => vec![],
                Storage::Ascii => ["", "0123456789abcdef", "Ä", "a_b"]
                    .map(|text| SaveValue::Text(text.into()))
                    .to_vec(),
                _ => [field.min.unwrap() - 1, field.max.unwrap() + 1]
                    .into_iter()
                    .filter_map(|value| u32::try_from(value).ok())
                    .map(SaveValue::U32)
                    .collect(),
            };
            for value in values {
                let edits = [(field.id.as_str(), value.clone())];
                assert!(
                    test_run(schemas, 0, &input(bytes.clone(), &identity.id), &edits).is_err(),
                    "{} accepted {value:?}",
                    field.id
                );
            }
        }
        let edits = [("boy.max_hp", SaveValue::U32(99))];
        assert!(test_run(schemas, 0, &input(bytes, &identity.id), &edits).is_err());
    }

    #[test]
    fn linked_rules_reject_impossible_states() {
        let (_, identity) = test_handler(schemas, 0);
        let request = input(fixture(0, 0), &identity.id);
        for (field, value) in [
            ("boy.hp", SaveValue::U32(81)),
            ("dog.hp", SaveValue::U32(81)),
            ("weapon.neutron_blade.owned", SaveValue::Bool(false)),
            ("alchemy.flash.known", SaveValue::Bool(false)),
        ] {
            assert!(
                test_run(schemas, 0, &request, &[(field, value)]).is_err(),
                "{field}"
            );
        }
    }

    #[test]
    fn no_op_edit_is_byte_identical() {
        let (_, identity) = test_handler(schemas, 0);
        let mut bytes = fixture(0, 0);
        bytes[FIRST_SLOT + BOY.name + 8] = 0x60;
        let bytes = seal(bytes, 0, 0);
        let edits = [
            ("boy.name", SaveValue::Text("Boy".into())),
            ("boy.level", SaveValue::U32(5)),
        ];
        let request = input(bytes.clone(), &identity.id);
        assert_eq!(test_run(schemas, 0, &request, &edits).unwrap(), bytes);
    }

    #[test]
    fn europe_names_use_the_game_codes_for_accented_letters() {
        let (_, identity) = test_handler(schemas, index(1, 0));
        let edits = [("dog.name", SaveValue::Text("ÄÖÜäöüßñ".into()))];
        let request = input(fixture(1, 0), &identity.id);
        let output = test_run(schemas, index(1, 0), &request, &edits).unwrap();
        let start = FIRST_SLOT + DOG.name;
        assert_eq!(
            output[start..start + 9],
            [0xcb, 0xdb, 0xdf, 0xe3, 0xef, 0xf3, 0xc6, 0xd7, 0]
        );
    }
}
