//! Edits every save of a Game Tools Collection checkout, then writes the old values back.
//! The result MUST have the bytes of the original save, apart from [`KNOWN_DIFFERENCES`].
//! `mise run test-save-collection` fetches the pinned checkout and runs this test.

use std::collections::BTreeSet;
use std::path::PathBuf;

use rayon::prelude::*;

use super::gtc_collection::{files_under, game_directory, profiles_by_directory};
use super::gtc_real_saves::{another_value, input};
use crate::{
    SaveDocument, SaveEdit, SaveField, SaveGameIdentity, SaveGameRegistry, SaveIntegrityState,
    SaveRecognitionOutcome, SaveValue, split_game_selection,
};

/// Lower limits, so that saves cannot drop out of the test unseen.
const MIN_PROFILES: usize = 2_029;
const MIN_RESTORES: usize = 9_491;

/// Fields edited in each opened profile, spread from its first field to its last.
const EDITS_PER_PROFILE: usize = 6;

#[derive(Debug, PartialEq, Eq)]
enum Difference {
    /// The field's own limits do not allow the old value, so the editor refuses it.
    Refused,
    /// The restored save differs in this many bytes or fewer.
    Bytes(usize),
}

/// `(game directory, last part of the field id, difference, reason)`. An empty field part means every
/// field of the game. An entry that no save needs any more fails the test.
const KNOWN_DIFFERENCES: &[(&str, &str, Difference, &str)] = &[
    (
        "crash-bandicoot",
        "level_counter",
        // A signed `.psv` or `.vmp` file also gets another 20-byte signature.
        Difference::Bytes(22),
        "the longer title text overwrites two bytes after the end mark of the shorter one",
    ),
    (
        "f-zero-x",
        "time_ms",
        Difference::Bytes(3),
        "a first record time also sets the machine's default color",
    ),
    (
        "kirby-s-adventure",
        "current_level",
        Difference::Refused,
        "an empty slot has level 0, which is not a level of the game",
    ),
    (
        "legend-of-zelda-the-a-link-to-the-past",
        "",
        Difference::Bytes(19),
        "the game leaves the second copy of a new file unfinished; an edit completes it",
    ),
    (
        "mario-party-2",
        "bought",
        Difference::Bytes(2),
        "a bought minigame also counts as played",
    ),
    (
        "mission-impossible",
        "aiming_mode",
        Difference::Refused,
        "an empty slot has aiming mode 0, which is not a choice",
    ),
    (
        "pokemon-trading-card-game",
        "count",
        Difference::Bytes(2),
        "a card with copies also counts as collected",
    ),
    (
        "rayman-2-the-great-escape",
        "current_level",
        Difference::Bytes(4),
        "a new file stores level 0, which the game and the editor read as the first level",
    ),
    (
        "shin-megami-tensei-persona-3",
        "",
        Difference::Bytes(8),
        "the unused end of a memory card page's error correction data is written as zeros",
    ),
    (
        "super-smash-bros-brawl",
        "target_smash_level",
        Difference::Refused,
        "a new file has level 0, and the game offers levels 1 to 5",
    ),
];

#[derive(Default)]
struct Outcome {
    profiles: usize,
    restores: usize,
    failures: Vec<String>,
    used: BTreeSet<usize>,
}

struct Save<'a> {
    registry: &'a SaveGameRegistry,
    path: &'a str,
    bytes: &'a [u8],
}

