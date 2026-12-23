use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

// Record layout, item names, the name codec, checksums, and mod markers come from LordlyCaliber (MIT): https://github.com/rempred/LordlyCaliber/tree/c3a5055763ba54bf2858d54bcc9a1bc397f6aca7/native (engine/save_document.cpp, game/classes/save-format.c).
// The packed bit positions come from rempred/OB64-Decomp (MIT): https://github.com/rempred/OB64-Decomp/tree/4a7b150ac4fea2dc79174f8ffa47779d0cdb35b7

// lfarroco/ogre-battle-64-recomp at 0bf0c90 (no license, facts only) confirms the layout and checksums, and five real Controller Pak saves confirm the note checksum.
// Stats, class, and worn equipment rest on one author, so they are not editable.

const SRAM_SIZE: usize = 0x8000;
const SRAM_SLOTS: [usize; 2] = [0x10, 0x1860];
/// Word swapping needs one layout span per byte, and a candidate holds at most 4096.
const SRAM_GROUP: usize = 0x1000;
const NOTE_SIZE: usize = 0x1900;
const NOTE_RECORD: usize = 0x20;
/// 123 data pages hold at most four 25-page notes.
const NOTES: usize = 4;
const SERIAL: &str = "NOBE";
const RECORD_SIZE: usize = 0x1850;
const SIGNATURE: &[u8; 8] = b"QuestOG3";
const SIGNATURE_OFFSET: usize = 4;
const STAMP: std::ops::Range<usize> = 0xc..0x10;
/// The checksums cover the record from the stamp to its end.
const CHECKSUM_START: usize = 0xc;
/// The 26-byte slot summary, and the leader name inside it.
const SUMMARY: usize = 0x10;
const SUMMARY_NAME: usize = 8;
const SUMMARY_NAME_SIZE: usize = 17;
const BLOB: usize = 0x2a;
const GOTH_BIT: usize = 43130;
const GOTH_BITS: usize = 31;
/// Goth below the game cap fits these low bits, which start on a byte boundary.
const GOTH_LOW_BITS: usize = 25;
const MAX_GOTH: i64 = 9_999_999;
const CHAOS_BIT: usize = 38897;
/// Character 0 is not a roster character; 1 is the leader.
const CHARACTERS: usize = 99;
const CHARACTER_BITS: usize = 301;
const NAME_BYTES: usize = 13;
const NAME_LENGTH: usize = NAME_BYTES - 1;
const NAME_END: u8 = 0xff;
/// A stored name byte is its ASCII code plus this.
const NAME_SHIFT: u8 = 0x10;
const CLASS: (usize, usize) = (104, 8);
const LEVEL: (usize, usize) = (120, 7);
const EXPERIENCE: (usize, usize) = (280, 7);
/// Record bits of the weapon, body, off-hand, and head item ids.
const WORN: [usize; 4] = [227, 236, 245, 254];
const ITEM_BITS: usize = 9;
const ITEM_COUNT_BITS: usize = 7;
const INVENTORY_BIT: usize = 44601;
const INVENTORY: usize = 278;
const ITEM_IDS: usize = 277;
const MAX_ITEM_COUNT: i64 = 99;
/// Where LordlyCaliber mods put their layout markers and modded record signatures.
const MOD_MARKERS: [usize; 6] = [0x14, 0x1884, 0x18c4, 0x7bf8, 0x7cb8, 0x7ff0];
const MOD_PREFIX: &[u8] = b"LC0";
/// A requested count and a requested flag per item, per slot, past the end of the save.
/// `after_edit` applies them to the list and zeroes them again.
const SCRATCH_SIZE: usize = (2 * ITEM_IDS).next_multiple_of(4);
const NAME_CODEC: &str = "ogre-battle-64-name";
// Item names in ID order, by category, from catalog.json (MIT, see LICENSE-LORDLY-CALIBER).
const ITEMS: [(&str, &[&str]); 13] = [
    (
        "Swords",
        &[
            "Short Sword",
            "Baldr Sword",
            "Falchion",
            "Flamberge",
            "Fafnir",
            "Sum Mannus",
            "Notos",
            "Sword of Firedrake",
            "Laevateinn",
            "Glamdring",
            "Stone Sword",
            "Adamant Katana",
            "Ice Blade",
            "Nephrite Sword",
            "Blessed Sword",
            "Penitence",
            "Oracion",
            "Evil Blade",
            "Dainslaif",
            "Noish's Promise",
            "Knoevlfer",
            "Bastard Sword",
            "Sword of Tiamat",
            "Claymore",
            "Balmung",
            "Glaive of Champion",
            "Sigmund",
            "Matsukaze",
            "Iscandelvey",
            "Kagari-bi",
            "Gram",
            "Yomogi-u",
            "Malachite Sword",
            "Yu-giri",
            "Chaladholg",
            "Kusanagi",
            "Durandel",
            "Ogre Blade",
            "Sonic Blade",
            "Rapier",
            "Main Gauche",
            "Sword of Dragon Gem",
            "Estoc",
            "Peridot Sword",
            "Needle of Light",
            "Anbicion",
            "Clau Solace",
        ],
    ),
    (
        "Axes & Hammers",
        &[
            "Francisca",
            "Halt Hammer",
            "Baldr Club",
            "Baldr Axe",
            "Euros",
            "Gramlock",
            "Flame Flail",
            "Axe of Wyrm",
            "Aqua Hammer",
            "Frozen Axe",
            "Celestial Hammer",
            "Evil Axe",
            "Bloody Cleaver",
            "Warhammer",
            "Paua Hammer",
            "Heavy Axe",
            "Mjollnir",
            "Boreas",
            "Prox",
            "Sanscion",
            "Yggdrasil",
            "Urdarbrunn",
            "Rune Axe",
            "Satan's Bullova",
            "Dagda's Hammer",
        ],
    ),
    (
        "Spears & Lances",
        &[
            "Short Spear",
            "Spear",
            "Baldr Spear",
            "Culnrikolnne",
            "Thunder Spear",
            "Zephyros",
            "Volcaetus",
            "Ignis",
            "Earth Javelin",
            "Osric's Spear",
            "Bentisca",
            "Holy Lance",
            "Lance of Longinus",
            "Evil Spear",
            "Brionac",
        ],
    ),
    (
        "Whips & Claws",
        &[
            "Leather Whip",
            "Rupture Rose",
            "Whip of Exorcism",
            "Scourge of Thor",
            "Holy Comet",
            "Blood Whip",
            "Iron Claw",
            "Baldr Claw",
            "Touelno",
            "Lfal",
            "Berserk",
            "Cyanic Claw",
            "Vajra",
            "Black Cat",
        ],
    ),
    (
        "Bows",
        &[
            "Short Bow",
            "Great Bow",
            "Baldr Bow",
            "Composite Bow",
            "Bow of Thunderbolt",
            "Conflagrant Bow",
            "Bow of Sandstorm",
            "Bow of Tundra",
            "Crescente",
            "Ytival",
            "Ji'ylga's Bow",
        ],
    ),
    (
        "Maces & Staves",
        &[
            "Light Mace",
            "Baldr Mace",
            "Celestial Mace",
            "Gambantein",
            "Scipplay Staff",
            "Arc Wand",
            "Hraesvelg",
            "Totila",
            "Jormungand",
            "Phorusgir",
            "Airgetlam",
            "Kerykeion",
            "Hemlock",
            "Scepter",
        ],
    ),
    (
        "Dolls & Fans",
        &[
            "Marionette",
            "Fool",
            "Heaven's Doll",
            "Lia Fail",
            "Doll of Curse",
            "Gallant Doll",
            "Battle Fan",
            "Caldia",
        ],
    ),
    (
        "Shields",
        &[
            "Round Shield",
            "Buckler",
            "Electric Shield",
            "Flame Shield",
            "Terra Shield",
            "Ice Shield",
            "Starry Sky",
            "Kite Shield",
            "Tower Shield",
            "Large Shield",
            "Baldr Shield",
            "Dragon Shield",
            "Shield of Nue",
            "Shield of Inferno",
            "Crystal Guard",
            "Saint's Shield",
            "Ogre Shield",
            "Hallowed Shield",
        ],
    ),
    (
        "Body Armor",
        &[
            "Half Armor",
            "Cloth Armor",
            "Leather Armor",
            "Hard Leather",
            "Ninja's Garb",
            "Scale Armor",
            "Chain Mail",
            "Thunder Chain",
            "Flame Leather",
            "Terra Armor",
            "Ice Chain",
            "Saint's Garb",
            "Idaten's Mail",
            "Breast Leather",
            "Breastplate",
            "Plate Mail",
            "Baldr Mail",
            "Titania Mail",
            "Peregrine Mail",
            "Phoenix Mail",
            "Nathalork Mail",
            "Hwail Mail",
            "Angelic Armor",
            "Bloodstained Armor",
            "Plate Armor",
            "Baldr Armor",
            "Heavy Armor",
            "Dragon Armor",
            "Wind Armor",
            "Breidablick",
            "Rune Plate",
            "Ogre Armor",
            "Armor of Death",
            "Southern Cross",
            "Jeulnelune",
            "Diadora's Song",
            "Elem Plate",
        ],
    ),
    (
        "Robes & Clothing",
        &[
            "Torn Cloth",
            "Robe",
            "Cleric's Vestment",
            "Magician's Robe",
            "Robe of the Wise",
            "Vestment of Wind",
            "Vestment of Flame",
            "Phoenix Robe",
            "Vestment of Earth",
            "Vestment of Water",
            "Cloak of Oath",
            "Purified Robe",
            "Bloodstained Robe",
            "Robe of Abyss",
            "Robe of Devus",
            "Old Clothing",
            "Plain Clothing",
            "Witch's Dress",
            "Fur Coat",
            "Pure-White Dress",
            "Feather Suit",
            "Heat-Tex",
            "Forest Tunic",
            "Misty Coat",
            "Stardust",
            "Spell Robe",
            "Tiny Clothing",
            "Count's Garment",
            "Quilted Cloth",
            "Royal Garb",
        ],
    ),
    (
        "Helms & Headgear",
        &[
            "Iron Helm",
            "Bone Helm",
            "Armet",
            "Baldr Helm",
            "Dragon Helm",
            "Helm of Thunderclap",
            "Freude Helm",
            "Ogre Helm",
            "Helm of the Fearless",
            "Cross Helm",
            "Jelton Helm",
            "Leather Hat",
            "Bandanna",
            "Hachigane",
            "Jin-gasa",
            "Plumed Headband",
            "Pointy Hat",
            "Hannya Mask",
            "Burning Band",
            "Ice Bandanna",
            "Celestial Veil",
            "Red Branch",
            "Decoy Cap",
        ],
    ),
    (
        "Spellbooks",
        &[
            "Spellbook",
            "Book of Wind",
            "Book of Flame",
            "Book of Earth",
            "Book of Water",
            "Book of Bane",
            "Tempest",
            "Annihilation",
            "Meteor Strike",
            "White Mute",
        ],
    ),
    (
        "Accessories",
        &[
            "Amulet",
            "Ring of Eloquence",
            "Firecrest",
            "Bell of Thunder",
            "Fang of Firedrake",
            "Naga Ring",
            "Snow Orb",
            "Rosary",
            "Elder's Sign",
            "Feather of Archangel",
            "Ring of Branding",
            "Angel's Brooch",
            "Rai's Tear",
            "Runic Cape",
            "Glass Pumpkin",
            "Dream Tiara",
            "Royal Crown",
            "Bloody Emblem",
            "Ring of the Dead",
            "Valiant Mantle",
            "Fur-lined Mantle",
            "Majestic Mantle",
            "Blue Sash",
            "Tunic",
            "Guard Tunic",
        ],
    ),
];

