use super::playstation_card::{self, BLOCK_SIZE};
use super::rules::{ReadValue, Scalar, Store};
use super::*;

// Field offsets, the packed payload layout, preview copies, linked bytes, and the byte-sum
// checksum MUST follow this pinned layout.
// https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/chrono-cross/saveEditor
//
// Most game data is a stream of fixed-width values packed low bit first (the game's "compressed"
// form, `compressSteps` upstream), so each value sits at a constant bit position and is edited in
// place without unpacking the stream.
const PAYLOAD: usize = 0x5ac;
const CHECKSUM_END: usize = 0x1ff8;
const CHECKSUM_OFFSET: usize = 0x1ffc;

// Save file names without their two-letter card region prefix.
const RELEASES: [(&str, &str); 2] = [("usa", "SLUSP01041USCHRO"), ("japan", "SLPSP02364CHRONO")];

const CHARACTERS: [&str; 44] = [
    "Serge", "Kid", "Guile", "Norris", "Nikki", "Viper", "Riddel", "Karsh", "Zoah", "Marcy",
    "Korcha", "Luccia", "Poshul", "Razzly", "Zappa", "Orcha", "Radius", "Fargo", "Macha", "Glenn",
    "Leena", "Miki", "Harle", "Janice", "Draggy", "Starky", "Sprigg", "Mojo", "Turnip", "NeoFio",
    "Greco", "Skelly", "Funguy", "Irenes", "Mel", "Leah", "Van", "Sneff", "Steena", "Doc",
    "Grobyc", "Pierre", "Orlha", "Pip",
];

/// A per-character value: one `width`-bit entry per character from payload bit `first_bit`, and
/// the payload bit of the linked entry the editor keeps equal to it.
struct Stat {
    id: &'static str,
    label: &'static str,
    width: usize,
    first_bit: usize,
    linked_bit: usize,
    min: i64,
    max: i64,
}

impl Stat {
    const fn new(
        (id, label): (&'static str, &'static str),
        width: usize,
        [first_bit, linked_bit]: [usize; 2],
        [min, max]: [i64; 2],
    ) -> Self {
        Self {
            id,
            label,
            width,
            first_bit,
            linked_bit,
            min,
            max,
        }
    }
}

const CURRENT_HP_BIT: usize = 43_712;
const MAX_HP: Stat = Stat::new(("max_hp", "max HP"), 10, [44_152, 44_592], [1, 999]);
const STATS: [Stat; 6] = [
    Stat::new(("strength", "strength"), 7, [35_264, 35_572], [0, 99]),
    Stat::new(("accuracy", "accuracy"), 7, [36_188, 36_496], [0, 99]),
    Stat::new(("resistance", "resistance"), 7, [37_112, 37_420], [0, 99]),
    Stat::new(("agility", "agility"), 7, [38_036, 38_344], [0, 99]),
    Stat::new(("magic_power", "magic power"), 7, [38_960, 39_268], [0, 99]),
    Stat::new(
        ("magic_resistance", "magic resistance"),
        7,
        [39_884, 47_848],
        [0, 99],
    ),
];

/// 999:59:59 and 59 frames at 60 frames per second.
const MAX_PLAYTIME_FRAMES: i64 = 1000 * 60 * 60 * 60 - 1;

/// The masked little-endian word holding `width` payload bits from `bit` of the block at `base`.
fn packed(base: usize, bit: usize, width: usize) -> Scalar {
    Scalar {
        offset: base + PAYLOAD + bit / 8,
        storage: Storage::U32Le,
        mask: Some(((1 << width) - 1) << (bit % 8)),
    }
}

fn packed_field(id: String, label: String, source: &Scalar) -> FieldDefinition {
    let mut field = catalog_field(&id, &label, source.offset, source.storage);
    field.mask = source.mask;
    field
}

fn store(
    destination: Scalar,
    value: impl Fn(&[u8]) -> Result<i64> + Send + Sync + 'static,
) -> Store {
    Store {
        when: None,
        destination,
        value: ReadValue::new(value),
    }
}

