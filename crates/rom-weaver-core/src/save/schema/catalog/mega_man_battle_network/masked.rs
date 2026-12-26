//! Mega Man Battle Network 4, Battle Network 5, and Battle Network 6.
//!
//! The game XORs the save with the low byte of a mask word inside it. Battle Network 4 also
//! moves one region forward by a shift stored in the save. The codec removes both, so fields use
//! fixed offsets. Zenny and BugFrags each have a second copy XORed with a key word.
//!
//! Layout and rules, facts only:
//! <https://github.com/tangobattle/tango/tree/b387dc3ec9e8b3d9d4f01d423afda70a78607dbe>
//! (mask, shift, title, checksum, and HP blocks, `tango-gamesupport-bn{4,5,6}-dataview`),
//! <https://github.com/vgperson/MMBNSaveEditor/tree/3611239b68a4d9bf7f34ec10655df981bb7ab299>
//! (`SaveData.cs`: Battle Network 4 fields, copies, and limits), and
//! <https://github.com/Prof9/exe6edit-mod/blob/5b39c4938aece3392712cf482f82e4b0367ba3e7/EXE6Module/EXE6SaveDataEditor.vb>
//! (Japanese Battle Network 6 zenny, BugFrags, and their copies).
//! The Battle Network 5 zenny, BugFrags, and copies come from comparing public saves.

use super::*;

const MASK_LENGTH: usize = 4;
/// Battle Network 5 and 6 keep the save from this SRAM offset.
const IMAGE_START: usize = 0x100;
const ZENNY_MAXIMUM: i64 = 999_999;
const HP_MAXIMUM: i64 = 9_999;
// The stored count leaves out the 4 MB that Mega Man starts with.
const FOURTH_REGULAR_MEMORY_MAXIMUM: i64 = 46;

const FOURTH_IMAGE: usize = 0x73d2;
const FOURTH_MASK: usize = 0x1554;
const SHIFT: usize = 0x1550;
const MAXIMUM_SHIFT: usize = 0x1fc;
const SHIFTED: std::ops::Range<usize> = 0x2130..0x5e20;
const FOURTH_TITLE: usize = 0x2208;
const FOURTH_SUM: SumArea = SumArea {
    start: 0,
    end: FOURTH_IMAGE,
    checksum: 0x21e8,
};
// Red Sun, then Blue Moon.
const FOURTH_ADDENDS: [u32; 2] = [0x16, 0x22];

const FIFTH_IMAGE: usize = 0x7c14;
const FIFTH_MASK: usize = 0x1a34;
const FIFTH_SUM: SumArea = SumArea {
    start: IMAGE_START,
    end: IMAGE_START + FIFTH_IMAGE,
    checksum: IMAGE_START + 0x29dc,
};
const FIFTH_TITLE: usize = IMAGE_START + 0x29e0;
const FIFTH_VERSIONS: [(&[u8], u32); 4] = [
    (b"REXE5TOB 20041006 ", 0x72),
    (b"REXE5TOK 20041006 ", 0x18),
    (b"REXE5TOB 20041104 JP", 0x72),
    (b"REXE5TOK 20041104 JP", 0x18),
];

const SIXTH_IMAGE: usize = 0x6710;
const SIXTH_MASK: usize = 0x1064;
const SIXTH_SUM: SumArea = SumArea {
    start: IMAGE_START,
    end: IMAGE_START + SIXTH_IMAGE,
    checksum: IMAGE_START + 0x1c6c,
};
const SIXTH_TITLE: usize = IMAGE_START + 0x1c70;
const SIXTH_VERSIONS: [(&[u8], u32); 4] = [
    (b"REXE6 G 20060110a ", 0x72),
    (b"REXE6 F 20060110a ", 0x18),
    (b"REXE6 G 20050924a JP", 0x72),
    (b"REXE6 F 20050924a JP", 0x18),
];
// A Japanese Battle Network 6 save is 0x40 shorter from 0x410c on.
const SIXTH_JAPANESE_GAP: std::ops::Range<usize> = IMAGE_START + 0x410c..IMAGE_START + 0x513c;
const SIXTH_GAP_LENGTH: usize = 0x40;

/// A value, its copy, and the word the game XORs into the copy.
#[derive(Clone, Copy, Debug)]
struct CopiedValue {
    value: usize,
    copy: usize,
    key: usize,
}

