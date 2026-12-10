//! Every PlayStation 2 catalog game against the real Game Tools Collection saves
//! (revision ea24938c403e5e6b54a14d701b791f654080faa5) in each container, plus damaged
//! inputs. The real-save tests return early when the external save set is absent.

use super::ps2_fixtures::{self, Container};
use super::*;

/// Games whose whole file is re-encrypted when a checksum changes, so an edit rewrites every byte.
const ENCRYPTED: &[&str] = &[
    "soulcalibur-ii-ps2-europe",
    "soulcalibur-ii-ps2-usa",
    "soulcalibur-ii-ps2-japan",
    "soulcalibur-ii-ps2-korea",
];

/// `(catalog game id, Game Tools Collection template folder)`.
const GAMES: &[(&str, &str)] = &[
    ("007-agent-under-fire-ps2", "007-agent-under-fire"),
    ("dead-or-alive-2-ps2", "dead-or-alive-2"),
    ("the-bouncer-ps2", "bouncer-the"),
    ("devil-may-cry-ps2-slot-1", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-2", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-3", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-4", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-5", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-6", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-7", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-8", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-9", "devil-may-cry"),
    ("devil-may-cry-ps2-slot-10", "devil-may-cry"),
    ("devil-may-cry-ps2-system", "devil-may-cry"),
    ("dot-hack-infection-ps2-europe", "dot-hack-infection"),
    ("dot-hack-infection-ps2-usa-japan", "dot-hack-infection"),
    ("dot-hack-mutation-ps2-europe-usa", "dot-hack-mutation"),
    ("dot-hack-mutation-ps2-japan", "dot-hack-mutation"),
    ("dot-hack-outbreak-ps2-europe-usa", "dot-hack-outbreak"),
    ("dot-hack-outbreak-ps2-japan", "dot-hack-outbreak"),
    ("dot-hack-quarantine-ps2", "dot-hack-quarantine"),
    ("soulcalibur-ii-ps2-europe", "soulcalibur-ii"),
    ("soulcalibur-ii-ps2-usa", "soulcalibur-ii"),
    ("soulcalibur-ii-ps2-japan", "soulcalibur-ii"),
    ("soulcalibur-ii-ps2-korea", "soulcalibur-ii"),
    ("timesplitters-2-ps2", "timesplitters-2"),
    ("final-fantasy-x-ps2", "final-fantasy-x"),
    ("grandia-ii-ps2", "grandia-ii"),
    ("kingdom-hearts-ps2", "kingdom-hearts"),
    ("kingdom-hearts-ii-ps2", "kingdom-hearts-ii"),
    (
        "dragon-quest-the-journey-of-the-cursed-king-ps2",
        "dragon-quest-the-journey-of-the-cursed-king",
    ),
    (
        "shin-megami-tensei-lucifer-s-call-ps2",
        "shin-megami-tensei-lucifer-s-call",
    ),
    (
        "dragon-ball-z-budokai-tenkaichi-2-ps2",
        "dragon-ball-z-budokai-tenkaichi-2",
    ),
];

