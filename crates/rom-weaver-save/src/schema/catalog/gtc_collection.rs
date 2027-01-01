//! Opens and edits every save in a Game Tools Collection checkout.
//! `mise run test-save-collection` fetches the pinned checkout and runs this test.
//!
//! A save no profile of its game opens MUST be listed, with its reason, in
//! `tests/fixtures/save-collection-unopened.txt`. A listed save that opens fails too, so the list
//! stays true.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use super::gtc_real_saves::{another_value, apply_one, input};
use crate::{
    SaveDocument, SaveEdit, SaveField, SaveGameIdentity, SaveGameRegistry, SaveIntegrityState,
    SaveRecognitionOutcome, SaveValue, split_game_selection,
};

/// Lower limits, so that saves and profiles cannot drop out of the test unseen. Raise them when
/// support grows. Lower one only when the collection's pinned commit changes, or when a fix stops
/// a save from opening as the wrong game.
const MIN_RECOGNIZED_SAVES: usize = 530;
const MIN_OPENED_PROFILES: usize = 2_178;
const MIN_EDITS: usize = 10_282;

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
pub(super) fn files_under(root: &Path, dir: &Path, found: &mut Vec<String>) {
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

/// The listed saves no profile of their game opens. `# ` starts a reason; `directory: file file` lists its saves.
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
pub(super) fn profiles_by_directory(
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
pub(super) fn game_directory(save: &str) -> &str {
    let end = save
        .match_indices('/')
        .nth(1)
        .map_or(save.len(), |(at, _)| at);
    &save[..end]
}

#[derive(Default)]
struct Outcome {
    recognized: bool,
    /// A profile of the directory's game opens the save.
    opened_by_own: bool,
    opened_profiles: usize,
    edits: usize,
    failures: Vec<String>,
}

/// Whether `identity`, without its slot directory, is one of `profiles`.
pub(super) fn is_one_of(identity: &SaveGameIdentity, profiles: &[SaveGameIdentity]) -> bool {
    let (game, _) = split_game_selection(&identity.id);
    profiles.iter().any(|profile| profile.id == game)
}

/// The editable fields to edit in one opened profile, each with another value for it.
pub(super) fn sampled_edits(document: &SaveDocument) -> Vec<(&SaveField, SaveValue)> {
    let candidates: Vec<(&SaveField, SaveValue)> = document
        .fields
        .iter()
        .filter(|field| field.editable)
        .filter_map(|field| another_value(field).map(|value| (field, value)))
        .collect();
    let count = EDITS_PER_PROFILE.min(candidates.len());
    (0..count)
        .map(|index| {
            let spread = index * (candidates.len() - 1) / (count - 1).max(1);
            candidates[spread].clone()
        })
        .collect()
}

pub(super) struct Save<'a> {
    pub(super) registry: &'a SaveGameRegistry,
    pub(super) path: &'a str,
    pub(super) bytes: &'a [u8],
}

impl Save<'_> {
    /// The profiles detection names without a selection.
    pub(super) fn detected(&self) -> Vec<SaveGameIdentity> {
        let detected = self.registry.detect(&input(self.bytes, None));
        detected
            .candidates
            .into_iter()
            .map(|candidate| candidate.identity)
            .collect()
    }

    /// Adds each of `own` that is not in `profiles` and takes the save when it is selected.
    pub(super) fn add_selectable(
        &self,
        profiles: &mut Vec<SaveGameIdentity>,
        own: &[SaveGameIdentity],
    ) {
        for identity in own {
            let listed = |profile: &SaveGameIdentity| {
                split_game_selection(&profile.id).0 == identity.id.as_str()
            };
            if profiles.iter().any(listed) {
                continue;
            }
            let selected = input(self.bytes, Some(&identity.id));
            if !matches!(
                self.registry.detect(&selected).outcome,
                SaveRecognitionOutcome::Unsupported { .. }
            ) {
                profiles.push(identity.clone());
            }
        }
    }

    /// Parses the save as `game`. `None` when the profile does not take this save, such as an empty
    /// slot, a damaged save or another region's layout.
    pub(super) fn parse_intact(&self, game: &SaveGameIdentity) -> Option<SaveDocument> {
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

    /// The profiles to open: those detection names by itself, then those of the directory's game
    /// that take the save when they are selected.
    fn profiles(&self, own: &[SaveGameIdentity], outcome: &mut Outcome) -> Vec<SaveGameIdentity> {
        let mut profiles = self.detected();
        let is_own = |identity: &SaveGameIdentity| is_one_of(identity, own);
        outcome.recognized = profiles.iter().any(is_own);
        let file = self.path.rsplit('/').next().unwrap_or_default();
        if !file.starts_with("filled") && !SHARED_CARDS.contains(&self.path) {
            self.check_detected(
                profiles.iter().filter(|id| !is_own(id)),
                &mut outcome.failures,
            );
        }
        self.add_selectable(&mut profiles, own);
        profiles
    }

    fn check_detected<'b>(
        &self,
        others: impl Iterator<Item = &'b SaveGameIdentity>,
        failures: &mut Vec<String>,
    ) {
        let found: BTreeSet<&str> = others.map(|identity| identity.id.as_str()).collect();
        if !found.is_empty() {
            failures.push(format!("{}: detected as another game {found:?}", self.path));
        }
    }

    /// Opens the save as `game` and checks that the profile accepts it without an edit.
    fn open(&self, game: &SaveGameIdentity, failures: &mut Vec<String>) -> Option<SaveDocument> {
        let document = self.parse_intact(game)?;
        match self
            .registry
            .apply(&input(self.bytes, Some(&game.id)), game, &[], false)
        {
            Ok(_) => {}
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
        let edit = SaveEdit {
            field: field.id.clone(),
            value: value.clone(),
        };
        let (edited, held) = match apply_one(self.registry, game, self.bytes, edit) {
            Ok(written) => written,
            Err(error) if breaks_linked_rule(&error) => return Ok(false),
            Err(error) => return Err(format!("edit failed: {error}")),
        };
        if edited.len() != self.bytes.len() {
            return Err(format!("the edit wrote {} bytes", edited.len()));
        }
        if held.as_ref() != Some(value) {
            return Err(format!("wrote {value:?}, read {held:?}"));
        }
        Ok(true)
    }

    fn check_edits(&self, game: &SaveGameIdentity, document: &SaveDocument, outcome: &mut Outcome) {
        let edits = sampled_edits(document);
        let mut accepted = 0;
        for (field, value) in &edits {
            match self.edit(game, field, value) {
                Ok(true) => accepted += 1,
                Ok(false) => {}
                Err(problem) => outcome.failures.push(format!(
                    "{} as {}, field {}: {problem}",
                    self.path, game.id, field.id
                )),
            }
        }
        if !edits.is_empty() && accepted == 0 {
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
                outcome.opened_by_own |= is_one_of(&game, own);
                self.check_edits(&game, &document, &mut outcome);
            }
        }
        outcome
    }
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
    let check = |path: &String| {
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
        match (outcome.opened_by_own, unopened.contains(path)) {
            (false, false) => outcome
                .failures
                .push(format!("{path}: no profile of its game opens it")),
            (true, true) => outcome.failures.push(format!(
                "{path}: opens now; remove it from save-collection-unopened.txt"
            )),
            _ => {}
        }
        outcome
    };
    let outcomes: Vec<Outcome> = saves.par_iter().map(check).collect();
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
