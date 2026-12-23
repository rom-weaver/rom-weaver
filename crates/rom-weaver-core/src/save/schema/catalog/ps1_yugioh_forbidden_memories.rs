use super::super::crc16_ccitt;
use super::playstation_card::{self, BLOCK_SIZE};
use super::*;

// The persistent state, its two copies, and the seals MUST follow the game's own save code, read
// from the byte-matching decompilation of the retail executables (facts only; no code is copied).
// https://github.com/krystalgamer/memories-decomp/blob/364cba0e6cfb6718970b605383ddc8b9c2ddf26a/src/game/mem_card.h
// https://github.com/krystalgamer/memories-decomp/blob/364cba0e6cfb6718970b605383ddc8b9c2ddf26a/src/game/mem_card.c
// The state layout and seals agree with the MIT fm-save-editor:
// https://github.com/ShuaLyons/fm-save-editor/blob/0e06141d861de9f82ad50a97a644f77a283c05fa/app.js
const STATE_SIZE: usize = 0x680;
/// The game loads the first copy and falls back to the second when its seal fails.
const COPY_OFFSETS: [usize; 2] = [0x200, 0x200 + STATE_SIZE];
const LAYOUT_GROUP: &str = "state";

const DECK_OFFSET: usize = 0;
const DECK_SLOTS: usize = 40;
const TRUNK_OFFSET: usize = 0x50;
const CARD_COUNT: usize = 722;
const TRUNK_MAX: i64 = 250;
const STARCHIPS_OFFSET: usize = 0x5e0;
const STARCHIPS_MAX: i64 = 999_999;
const DECK_SLOT_DESCRIPTION: &str = "The game's deck builder allows at most 3 copies of a card and 1 of each Exodia piece. The editor does not enforce this.";

/// A sealed span of the state: a CRC-16 stored twice, and words generated from that CRC stored
/// backward from `last_word`. The game verifies only the words.
struct Region {
    start: usize,
    length: usize,
    crc_offset: usize,
    last_word: usize,
    words: usize,
}

const REGIONS: [Region; 3] = [
    Region {
        start: 0,
        length: 0x340,
        crc_offset: 0x37c,
        last_word: 0x378,
        words: 15,
    },
    Region {
        start: 0x380,
        length: 0x6c,
        crc_offset: 0x3fc,
        last_word: 0x3f8,
        words: 4,
    },
    Region {
        start: 0x400,
        length: 0x204,
        crc_offset: 0x604,
        last_word: 0x624,
        words: 8,
    },
];

const RELEASES: [(&str, &str); 7] = [
    ("usa", "SLUS-01411-YUGIOH"),
    ("europe", "SLES-03947-YUGIOH"),
    ("france", "SLES-03948-YUGIOH"),
    ("germany", "SLES-03949-YUGIOH"),
    ("italy", "SLES-03950-YUGIOH"),
    ("spain", "SLES-03951-YUGIOH"),
    ("japan", "SLPM-86398-YUGIOH"),
];

/// The game's mask word generator, seeded from a region's CRC.
fn mask_words(crc: u16) -> impl Iterator<Item = u32> {
    let seed = u32::from(crc) * 0x1_0001;
    let (mut low, mut high) = (seed, seed);
    std::iter::repeat_with(move || {
        let mut word = ((high << 31) | (low >> 1)) ^ (low << 12);
        high = (high << 1).wrapping_add(low & 1);
        word ^= word >> 20;
        low = word;
        word
    })
}

fn region_crc(state: &[u8], region: &Region) -> u16 {
    let span = &state[region.start..region.start + region.length];
    crc16_ccitt(0, span.iter().copied())
}

/// Whether every seal of the `STATE_SIZE` bytes matches. An all-zero state satisfies the seals
/// (a zero CRC yields zero words), so it is rejected.
fn sealed(state: &[u8]) -> bool {
    state.iter().any(|byte| *byte != 0)
        && REGIONS.iter().all(|region| {
            mask_words(region_crc(state, region))
                .take(region.words)
                .enumerate()
                .all(|(index, word)| {
                    let offset = region.last_word - index * 4;
                    state[offset..offset + 4] == word.to_le_bytes()
                })
        })
}

/// Seals the state at `offset` again after every edit.
fn reseal_after_edit(game: &mut GameDefinition, offset: usize) {
    for region in &REGIONS {
        let crc_of = move |bytes: &[u8]| region_crc(&bytes[offset..offset + STATE_SIZE], region);
        for copy in [0, 2] {
            playstation_card::store_checksum(
                game,
                offset + region.crc_offset + copy,
                Storage::U16Le,
                None,
                move |bytes| i64::from(crc_of(bytes)),
            );
        }
        for index in 0..region.words {
            playstation_card::store_checksum(
                game,
                offset + region.last_word - index * 4,
                Storage::U32Le,
                None,
                move |bytes| {
                    let word = mask_words(crc_of(bytes)).nth(index);
                    i64::from(word.expect("the generator never ends"))
                },
            );
        }
    }
}

