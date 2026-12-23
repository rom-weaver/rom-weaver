use super::rules::Check;
use super::*;

// The note serials, letter alphabet, flag bits, lives range, and popcount key MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/gex-64-enter-the-gecko/saveEditor
// Each note stores the game's password as 18 letter indexes. Its 90 bits are a key byte, then 10 bytes and 2 bits XORed with the key.
// The key is the number of set bits in the plain data, so it is the only checksum. Remote totals are not stored.
const SLOTS: usize = 16;
const NOTE_SIZE: usize = 0x100;
const SAVE_SIZE: usize = SLOTS * NOTE_SIZE;
const SAVE_FORMAT: &str = "n64_controller_pak_32k";
const LETTERS: usize = 18;
const LETTER_BITS: usize = 5;
/// The key byte and the XORed bytes. Only the top 2 bits of the last one reach a letter.
const PASSWORD_BYTES: usize = 12;
const LAST_BYTE: usize = PASSWORD_BYTES - 1;
/// Bit 7 of the last byte is the lowest lives bit; bit 6 is padding.
const LAST_DATA_MASK: u8 = 0x80;
const LIVES: usize = 0xa;
const LIVES_MASK: u32 = 0x3f80;
const MAX_LIVES: i64 = 99;

const REGIONS: [(&str, &str, &str); 2] = [("europe", "Europe", "NX2P"), ("usa", "USA", "NX2E")];

// Level name and its number of red remotes, in flag order.
const LEVELS: [(&str, &str, usize); 14] = [
    ("out_of_toon", "Out of Toon", 3),
    ("smellraiser", "Smellraiser", 3),
    ("gecques_cousteau", "Gecques Cousteau", 3),
    ("frankensteinfeld", "Frankensteinfeld", 3),
    ("www_dotcom_com", "www.dotcom.com", 2),
    ("mao_tse_tongue", "Mao Tse Tongue", 2),
    ("the_umpire_strikes_out", "The Umpire Strikes Out", 2),
    ("pangaea_90210", "Pangaea 90210", 2),
    ("fine_tooning", "Fine Tooning", 2),
    ("this_old_cave", "This Old Cave", 3),
    ("honey_i_shrunk_the_gecko", "Honey I Shrunk the Gecko", 3),
    ("pain_in_the_asteroids", "Pain in the Asteroids", 3),
    ("samurai_night_fever", "Samurai Night Fever", 3),
    ("no_weddings_and_a_funeral", "No Weddings and a Funeral", 1),
];

// Bonus levels, then bosses, in flag order.
const GOLD_REMOTES: [(&str, &str); 11] = [
    ("aztec_2_step", "Aztec 2 Step"),
    ("thursday_the_12th", "Thursday the 12th"),
    ("in_drag_net", "In Drag Net"),
    ("the_spy_who_loved_himself", "The Spy Who Loved Himself"),
    ("lizard_in_a_china_shop", "Lizard in a China Shop"),
    ("bugged_out", "Bugged Out"),
    ("chips_and_dips", "Chips and Dips"),
    ("gilligex_isle", "Gilligex Isle"),
    ("mooshoo_pork", "Mooshoo Pork"),
    ("gexzilla_vs_mecharez", "Gexzilla vs. Mecharez"),
    ("channel_z", "Channel Z"),
];

/// Every remote flag as `(id, label)`, in the order the flags are stored.
fn remotes() -> Vec<(String, String)> {
    let red = LEVELS.iter().flat_map(|(id, name, count)| {
        (1..=*count).map(move |number| {
            (
                format!("{id}_red_remote_{number}"),
                format!("{name}: Red Remote {number}"),
            )
        })
    });
    let silver = LEVELS.iter().flat_map(|(id, name, _)| {
        [("hidden", "Hidden"), ("reward", "Reward")].map(|(kind, title)| {
            (
                format!("{id}_{kind}_remote"),
                format!("{name}: {title} Silver Remote"),
            )
        })
    });
    let gold = GOLD_REMOTES
        .iter()
        .map(|(id, name)| (format!("{id}_gold_remote"), format!("{name}: Gold Remote")));
    red.chain(silver).chain(gold).collect()
}

/// Replaces a note's letters with the password bytes, key first. Letters outside the alphabet leave a nonzero tail that fails the check.
fn decode_note(note: &mut [u8]) {
    if note[..LETTERS]
        .iter()
        .any(|letter| *letter >= 1 << LETTER_BITS)
    {
        note[PASSWORD_BYTES..LETTERS].fill(0xff);
        return;
    }
    let bits = note[..LETTERS].iter().fold(0u128, |bits, letter| {
        bits << LETTER_BITS | u128::from(*letter)
    });
    let padded = bits << (PASSWORD_BYTES * 8 - LETTERS * LETTER_BITS);
    let mut password = [0; PASSWORD_BYTES];
    password.copy_from_slice(&padded.to_be_bytes()[16 - PASSWORD_BYTES..]);
    let key = password[0];
    for byte in &mut password[1..LAST_BYTE] {
        *byte ^= key;
    }
    password[LAST_BYTE] ^= key & 0xc0;
    note[..PASSWORD_BYTES].copy_from_slice(&password);
    note[PASSWORD_BYTES..LETTERS].fill(0);
}