/// Where one game keeps the edited values, after decoding.
struct Fields {
    hp: [usize; 2],
    /// Battle Network 4 keeps a second copy of the current HP.
    hp_copy: Option<usize>,
    zenny: CopiedValue,
    bug_frags: CopiedValue,
    regular_memory: FieldDefinition,
}

pub(super) fn games() -> [GameDefinition; 3] {
    [fourth(), fifth(), sixth()]
}

fn fourth() -> GameDefinition {
    let mut game = game_with_check(
        "mega-man-battle-network-4",
        "Mega Man Battle Network 4",
        "Edits current HP, zenny, BugFrags, and Regular Memory of Red Sun and Blue Moon saves. \
            Maximum HP is read-only. Chips, folders, items, programs, and story progress stay \
            unchanged. Requires a game-made template.",
        is_fourth,
    );
    let regular_memory = regular_memory_field("Regular Memory above 4 MB", 0x2148)
        .max(FOURTH_REGULAR_MEMORY_MAXIMUM);
    add_fields(
        &mut game,
        Fields {
            hp: [0x2150, 0x2152],
            hp_copy: Some(0x21c8),
            zenny: CopiedValue {
                value: 0x21a4,
                copy: 0x5d04,
                key: 0x180,
            },
            bug_frags: CopiedValue {
                value: 0x21a8,
                copy: 0x5d0c,
                key: 0x1e94,
            },
            regular_memory,
        },
        FOURTH_SUM,
    );
    game.runtime.codec = Some(runtime::ByteCodec {
        region: 0..SAVE_SIZE,
        decode: decode_fourth,
        encode: encode_fourth,
    });
    game
}

fn fifth() -> GameDefinition {
    let mut game = game_with_check(
        "mega-man-battle-network-5",
        "Mega Man Battle Network 5",
        "Edits Mega Man's current HP, zenny, BugFrags, and Regular Memory of Team ProtoMan and \
            Team Colonel saves. Maximum HP is read-only. Chips, folders, items, programs, and \
            story progress stay unchanged. Requires a game-made template.",
        |bytes| is_version(bytes, FIFTH_TITLE, (FIFTH_SUM, &FIFTH_VERSIONS)),
    );
    add_fields(
        &mut game,
        Fields {
            hp: [0x52e8, 0x52ea],
            hp_copy: None,
            zenny: CopiedValue {
                value: 0x299c,
                copy: 0x60cc,
                key: 0x180,
            }
            .from(IMAGE_START),
            bug_frags: CopiedValue {
                value: 0x29a0,
                copy: 0x60d4,
                key: 0x266c,
            }
            .from(IMAGE_START),
            regular_memory: regular_memory_field("Regular Memory", IMAGE_START + 0x52b1),
        }
        .hp_from(IMAGE_START),
        FIFTH_SUM,
    );
    game.runtime.codec = Some(runtime::ByteCodec {
        region: 0..SAVE_SIZE,
        decode: toggle_fifth_mask,
        encode: toggle_fifth_mask,
    });
    game
}

fn sixth() -> GameDefinition {
    let mut game = game_with_check(
        "mega-man-battle-network-6",
        "Mega Man Battle Network 6",
        "Edits Mega Man's current HP, zenny, BugFrags, and Regular Memory of Cybeast Gregar and \
            Cybeast Falzar saves. Maximum HP is read-only. Chips, folders, items, programs, and \
            story progress stay unchanged. Requires a game-made template.",
        |bytes| is_version(bytes, SIXTH_TITLE, (SIXTH_SUM, &SIXTH_VERSIONS)),
    );
    add_fields(
        &mut game,
        Fields {
            hp: [0x480c, 0x480e],
            hp_copy: None,
            zenny: CopiedValue {
                value: 0x1bdc,
                copy: 0x5028,
                key: 0x60,
            }
            .from(IMAGE_START),
            bug_frags: CopiedValue {
                value: 0x1be0,
                copy: 0x5030,
                key: 0x18b8,
            }
            .from(IMAGE_START),
            regular_memory: regular_memory_field("Regular Memory", IMAGE_START + 0x47d5),
        }
        .hp_from(IMAGE_START),
        SIXTH_SUM,
    );
    game.runtime.codec = Some(runtime::ByteCodec {
        region: 0..SAVE_SIZE,
        decode: decode_sixth,
        encode: encode_sixth,
    });
    game
}

impl CopiedValue {
    fn from(self, start: usize) -> Self {
        Self {
            value: start + self.value,
            copy: start + self.copy,
            key: start + self.key,
        }
    }
}

