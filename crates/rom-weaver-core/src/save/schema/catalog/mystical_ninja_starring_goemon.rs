use super::mystical_ninja_2_starring_goemon::checksum;
use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use crate::save::schema::controller_pak::read_u16;

// The note layout, empty-slot rule, location writes, fortune-doll totals, character flags, and CRC MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/mystical-ninja-starring-goemon/saveEditor
// The game saves only to a Controller Pak note, so the schema reads the note through the pak window of its definition.
// The options record, the hidden story flags, and the hidden Sasuke doll counter are not exposed.
const SLOTS: usize = 3;
const SLOT_SIZE: usize = 0x500;
const NOTE_SIZE: usize = SLOTS * SLOT_SIZE;
/// The manual asks for 16 free pages, so a note may be saved as 0x1000 bytes with the last page unused.
const PADDED_NOTE_SIZE: usize = 0x1000;
const CRC_OFFSET: usize = 0x100;
const CRC_START: usize = 0x104;
const CRC_END: usize = 0x408;
const MAX_HEALTH: usize = 0x172;
const CURRENT_HEALTH: usize = 0x176;
const LOCATION: usize = 0x308;
const DOLL_TOTAL: usize = 0x204;
const DOLL_FIRST_BYTE: usize = 0x11d;
const DOLL_LAST_BYTE: usize = 0x122;
const CHARACTER_UNLOCKED: usize = 0x19b;
const CHARACTER_LEVEL: usize = 0x1ab;
const CHARACTER_FIRST_POWER: usize = 0x1bb;
const CHARACTER_POWER_STEP: usize = 0x10;
const CHARACTER_STRIDE: usize = 4;
const SAVE_FORMAT: &str = "n64_controller_pak_32k";

const REGIONS: [(&str, &str, &str); 3] = [
    ("europe", "Europe", "NG5P"),
    ("usa", "USA", "NG5E"),
    ("japan", "Japan", "NG5J"),
];

struct Location {
    id: u16,
    name: &'static str,
    preview: u32,
    coordinates: [i16; 3],
    rotation: u8,
}

const fn location(
    id: u16,
    name: &'static str,
    (preview, rotation): (u32, u8),
    coordinates: [i16; 3],
) -> Location {
    Location {
        id,
        name,
        preview,
        coordinates,
        rotation,
    }
}

// Listed in the upstream display order.
const LOCATIONS: [Location; 14] = [
    location(0x15f, "Oedo Town", (0x01, 1), [-20, 0, -190]),
    location(0x166, "Oedo Castle", (0x02, 2), [150, 171, -85]),
    location(0x239, "The Battle of Large Boss 1", (0x04, 0), [0, 0, 0]),
    location(0x132, "Iga", (0x05, 2), [1732, 434, 5]),
    location(0x169, "Zazen Town", (0x06, 3), [30, 35, -63]),
    location(0x177, "Folkypoke Village", (0x07, 0), [-151, 112, -163]),
    location(0x142, "Ghost Toys Castle", (0x08, 0), [151, 231, -494]),
    location(0x147, "Festival Temple Castle", (0x0a, 3), [967, -165, 68]),
    location(0x179, "Festival Village", (0x0c, 0), [0, 70, -164]),
    location(0x23a, "The Battle of Large Boss 2", (0x0d, 0), [0, 0, 0]),
    location(
        0x14d,
        "The Northeast: Shoreline",
        (0x0e, 0),
        [211, 200, -492],
    ),
    location(0x14c, "Pemopemo God: Altar", (0x0f, 0), [-1, -47, -596]),
    location(0xb7, "Sogen Town", (0x10, 3), [356, -60, -335]),
    location(0x23b, "The Battle of Large Boss 3", (0x11, 0), [0, 0, 0]),
];

type Powers = [(&'static str, &'static str); 5];

const CHARACTERS: [(&str, &str, Powers); 4] = [
    (
        "goemon",
        "Goemon",
        [
            ("pipe_level", "Pipe level"),
            ("chain_pipe", "Chain Pipe"),
            ("medal", "Medal"),
            ("flaming_medal", "Flaming Medal"),
            ("sudden_impact", "Sudden Impact"),
        ],
    ),
    (
        "ebisumaru",
        "Ebisumaru",
        [
            ("saw_hammer_level", "Saw-Hammer level"),
            ("meat_saw_hammer", "Meat Saw-Hammer"),
            ("windup_camera", "Windup Camera"),
            ("windup_camera_flash", "Windup Camera Flash"),
            ("mini_ebisu", "Mini-Ebisu"),
        ],
    ),
    (
        "sasuke",
        "Sasuke",
        [
            ("kunai_level", "Kunai level"),
            ("fire_cracker_bomb", "Fire Cracker Bomb"),
            ("kunai_of_severe_cold", "Kunai of Severe Cold"),
            ("kunai_intense_hail_beam", "Kunai Intense Hail Beam"),
            ("flying", "Flying"),
        ],
    ),
    (
        "yae",
        "Yae",
        [
            ("katana_level", "Katana level"),
            ("koryutas_flute", "Koryuta's Flute"),
            ("yae_bazooka", "Yae Bazooka"),
            ("lock_on_bazooka", "Lock on Bazooka"),
            ("mermaid", "Mermaid"),
        ],
    ),
];