/// `(catalog game id, inner offsets whose corruption must make the save invalid)`: bytes the
/// game's checksums cover, and the stored checksums themselves.
const GUARDED_BYTES: &[(&str, &[usize])] = &[
    ("dead-or-alive-2-ps2", &[0, 0x100, 0x1977, 0x1978]),
    (
        "dragon-ball-z-budokai-tenkaichi-2-ps2",
        &[0, 4, 8, 0x100, 0x3fff],
    ),
    (
        "dragon-quest-the-journey-of-the-cursed-king-ps2",
        &[0x8, 0x40, 0x80, 0x2e40],
    ),
    ("kingdom-hearts-ii-ps2", &[0, 8, 11, 12, 0x1600, 0xb4df]),
    ("devil-may-cry-ps2-slot-1", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-2", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-3", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-4", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-5", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-6", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-7", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-8", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-9", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-slot-10", &[8, 0x10, 0x634, 0x96f]),
    ("devil-may-cry-ps2-system", &[0, 4, 0xb, 0x103]),
    (
        "soulcalibur-ii-ps2-europe",
        &[0, 0x100, 0x1ff5, 0x1ff6, 0x1ff8, 0x1ffc],
    ),
    (
        "soulcalibur-ii-ps2-usa",
        &[0, 0x100, 0x1ff5, 0x1ff6, 0x1ff8, 0x1ffc],
    ),
    (
        "soulcalibur-ii-ps2-japan",
        &[0, 0x100, 0x1ff5, 0x1ff6, 0x1ff8, 0x1ffc],
    ),
    (
        "soulcalibur-ii-ps2-korea",
        &[0, 0x100, 0x1ff5, 0x1ff6, 0x1ff8, 0x1ffc],
    ),
    ("timesplitters-2-ps2", &[4, 0x100, 0x20f4f, 0x20f50]),
    ("final-fantasy-x-ps2", &[0x1a, 0x40, 0x3d88, 0x64f3, 0x64f4]),
    ("the-bouncer-ps2", &[0x1470, 0x15df, 0x142c, 0x142f]),
];

fn identity(registry: &SaveGameRegistry, id: &str) -> SaveGameIdentity {
    registry
        .definitions()
        .into_iter()
        .find(|definition| definition.identity.id == id)
        .unwrap_or_else(|| panic!("{id} is not registered"))
        .identity
}

fn input(bytes: Vec<u8>, id: &str) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes,
        selected_game: Some(id.into()),
        rom_sha1: None,
    }
}

/// A different legal value for `field`, or `None` for a read-only or free-text field.
fn other_value(field: &SaveField) -> Option<SaveValue> {
    if !field.editable {
        return None;
    }
    let max = field.constraint_max();
    match &field.value {
        SaveValue::Bool(value) => Some(SaveValue::Bool(!value)),
        SaveValue::Enum(current) => field
            .constraints
            .choices
            .iter()
            .find(|choice| *choice != current)
            .map(|choice| SaveValue::Enum(choice.clone())),
        SaveValue::U32(value) => {
            let value = i64::from(*value);
            let next = if value < max { value + 1 } else { value - 1 };
            Some(SaveValue::U32(u32::try_from(next).ok()?))
        }
        _ => None,
    }
}

trait ConstraintMax {
    fn constraint_max(&self) -> i64;
}

impl ConstraintMax for SaveField {
    fn constraint_max(&self) -> i64 {
        self.constraints.max.unwrap_or(i64::from(u32::MAX) - 1)
    }
}

fn changed_bytes(before: &[u8], after: &[u8]) -> usize {
    assert_eq!(before.len(), after.len());
    before.iter().zip(after).filter(|(a, b)| a != b).count()
}

