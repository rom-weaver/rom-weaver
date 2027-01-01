//! Edits every save of a Game Tools Collection checkout, then writes the old values back.
//! The result MUST have the bytes of the original save, apart from [`KNOWN_DIFFERENCES`].
//! Point `GTC_SAVES_DIR` at its `tests/saves` directory and run with `--ignored`.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::{
    SaveDetectionInput, SaveDocument, SaveEdit, SaveField, SaveGameIdentity, SaveGameRegistry,
    SaveIntegrityState, SaveRecognitionOutcome, SaveValue, split_game_selection,
};

/// Lower limits, so that saves cannot drop out of the test unseen.
const MIN_PROFILES: usize = 1_989;
const MIN_RESTORES: usize = 9_343;

/// Fields edited in each opened profile, spread from its first field to its last.
const EDITS_PER_PROFILE: usize = 6;

/// A platform directory of the collection and the catalog's ids for it.
const PLATFORMS: &[(&str, &[&str])] = &[
    ("dreamcast", &["dreamcast"]),
    ("game-boy", &["game-boy"]),
    ("game-boy-advance", &["game-boy-advance", "gba"]),
    ("game-boy-color", &["game-boy-color"]),
    ("gamecube", &["gamecube"]),
    ("master-system", &["master-system"]),
    ("mega-drive", &["genesis"]),
    ("nintendo-3ds", &["nintendo-3ds"]),
    ("nintendo-64", &["nintendo-64", "n64"]),
    ("nintendo-ds", &["nintendo-ds", "nds"]),
    ("nintendo-entertainment-system", &["nes"]),
    ("pc-engine-cd", &["pc-engine-cd"]),
    ("playstation", &["playstation"]),
    ("playstation-2", &["playstation-2"]),
    ("playstation-portable", &["psp"]),
    ("saturn", &["saturn"]),
    ("steam", &["steam"]),
    ("super-nintendo", &["snes"]),
    ("wii", &["wii"]),
];

/// Game directories whose profiles have another name. Every other directory's name starts the ids
/// of its profiles.
const PROFILE_NAMES: &[(&str, &[&str])] = &[
    ("akumajou-dracula-x-chi-no-rondo", &["rondo-of-blood-japan"]),
    ("bouncer-the", &["the-bouncer"]),
    ("final-fantasy", &["final-fantasy-nes"]),
    ("kirby-s-adventure", &["kirbys-adventure"]),
    (
        "legend-of-zelda-the-a-link-to-the-past",
        &["zelda-a-link-to-the-past"],
    ),
    (
        "legend-of-zelda-the-link-s-awakening",
        &["zelda-links-awakening"],
    ),
    ("legend-of-zelda-the-majora-s-mask", &["zelda-majoras-mask"]),
    (
        "legend-of-zelda-the-ocarina-of-time",
        &["zelda-ocarina-of-time"],
    ),
    (
        "legend-of-zelda-the-oracle-of-ages",
        &["zelda-oracle-of-ages"],
    ),
    (
        "legend-of-zelda-the-oracle-of-seasons",
        &["zelda-oracle-of-seasons"],
    ),
    (
        "legend-of-zelda-the-the-minish-cap",
        &["zelda-the-minish-cap"],
    ),
    (
        "legend-of-zelda-the-the-wind-waker",
        &["legend-of-zelda-the-wind-waker"],
    ),
    (
        "pokemon-gold-silver-and-crystal",
        &["pokemon-gold", "pokemon-silver", "pokemon-crystal"],
    ),
    (
        "pokemon-red-blue-and-yellow",
        &["pokemon-red", "pokemon-blue", "pokemon-yellow"],
    ),
    ("shin-megami-tensei-persona-3", &["persona-3"]),
    (
        "super-mario-rpg-legend-of-the-seven-stars",
        &["super-mario-rpg"],
    ),
    ("yoshi-s-story", &["yoshis-story"]),
];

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

/// Every file under `dir`, as `/`-separated paths relative to `root`.
fn files_under(root: &Path, dir: &Path, found: &mut Vec<String>) {
    for entry in std::fs::read_dir(dir).expect("list the collection") {
        let path = entry.expect("read a directory entry").path();
        if path.is_dir() {
            files_under(root, &path, found);
            continue;
        }
        let parts: Vec<_> = path
            .strip_prefix(root)
            .expect("path is under the root")
            .iter()
            .map(|part| part.to_str().expect("UTF-8 name"))
            .collect();
        found.push(parts.join("/"));
    }
}