#[derive(Clone, Copy)]
enum Names {
    Align,
    Restore,
}

/// Rotates each character name to or from a byte boundary for the text codec, moving aside unnamed bits of the previous character.
/// `flip` is 3 for word-swapped bytes.
fn rotate_names(bytes: &mut [u8], record: usize, flip: usize, direction: Names) {
    for character in 1..=CHARACTERS {
        let shift = character * CHARACTER_BITS % 8;
        if shift == 0 {
            continue;
        }
        let start = record + BLOB + character * CHARACTER_BITS / 8;
        let length = shift + NAME_BYTES * 8;
        let size = length.div_ceil(8);
        let mut window = [0; 16];
        for (index, byte) in window.iter_mut().take(size).enumerate() {
            *byte = bytes[(start + index) ^ flip];
        }
        let value = u128::from_be_bytes(window);
        let rest = value & (u128::MAX >> length);
        let span = value >> (128 - length);
        let left = match direction {
            Names::Align => shift,
            Names::Restore => length - shift,
        };
        let rotated = ((span << left) | (span >> (length - left))) & (u128::MAX >> (128 - length));
        let window = ((rotated << (128 - length)) | rest).to_be_bytes();
        for (index, byte) in window.iter().take(size).enumerate() {
            bytes[(start + index) ^ flip] = *byte;
        }
    }
}

fn is_word_swapped(bytes: &[u8]) -> bool {
    SIGNATURE
        .iter()
        .enumerate()
        .all(|(index, expected)| bytes.get((SIGNATURE_OFFSET + index) ^ 3) == Some(expected))
}

fn rotate_sram(bytes: &mut [u8], direction: Names) {
    let flip = if is_word_swapped(bytes) { 3 } else { 0 };
    for record in SRAM_SLOTS {
        rotate_names(bytes, record, flip, direction);
    }
}

fn rotate_notes(bytes: &mut [u8], direction: Names) {
    for note in 0..NOTES {
        rotate_names(bytes, note * NOTE_SIZE + NOTE_RECORD, 0, direction);
    }
}

fn read_bits(bytes: &[u8], bit: usize, width: usize) -> u32 {
    (bit..bit + width).fold(0, |value, bit| {
        (value << 1) | u32::from((bytes[bit / 8] >> (7 - bit % 8)) & 1)
    })
}