fn check_save(id: &str, path: &std::path::Path, every_field: bool) {
    let registry = SaveGameRegistry::default();
    let game = identity(&registry, id);
    let outer = std::fs::read(path).unwrap();
    let source = input(outer.clone(), id);
    let label = path.display();
    let document = registry
        .parse(&source, &game)
        .unwrap_or_else(|error| panic!("{label}: {error}"));
    assert!(
        matches!(
            document.integrity.state,
            SaveIntegrityState::Valid | SaveIntegrityState::ValidWithWarnings
        ),
        "{label}: {:?}",
        document.integrity
    );
    let untouched = registry.apply(&source, &game, &[], false).unwrap();
    assert!(
        untouched.bytes.as_ref().is_none_or(|bytes| *bytes == outer),
        "{label}: no-op changed bytes"
    );
    let (container, inner) = unwrap_save_container_for(&outer, Some(id)).unwrap();
    let candidates: Vec<&SaveField> = document
        .fields
        .iter()
        .filter(|field| other_value(field).is_some())
        .collect();
    if candidates.is_empty() {
        let name = path.file_name().unwrap().to_string_lossy();
        assert!(
            name.starts_with("deleted"),
            "{label}: no editable field in a used save"
        );
        return;
    }
    let step = if every_field {
        1
    } else {
        (candidates.len() / 6).max(1)
    };
    for field in candidates.into_iter().step_by(step) {
        let value = other_value(field).unwrap();
        let edit = SaveEdit {
            field: field.id.clone(),
            value: value.clone(),
        };
        let result = registry
            .apply(&source, &game, std::slice::from_ref(&edit), false)
            .unwrap_or_else(|error| panic!("{label}: {} {value:?}: {error}", field.id));
        let edited = result.bytes.expect("edited bytes");
        let reread = registry.parse(&input(edited.clone(), id), &game).unwrap();
        let stored = reread
            .fields
            .iter()
            .find(|candidate| candidate.id == field.id)
            .unwrap();
        assert_eq!(
            stored.value, value,
            "{label}: {} did not round-trip",
            field.id
        );
        assert!(
            matches!(
                reread.integrity.state,
                SaveIntegrityState::Valid | SaveIntegrityState::ValidWithWarnings
            ),
            "{label}: {} left {:?}",
            field.id,
            reread.integrity
        );
        let (after, edited_inner) = unwrap_save_container_for(&edited, Some(id)).unwrap();
        assert!(
            ENCRYPTED.contains(&id) || changed_bytes(&inner, &edited_inner) <= 16,
            "{label}: {} changed too many bytes",
            field.id
        );
        assert_eq!(
            after.wrap(&inner).unwrap(),
            outer,
            "{label}: {} touched bytes outside the game file",
            field.id
        );
        let _ = &container;
    }
}

#[test]
fn real_saves_load_edit_and_round_trip() {
    let Some(saves) = ps2_fixtures::saves_dir() else {
        // quality-reason: the Game Tools Collection saves are an external fixture set kept outside the repository.
        return;
    };
    for (id, folder) in GAMES {
        let mut loaded = 0;
        let mut seen_kinds = Vec::new();
        for path in ps2_fixtures::real_saves(&saves, folder) {
            let outer = std::fs::read(&path).unwrap();
            let Some((container, _)) = unwrap_save_container_for(&outer, Some(id)) else {
                continue;
            };
            let first_of_kind = !seen_kinds.contains(&container.kind());
            seen_kinds.push(container.kind());
            check_save(id, &path, first_of_kind);
            loaded += 1;
        }
        assert!(loaded > 0, "{id}: no real save loaded");
    }
}

#[test]
fn damaged_game_files_are_rejected_in_every_container() {
    let registry = SaveGameRegistry::default();
    for (id, _) in GAMES {
        let game = identity(&registry, id);
        let size = registry
            .definitions()
            .into_iter()
            .find(|definition| definition.identity.id == *id)
            .unwrap()
            .supported_save_sizes[0] as usize;
        let garbage: Vec<u8> = (0..size).map(|index| (index * 31 + 7) as u8).collect();
        for container in Container::ALL {
            let name = row_name(id);
            let outer = ps2_fixtures::build(container, &[(name, row_files(id, &garbage))]);
            let source = input(outer, id);
            let Ok(document) = registry.parse(&source, &game) else {
                continue;
            };
            assert_ne!(
                document.integrity.state,
                SaveIntegrityState::Valid,
                "{id} {container:?} accepted garbage"
            );
            let Some(edit) = document.fields.iter().find_map(|field| {
                other_value(field).map(|value| SaveEdit {
                    field: field.id.clone(),
                    value,
                })
            }) else {
                continue;
            };
            assert!(
                registry.apply(&source, &game, &[edit], false).is_err(),
                "{id} {container:?} edited garbage"
            );
        }
    }
}

fn row_name(id: &str) -> &'static str {
    crate::save::formats::SAVE_FILES
        .iter()
        .find(|row| row.game == id)
        .map(|row| row.directory_prefix)
        .unwrap()
}