impl Fields {
    fn hp_from(mut self, start: usize) -> Self {
        self.hp = self.hp.map(|offset| start + offset);
        self
    }
}

fn add_fields(game: &mut GameDefinition, fields: Fields, sum: SumArea) {
    let [current, maximum] = hp_fields(fields.hp);
    game.fields = vec![
        current,
        maximum.max(HP_MAXIMUM).editable(false),
        zenny_field(fields.zenny.value).max(ZENNY_MAXIMUM),
        bug_frag_field(fields.bug_frags.value),
        fields.regular_memory,
    ];
    game.runtime.after_edit = vec![
        hp_limit_store(fields.hp),
        masked_copy_store(fields.zenny),
        masked_copy_store(fields.bug_frags),
    ];
    if let Some(copy) = fields.hp_copy {
        game.runtime.after_edit.push(copied_when_changed(
            scalar(fields.hp[0], Storage::U16Le),
            scalar(copy, Storage::U16Le),
        ));
    }
    game.runtime.after_edit.push(checksum_store(sum));
}

/// Writes an edited value XORed with its key to the copy. An unedited value leaves the copy.
fn masked_copy_store(copied: CopiedValue) -> rules::Store {
    let value = scalar(copied.value, Storage::U32Le);
    let copy = scalar(copied.copy, Storage::U32Le);
    rules::Store {
        when: None,
        destination: copy.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let edited = value.read(bytes)?;
            if edited == value.read(original)? {
                return copy.read(bytes);
            }
            Ok(edited ^ i64::from(layout::read_u32(bytes, copied.key)))
        }),
    }
}

/// XORs the image with the low byte of its mask word. The mask word itself stays. Running this
/// twice restores the bytes.
fn toggle_mask(image: &mut [u8], mask: usize) {
    let key = image[mask];
    for (offset, byte) in image.iter_mut().enumerate() {
        if !(mask..mask + MASK_LENGTH).contains(&offset) {
            *byte ^= key;
        }
    }
}

/// The Battle Network 4 shift, when the stored one is possible.
fn shift_of(bytes: &[u8]) -> Option<usize> {
    let shift = layout::read_u32(bytes, SHIFT) as usize;
    (shift <= MAXIMUM_SHIFT && shift.is_multiple_of(4)).then_some(shift)
}

// Rotating keeps the unused bytes before the shifted region, so encoding restores them.
fn decode_fourth(bytes: &mut [u8]) {
    toggle_mask(&mut bytes[..FOURTH_IMAGE], FOURTH_MASK);
    if let Some(shift) = shift_of(bytes) {
        bytes[SHIFTED.start..SHIFTED.end + shift].rotate_left(shift);
    }
}

fn encode_fourth(bytes: &mut [u8]) {
    if let Some(shift) = shift_of(bytes) {
        bytes[SHIFTED.start..SHIFTED.end + shift].rotate_right(shift);
    }
    toggle_mask(&mut bytes[..FOURTH_IMAGE], FOURTH_MASK);
}

fn toggle_fifth_mask(bytes: &mut [u8]) {
    toggle_mask(
        &mut bytes[IMAGE_START..IMAGE_START + FIFTH_IMAGE],
        FIFTH_MASK,
    );
}

fn toggle_sixth_mask(bytes: &mut [u8]) {
    toggle_mask(
        &mut bytes[IMAGE_START..IMAGE_START + SIXTH_IMAGE],
        SIXTH_MASK,
    );
}

fn is_japanese_sixth(bytes: &[u8]) -> bool {
    bytes[SIXTH_TITLE..SIXTH_TITLE + 20].ends_with(b"JP")
}

fn decode_sixth(bytes: &mut [u8]) {
    toggle_sixth_mask(bytes);
    if is_japanese_sixth(bytes) {
        bytes[SIXTH_JAPANESE_GAP].rotate_right(SIXTH_GAP_LENGTH);
    }
}

fn encode_sixth(bytes: &mut [u8]) {
    if is_japanese_sixth(bytes) {
        bytes[SIXTH_JAPANESE_GAP].rotate_left(SIXTH_GAP_LENGTH);
    }
    toggle_sixth_mask(bytes);
}

/// Japanese saves also subtract the first byte from the checksum.
fn is_fourth(bytes: &[u8]) -> bool {
    let addend = checksum_addend(bytes, FOURTH_SUM);
    shift_of(bytes).is_some()
        && bytes[FOURTH_TITLE..].starts_with(b"ROCKMANEXE4 20031022")
        && FOURTH_ADDENDS
            .iter()
            .any(|&version| addend == version || addend == version.wrapping_sub(bytes[0].into()))
}

