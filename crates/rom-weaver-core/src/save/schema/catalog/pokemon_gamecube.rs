//! What Pokémon Colosseum and Pokémon XD share: newest-slot selection, the bag, and party records.
//!
//! Offsets and item IDs follow [PKHeX](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core):
//! `PKM/CK3.cs`, `PKM/XK3.cs`, `Items/Bags`, `Items/ItemStorage3Colo.cs`, `Items/ItemStorage3XD.cs`,
//! and `Resources/text/items/gen3`.

use super::*;
use rules::{Condition, ReadValue, Store};
use std::sync::Arc;

const PARTY_SIZE: usize = 6;
const STATS: [(&str, &str); 6] = [
    ("hp", "HP"),
    ("attack", "Attack"),
    ("defense", "Defense"),
    ("special_attack", "Sp. Atk"),
    ("special_defense", "Sp. Def"),
    ("speed", "Speed"),
];
const MAX_EV: i64 = 255;
const MAX_EV_TOTAL: i64 = 510;
const MAX_MONEY: i64 = 9_999_999;
/// A bag entry is a u16 item ID then a u16 count, both big endian.
const ENTRY_BYTES: usize = 4;
/// Zeroed room past the save for the requested item counts and the planned pouches.
const SCRATCH: usize = 2048;

/// Where one game keeps a party Pokémon's fields, relative to its record.
/// The species is the u16 at offset 0, and 0 marks an empty place.
pub(super) struct Record {
    pub size: usize,
    pub friendship: usize,
    /// Six u16 effort values.
    pub evs: usize,
    /// Six individual values, each `iv` wide.
    pub ivs: usize,
    pub iv: Storage,
}

/// One bag pouch: its field group, its offset in the bag, its entries, and its highest count.
pub(super) struct Pouch {
    pub group: &'static str,
    pub offset: usize,
    pub entries: usize,
    pub max: i64,
}

