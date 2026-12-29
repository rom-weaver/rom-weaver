use super::*;

// The save has no checksum. The game reads any slot that starts with its magic number.
// Slot layout, item bits, and the packed decimal counters come from the MIT-licensed disassembly:
// https://github.com/alex-west/M2RoS/blob/031aea34cb1a6c6aae0f27b55dd2a6fe7c36b810/SRC/ram/sram.asm
// https://github.com/alex-west/M2RoS/blob/031aea34cb1a6c6aae0f27b55dd2a6fe7c36b810/SRC/bank_001.asm#L1041-L1085
const SAVE_SIZE: usize = 0x2000;
const SLOTS: usize = 3;
const SLOT_SIZE: usize = 0x40;
const MAGIC: [u8; 8] = [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef];

const ITEMS: usize = 0x1d;
const BEAM: usize = 0x1e;
const TANKS: usize = 0x1f;
const HEALTH: usize = 0x20;
const MAX_MISSILES: usize = 0x22;
const MISSILES: usize = 0x24;
const MINUTES: usize = 0x2b;
const HOURS: usize = 0x2c;

const MAX_TANKS: u8 = 5;
const HEALTH_PER_TANK: u32 = 100;
const BEAMS: [(&str, i64); 5] = [
    ("Power", 0),
    ("Ice", 1),
    ("Wave", 2),
    ("Spazer", 3),
    ("Plasma", 4),
];
const ITEM_BITS: [(&str, &str); 7] = [
    ("bombs", "Bombs"),
    ("hi_jump_boots", "Hi-Jump Boots"),
    ("screw_attack", "Screw Attack"),
    ("space_jump", "Space Jump"),
    ("spring_ball", "Spring Ball"),
    ("spider_ball", "Spider Ball"),
    ("varia_suit", "Varia Suit"),
];

/// The value of `length` little-endian packed decimal bytes, or `None` for a non-decimal digit.
fn decimal(bytes: &[u8], offset: usize, length: usize) -> Option<u32> {
    bytes[offset..offset + length]
        .iter()
        .rev()
        .try_fold(0, |value, &byte| {
            let (high, low) = (byte >> 4, byte & 0x0f);
            (high < 10 && low < 10).then(|| value * 100 + u32::from(high * 10 + low))
        })
}

fn has_decimal_counters(slot_bytes: &[u8]) -> bool {
    [
        (HEALTH, 2),
        (MAX_MISSILES, 2),
        (MISSILES, 2),
        (MINUTES, 1),
        (HOURS, 1),
    ]
    .iter()
    .all(|&(offset, length)| decimal(slot_bytes, offset, length).is_some())
}

/// Whether the slot holds a game whose values the game could have written.
fn is_used(bytes: &[u8], slot: usize) -> bool {
    let base = slot * SLOT_SIZE;
    let slot_bytes = &bytes[base..base + SLOT_SIZE];
    slot_bytes.starts_with(&MAGIC)
        && slot_bytes[TANKS] <= MAX_TANKS
        && usize::from(slot_bytes[BEAM]) < BEAMS.len()
        && has_decimal_counters(slot_bytes)
}

/// A current value and the most it can be, or `None` for a non-decimal digit.
type Limit = (Option<u32>, Option<u32>);

fn health_limit(bytes: &[u8], base: usize) -> Limit {
    let capacity = u32::from(bytes[base + TANKS]) * HEALTH_PER_TANK + HEALTH_PER_TANK - 1;
    (decimal(bytes, base + HEALTH, 2), Some(capacity))
}

fn missile_limit(bytes: &[u8], base: usize) -> Limit {
    (
        decimal(bytes, base + MISSILES, 2),
        decimal(bytes, base + MAX_MISSILES, 2),
    )
}

