//! Opens and edits every save in a Game Tools Collection checkout.
//! `mise run test-save-collection` fetches the pinned checkout and runs this test.
//!
//! A save no profile opens MUST be listed, with its reason, in
//! `tests/fixtures/save-collection-unopened.txt`. A listed save that opens fails too, so the list
//! stays true.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::{
    SaveDetectionInput, SaveDocument, SaveEdit, SaveField, SaveGameIdentity, SaveGameRegistry,
    SaveIntegrityState, SaveRecognitionOutcome, SaveValue, split_game_selection,
};

/// Lower limits, so that saves and profiles cannot drop out of the test unseen. Raise them when
/// support grows; lower one only when the collection's pinned commit changes.
const MIN_RECOGNIZED_SAVES: usize = 530;
const MIN_OPENED_PROFILES: usize = 2_146;
const MIN_EDITS: usize = 10_180;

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

/// Single-game saves that detection takes for another game.
const MISTAKEN_FOR_ANOTHER_GAME: &[(&str, &str)] = &[
    (
        "final-fantasy-vi/super-nintendo/japan.sav",
        "final-fantasy-v",
    ),
    ("final-fantasy-vi/super-nintendo/usa.sav", "final-fantasy-v"),
];

/// Cards that hold several games on purpose, so detection names more than the directory's game.
const SHARED_CARDS: &[&str] = &["dead-or-alive-2/playstation-2/deleted.ps2"];

/// Codes of rules that tie one field to another, such as current HP to maximum HP. A profile MAY
/// refuse a single edit with one of them.
const LINKED_FIELD_RULES: &[&str] = &[
    "chrono_cross_hp_above_max",
    "golden_axe_warrior_equipped_item",
    "phantasy_star_item_gap",
    "save_resource_capacity",
];

fn breaks_linked_rule(error: &rom_weaver_core::RomWeaverError) -> bool {
    let message = error.to_string();
    LINKED_FIELD_RULES
        .iter()
        .any(|code| message.ends_with(&format!("[{code}]")))
}

/// Every file under `dir`, as `/`-separated paths relative to `root`.
fn files_under(root: &Path, dir: &Path, found: &mut Vec<String>) {
    for entry in std::fs::read_dir(dir).expect("list the collection") {
        let path = entry.expect("read a directory entry").path();
        if path.is_dir() {
            files_under(root, &path, found);
        } else {
            let relative = path.strip_prefix(root).expect("path is under the root");
            let parts: Vec<_> = relative
                .iter()
                .map(|part| part.to_str().expect("UTF-8 name"))
                .collect();
            found.push(parts.join("/"));
        }
    }
}

/// The listed saves no profile opens. `# ` starts a reason; `directory: file file` lists its saves.
fn unopened_saves(list: &str) -> BTreeSet<String> {
    let mut saves = BTreeSet::new();
    let mut has_reason = false;
    for line in list.lines().filter(|line| !line.is_empty()) {
        if line.starts_with("# ") {
            has_reason = true;
            continue;
        }
        assert!(has_reason, "no reason above: {line}");
        let (directory, files) = line.split_once(": ").expect("`directory: file file`");
        for file in files.split(' ') {
            let save = format!("{directory}/{file}");
            assert!(saves.insert(save), "{directory}/{file} is listed twice");
        }
    }
    saves
}

/// The profiles of each game directory's platform directories.
fn profiles_by_directory(
    registry: &SaveGameRegistry,
    saves: &[String],
) -> BTreeMap<String, Vec<SaveGameIdentity>> {
    let games: BTreeSet<&str> = saves
        .iter()
        .filter_map(|save| save.split('/').next())
        .collect();
    let starts = |id: &str, name: &str| {
        id.strip_prefix(name)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
    };
    let definitions = registry.definitions();
    let mut found = BTreeMap::new();
    for save in saves {
        let directory = game_directory(save);
        let Some((game, platform)) = directory.split_once('/') else {
            continue;
        };
        if found.contains_key(directory) {
            continue;
        }
        let platforms = PLATFORMS
            .iter()
            .find(|(name, _)| *name == platform)
            .map_or(&[][..], |(_, ids)| ids);
        let own_name = [game];
        let names = PROFILE_NAMES
            .iter()
            .find(|(name, _)| *name == game)
            .map_or(&own_name[..], |(_, names)| names);
        // `golden-sun` also starts the ids of `golden-sun-the-lost-age`, which has a directory.
        let sequels: Vec<&str> = games
            .iter()
            .copied()
            .filter(|other| *other != game && starts(other, game))
            .collect();
        let profiles = definitions
            .iter()
            .filter(|definition| platforms.contains(&definition.platform.as_str()))
            .map(|definition| &definition.identity)
            .filter(|identity| names.iter().any(|name| starts(&identity.id, name)))
            .filter(|identity| !sequels.iter().any(|name| starts(&identity.id, name)))
            .cloned()
            .collect();
        found.insert(directory.to_string(), profiles);
    }
    found
}

