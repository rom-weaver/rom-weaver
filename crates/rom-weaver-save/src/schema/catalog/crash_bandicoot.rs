use super::playstation_card::{self, BLOCK_SIZE};
use super::*;
use rules::{Check, Condition, ReadValue, Scalar, Store};

// Fields, linked writes and the checksum MUST follow this pinned game layout.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/crash-bandicoot/saveEditor
// Each extra icon frame moves the save data 0x80 bytes later.
// The completion text in the title frame stays at the block start.
const CHECKSUM: usize = 0x17c;
const CHECKED: std::ops::Range<usize> = 0x100..0x180;
const FRAME: usize = 0x80;
const TITLE_RATE: usize = 0x12;
const RATE_WORDS: usize = 6;
const LEVEL_COUNTER: usize = 0x104;
const GEM_FLAGS: usize = 0x11c;
const FLAG_SPAN: usize = 0x123 - GEM_FLAGS;
const MAX_LEVEL_COUNTER: i64 = 31;
const FULL_WIDTH_DIGIT_ZERO: u16 = 0x824f;
const FULL_WIDTH_PERCENT: u16 = 0x8193;
const FULL_WIDTH_CLOSE: u16 = 0x816a;
const RATE_DIVISOR: f64 = 88.0;
const RELEASES: [(&str, &str); 3] = [
    ("europe", "SCES-00344"),
    ("usa", "SCUS-94900"),
    ("japan", "SCPS-10031"),
];

/// The bonus-level key flags that the save preview counts.
const KEYS: [(&str, &str, usize, u8); 2] = [
    ("whole_dog", "Whole Dog key", 0x122, 4),
    ("fumbling_in_the_dark", "Fumbling in the Dark key", 0x121, 2),
];
/// Gem flags the game can award. Boss-level gem bits are not in this list; `LOCKED_GEMS` counts them toward the preview.
const GEMS: [(&str, &str, usize, u8); 24] = [
    ("n_sanity_beach", "N. Sanity Beach", 0x11c, 1),
    ("jungle_rollers", "Jungle Rollers", 0x11c, 2),
    ("the_great_gate", "The Great Gate", 0x11c, 3),
    ("boulders", "Boulders", 0x11c, 4),
    ("upstream", "Upstream", 0x11c, 5),
    ("rolling_stones", "Rolling Stones", 0x11c, 7),
    ("hog_wild", "Hog Wild", 0x11d, 0),
    ("native_fortress", "Native Fortress", 0x11d, 1),
    ("up_the_creek", "Up the Creek", 0x11d, 2),
    ("the_lost_city", "The Lost City", 0x11d, 4),
    ("temple_ruins", "Temple Ruins", 0x11d, 5),
    ("road_to_nowhere", "Road to Nowhere", 0x11d, 6),
    ("boulder_dash", "Boulder Dash", 0x11d, 7),
    ("sunset_vista", "Sunset Vista", 0x11e, 0),
    ("heavy_machinery", "Heavy Machinery", 0x11e, 2),
    ("cortex_power", "Cortex Power", 0x11e, 3),
    ("generator_room", "Generator Room", 0x11e, 4),
    ("toxic_waste", "Toxic Waste", 0x11e, 5),
    ("the_high_road", "The High Road", 0x11e, 7),
    ("slippery_climb", "Slippery Climb", 0x11f, 0),
    ("lights_out", "Lights Out", 0x11f, 1),
    ("jaws_of_darkness", "Jaws of Darkness", 0x11f, 2),
    ("castle_machinery", "Castle Machinery", 0x11f, 3),
    ("the_lab", "The Lab", 0x11f, 5),
];
/// Gem flags of the two bonus levels.
const BONUS_GEMS: [(&str, &str, usize, u8); 2] = [
    ("whole_dog", "Whole Dog", 0x122, 2),
    ("fumbling_in_the_dark", "Fumbling in the Dark", 0x121, 0),
];
/// Gem flags that count toward the preview but cannot be edited (boss levels).
const LOCKED_GEMS: [(usize, u8); 7] = [
    (0x11c, 6),
    (0x11d, 3),
    (0x11e, 1),
    (0x11e, 6),
    (0x11f, 4),
    (0x11f, 6),
    (0x11f, 7),
];

/// The sum-and-rotate checksum over the checked range with the stored checksum zeroed.
fn checksum(data: &[u8]) -> u32 {
    let stored = CHECKSUM - CHECKED.start..CHECKSUM - CHECKED.start + 4;
    data[CHECKED]
        .iter()
        .enumerate()
        .fold(0x1234_5678u32, |sum, (index, byte)| {
            let byte = if stored.contains(&index) { 0 } else { *byte };
            sum.wrapping_add(u32::from(byte)).rotate_left(3)
        })
}