fn encode_note(note: &mut [u8]) {
    let key = note[0];
    let mut wide = [0; 16];
    wide[16 - PASSWORD_BYTES..].copy_from_slice(&note[..PASSWORD_BYTES]);
    for byte in &mut wide[16 - PASSWORD_BYTES + 1..] {
        *byte ^= key;
    }
    let bits = u128::from_be_bytes(wide) >> (PASSWORD_BYTES * 8 - LETTERS * LETTER_BITS);
    for (index, letter) in note[..LETTERS].iter_mut().enumerate() {
        let shift = (LETTERS - 1 - index) * LETTER_BITS;
        *letter = (bits >> shift) as u8 & ((1 << LETTER_BITS) - 1);
    }
}

fn decode(bytes: &mut [u8]) {
    bytes.chunks_exact_mut(NOTE_SIZE).for_each(decode_note);
}

fn encode(bytes: &mut [u8]) {
    bytes.chunks_exact_mut(NOTE_SIZE).for_each(encode_note);
}

/// The key of a decoded note.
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
            note[0] == key(note) && note[PASSWORD_BYTES..LETTERS] == [0; LETTERS - PASSWORD_BYTES]
        },
    )
}

fn slot_fields(slot: OccupiedSlot, remotes: &[(String, String)]) -> Vec<FieldDefinition> {
    let lives = slot
        .field("lives", "Lives", (LIVES, Storage::U16Be))
        .mask(LIVES_MASK)
        .min(1)
        .max(MAX_LIVES);
    let flags = remotes.iter().enumerate().map(|(index, (id, label))| {
        // Flags run from bit 7 of byte 1 downwards.
        slot.bit_field(id, label, (1 + index / 8, 7 - (index % 8) as u8))
    });
    std::iter::once(lives).chain(flags).collect()
}

