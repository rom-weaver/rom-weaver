//! Building blocks that the tables of the main Pokémon games share.
use super::*;

/// Builds fields that also report their place in the save. `place` turns a field offset into the
/// number of a save section and the offset inside that section.
pub(super) struct FieldTable<'a> {
    pub place: &'a dyn Fn(usize) -> (u8, u16),
}

impl FieldTable<'_> {
    pub fn presentation(&self, offset: usize) -> field::Presentation {
        let (section, offset) = (self.place)(offset);
        field::Presentation::new(section, offset)
    }

    pub fn field(
        &self,
        id: &str,
        label: &str,
        description: &str,
        (offset, storage): (usize, Storage),
    ) -> FieldDefinition {
        catalog_field(id, label, offset, storage)
            .description(description.into())
            .presentation(self.presentation(offset))
    }

    /// A number from 0 to `max`.
    pub fn number(
        &self,
        id: &str,
        label: &str,
        description: &str,
        (at, max): ((usize, Storage), i64),
    ) -> FieldDefinition {
        self.field(id, label, description, at).min(0).max(max)
    }

    /// A number that the editor shows without a step.
    pub fn identifier(
        &self,
        id: &str,
        label: &str,
        description: &str,
        at: (usize, Storage),
    ) -> FieldDefinition {
        self.number(id, label, description, (at, 65535))
            .presentation(self.presentation(at.0).step(None))
    }

    /// One of `options`, each with the value that the save stores for it.
    pub fn choice(
        &self,
        id: &str,
        label: &str,
        description: &str,
        (at, options): ((usize, Storage), &[(&str, i64)]),
    ) -> FieldDefinition {
        let names = options.iter().map(|(name, _)| (*name).into()).collect();
        self.field(id, label, description, at)
            .choices(choices(options))
            .presentation(self.presentation(at.0).choices(names).step(None))
    }

    /// The public trainer ID at `offset` and the secret one after it.
    pub fn trainer_ids(&self, offset: usize) -> [FieldDefinition; 2] {
        [
            self.identifier(
                "trainer.id",
                "Trainer ID",
                "Public trainer identifier",
                (offset, Storage::U16Le),
            ),
            self.identifier(
                "trainer.secret_id",
                "Secret ID",
                "Hidden trainer identifier",
                (offset + 2, Storage::U16Le),
            ),
        ]
    }

    pub fn gender(&self, offset: usize) -> FieldDefinition {
        self.choice(
            "trainer.gender",
            "Gender",
            "Player gender",
            ((offset, Storage::U8), GENDER),
        )
    }

    pub fn battle_points(&self, offset: usize) -> FieldDefinition {
        self.number(
            "progress.battle_points",
            "Battle Points",
            "Battle Frontier points",
            ((offset, Storage::U16Le), MAX_BATTLE_POINTS),
        )
    }

    /// A single bit that the editor shows as on or off.
    pub fn flag(
        &self,
        id: &str,
        label: &str,
        description: &str,
        (offset, bit): (usize, u8),
    ) -> FieldDefinition {
        self.field(id, label, description, (offset, Storage::Bit))
            .bit(bit)
            .presentation(self.presentation(offset).step(None))
    }

    /// The whole play time as read-only text. The 16-bit hours are at `offset`, and `parts` more
    /// bytes follow them.
    pub fn play_time_text(&self, offset: usize, parts: usize) -> FieldDefinition {
        let mut format = vec![(offset, Storage::U16Le)];
        format.extend((0..parts).map(|part| (offset + 2 + part, Storage::U8)));
        self.field(
            "trainer.play_time",
            "Play time",
            "Time played",
            (offset, Storage::Ascii),
        )
        .length(1)
        .editable(false)
        .behavior(field::FieldBehavior {
            format: play_time_format(&format),
            ..Default::default()
        })
        .presentation(
            self.presentation(offset)
                .constraints(SaveConstraint::default())
                .step(None)
                .encoding(None),
        )
    }

    /// The 16-bit hours at `offset`, and the minutes and seconds after them.
    pub fn play_time(&self, offset: usize) -> [FieldDefinition; 3] {
        [
            self.number(
                "trainer.play_time_hours",
                "Play time hours",
                "Hours played",
                ((offset, Storage::U16Le), 65535),
            ),
            self.number(
                "trainer.play_time_minutes",
                "Play time minutes",
                "Minutes in the current hour",
                ((offset + 2, Storage::U8), 59),
            ),
            self.number(
                "trainer.play_time_seconds",
                "Play time seconds",
                "Seconds in the current minute",
                ((offset + 3, Storage::U8), 59),
            ),
        ]
    }

    /// Gym badges in consecutive bits. The first one is `bit` of the byte at `offset`.
    pub fn badges(
        &self,
        first_number: usize,
        (offset, bit): (usize, usize),
        names: &[&str],
    ) -> Vec<FieldDefinition> {
        let badge = |(index, name): (usize, &&str)| {
            let bit = bit + index;
            self.flag(
                &format!("progress.badge_{}", first_number + index),
                &format!("{name} Badge"),
                "Gym badge flag",
                (offset + bit / 8, (bit % 8) as u8),
            )
        };
        names.iter().enumerate().map(badge).collect()
    }
}