const MIRACLE_ITEMS: [(&str, &str, usize); 4] = [
    ("miracle_star", "Miracle Star", 0x357),
    ("miracle_moon", "Miracle Moon", 0x35b),
    ("miracle_flower", "Miracle Flower", 0x35f),
    ("miracle_snow", "Miracle Snow", 0x363),
];

const KEY_ITEMS: [(&str, &str, usize); 6] = [
    ("map_of_japan", "Map of Japan", 0x36f),
    ("triton_shell", "Triton Shell", 0x1fb),
    ("key_to_training", "Key to Training", 0x20f),
    ("super_pass", "Super Pass", 0x1ff),
    ("achilles_heel", "Achilles' Heel", 0x20b),
    ("quality_cucumber", "Quality Cucumber", 0x213),
];

// Castle id, label, map flag, boss-revealed flag, key count.
const CASTLES: [(&str, &str, usize, usize, usize); 5] = [
    (
        "transformed_oedo_castle",
        "Transformed Oedo Castle",
        0x373,
        0x387,
        0x3f4,
    ),
    (
        "ghost_toys_castle",
        "Ghost Toys Castle",
        0x377,
        0x38b,
        0x3f8,
    ),
    (
        "festival_temple_castle",
        "Festival Temple Castle",
        0x37b,
        0x38f,
        0x3fc,
    ),
    (
        "gourmet_submarine_castle",
        "Gourmet Submarine Castle",
        0x37f,
        0x393,
        0x400,
    ),
    (
        "gorgeous_musical_castle",
        "Gorgeous Musical Castle",
        0x383,
        0x397,
        0x404,
    ),
];

// Fish counters: id, label, offset, maximum.
const FISH: [(&str, &str, usize, i64); 3] = [
    ("red_fish", "Red fish", 0x214, 8),
    ("yellow_fish", "Yellow fish", 0x218, 5),
    ("blue_fish", "Blue fish", 0x21c, 3),
];

// Offset, bit, label.
const SILVER_DOLLS: [(usize, u8, &str); 40] = [
    (0x121, 4, "Oedo Town"),
    (0x121, 5, "Oedo Town"),
    (0x11f, 2, "Kai - Highway"),
    (0x11f, 3, "Mt. Fuji"),
    (0x11d, 2, "Transformed Oedo Castle 1F"),
    (0x11d, 3, "Transformed Oedo Castle 2F"),
    (0x11d, 4, "Transformed Oedo Castle 2F"),
    (0x11d, 5, "Transformed Oedo Castle 3F"),
    (0x11f, 4, "Musashi"),
    (0x121, 6, "Zazen Town"),
    (0x121, 7, "Zazen Town"),
    (0x11f, 5, "Yamato - Shrine"),
    (0x11f, 6, "Yamato - Shrine"),
    (0x11f, 7, "Yamato - Cave"),
    (0x120, 0, "Yamato - Bamboo Forest"),
    (0x120, 1, "Kii - Awaji Island"),
    (0x120, 2, "Kii - Awaji Island"),
    (0x120, 3, "Vine Bridge"),
    (0x122, 0, "Folkypoke Village"),
    (0x11d, 6, "Ghost Toys Castle B1"),
    (0x11d, 7, "Ghost Toys Castle 1F"),
    (0x11e, 0, "Ghost Toys Castle 1F"),
    (0x11e, 1, "Ghost Toys Castle 2F"),
    (0x120, 4, "Iyo 2"),
    (0x120, 6, "Aki - Nagato"),
    (0x120, 7, "Aki - Nagato"),
    (0x121, 0, "Inaba - Dune"),
    (0x120, 5, "Bizen"),
    (0x11e, 2, "Festival Temple Castle W"),
    (0x11e, 4, "Festival Temple Castle W"),
    (0x11e, 3, "Festival Temple Castle S"),
    (0x11e, 5, "Festival Temple Castle N"),
    (0x121, 2, "Tunnel to the Northeast 2"),
    (0x122, 1, "Festival Village"),
    (0x121, 3, "Uzen - Tunnel"),
    (0x121, 1, "Japan Sea - Underwater"),
    (0x11e, 6, "Gorgeous Musical Castle 1F"),
    (0x11e, 7, "Gorgeous Musical Castle 1F"),
    (0x11f, 0, "Gorgeous Musical Castle 1F"),
    (0x11f, 1, "Gorgeous Musical Castle 1F"),
];
const GOLD_DOLLS: [(usize, u8, &str); 5] = [
    (0x122, 2, "Ghost Toys Castle 1F"),
    (0x122, 5, "Bizen"),
    (0x122, 3, "Festival Temple Castle E"),
    (0x122, 6, "Nikko - Waterfall of Kegon"),
    (0x122, 4, "Gorgeous Musical Castle 1F"),
];
const VISITED: [(usize, u8, &str); 15] = [
    (0x3ab, 0, "Oedo Town"),
    (0x3af, 0, "Kai's Coffee Shop"),
    (0x3b3, 0, "Transformed Oedo Castle"),
    (0x3b7, 0, "Zazen Town"),
    (0x3bb, 0, "Kii's Coffee Shop"),
    (0x3bf, 0, "Folkypoke Village"),
    (0x3c3, 0, "Kompira's Coffee Shop"),
    (0x3c7, 0, "Iyo's Coffee Shop"),
    (0x3cb, 0, "Ghost Toys Castle"),
    (0x3cf, 0, "Izumo's Coffee Shop"),
    (0x3d3, 0, "Festival Temple Castle"),
    (0x3d7, 0, "Festival Village"),
    (0x3df, 0, "Gourmet Submarine Castle"),
    (0x3e3, 0, "Folkypoke Village"),
    (0x3e7, 0, "Awaji Island"),
];