fn is_version(bytes: &[u8], title: usize, (sum, versions): (SumArea, &[(&[u8], u32)])) -> bool {
    let addend = checksum_addend(bytes, sum);
    versions
        .iter()
        .any(|&(text, version)| addend == version && bytes[title..].starts_with(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    const INDEX_FOURTH: usize = 3;
    const INDEX_FIFTH: usize = 4;
    const INDEX_SIXTH: usize = 5;
    const KEY: u8 = 0x5a;

    /// Values at decoded offsets, counted from the start of the image.
    type Values = &'static [(usize, &'static [u8])];

    /// How a test stores one save.
    struct Stored {
        start: usize,
        length: usize,
        mask: usize,
        checksum: usize,
        addend: u32,
        /// Battle Network 4 moves the values from 0x2130 on by this much.
        shift: usize,
    }

    const RED_SUN: Stored = Stored {
        start: 0,
        length: 0x73d2,
        mask: 0x1554,
        checksum: 0x21e8,
        addend: 0x16,
        shift: 0x40,
    };
    const COLONEL: Stored = Stored {
        start: 0x100,
        length: 0x7c14,
        mask: 0x1a34,
        checksum: 0x29dc,
        addend: 0x18,
        shift: 0,
    };
    const GREGAR: Stored = Stored {
        start: 0x100,
        length: 0x6710,
        mask: 0x1064,
        checksum: 0x1c6c,
        addend: 0x72,
        shift: 0,
    };

    impl Stored {
        fn position(&self, offset: usize) -> usize {
            let moved = if (0x2130..0x5e20).contains(&offset) {
                self.shift
            } else {
                0
            };
            self.start + offset + moved
        }

        // The checksum covers the plain image. The first byte of it is 0x33.
        fn save(&self, values: Values) -> Vec<u8> {
            let mut bytes = vec![0xff; 0x8000];
            let image = self.start..self.start + self.length;
            bytes[image.clone()].fill(0);
            bytes[self.start] = 0x33;
            for &(offset, value) in values {
                let at = self.position(offset);
                bytes[at..at + value.len()].copy_from_slice(value);
            }
            if self.shift > 0 {
                let unused = self.start + 0x2130;
                bytes[unused..unused + self.shift].fill(0x77);
                let shift = (self.shift as u32).to_le_bytes();
                bytes[self.start + 0x1550..][..4].copy_from_slice(&shift);
            }
            let mask_word = [KEY, 0x11, 0x22, 0x33];
            bytes[self.start + self.mask..][..4].copy_from_slice(&mask_word);
            self.seal(&mut bytes, self.addend);
            let mask = self.start + self.mask;
            for at in image {
                if !(mask..mask + 4).contains(&at) {
                    bytes[at] ^= KEY;
                }
            }
            bytes
        }

        fn seal(&self, bytes: &mut [u8], addend: u32) {
            let checksum = self.position(self.checksum);
            bytes[checksum..checksum + 4].fill(0);
            let image = &bytes[self.start..self.start + self.length];
            let sum: u32 = image.iter().map(|&byte| u32::from(byte)).sum();
            bytes[checksum..checksum + 4].copy_from_slice(&sum.wrapping_add(addend).to_le_bytes());
        }

        /// The plain bytes of the image that an edit changed, with their new values.
        fn changes(&self, before: &[u8], after: &[u8]) -> Vec<(usize, u8)> {
            let offsets = changed_offsets(before, after).into_iter();
            offsets
                .map(|at| (at - self.start, after[at] ^ KEY))
                .collect()
        }
    }

    // 500 of 600 HP, 1,000 zenny, 25 BugFrags, and 10 Regular Memory.
    const FOURTH_VALUES: Values = &[
        (0x180, &[1, 1, 0, 0]),
        (0x1e94, &[2, 2, 0, 0]),
        (0x2148, &[10]),
        (0x2150, &[0xf4, 1, 0x58, 2]),
        (0x21a4, &[0xe8, 3, 0, 0, 25, 0, 0, 0]),
        (0x21c8, &[0xf4, 1]),
        (0x2208, b"ROCKMANEXE4 20031022"),
        (0x5d04, &[0xe9, 2, 0, 0]),
        (0x5d0c, &[27, 2, 0, 0]),
    ];
    const FIFTH_VALUES: Values = &[
        (0x180, &[1, 1, 0, 0]),
        (0x266c, &[2, 2, 0, 0]),
        (0x299c, &[0xe8, 3, 0, 0, 25, 0, 0, 0]),
        (0x29e0, b"REXE5TOK 20041006 US"),
        (0x52b1, &[10]),
        (0x52e8, &[0xf4, 1, 0x58, 2]),
        (0x60cc, &[0xe9, 2, 0, 0]),
        (0x60d4, &[27, 2, 0, 0]),
    ];
    const SIXTH_VALUES: Values = &[
        (0x60, &[1, 1, 0, 0]),
        (0x18b8, &[2, 2, 0, 0]),
        (0x1bdc, &[0xe8, 3, 0, 0, 25, 0, 0, 0]),
        (0x1c70, b"REXE6 G 20060110a US"),
        (0x47d5, &[10]),
        (0x480c, &[0xf4, 1, 0x58, 2]),
        (0x5028, &[0xe9, 2, 0, 0]),
        (0x5030, &[27, 2, 0, 0]),
    ];
    // The Japanese positions from 0x410c on are 0x40 lower.
    const JAPANESE_VALUES: Values = &[
        (0x60, &[1, 1, 0, 0]),
        (0x18b8, &[2, 2, 0, 0]),
        (0x1bdc, &[0xe8, 3, 0, 0, 25, 0, 0, 0]),
        (0x1c70, b"REXE6 G 20050924a JP"),
        (0x4795, &[10]),
        (0x47cc, &[0xf4, 1, 0x58, 2]),
        (0x4fe8, &[0xe9, 2, 0, 0]),
        (0x4ff0, &[27, 2, 0, 0]),
    ];

    const ALL: [(usize, &Stored, Values); 4] = [
        (INDEX_FOURTH, &RED_SUN, FOURTH_VALUES),
        (INDEX_FIFTH, &COLONEL, FIFTH_VALUES),
        (INDEX_SIXTH, &GREGAR, SIXTH_VALUES),
        (INDEX_SIXTH, &GREGAR, JAPANESE_VALUES),
    ];

    const FIELDS: [(&str, u32, u32); 4] = [
        ("mega_man.hp", 500, 600),
        ("items.zenny", 1_000, 999_999),
        ("items.bug_frags", 25, 9_999),
        ("mega_man.regular_memory", 10, 50),
    ];

    fn run(index: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, index, &test_input(bytes), edits)
    }

    #[test]
    fn reads_each_game() {
        for (index, stored, values) in ALL {
            let read = test_values(schemas, index, &stored.save(values));
            assert_eq!(read["mega_man.maximum_hp"], SaveValue::U32(600));
            for (id, value, _) in FIELDS {
                assert_eq!(read[id], SaveValue::U32(value), "game {index}, {id}");
            }
        }
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        for (index, stored, values) in ALL {
            let before = stored.save(values);
            let edits = FIELDS.map(|(id, value, _)| (id, SaveValue::U32(value)));
            assert_eq!(run(index, &before, &edits).unwrap(), before);
        }
    }

    // Stored zenny, its copy, and the checksum, at offsets typed from the sources.
    #[test]
    fn a_zenny_edit_writes_the_value_the_masked_copy_and_the_checksum() {
        let expected = [
            [0x21a4, 0x5d04],
            [0x299c, 0x60cc],
            [0x1bdc, 0x5028],
            [0x1bdc, 0x4fe8],
        ];
        for ((index, stored, values), [zenny, copy]) in ALL.into_iter().zip(expected) {
            let before = stored.save(values);
            let after = run(index, &before, &[("items.zenny", SaveValue::U32(1_001))]).unwrap();
            let sum = stored.position(stored.checksum) - stored.start;
            let changes = stored.changes(&before, &after);
            let outside: Vec<_> = changes
                .into_iter()
                .filter(|(at, _)| !(sum..sum + 4).contains(at))
                .collect();
            // 1,001 XOR 0x101 is 0x02e8.
            let moved = |offset| stored.position(offset) - stored.start;
            assert_eq!(
                outside,
                [(moved(zenny), 0xe9), (moved(copy), 0xe8)],
                "game {index}"
            );
            let values = test_values(schemas, index, &after);
            assert_eq!(values["items.zenny"], SaveValue::U32(1_001));
        }
    }

    #[test]
    fn other_edits_write_their_copies() {
        let cases: [(usize, &str, u32, &[usize]); 6] = [
            (0, "items.bug_frags", 26, &[0x21a8, 0x5d0c]),
            (1, "items.bug_frags", 26, &[0x29a0, 0x60d4]),
            (2, "items.bug_frags", 26, &[0x1be0, 0x5030]),
            (0, "mega_man.hp", 501, &[0x2150, 0x21c8]),
            (1, "mega_man.hp", 501, &[0x52e8]),
            (3, "mega_man.regular_memory", 11, &[0x4795]),
        ];
        for (case, id, value, offsets) in cases {
            let (index, stored, values) = ALL[case];
            let before = stored.save(values);
            let after = run(index, &before, &[(id, SaveValue::U32(value))]).unwrap();
            let changed: Vec<usize> = stored
                .changes(&before, &after)
                .into_iter()
                .map(|(at, _)| at)
                .collect();
            for &offset in offsets {
                let at = stored.position(offset) - stored.start;
                assert!(changed.contains(&at), "game {index}, {id}, {offset:#x}");
            }
            let checksum = stored.position(stored.checksum) - stored.start;
            let others = changed.iter().filter(|&&at| at / 4 != checksum / 4);
            assert_eq!(others.count(), offsets.len(), "game {index}, {id}");
        }
    }

    #[test]
    fn every_field_takes_its_limits_and_refuses_more() {
        for (index, stored, values) in ALL {
            let before = stored.save(values);
            for (id, _, maximum) in FIELDS {
                // Battle Network 4 leaves the first 4 MB out.
                let maximum = match (index, id) {
                    (INDEX_FOURTH, "mega_man.regular_memory") => 46,
                    _ => maximum,
                };
                let minimum = u32::from(id == "mega_man.hp");
                for value in [minimum, maximum] {
                    let after = run(index, &before, &[(id, SaveValue::U32(value))]).unwrap();
                    let read = test_values(schemas, index, &after);
                    assert_eq!(read[id], SaveValue::U32(value), "game {index}, {id}");
                }
                let above = [(id, SaveValue::U32(maximum + 1))];
                assert!(run(index, &before, &above).is_err(), "game {index}, {id}");
            }
            let below = [("mega_man.hp", SaveValue::U32(0))];
            assert!(run(index, &before, &below).is_err());
            let read_only = [("mega_man.maximum_hp", SaveValue::U32(700))];
            assert!(run(index, &before, &read_only).is_err());
        }
    }

    #[test]
    fn a_japanese_battle_network_4_save_subtracts_its_first_byte() {
        for addend in [0x16_u32, 0x22] {
            let japanese = Stored {
                addend: addend.wrapping_sub(0x33),
                ..RED_SUN
            };
            let before = japanese.save(FOURTH_VALUES);
            let after = run(INDEX_FOURTH, &before, &[("items.zenny", SaveValue::U32(2))]).unwrap();
            assert!(run(INDEX_FOURTH, &after, &[]).is_ok());
        }
    }

    #[test]
    fn bytes_past_the_image_and_the_padding_stay() {
        for (index, stored, values) in ALL {
            let mut before = stored.save(values);
            before[0x7fff] = 0x12;
            before.resize(0x10000, 0x34);
            let after = run(index, &before, &[("items.zenny", SaveValue::U32(2))]).unwrap();
            assert_eq!(after[0x7d14..], before[0x7d14..]);
            assert_ne!(after, before);
        }
    }

    #[test]
    fn refuses_blank_damaged_and_other_saves() {
        for fill in [0x00, 0xff, 0xa5] {
            for index in [INDEX_FOURTH, INDEX_FIFTH, INDEX_SIXTH] {
                assert!(run(index, &vec![fill; 0x8000], &[]).is_err(), "{fill:#x}");
            }
        }
        for (index, stored, values) in ALL {
            let mut damaged = stored.save(values);
            damaged[stored.start + 0x10] ^= 1;
            assert!(run(index, &damaged, &[]).is_err(), "game {index}");
            for other in [INDEX_FOURTH, INDEX_FIFTH, INDEX_SIXTH] {
                if other != index {
                    assert!(run(other, &stored.save(values), &[]).is_err());
                }
            }
        }
        // Team ProtoMan adds 0x72, so a Colonel title does not fit it.
        let wrong_version = Stored {
            addend: 0x72,
            ..COLONEL
        };
        assert!(run(INDEX_FIFTH, &wrong_version.save(FIFTH_VALUES), &[]).is_err());
        let odd_shift = Stored {
            shift: 0x42,
            ..RED_SUN
        };
        assert!(run(INDEX_FOURTH, &odd_shift.save(FOURTH_VALUES), &[]).is_err());
    }
}
