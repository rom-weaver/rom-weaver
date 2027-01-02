use super::playstation_card::{self, BLOCK_SIZE};
use super::*;
use rules::{Check, Condition};

// Fields, preview copies and both checksums MUST follow this pinned game layout. Party, inventory,
// artes, titles, cooking and monster-book data of the upstream template are not covered.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/tales-of-phantasia/saveEditor
const PRODUCT: &str = "SLPSP01770";
/// The directory file name continues with `.TOP.<slot>` after the 12-byte product name.
const SLOT_NAME: &[u8] = b".TOP.";
const SLOT_NAME_OFFSET: usize = 0x16;
const PREVIEW_CHECKSUM: usize = 0x5fc;
const PREVIEW_RANGE: std::ops::Range<usize> = 0x400..PREVIEW_CHECKSUM;
const SAVE_CHECKSUM: usize = 0x1ffc;
const MAX_PLAYTIME_TICKS: i64 = 215_999_999;

/// The additive checksum of `range` as the game stores it.
fn sum(block: &[u8], range: std::ops::Range<usize>) -> u32 {
    block[range].iter().map(|byte| u32::from(*byte)).sum()
}

fn slot_name_check(block: usize) -> Check {
    Check {
        when: None,
        assert: Condition::new(move |bytes| {
            let start = block * 0x80 + SLOT_NAME_OFFSET;
            Ok(bytes[start..start + SLOT_NAME.len()] == *SLOT_NAME)
        }),
        code: "tales_of_phantasia_slot_name".into(),
        message: "selected block is not a Tales of Phantasia save slot file".into(),
        section_id: None,
        warning: None,
    }
}

fn flag(id: &str, label: &str, offset: usize, bit: u8) -> FieldDefinition {
    catalog_field(id, label, offset, Storage::Bit).bit(bit)
}

fn byte(id: &str, label: &str, offset: usize) -> FieldDefinition {
    catalog_field(id, label, offset, Storage::U8)
}

fn button_choices() -> Vec<FieldChoice> {
    choices(&[
        ("L2", 0x1),
        ("R2", 0x2),
        ("L1", 0x4),
        ("R1", 0x8),
        ("Triangle", 0x10),
        ("Circle", 0x20),
        ("Cross", 0x40),
        ("Square", 0x80),
    ])
}