/// The template disables a slot whose maximum health is zero.
fn is_occupied(bytes: &[u8], base: usize) -> bool {
    read_u16(bytes, base + MAX_HEALTH) != 0
}

fn crc_matches(bytes: &[u8], base: usize) -> bool {
    let stored = u32::from_be_bytes(
        bytes[base + CRC_OFFSET..base + CRC_OFFSET + 4]
            .try_into()
            .unwrap(),
    );
    checksum(&bytes[base + CRC_START..base + CRC_END]) == stored
}

/// The fortune-doll flags span bytes `0x11d..=0x122`; the first byte uses bits 2 to 7 and the last bits 0 to 6.
fn fortune_doll_total(bytes: &[u8], base: usize) -> i64 {
    (DOLL_FIRST_BYTE..=DOLL_LAST_BYTE)
        .map(|offset| {
            let mask = match offset {
                DOLL_FIRST_BYTE => 0xfc,
                DOLL_LAST_BYTE => 0x7f,
                _ => 0xff,
            };
            i64::from((bytes[base + offset] & mask).count_ones())
        })
        .sum()
}

fn doll_total_store(base: usize) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset: base + DOLL_TOTAL,
            storage: Storage::U32Be,
            mask: None,
        },
        value: ReadValue::new(move |bytes| Ok(fortune_doll_total(bytes, base))),
    }
}

fn location_store(
    base: usize,
    offset: usize,
    storage: Storage,
    pick: fn(&Location) -> i64,
) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset: base + offset,
            storage,
            mask: None,
        },
        value: ReadValue::new(move |bytes| {
            let id = read_u16(bytes, base + LOCATION);
            LOCATIONS
                .iter()
                .find(|location| location.id == id)
                .map(pick)
                .ok_or_else(|| {
                    validation(
                        "save_location_unknown",
                        "the location has no stored preview and coordinates",
                    )
                })
        }),
    }
}

/// Setting a location also writes its save preview, position, and orientation.
fn location_stores(base: usize) -> Vec<Store> {
    vec![
        location_store(base, 0x304, Storage::U32Be, |location| {
            i64::from(location.preview)
        }),
        location_store(base, 0x30e, Storage::I16Be, |location| {
            i64::from(location.coordinates[0])
        }),
        location_store(base, 0x310, Storage::I16Be, |location| {
            i64::from(location.coordinates[1])
        }),
        location_store(base, 0x312, Storage::I16Be, |location| {
            i64::from(location.coordinates[2])
        }),
        location_store(base, 0x314, Storage::U8, |location| {
            i64::from(location.rotation)
        }),
    ]
}

struct Slot {
    base: usize,
    number: usize,
}