/// The game's files for a payload: one file, or the primary file followed by equal-sized joined files.
fn row_files(id: &str, payload: &[u8]) -> Vec<(&'static str, Vec<u8>)> {
    use crate::save::formats::Ps2FileName;
    const JOINED_PRIMARY_SIZE: usize = 336;
    let row = crate::save::formats::SAVE_FILES
        .iter()
        .find(|row| row.game == id)
        .unwrap();
    let name = |name: &Ps2FileName| match name {
        Ps2FileName::Exact(name) => *name,
        Ps2FileName::SameAsDirectory => row.directory_prefix,
    };
    if row.then.is_empty() {
        return vec![(name(&row.file), payload.to_vec())];
    }
    let (primary, rest) = payload.split_at(JOINED_PRIMARY_SIZE);
    let size = rest.len() / row.then.len();
    let mut files = vec![(name(&row.file), primary.to_vec())];
    for (index, file) in row.then.iter().enumerate() {
        files.push((name(file), rest[index * size..(index + 1) * size].to_vec()));
    }
    files
}

/// The first used .hack slot's stored checksum, and the first and last bytes of its slot file.
fn dot_hack_guarded(inner: &[u8]) -> Vec<usize> {
    const SYSTEM: usize = 336;
    let slot = (0..12).find(|slot| inner[slot * 0x1c] != 0).unwrap();
    let size = (inner.len() - SYSTEM) / 12;
    let start = SYSTEM + slot * size;
    vec![slot * 0x1c + 0x16, start, start + 0x100, start + size - 1]
}

#[test]
fn a_bad_checksum_is_rejected_and_never_edited() {
    let Some(saves) = ps2_fixtures::saves_dir() else {
        // quality-reason: the Game Tools Collection saves are an external fixture set kept outside the repository.
        return;
    };
    let registry = SaveGameRegistry::default();
    let hacks = GAMES
        .iter()
        .filter(|(id, _)| id.starts_with("dot-hack-"))
        .map(|(id, _)| (*id, &[][..]));
    for (id, offsets) in GUARDED_BYTES.iter().copied().chain(hacks) {
        let folder = GAMES.iter().find(|(game, _)| *game == id).unwrap().1;
        let game = identity(&registry, id);
        let (container, inner, edit) = ps2_fixtures::real_saves(&saves, folder)
            .into_iter()
            .filter(|path| path.extension().is_some_and(|extension| extension == "ps2"))
            .find_map(|path| {
                let (container, inner) =
                    unwrap_save_container_for(&std::fs::read(path).unwrap(), Some(id))?;
                let valid = input(container.wrap(&inner).unwrap(), id);
                let edit = registry
                    .parse(&valid, &game)
                    .unwrap()
                    .fields
                    .iter()
                    .find_map(|field| {
                        other_value(field).map(|value| SaveEdit {
                            field: field.id.clone(),
                            value,
                        })
                    })?;
                Some((container, inner, edit))
            })
            .unwrap_or_else(|| panic!("{id}: no real save with an editable field"));
        let offsets = if id.starts_with("dot-hack-") {
            dot_hack_guarded(&inner)
        } else {
            offsets.to_vec()
        };
        for offset in offsets {
            let mut broken = inner.clone();
            broken[offset] ^= 0x01;
            let source = input(container.wrap(&broken).unwrap(), id);
            // A game with a checksum rule refuses to parse a broken save; one without reports it.
            if let Ok(document) = registry.parse(&source, &game) {
                assert_ne!(
                    document.integrity.state,
                    SaveIntegrityState::Valid,
                    "{id} {offset:#x}"
                );
            }
            assert!(
                registry
                    .apply(&source, &game, std::slice::from_ref(&edit), false)
                    .is_err(),
                "{id} {offset:#x} was edited"
            );
        }
    }
}