#[derive(Clone, Copy)]
struct Slot {
    number: usize,
    record: usize,
    seed: u16,
    /// The start of this slot's part of the logical image past the save.
    scratch: usize,
    /// The copy of the slot summary at the start of a Controller Pak note.
    note_summary: Option<usize>,
}

impl Slot {
    /// The absolute bit of a position in the packed blob.
    fn bit(&self, blob_bit: usize) -> usize {
        (self.record + BLOB) * 8 + blob_bit
    }

    fn read(&self, bytes: &[u8], blob_bit: usize, width: usize) -> u32 {
        read_bits(bytes, self.bit(blob_bit), width)
    }

    fn class(&self, bytes: &[u8], character: usize) -> u32 {
        self.read(bytes, character * CHARACTER_BITS + CLASS.0, CLASS.1)
    }

    /// The name offset after `rotate_names` aligned it.
    fn name_offset(&self, character: usize) -> usize {
        self.record + BLOB + character * CHARACTER_BITS / 8
    }

    fn name<'a>(&self, bytes: &'a [u8], character: usize) -> &'a [u8] {
        let offset = self.name_offset(character);
        &bytes[offset..offset + NAME_BYTES]
    }

    fn item(&self, bytes: &[u8], entry: usize) -> usize {
        self.read(bytes, INVENTORY_BIT + entry * 16, ITEM_BITS) as usize
    }

    fn item_count(&self, bytes: &[u8], entry: usize) -> u32 {
        self.read(
            bytes,
            INVENTORY_BIT + entry * 16 + ITEM_BITS,
            ITEM_COUNT_BITS,
        )
    }

    /// The count in the first entry of `item`, or 0 without one.
    fn owned(&self, bytes: &[u8], item: usize) -> u32 {
        (0..INVENTORY)
            .find(|entry| self.item(bytes, *entry) == item)
            .map_or(0, |entry| self.item_count(bytes, entry))
    }

    fn requested(&self, bytes: &[u8], item: usize) -> Option<u32> {
        let flag = bytes[self.scratch + ITEM_IDS + item - 1];
        (flag != 0).then(|| u32::from(bytes[self.scratch + item - 1]))
    }

    /// How many characters wear `item`; the owned count includes those copies.
    fn worn(&self, bytes: &[u8], item: usize) -> u32 {
        (1..=CHARACTERS)
            .filter(|character| self.class(bytes, *character) != 0)
            .flat_map(|character| WORN.map(|bit| character * CHARACTER_BITS + bit))
            .filter(|bit| self.read(bytes, *bit, ITEM_BITS) as usize == item)
            .count() as u32
    }

    fn is_used(&self, bytes: &[u8]) -> bool {
        bytes[self.record..][STAMP] != [0; 4]
    }

    /// The byte sum and set bit count of the payload as stored, each plus the seed.
    fn checksums(&self, bytes: &[u8]) -> [u16; 2] {
        let mut record = bytes[self.record..self.record + RECORD_SIZE].to_vec();
        rotate_names(&mut record, 0, 0, Names::Restore);
        let payload = &record[CHECKSUM_START..];
        let sum = payload
            .iter()
            .fold(self.seed, |sum, byte| sum.wrapping_add(u16::from(*byte)));
        let ones = payload.iter().fold(self.seed, |count, byte| {
            count.wrapping_add(byte.count_ones() as u16)
        });
        [sum, ones]
    }

    fn is_valid(&self, bytes: &[u8]) -> bool {
        let record = &bytes[self.record..];
        let stored = [0, 2].map(|at| u16::from_be_bytes([record[at], record[at + 1]]));
        record[SIGNATURE_OFFSET..].starts_with(SIGNATURE)
            && self.is_used(bytes)
            && stored == self.checksums(bytes)
    }

    fn check_names(&self, original: &[u8], bytes: &[u8]) -> Result<()> {
        let is_emptied = |character: usize| {
            let name = self.name(bytes, character);
            name != self.name(original, character) && name[0] == NAME_END
        };
        if (1..=CHARACTERS).any(is_emptied) {
            return Err(validation(
                "save_name_empty",
                "a character name needs at least one character",
            ));
        }
        Ok(())
    }

    /// Refuses to lower an item's total below the number of characters wearing it.
    fn check_worn(&self, bytes: &[u8], item: usize, lowered_by: u32) -> Result<()> {
        let total: u32 = (0..INVENTORY)
            .filter(|entry| self.item(bytes, *entry) == item)
            .map(|entry| self.item_count(bytes, entry))
            .sum();
        if total - lowered_by < self.worn(bytes, item) {
            return Err(validation(
                "save_item_worn",
                "the count cannot be lower than the number of characters wearing the item",
            ));
        }
        Ok(())
    }

    /// The list after the requested counts apply. An item keeps its entry, even at count 0, and new
    /// items take the free entries in item order.
    fn planned_list(&self, bytes: &[u8]) -> Result<Vec<(usize, u32)>> {
        let mut list: Vec<(usize, u32)> = (0..INVENTORY)
            .map(|entry| (self.item(bytes, entry), self.item_count(bytes, entry)))
            .collect();
        for item in 1..=ITEM_IDS {
            let Some(requested) = self.requested(bytes, item) else {
                continue;
            };
            if let Some(entry) = list.iter().position(|(listed, _)| *listed == item) {
                let count = list[entry].1;
                if requested < count {
                    self.check_worn(bytes, item, count - requested)?;
                }
                list[entry].1 = requested;
            } else if requested > 0 {
                let free = list.iter_mut().find(|(listed, _)| *listed == 0);
                *free.ok_or_else(|| {
                    validation(
                        "save_inventory_full",
                        "the item list is full, so a new item cannot be added",
                    )
                })? = (item, requested);
            }
        }
        Ok(list)
    }

    /// Writes each list entry from the requested counts, then zeroes the requests.
    fn inventory_stores(self) -> impl Iterator<Item = Store> {
        let entries = (0..INVENTORY).map(move |entry| {
            let bit = self.bit(INVENTORY_BIT + entry * 16);
            let destination = Scalar {
                offset: bit / 8,
                storage: Storage::U24Be,
                mask: Some(0xffff << (8 - bit % 8)),
            };
            Store::new(destination, move |bytes| {
                let flags = self.scratch + ITEM_IDS..self.scratch + 2 * ITEM_IDS;
                let (item, count) = if bytes[flags].iter().any(|flag| *flag != 0) {
                    self.planned_list(bytes)?[entry]
                } else {
                    (self.item(bytes, entry), self.item_count(bytes, entry))
                };
                Ok((item as i64) << ITEM_COUNT_BITS | i64::from(count))
            })
        });
        let clear = (self.scratch..self.scratch + SCRATCH_SIZE)
            .step_by(4)
            .map(|offset| {
                let destination = Scalar {
                    offset,
                    storage: Storage::U32Be,
                    mask: None,
                };
                Store::new(destination, |_| Ok(0))
            });
        entries.chain(clear)
    }

    /// Repairs the checksum half at `half` of an edited record, after refusing invalid edits.
    fn checksum_store(self, half: usize) -> Store {
        Store {
            when: None,
            destination: Scalar {
                offset: self.record + half * 2,
                storage: Storage::U16Be,
                mask: None,
            },
            value: ReadValue::with_original(move |original, bytes| {
                let range = self.record..self.record + RECORD_SIZE;
                if bytes[range.clone()] == original[range] {
                    let stored = &original[self.record + half * 2..];
                    return Ok(i64::from(u16::from_be_bytes([stored[0], stored[1]])));
                }
                self.check_names(original, bytes)?;
                Ok(i64::from(self.checksums(bytes)[half]))
            }),
        }
    }

    /// Copies a changed leader name into every slot summary.
    fn summary_stores(self) -> impl Iterator<Item = Store> {
        std::iter::once(self.record + SUMMARY)
            .chain(self.note_summary)
            .flat_map(move |summary| {
                (0..SUMMARY_NAME_SIZE).map(move |index| {
                    let offset = summary + SUMMARY_NAME + index;
                    byte_store_from_original(offset, None, move |original, bytes| {
                        let name = self.name(bytes, 1);
                        if name == self.name(original, 1) {
                            return Ok(i64::from(original[offset]));
                        }
                        let letter = name
                            .iter()
                            .take_while(|byte| **byte != NAME_END)
                            .nth(index)
                            .map_or(0, |byte| byte.wrapping_sub(NAME_SHIFT));
                        Ok(i64::from(letter))
                    })
                })
            })
    }

    fn field_id(&self, group: &str, name: &str) -> String {
        format!("slot_{}.{group}.{name}", self.number)
    }

    fn label(&self, name: &str) -> String {
        format!("Slot {}: {name}", self.number)
    }

    /// An unsigned field of `width` bits at `blob_bit`, shown while `present` holds in a valid slot.
    fn bit_field(
        self,
        (id, label): (String, String),
        (blob_bit, width): (usize, usize),
        present: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
    ) -> FieldDefinition {
        let bit = self.bit(blob_bit);
        let shift = bit % 8;
        let size = (shift + width).div_ceil(8);
        let storage = match size {
            1 => Storage::U8,
            2 => Storage::U16Be,
            3 => Storage::U24Be,
            _ => Storage::U32Be,
        };
        let mask = ((1u32 << width) - 1) << (size * 8 - shift - width);
        let mut field = catalog_field(&id, &label, bit / 8, storage)
            .mask(mask)
            .min(0)
            .max((1 << width) - 1);
        field.behavior.present_when = Some(self.when_valid(present));
        field
    }

    /// Holds when `present` does and the slot passes its checks. `present` runs first as it is cheaper.
    fn when_valid(self, present: impl Fn(&[u8]) -> bool + Send + Sync + 'static) -> Condition {
        Condition::new(move |bytes| Ok(present(bytes) && self.is_valid(bytes)))
    }

    fn army_fields(self) -> [FieldDefinition; 2] {
        let mut goth = self
            .bit_field(
                (self.field_id("army", "goth"), self.label("Goth")),
                (GOTH_BIT + GOTH_BITS - GOTH_LOW_BITS, GOTH_LOW_BITS),
                |_| true,
            )
            .max(MAX_GOTH);
        // The stored number is wider than the field, so an edit clears the bits above it.
        goth.behavior.on_edit = vec![Store::new(
            Scalar {
                offset: self.bit(GOTH_BIT) / 8,
                storage: Storage::U8,
                mask: Some((1 << (GOTH_BITS - GOTH_LOW_BITS)) - 1),
            },
            |_| Ok(0),
        )];
        goth.behavior.read = Some(ReadValue::new(move |bytes| {
            Ok(i64::from(self.read(bytes, GOTH_BIT, GOTH_BITS)))
        }));
        let chaos = self
            .bit_field(
                (
                    self.field_id("army", "chaos_frame"),
                    self.label("Chaos Frame"),
                ),
                (CHAOS_BIT, 7),
                |_| true,
            )
            .max(100);
        [goth, chaos]
    }

    fn character_fields(self, character: usize) -> [FieldDefinition; 3] {
        let group = format!("character_{character:02}");
        let title = if character == 1 {
            "Leader".to_string()
        } else {
            format!("Character {character}")
        };
        let present = move |bytes: &[u8]| self.class(bytes, character) != 0;
        let number = |key: &str, name: &str, (bit, width): (usize, usize)| {
            self.bit_field(
                (
                    self.field_id(&group, key),
                    self.label(&format!("{title} {name}")),
                ),
                (character * CHARACTER_BITS + bit, width),
                present,
            )
        };
        let mut name = name_text(
            catalog_field(
                &self.field_id(&group, "name"),
                &self.label(&format!("{title} name")),
                self.name_offset(character),
                Storage::Ascii,
            ),
            NAME_BYTES as u8,
            NAME_LENGTH as u8,
            NAME_CODEC,
        );
        name.behavior.present_when = Some(self.when_valid(present));
        [
            name,
            number("level", "level", LEVEL).min(1).max(99),
            number("experience", "experience", EXPERIENCE).max(99),
        ]
    }

    /// The owned count of one item. Writing it only records a request in the scratch bytes.
    fn item_field(self, category: &str, item: usize, name: &str) -> FieldDefinition {
        let offset = self.scratch + item - 1;
        let mut field = catalog_field(
            &self.field_id(&id_part(category), &id_part(name)),
            &self.label(name),
            offset,
            Storage::U8,
        )
        .min(0)
        .max(MAX_ITEM_COUNT);
        field.behavior.present_when = Some(self.when_valid(|_| true));
        field.behavior.read = Some(ReadValue::new(move |bytes| {
            Ok(i64::from(self.owned(bytes, item)))
        }));
        field.behavior.on_edit = vec![Store::new(
            Scalar {
                offset: offset + ITEM_IDS,
                storage: Storage::U8,
                mask: None,
            },
            |_| Ok(1),
        )];
        field
    }

    fn item_fields(self) -> impl Iterator<Item = FieldDefinition> {
        ITEMS
            .iter()
            .flat_map(|(category, names)| names.iter().map(move |name| (*category, *name)))
            .zip(1..)
            .map(move |((category, name), item)| self.item_field(category, item, name))
    }

    fn fields(self) -> Vec<FieldDefinition> {
        self.army_fields()
            .into_iter()
            .chain((1..=CHARACTERS).flat_map(|character| self.character_fields(character)))
            .chain(self.item_fields())
            .collect()
    }
}