fn fields(base: usize) -> Vec<FieldDefinition> {
    let at = |offset: usize| base + offset;
    let mut fields = vec![
        flag("mode.new_game_plus", "New Game +", at(0x1351), 0).copies(vec![at(0x1a24), at(0x529)]),
        catalog_field("gald", "Gald", at(0xb14), Storage::U32Le)
            .max(9_999_999)
            .copies(vec![at(0x50c)]),
        catalog_field("max_hits", "Max hits", at(0x11d4), Storage::U32Le)
            .max(99_999)
            .copies(vec![at(0x514)]),
        catalog_field("playtime_ticks", "Play time", at(0x11cc), Storage::U32Le)
            .max(MAX_PLAYTIME_TICKS)
            .description("Sixtieths of a second.".into())
            .copies(vec![at(0x508)]),
        catalog_field(
            "remaining_steps",
            "Remaining steps",
            at(0x11e4),
            Storage::U16Le,
        )
        .description("A battle occurs when it reaches 0.".into()),
        catalog_field(
            "distance_traveled",
            "Distance traveled",
            at(0x175c),
            Storage::U32Le,
        ),
        catalog_field(
            "groovy_arche_high_score",
            "GROOVY Arche high score",
            at(0x1308),
            Storage::U32Le,
        )
        .max(9_999_999),
        byte("options.message_speed", "Message speed", at(0x1601))
            .min(1)
            .max(5),
        byte("options.vibration", "Controller vibration", at(0x1600))
            .choices(choices(&[("Off", 0), ("On", 1)])),
        flag("options.stereo", "Stereo sound", at(0x1618), 0),
        flag(
            "options.battle_voiceovers",
            "Battle voiceovers",
            at(0x1618),
            1,
        ),
        flag(
            "options.event_voiceovers",
            "Event voiceovers",
            at(0x1618),
            2,
        ),
        byte(
            "options.menu_character_display",
            "Menu character display",
            at(0x162f),
        )
        .choices(choices(&[("Sprite", 0), ("Portrait", 1)])),
        flag(
            "options.world_map_overlay_opaque",
            "Opaque world map 3D overlay",
            at(0x1603),
            0,
        ),
        byte("options.battle_rank", "Battle rank", at(0x1602)).choices(choices(&[
            ("Normal", 0),
            ("Hard", 1),
            ("Mania", 2),
        ])),
        flag("options.enemy_check", "Enemy check", at(0x1604), 0),
        flag("options.target_check", "Target check", at(0x1604), 1),
        flag("options.combo_counter", "Combo counter", at(0x1604), 2).copies(vec![at(0x528)]),
    ];
    for (id, label, offset) in [
        ("options.music_volume", "Music volume", 0x161a),
        ("options.effects_volume", "Sound effect volume", 0x161c),
        ("options.voiceover_volume", "Voiceover volume", 0x1634),
    ] {
        fields.push(catalog_field(id, label, at(offset), Storage::U16Le).max(127));
    }
    for (window, label, offset, preview) in [
        ("main", "Main window", 0x1626, Some(0x524)),
        ("enemy", "Enemy window", 0x1629, None),
        ("information", "Information window", 0x162c, None),
    ] {
        for (index, channel) in ["red", "green", "blue"].into_iter().enumerate() {
            let field = byte(
                &format!("options.{window}_window.{channel}"),
                &format!("{label} {channel}"),
                at(offset + index),
            );
            fields.push(match preview {
                Some(preview) => field.copies(vec![at(preview + index)]),
                None => field,
            });
        }
    }
    for (index, (id, label)) in [
        ("attack", "Attack/Select"),
        ("arte", "Arte/Cancel"),
        ("defend", "Defend"),
        ("menu", "Open Menu"),
        ("formation", "Formation"),
        ("targeting", "Targeting"),
        ("arte_shortcut_1", "Arte Shortcut 1"),
        ("arte_shortcut_2", "Arte Shortcut 2"),
    ]
    .into_iter()
    .enumerate()
    {
        fields.push(
            catalog_field(
                &format!("options.button.{id}"),
                label,
                at(0x1608 + index * 2),
                Storage::U16Le,
            )
            .choices(button_choices()),
        );
    }
    fields
}