fn character_fields(base: usize, index: usize, name: &str) -> Vec<FieldDefinition> {
    let entry = |first_bit: usize, width: usize| packed(base, first_bit + index * width, width);
    let linked_copy = |stat: &Stat| {
        let source = entry(stat.first_bit, stat.width);
        store(entry(stat.linked_bit, stat.width), move |bytes| {
            source.read(bytes)
        })
    };
    let current_hp = entry(CURRENT_HP_BIT, MAX_HP.width);
    let max_hp = entry(MAX_HP.first_bit, MAX_HP.width);
    let prefix = name.to_ascii_lowercase();
    let field = |id: &str, label: &str, source: &Scalar| {
        packed_field(
            format!("party.{prefix}.{id}"),
            format!("{name} {label}"),
            source,
        )
    };
    let current = field("hp", "current HP", &current_hp)
        .min(0)
        .max(MAX_HP.max)
        .description("Cannot be set above max HP.".into());
    let mut maximum = field(MAX_HP.id, MAX_HP.label, &max_hp)
        .min(MAX_HP.min)
        .max(MAX_HP.max);
    maximum.behavior.on_edit = vec![linked_copy(&MAX_HP)];
    let mut fields = vec![current, maximum];
    for stat in &STATS {
        let mut value = field(stat.id, stat.label, &entry(stat.first_bit, stat.width))
            .min(stat.min)
            .max(stat.max);
        value.behavior.on_edit = vec![linked_copy(stat)];
        fields.push(value);
    }
    fields
}

/// Keeps current HP at or below max HP: a lowered max HP lowers it, and a current HP edited above
/// max HP is refused. An HP already above max in the save is left alone.
///
/// MUST run after all field writes, so that both can rise in one edit, and before the checksum.
fn hp_rule(base: usize, index: usize, name: &'static str) -> Store {
    let entry = |first_bit: usize| packed(base, first_bit + index * MAX_HP.width, MAX_HP.width);
    let current_hp = entry(CURRENT_HP_BIT);
    let max_hp = entry(MAX_HP.first_bit);
    Store {
        when: None,
        destination: current_hp.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            let current = current_hp.read(bytes)?;
            let maximum = max_hp.read(bytes)?;
            if current <= maximum {
                return Ok(current);
            }
            if current != current_hp.read(original)? {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("chrono_cross_hp_above_max")
                        .with_message(format!("{name} current HP cannot be above max HP")),
                ));
            }
            let lowered = maximum < max_hp.read(original)?;
            Ok(if lowered { maximum } else { current })
        }),
    }
}

fn fields(base: usize) -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("gold", "Gold", base + 0x58c, Storage::U32Le)
            .min(0)
            .max(999_999_999)
            .copies(vec![base + 0x3b]),
        catalog_field(
            "playtime_frames",
            "Playtime frames",
            base + 0x588,
            Storage::U32Le,
        )
        .min(0)
        .max(MAX_PLAYTIME_FRAMES)
        .copies(vec![base + 0x37])
        .description("The game counts 60 frames per second.".into()),
    ];
    for (index, name) in CHARACTERS.iter().enumerate() {
        fields.extend(character_fields(base, index, name));
    }
    fields
}