fn is_modded(bytes: &[u8]) -> bool {
    MOD_MARKERS
        .into_iter()
        .any(|offset| bytes[offset..].starts_with(MOD_PREFIX))
}

fn slot_checks(slots: Vec<Slot>) -> [Check; 2] {
    let used = slots.clone();
    [
        Check::new(
            "save_slots_empty",
            "The Ogre Battle 64 save has no used slot.",
            move |bytes| used.iter().any(|slot| slot.is_used(bytes)),
        ),
        Check::new(
            "save_checksum_mismatch",
            "No Ogre Battle 64 slot has a valid signature and checksum.",
            move |bytes| slots.iter().any(|slot| slot.is_valid(bytes)),
        ),
    ]
}

fn runtime_for(slots: &[Slot]) -> runtime::Runtime {
    let after_edit = slots
        .iter()
        .flat_map(|&slot| {
            slot.summary_stores()
                .chain(slot.inventory_stores())
                .chain([slot.checksum_store(0), slot.checksum_store(1)])
        })
        .collect();
    runtime::Runtime {
        verifies_checksums: true,
        checks: slot_checks(slots.to_vec()).to_vec(),
        after_edit,
        ..Default::default()
    }
}

fn sram_candidate(start: usize, flip: usize) -> layout::Candidate {
    layout::Candidate {
        spans: (start..start + SRAM_GROUP)
            .map(|offset| layout::Span {
                logical_offset: offset,
                physical_offset: offset ^ flip,
                length: 1,
            })
            .collect(),
        predicates: vec![Condition::new(move |bytes| {
            Ok(is_word_swapped(bytes) == (flip != 0))
        })],
        ..Default::default()
    }
}