/// `game/platform` of a save's path.
fn game_directory(save: &str) -> &str {
    let end = save
        .match_indices('/')
        .nth(1)
        .map_or(save.len(), |(at, _)| at);
    &save[..end]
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

#[derive(Default)]
struct Outcome {
    recognized: bool,
    opened_profiles: usize,
    edits: usize,
    failures: Vec<String>,
}

struct Save<'a> {
    registry: &'a SaveGameRegistry,
    path: &'a str,
    bytes: &'a [u8],
}

impl Save<'_> {
    fn input(bytes: &[u8], game: Option<&str>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: game.map(String::from),
            rom_sha1: None,
        }
    }

    /// The profiles to open: those detection names by itself, then those of the directory's game
    /// that take the save when they are selected.
    fn profiles(&self, own: &[SaveGameIdentity], outcome: &mut Outcome) -> Vec<SaveGameIdentity> {
        let detected = self.registry.detect(&Self::input(self.bytes, None));
        let mut profiles: Vec<SaveGameIdentity> = detected
            .candidates
            .into_iter()
            .map(|candidate| candidate.identity)
            .collect();
        let is_own = |identity: &SaveGameIdentity| {
            let (game, _) = split_game_selection(&identity.id);
            own.iter().any(|profile| profile.id == game)
        };
        outcome.recognized = profiles.iter().any(is_own);
        let file = self.path.rsplit('/').next().unwrap_or_default();
        if !file.starts_with("filled") && !SHARED_CARDS.contains(&self.path) {
            self.check_detected(
                profiles.iter().filter(|id| !is_own(id)),
                &mut outcome.failures,
            );
        }
        for identity in own {
            let listed = |profile: &SaveGameIdentity| {
                split_game_selection(&profile.id).0 == identity.id.as_str()
            };
            if profiles.iter().any(listed) {
                continue;
            }
            let selected = Self::input(self.bytes, Some(&identity.id));
            let outcome = self.registry.detect(&selected).outcome;
            if !matches!(outcome, SaveRecognitionOutcome::Unsupported { .. }) {
                profiles.push(identity.clone());
            }
        }
        profiles
    }

    fn check_detected<'b>(
        &self,
        others: impl Iterator<Item = &'b SaveGameIdentity>,
        failures: &mut Vec<String>,
    ) {
        let found: BTreeSet<&str> = others.map(|identity| identity.id.as_str()).collect();
        let known: BTreeSet<&str> = MISTAKEN_FOR_ANOTHER_GAME
            .iter()
            .filter(|(path, _)| *path == self.path)
            .map(|(_, game)| *game)
            .collect();
        if found != known {
            failures.push(format!(
                "{}: detected as another game {found:?}, known {known:?}",
                self.path
            ));
        }
    }

    /// Parses the save as `game` and checks that a save without edits keeps every byte. `None`
    /// when the profile does not take this save, such as an empty slot, a damaged save or another
    /// region's layout.
    fn open(&self, game: &SaveGameIdentity, failures: &mut Vec<String>) -> Option<SaveDocument> {
        let input = Self::input(self.bytes, Some(&game.id));
        let document = self.registry.parse(&input, game).ok()?;
        if !matches!(
            document.integrity.state,
            SaveIntegrityState::Valid | SaveIntegrityState::ValidWithWarnings
        ) {
            return None;
        }
        match self.registry.apply(&input, game, &[], false) {
            Ok(result) if result.bytes.as_ref().is_none_or(|out| out == self.bytes) => {}
            Ok(_) => failures.push(format!(
                "{} as {}: changed without an edit",
                self.path, game.id
            )),
            Err(error) if breaks_linked_rule(&error) => return None,
            Err(error) => {
                failures.push(format!("{} as {}: no edit: {error}", self.path, game.id));
            }
        }
        Some(document)
    }

    /// Writes `value` and reads it back. `false` when a linked field forbids the edit.
    fn edit(
        &self,
        game: &SaveGameIdentity,
        field: &SaveField,
        value: &SaveValue,
    ) -> Result<bool, String> {
        let edits = [SaveEdit {
            field: field.id.clone(),
            value: value.clone(),
        }];
        let input = Self::input(self.bytes, Some(&game.id));
        let edited = match self.registry.apply(&input, game, &edits, false) {
            Ok(result) => result.bytes.ok_or("the edit wrote nothing")?,
            Err(error) if breaks_linked_rule(&error) => return Ok(false),
            Err(error) => return Err(format!("edit failed: {error}")),
        };
        if edited.len() != self.bytes.len() {
            return Err(format!("the edit wrote {} bytes", edited.len()));
        }
        let reread = self
            .registry
            .parse(&Self::input(&edited, Some(&game.id)), game)
            .map_err(|error| format!("the edited save does not open: {error}"))?;
        let held = reread.fields.iter().find(|other| other.id == field.id);
        match held {
            Some(held) if held.value == *value => Ok(true),
            held => Err(format!(
                "wrote {value:?}, read {:?}",
                held.map(|held| &held.value)
            )),
        }
    }

    fn check_edits(&self, game: &SaveGameIdentity, document: &SaveDocument, outcome: &mut Outcome) {
        let candidates: Vec<(&SaveField, SaveValue)> = document
            .fields
            .iter()
            .filter(|field| field.editable)
            .filter_map(|field| another_value(field).map(|value| (field, value)))
            .collect();
        let count = EDITS_PER_PROFILE.min(candidates.len());
        let mut accepted = 0;
        for index in 0..count {
            let spread = index * (candidates.len() - 1) / (count - 1).max(1);
            let (field, value) = &candidates[spread];
            match self.edit(game, field, value) {
                Ok(true) => accepted += 1,
                Ok(false) => {}
                Err(problem) => outcome.failures.push(format!(
                    "{} as {}, field {}: {problem}",
                    self.path, game.id, field.id
                )),
            }
        }
        if count > 0 && accepted == 0 {
            outcome
                .failures
                .push(format!("{} as {}: took no edit", self.path, game.id));
        }
        outcome.edits += accepted;
    }

    fn check(&self, own: &[SaveGameIdentity]) -> Outcome {
        let mut outcome = Outcome::default();
        for game in self.profiles(own, &mut outcome) {
            if let Some(document) = self.open(&game, &mut outcome.failures) {
                outcome.opened_profiles += 1;
                self.check_edits(&game, &document, &mut outcome);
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
fn every_collection_save_opens_edits_and_reads_back() {
    let root = PathBuf::from(std::env::var("GTC_SAVES_DIR").expect("set GTC_SAVES_DIR"));
    let list =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/save-collection-unopened.txt");
    let list = std::fs::read_to_string(list).expect("read the list of unopened saves");
    let unopened = unopened_saves(&list);
    let mut saves = Vec::new();
    files_under(&root, &root, &mut saves);
    let registry = SaveGameRegistry::default();
    let profiles = profiles_by_directory(&registry, &saves);
    let outcomes = in_parallel(&saves, |path| {
        let bytes = std::fs::read(root.join(path)).expect("read the save");
        let save = Save {
            registry: &registry,
            path,
            bytes: &bytes,
        };
        let own = profiles
            .get(game_directory(path))
            .map_or(&[][..], |own| own);
        let mut outcome = save.check(own);
        match (outcome.opened_profiles > 0, unopened.contains(path)) {
            (false, false) => outcome
                .failures
                .push(format!("{path}: no profile opens it")),
            (true, true) => outcome.failures.push(format!(
                "{path}: opens now; remove it from save-collection-unopened.txt"
            )),
            _ => {}
        }
        outcome
    });
    let mut failures: Vec<String> = unopened
        .iter()
        .filter(|path| !saves.contains(*path))
        .map(|path| format!("{path}: listed as unopened but not in the collection"))
        .collect();
    let recognized = outcomes.iter().filter(|outcome| outcome.recognized).count();
    let opened: usize = outcomes.iter().map(|outcome| outcome.opened_profiles).sum();
    let edits: usize = outcomes.iter().map(|outcome| outcome.edits).sum();
    let summary = format!(
        "{} saves, {} opened, {recognized} recognized without a selection, {opened} profiles opened, {edits} edits read back",
        saves.len(),
        saves.len() - unopened.len(),
    );
    eprintln!("{summary}");
    failures.extend(outcomes.into_iter().flat_map(|outcome| outcome.failures));
    failures.sort();
    assert!(failures.is_empty(), "{summary}\n{}", failures.join("\n"));
    assert!(
        recognized >= MIN_RECOGNIZED_SAVES && opened >= MIN_OPENED_PROFILES && edits >= MIN_EDITS,
        "coverage shrank: {summary}"
    );
}

#[test]
fn the_unopened_list_needs_a_reason_and_names_each_save_once() {
    let saves =
        unopened_saves("# Blank\ngame/system: a.sav b.sav\n\n# Damaged\ngame/system/eu: c.sav\n");
    let expected = [
        "game/system/a.sav",
        "game/system/b.sav",
        "game/system/eu/c.sav",
    ];
    assert!(saves.iter().eq(expected.iter()));
    for invalid in [
        "game/system: a.sav\n",
        "# Blank\ngame/system: a.sav a.sav\n",
    ] {
        assert!(std::panic::catch_unwind(|| unopened_saves(invalid)).is_err());
    }
}