fn profile(block: usize) -> GameDefinition {
    let base = block * BLOCK_SIZE;
    let mut game = playstation_card::definition(
        "tales-of-phantasia",
        "Tales of Phantasia",
        "japan",
        PRODUCT,
        block,
        1,
        fields(base),
    );
    playstation_card::register_check(&mut game, slot_name_check(block));
    // The preview checksum is stored before the whole-block checksum that covers it.
    playstation_card::integrity(
        &mut game,
        base,
        &playstation_card::Integrity {
            code: "tales_of_phantasia_preview_checksum",
            message: "selected Tales of Phantasia save preview checksum is invalid",
            storage: Storage::U32Le,
            offsets: &[PREVIEW_CHECKSUM],
            span: PREVIEW_CHECKSUM + 4,
        },
        |_| true,
        |block| sum(block, PREVIEW_RANGE),
    );
    playstation_card::integrity(
        &mut game,
        base,
        &playstation_card::Integrity {
            code: "tales_of_phantasia_checksum",
            message: "selected Tales of Phantasia block checksum is invalid",
            storage: Storage::U32Le,
            offsets: &[SAVE_CHECKSUM],
            span: BLOCK_SIZE,
        },
        |_| true,
        |block| sum(block, 0..SAVE_CHECKSUM),
    );
    game
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    build((1..=15).map(profile).collect(), BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::ps1_action_support::*;
    use super::*;

    const BLOCK: usize = 4;
    const BASE: usize = BLOCK * BLOCK_SIZE;

    fn width(storage: Storage) -> usize {
        match storage {
            Storage::U8 => 1,
            Storage::U16Le => 2,
            _ => 4,
        }
    }

    /// Recomputes both stored sums with plain iteration over the unsplit block.
    fn seal(bytes: &mut [u8]) {
        let preview: u32 = (0x400..0x5fc).map(|i| u32::from(bytes[BASE + i])).sum();
        bytes[BASE + 0x5fc..BASE + 0x600].copy_from_slice(&preview.to_le_bytes());
        let total: u32 = (0..0x1ffc).map(|i| u32::from(bytes[BASE + i])).sum();
        bytes[BASE + 0x1ffc..BASE + 0x2000].copy_from_slice(&total.to_le_bytes());
    }

    fn copy_field(bytes: &mut [u8], field: &FieldDefinition, copy: usize) {
        if let Some(bit) = field.bit {
            let on = bytes[field.offset] >> bit & 1;
            bytes[copy] = bytes[copy] & !(1 << bit) | on << bit;
        } else {
            let (from, to) = (field.offset, copy);
            for index in 0..width(field.storage) {
                bytes[to + index] = bytes[from + index];
            }
        }
    }

    /// Random block data that is valid for every field.
    /// Choices use their first value.
    /// Ranges use the larger of their minimum and a third of their maximum.
    /// Preview copies match their source, and both sums are sealed.
    fn template() -> Vec<u8> {
        let game = profile(BLOCK);
        let mut bytes = playstation_card::fixture(PRODUCT, BLOCK);
        let directory = BLOCK * 0x80;
        bytes[directory + SLOT_NAME_OFFSET..directory + SLOT_NAME_OFFSET + SLOT_NAME.len()]
            .copy_from_slice(SLOT_NAME);
        bytes[directory + 0x7f] = bytes[directory..directory + 0x7f]
            .iter()
            .fold(0, |xor, value| xor ^ value);
        lcg_fill(&mut bytes[BASE + 0x200..BASE + BLOCK_SIZE], 0x70f);
        for field in &game.fields {
            let value = match (field.choices.first(), field.max) {
                (Some(choice), _) => choice.value,
                (None, Some(max)) => field.min.unwrap_or(0).max(max / 3),
                (None, None) => continue,
            };
            if field.bit.is_none() {
                bytes[field.offset..field.offset + width(field.storage)]
                    .copy_from_slice(&value.to_le_bytes()[..width(field.storage)]);
            }
        }
        for field in &game.fields {
            for copy in &field.copies {
                copy_field(&mut bytes, field, *copy);
            }
        }
        seal(&mut bytes);
        bytes
    }

    fn run(bytes: &[u8], edits: &[SaveEdit]) -> rom_weaver_core::Result<Vec<u8>> {
        let game = profile(BLOCK);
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
    fn sums_match_hand_worked_vectors() {
        let mut block = vec![0u8; BLOCK_SIZE];
        block[0] = 1;
        block[0x400] = 3;
        block[0x5fb] = 4;
        block[0x5fc] = 9;
        assert_eq!(sum(&block, PREVIEW_RANGE), 7, "the stored sum is excluded");
        assert_eq!(sum(&block, 0..SAVE_CHECKSUM), 1 + 3 + 4 + 9);
        block[0x1ffc] = 0xff;
        assert_eq!(
            sum(&block, 0..SAVE_CHECKSUM),
            17,
            "the stored sum is excluded"
        );
    }

    #[test]
    fn loads_and_returns_unedited_bytes() {
        let bytes = template();
        assert_eq!(run(&bytes, &[]).unwrap(), bytes);
        let fields = parse_fields(&profile(BLOCK), &bytes);
        assert_eq!(fields.len(), profile(BLOCK).fields.len());
    }

    #[test]
    fn edits_write_copies_and_repair_both_sums() {
        let bytes = template();
        let after = run(
            &bytes,
            &[
                set("gald", 1_234_567),
                set("max_hits", 4321),
                SaveEdit {
                    field: "mode.new_game_plus".into(),
                    value: SaveValue::Bool(true),
                },
            ],
        )
        .unwrap();
        for offset in [0xb14, 0x50c] {
            assert_eq!(
                after[BASE + offset..BASE + offset + 4],
                1_234_567u32.to_le_bytes()
            );
        }
        for offset in [0x11d4, 0x514] {
            assert_eq!(
                after[BASE + offset..BASE + offset + 4],
                4321u32.to_le_bytes()
            );
        }
        for offset in [0x1351, 0x1a24, 0x529] {
            assert_eq!(after[BASE + offset] & 1, 1, "{offset:x}");
        }
        let mut expected = after.clone();
        seal(&mut expected);
        assert_eq!(after, expected, "both sums are current");
        assert_ne!(
            after[BASE + 0x5fc..BASE + 0x600],
            bytes[BASE + 0x5fc..BASE + 0x600]
        );
        assert_eq!(run(&after, &[]).unwrap(), after);
    }

    #[test]
    fn every_edit_changes_only_its_field_copies_and_sums() {
        let game = profile(BLOCK);
        let template = template();
        let original = parse_fields(&game, &template);
        let edits = edit_each_field(&game, &template);
        assert_eq!(edits.len(), original.len());
        for edit in edits {
            let definition = game
                .fields
                .iter()
                .find(|field| field.id == edit.id)
                .unwrap();
            for copy in &definition.copies {
                assert_eq!(
                    edit.fields
                        .iter()
                        .find(|field| field.id == edit.id)
                        .unwrap()
                        .value,
                    edit.value
                );
                let mut synced = edit.after.clone();
                copy_field(&mut synced, definition, *copy);
                assert_eq!(synced, edit.after, "{} copy {copy:x}", edit.id);
            }
            assert!(
                edit.stray.iter().all(|index| {
                    definition
                        .copies
                        .iter()
                        .any(|copy| (*copy..*copy + 4).contains(index))
                        || (BASE + 0x5fc..BASE + 0x600).contains(index)
                        || (BASE + 0x1ffc..BASE + 0x2000).contains(index)
                }),
                "{}: {:x?}",
                edit.id,
                edit.stray
            );
            assert_only_changed(&edit, &original, &[]);
            let mut expected = edit.after.clone();
            seal(&mut expected);
            assert_eq!(edit.after, expected, "{}", edit.id);
        }
    }

    #[test]
    fn rejects_bad_sizes_garbage_damage_and_out_of_range_values() {
        let template = template();
        assert!(run(&template[..template.len() - 1], &[]).is_err());
        let mut longer = template.clone();
        longer.push(0);
        assert!(run(&longer, &[]).is_err());
        let mut garbage = vec![0; template.len()];
        lcg_fill(&mut garbage, 11);
        assert!(run(&garbage, &[]).is_err());
        for offset in [0x0, 0x401, 0x5fc, 0x600, 0x1ffc, 0x1fff] {
            let mut bytes = template.clone();
            bytes[BASE + offset] ^= 1;
            assert!(run(&bytes, &[]).is_err(), "accepted damage at {offset:x}");
        }
        let mut renamed = template.clone();
        renamed[BLOCK * 0x80 + SLOT_NAME_OFFSET + 1] = b'X';
        renamed[BLOCK * 0x80 + 0x7f] ^= b'T' ^ b'X';
        assert!(
            run(&renamed, &[]).is_err(),
            "accepted another file of the game"
        );
        for (field, value) in [
            ("gald", 10_000_000),
            ("max_hits", 100_000),
            ("options.message_speed", 0),
            ("options.message_speed", 6),
            ("options.voiceover_volume", 128),
            ("playtime_ticks", 216_000_000),
        ] {
            assert!(run(&template, &[set(field, value)]).is_err(), "{field}");
        }
        let battle_rank = SaveEdit {
            field: "options.battle_rank".into(),
            value: SaveValue::Enum("raw:3".into()),
        };
        assert!(run(&template, &[battle_rank]).is_err());
    }
}
