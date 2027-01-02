//! Building blocks that the tables of the Generation I and II Pokémon games share.
use super::*;
use pokemon_tables::{FieldTable, check, play_time_format};

pub(super) const TEXT_SPEEDS: &[(&str, i64)] = &[("fast", 1), ("medium", 3), ("slow", 5)];

/// A name of up to seven characters, in the text encoding `codec`.
pub(super) fn name_field(
    table: &FieldTable,
    (id, label): (&str, &str),
    offset: usize,
    codec: &str,
) -> FieldDefinition {
    table
        .field(
            id,
            label,
            "Use { for the PK glyph and } for the MN glyph. Each uses one game character.",
            (offset, Storage::Ascii),
        )
        .length(11)
        .text_codec(codec)
        .presentation(
            table
                .presentation(offset)
                .text_length(7)
                .step(None)
                .encoding(Some(codec)),
        )
}

/// The play time as read-only text. `parts` holds the hours, minutes, seconds, and frames.
pub(super) fn play_time_text(
    table: &FieldTable,
    offset: usize,
    parts: &[(usize, Storage)],
    codec: &str,
) -> FieldDefinition {
    table
        .field(
            "trainer.play_time",
            "Play time",
            "Time played",
            (offset, Storage::U8),
        )
        .editable(false)
        .behavior(field::FieldBehavior {
            format: play_time_format(parts),
            ..Default::default()
        })
        .presentation(
            table
                .presentation(offset)
                .constraints(SaveConstraint::default())
                .kind(SaveFieldKind::ReadOnlyText)
                .step(None)
                .encoding(Some(codec))
                .warnings(vec!["Read-only".into()]),
        )
}

/// An option that is on while its bit is clear.
fn inverted_flag(
    table: &FieldTable,
    (id, label): (&str, &str),
    description: &str,
    (offset, bit): (usize, u8),
) -> FieldDefinition {
    table
        .flag(id, label, description, (offset, bit))
        .inverted(true)
        .presentation(
            table
                .presentation(offset)
                .kind(SaveFieldKind::Boolean)
                .step(None),
        )
}

/// The battle options in the byte at `offset`.
pub(super) fn battle_options(table: &FieldTable, offset: usize) -> [FieldDefinition; 2] {
    [
        inverted_flag(
            table,
            ("options.battle_scene", "Battle scene"),
            "Show battle animations",
            (offset, 7),
        ),
        inverted_flag(
            table,
            ("options.battle_style", "Battle style"),
            "Prompt before switching Pokémon",
            (offset, 6),
        ),
    ]
}

/// One flag for each Pokédex entry. `kind` is `owned` or `seen`.
pub(super) fn dex(
    table: &FieldTable,
    kind: &str,
    offset: usize,
    entries: usize,
) -> Vec<FieldDefinition> {
    let entry = |index: usize| {
        let number = format!("{:03}", index + 1);
        table.flag(
            &format!("progress.pokedex_{kind}_{number}"),
            &format!("Pokédex {kind} #{number}"),
            &format!("Pokédex {kind} flag"),
            (offset + index / 8, (index % 8) as u8),
        )
    };
    (0..entries).map(entry).collect()
}

/// An item list: its length, `item_size` bytes for each item, then a byte of 255.
pub(super) struct ItemList {
    pub id: &'static str,
    pub label: &'static str,
    /// The offset of the length.
    pub count: usize,
    pub capacity: usize,
    pub item_size: usize,
}

impl ItemList {
    /// The fields of every item. `slot` builds those of one item from its ID prefix, its label, and
    /// its offset.
    pub fn fields(
        &self,
        slot: impl Fn(&str, &str, usize) -> Vec<FieldDefinition>,
    ) -> Vec<FieldDefinition> {
        let guarded_slot = |index: usize| {
            let mut fields = slot(
                &format!("inventory.{}.{}", self.id, index + 1),
                &format!("{} slot {}", self.label, index + 1),
                self.count + 1 + index * self.item_size,
            );
            for field in &mut fields {
                field.array_guards.push(field::ArrayGuard {
                    count: scalar(self.count, Storage::U8),
                    index,
                    capacity: self.capacity,
                });
            }
            fields
        };
        (0..self.capacity).flat_map(guarded_slot).collect()
    }

    /// Checks that the length fits and that the end marker follows the last item.
    pub fn checks(&self, code: &str, message: &str) -> [rules::Check; 2] {
        let count = scalar(self.count, Storage::U8);
        let items = self.count as i64 + 1;
        let item_size = self.item_size as i64;
        [
            pokemon_tables::at_most(count.clone(), self.capacity as i64, code, message),
            check(code, message, move |bytes| {
                let end = items + count.read(bytes)? * item_size;
                Ok(read_at(bytes, end, Storage::U8)? == 255)
            }),
        ]
    }
}

/// The English text encoding of names. `extra_glyphs` holds the characters that only one generation
/// has, or that it stores differently.
pub(super) fn english_codec(
    generation: &str,
    extra_glyphs: &[(char, u8)],
    missing_terminator: text::MissingTerminator,
) -> text::TextCodec {
    let range = |first, last, first_code| text::GlyphRange {
        first,
        last,
        first_code,
    };
    let mut glyphs = BTreeMap::from([
        (' ', 127),
        ('(', 154),
        (')', 155),
        (':', 156),
        (';', 157),
        ('[', 158),
        (']', 159),
        ('\'', 224),
        ('{', 225),
        ('}', 226),
        ('-', 227),
        ('?', 230),
        ('!', 231),
        ('.', 232),
        ('♂', 239),
        ('¥', 240),
        ('×', 241),
        ('/', 243),
        (',', 244),
        ('♀', 245),
    ]);
    glyphs.extend(
        extra_glyphs
            .iter()
            .map(|(glyph, code)| (*glyph, (*code).into())),
    );
    text::TextCodec {
        unit: text::TextUnit::U8,
        max_chars: 7,
        max_units: Some(11),
        terminators: vec![80],
        skip: vec![],
        fill: 80,
        trim_fill: false,
        write_terminator: None,
        lane: None,
        mapping: text::TextMapping::Table {
            ranges: vec![
                range('A', 'Z', 128),
                range('a', 'z', 160),
                range('0', '9', 246),
            ],
            glyphs,
            aliases: BTreeMap::new(),
        },
        decode_invalid: text::DecodeInvalid::Literal {
            template: format!("Unsupported {generation} character byte {{code:#x}}"),
        },
        missing_terminator,
        errors: text::TextErrors {
            decode_invalid: text_error("save_text_codec", "the save has unsupported trainer text"),
            encode_invalid: text_error(
                "save_name_character",
                "the requested name contains a character unsupported by the English save encoding",
            ),
            missing_terminator: text_error("save_text_codec", "Trainer name has no terminator"),
            too_long: text_error(
                "save_name_length",
                "the trainer name is longer than seven characters",
            ),
        },
        encode_transforms: vec![],
    }
}

fn text_error(code: &str, message: &str) -> text::TextError {
    text::TextError {
        code: code.into(),
        message: message.into(),
    }
}