fn flag_set(bytes: &[u8], data: usize, offset: usize, bit: u8) -> bool {
    bytes[data + offset] >> bit & 1 == 1
}

fn gem_count(bytes: &[u8], data: usize) -> i64 {
    let flags = GEMS
        .iter()
        .chain(&BONUS_GEMS)
        .map(|(_, _, offset, bit)| (*offset, *bit))
        .chain(LOCKED_GEMS);
    let count = flags
        .filter(|(offset, bit)| flag_set(bytes, data, *offset, *bit))
        .count();
    (count as i64).min(MAX_LEVEL_COUNTER)
}

fn key_count(bytes: &[u8], data: usize) -> i64 {
    KEYS.iter()
        .filter(|(_, _, offset, bit)| flag_set(bytes, data, *offset, *bit))
        .count() as i64
}

fn level_preview(bytes: &[u8], data: usize) -> i64 {
    i64::from(bytes[data + 0x100] & 0x1f)
}

/// The save title holds the completion percentage as text.
/// It has up to three full-width digits, a percent sign, and a closing mark.
/// Each is a big-endian Shift-JIS word.
fn rate_words(levels: i64, gems: i64, keys: i64) -> (usize, [u16; RATE_WORDS]) {
    let completed = ((levels - 1).min(28)) as f64;
    let mut percent = ((completed * 2.0 + gems as f64 + keys as f64 * 3.0) / RATE_DIVISOR) * 100.0;
    let mut words = [0u16; RATE_WORDS];
    let mut count = 0;
    for _ in 0..3 {
        let digit = (percent / 100.0).floor();
        if digit > 0.0 || count > 0 {
            words[count] = digit as u16 + FULL_WIDTH_DIGIT_ZERO;
            count += 1;
        }
        percent = (percent - digit * 100.0) * 10.0;
    }
    for (index, word) in [FULL_WIDTH_PERCENT, FULL_WIDTH_CLOSE, 0]
        .into_iter()
        .enumerate()
    {
        words[count + index] = word;
    }
    (count + 3, words)
}

fn progress_inputs(bytes: &[u8], data: usize) -> Vec<u8> {
    let mut inputs = bytes[data + LEVEL_COUNTER..data + LEVEL_COUNTER + 4].to_vec();
    inputs.extend_from_slice(&bytes[data + GEM_FLAGS..data + GEM_FLAGS + FLAG_SPAN]);
    inputs
}

/// Derived preview store.
/// An edit that changes the level counter, a gem, or a key recomputes it.
/// Otherwise the stored value is kept.
fn derived(
    data: usize,
    current: Scalar,
    compute: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
) -> Store {
    Store {
        when: None,
        destination: current.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            if progress_inputs(original, data) == progress_inputs(bytes, data) {
                current.read(bytes)
            } else {
                Ok(compute(bytes))
            }
        }),
    }
}

fn preview_stores(game: &mut GameDefinition, base: usize, data: usize) {
    let scalar = |offset: usize, storage: Storage, mask: Option<u32>| Scalar {
        offset,
        storage,
        mask,
    };
    let counter = scalar(data + LEVEL_COUNTER, Storage::U32Le, None);
    let mut stores = vec![
        derived(
            data,
            scalar(data + 0x100, Storage::U16Le, Some(0x1f)),
            move |bytes| {
                counter
                    .read(bytes)
                    .map_or(0, |value| value & MAX_LEVEL_COUNTER)
            },
        ),
        derived(
            data,
            scalar(data + 0x100, Storage::U16Le, Some(0x3e0)),
            move |bytes| gem_count(bytes, data),
        ),
        derived(
            data,
            scalar(data + 0x101, Storage::U8, Some(0x0c)),
            move |bytes| key_count(bytes, data),
        ),
    ];
    for index in 0..RATE_WORDS {
        let destination = scalar(base + TITLE_RATE + index * 2, Storage::U16Be, None);
        stores.push(derived(data, destination.clone(), move |bytes| {
            let (written, words) = rate_words(
                level_preview(bytes, data),
                gem_count(bytes, data),
                key_count(bytes, data),
            );
            if index < written {
                i64::from(words[index])
            } else {
                destination.read(bytes).unwrap_or(0)
            }
        }));
    }
    game.runtime.after_edit.extend(stores);
}

