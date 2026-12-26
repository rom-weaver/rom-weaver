use super::rules::Check;
use super::*;

// Serials, alphabet, flag bits, lives range, and key MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/gex-64-enter-the-gecko/saveEditor
// Each note stores the game's password as 18 letter indexes of 5 bits each.
// The key is the first 8 of those 90 bits. The other 82 are XORed with it.
const SLOTS: usize = 16;
const NOTE_SIZE: usize = 0x100;
const SAVE_SIZE: usize = SLOTS * NOTE_SIZE;
const SAVE_FORMAT: &str = "n64_controller_pak_32k";
const LETTERS: usize = 18;
const LETTER_BITS: usize = 5;
/// The key byte and the XORed bytes. Only the top 2 bits of the last one reach a letter.
const PASSWORD_BYTES: usize = 12;
const PADDING_BITS: usize = PASSWORD_BYTES * 8 - LETTERS * LETTER_BITS;
/// Bits of a letter byte above the letter itself, all zero in a valid note.
const HIGH_BITS: usize = 8 - LETTER_BITS;
/// The bytes after the password. They hold the high bits that the padding bits cannot.
const HIGH_TAIL: std::ops::Range<usize> = PASSWORD_BYTES..LETTERS;
const WIDE_BYTES: usize = size_of::<u128>();
const LAST_BYTE: usize = PASSWORD_BYTES - 1;
/// Bit 7 of the last byte is the lowest lives bit; bit 6 is padding.
const LAST_DATA_MASK: u8 = 0x80;
const LIVES: usize = 0xa;
const LIVES_MASK: u32 = 0x3f80;
const MAX_LIVES: i64 = 99;

const REGIONS: [(&str, &str, &str); 2] = [("europe", "Europe", "NX2P"), ("usa", "USA", "NX2E")];

// Level name and its number of red remotes, in flag order.
const LEVELS: [(&str, usize); 14] = [
    ("Out of Toon", 3),
    ("Smellraiser", 3),
    ("Gecques Cousteau", 3),
    ("Frankensteinfeld", 3),
    ("www.dotcom.com", 2),
    ("Mao Tse Tongue", 2),
    ("The Umpire Strikes Out", 2),
    ("Pangaea 90210", 2),
    ("Fine Tooning", 2),
    ("This Old Cave", 3),
    ("Honey I Shrunk the Gecko", 3),
    ("Pain in the Asteroids", 3),
    ("Samurai Night Fever", 3),
    ("No Weddings and a Funeral", 1),
];

// Bonus levels, then bosses, in flag order.
const GOLD_REMOTES: [&str; 11] = [
    "Aztec 2 Step",
    "Thursday the 12th",
    "In Drag Net",
    "The Spy Who Loved Himself",
    "Lizard in a China Shop",
    "Bugged Out",
    "Chips and Dips",
    "Gilligex Isle",
    "Mooshoo Pork",
    "Gexzilla vs. Mecharez",
    "Channel Z",
];

/// Every remote as `(flag, id, label)`, grouped by level and then the gold remotes. `flag` is the
/// stored position: all red remotes come first, then the silver pairs, then the gold remotes.
fn remotes() -> Vec<(usize, String, String)> {
    let mut red_flag = 0;
    let mut silver_flag = LEVELS.iter().map(|(_, count)| count).sum::<usize>();
    let mut remotes = Vec::new();
    for (name, count) in LEVELS {
        let level = id_part(name);
        for number in 1..=count {
            remotes.push((
                red_flag,
                format!("{level}.red_remote_{number}"),
                format!("{name}: Red Remote {number}"),
            ));
            red_flag += 1;
        }
        for (kind, title) in [("hidden", "Hidden"), ("reward", "Reward")] {
            remotes.push((
                silver_flag,
                format!("{level}.{kind}_remote"),
                format!("{name}: {title} Silver Remote"),
            ));
            silver_flag += 1;
        }
    }
    // The gold flags start where the silver flags end.
    for (flag, name) in (silver_flag..).zip(GOLD_REMOTES) {
        remotes.push((
            flag,
            format!("gold_remotes.{}", id_part(name)),
            format!("{name}: Gold Remote"),
        ));
    }
    remotes
}