/// One game's offsets in the logical image, which shows the newest save slot first.
pub(super) struct Title {
    pub money: usize,
    /// ID, label, and offset of each Poké Coupon counter.
    pub coupons: &'static [(&'static str, &'static str, usize)],
    pub party: usize,
    pub record: Record,
    pub bag: usize,
    /// The items, Poké Balls, berries, TMs, and colognes pouches, in that order.
    pub pouches: [Pouch; 5],
    /// Items of the items pouch that only this game has.
    pub extra_item: (u16, &'static str),
    /// Item ID of Joy Scent; Excite Scent and Vivid Scent follow it.
    pub joy_scent: u16,
    /// Start of the scratch room, which is the save's size.
    pub scratch: usize,
}

const ITEMS: &[(u16, &str)] = &[
    (13, "Potion"),
    (14, "Antidote"),
    (15, "Burn Heal"),
    (16, "Ice Heal"),
    (17, "Awakening"),
    (18, "Parlyz Heal"),
    (19, "Full Restore"),
    (20, "Max Potion"),
    (21, "Hyper Potion"),
    (22, "Super Potion"),
    (23, "Full Heal"),
    (24, "Revive"),
    (25, "Max Revive"),
    (26, "Fresh Water"),
    (27, "Soda Pop"),
    (28, "Lemonade"),
    (29, "Moomoo Milk"),
    (30, "EnergyPowder"),
    (31, "Energy Root"),
    (32, "Heal Powder"),
    (33, "Revival Herb"),
    (34, "Ether"),
    (35, "Max Ether"),
    (36, "Elixir"),
    (37, "Max Elixir"),
    (38, "Lava Cookie"),
    (39, "Blue Flute"),
    (40, "Yellow Flute"),
    (41, "Red Flute"),
    (42, "Black Flute"),
    (43, "White Flute"),
    (44, "Berry Juice"),
    (45, "Sacred Ash"),
    (46, "Shoal Salt"),
    (47, "Shoal Shell"),
    (48, "Red Shard"),
    (49, "Blue Shard"),
    (50, "Yellow Shard"),
    (51, "Green Shard"),
    (63, "HP Up"),
    (64, "Protein"),
    (65, "Iron"),
    (66, "Carbos"),
    (67, "Calcium"),
    (68, "Rare Candy"),
    (69, "PP Up"),
    (70, "Zinc"),
    (71, "PP Max"),
    (73, "Guard Spec."),
    (74, "Dire Hit"),
    (75, "X Attack"),
    (76, "X Defend"),
    (77, "X Speed"),
    (78, "X Accuracy"),
    (79, "X Special"),
    (80, "Poké Doll"),
    (81, "Fluffy Tail"),
    (83, "Super Repel"),
    (84, "Max Repel"),
    (85, "Escape Rope"),
    (86, "Repel"),
    (93, "Sun Stone"),
    (94, "Moon Stone"),
    (95, "Fire Stone"),
    (96, "Thunder Stone"),
    (97, "Water Stone"),
    (98, "Leaf Stone"),
    (103, "TinyMushroom"),
    (104, "Big Mushroom"),
    (106, "Pearl"),
    (107, "Big Pearl"),
    (108, "Stardust"),
    (109, "Star Piece"),
    (110, "Nugget"),
    (111, "Heart Scale"),
    (121, "Orange Mail"),
    (122, "Harbor Mail"),
    (123, "Glitter Mail"),
    (124, "Mech Mail"),
    (125, "Wood Mail"),
    (126, "Wave Mail"),
    (127, "Bead Mail"),
    (128, "Shadow Mail"),
    (129, "Tropic Mail"),
    (130, "Dream Mail"),
    (131, "Fab Mail"),
    (132, "Retro Mail"),
    (179, "BrightPowder"),
    (180, "White Herb"),
    (181, "Macho Brace"),
    (182, "Exp. Share"),
    (183, "Quick Claw"),
    (184, "Soothe Bell"),
    (185, "Mental Herb"),
    (186, "Choice Band"),
    (187, "King's Rock"),
    (188, "SilverPowder"),
    (189, "Amulet Coin"),
    (190, "Cleanse Tag"),
    (191, "Soul Dew"),
    (192, "DeepSeaTooth"),
    (193, "DeepSeaScale"),
    (194, "Smoke Ball"),
    (195, "Everstone"),
    (196, "Focus Band"),
    (197, "Lucky Egg"),
    (198, "Scope Lens"),
    (199, "Metal Coat"),
    (200, "Leftovers"),
    (201, "Dragon Scale"),
    (202, "Light Ball"),
    (203, "Soft Sand"),
    (204, "Hard Stone"),
    (205, "Miracle Seed"),
    (206, "BlackGlasses"),
    (207, "Black Belt"),
    (208, "Magnet"),
    (209, "Mystic Water"),
    (210, "Sharp Beak"),
    (211, "Poison Barb"),
    (212, "NeverMeltIce"),
    (213, "Spell Tag"),
    (214, "TwistedSpoon"),
    (215, "Charcoal"),
    (216, "Dragon Fang"),
    (217, "Silk Scarf"),
    (218, "Up-Grade"),
    (219, "Shell Bell"),
    (220, "Sea Incense"),
    (221, "Lax Incense"),
    (222, "Lucky Punch"),
    (223, "Metal Powder"),
    (224, "Thick Club"),
    (225, "Stick"),
    (254, "Red Scarf"),
    (255, "Blue Scarf"),
    (256, "Pink Scarf"),
    (257, "Green Scarf"),
    (258, "Yellow Scarf"),
];

/// Item IDs 1 to 12.
const BALLS: [&str; 12] = [
    "Master Ball",
    "Ultra Ball",
    "Great Ball",
    "Poké Ball",
    "Safari Ball",
    "Net Ball",
    "Dive Ball",
    "Nest Ball",
    "Repeat Ball",
    "Timer Ball",
    "Luxury Ball",
    "Premier Ball",
];

/// Item IDs 133 to 175.
const BERRIES: [&str; 43] = [
    "Cheri", "Chesto", "Pecha", "Rawst", "Aspear", "Leppa", "Oran", "Persim", "Lum", "Sitrus",
    "Figy", "Wiki", "Mago", "Aguav", "Iapapa", "Razz", "Bluk", "Nanab", "Wepear", "Pinap", "Pomeg",
    "Kelpsy", "Qualot", "Hondew", "Grepa", "Tamato", "Cornn", "Magost", "Rabuta", "Nomel",
    "Spelon", "Pamtre", "Watmel", "Durin", "Belue", "Liechi", "Ganlon", "Salac", "Petaya",
    "Apicot", "Lansat", "Starf", "Enigma",
];

/// TM01 to TM50 are item IDs 289 to 338.
const FIRST_TM: u16 = 289;
const TM_COUNT: u16 = 50;

#[derive(Clone)]
struct Item {
    pouch: usize,
    id: u16,
    label: String,
}

fn items(title: &Title) -> Vec<Item> {
    let item = |pouch: usize, id: u16, label: &str| Item {
        pouch,
        id,
        label: label.into(),
    };
    let held = ITEMS.iter().chain([&title.extra_item]);
    let mut list: Vec<Item> = held.map(|&(id, label)| item(0, id, label)).collect();
    list.extend(BALLS.iter().zip(1..).map(|(label, id)| item(1, id, label)));
    list.extend(
        BERRIES
            .iter()
            .zip(133..)
            .map(|(name, id)| item(2, id, &format!("{name} Berry"))),
    );
    list.extend(
        (0..TM_COUNT).map(|index| item(3, FIRST_TM + index, &format!("TM {:02}", index + 1))),
    );
    list.extend(
        ["Joy Scent", "Excite Scent", "Vivid Scent"]
            .iter()
            .zip(title.joy_scent..)
            .map(|(label, id)| item(4, id, label)),
    );
    list
}

/// The item's field ID part. An apostrophe does not split a word.
fn slug(label: &str) -> String {
    id_part(&label.replace('\'', ""))
}

pub(super) fn u16_at(bytes: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([bytes[offset], bytes[offset + 1]])
}

fn entry(bytes: &[u8], offset: usize) -> (u16, u16) {
    (u16_at(bytes, offset), u16_at(bytes, offset + 2))
}

/// The bag, its items, and where a requested count waits in the scratch room.
struct Bag {
    title: &'static Title,
    items: Vec<Item>,
}

impl Bag {
    fn pouch_start(&self, pouch: &Pouch) -> usize {
        self.title.bag + pouch.offset
    }