/// Maps the whole save from native or word-swapped order.
fn sram_layout() -> layout::Layout {
    let groups = (0..SRAM_SIZE)
        .step_by(SRAM_GROUP)
        .map(|start| layout::Group {
            id: format!("sram_{}", start / SRAM_GROUP),
            logical_offset: start,
            logical_length: SRAM_GROUP,
            copies: layout::Copies::Fixed {
                candidates: vec![sram_candidate(start, 3), sram_candidate(start, 0)],
            },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        })
        .collect();
    layout::Layout { groups }
}

/// The joined notes as stored; `logical_size` adds zeroed room for the scratch bytes past them.
fn pak_layout() -> layout::Layout {
    let notes = layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: 0,
            physical_offset: 0,
            length: NOTES * NOTE_SIZE,
        }],
        ..Default::default()
    };
    layout::Layout {
        groups: vec![layout::Group {
            id: "notes".into(),
            logical_offset: 0,
            logical_length: NOTES * NOTE_SIZE,
            copies: layout::Copies::Fixed {
                candidates: vec![notes],
            },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    }
}

fn sram_game() -> GameDefinition {
    let slots: Vec<Slot> = SRAM_SLOTS
        .into_iter()
        .enumerate()
        .map(|(index, record)| Slot {
            number: index + 1,
            record,
            seed: record as u16,
            scratch: SRAM_SIZE + index * SCRATCH_SIZE,
            note_summary: None,
        })
        .collect();
    let mut runtime = runtime_for(&slots);
    runtime.checks.insert(
        0,
        Check::new(
            "save_unsupported_mod",
            "Saves from expanded LordlyCaliber mods of Ogre Battle 64 are not supported.",
            |bytes| !is_modded(bytes),
        ),
    );
    runtime.codec = Some(runtime::ByteCodec {
        region: 0..SRAM_SIZE,
        decode: |bytes| rotate_sram(bytes, Names::Align),
        encode: |bytes| rotate_sram(bytes, Names::Restore),
    });
    runtime.layout = Some(sram_layout());
    runtime.logical_size = Some(SRAM_SIZE + SRAM_SLOTS.len() * SCRATCH_SIZE);
    runtime.save_format = Some("n64_sram_32k".into());
    runtime.save_format_name = Some("Nintendo 64 SRAM 32 KiB".into());
    GameDefinition {
        fields: slots.iter().flat_map(|slot| slot.fields()).collect(),
        signatures: vec![SignatureDefinition {
            offset: SIGNATURE_OFFSET,
            bytes: SIGNATURE.to_vec(),
        }],
        description: "Edits goth, Chaos Frame, character names, levels, experience, and item counts in both slots of USA battery SRAM, in native or word-swapped order. Changing a level does not recompute stats. The suspend record is not edited. Requires a game-made template.".into(),
        runtime,
        ..GameDefinition::new(
            "ogre-battle-64-person-of-lordly-caliber".into(),
            "Ogre Battle 64: Person of Lordly Caliber".into(),
            "nintendo-64".into(),
            SRAM_SIZE,
        )
    }
}

fn pak_game() -> GameDefinition {
    let slots: Vec<Slot> = (0..NOTES)
        .map(|index| Slot {
            number: index + 1,
            record: index * NOTE_SIZE + NOTE_RECORD,
            seed: 0,
            scratch: NOTES * NOTE_SIZE + index * SCRATCH_SIZE,
            note_summary: Some(index * NOTE_SIZE),
        })
        .collect();
    let mut runtime = runtime_for(&slots);
    runtime.codec = Some(runtime::ByteCodec {
        region: 0..NOTES * NOTE_SIZE,
        decode: |bytes| rotate_notes(bytes, Names::Align),
        encode: |bytes| rotate_notes(bytes, Names::Restore),
    });
    runtime.layout = Some(pak_layout());
    runtime.logical_size = Some(NOTES * NOTE_SIZE + NOTES * SCRATCH_SIZE);
    runtime.controller_pak = Some(SERIAL.into());
    runtime.controller_pak_slots = Some(runtime::PakSlots {
        note_size: NOTE_SIZE,
        skip_other_sizes: false,
    });
    runtime.save_format = Some("n64_controller_pak_32k".into());
    GameDefinition {
        fields: slots.iter().flat_map(|slot| slot.fields()).collect(),
        description: "Edits goth, Chaos Frame, character names, levels, experience, and item counts of each USA save note in a Controller Pak. Slots are the notes of the game in note table order. Changing a level does not recompute stats. Requires a game-made template.".into(),
        runtime,
        ..GameDefinition::new(
            "ogre-battle-64-person-of-lordly-caliber-controller-pak".into(),
            "Ogre Battle 64: Person of Lordly Caliber (Controller Pak)".into(),
            "nintendo-64".into(),
            NOTES * NOTE_SIZE,
        )
    }
}

// Real saves hold letters, space, and apostrophe; the font for digits and punctuation is unconfirmed.
fn name_codec() -> TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH, 0, false, "character name"),
        &glyph_runs(&[
            (0x30, " "),
            (0x37, "'"),
            (0x51, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (0x71, "abcdefghijklmnopqrstuvwxyz"),
        ]),
    );
    codec.terminators = vec![u32::from(NAME_END)];
    codec.write_terminator = Some(u32::from(NAME_END));
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![sram_game(), pak_game()],
        BTreeMap::from([(NAME_CODEC.to_string(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};

    const SRAM: usize = 0;
    const PAK: usize = 1;

    /// Writes `value` at a bit of the packed blob of the record at `record`, MSB first.
    fn put(bytes: &mut [u8], record: usize, bit: usize, (width, value): (usize, u32)) {
        for index in 0..width {
            let at = (record + 0x2a) * 8 + bit + index;
            let mask = 0x80 >> (at % 8);
            bytes[at / 8] &= !mask;
            if value >> (width - 1 - index) & 1 != 0 {
                bytes[at / 8] |= mask;
            }
        }
    }

    fn get(bytes: &[u8], record: usize, bit: usize, width: usize) -> u32 {
        (0..width).fold(0, |value, index| {
            let at = (record + 0x2a) * 8 + bit + index;
            value << 1 | u32::from(bytes[at / 8] >> (7 - at % 8) & 1)
        })
    }

    fn put_name(bytes: &mut [u8], record: usize, character: usize, name: &str) {
        let codes = name.bytes().map(|byte| byte + 0x10).chain([0xff]);
        let codes: Vec<u8> = codes.chain([0; 13]).take(13).collect();
        for (index, code) in codes.into_iter().enumerate() {
            put(bytes, record, character * 301 + index * 8, (8, code.into()));
        }
    }

    fn seal(bytes: &mut [u8], record: usize, seed: u16) {
        let payload = &bytes[record + 0xc..record + 0x1850];
        let sum = payload
            .iter()
            .fold(seed, |sum, byte| sum.wrapping_add((*byte).into()));
        let ones = payload.iter().fold(seed, |count, byte| {
            count.wrapping_add(byte.count_ones() as u16)
        });
        bytes[record..record + 2].copy_from_slice(&sum.to_be_bytes());
        bytes[record + 2..record + 4].copy_from_slice(&ones.to_be_bytes());
    }

    /// A record with a leader, a second character wearing item 7, character 99, and two items.
    /// Unrelated bytes hold a pattern, so a stray write shows up.
    fn write_record(bytes: &mut [u8], record: usize, seed: u16) {
        for (index, byte) in bytes[record..record + 0x1850].iter_mut().enumerate() {
            *byte = (index * 7 + 3) as u8;
        }
        bytes[record + 4..record + 12].copy_from_slice(b"QuestOG3");
        bytes[record + 12..record + 16].copy_from_slice(&[0, 0, 0, 1]);
        bytes[record + 0x18..record + 0x29].copy_from_slice(b"Magnus\0\0\0\0\0\0\0\0\0\0\0");
        for character in 1..100 {
            put(bytes, record, character * 301 + 104, (8, 0));
        }
        for (character, name) in [(1, "Magnus"), (2, "Leia"), (99, "Dio")] {
            put_name(bytes, record, character, name);
            put(bytes, record, character * 301 + 104, (8, 5));
            put(bytes, record, character * 301 + 120, (7, 10));
            put(bytes, record, character * 301 + 280, (7, 20));
            for worn in [227, 236, 245, 254] {
                put(bytes, record, character * 301 + worn, (9, 0));
            }
        }
        put(bytes, record, 2 * 301 + 227, (9, 7));
        put(bytes, record, 43130, (31, 1000));
        put(bytes, record, 38897, (7, 50));
        for entry in 0..278 {
            put(bytes, record, 44601 + entry * 16, (16, 0));
        }
        for (entry, item, count) in [(0, 7, 2), (1, 278, 0)] {
            put(bytes, record, 44601 + entry * 16, (9, item));
            put(bytes, record, 44610 + entry * 16, (7, count));
        }
        seal(bytes, record, seed);
    }

    fn sram() -> Vec<u8> {
        let mut bytes = vec![0x5a; 0x8000];
        bytes[..16].copy_from_slice(b"\0\0\0\0QuestOG3\0\0\0\0");
        write_record(&mut bytes, 0x10, 0x10);
        write_record(&mut bytes, 0x1860, 0x1860);
        bytes
    }

    fn swapped(bytes: &[u8]) -> Vec<u8> {
        bytes
            .chunks_exact(4)
            .flat_map(|word| word.iter().rev().copied())
            .collect()
    }

    fn note() -> Vec<u8> {
        let mut note = vec![0x33; 0x1900];
        write_record(&mut note, 0x20, 0);
        let summary = note[0x30..0x4a].to_vec();
        note[..0x1a].copy_from_slice(&summary);
        note
    }

    fn pak_of(notes: &[Vec<u8>]) -> Vec<u8> {
        let pages: Vec<Vec<usize>> = (0..notes.len())
            .map(|index| (5 + index * 25..30 + index * 25).collect())
            .collect();
        let entries: Vec<(&str, &[usize])> = pages
            .iter()
            .map(|pages| ("NOBE", pages.as_slice()))
            .collect();
        let mut bytes = pak(&entries);
        let found = ControllerPakNote::find_all(&bytes, "NOBE").unwrap();
        for (note, data) in found.iter().zip(notes) {
            bytes = note.write(&bytes, data).unwrap();
        }
        bytes
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn run(index: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, index, &input(bytes.to_vec()), edits)
    }

    fn fields(index: usize, bytes: &[u8]) -> Vec<SaveField> {
        let (handler, identity) = test_handler(schemas, index);
        handler
            .parse(&input(bytes.to_vec()), &identity)
            .unwrap()
            .fields
    }

    fn field(index: usize, bytes: &[u8], id: &str) -> Option<SaveField> {
        fields(index, bytes)
            .into_iter()
            .find(|field| field.id == id)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn assert_sealed(bytes: &[u8], record: usize, seed: u16) {
        let mut expected = bytes.to_vec();
        seal(&mut expected, record, seed);
        assert_eq!(bytes[record..record + 4], expected[record..record + 4]);
    }

    #[test]
    fn every_field_reads_and_writes_its_published_bits() {
        // Field, blob bit, width, start value, minimum, maximum.
        const TABLE: [(&str, usize, usize, u32, u32, u32); 8] = [
            ("army.goth", 43130, 31, 1000, 0, 9_999_999),
            ("army.chaos_frame", 38897, 7, 50, 0, 100),
            ("character_01.level", 421, 7, 10, 1, 99),
            ("character_01.experience", 581, 7, 20, 0, 99),
            ("character_02.level", 722, 7, 10, 1, 99),
            ("character_02.experience", 882, 7, 20, 0, 99),
            ("character_99.level", 29919, 7, 10, 1, 99),
            ("character_99.experience", 30079, 7, 20, 0, 99),
        ];
        let original = sram();
        for (slot, record, seed) in [(1, 0x10, 0x10), (2, 0x1860, 0x1860)] {
            for (name, bit, width, start, min, max) in TABLE {
                let id = format!("slot_{slot}.{name}");
                assert_eq!(
                    field(SRAM, &original, &id).unwrap().value,
                    number(start),
                    "{id}"
                );
                for value in [min, max] {
                    let output = run(SRAM, &original, &[(&id, number(value))]).unwrap();
                    assert_eq!(get(&output, record, bit, width), value, "{id}");
                    assert_sealed(&output, record, seed);
                    let mut expected = original.clone();
                    put(&mut expected, record, bit, (width, value));
                    expected[record..record + 4].copy_from_slice(&output[record..record + 4]);
                    assert_eq!(output, expected, "{id}={value}");
                }
                let above = run(SRAM, &original, &[(&id, number(max + 1))]);
                assert!(above.is_err(), "{id} accepted {}", max + 1);
            }
            for id in ["level", "experience"] {
                let id = format!("slot_{slot}.character_01.{id}");
                assert!(run(SRAM, &original, &[(&id, number(100))]).is_err());
            }
            let level = format!("slot_{slot}.character_01.level");
            assert!(run(SRAM, &original, &[(&level, number(0))]).is_err());
        }
    }

    #[test]
    fn names_of_every_length_keep_the_padding_and_refuse_bad_names() {
        let original = sram();
        for (character, start) in [(1, "Magnus"), (2, "Leia"), (99, "Dio")] {
            let id = format!("slot_2.character_{character:02}.name");
            assert_eq!(field(SRAM, &original, &id).unwrap().value, text(start));
            for name in (1..=12).map(|length| &"Ab cd'EfGhIj"[..length]) {
                let output = run(SRAM, &original, &[(&id, text(name))]).unwrap();
                let mut expected = original.clone();
                put_name(&mut expected, 0x1860, character, name);
                if character == 1 {
                    expected[0x1878..0x1889].fill(0);
                    expected[0x1878..0x1878 + name.len()].copy_from_slice(name.as_bytes());
                }
                seal(&mut expected, 0x1860, 0x1860);
                assert_eq!(output, expected, "{id}={name}");
            }
            for (name, code) in [
                ("", "save_name_empty"),
                ("Abcdefghijklm", "save_name_length"),
                ("Ab1", "save_name_charset"),
                ("Ab?", "save_name_charset"),
            ] {
                let result = run(SRAM, &original, &[(&id, text(name))]);
                assert_eq!(test_error_code(result), code, "{name}");
            }
        }
    }

    #[test]
    fn groups_and_presence_follow_the_stored_records() {
        let ids: Vec<String> = fields(SRAM, &sram())
            .into_iter()
            .map(|field| field.id)
            .collect();
        assert_eq!(ids.len(), 2 * (2 + 3 * 3 + 277));
        assert!(ids.contains(&"slot_2.accessories.guard_tunic".to_string()));
        assert!(!ids.contains(&"slot_1.character_03.name".to_string()));
    }

    /// Writes list entry `entry` of the record at `record` as `(item, count)`.
    fn put_entry(bytes: &mut [u8], record: usize, entry: usize, (item, count): (u32, u32)) {
        put(bytes, record, 44601 + entry * 16, (9, item));
        put(bytes, record, 44610 + entry * 16, (7, count));
    }

    #[test]
    fn every_item_name_counts_its_published_id() {
        // Both ends of every category, then the IDs lfarroco's recomp notes name from a real save.
        const ITEM_TABLE: [(u32, &str); 36] = [
            (1, "swords.short_sword"),
            (47, "swords.clau_solace"),
            (48, "axes_hammers.francisca"),
            (72, "axes_hammers.dagda_s_hammer"),
            (73, "spears_lances.short_spear"),
            (87, "spears_lances.brionac"),
            (88, "whips_claws.leather_whip"),
            (101, "whips_claws.black_cat"),
            (102, "bows.short_bow"),
            (112, "bows.ji_ylga_s_bow"),
            (113, "maces_staves.light_mace"),
            (117, "maces_staves.scipplay_staff"),
            (118, "maces_staves.arc_wand"),
            (126, "maces_staves.scepter"),
            (127, "dolls_fans.marionette"),
            (134, "dolls_fans.caldia"),
            (135, "shields.round_shield"),
            (152, "shields.hallowed_shield"),
            (153, "body_armor.half_armor"),
            (155, "body_armor.leather_armor"),
            (159, "body_armor.chain_mail"),
            (168, "body_armor.plate_mail"),
            (189, "body_armor.elem_plate"),
            (190, "robes_clothing.torn_cloth"),
            (191, "robes_clothing.robe"),
            (193, "robes_clothing.magician_s_robe"),
            (207, "robes_clothing.witch_s_dress"),
            (219, "robes_clothing.royal_garb"),
            (220, "helms_headgear.iron_helm"),
            (232, "helms_headgear.bandanna"),
            (242, "helms_headgear.decoy_cap"),
            (243, "spellbooks.spellbook"),
            (252, "spellbooks.white_mute"),
            (253, "accessories.amulet"),
            (275, "accessories.blue_sash"),
            (277, "accessories.guard_tunic"),
        ];
        let original = sram();
        for (item, name) in ITEM_TABLE {
            let id = format!("slot_2.{name}");
            let mut stored = original.clone();
            put_entry(&mut stored, 0x1860, 2, (item, 33));
            if item == 7 {
                put_entry(&mut stored, 0x1860, 0, (8, 1));
            }
            seal(&mut stored, 0x1860, 0x1860);
            assert_eq!(field(SRAM, &stored, &id).unwrap().value, number(33), "{id}");
        }
    }

    #[test]
    fn item_counts_edit_one_entry_and_append_new_items() {
        let original = sram();
        // Short Sword has no entry; item 7 (Notos) sits in entry 0 with count 2.
        let notos = "slot_1.swords.notos";
        let short_sword = "slot_1.swords.short_sword";
        let tunic = "slot_1.accessories.guard_tunic";
        assert_eq!(field(SRAM, &original, notos).unwrap().value, number(2));
        assert_eq!(
            field(SRAM, &original, short_sword).unwrap().value,
            number(0)
        );
        // A lone unchanged value is skipped, so pair the zero with a real edit.
        let goth = ("slot_1.army.goth", number(5));
        assert_eq!(
            run(SRAM, &original, &[(short_sword, number(0)), goth.clone()]).unwrap(),
            run(SRAM, &original, &[goth]).unwrap()
        );
        let edits = [
            (tunic, number(99)),
            (notos, number(98)),
            (short_sword, number(4)),
        ];
        let output = run(SRAM, &original, &edits).unwrap();
        let mut expected = original.clone();
        put_entry(&mut expected, 0x10, 0, (7, 98));
        put_entry(&mut expected, 0x10, 2, (1, 4));
        put_entry(&mut expected, 0x10, 3, (277, 99));
        seal(&mut expected, 0x10, 0x10);
        assert_eq!(output, expected);
        assert!(run(SRAM, &original, &[(tunic, number(100))]).is_err());
    }

    #[test]
    fn counts_stop_at_the_wearers_and_keep_the_entry_at_zero() {
        let mut bytes = sram();
        // With character 2's weapon, one wearer in each of the other three slots.
        for (character, bit) in [(3, 236), (4, 245), (5, 254)] {
            put(&mut bytes, 0x10, character * 301 + 104, (8, 5));
            for worn in [227, 236, 245, 254] {
                let item = if worn == bit { 7 } else { 0 };
                put(&mut bytes, 0x10, character * 301 + worn, (9, item));
            }
        }
        put_entry(&mut bytes, 0x10, 0, (7, 5));
        seal(&mut bytes, 0x10, 0x10);
        let notos = "slot_1.swords.notos";
        assert!(run(SRAM, &bytes, &[(notos, number(4))]).is_ok());
        assert_eq!(
            test_error_code(run(SRAM, &bytes, &[(notos, number(3))])),
            "save_item_worn"
        );
        // Already below the four wearers: raising it and other edits must still work.
        put_entry(&mut bytes, 0x10, 0, (7, 0));
        seal(&mut bytes, 0x10, 0x10);
        assert!(run(SRAM, &bytes, &[(notos, number(1))]).is_ok());
        assert!(run(SRAM, &bytes, &[("slot_1.army.goth", number(5))]).is_ok());

        put_entry(&mut bytes, 0x10, 4, (100, 3));
        seal(&mut bytes, 0x10, 0x10);
        let output = run(SRAM, &bytes, &[("slot_1.whips_claws.vajra", number(0))]).unwrap();
        assert_eq!(get(&output, 0x10, 44601 + 4 * 16, 16), 100 << 7);
    }

    #[test]
    fn a_full_list_refuses_a_new_item_and_keeps_unknown_entries() {
        let mut bytes = sram();
        // Unknown ID 300, then duplicates of item 2 up to the last entry.
        put_entry(&mut bytes, 0x10, 1, (300, 5));
        for entry in 2..277 {
            put_entry(&mut bytes, 0x10, entry, (2, 1));
        }
        seal(&mut bytes, 0x10, 0x10);
        let one = [("slot_1.swords.short_sword", number(1))];
        let filled = run(SRAM, &bytes, &one).unwrap();
        let mut expected = bytes.clone();
        put_entry(&mut expected, 0x10, 277, (1, 1));
        seal(&mut expected, 0x10, 0x10);
        assert_eq!(filled, expected);
        let two = [
            one[0].clone(),
            ("slot_1.accessories.guard_tunic", number(1)),
        ];
        assert_eq!(
            test_error_code(run(SRAM, &bytes, &two)),
            "save_inventory_full"
        );
        let first = run(SRAM, &bytes, &[("slot_1.swords.baldr_sword", number(9))]).unwrap();
        let mut expected = bytes.clone();
        put_entry(&mut expected, 0x10, 2, (2, 9));
        seal(&mut expected, 0x10, 0x10);
        assert_eq!(first, expected);
    }

    #[test]
    fn goth_above_the_field_is_shown_whole_and_replaced_whole() {
        let id = "slot_1.army.goth";
        // The second value already holds the requested 5 in the field's own bits.
        for stored in [0x7fff_ffff, 0x0200_0005] {
            let mut bytes = sram();
            put(&mut bytes, 0x10, 43130, (31, stored));
            seal(&mut bytes, 0x10, 0x10);
            assert_eq!(field(SRAM, &bytes, id).unwrap().value, number(stored));
            let chaos = run(SRAM, &bytes, &[("slot_1.army.chaos_frame", number(1))]).unwrap();
            assert_eq!(get(&chaos, 0x10, 43130, 31), stored);
            let output = run(SRAM, &bytes, &[(id, number(5))]).unwrap();
            assert_eq!(get(&output, 0x10, 43130, 31), 5);
        }
    }

    #[test]
    fn word_swapped_and_unedited_saves_keep_their_bytes() {
        let edits = [
            ("slot_1.character_01.name", text("Ogre")),
            ("slot_2.army.goth", number(123_456)),
        ];
        let native = run(SRAM, &sram(), &edits).unwrap();
        assert_eq!(
            run(SRAM, &swapped(&sram()), &edits).unwrap(),
            swapped(&native)
        );
        for bytes in [sram(), swapped(&sram())] {
            assert_eq!(run(SRAM, &bytes, &[]).unwrap(), bytes);
            let same = [("slot_1.character_01.name", text("Magnus"))];
            assert_eq!(run(SRAM, &bytes, &same).unwrap(), bytes);
        }
    }

    #[test]
    fn an_empty_or_damaged_slot_does_not_block_the_other() {
        let mut empty = sram();
        empty[0x1860..0x30b0].fill(0);
        let mut damaged = sram();
        damaged[0x1900] ^= 1;
        let mut unsigned = sram();
        unsigned[0x1864] ^= 1;
        let mut unstamped = sram();
        unstamped[0x186c..0x1870].fill(0);
        seal(&mut unstamped, 0x1860, 0x1860);
        for bytes in [empty, damaged, unsigned, unstamped] {
            assert!(field(SRAM, &bytes, "slot_2.army.goth").is_none());
            assert!(run(SRAM, &bytes, &[("slot_2.army.goth", number(1))]).is_err());
            let output = run(SRAM, &bytes, &[("slot_1.army.goth", number(1))]).unwrap();
            assert_eq!(output[0x1860..], bytes[0x1860..]);
        }
    }

    #[test]
    fn wrong_damaged_and_modded_saves_are_refused() {
        let mut empty = sram();
        empty[0x10..0x30b0].fill(0);
        assert_eq!(test_error_code(run(SRAM, &empty, &[])), "save_slots_empty");
        let mut damaged = sram();
        damaged[0x100] ^= 1;
        damaged[0x1900] ^= 1;
        assert_eq!(
            test_error_code(run(SRAM, &damaged, &[])),
            "save_checksum_mismatch"
        );
        for (offset, marker) in [
            (0x14, b"LC05"),
            (0x1884, b"LC05"),
            (0x18c4, b"LC07"),
            (0x7bf8, b"LC05"),
            (0x7cb8, b"LC07"),
            (0x7ff0, b"LC06"),
            (0x7ff0, b"LC08"),
        ] {
            let mut modded = sram();
            modded[offset..offset + 4].copy_from_slice(marker);
            assert_eq!(
                test_error_code(run(SRAM, &modded, &[])),
                "save_unsupported_mod",
                "{offset:#x}"
            );
        }
        for size in [0x7fff, 0x8001, 0x10000] {
            let mut bytes = sram();
            bytes.resize(size, 0);
            assert!(run(SRAM, &bytes, &[]).is_err(), "{size:#x}");
        }
        let (handler, _) = test_handler(schemas, SRAM);
        let is_recognized = |bytes: Vec<u8>| {
            matches!(
                handler.recognize(&input(bytes)).outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        };
        assert!(is_recognized(sram()));
        assert!(is_recognized(swapped(&sram())));
        assert!(!is_recognized(vec![0; 0x8000]));
        assert!(!is_recognized(pak_of(&[note()])));
    }

    #[test]
    fn pak_edits_rename_both_summaries_and_leave_other_notes() {
        let bytes = pak_of(&[note(), note()]);
        assert_eq!(run(PAK, &bytes, &[]).unwrap(), bytes);
        let edits = [
            ("slot_2.character_01.name", text("Ogre")),
            ("slot_2.army.goth", number(77)),
            ("slot_2.swords.short_sword", number(3)),
        ];
        let output = run(PAK, &bytes, &edits).unwrap();
        let mut expected = note();
        put_name(&mut expected, 0x20, 1, "Ogre");
        put_entry(&mut expected, 0x20, 2, (1, 3));
        put(&mut expected, 0x20, 43130, (31, 77));
        for summary in [0, 0x30] {
            expected[summary + 8..summary + 25].copy_from_slice(b"Ogre\0\0\0\0\0\0\0\0\0\0\0\0\0");
        }
        seal(&mut expected, 0x20, 0);
        assert_eq!(output, pak_of(&[note(), expected]));
        assert!(field(PAK, &bytes, "slot_3.army.goth").is_none());
    }

    #[test]
    fn pak_without_the_usa_note_is_refused() {
        for serial in ["NOBJ", "OTHR"] {
            let bytes = pak(&[(serial, &[9])]);
            assert_eq!(
                test_error_code(run(PAK, &bytes, &[])),
                "save_note_missing",
                "{serial}"
            );
        }
        assert!(run(PAK, &pak(&[("NOBE", &[9, 10])]), &[]).is_err());
        assert!(run(PAK, &sram(), &[]).is_err());
    }
}