/// The place of a field in a save that has no sections.
pub(super) fn flat_place(offset: usize) -> (u8, u16) {
    (0, offset as u16)
}

/// A play time such as `12:05:09`. Every part after the first has two digits.
pub(super) fn play_time_format(parts: &[(usize, Storage)]) -> Option<Vec<field::FormatPart>> {
    let mut format = Vec::new();
    for (index, (offset, storage)) in parts.iter().enumerate() {
        let part = scalar(*offset, *storage);
        if index > 0 {
            format.push(field::FormatPart::Text(":".into()));
        }
        format.push(field::FormatPart::Number {
            value: rules::ReadValue::new(move |bytes| part.read(bytes)),
            width: if index > 0 { 2 } else { 0 },
        });
    }
    Some(format)
}

/// A check whose test can also fail to read the save.
pub(super) fn check(
    code: &str,
    message: &str,
    test: impl Fn(&[u8]) -> Result<bool> + Send + Sync + 'static,
) -> rules::Check {
    rules::Check {
        assert: rules::Condition::new(test),
        ..rules::Check::new(code, message, |_| true)
    }
}

pub(super) fn at_most(value: rules::Scalar, max: i64, code: &str, message: &str) -> rules::Check {
    check(code, message, move |bytes| Ok(value.read(bytes)? <= max))
}

pub(super) fn equals(
    value: rules::Scalar,
    expected: i64,
    code: &str,
    message: &str,
) -> rules::Check {
    check(code, message, move |bytes| {
        Ok(value.read(bytes)? == expected)
    })
}

pub(super) const KANTO_BADGES: [&str; 8] = [
    "Boulder", "Cascade", "Thunder", "Rainbow", "Soul", "Marsh", "Volcano", "Earth",
];

const GENDER: &[(&str, i64)] = &[("male", 0), ("female", 1)];

pub(super) fn gender_check(offset: usize) -> rules::Check {
    at_most(
        scalar(offset, Storage::U8),
        1,
        "save_gender",
        "the save has an invalid player gender value",
    )
}

pub(super) fn battle_points_check(offset: usize) -> rules::Check {
    at_most(
        scalar(offset, Storage::U16Le),
        MAX_BATTLE_POINTS,
        "save_battle_points",
        "the save has battle points above the game limit",
    )
}

/// Checks the minutes at `offset` and the seconds after them.
pub(super) fn play_time_checks(offset: usize) -> impl Iterator<Item = rules::Check> {
    (offset..offset + 2).map(|offset| {
        at_most(
            scalar(offset, Storage::U8),
            59,
            "save_play_time",
            "the save has an invalid play-time minute or second value",
        )
    })
}

/// The money limit of Generations III and IV.
pub(super) const MAX_MONEY: i64 = 999999;
/// The Battle Points limit of Generations III and IV.
const MAX_BATTLE_POINTS: i64 = 9999;
pub(super) const MONEY_MESSAGE: &str = "the save has a money value above the game limit";

/// A recovery that only says why no copy of the save is valid.
pub(super) fn recovery(message: &str) -> runtime::Recovery {
    runtime::Recovery {
        no_valid: failure("save_checksum", message),
        incomplete: None,
        damaged: None,
        unrecoverable: None,
        differing: None,
        active_group: false,
        zero_counter: false,
    }
}

/// An outcome that keeps editing enabled. Callers override what differs.
pub(super) fn recovery_outcome(
    state: SaveIntegrityState,
    issue: runtime::Failure,
    warning: &str,
) -> runtime::RecoveryOutcome {
    runtime::RecoveryOutcome {
        state,
        disable_editing: false,
        issue: Some(issue),
        warning: Some(warning.into()),
        field_warning: None,
        edit_error: None,
        parse_error: None,
        section_id: false,
    }
}

pub(super) fn failure(code: &str, message: &str) -> runtime::Failure {
    runtime::Failure {
        code: code.into(),
        message: message.into(),
    }
}

/// A layout whose one group holds the save.
pub(super) fn save_layout(
    logical: std::ops::Range<usize>,
    copies: layout::Copies,
    selection: layout::Selection,
    empty: Vec<u8>,
) -> layout::Layout {
    layout::Layout {
        groups: vec![layout::Group {
            id: "save".into(),
            logical_offset: logical.start,
            logical_length: logical.len(),
            copies,
            selection,
            write: layout::WritePolicy::Selected,
            empty,
            empty_if_no_signature: false,
        }],
    }
}