/// Refuses an edit that leaves a value above its limit, unless the save already held that pair.
fn limit_store(
    base: usize,
    limit: fn(&[u8], usize) -> Limit,
    code: &'static str,
    message: &'static str,
) -> rules::Store {
    byte_store_from_original(base, None, move |original, bytes| {
        let after = limit(bytes, base);
        if after.0 > after.1 && after != limit(original, base) {
            return Err(validation(code, message));
        }
        Ok(i64::from(bytes[base]))
    })
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let base = slot * SLOT_SIZE;
    let number = slot + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            base + offset,
            storage,
        )
    };
    let mut fields = vec![
        field("samus.health", "health", HEALTH, Storage::BcdLe)
            .length(2)
            .min(1)
            .max(599),
        field("samus.energy_tanks", "energy tanks", TANKS, Storage::U8).max(MAX_TANKS.into()),
        field("samus.missiles", "missiles", MISSILES, Storage::BcdLe)
            .length(2)
            .max(999),
        field(
            "samus.max_missiles",
            "missile capacity",
            MAX_MISSILES,
            Storage::BcdLe,
        )
        .length(2)
        .max(999),
        field("samus.beam", "beam", BEAM, Storage::U8).choices(choices(&BEAMS)),
    ];
    fields.extend(ITEM_BITS.iter().zip(0..).map(|((id, label), bit)| {
        field(&format!("items.{id}"), label, ITEMS, Storage::Bit).bit(bit)
    }));
    fields.push(
        field("time.hours", "play time hours", HOURS, Storage::BcdLe)
            .length(1)
            .max(99),
    );
    fields.push(
        field("time.minutes", "play time minutes", MINUTES, Storage::BcdLe)
            .length(1)
            .max(59),
    );
    present_while(fields, move |bytes| is_used(bytes, slot))
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_signature",
        "no slot holds a Metroid II game",
        |bytes| (0..SLOTS).any(|slot| is_used(bytes, slot)),
    ));
    if let Some(recognition) = &mut runtime.recognition {
        recognition.reasons = vec![SaveRecognitionReason::SignatureValid];
    }
    runtime.after_edit = (0..SLOTS)
        .flat_map(|slot| {
            let base = slot * SLOT_SIZE;
            [
                limit_store(
                    base,
                    health_limit,
                    "metroid_health",
                    "health is higher than the energy tanks hold",
                ),
                limit_store(
                    base,
                    missile_limit,
                    "metroid_missiles",
                    "missiles are higher than the missile capacity",
                ),
            ]
        })
        .collect();
    let game = GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits health, energy tanks, missiles, beam, items, and play time in each \
            used slot. Position, the Metroid counter, and defeated enemies stay unchanged. \
            Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(
            "metroid-2-return-of-samus".into(),
            "Metroid II: Return of Samus".into(),
            "game-boy".into(),
            SAVE_SIZE,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Slot 1 holds a game. Slot 2 is erased the way the game does it. Slot 3 was never used.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0xff; SAVE_SIZE];
        for base in [0x00, 0x40] {
            for (index, byte) in bytes[base..base + 0x40].iter_mut().enumerate() {
                *byte = (index * 7 + 3) as u8;
            }
            bytes[base..base + 8].copy_from_slice(&MAGIC);
            bytes[base + 0x1d..base + 0x26]
                .copy_from_slice(&[0x41, 1, 2, 0x47, 0x02, 0x50, 0x00, 0x30, 0x00]);
            bytes[base + 0x2b..base + 0x2d].copy_from_slice(&[0x12, 0x03]);
        }
        bytes[0x40..0x42].fill(0);
        bytes
    }

    fn set(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn reads_only_the_used_slot_at_literal_offsets() {
        let values = test_values(schemas, 0, &save());
        assert_eq!(values.len(), 14);
        for (id, value) in [
            ("slot_1.samus.health", 247),
            ("slot_1.samus.energy_tanks", 2),
            ("slot_1.samus.max_missiles", 50),
            ("slot_1.samus.missiles", 30),
            ("slot_1.time.hours", 3),
            ("slot_1.time.minutes", 12),
        ] {
            assert_eq!(values[id], SaveValue::U32(value), "{id}");
        }
        assert_eq!(values["slot_1.samus.beam"], SaveValue::Enum("Ice".into()));
        assert_eq!(values["slot_1.items.bombs"], SaveValue::Bool(true));
        assert_eq!(values["slot_1.items.varia_suit"], SaveValue::Bool(true));
        assert_eq!(values["slot_1.items.hi_jump_boots"], SaveValue::Bool(false));
    }

    #[test]
    fn every_field_writes_only_its_own_bytes() {
        let bytes = save();
        for (id, value, offset, stored) in [
            ("slot_1.samus.health", 1, 0x20, &[0x01, 0x00][..]),
            ("slot_1.samus.health", 299, 0x20, &[0x99, 0x02]),
            ("slot_1.samus.missiles", 0, 0x24, &[0x00, 0x00]),
            ("slot_1.samus.max_missiles", 999, 0x22, &[0x99, 0x09]),
            ("slot_1.samus.energy_tanks", 5, 0x1f, &[5]),
            ("slot_1.time.hours", 99, 0x2c, &[0x99]),
            ("slot_1.time.minutes", 59, 0x2b, &[0x59]),
        ] {
            let output = set(&bytes, &[(id, SaveValue::U32(value))]).unwrap();
            assert_eq!(output[offset..offset + stored.len()], *stored, "{id}");
            for changed in changed_offsets(&bytes, &output) {
                assert!((offset..offset + stored.len()).contains(&changed), "{id}");
            }
        }
        let plasma = [("slot_1.samus.beam", SaveValue::Enum("Plasma".into()))];
        let output = set(&bytes, &plasma).unwrap();
        assert_eq!(changed_offsets(&bytes, &output), vec![0x1e]);
        assert_eq!(output[0x1e], 4);
        for ((id, _), bit) in ITEM_BITS.iter().zip(0..) {
            let id = format!("slot_1.items.{id}");
            let was_set = bytes[0x1d] & (1 << bit) != 0;
            let output = set(&bytes, &[(&id, SaveValue::Bool(!was_set))]).unwrap();
            assert_eq!(output[0x1d], bytes[0x1d] ^ (1 << bit), "{id}");
            assert_eq!(changed_offsets(&bytes, &output), vec![0x1d], "{id}");
        }
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        let bytes = save();
        let values = test_values(schemas, 0, &bytes);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(set(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn refuses_counters_above_their_limits() {
        let bytes = save();
        for (id, value, code) in [
            ("slot_1.samus.health", 300, "metroid_health"),
            ("slot_1.samus.energy_tanks", 1, "metroid_health"),
            ("slot_1.samus.missiles", 51, "metroid_missiles"),
            ("slot_1.samus.max_missiles", 29, "metroid_missiles"),
        ] {
            let result = set(&bytes, &[(id, SaveValue::U32(value))]);
            assert_eq!(test_error_code(result), code, "{id}");
        }
        for (id, value) in [
            ("slot_1.samus.health", 0),
            ("slot_1.samus.health", 600),
            ("slot_1.samus.energy_tanks", 6),
            ("slot_1.samus.missiles", 1000),
            ("slot_1.time.minutes", 60),
            ("slot_2.samus.health", 1),
        ] {
            assert!(set(&bytes, &[(id, SaveValue::U32(value))]).is_err(), "{id}");
        }
    }

    #[test]
    fn linked_limits_change_together_and_old_excess_blocks_nothing() {
        let mut bytes = save();
        let both = [
            ("slot_1.samus.health", SaveValue::U32(599)),
            ("slot_1.samus.energy_tanks", SaveValue::U32(5)),
        ];
        assert_eq!(set(&bytes, &both).unwrap()[0x20..0x22], [0x99, 0x05]);
        // The save already holds more missiles than its capacity.
        bytes[0x24] = 0x99;
        let output = set(&bytes, &[("slot_1.time.hours", SaveValue::U32(1))]).unwrap();
        assert_eq!(changed_offsets(&bytes, &output), vec![0x2c]);
        // A limit that is already broken cannot be broken further.
        bytes[0x20..0x22].copy_from_slice(&[0x50, 0x03]);
        for (id, value, code) in [
            ("slot_1.samus.health", 599, "metroid_health"),
            ("slot_1.samus.missiles", 999, "metroid_missiles"),
        ] {
            let result = set(&bytes, &[(id, SaveValue::U32(value))]);
            assert_eq!(test_error_code(result), code, "{id}");
        }
    }

    #[test]
    fn recognition_needs_a_plausible_used_slot() {
        let (handler, _) = test_handler(schemas, 0);
        let recognized = |bytes: &[u8]| {
            let outcome = handler.recognize(&test_input(bytes)).outcome;
            matches!(outcome, SaveRecognitionOutcome::Recognized { .. })
        };
        assert!(recognized(&save()));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; SAVE_SIZE]), "{fill:#x}");
        }
        for (offset, value) in [
            (0x00, 0x00),
            (0x1f, 6),
            (0x1e, 5),
            (0x20, 0x0a),
            (0x2b, 0xf0),
        ] {
            let mut bytes = save();
            bytes[offset] = value;
            assert!(!recognized(&bytes), "{offset:#x}");
        }
        assert!(!recognized(&save()[..SAVE_SIZE - 1]));
    }
}