fn integrity(game: &mut GameDefinition, base: usize) {
    let failure = runtime::Failure {
        code: "yugioh_forbidden_memories_seal".into(),
        message: "no copy of the selected Yu-Gi-Oh! Forbidden Memories save has a valid seal"
            .into(),
    };
    let primary = base + COPY_OFFSETS[0];
    game.runtime.verifies_checksums = true;
    reseal_after_edit(game, primary);

    let candidates = COPY_OFFSETS
        .map(|copy| layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: primary,
                physical_offset: base + copy,
                length: STATE_SIZE,
            }],
            predicates: vec![rules::Condition::new(move |bytes| {
                Ok(sealed(&bytes[base + copy..base + copy + STATE_SIZE]))
            })],
            ..Default::default()
        })
        .into();
    game.runtime.layout = Some(layout::Layout {
        groups: vec![layout::Group {
            id: LAYOUT_GROUP.into(),
            logical_offset: primary,
            logical_length: STATE_SIZE,
            copies: layout::Copies::Fixed { candidates },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::CloneSelectedToAll,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    });
    let outcome = |warning: &str| runtime::RecoveryOutcome {
        state: SaveIntegrityState::ValidWithWarnings,
        disable_editing: false,
        issue: None,
        warning: Some(warning.into()),
        field_warning: None,
        edit_error: None,
        parse_error: None,
        section_id: false,
    };
    game.runtime.recovery = Some(runtime::Recovery {
        no_valid: failure,
        incomplete: None,
        damaged: Some(outcome(
            "one save copy is damaged; an edit rewrites both copies from the valid one",
        )),
        differing: Some(outcome(
            "the two save copies differ; an edit rewrites both from the first",
        )),
        unrecoverable: None,
        active_group: false,
        zero_counter: false,
    });
}

fn fields(state: usize) -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field(
            "starchips",
            "Starchips",
            state + STARCHIPS_OFFSET,
            Storage::U32Le,
        )
        .min(0)
        .max(STARCHIPS_MAX),
    ];
    for slot in 0..DECK_SLOTS {
        let number = slot + 1;
        fields.push(
            catalog_field(
                &format!("deck_slot_{number:02}"),
                &format!("Deck slot {number} card number"),
                state + DECK_OFFSET + slot * 2,
                Storage::U16Le,
            )
            .min(1)
            .max(CARD_COUNT as i64)
            .description(DECK_SLOT_DESCRIPTION.into()),
        );
    }
    for card in 0..CARD_COUNT {
        let number = card + 1;
        fields.push(
            catalog_field(
                &format!("trunk_card_{number:03}"),
                &format!("Trunk copies of card {number}"),
                state + TRUNK_OFFSET + card,
                Storage::U8,
            )
            .min(0)
            .max(TRUNK_MAX),
        );
    }
    for field in &mut fields {
        field.behavior.group = Some(LAYOUT_GROUP.into());
    }
    fields
}