    fn request(&self, item: usize) -> usize {
        self.title.scratch + item * 2
    }

    fn flag(&self, item: usize) -> usize {
        self.title.scratch + self.items.len() * 2 + item
    }

    fn plan(&self) -> usize {
        self.title.scratch + self.items.len() * 3
    }

    fn has_requests(&self, bytes: &[u8]) -> bool {
        bytes[self.flag(0)..self.flag(self.items.len())].contains(&1)
    }

    fn entries(&self, bytes: &[u8], pouch: &Pouch) -> Vec<(u16, u16)> {
        let start = self.pouch_start(pouch);
        (0..pouch.entries)
            .map(|index| entry(bytes, start + index * ENTRY_BYTES))
            .collect()
    }

    /// The count in the first entry of an item, or 0 without one.
    fn owned(&self, bytes: &[u8], item: &Item) -> i64 {
        let pouch = &self.title.pouches[item.pouch];
        self.entries(bytes, pouch)
            .into_iter()
            .find(|(id, _)| *id == item.id)
            .map_or(0, |(_, count)| i64::from(count))
    }

    /// One pouch after the requested counts apply.
    /// A count of 0 removes every entry of the item and moves the later entries down.
    /// Removals come first, so one edit can swap items in a full pouch.
    fn planned(&self, bytes: &[u8], pouch_index: usize) -> Result<Vec<(u16, u16)>> {
        let pouch = &self.title.pouches[pouch_index];
        let mut list = self.entries(bytes, pouch);
        let changes: Vec<(u16, u16)> = self
            .items
            .iter()
            .enumerate()
            .filter(|(index, item)| item.pouch == pouch_index && bytes[self.flag(*index)] != 0)
            .map(|(index, item)| (item, u16_at(bytes, self.request(index))))
            .filter(|(item, count)| i64::from(*count) != self.owned(bytes, item))
            .map(|(item, count)| (item.id, count))
            .collect();
        list.retain(|(id, _)| !changes.contains(&(*id, 0)));
        list.resize(pouch.entries, (0, 0));
        for &(id, count) in changes.iter().filter(|(_, count)| *count != 0) {
            if let Some(entry) = list.iter().position(|(entry_id, _)| *entry_id == id) {
                list[entry].1 = count;
            } else {
                let free = list.iter().position(|(id, _)| *id == 0).ok_or_else(|| {
                    validation("save_item_pouch_full", "the bag pouch has no free place")
                })?;
                list[free] = (id, count);
            }
        }
        Ok(list)
    }