fn game(region: &(&str, &str, &str)) -> GameDefinition {
    let (id, name, serial) = region;
    let remotes = remotes();
    let slots: Vec<OccupiedSlot> = (0..SLOTS)
        .map(|index| OccupiedSlot {
            base: index * NOTE_SIZE,
            number: index + 1,
            size: NOTE_SIZE,
        })
        .collect();
    let mut checks: Vec<Check> = slots.iter().map(|slot| key_check(slot.base)).collect();
    checks.push(Check::new(
        "save_slots_empty",
        "The Gex 64 save has no occupied slot.",
        |bytes| bytes.iter().any(|byte| *byte != 0),
    ));
    GameDefinition {
        fields: slots
            .iter()
            .flat_map(|slot| slot_fields(*slot, &remotes))
            .collect(),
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
    build(REGIONS.iter().map(game).collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};

    const ALPHABET: &str = "BCDFGHJKLMNPQRSTVWXYZ23456789>/!";
    const USA: usize = 1;
    /// Published cheat passwords the game accepts, not produced by this code.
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

    /// A pak holding a foreign note and then one page per Gex 64 note.
    fn pak_with(serial: &str, notes: &[Vec<u8>]) -> Vec<u8> {
        let pages: Vec<[usize; 1]> = (0..notes.len()).map(|index| [20 + index]).collect();
        let mut entries: Vec<(&str, &[usize])> = vec![("OTHR", &[9])];
        entries.extend(pages.iter().map(|page| (serial, page.as_slice())));
        let empty = pak(&entries);
        let found = ControllerPakNote::find_all(&empty, serial).unwrap();
        ControllerPakNote::write_all(&found, &empty, &notes.concat()).unwrap()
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

    fn error_code(bytes: &[u8]) -> String {
        match run(bytes, &[]) {
            Err(RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
            other => panic!("expected a validation code error, got {other:?}"),
        }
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
            assert_eq!(value(&bytes, "slot_1.lives"), SaveValue::U32(lives));
            assert!(
                fields
                    .iter()
                    .filter(|field| field.id != "slot_1.lives")
                    .all(|field| field.value == SaveValue::Bool(true)),
                "{password}"
            );
        }
    }

    /// Writes the 99 lives password from a fresh game, which proves the writer against the game's own letters.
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
                let value = if id == "slot_1.lives" {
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

    #[test]
    fn fields_read_their_stored_bits() {
        // Field, byte, bit of the decoded password, typed from the upstream template.
        const TABLE: [(&str, usize, u8); 16] = [
            ("out_of_toon_red_remote_1", 0x1, 7),
            ("www_dotcom_com_red_remote_2", 0x2, 2),
            ("mao_tse_tongue_red_remote_1", 0x2, 1),
            ("this_old_cave_red_remote_3", 0x4, 7),
            ("samurai_night_fever_red_remote_3", 0x5, 6),
            ("no_weddings_and_a_funeral_red_remote_1", 0x5, 5),
            ("out_of_toon_hidden_remote", 0x5, 4),
            ("out_of_toon_reward_remote", 0x5, 3),
            ("gecques_cousteau_reward_remote", 0x6, 7),
            ("honey_i_shrunk_the_gecko_reward_remote", 0x8, 7),
            ("no_weddings_and_a_funeral_reward_remote", 0x8, 1),
            ("aztec_2_step_gold_remote", 0x8, 0),
            ("thursday_the_12th_gold_remote", 0x9, 7),
            ("gilligex_isle_gold_remote", 0x9, 1),
            ("gexzilla_vs_mecharez_gold_remote", 0xa, 7),
            ("channel_z_gold_remote", 0xa, 6),
        ];
        let bytes = raw(&[fresh()]);
        for (id, offset, bit) in TABLE {
            let id = format!("slot_1.{id}");
            let set = run(&bytes, &[(&id, SaveValue::Bool(true))]).unwrap();
            assert_eq!(value(&set, &id), SaveValue::Bool(true), "{id}");
            let mut plain = set.clone();
            decode(&mut plain);
            let mut expected = bytes.clone();
            decode(&mut expected);
            expected[offset] |= 1 << bit;
            expected[0] += 1;
            assert_eq!(plain, expected, "{id}");
            let cleared = run(&set, &[(&id, SaveValue::Bool(false))]).unwrap();
            assert_eq!(cleared, bytes, "{id}");
        }
    }

    #[test]
    fn lives_round_trip_within_limits() {
        let bytes = raw(&[fresh()]);
        assert_eq!(value(&bytes, "slot_1.lives"), SaveValue::U32(4));
        for lives in [1, 99] {
            let set = run(&bytes, &[("slot_1.lives", SaveValue::U32(lives))]).unwrap();
            assert_eq!(value(&set, "slot_1.lives"), SaveValue::U32(lives));
        }
        for lives in [0, 100] {
            assert!(run(&bytes, &[("slot_1.lives", SaveValue::U32(lives))]).is_err());
        }
    }

    #[test]
    fn pak_edits_change_only_the_edited_note() {
        for (index, serial) in ["NX2P", "NX2E"].into_iter().enumerate() {
            let mut first = fresh();
            first[0x80] = 0x5a;
            let original = pak_with(serial, &[first, note(ALL_REMOTES_127_LIVES)]);
            let (_, game) = test_handler(schemas, index);
            let input = SaveDetectionInput {
                selected_game: Some(game.id),
                ..input(original.clone())
            };
            assert_eq!(test_run(schemas, index, &input, &[]).unwrap(), original);
            let edits = [("slot_1.lives", SaveValue::U32(50))];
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
        let edited = run(&bytes, &[("slot_1.lives", SaveValue::U32(50))]).unwrap();
        assert_eq!(edited[NOTE_SIZE..2 * NOTE_SIZE], other);
    }

    #[test]
    fn damaged_missing_and_wrong_saves_are_rejected() {
        let good = raw(&[fresh()]);
        for (offset, byte) in [(0, 0x1f), (5, 1), (0, 32), (17, 0xff)] {
            let mut damaged = good.clone();
            damaged[offset] = byte;
            assert_eq!(error_code(&damaged), "save_checksum_mismatch", "{offset}");
        }
        // Without the marker, a bad letter after the first 12 would read as an all-zero password.
        let mut bad_tail = vec![0; NOTE_SIZE];
        bad_tail[17] = 32;
        let damaged = raw(&[fresh(), bad_tail]);
        assert_eq!(error_code(&damaged), "save_checksum_mismatch");
        assert_eq!(error_code(&vec![0; SAVE_SIZE]), "save_slots_empty");
        for size in [NOTE_SIZE, SAVE_SIZE - 1, SAVE_SIZE + 1] {
            assert_eq!(error_code(&vec![0; size]), "save_wrong_size", "{size}");
        }
        assert_eq!(error_code(&pak(&[("OTHR", &[9])])), "save_note_missing");
        assert_eq!(
            error_code(&pak_with("NX2P", &[fresh()])),
            "save_note_missing"
        );
        assert_eq!(error_code(&pak(&[("NX2E", &[20, 21])])), "save_wrong_size");
    }
}