fn profile(block: usize, region: &str, product: &'static str) -> GameDefinition {
    let base = block * BLOCK_SIZE;
    let mut game = playstation_card::definition(
        "yugioh-forbidden-memories",
        "Yu-Gi-Oh! Forbidden Memories",
        region,
        product,
        block,
        1,
        fields(base + COPY_OFFSETS[0]),
    );
    integrity(&mut game, base);
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    (1..=15)
        .flat_map(|block| {
            let releases = RELEASES.map(|(region, product)| profile(block, region, product));
            build_releases(releases.into(), BTreeMap::new())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::playstation_card::edit;
    use super::*;

    const BLOCK: usize = 2;
    const BASE: usize = BLOCK * BLOCK_SIZE;

    /// Only the block 2 profile of `region`, so that one handler serves every edit of a test.
    fn handler(region: &str) -> SchemaSaveHandler {
        let (region, product) = RELEASES
            .into_iter()
            .find(|(name, _)| *name == region)
            .unwrap();
        build(vec![profile(BLOCK, region, product)], BTreeMap::new(), true).remove(0)
    }

    fn selected(handler: &SchemaSaveHandler, bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(handler.definitions()[0].identity.id.clone()),
            rom_sha1: None,
        }
    }

    /// Like `playstation_card::apply`, but on a handler that is already built.
    fn apply(
        handler: &SchemaSaveHandler,
        bytes: &[u8],
        edits: &[SaveEdit],
    ) -> crate::Result<Vec<u8>> {
        let identity = handler.definitions()[0].identity.clone();
        handler
            .apply(&selected(handler, bytes), &identity, edits, false)
            .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
    }

    fn seal(state: &mut [u8]) {
        for region in &REGIONS {
            let value = region_crc(state, region);
            for copy in [0, 2] {
                let offset = region.crc_offset + copy;
                state[offset..offset + 2].copy_from_slice(&value.to_le_bytes());
            }
            for (index, word) in mask_words(value).take(region.words).enumerate() {
                let offset = region.last_word - index * 4;
                state[offset..offset + 4].copy_from_slice(&word.to_le_bytes());
            }
        }
    }

    fn state_range(copy: usize) -> std::ops::Range<usize> {
        BASE + COPY_OFFSETS[copy]..BASE + COPY_OFFSETS[copy] + STATE_SIZE
    }

    /// A card with two identical sealed copies over a fixed byte pattern, one card in each
    /// deck slot, one copy of each trunk card, and 1000 starchips.
    fn fixture(product: &str) -> Vec<u8> {
        let mut bytes = playstation_card::fixture(product, BLOCK);
        let mut state: Vec<u8> = (0..STATE_SIZE).map(|i| (i * 7 + 3) as u8).collect();
        for slot in 0..DECK_SLOTS {
            state[slot * 2..slot * 2 + 2].copy_from_slice(&(slot as u16 + 1).to_le_bytes());
        }
        state[TRUNK_OFFSET..TRUNK_OFFSET + CARD_COUNT].fill(1);
        state[STARCHIPS_OFFSET..STARCHIPS_OFFSET + 4].copy_from_slice(&1000u32.to_le_bytes());
        seal(&mut state);
        for copy in 0..2 {
            bytes[state_range(copy)].copy_from_slice(&state);
        }
        bytes
    }

    fn fields_under_test() -> Vec<(String, usize, usize, u32, u32)> {
        let mut fields = vec![(
            "starchips".into(),
            STARCHIPS_OFFSET,
            4,
            0,
            STARCHIPS_MAX as u32,
        )];
        fields.extend(
            (0..DECK_SLOTS).map(|slot| (format!("deck_slot_{:02}", slot + 1), slot * 2, 2, 1, 722)),
        );
        fields.extend((0..CARD_COUNT).map(|card| {
            (
                format!("trunk_card_{:03}", card + 1),
                0x50 + card,
                1,
                0,
                250,
            )
        }));
        fields
    }

    // The expected words were computed with a separate Python implementation that also verifies
    // the seals of a game-made SLUS-01411 save.
    #[test]
    fn seals_match_independent_values() {
        let state = &fixture("SLUS-01411-YUGIOH")[state_range(0)];
        let word =
            |offset: usize| u32::from_le_bytes(state[offset..offset + 4].try_into().unwrap());
        assert_eq!(
            [0x37c, 0x3fc, 0x604].map(|offset| word(offset) as u16),
            [0xae43, 0x8875, 0xdbc9]
        );
        assert_eq!(
            [0x378, 0x340, 0x3f8, 0x3ec, 0x624, 0x608].map(word),
            [
                0xedc5_e9fd,
                0x130f_d1e8,
                0x9cbd_9df1,
                0xc576_4f06,
                0x7058_7ae1,
                0x56f2_554d
            ]
        );
    }

    /// `input` with every field's minimum or maximum in both copies, sealed again.
    fn with_limits(input: &[u8], use_max: bool) -> Vec<u8> {
        let mut bytes = input.to_vec();
        for copy in 0..2 {
            let state = &mut bytes[state_range(copy)];
            for (_, offset, width, min, max) in fields_under_test() {
                let value = if use_max { max } else { min };
                state[offset..offset + width].copy_from_slice(&value.to_le_bytes()[..width]);
            }
            seal(state);
        }
        bytes
    }

    #[test]
    fn every_field_edits_both_copies_and_nothing_else() {
        let usa = handler("usa");
        let input = fixture("SLUS-01411-YUGIOH");
        for use_max in [false, true] {
            let edits: Vec<_> = fields_under_test()
                .iter()
                .map(|(id, _, _, min, max)| edit(id, if use_max { *max } else { *min }))
                .collect();
            let output = apply(&usa, &input, &edits).unwrap();
            assert_eq!(output, with_limits(&input, use_max));
            assert_eq!(apply(&usa, &output, &edits).unwrap(), output);
        }
        assert_eq!(apply(&usa, &input, &[]).unwrap(), input);
    }

    #[test]
    fn values_past_each_limit_are_rejected() {
        let usa = handler("usa");
        let input = fixture("SLUS-01411-YUGIOH");
        for (id, _, _, min, max) in fields_under_test() {
            assert!(apply(&usa, &input, &[edit(&id, max + 1)]).is_err());
            if min > 0 {
                assert!(apply(&usa, &input, &[edit(&id, min - 1)]).is_err());
            }
        }
    }

    #[test]
    fn one_damaged_copy_is_recovered_from_the_other() {
        let input = fixture("SLUS-01411-YUGIOH");
        let edits = [edit("starchips", 5)];
        let usa = handler("usa");
        let expected = apply(&usa, &input, &edits).unwrap();
        for copy in 0..2 {
            for offset in [0, 0x340, 0x380, 0x3f8, 0x400, 0x624] {
                let mut damaged = input.clone();
                damaged[state_range(copy).start + offset] ^= 1;
                let output = apply(&usa, &damaged, &edits).unwrap();
                assert_eq!(output, expected, "copy {copy} damaged at {offset:x}");
                assert_eq!(apply(&usa, &damaged, &[]).unwrap(), damaged);
            }
        }
    }

    fn warnings(bytes: &[u8]) -> Vec<String> {
        let usa = handler("usa");
        let identity = usa.definitions()[0].identity.clone();
        usa.parse(&selected(&usa, bytes), &identity)
            .unwrap()
            .warnings
    }

    #[test]
    fn differing_valid_copies_take_the_first() {
        let mut input = fixture("SLUS-01411-YUGIOH");
        let backup = &mut input[state_range(1)];
        backup[TRUNK_OFFSET] = 9;
        seal(backup);
        assert!(warnings(&input)[0].contains("copies differ"));
        let output = apply(&handler("usa"), &input, &[edit("starchips", 5)]).unwrap();
        assert_eq!(output[state_range(0).start + TRUNK_OFFSET], 1);
        assert_eq!(output[state_range(0)], output[state_range(1)]);
    }

    // A zero CRC yields zero mask words, so only the all-zero guard rejects this copy.
    #[test]
    fn a_zeroed_first_copy_is_recovered_with_a_warning() {
        let input = fixture("SLUS-01411-YUGIOH");
        let mut zeroed = input.clone();
        zeroed[state_range(0)].fill(0);
        assert!(warnings(&input).is_empty());
        assert!(warnings(&zeroed)[0].contains("damaged"));
        let edits = [edit("starchips", 5)];
        let usa = handler("usa");
        assert_eq!(
            apply(&usa, &zeroed, &edits).unwrap(),
            apply(&usa, &input, &edits).unwrap()
        );
    }

    #[test]
    fn unproven_saves_are_refused() {
        let input = fixture("SLUS-01411-YUGIOH");
        let edits = [edit("starchips", 5)];
        let usa = handler("usa");
        let mut both_damaged = input.clone();
        both_damaged[state_range(0).start] ^= 1;
        both_damaged[state_range(1).start] ^= 1;
        assert!(matches!(
            usa.recognize(&selected(&usa, &both_damaged)).outcome,
            SaveRecognitionOutcome::Unsupported { .. }
        ));
        let mut deleted = input.clone();
        deleted[BLOCK * 0x80] = 0xa1;
        deleted[BLOCK * 0x80 + 0x7f] ^= 0x51 ^ 0xa1;
        let cases = [
            ("both copies damaged", both_damaged),
            ("deleted file", deleted),
            ("other product", fixture("SLUS-01412-YUGIOH")),
            ("other region", fixture("SLES-03947-YUGIOH")),
            ("options file", fixture("SLPMP86398-YUGIOH")),
            ("short card", input[..input.len() - 1].to_vec()),
        ];
        for (name, bytes) in cases {
            assert!(apply(&usa, &bytes, &edits).is_err(), "{name}");
        }
    }

    #[test]
    fn every_release_is_recognized_by_its_own_file_name() {
        let card_files = [
            ("usa", "BASLUS-01411-YUGIOH"),
            ("europe", "BESLES-03947-YUGIOH"),
            ("france", "BESLES-03948-YUGIOH"),
            ("germany", "BESLES-03949-YUGIOH"),
            ("italy", "BESLES-03950-YUGIOH"),
            ("spain", "BESLES-03951-YUGIOH"),
            ("japan", "BISLPM-86398-YUGIOH"),
        ];
        for (region, card_file) in card_files {
            let mut input = fixture(&card_file[2..]);
            let entry = &mut input[BLOCK * 0x80..(BLOCK + 1) * 0x80];
            entry[0x0a..0x0a + card_file.len()].copy_from_slice(card_file.as_bytes());
            entry[0x7f] = entry[..0x7f].iter().fold(0, |xor, byte| xor ^ byte);
            let output = apply(&handler(region), &input, &[edit("starchips", 5)]).unwrap();
            assert_eq!(
                output[state_range(0).start + STARCHIPS_OFFSET],
                5,
                "{region}"
            );
        }
    }
}
