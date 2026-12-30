use super::*;
use crate::save::schema::Storage;

fn check(behavior: FieldBehavior) -> Result<()> {
    behavior.validate(16)
}

/// A `count`-long list is accepted at `limit` and refused one past it.
#[track_caller]
fn assert_limit(limit: usize, behavior: impl Fn(usize) -> FieldBehavior) {
    check(behavior(limit)).expect("at the limit");
    check(behavior(limit + 1)).expect_err("past the limit");
}

#[test]
fn a_field_group_needs_a_name() {
    let grouped = |group: &str| FieldBehavior {
        group: Some(group.into()),
        ..Default::default()
    };
    check(grouped("Party")).expect("named group");
    check(grouped("")).expect_err("empty group");
}

#[test]
fn a_field_has_at_most_128_write_effects() {
    assert_limit(128, |count| FieldBehavior {
        on_edit: (0..count)
            .map(|_| {
                let destination = Scalar {
                    offset: 0,
                    storage: Storage::U8,
                    mask: None,
                };
                Store::new(destination, |_| Ok(0))
            })
            .collect(),
        ..Default::default()
    });
}

#[test]
fn a_formatted_field_is_bounded() {
    assert_limit(32, |count| FieldBehavior {
        format: Some(vec![FormatPart::Text(String::new()); count]),
        ..Default::default()
    });
    assert_limit(20, |width| FieldBehavior {
        format: Some(vec![FormatPart::Number {
            value: ReadValue::new(|_| Ok(0)),
            width: u8::try_from(width).expect("width"),
        }]),
        ..Default::default()
    });
}

#[test]
fn an_override_has_at_most_128_warnings() {
    assert_limit(128, |count| FieldBehavior {
        value_override: Some(ValueOverride {
            when: Condition::new(|_| Ok(true)),
            value: SaveValue::Text(String::new()),
            read_only: false,
            description: None,
            warnings: Some(vec![String::new(); count]),
        }),
        ..Default::default()
    });
}

#[test]
fn a_presentation_bounds_its_warnings_and_choices() {
    let presented = |warnings: usize, choices: usize| FieldBehavior {
        presentation: Some(Presentation {
            section_id: 0,
            offset: 0,
            kind: None,
            constraints: Some(SaveConstraint {
                min: None,
                max: None,
                max_length: None,
                choices: vec![String::new(); choices],
            }),
            step: None,
            encoding: None,
            warnings: vec![String::new(); warnings],
        }),
        ..Default::default()
    };
    check(presented(128, 4096)).expect("both at their limits");
    check(presented(129, 0)).expect_err("too many warnings");
    check(presented(0, 4097)).expect_err("too many choices");
}