fn flag(id: &str, label: &str, data: usize, (offset, bit): (usize, u8)) -> FieldDefinition {
    catalog_field(id, label, data + offset, Storage::Bit).bit(bit)
}

fn fields(data: usize) -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field(
            "level_counter",
            "Level progress counter",
            data + LEVEL_COUNTER,
            Storage::U32Le,
        )
        .min(1)
        .max(MAX_LEVEL_COUNTER)
        .description("One more than the number of completed levels in story order.".into()),
    ];
    for (id, label, offset, bit) in GEMS.iter().chain(&BONUS_GEMS) {
        fields.push(flag(
            &format!("gem.{id}"),
            &format!("{label} gem"),
            data,
            (*offset, *bit),
        ));
    }
    for (id, label, offset, bit) in KEYS {
        fields.push(flag(&format!("key.{id}"), label, data, (offset, bit)));
    }
    for (id, label, offset) in [
        ("options.effects_volume", "Effects volume", 0x114),
        ("options.music_volume", "Music volume", 0x118),
    ] {
        fields.push(catalog_field(id, label, data + offset, Storage::U32Le));
    }
    fields
}

fn icon_frames_check(base: usize, frames: usize) -> Check {
    Check {
        when: None,
        assert: Condition::new(move |bytes| Ok(usize::from(bytes[base + 2]) == 0x10 + frames)),
        code: "crash_bandicoot_icon_frames".into(),
        message: "selected Crash Bandicoot block has a different icon frame count".into(),
        section_id: None,
        warning: None,
    }
}

fn data_offset(block: usize, frames: usize) -> usize {
    block * BLOCK_SIZE + (frames - 1) * FRAME
}

fn profile(region: &str, product: &'static str, block: usize, frames: usize) -> GameDefinition {
    let base = block * BLOCK_SIZE;
    let data = data_offset(block, frames);
    let mut game = playstation_card::definition(
        "crash-bandicoot",
        "Crash Bandicoot",
        region,
        product,
        block,
        1,
        Vec::new(),
    );
    game.id = format!("{}-icons-{frames}", game.id);
    if let Some(variant) = &mut game.variant {
        variant.label = format!("{}, {frames} icon frames", variant.label);
        game.name = format!("{} ({})", variant.game, variant.label);
    }
    playstation_card::register_check(&mut game, icon_frames_check(base, frames));
    preview_stores(&mut game, base, data);
    playstation_card::integrity(
        &mut game,
        data,
        &playstation_card::Integrity {
            code: "crash_bandicoot_checksum",
            message: "selected Crash Bandicoot block checksum is invalid",
            storage: Storage::U32Le,
            offsets: &[CHECKSUM],
            span: CHECKED.end,
        },
        |_| true,
        checksum,
    );
    game
}