impl Slot {
    fn field(&self, id: &str, label: &str, (offset, storage): (usize, Storage)) -> FieldDefinition {
        let base = self.base;
        let number = self.number;
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            base + offset,
            storage,
        );
        field.behavior.present_when =
            Some(Condition::new(move |bytes| Ok(is_occupied(bytes, base))));
        field
    }

    fn bit_field(&self, id: &str, label: &str, (offset, bit): (usize, u8)) -> FieldDefinition {
        self.field(id, label, (offset, Storage::Bit)).bit(bit)
    }

    fn counter(&self, id: &str, label: &str, offset: usize, max: i64) -> FieldDefinition {
        self.field(id, label, (offset, Storage::U32Be)).max(max)
    }

    fn choice(
        &self,
        id: &str,
        label: &str,
        place: (usize, Storage),
        entries: &[(&str, i64)],
    ) -> FieldDefinition {
        self.field(id, label, place).choices(choices(entries))
    }

    /// The character flags read as set for any non-zero byte, but write only bit 0.
    fn flag_field(&self, id: &str, label: &str, offset: usize) -> FieldDefinition {
        let mut field = self.bit_field(id, label, (offset, 0));
        let absolute = self.base + offset;
        field.behavior.read = Some(ReadValue::new(move |bytes| {
            Ok(i64::from(bytes[absolute] != 0))
        }));
        field
    }

    fn scalars(&self) -> Vec<FieldDefinition> {
        let locations: Vec<(&str, i64)> = LOCATIONS
            .iter()
            .map(|location| (location.name, i64::from(location.id)))
            .collect();
        let mut location = self
            .choice(
                "location",
                "Location",
                (LOCATION, Storage::U16Be),
                &locations,
            )
            .min(0)
            .max(0x23b);
        location.behavior.on_edit = location_stores(self.base);
        let u32_at = |offset| (offset, Storage::U32Be);
        vec![
            self.counter(
                "playtime_seconds",
                "Playtime in seconds (99:59:59 at most)",
                0x368,
                359_999,
            ),
            self.choice(
                "character",
                "Character",
                u32_at(0x16c),
                &[("Goemon", 0), ("Ebisumaru", 1), ("Sasuke", 2), ("Yae", 3)],
            )
            .min(0)
            .max(3),
            location,
            // The game shows the stored lives minus one, 0 to 9.
            self.counter("lives", "Lives (stored value)", 0x17c, 10)
                .min(1),
            self.counter("ryo", "Ryo", 0x178, 9999),
            // Health is stored in half hearts: 0.5 to 20 hearts for the maximum, 0.5 hearts or more for the current value.
            self.field(
                "health",
                "Health (half hearts)",
                (CURRENT_HEALTH, Storage::U16Be),
            )
            .min(1)
            .max(40),
            self.field(
                "max_health",
                "Maximum health (half hearts)",
                (MAX_HEALTH, Storage::U16Be),
            )
            .min(2)
            .max(40),
            self.counter("fortune_doll_pieces", "Fortune Doll pieces", 0x200, 3),
            self.choice(
                "food",
                "Food",
                u32_at(0x180),
                &[
                    ("None", 0),
                    ("Plain Rice Balls", 1),
                    ("Plum Rice Balls", 2),
                    ("Fish Rice Balls", 3),
                ],
            )
            .min(0)
            .max(3),
            self.choice(
                "headwear",
                "Headwear",
                u32_at(0x184),
                &[
                    ("None", 0),
                    ("Sombrero", 1),
                    ("Metal Helmet", 2),
                    ("Gold Helmet", 3),
                ],
            )
            .min(0)
            .max(3),
            self.counter("headwear_quantity", "Headwear quantity", 0x188, 8),
            self.choice(
                "bodywear",
                "Bodywear",
                u32_at(0x18c),
                &[
                    ("None", 0),
                    ("Straw Raincoat", 1),
                    ("Metal Armour", 2),
                    ("Gold Armour", 3),
                ],
            )
            .min(0)
            .max(3),
            self.counter("bodywear_quantity", "Bodywear quantity", 0x190, 8),
        ]
    }
}

impl Slot {
    /// A level field covers the template's three ordered level flags, which read as set once the byte reaches their threshold.
    fn character_fields(&self, index: usize) -> Vec<FieldDefinition> {
        let (id, name, powers) = &CHARACTERS[index];
        let step = index * CHARACTER_STRIDE;
        let mut fields = vec![self.flag_field(
            &format!("{id}.unlocked"),
            &format!("{name} unlocked"),
            CHARACTER_UNLOCKED + step,
        )];
        for (position, (power_id, label)) in powers.iter().enumerate() {
            let field_id = format!("{id}.{power_id}");
            let field_label = format!("{name}: {label}");
            if position == 0 {
                fields.push(
                    self.choice(
                        &field_id,
                        &field_label,
                        (CHARACTER_LEVEL + step, Storage::U8),
                        &[("Level 1", 0), ("Level 2", 1), ("Level 3", 2)],
                    )
                    .min(0)
                    .max(2),
                );
            } else {
                let offset = CHARACTER_FIRST_POWER + step + (position - 1) * CHARACTER_POWER_STEP;
                fields.push(self.flag_field(&field_id, &field_label, offset));
            }
        }
        fields
    }

    fn item_fields(&self) -> Vec<FieldDefinition> {
        let items = MIRACLE_ITEMS.iter().chain(&KEY_ITEMS);
        let mut fields: Vec<_> = items
            .map(|(id, label, offset)| self.bit_field(id, label, (*offset, 0)))
            .collect();
        fields.extend(
            FISH.iter()
                .map(|(id, label, offset, max)| self.counter(id, label, *offset, *max)),
        );
        fields
    }

    fn castle_fields(&self) -> Vec<FieldDefinition> {
        let keys = [
            ("None", 0),
            ("Silver Key", 1),
            ("Gold Key", 2),
            ("Diamond Key", 3),
        ];
        let mut fields = Vec::new();
        for (id, label, map, boss, key) in CASTLES {
            fields.push(self.bit_field(&format!("{id}.map"), &format!("{label}: map"), (map, 0)));
            fields.push(self.bit_field(
                &format!("{id}.boss_revealed"),
                &format!("{label}: boss revealed"),
                (boss, 0),
            ));
            fields.push(
                self.choice(
                    &format!("{id}.key"),
                    &format!("{label}: key"),
                    (key, Storage::U32Be),
                    &keys,
                )
                .min(0)
                .max(3),
            );
        }
        fields
    }