    /// Plans every pouch in the scratch room, copies the plan into the bag, then clears the room.
    /// The plan MUST be complete before the bag changes.
    fn stores(self: &Arc<Self>) -> Vec<Store> {
        let mut plans = Vec::new();
        let mut copies = Vec::new();
        let mut planned = self.plan();
        for (pouch_index, pouch) in self.title.pouches.iter().enumerate() {
            for index in 0..pouch.entries {
                let bag = Arc::clone(self);
                let when = {
                    let bag = Arc::clone(self);
                    Condition::new(move |bytes| Ok(bag.has_requests(bytes)))
                };
                let source = planned;
                plans.push(Store {
                    when: Some(when.clone()),
                    destination: scalar(source, Storage::U32Be),
                    value: ReadValue::new(move |bytes| {
                        let (id, count) = bag.planned(bytes, pouch_index)?[index];
                        Ok(i64::from(u32::from(id) << 16 | u32::from(count)))
                    }),
                });
                let target = self.pouch_start(pouch) + index * ENTRY_BYTES;
                copies.push(Store {
                    when: Some(when),
                    destination: scalar(target, Storage::U32Be),
                    value: ReadValue::new(move |bytes| scalar(source, Storage::U32Be).read(bytes)),
                });
                planned += ENTRY_BYTES;
            }
        }
        let clears = (self.title.scratch..planned)
            .map(|offset| Store::new(scalar(offset, Storage::U8), |_| Ok(0)));
        plans.into_iter().chain(copies).chain(clears).collect()
    }