/// XORs the data bits after the key byte with the key. Applying it twice restores the input.
fn xor_with_key(password: &mut [u8]) {
    let key = password[0];
    for byte in &mut password[1..LAST_BYTE] {
        *byte ^= key;
    }
    password[LAST_BYTE] ^= key & 0xc0;
}

/// Replaces a note's letters with the password bytes, key first. Bits above each letter move after
/// the data. Any note survives [`encode_note`], and a bad letter fails [`key_check`].
fn decode_note(note: &mut [u8]) {
    let (mut bits, mut high) = (0u128, 0u128);
    for letter in &note[..LETTERS] {
        bits = bits << LETTER_BITS | u128::from(*letter & ((1 << LETTER_BITS) - 1));
        high = high << HIGH_BITS | u128::from(*letter >> LETTER_BITS);
    }
    let tail_bits = HIGH_TAIL.len() * 8;
    let password = bits << PADDING_BITS | high >> tail_bits;
    note[..PASSWORD_BYTES].copy_from_slice(&password.to_be_bytes()[WIDE_BYTES - PASSWORD_BYTES..]);
    note[HIGH_TAIL].copy_from_slice(&high.to_be_bytes()[WIDE_BYTES - HIGH_TAIL.len()..]);
    xor_with_key(&mut note[..PASSWORD_BYTES]);
}

fn encode_note(note: &mut [u8]) {
    xor_with_key(&mut note[..PASSWORD_BYTES]);
    let mut wide = [0; WIDE_BYTES];
    wide[WIDE_BYTES - PASSWORD_BYTES..].copy_from_slice(&note[..PASSWORD_BYTES]);
    let password = u128::from_be_bytes(wide);
    let mut wide = [0; WIDE_BYTES];
    wide[WIDE_BYTES - HIGH_TAIL.len()..].copy_from_slice(&note[HIGH_TAIL]);
    let tail_bits = HIGH_TAIL.len() * 8;
    let high = (password & ((1 << PADDING_BITS) - 1)) << tail_bits | u128::from_be_bytes(wide);
    let bits = password >> PADDING_BITS;
    for (index, letter) in note[..LETTERS].iter_mut().enumerate() {
        let rest = LETTERS - 1 - index;
        let low = (bits >> (rest * LETTER_BITS)) as u8 & ((1 << LETTER_BITS) - 1);
        let top = (high >> (rest * HIGH_BITS)) as u8 & ((1 << HIGH_BITS) - 1);
        *letter = top << LETTER_BITS | low;
    }
}

fn decode(bytes: &mut [u8]) {
    bytes.chunks_exact_mut(NOTE_SIZE).for_each(decode_note);
}

fn encode(bytes: &mut [u8]) {
    bytes.chunks_exact_mut(NOTE_SIZE).for_each(encode_note);
}

/// The number of set bits in the plain data. It is the only checksum.
fn key(note: &[u8]) -> u8 {
    let data: u32 = note[1..LAST_BYTE]
        .iter()
        .map(|byte| byte.count_ones())
        .sum();
    (data + (note[LAST_BYTE] & LAST_DATA_MASK).count_ones()) as u8
}

fn key_check(base: usize) -> Check {
    Check::new(
        "save_checksum_mismatch",
        "A Gex 64 password checksum or letter is invalid.",
        move |bytes| {
            let note = &bytes[base..base + NOTE_SIZE];
            let has_bad_letter = note[LAST_BYTE] & ((1 << PADDING_BITS) - 1) != 0
                || note[HIGH_TAIL].iter().any(|byte| *byte != 0);
            note[0] == key(note) && !has_bad_letter
        },
    )
}

fn slot_fields(slot: OccupiedSlot, remotes: &[(usize, String, String)]) -> Vec<FieldDefinition> {
    let lives = slot
        .field("progress.lives", "Lives", (LIVES, Storage::U16Be))
        .mask(LIVES_MASK)
        .min(1)
        .max(MAX_LIVES);
    let flags = remotes.iter().map(|(flag, id, label)| {
        // Flags run from bit 7 of byte 1 downwards.
        slot.bit_field(id, label, (1 + flag / 8, 7 - (flag % 8) as u8))
    });
    std::iter::once(lives).chain(flags).collect()
}