    /// Doll flags carry no unique names, so each is numbered in the template order.
    fn doll_fields(&self) -> Vec<FieldDefinition> {
        let mut fields = vec![
            self.field(
                "fortune_doll_total",
                "Fortune Dolls total",
                (DOLL_TOTAL, Storage::U32Be),
            )
            .editable(false),
        ];
        let silver = SILVER_DOLLS
            .iter()
            .enumerate()
            .map(|(index, flag)| ("silver", "Silver", index, flag));
        let gold = GOLD_DOLLS
            .iter()
            .enumerate()
            .map(|(index, flag)| ("gold", "Gold", index, flag));
        for (kind, title, index, (offset, bit, place)) in silver.chain(gold) {
            let mut field = self.bit_field(
                &format!("{kind}_doll_{}", index + 1),
                &format!("{title} Fortune Doll {}: {place}", index + 1),
                (*offset, *bit),
            );
            field.behavior.on_edit = vec![doll_total_store(self.base)];
            fields.push(field);
        }
        fields
    }

    fn visited_fields(&self) -> Vec<FieldDefinition> {
        VISITED
            .iter()
            .enumerate()
            .map(|(index, (offset, bit, place))| {
                self.bit_field(
                    &format!("visited_{}", index + 1),
                    &format!("Visited: {place}"),
                    (*offset, *bit),
                )
            })
            .collect()
    }

    fn fields(&self) -> Vec<FieldDefinition> {
        let mut fields = self.scalars();
        for index in 0..CHARACTERS.len() {
            fields.extend(self.character_fields(index));
        }
        fields.extend(self.item_fields());
        fields.extend(self.castle_fields());
        fields.extend(self.doll_fields());
        fields.extend(self.visited_fields());
        fields
    }

    /// An occupied slot must carry a valid CRC; an empty slot is skipped, as the template disables it.
    fn crc_check(&self) -> Check {
        let base = self.base;
        Check {
            when: Some(Condition::new(move |bytes| Ok(is_occupied(bytes, base)))),
            assert: Condition::new(move |bytes| Ok(crc_matches(bytes, base))),
            code: "save_checksum_mismatch".into(),
            message: format!(
                "The Mystical Ninja slot {} checksum is invalid.",
                self.number
            ),
            section_id: None,
            warning: None,
        }
    }

    fn health_check(&self) -> Check {
        let base = self.base;
        let scalar = |offset| Scalar {
            offset: base + offset,
            storage: Storage::U16Be,
            mask: None,
        };
        Check {
            when: Some(Condition::new(move |bytes| Ok(is_occupied(bytes, base)))),
            ..capacity_check(
                format!(
                    "Mystical Ninja slot {} health exceeds its maximum.",
                    self.number
                ),
                vec![(scalar(CURRENT_HEALTH), scalar(MAX_HEALTH))],
            )
        }
    }

    fn crc_store(&self) -> Store {
        let base = self.base;
        Store {
            when: Some(Condition::new(move |bytes| Ok(is_occupied(bytes, base)))),
            destination: Scalar {
                offset: base + CRC_OFFSET,
                storage: Storage::U32Be,
                mask: None,
            },
            value: ReadValue::new(move |bytes| {
                Ok(i64::from(checksum(
                    &bytes[base + CRC_START..base + CRC_END],
                )))
            }),
        }
    }
}