fn integrity(game: &mut GameDefinition, base: usize) {
    playstation_card::integrity(
        game,
        base,
        &playstation_card::Integrity {
            code: "chrono_cross_checksum",
            message: "selected Chrono Cross block checksum is invalid",
            storage: Storage::U32Le,
            offsets: &[CHECKSUM_OFFSET],
            span: BLOCK_SIZE,
        },
        |_| true,
        |block| {
            block[..CHECKSUM_END]
                .iter()
                .map(|byte| u32::from(*byte))
                .sum()
        },
    );
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut games = Vec::new();
    for block in 1..=15 {
        let base = block * BLOCK_SIZE;
        for (region, product) in RELEASES {
            let mut game = playstation_card::definition(
                "chrono-cross",
                "Chrono Cross",
                region,
                product,
                block,
                1,
                fields(base),
            );
            for (index, name) in CHARACTERS.into_iter().enumerate() {
                game.runtime.after_edit.push(hp_rule(base, index, name));
            }
            integrity(&mut game, base);
            games.push(game);
        }
    }
    build(games, BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLOCK: usize = 2;
    const BASE: usize = BLOCK * BLOCK_SIZE;
    const ID: &str = "chrono-cross-usa-block-2";

    fn handler(id: &str) -> SchemaSaveHandler {
        schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == id)
            .expect("definition")
    }

    // Independent of the handler: the byte sum of the block up to 0x1ff8.
    fn seal(bytes: &mut [u8]) {
        let block = &mut bytes[BASE..BASE + BLOCK_SIZE];
        let sum: u32 = block[..0x1ff8].iter().map(|byte| u32::from(*byte)).sum();
        block[0x1ffc..].copy_from_slice(&sum.to_le_bytes());
    }

    // A patterned block, so a write that disturbs a neighboring packed value is visible.
    fn fixture(product: &str) -> Vec<u8> {
        let mut bytes = playstation_card::fixture(product, BLOCK);
        for offset in 0x200..0x1ff8 {
            bytes[BASE + offset] = (offset * 7 + 3) as u8;
        }
        seal(&mut bytes);
        bytes
    }

    fn with_hp(max: u32, current: u32) -> Vec<u8> {
        let mut bytes = fixture(RELEASES[0].1);
        for character in 0..44 {
            set_bits(&mut bytes, 44_152 + character * 10, 10, max);
            set_bits(&mut bytes, 43_712 + character * 10, 10, current);
        }
        seal(&mut bytes);
        bytes
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(ID.into()),
            rom_sha1: None,
        }
    }

    fn apply(
        handler: &SchemaSaveHandler,
        bytes: &[u8],
        edits: &[(&str, SaveValue)],
    ) -> Result<Vec<u8>> {
        let identity = handler.definitions()[0].identity.clone();
        let edits: Vec<_> = edits
            .iter()
            .map(|(field, value)| SaveEdit {
                field: (*field).into(),
                value: value.clone(),
            })
            .collect();
        handler
            .apply(&input(bytes), &identity, &edits, false)
            .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
    }

    fn value(bytes: &[u8], field: &str) -> u32 {
        let handler = handler(ID);
        let identity = handler.definitions()[0].identity.clone();
        let document = handler.parse(&input(bytes), &identity).expect("parse");
        match document
            .fields
            .iter()
            .find(|candidate| candidate.id == field)
            .expect("field")
            .value
        {
            SaveValue::U32(value) => value,
            ref other => panic!("unexpected value {other:?}"),
        }
    }

    fn number(field: &str, value: i64) -> (&str, SaveValue) {
        (field, SaveValue::U32(value as u32))
    }

    fn set_bits(bytes: &mut [u8], bit: usize, width: usize, value: u32) {
        for index in 0..width {
            let position = bit + index;
            let byte = &mut bytes[BASE + 0x5ac + position / 8];
            *byte &= !(1 << (position % 8));
            *byte |= (((value >> index) & 1) as u8) << (position % 8);
        }
    }

    type Packed = (&'static str, usize, usize, Option<usize>, i64, i64);

    // (field, payload bit, width, linked payload bit, min, max), derived by hand from the widths
    // and counts of the sections that precede each value in the pinned step table.
    const PACKED: [Packed; 14] = [
        ("party.serge.strength", 35_264, 7, Some(35_572), 0, 99),
        ("party.kid.strength", 35_271, 7, Some(35_579), 0, 99),
        ("party.pip.strength", 35_565, 7, Some(35_873), 0, 99),
        ("party.serge.accuracy", 36_188, 7, Some(36_496), 0, 99),
        ("party.serge.resistance", 37_112, 7, Some(37_420), 0, 99),
        ("party.serge.agility", 38_036, 7, Some(38_344), 0, 99),
        ("party.serge.magic_power", 38_960, 7, Some(39_268), 0, 99),
        (
            "party.serge.magic_resistance",
            39_884,
            7,
            Some(47_848),
            0,
            99,
        ),
        ("party.pip.magic_resistance", 40_185, 7, Some(48_149), 0, 99),
        ("party.serge.max_hp", 44_152, 10, Some(44_592), 1, 999),
        ("party.kid.max_hp", 44_162, 10, Some(44_602), 1, 999),
        ("party.pip.max_hp", 44_582, 10, Some(45_022), 1, 999),
        ("party.serge.hp", 43_712, 10, None, 0, 999),
        ("party.pip.hp", 44_142, 10, None, 0, 999),
    ];

    #[test]
    fn packed_edits_change_only_their_bits_linked_bits_and_the_checksum() {
        // Max HP 500 is neither limit, so both limits of every field change it; only a current HP
        // of 999 needs it raised.
        for (field, bit, width, linked, min, max) in PACKED {
            for new in [min, max] {
                let original = with_hp(if field.ends_with(".hp") { 999 } else { 500 }, 1);
                let edited = apply(&handler(ID), &original, &[number(field, new)]).expect(field);
                let mut expected = original.clone();
                set_bits(&mut expected, bit, width, new as u32);
                if let Some(linked) = linked {
                    set_bits(&mut expected, linked, width, new as u32);
                }
                seal(&mut expected);
                assert_eq!(edited, expected, "{field} = {new}");
                assert_eq!(i64::from(value(&edited, field)), new, "{field}");
            }
        }
    }

    #[test]
    fn preview_copies_follow_gold_and_playtime() {
        let original = fixture(RELEASES[0].1);
        for (field, offset, copy, max) in [
            ("gold", 0x58c, 0x3b, 999_999_999u32),
            ("playtime_frames", 0x588, 0x37, 215_999_999),
        ] {
            for new in [0, max] {
                let edited =
                    apply(&handler(ID), &original, &[number(field, new.into())]).expect(field);
                let mut expected = original.clone();
                for at in [offset, copy] {
                    expected[BASE + at..BASE + at + 4].copy_from_slice(&new.to_le_bytes());
                }
                seal(&mut expected);
                assert_eq!(edited, expected, "{field} = {new}");
            }
        }
    }

    #[test]
    fn hp_and_max_hp_rise_together_in_either_order() {
        let original = with_hp(500, 400);
        let hp = number("party.serge.hp", 800);
        let max = number("party.serge.max_hp", 900);
        let mut expected = original.clone();
        set_bits(&mut expected, 43_712, 10, 800);
        set_bits(&mut expected, 44_152, 10, 900);
        set_bits(&mut expected, 44_592, 10, 900);
        seal(&mut expected);
        for edits in [[hp.clone(), max.clone()], [max, hp]] {
            let edited = apply(&handler(ID), &original, &edits).expect("edit");
            assert_eq!(edited, expected, "{edits:?}");
        }
    }

    #[test]
    fn lowering_max_hp_lowers_only_that_characters_current_hp() {
        // The second save already has current HP above max HP.
        for original in [with_hp(500, 400), with_hp(300, 400)] {
            let edited = apply(
                &handler(ID),
                &original,
                &[number("party.serge.max_hp", 100)],
            )
            .expect("edit");
            assert_eq!(value(&edited, "party.serge.hp"), 100);
            assert_eq!(value(&edited, "party.kid.hp"), 400);
        }
    }

    #[test]
    fn current_hp_above_the_resulting_max_is_refused() {
        let original = with_hp(500, 400);
        let max = number("party.serge.max_hp", 800);
        let hp = number("party.serge.hp", 801);
        for edits in [
            vec![number("party.serge.hp", 501)],
            vec![hp.clone(), max.clone()],
            vec![max, hp],
        ] {
            let error = apply(&handler(ID), &original, &edits).expect_err("above max");
            assert!(
                error
                    .to_string()
                    .contains("Serge current HP cannot be above max HP"),
                "{error}"
            );
        }
    }

    #[test]
    fn an_hp_already_above_max_survives_other_edits() {
        let original = with_hp(100, 400);
        for edit in [
            number("gold", 5),
            number("party.serge.strength", 5),
            number("party.serge.max_hp", 200),
            number("party.serge.max_hp", 100),
            number("party.serge.hp", 400),
        ] {
            let edited = apply(&handler(ID), &original, std::slice::from_ref(&edit)).expect("edit");
            assert_eq!(value(&edited, "party.serge.hp"), 400, "{edit:?}");
            assert_eq!(value(&edited, "party.kid.hp"), 400, "{edit:?}");
        }
    }

    #[test]
    fn every_field_accepts_its_limits_and_rejects_values_past_them() {
        let original = with_hp(999, 1);
        let handler = handler(ID);
        let identity = handler.definitions()[0].identity.clone();
        let document = handler.parse(&input(&original), &identity).expect("parse");
        assert_eq!(document.fields.len(), 2 + 44 * 8);
        let ids: std::collections::BTreeSet<_> =
            document.fields.iter().map(|field| &field.id).collect();
        assert_eq!(ids.len(), document.fields.len());
        for field in &document.fields {
            let limit = match field.id.rsplit('.').next().expect("name") {
                "gold" => (0, 999_999_999),
                "playtime_frames" => (0, 215_999_999),
                "max_hp" => (1, 999),
                "hp" => (0, 999),
                _ => (0, 99),
            };
            let try_value = |new: i64| apply(&handler, &original, &[number(&field.id, new)]);
            for new in [limit.0, limit.1] {
                try_value(new).expect(&field.id);
            }
            assert!(try_value(limit.1 + 1).is_err(), "{}", field.id);
            if limit.0 > 0 {
                assert!(try_value(limit.0 - 1).is_err(), "{}", field.id);
            }
        }
    }

    #[test]
    fn noops_are_byte_identical_and_bad_checksums_are_refused() {
        let mut original = fixture(RELEASES[0].1);
        for (field, bit, width, linked, _, _) in PACKED {
            let new = if field.ends_with("hp") { 7 } else { 42 };
            set_bits(&mut original, bit, width, new);
            if let Some(linked) = linked {
                set_bits(&mut original, linked, width, new);
            }
        }
        seal(&mut original);
        for (field, ..) in PACKED {
            let same = i64::from(value(&original, field));
            let edited = apply(&handler(ID), &original, &[number(field, same)]);
            assert_eq!(edited.expect(field), original, "{field}");
        }
        assert_eq!(apply(&handler(ID), &original, &[]).expect("noop"), original);

        for offset in [BASE + 0x16e4, BASE + 0x1ffc] {
            let mut corrupted = original.clone();
            corrupted[offset] ^= 1;
            assert!(
                apply(&handler(ID), &corrupted, &[number("gold", 1)]).is_err(),
                "{offset:#x}"
            );
        }
    }

    #[test]
    fn recognizes_only_its_own_allocated_save() {
        for (region, product) in RELEASES {
            let id = format!("chrono-cross-{region}-block-{BLOCK}");
            let recognized = |bytes: &[u8]| {
                matches!(
                    handler(&id)
                        .recognize(&SaveDetectionInput {
                            bytes: bytes.to_vec(),
                            selected_game: Some(id.clone()),
                            rom_sha1: None,
                        })
                        .outcome,
                    SaveRecognitionOutcome::Recognized { .. }
                )
            };
            let original = fixture(product);
            assert!(recognized(&original), "{region}");

            let mut deleted = original.clone();
            deleted[BLOCK * 0x80] = 0xa1;
            let other_product = fixture("SLUS-00000OTHER");
            let other_region = fixture(RELEASES[usize::from(region == "usa")].1);
            for (case, bytes) in [
                ("deleted", deleted),
                ("empty", vec![0; original.len()]),
                ("wrong size", original[..original.len() - 1].to_vec()),
                ("wrong product", other_product),
                ("wrong region", other_region),
            ] {
                assert!(!recognized(&bytes), "{region} {case}");
            }
        }
    }
}