fn starts_id(id: &str, name: &str) -> bool {
    id.strip_prefix(name)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
}

fn find<'a>(table: &'a [(&str, &[&str])], name: &str) -> Option<&'a [&'a str]> {
    table
        .iter()
        .find(|(key, _)| *key == name)
        .map(|(_, value)| *value)
}

/// The game and platform directories of a save.
fn directories(path: &str) -> Option<(&str, &str)> {
    let (game, rest) = path.split_once('/')?;
    Some((game, rest.split_once('/')?.0))
}

/// The catalog's profiles for the directory of a save.
fn own_profiles(
    registry: &SaveGameRegistry,
    games: &BTreeSet<&str>,
    path: &str,
) -> Vec<SaveGameIdentity> {
    let Some((game, platform)) = directories(path) else {
        return Vec::new();
    };
    let own_name = [game];
    let names = find(PROFILE_NAMES, game).unwrap_or(&own_name);
    let platforms = find(PLATFORMS, platform).unwrap_or_default();
    // `golden-sun` also starts the ids of `golden-sun-the-lost-age`, which has a directory.
    let is_sequel = |id: &str| {
        games
            .iter()
            .any(|other| *other != game && starts_id(other, game) && starts_id(id, other))
    };
    registry
        .definitions()
        .into_iter()
        .filter(|definition| platforms.contains(&definition.platform.as_str()))
        .map(|definition| definition.identity)
        .filter(|identity| names.iter().any(|name| starts_id(&identity.id, name)))
        .filter(|identity| !is_sequel(&identity.id))
        .collect()
}

/// A value the field does not hold now: its maximum or minimum, the other flag, another choice.
fn another_value(field: &SaveField) -> Option<SaveValue> {
    let number = |current: i64| match field.constraints.max {
        Some(max) if max != current => max,
        _ => field.constraints.min.unwrap_or(0),
    };
    match &field.value {
        SaveValue::U32(current) => {
            Some(SaveValue::U32(number(i64::from(*current)).try_into().ok()?))
        }
        SaveValue::I32(current) => {
            Some(SaveValue::I32(number(i64::from(*current)).try_into().ok()?))
        }
        SaveValue::Bool(current) => Some(SaveValue::Bool(!current)),
        SaveValue::Enum(current) => field
            .constraints
            .choices
            .iter()
            .find(|choice| *choice != current)
            .map(|choice| SaveValue::Enum(choice.clone())),
        _ => None,
    }
}

fn input(bytes: &[u8], game: Option<&str>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes: bytes.to_vec(),
        selected_game: game.map(String::from),
        rom_sha1: None,
    }
}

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
    fn profiles(&self, own: Vec<SaveGameIdentity>) -> Vec<SaveGameIdentity> {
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
                profiles.push(identity);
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
        let (game, _) = directories(self.path)?;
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

    fn check(&self, own: Vec<SaveGameIdentity>) -> Outcome {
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

/// Runs `check` on every item, on all cores.
fn in_parallel<T: Sync, R: Send>(items: &[T], check: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let next = AtomicUsize::new(0);
    let results = Mutex::new(Vec::with_capacity(items.len()));
    let workers = std::thread::available_parallelism().map_or(1, usize::from);
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| {
                while let Some(item) = items.get(next.fetch_add(1, Ordering::Relaxed)) {
                    let result = check(item);
                    results.lock().expect("no worker panicked").push(result);
                }
            });
        }
    });
    results.into_inner().expect("no worker panicked")
}

#[test]
#[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
fn an_edit_and_its_undo_keep_every_byte() {
    let root = PathBuf::from(std::env::var("GTC_SAVES_DIR").expect("set GTC_SAVES_DIR"));
    let mut saves = Vec::new();
    files_under(&root, &root, &mut saves);
    let games: BTreeSet<&str> = saves
        .iter()
        .filter_map(|path| directories(path))
        .map(|(game, _)| game)
        .collect();
    let registry = SaveGameRegistry::default();
    let outcomes = in_parallel(&saves, |path| {
        let bytes = std::fs::read(root.join(path)).expect("read the save");
        let save = Save {
            registry: &registry,
            path,
            bytes: &bytes,
        };
        save.check(own_profiles(&registry, &games, path))
    });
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