fn game(region: &(&str, &str, &str)) -> GameDefinition {
    let (id, name, serial) = region;
    let slots: Vec<Slot> = (0..SLOTS)
        .map(|index| Slot {
            base: index * SLOT_SIZE,
            number: index + 1,
        })
        .collect();
    GameDefinition {
        fields: slots.iter().flat_map(Slot::fields).collect(),
        description: "Edits the location, character roster and powers, items, castles, fortune dolls, and visited places of each occupied slot in a Controller Pak note or a raw note image, and repairs the slot CRC. Empty slots show no fields. The options record and the hidden story flags are unsupported. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
 verifies_checksums: true,
            checks: slots.iter().map(Slot::crc_check).collect(),
            edit_checks: slots.iter().map(Slot::health_check).collect(),
            after_edit: slots.iter().map(Slot::crc_store).collect(),
            controller_pak: Some((*serial).into()),
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        padded_sizes: vec![PADDED_NOTE_SIZE],
        ..GameDefinition::new(
            format!("mystical-ninja-starring-goemon-controller-pak-{id}"),
            format!("Mystical Ninja Starring Goemon (Controller Pak note, {name})"),
            "nintendo-64".into(),
            NOTE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(REGIONS.iter().map(game).collect(), BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, NoteLookup, test_support::pak};

    const RYO: usize = 0x178;
    const SERIAL: &str = "NG5E";
    const OTHER_SERIAL: &str = "OTHR";
    const OTHER_PAGES: [usize; 2] = [5, 8];
    const NOTE_PAGES: [usize; 15] = [9, 30, 6, 31, 7, 32, 10, 33, 11, 34, 12, 35, 13, 36, 14];

    fn crc(note: &[u8], slot: usize) -> [u8; 4] {
        let base = slot * SLOT_SIZE;
        checksum(&note[base + CRC_START..base + CRC_END]).to_be_bytes()
    }

    fn repair(note: &mut [u8], slot: usize) {
        let crc = crc(note, slot);
        let base = slot * SLOT_SIZE;
        note[base + CRC_OFFSET..base + CRC_OFFSET + 4].copy_from_slice(&crc);
    }

    /// Slots 1 and 2 are occupied with a valid CRC; slot 3 is empty with a stale CRC.
    fn note() -> Vec<u8> {
        let mut note: Vec<u8> = (0..NOTE_SIZE).map(|index| (index * 7 + 3) as u8).collect();
        for slot in 0..SLOTS {
            let base = slot * SLOT_SIZE;
            let health = if slot < 2 { 6 } else { 0 };
            note[base + MAX_HEALTH..base + MAX_HEALTH + 2].copy_from_slice(&[0, health]);
            note[base + CURRENT_HEALTH..base + CURRENT_HEALTH + 2].copy_from_slice(&[0, 4]);
            note[base + DOLL_FIRST_BYTE..=base + DOLL_LAST_BYTE].fill(0);
            note[base + DOLL_TOTAL..base + DOLL_TOTAL + 4].fill(0);
            note[base + CHARACTER_UNLOCKED] = 1;
            note[base + RYO..base + RYO + 4].copy_from_slice(&1234u32.to_be_bytes());
            note[base + CHARACTER_LEVEL] = 1;
            note[base + CHARACTER_FIRST_POWER] = 0;
            if slot < 2 {
                repair(&mut note, slot);
            }
        }
        note
    }

    fn pak_with(note: &[u8]) -> Vec<u8> {
        let empty = pak(&[(OTHER_SERIAL, &OTHER_PAGES), (SERIAL, &NOTE_PAGES)]);
        let NoteLookup::Found(pages) = ControllerPakNote::find(&empty, SERIAL) else {
            panic!("the synthetic pak lists the note");
        };
        pages.write(&empty, note).unwrap()
    }

    fn handler() -> SchemaSaveHandler {
        schemas().remove(1)
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("mystical-ninja-starring-goemon-controller-pak-usa".into()),
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value,
        }
    }

    fn apply(bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler
            .apply(&input(bytes.to_vec()), &game, edits, false)?
            .bytes)
    }

    fn fields(bytes: &[u8]) -> Result<Vec<SaveField>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler.parse(&input(bytes.to_vec()), &game)?.fields)
    }

    fn value(bytes: &[u8], field: &str) -> SaveValue {
        fields(bytes)
            .unwrap()
            .into_iter()
            .find(|candidate| candidate.id == field)
            .unwrap_or_else(|| panic!("{field} is missing"))
            .value
    }

    fn error_code(result: Result<Option<Vec<u8>>>) -> String {
        match result {
            Err(RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
            other => panic!("expected a validation code error, got {other:?}"),
        }
    }

    /// The note bytes of a pak, read back through its page chain.
    fn note_of(pak: &[u8]) -> Vec<u8> {
        let NoteLookup::Found(pages) = ControllerPakNote::find(pak, SERIAL) else {
            panic!("the pak lists the note");
        };
        pages.read(pak)
    }

    fn changed_offsets(before: &[u8], after: &[u8]) -> Vec<usize> {
        (0..before.len())
            .filter(|offset| before[*offset] != after[*offset])
            .collect()
    }

    #[test]
    fn slot_crc_matches_an_independently_computed_value() {
        // Computed with a separate bitwise CRC-32/BZIP2 over the slot range with its first eight bytes read as zero.
        let mut slot: Vec<u8> = (0..SLOT_SIZE).map(|index| (index * 7 + 3) as u8).collect();
        slot[MAX_HEALTH..MAX_HEALTH + 2].copy_from_slice(&[0, 6]);
        assert_eq!(checksum(&slot[CRC_START..CRC_END]), 0xccc4_32bb);
    }

    #[test]
    fn three_regional_profiles_use_their_note_serials() {
        let definitions: Vec<_> = schemas()
            .iter()
            .map(|handler| {
                let definition = handler.definitions().remove(0);
                (definition.identity.id, definition.supported_save_sizes)
            })
            .collect();
        let sizes = vec![NOTE_SIZE as u32, PADDED_NOTE_SIZE as u32, 0x8000];
        assert_eq!(
            definitions,
            [
                (
                    "mystical-ninja-starring-goemon-controller-pak-europe".to_owned(),
                    sizes.clone()
                ),
                (
                    "mystical-ninja-starring-goemon-controller-pak-usa".to_owned(),
                    sizes.clone()
                ),
                (
                    "mystical-ninja-starring-goemon-controller-pak-japan".to_owned(),
                    sizes
                ),
            ]
        );
        for (index, serial) in ["NG5P", "NG5E", "NG5J"].into_iter().enumerate() {
            let note = note();
            let mut pak = pak(&[(serial, &NOTE_PAGES)]);
            let NoteLookup::Found(pages) = ControllerPakNote::find(&pak, serial) else {
                panic!("the pak lists the note");
            };
            pak = pages.write(&pak, &note).unwrap();
            let handler = schemas().remove(index);
            let game = handler.definitions().remove(0).identity;
            let input = SaveDetectionInput {
                selected_game: Some(game.id.clone()),
                ..input(pak)
            };
            assert!(handler.parse(&input, &game).is_ok(), "{serial}");
        }
    }

    #[test]
    fn a_fragmented_pak_note_loads_like_a_raw_note() {
        let note = note();
        let pak = pak_with(&note);
        assert_eq!(note_of(&pak), note);
        let from_pak = fields(&pak).unwrap();
        assert_eq!(from_pak, fields(&note).unwrap());
        let ids: Vec<_> = from_pak.iter().map(|field| field.id.as_str()).collect();
        assert!(ids.contains(&"slot_1.location") && ids.contains(&"slot_2.location"));
        assert!(!ids.iter().any(|id| id.starts_with("slot_3.")));
        assert_eq!(value(&pak, "slot_1.max_health"), SaveValue::U32(6));
        // A flag reads as set for any non-zero byte.
        let mut flagged = note.clone();
        flagged[CHARACTER_UNLOCKED] = 2;
        repair(&mut flagged, 0);
        assert_eq!(
            value(&flagged, "slot_1.goemon.unlocked"),
            SaveValue::Bool(true)
        );
    }

    #[test]
    fn an_edit_round_trips_repairs_the_crc_and_leaves_other_pak_bytes() {
        let note = note();
        let pak = pak_with(&note);
        let edits = [
            edit("slot_2.location", SaveValue::Enum("Oedo Town".into())),
            edit("slot_2.lives", SaveValue::U32(7)),
        ];
        let edited = apply(&pak, &edits).unwrap().unwrap();
        assert_eq!(edited.len(), pak.len());
        let mut expected = note.clone();
        let base = SLOT_SIZE;
        expected[base + 0x304..base + 0x308].copy_from_slice(&1u32.to_be_bytes());
        expected[base + LOCATION..base + LOCATION + 2].copy_from_slice(&0x15fu16.to_be_bytes());
        expected[base + 0x30e..base + 0x314].copy_from_slice(&[0xff, 0xec, 0, 0, 0xff, 0x42]);
        expected[base + 0x314] = 1;
        expected[base + 0x17c..base + 0x180].copy_from_slice(&7u32.to_be_bytes());
        repair(&mut expected, 1);
        assert_eq!(note_of(&edited), expected);
        assert_ne!(crc(&note, 1), crc(&expected, 1));
        assert_eq!(
            value(&edited, "slot_2.location"),
            SaveValue::Enum("Oedo Town".into())
        );
        assert_eq!(value(&edited, "slot_2.lives"), SaveValue::U32(7));
        let in_note = |offset: usize| {
            let page = offset / 0x100;
            NOTE_PAGES.contains(&page)
        };
        assert!(changed_offsets(&pak, &edited).into_iter().all(in_note));
        for page in (0..0x80).filter(|page| !NOTE_PAGES.contains(page)) {
            assert_eq!(
                edited[page * 0x100..(page + 1) * 0x100],
                pak[page * 0x100..(page + 1) * 0x100]
            );
        }
        let untouched = |slot: usize| slot * SLOT_SIZE..(slot + 1) * SLOT_SIZE;
        for slot in [0, 2] {
            assert_eq!(note_of(&edited)[untouched(slot)], note[untouched(slot)]);
        }
    }

    #[test]
    fn a_no_edit_write_is_byte_identical() {
        let pak = pak_with(&note());
        assert_eq!(apply(&pak, &[]).unwrap(), None);
        let current = value(&pak, "slot_1.ryo");
        assert_eq!(apply(&pak, &[edit("slot_1.ryo", current)]).unwrap(), None);
    }

    #[test]
    fn an_empty_slot_has_no_fields_and_rejects_edits() {
        let pak = pak_with(&note());
        assert!(apply(&pak, &[edit("slot_3.ryo", SaveValue::U32(5))]).is_err());
        let mut stale = note();
        stale[2 * SLOT_SIZE + 0x300] ^= 1;
        assert!(fields(&stale).is_ok());
    }

    #[test]
    fn a_sixteen_page_note_parses_and_edits_leaving_the_last_page_untouched() {
        let mut padded = note();
        padded.resize(PADDED_NOTE_SIZE, 0);
        for (offset, byte) in padded[NOTE_SIZE..].iter_mut().enumerate() {
            *byte = (offset as u8) ^ 0xa5;
        }
        assert_eq!(value(&padded, "slot_1.ryo"), value(&note(), "slot_1.ryo"));
        let edited = apply(&padded, &[edit("slot_1.ryo", SaveValue::U32(4321))])
            .unwrap()
            .expect("the edit changes the note");
        assert_eq!(edited.len(), PADDED_NOTE_SIZE);
        assert_eq!(edited[NOTE_SIZE..], padded[NOTE_SIZE..]);
        assert_eq!(value(&edited, "slot_1.ryo"), SaveValue::U32(4321));
        let plain = apply(&note(), &[edit("slot_1.ryo", SaveValue::U32(4321))])
            .unwrap()
            .unwrap();
        assert_eq!(edited[..NOTE_SIZE], plain[..]);
    }

    #[test]
    fn wrong_sizes_and_a_corrupted_crc_are_rejected() {
        let note = note();
        for length in [
            NOTE_SIZE - 1,
            NOTE_SIZE + 1,
            PADDED_NOTE_SIZE - 1,
            PADDED_NOTE_SIZE + 1,
            0x8001,
            0,
        ] {
            let mut bytes = vec![0u8; length];
            let copied = length.min(note.len());
            bytes[..copied].copy_from_slice(&note[..copied]);
            assert_eq!(
                error_code(apply(&bytes, &[])),
                "save_wrong_size",
                "{length}"
            );
        }
        for (slot, offset) in [(0, 0x10c), (0, 0x407), (1, 0x200), (1, 0x100)] {
            let mut damaged = note.clone();
            damaged[slot * SLOT_SIZE + offset] ^= 1;
            let code = error_code(apply(&damaged, &[]));
            assert_eq!(
                code, "save_checksum_mismatch",
                "raw slot {slot} +{offset:#x}"
            );
            let damaged_pak = pak_with(&damaged);
            let code = error_code(apply(
                &damaged_pak,
                &[edit("slot_1.ryo", SaveValue::U32(1))],
            ));
            assert_eq!(
                code, "save_checksum_mismatch",
                "pak slot {slot} +{offset:#x}"
            );
        }
    }

    #[test]
    fn a_pak_note_of_the_wrong_length_is_rejected() {
        let short = &NOTE_PAGES[..14];
        let mut pak = pak(&[(SERIAL, short)]);
        let NoteLookup::Found(pages) = ControllerPakNote::find(&pak, SERIAL) else {
            panic!("the pak lists the note");
        };
        pak = pages.write(&pak, &note()[..14 * 0x100]).unwrap();
        assert_eq!(error_code(apply(&pak, &[])), "save_wrong_size");
    }

    #[test]
    fn fortune_dolls_update_the_total_and_character_flags_follow_the_template() {
        let note = note();
        let edits = [
            edit("slot_1.silver_doll_1", SaveValue::Bool(true)),
            edit("slot_1.gold_doll_1", SaveValue::Bool(true)),
            edit(
                "slot_1.goemon.pipe_level",
                SaveValue::Enum("Level 3".into()),
            ),
            edit("slot_1.goemon.chain_pipe", SaveValue::Bool(true)),
            edit("slot_1.goemon.unlocked", SaveValue::Bool(false)),
        ];
        assert_eq!(
            value(&note, "slot_1.goemon.unlocked"),
            SaveValue::Bool(true)
        );
        let edited = apply(&note, &edits).unwrap().unwrap();
        assert_eq!(edited[0x121] & 0x10, 0x10);
        assert_eq!(edited[0x122] & 0x04, 0x04);
        assert_eq!(edited[DOLL_TOTAL..DOLL_TOTAL + 4], 2u32.to_be_bytes());
        assert_eq!(edited[CHARACTER_LEVEL], 2);
        assert_eq!(edited[CHARACTER_FIRST_POWER], 1);
        assert_eq!(edited[CHARACTER_UNLOCKED], 0);
        assert_eq!(
            value(&edited, "slot_1.goemon.unlocked"),
            SaveValue::Bool(false)
        );
        assert_eq!(
            value(&edited, "slot_1.goemon.pipe_level"),
            SaveValue::Enum("Level 3".into())
        );
    }

    #[test]
    fn out_of_range_values_are_rejected() {
        let note = note();
        for (field, value) in [
            ("slot_1.lives", SaveValue::U32(0)),
            ("slot_1.lives", SaveValue::U32(11)),
            ("slot_1.ryo", SaveValue::U32(10_000)),
            ("slot_1.max_health", SaveValue::U32(41)),
            ("slot_1.headwear_quantity", SaveValue::U32(9)),
            ("slot_1.fortune_doll_total", SaveValue::U32(1)),
            ("slot_1.health", SaveValue::U32(7)),
        ] {
            assert!(apply(&note, &[edit(field, value)]).is_err(), "{field}");
        }
    }
}