impl Save<'_> {
    /// The game's own profiles that take this save. Detection also names the save on a card that
    /// holds several.
    fn profiles(&self, own: &[SaveGameIdentity]) -> Vec<SaveGameIdentity> {
        let is_own = |id: &str| own.iter().any(|profile| profile.id == id);
        let mut profiles: Vec<_> = self
            .registry
            .detect(&input(self.bytes, None))
            .candidates
            .into_iter()
            .map(|candidate| candidate.identity)
            .filter(|identity| is_own(split_game_selection(&identity.id).0))
            .collect();
        for identity in own {
            let is_detected = profiles
                .iter()
                .any(|profile| split_game_selection(&profile.id).0 == identity.id);
            let detected = self.registry.detect(&input(self.bytes, Some(&identity.id)));
            if !is_detected
                && !matches!(detected.outcome, SaveRecognitionOutcome::Unsupported { .. })
            {
                profiles.push(identity.clone());
            }
        }
        profiles
    }

    fn open(&self, game: &SaveGameIdentity) -> Option<SaveDocument> {
        let document = self
            .registry
            .parse(&input(self.bytes, Some(&game.id)), game)
            .ok()?;
        matches!(
            document.integrity.state,
            SaveIntegrityState::Valid | SaveIntegrityState::ValidWithWarnings
        )
        .then_some(document)
    }

    fn write(
        &self,
        bytes: &[u8],
        game: &SaveGameIdentity,
        field: &SaveField,
        value: SaveValue,
    ) -> crate::Result<Option<Vec<u8>>> {
        let edit = SaveEdit {
            field: field.id.clone(),
            value,
        };
        self.registry
            .apply(&input(bytes, Some(&game.id)), game, &[edit], false)
            .map(|result| result.bytes)
    }

    /// Writes another value and then the old one. `None` when the save takes no such edit, which
    /// other tests cover. `Some(None)` when every byte came back.
    fn restore(
        &self,
        game: &SaveGameIdentity,
        field: &SaveField,
        value: SaveValue,
    ) -> Option<Option<Difference>> {
        let edited = self.write(self.bytes, game, field, value).ok()??;
        let restored = match self.write(&edited, game, field, field.value.clone()) {
            Ok(Some(restored)) => restored,
            Ok(None) | Err(_) => return Some(Some(Difference::Refused)),
        };
        let resized = restored.len().abs_diff(self.bytes.len());
        let changed = restored
            .iter()
            .zip(self.bytes)
            .filter(|(new, old)| new != old)
            .count();
        let different = resized + changed;
        Some((different > 0).then_some(Difference::Bytes(different)))
    }

    fn known_difference(&self, field: &str, found: &Difference) -> Option<usize> {
        let (game, _) = self.path.split_once('/')?;
        KNOWN_DIFFERENCES
            .iter()
            .position(|(directory, part, allowed, _)| {
                let is_allowed = match (found, allowed) {
                    (Difference::Bytes(found), Difference::Bytes(most)) => found <= most,
                    _ => found == allowed,
                };
                let is_field = part.is_empty() || field.rsplit('.').next() == Some(*part);
                *directory == game && is_field && is_allowed
            })
    }

    fn check(&self, own: &[SaveGameIdentity]) -> Outcome {
        let mut outcome = Outcome::default();
        for game in self.profiles(own) {
            let Some(document) = self.open(&game) else {
                continue;
            };
            outcome.profiles += 1;
            let candidates: Vec<_> = document
                .fields
                .iter()
                .filter(|field| field.editable)
                .filter_map(|field| another_value(field).map(|value| (field, value)))
                .collect();
            let count = EDITS_PER_PROFILE.min(candidates.len());
            for index in 0..count {
                let spread = index * (candidates.len() - 1) / (count - 1).max(1);
                let (field, value) = &candidates[spread];
                let Some(found) = self.restore(&game, field, value.clone()) else {
                    continue;
                };
                outcome.restores += 1;
                let Some(found) = found else {
                    continue;
                };
                if let Some(known) = self.known_difference(&field.id, &found) {
                    outcome.used.insert(known);
                } else {
                    outcome.failures.push(format!(
                        "{} as {}, field {}: {:?} to {value:?} and back: {found:?}",
                        self.path, game.id, field.id, field.value
                    ));
                }
            }
        }
        outcome
    }
}

#[test]
#[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
fn an_edit_and_its_undo_keep_every_byte() {
    let root = PathBuf::from(std::env::var("GTC_SAVES_DIR").expect("set GTC_SAVES_DIR"));
    let mut saves = Vec::new();
    files_under(&root, &root, &mut saves);
    let registry = SaveGameRegistry::default();
    let profiles = profiles_by_directory(&registry, &saves);
    let check = |path: &String| {
        let bytes = std::fs::read(root.join(path)).expect("read the save");
        let save = Save {
            registry: &registry,
            path,
            bytes: &bytes,
        };
        let own = profiles.get(game_directory(path));
        save.check(own.map_or(&[][..], |own| own))
    };
    let outcomes: Vec<Outcome> = saves.par_iter().map(check).collect();
    let profiles: usize = outcomes.iter().map(|outcome| outcome.profiles).sum();
    let restores: usize = outcomes.iter().map(|outcome| outcome.restores).sum();
    let used: BTreeSet<usize> = outcomes
        .iter()
        .flat_map(|outcome| outcome.used.iter().copied())
        .collect();
    let mut failures: Vec<String> = outcomes
        .into_iter()
        .flat_map(|outcome| outcome.failures)
        .collect();
    failures.sort();
    let unused = KNOWN_DIFFERENCES.iter().enumerate();
    failures.extend(unused.filter(|(index, _)| !used.contains(index)).map(
        |(_, (game, field, ..))| {
            format!("{game} {field}: no save differs now; remove it from KNOWN_DIFFERENCES")
        },
    ));
    let summary = format!("{profiles} profiles opened, {restores} edits undone");
    eprintln!("{summary}");
    assert!(failures.is_empty(), "{summary}\n{}", failures.join("\n"));
    assert!(
        profiles >= MIN_PROFILES && restores >= MIN_RESTORES,
        "coverage shrank: {summary}"
    );
}