/// The icon frame count moves the fields, so only releases share a list.
fn block_profiles(block: usize) -> Vec<SchemaSaveHandler> {
    let variants: Vec<_> = RELEASES
        .iter()
        .flat_map(|&release| (1..=3).map(move |frames| (release, frames)))
        .collect();
    let games = variants
        .iter()
        .map(|&((region, product), frames)| (frames, profile(region, product, block, frames)))
        .collect();
    build_keyed_fields(games, BTreeMap::new(), true, &|index| {
        fields(data_offset(block, variants[index].1))
    })
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    (1..=playstation_card::BLOCKS)
        .flat_map(block_profiles)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::ps1_action_support::*;
    use super::*;

    const BLOCK: usize = 5;
    const BASE: usize = BLOCK * BLOCK_SIZE;
    const PRODUCT: &str = "SCUS-94900";

    fn game(frames: usize) -> GameDefinition {
        let mut game = profile("usa", PRODUCT, BLOCK, frames);
        game.fields = fields(data(frames));
        game
    }

    fn data(frames: usize) -> usize {
        BASE + (frames - 1) * FRAME
    }

    /// The same checksum with explicit 32-bit masking instead of `rotate_left`.
    fn expected_checksum(bytes: &[u8], frames: usize) -> u32 {
        let start = data(frames);
        let stored = CHECKSUM - CHECKED.start;
        let mut sum = 0x1234_5678u64;
        for index in 0..CHECKED.len() {
            let byte = if (stored..stored + 4).contains(&index) {
                0
            } else {
                u64::from(bytes[start + CHECKED.start + index])
            };
            sum = (sum + byte) & 0xffff_ffff;
            sum = ((sum << 3) | (sum >> 29)) & 0xffff_ffff;
        }
        sum as u32
    }

    fn seal(bytes: &mut [u8], frames: usize) {
        let checksum = expected_checksum(bytes, frames);
        let at = data(frames) + CHECKSUM;
        bytes[at..at + 4].copy_from_slice(&checksum.to_le_bytes());
    }

    /// Level counter 5, gems at bits 1, 3 and 0x11d bit 4 plus the Whole Dog gem, one key, and the
    /// matching 17% title text.
    fn template(frames: usize) -> Vec<u8> {
        let d = data(frames);
        let mut bytes = playstation_card::fixture(PRODUCT, BLOCK);
        bytes[BASE + 2] = 0x10 + frames as u8;
        lcg_fill(&mut bytes[d + 0x100..d + 0x180], 0x5eed);
        bytes[d + LEVEL_COUNTER..d + LEVEL_COUNTER + 4].copy_from_slice(&5u32.to_le_bytes());
        bytes[d + 0x100..d + 0x102].copy_from_slice(&0x0485u16.to_le_bytes());
        bytes[d + 0x11c..d + 0x123].copy_from_slice(&[0x0a, 0x10, 0, 0, 0x55, 0x04, 0x04]);
        for (index, word) in [0x8250u16, 0x8256, 0x8193, 0x816a, 0, 0x1234]
            .iter()
            .enumerate()
        {
            bytes[BASE + 0x12 + index * 2..BASE + 0x14 + index * 2]
                .copy_from_slice(&word.to_be_bytes());
        }
        seal(&mut bytes, frames);
        bytes
    }

    fn run(frames: usize, bytes: &[u8], edits: &[SaveEdit]) -> rom_weaver_core::Result<Vec<u8>> {
        let game = game(frames);
        let handler = handler(&game);
        let identity = handler.definitions().remove(0).identity;
        handler
            .apply(
                &input(bytes.to_vec(), &identity.id),
                &identity,
                edits,
                false,
            )
            .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
    }

    fn set(field: &str, value: u32) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value: SaveValue::U32(value),
        }
    }

    #[test]
    fn checksum_matches_hand_worked_vectors_and_ignores_outside_bytes() {
        let mut bytes = playstation_card::fixture(PRODUCT, BLOCK);
        lcg_fill(&mut bytes[BASE + 0x100..BASE + 0x180], 9);
        let block = |bytes: &[u8]| checksum(&bytes[BASE..BASE + 0x180]);
        assert_eq!(block(&bytes), expected_checksum(&bytes, 1));
        let sealed = block(&bytes);
        bytes[BASE + CHECKSUM] ^= 0xff;
        bytes[BASE + 0x17f] ^= 0xff;
        assert_eq!(block(&bytes), sealed, "the stored checksum is excluded");
        bytes[BASE + 0x100] ^= 1;
        assert_ne!(block(&bytes), sealed);
        assert_eq!(block(&bytes), expected_checksum(&bytes, 1));
        assert_eq!(
            block(&vec![0; BASE + 0x180]),
            0x1234_5678,
            "128 steps rotate the seed by 384 bits, twelve full turns"
        );
        let mut first = vec![0; BASE + 0x180];
        first[BASE + 0x100] = 1;
        assert_eq!(
            block(&first),
            0x1234_5679,
            "the first byte is rotated back to place"
        );
    }

    #[test]
    fn completion_text_follows_the_percentage() {
        // Hand-worked: ((levels - 1, at most 28) * 2 + gems + keys * 3) / 88 as full-width digits in Shift-JIS.
        for ((levels, gems, keys), expected) in [
            ((5, 4, 1), vec![0x8250, 0x8256]),
            ((10, 4, 1), vec![0x8251, 0x8257]),
            ((1, 0, 1), vec![0x8252]),
            ((1, 0, 0), vec![]),
            ((29, 26, 2), vec![0x8250, 0x824f, 0x824f]),
        ] {
            let (written, words) = rate_words(levels, gems, keys);
            let mut text = expected.clone();
            text.extend([FULL_WIDTH_PERCENT, FULL_WIDTH_CLOSE, 0]);
            assert_eq!(&words[..written], &text[..], "{levels} {gems} {keys}");
        }
    }

    #[test]
    fn loads_every_icon_frame_layout_without_changing_bytes() {
        for frames in 1..=3 {
            let bytes = template(frames);
            assert_eq!(run(frames, &bytes, &[]).unwrap(), bytes, "{frames}");
            let fields = parse_fields(&game(frames), &bytes);
            let value = |id: &str| {
                fields
                    .iter()
                    .find(|field| field.id == id)
                    .unwrap()
                    .value
                    .clone()
            };
            assert_eq!(value("level_counter"), SaveValue::U32(5));
            assert_eq!(value("gem.n_sanity_beach"), SaveValue::Bool(true));
            assert_eq!(value("gem.jungle_rollers"), SaveValue::Bool(false));
            assert_eq!(value("key.fumbling_in_the_dark"), SaveValue::Bool(true));
            for other in (1..=3).filter(|other| *other != frames) {
                assert!(run(other, &bytes, &[]).is_err(), "{frames} read as {other}");
            }
        }
    }

    #[test]
    fn level_edit_updates_the_preview_text_and_checksum() {
        let frames = 2;
        let d = data(frames);
        let bytes = template(frames);
        let after = run(frames, &bytes, &[set("level_counter", 10)]).unwrap();
        assert_eq!(after[d + LEVEL_COUNTER], 10);
        assert_eq!(after[d + 0x100..d + 0x102], 0x048au16.to_le_bytes());
        let words = [0x8251u16, 0x8257, 0x8193, 0x816a, 0, 0x1234];
        for (index, word) in words.iter().enumerate() {
            assert_eq!(
                after[BASE + 0x12 + index * 2..BASE + 0x14 + index * 2],
                word.to_be_bytes()
            );
        }
        assert_eq!(
            after[d + CHECKSUM..d + CHECKSUM + 4],
            expected_checksum(&after, frames).to_le_bytes()
        );
        // A shorter text leaves the words after its terminator alone.
        let shorter = run(frames, &bytes, &[set("level_counter", 1)]).unwrap();
        assert_eq!(
            shorter[BASE + 0x12..BASE + 0x1a],
            [0x82, 0x56, 0x81, 0x93, 0x81, 0x6a, 0, 0]
        );
        assert_eq!(
            shorter[BASE + 0x1a..BASE + 0x1e],
            bytes[BASE + 0x1a..BASE + 0x1e]
        );
    }

    #[test]
    fn every_edit_changes_only_its_field_and_derived_bytes() {
        let frames = 3;
        let d = data(frames);
        let template = template(frames);
        let edits = edit_each_field(&game(frames), &template);
        assert_eq!(edits.len(), 1 + 26 + 2 + 2);
        let original = parse_fields(&game(frames), &template);
        for edit in edits {
            assert!(
                edit.stray.iter().all(|index| {
                    (d + 0x100..d + 0x102).contains(index)
                        || (BASE + 0x12..BASE + 0x1e).contains(index)
                        || (d + CHECKSUM..d + CHECKSUM + 4).contains(index)
                }),
                "{}: {:x?}",
                edit.id,
                edit.stray
            );
            assert_only_changed(&edit, &original, &[]);
            assert_eq!(
                edit.after[d + CHECKSUM..d + CHECKSUM + 4],
                expected_checksum(&edit.after, frames).to_le_bytes(),
                "{}",
                edit.id
            );
        }
    }

    #[test]
    fn gem_and_key_edits_recount_the_preview() {
        let frames = 1;
        let d = data(frames);
        let template = template(frames);
        let gem = |id: &str| SaveEdit {
            field: id.into(),
            value: SaveValue::Bool(true),
        };
        let after = run(
            frames,
            &template,
            &[
                gem("gem.hog_wild"),
                gem("gem.the_lab"),
                gem("key.whole_dog"),
            ],
        )
        .unwrap();
        // Six gems at bits 5..9 and two keys at bits 10..11 of the level preview word.
        assert_eq!(
            after[d + 0x100..d + 0x102],
            (5u16 | 6 << 5 | 2 << 10).to_le_bytes()
        );
    }

    #[test]
    fn rejects_bad_sizes_garbage_damage_and_out_of_range_values() {
        let frames = 1;
        let template = template(frames);
        assert!(run(frames, &template[..template.len() - 1], &[]).is_err());
        let mut longer = template.clone();
        longer.push(0);
        assert!(run(frames, &longer, &[]).is_err());
        let mut garbage = vec![0; template.len()];
        lcg_fill(&mut garbage, 3);
        assert!(run(frames, &garbage, &[]).is_err());
        for offset in [0x100, 0x17b, CHECKSUM, 0x17f] {
            let mut bytes = template.clone();
            bytes[data(frames) + offset] ^= 1;
            assert!(
                run(frames, &bytes, &[]).is_err(),
                "accepted damage at {offset:x}"
            );
        }
        for value in [0, 32] {
            assert!(run(frames, &template, &[set("level_counter", value)]).is_err());
        }
    }
}