fn slots() -> Vec<OccupiedSlot> {
    (0..SLOTS)
        .map(|index| OccupiedSlot {
            base: index * NOTE_SIZE,
            number: index + 1,
            size: NOTE_SIZE,
        })
        .collect()
}

fn fields() -> Vec<FieldDefinition> {
    let remotes = remotes();
    slots()
        .into_iter()
        .flat_map(|slot| slot_fields(slot, &remotes))
        .collect()
}

fn game(region: &(&str, &str, &str)) -> GameDefinition {
    let (id, name, serial) = region;
    let slots = slots();
    let mut checks: Vec<Check> = slots.iter().map(|slot| key_check(slot.base)).collect();
    checks.push(Check::new(
        "save_slots_empty",
        "The Gex 64 save has no occupied slot.",
        |bytes| bytes.iter().any(|byte| *byte != 0),
    ));
    GameDefinition {
        description: "Edits the lives and the red, silver, and gold remotes of each save note in a Controller Pak or a raw note image, and repairs the password checksum. Slots are the notes of the game in note table order. The game derives remote totals and unlocked levels from the flags. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
            codec: Some(runtime::ByteCodec {
                region: 0..SAVE_SIZE,
                decode,
                encode,
            }),
            verifies_checksums: true,
            checks,
            after_edit: slots
                .iter()
                .map(|slot| {
                    let base = slot.base;
                    byte_store(base, None, move |bytes| {
                        i64::from(key(&bytes[base..base + NOTE_SIZE]))
                    })
                })
                .collect(),
            controller_pak: Some((*serial).into()),
            controller_pak_slots: Some(runtime::PakSlots {
                note_size: NOTE_SIZE,
                skip_other_sizes: false,
            }),
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("gex-64-enter-the-gecko-controller-pak-{id}"),
            format!("Gex 64: Enter the Gecko (Controller Pak, {name})"),
            "nintendo-64".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // The region note serial identifies the game, so a pak is recognized unselected.
    build_shared_fields(
        REGIONS.iter().map(game).collect(),
        BTreeMap::new(),
        false,
        &|_| fields(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::test_support::{game_pak, pak};

    const ALPHABET: &str = "BCDFGHJKLMNPQRSTVWXYZ23456789>/!";
    const USA: usize = 1;
    /// Published cheat passwords the game accepts.
    const ALL_REMOTES_99_LIVES: &str = "M758FQRW3J58FQRW4!";
    const ALL_REMOTES_5_LIVES: &str = "MX68KQ>Y3S68KQ>YW8";
    const ALL_REMOTES_127_LIVES: &str = "NJ4N>P2S274N>P2S28";

    fn note(password: &str) -> Vec<u8> {
        let mut note: Vec<u8> = password
            .chars()
            .map(|letter| ALPHABET.find(letter).unwrap() as u8)
            .collect();
        note.resize(NOTE_SIZE, 0);
        note
    }

    /// A new game with four lives, as in a Game Tools Collection sample save.
    fn fresh() -> Vec<u8> {
        note("BGBVDBLCBGBVDBLCBQ")
    }

    fn raw(notes: &[Vec<u8>]) -> Vec<u8> {
        let mut bytes: Vec<u8> = notes.concat();
        bytes.resize(SAVE_SIZE, 0);
        bytes
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("gex-64-enter-the-gecko-controller-pak-usa".into()),
            rom_sha1: None,
        }
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, USA, &input(bytes.to_vec()), edits)
    }

    fn fields(bytes: &[u8]) -> Result<Vec<SaveField>> {
        let (handler, game) = test_handler(schemas, USA);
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

    #[test]
    fn published_passwords_pass_the_checksum_and_decode_their_stated_effect() {
        for (password, lives) in [
            (ALL_REMOTES_99_LIVES, 99),
            (ALL_REMOTES_5_LIVES, 5),
            (ALL_REMOTES_127_LIVES, 127),
        ] {
            let bytes = raw(&[note(password)]);
            let fields = fields(&bytes).unwrap();
            assert_eq!(fields.len(), 75, "{password}");
            assert_eq!(
                value(&bytes, "slot_1.progress.lives"),
                SaveValue::U32(lives)
            );
            assert!(
                fields
                    .iter()
                    .filter(|field| field.id != "slot_1.progress.lives")
                    .all(|field| field.value == SaveValue::Bool(true)),
                "{password}"
            );
        }
    }

    /// Writes the 99 lives password from a fresh game.
    #[test]
    fn setting_every_field_writes_the_published_password() {
        let bytes = raw(&[fresh()]);
        let ids: Vec<String> = fields(&bytes)
            .unwrap()
            .into_iter()
            .map(|field| field.id)
            .collect();
        let edits: Vec<(&str, SaveValue)> = ids
            .iter()
            .map(|id| {
                let value = if id == "slot_1.progress.lives" {
                    SaveValue::U32(99)
                } else {
                    SaveValue::Bool(true)
                };
                (id.as_str(), value)
            })
            .collect();
        assert_eq!(
            run(&bytes, &edits).unwrap(),
            raw(&[note(ALL_REMOTES_99_LIVES)])
        );
    }

    /// The note the game stores for plain password bytes: key first, the rest XORed with it.
    fn stored_note(plain: [u8; 12]) -> Vec<u8> {
        let bits: String = plain
            .iter()
            .enumerate()
            .map(|(index, byte)| {
                let key = if index == 0 { 0 } else { plain[0] };
                format!("{:08b}", byte ^ key)
            })
            .collect();
        let mut note: Vec<u8> = (0..18)
            .map(|letter| u8::from_str_radix(&bits[letter * 5..letter * 5 + 5], 2).unwrap())
            .collect();
        // The XOR leaves the 6 unused bits of the last byte, which no letter reads.
        note.resize(NOTE_SIZE, 0);
        note
    }

    #[test]
    fn fields_read_their_stored_bits() {
        // Field, byte, bit of the plain password, typed from the upstream template.
        const TABLE: [(&str, usize, u8); 16] = [
            ("out_of_toon.red_remote_1", 0x1, 7),
            ("www_dotcom_com.red_remote_2", 0x2, 2),
            ("mao_tse_tongue.red_remote_1", 0x2, 1),
            ("this_old_cave.red_remote_3", 0x4, 7),
            ("samurai_night_fever.red_remote_3", 0x5, 6),
            ("no_weddings_and_a_funeral.red_remote_1", 0x5, 5),
            ("out_of_toon.hidden_remote", 0x5, 4),
            ("out_of_toon.reward_remote", 0x5, 3),
            ("gecques_cousteau.reward_remote", 0x6, 7),
            ("honey_i_shrunk_the_gecko.reward_remote", 0x8, 7),
            ("no_weddings_and_a_funeral.reward_remote", 0x8, 1),
            ("gold_remotes.aztec_2_step", 0x8, 0),
            ("gold_remotes.thursday_the_12th", 0x9, 7),
            ("gold_remotes.gilligex_isle", 0x9, 1),
            ("gold_remotes.gexzilla_vs_mecharez", 0xa, 7),
            ("gold_remotes.channel_z", 0xa, 6),
        ];
        // Key 1, no remotes, and 4 lives.
        const FRESH_PLAIN: [u8; 12] = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0];
        assert_eq!(stored_note(FRESH_PLAIN), fresh());
        let bytes = raw(&[fresh()]);
        for (id, offset, bit) in TABLE {
            let id = format!("slot_1.{id}");
            let set = run(&bytes, &[(&id, SaveValue::Bool(true))]).unwrap();
            assert_eq!(value(&set, &id), SaveValue::Bool(true), "{id}");
            let mut plain = FRESH_PLAIN;
            plain[offset] |= 1 << bit;
            plain[0] += 1;
            assert_eq!(set, raw(&[stored_note(plain)]), "{id}");
            let cleared = run(&set, &[(&id, SaveValue::Bool(false))]).unwrap();
            assert_eq!(cleared, bytes, "{id}");
        }
    }

    #[test]
    fn lives_round_trip_within_limits() {
        let bytes = raw(&[fresh()]);
        assert_eq!(value(&bytes, "slot_1.progress.lives"), SaveValue::U32(4));
        for lives in [1, 99] {
            let set = run(&bytes, &[("slot_1.progress.lives", SaveValue::U32(lives))]).unwrap();
            assert_eq!(value(&set, "slot_1.progress.lives"), SaveValue::U32(lives));
        }
        for lives in [0, 100] {
            assert!(run(&bytes, &[("slot_1.progress.lives", SaveValue::U32(lives))]).is_err());
        }
    }

    #[test]
    fn pak_edits_change_only_the_edited_note() {
        for (index, serial) in ["NX2P", "NX2E"].into_iter().enumerate() {
            let mut first = fresh();
            first[0x80] = 0x5a;
            let notes = [first, note(ALL_REMOTES_127_LIVES)].concat();
            let original = game_pak(serial, &[20, 21], &notes);
            let (_, game) = test_handler(schemas, index);
            let input = SaveDetectionInput {
                selected_game: Some(game.id),
                ..input(original.clone())
            };
            assert_eq!(test_run(schemas, index, &input, &[]).unwrap(), original);
            let edits = [("slot_1.progress.lives", SaveValue::U32(50))];
            let edited = test_run(schemas, index, &input, &edits).unwrap();
            assert!(
                changed_offsets(&original, &edited)
                    .iter()
                    .all(|offset| (20 * 0x100..20 * 0x100 + LETTERS).contains(offset)),
                "{serial}"
            );
            assert_ne!(edited, original);
        }
    }

    #[test]
    fn an_edit_keeps_the_padding_bit_of_another_note() {
        let mut other = fresh();
        other[LETTERS - 1] ^= 1;
        let bytes = raw(&[fresh(), other.clone()]);
        let edited = run(&bytes, &[("slot_1.progress.lives", SaveValue::U32(50))]).unwrap();
        assert_eq!(edited[NOTE_SIZE..2 * NOTE_SIZE], other);
    }

    #[test]
    fn decoding_then_encoding_restores_any_note() {
        // A letter outside the alphabet at each end, one that leaves the other letters zero, and all of them.
        let mut notes: Vec<Vec<u8>> = [(0, 32), (LETTERS - 1, 0xff), (5, 0x41)]
            .map(|(offset, letter)| {
                let mut bad = fresh();
                bad[offset] = letter;
                bad
            })
            .into();
        let mut lone = vec![0; NOTE_SIZE];
        lone[0] = 32;
        notes.extend([lone, vec![0xff; NOTE_SIZE], fresh()]);
        for original in notes {
            let mut bytes = original.clone();
            decode(&mut bytes);
            encode(&mut bytes);
            assert_eq!(bytes, original);
        }
    }

    #[test]
    fn damaged_missing_and_wrong_saves_are_rejected() {
        let good = raw(&[fresh()]);
        for (offset, byte) in [(0, 0x1f), (5, 1), (0, 32), (17, 0xff)] {
            let mut damaged = good.clone();
            damaged[offset] = byte;
            assert_eq!(
                test_error_code(run(&damaged, &[])),
                "save_checksum_mismatch",
                "{offset}"
            );
        }
        let mut bad_tail = vec![0; NOTE_SIZE];
        bad_tail[17] = 32;
        let damaged = raw(&[fresh(), bad_tail]);
        assert_eq!(
            test_error_code(run(&damaged, &[])),
            "save_checksum_mismatch"
        );
        assert_eq!(
            test_error_code(run(&vec![0; SAVE_SIZE], &[])),
            "save_slots_empty"
        );
        for size in [NOTE_SIZE, SAVE_SIZE - 1, SAVE_SIZE + 1] {
            assert_eq!(
                test_error_code(run(&vec![0; size], &[])),
                "save_wrong_size",
                "{size}"
            );
        }
        assert_eq!(
            test_error_code(run(&pak(&[("OTHR", &[9])]), &[])),
            "save_note_missing"
        );
        assert_eq!(
            test_error_code(run(&game_pak("NX2P", &[20], &fresh()), &[])),
            "save_note_missing"
        );
        assert_eq!(
            test_error_code(run(&pak(&[("NX2E", &[20, 21])]), &[])),
            "save_wrong_size"
        );
    }
}