    fn fields(self: &Arc<Self>) -> Vec<FieldDefinition> {
        (0..self.items.len())
            .map(|index| {
                let item = &self.items[index];
                let pouch = &self.title.pouches[item.pouch];
                let mut field = catalog_field(
                    &format!("{}.{}", pouch.group, slug(&item.label)),
                    &item.label,
                    self.request(index),
                    Storage::U16Be,
                )
                .description(format!(
                    "Number held in the bag; 0 removes it. This pocket holds {} different items.",
                    pouch.entries
                ))
                .min(0)
                .max(pouch.max);
                let bag = Arc::clone(self);
                field.behavior.read = Some(ReadValue::new(move |bytes| {
                    Ok(bag.owned(bytes, &bag.items[index]))
                }));
                field.behavior.on_edit =
                    vec![Store::new(scalar(self.flag(index), Storage::U8), |_| Ok(1))];
                field
            })
            .collect()
    }
}

fn party_fields(title: &Title) -> Vec<FieldDefinition> {
    let record = &title.record;
    let mut fields = Vec::new();
    for place in 0..PARTY_SIZE {
        let start = title.party + place * record.size;
        let present = Condition::new(move |bytes| Ok(u16_at(bytes, start) != 0));
        let number = place + 1;
        let mut push = |id: &str, label: &str, at: rules::Scalar, max: i64| {
            let mut field = catalog_field(
                &format!("party_{number}.{id}"),
                &format!("Party Pokémon {number} {label}"),
                start + at.offset,
                at.storage,
            )
            .min(0)
            .max(max);
            field.behavior.present_when = Some(present.clone());
            field.behavior.editable_when = Some(present.clone());
            fields.push(field);
        };
        let friendship = scalar(record.friendship, Storage::U16Be);
        push("friendship", "friendship", friendship, 255);
        for (index, (stat, name)) in STATS.iter().enumerate() {
            push(
                &format!("ev_{stat}"),
                &format!("{name} effort value"),
                scalar(record.evs + index * 2, Storage::U16Be),
                MAX_EV,
            );
        }
        let width = if matches!(record.iv, Storage::U8) {
            1
        } else {
            2
        };
        for (index, (stat, name)) in STATS.iter().enumerate() {
            push(
                &format!("iv_{stat}"),
                &format!("{name} individual value"),
                scalar(record.ivs + index * width, record.iv),
                31,
            );
        }
    }
    fields
}

/// Refuses an edit that raises a party Pokémon's effort values past the game's total of 510.
fn effort_stores(title: &Title) -> impl Iterator<Item = Store> {
    let record = &title.record;
    (0..PARTY_SIZE).map(move |place| {
        let evs = title.party + place * record.size + record.evs;
        let total = move |bytes: &[u8]| -> i64 {
            (0..STATS.len())
                .map(|index| i64::from(u16_at(bytes, evs + index * 2)))
                .sum()
        };
        byte_store_from_original(evs, None, move |original, bytes| {
            if total(bytes) > MAX_EV_TOTAL && total(bytes) > total(original) {
                return Err(validation(
                    "save_effort_total",
                    "a Pokémon's effort values cannot total more than 510",
                ));
            }
            Ok(i64::from(bytes[evs]))
        })
    })
}

/// Every editable field of `title`.
pub(super) fn fields(title: &'static Title) -> Vec<FieldDefinition> {
    let money = |id: &str, label: &str, offset: usize| {
        catalog_field(id, label, offset, Storage::U32Be)
            .min(0)
            .max(MAX_MONEY)
    };
    let mut fields = vec![money("trainer.money", "Money", title.money)];
    for &(id, label, offset) in title.coupons {
        fields.push(money(id, label, offset));
    }
    fields.extend(bag(title).fields());
    fields.extend(party_fields(title));
    fields
}

fn bag(title: &'static Title) -> Arc<Bag> {
    Arc::new(Bag {
        title,
        items: items(title),
    })
}

/// The stores that apply an edit of `title`. They MUST run before the checksum repairs.
fn edit_stores(title: &'static Title) -> Vec<Store> {
    let mut stores = bag(title).stores();
    stores.extend(effort_stores(title));
    stores
}

/// The save slots of a game: `count` slots of `length` bytes from `first`, each with a
/// big-endian save counter at offset 4. The codec works on all slots at once.
pub(super) struct Slots {
    pub first: usize,
    pub length: usize,
    pub count: usize,
    pub decode: fn(&mut [u8]),
    pub encode: fn(&mut [u8]),
    /// Whether a decoded slot is intact.
    pub valid: fn(&[u8]) -> bool,
}

/// Sets up the slot codec, the newest-slot view, and the edit stores of `title`.
/// Callers MUST add the checksum repairs afterwards.
pub(super) fn use_newest_slot(game: &mut GameDefinition, title: &'static Title, slots: &Slots) {
    game.runtime.codec = Some(runtime::ByteCodec {
        region: slots.first..title.scratch,
        decode: slots.decode,
        encode: slots.encode,
    });
    game.runtime.logical_size = Some(title.scratch + SCRATCH);
    game.runtime.layout = Some(layout::Layout {
        groups: vec![newest_slot(slots)],
    });
    game.runtime.after_edit = edit_stores(title);
}

/// A group that shows the valid slot with the highest counter at the first slot's place.
/// Edits go to that slot only.
fn newest_slot(slots: &Slots) -> layout::Group {
    let Slots {
        first,
        length,
        count,
        valid,
        ..
    } = *slots;
    let candidates = (0..count)
        .map(|slot| {
            let start = first + slot * length;
            layout::Candidate {
                spans: vec![layout::Span {
                    logical_offset: first,
                    physical_offset: start,
                    length,
                }],
                predicates: vec![Condition::new(move |save| {
                    Ok(valid(&save[start..start + length]))
                })],
                counter: Some(scalar(start + 4, Storage::U32Be)),
                ..Default::default()
            }
        })
        .collect();
    layout::Group {
        id: "save".into(),
        logical_offset: first,
        logical_length: length,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::NewestCounter,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

#[cfg(test)]
pub(super) mod testing {
    use super::*;
    use crate::save::SaveDetectionInput;

    pub fn put(bytes: &mut [u8], offset: usize, width: usize, value: u32) {
        bytes[offset..offset + width].copy_from_slice(&value.to_be_bytes()[4 - width..]);
    }

    pub fn get(bytes: &[u8], offset: usize, width: usize) -> u32 {
        bytes[offset..offset + width]
            .iter()
            .fold(0, |value, &byte| value << 8 | u32::from(byte))
    }

    /// One edit per field the page shows, each with the value the field has now.
    pub fn current_values(handler: &SchemaSaveHandler, bytes: &[u8]) -> Vec<SaveEdit> {
        let identity = handler.definitions()[0].identity.clone();
        let input = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        let document = handler.parse(&input, &identity).expect("parse");
        assert!(document.integrity.issues.is_empty());
        document
            .fields
            .into_iter()
            .filter(|field| field.editable)
            .map(|field| SaveEdit {
                field: field.id,
                value: field.value,
            })
            .collect()
    }

    /// The bag, effort, and recognition rules both games share.
    /// `build` turns plain slot edits into a file, and `plain` is the newest slot's content.
    pub struct Shared<'a> {
        pub schemas: fn() -> Vec<SchemaSaveHandler>,
        pub id: &'a str,
        pub title: &'static Title,
        /// Offset of the newest slot's first byte in the logical image.
        pub start: usize,
        pub plain: &'a [u8],
        pub build: &'a dyn Fn(&[u8]) -> Vec<u8>,
    }

    impl Shared<'_> {
        fn apply(&self, plain: &[u8], edits: &[SaveEdit]) -> Result<Vec<u8>> {
            gamecube_card::testing::apply(self.schemas, self.id, &(self.build)(plain), edits)
        }

        /// Each edit writes exactly its bytes, and the other slots and the checksums stay right.
        pub fn check_fields(&self, cases: &[(&str, usize, usize, u32)]) {
            for &(field, offset, width, value) in cases {
                let output = self
                    .apply(self.plain, &[gamecube_card::testing::edit(field, value)])
                    .unwrap_or_else(|error| panic!("{field}: {error}"));
                let mut expected = self.plain.to_vec();
                put(&mut expected, offset, width, value);
                assert_eq!(output, (self.build)(&expected), "{field}");
            }
        }

        pub fn check_no_op(&self) {
            let bytes = (self.build)(self.plain);
            let handler = gamecube_card::testing::handler(self.schemas, self.id);
            let edits = current_values(&handler, &bytes);
            assert!(edits.len() > 200, "{}", edits.len());
            let output = gamecube_card::testing::apply(self.schemas, self.id, &bytes, &edits);
            assert_eq!(output.expect("no-op"), bytes);
        }

        pub fn check_bag(&self) {
            let title = self.title;
            let bag = title.bag - self.start;
            let edit = gamecube_card::testing::edit;
            let balls = bag + title.pouches[1].offset;
            // Master Ball is item 1 and Premier Ball is item 12.
            let added = self
                .apply(self.plain, &[edit("balls.premier_ball", 7)])
                .expect("add");
            let mut expected = self.plain.to_vec();
            put(&mut expected, balls, 4, 12 << 16 | 7);
            assert_eq!(added, (self.build)(&expected));

            let mut two = self.plain.to_vec();
            put(&mut two, balls, 4, 1 << 16 | 3);
            put(&mut two, balls + 4, 4, 12 << 16 | 7);
            put(&mut two, balls + 8, 4, 1 << 16 | 2);
            let removed = self
                .apply(&two, &[edit("balls.master_ball", 0)])
                .expect("remove");
            let mut expected = two.clone();
            put(&mut expected, balls, 4, 12 << 16 | 7);
            put(&mut expected, balls + 4, 4, 0);
            put(&mut expected, balls + 8, 4, 0);
            assert_eq!(
                removed,
                (self.build)(&expected),
                "remove moves entries down"
            );
            let both = self
                .apply(
                    &two,
                    &[edit("balls.premier_ball", 9), edit("balls.great_ball", 4)],
                )
                .expect("two edits");
            let mut expected = two.clone();
            put(&mut expected, balls + 6, 2, 9);
            put(&mut expected, balls + 12, 4, 3 << 16 | 4);
            assert_eq!(both, (self.build)(&expected));
            let absent = self.apply(&two, &[edit("balls.net_ball", 0)]);
            assert_eq!(absent.expect("absent"), (self.build)(&two));

            let items = bag + title.pouches[0].offset;
            let mut full = self.plain.to_vec();
            for index in 0..title.pouches[0].entries {
                put(&mut full, items + index * 4, 4, 14 << 16 | 1);
            }
            assert_eq!(
                test_error_code(self.apply(&full, &[edit("items.potion", 1)])),
                "save_item_pouch_full"
            );

            // Potion is item 13, and Antidote is item 14.
            let swap = [edit("items.antidote", 0), edit("items.potion", 1)];
            let swapped = self.apply(&full, &swap).expect("swap in a full pouch");
            let mut expected = full.clone();
            expected[items..items + title.pouches[0].entries * 4].fill(0);
            put(&mut expected, items, 4, 13 << 16 | 1);
            assert_eq!(swapped, (self.build)(&expected));

            // The last entry of every other pouch, by hand: item ID and field.
            let ids = [
                ("berries.enigma_berry", title.pouches[2].offset, 175),
                ("tms.tm_50", title.pouches[3].offset, 338),
                (
                    "colognes.vivid_scent",
                    title.pouches[4].offset,
                    title.joy_scent + 2,
                ),
                ("items.yellow_scarf", title.pouches[0].offset, 258),
            ];
            for (field, offset, id) in ids {
                let output = self.apply(self.plain, &[edit(field, 5)]).expect(field);
                let mut expected = self.plain.to_vec();
                put(&mut expected, bag + offset, 4, u32::from(id) << 16 | 5);
                assert_eq!(output, (self.build)(&expected), "{field}");
            }
            let max = u32::try_from(title.pouches[1].max).unwrap();
            assert!(
                self.apply(self.plain, &[edit("balls.master_ball", max)])
                    .is_ok()
            );
            assert!(
                self.apply(self.plain, &[edit("balls.master_ball", max + 1)])
                    .is_err()
            );
        }

        pub fn check_effort_total(&self) {
            let title = self.title;
            let record = &title.record;
            let evs = title.party - self.start + record.evs;
            let edit = gamecube_card::testing::edit;
            let mut plain = self.plain.to_vec();
            for index in 0..4 {
                put(&mut plain, evs + index * 2, 2, 100);
            }
            let raise = [edit("party_1.ev_hp", 210)];
            assert!(self.apply(&plain, &raise).is_ok(), "510 is allowed");
            let over = self.apply(&plain, &[edit("party_1.ev_hp", 211)]);
            assert_eq!(test_error_code(over), "save_effort_total");
            // A save already over the total still accepts other edits.
            for index in 0..6 {
                put(&mut plain, evs + index * 2, 2, 255);
            }
            assert!(self.apply(&plain, &[edit("party_1.friendship", 1)]).is_ok());
            assert!(self.apply(&plain, &[edit("party_1.ev_hp", 0)]).is_ok());
        }

        pub fn check_empty_place(&self) {
            let error = self.apply(
                self.plain,
                &[gamecube_card::testing::edit("party_2.friendship", 1)],
            );
            assert!(error.is_err());
        }

        /// Wrong size, wrong game code, and one repeated byte are all refused.
        pub fn check_refused(&self) {
            let bytes = (self.build)(self.plain);
            let recognized =
                |bytes: &[u8]| gamecube_card::testing::recognized(self.schemas, self.id, bytes);
            assert!(recognized(&bytes));
            let edit = [gamecube_card::testing::edit("trainer.money", 1)];
            let apply =
                |bytes: &[u8]| gamecube_card::testing::apply(self.schemas, self.id, bytes, &edit);
            let mut long = bytes.clone();
            long.push(0);
            let short = bytes[..bytes.len() - 1].to_vec();
            let mut wrong_code = bytes.clone();
            wrong_code[3] = b'K';
            let mut bad = vec![long, short, wrong_code];
            for fill in [0x00, 0xff, 0xa5] {
                let mut blank = bytes.clone();
                blank[0x40..].fill(fill);
                bad.push(blank);
                bad.push(vec![fill; bytes.len()]);
            }
            for bytes in bad {
                assert!(!recognized(&bytes));
                assert!(apply(&bytes).is_err());
            }
        }
    }
}
