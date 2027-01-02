//! Runs the Part 3 ports against the real saves in a Game Tools Collection checkout.
//! Point `GTC_SAVES_DIR` at its `tests/saves` directory and run with `--ignored`.

use std::path::PathBuf;

use crate::{
    SaveDetectionInput, SaveEdit, SaveField, SaveFieldKind, SaveGameIdentity, SaveGameRegistry,
    SaveValue,
};

/// `(game id, path under tests/saves)`. Dreamcast Visual Memory Unit (VMU) images are listed too.
const SAVES: &[(&str, &str)] = &[
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        "marvel-vs-capcom-2-new-age-of-heroes/dreamcast/usa.bin",
    ),
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        "marvel-vs-capcom-2-new-age-of-heroes/dreamcast/europe.bin",
    ),
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        "marvel-vs-capcom-2-new-age-of-heroes/dreamcast/japan.bin",
    ),
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        "marvel-vs-capcom-2-new-age-of-heroes/dreamcast/usa.dci",
    ),
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        "marvel-vs-capcom-2-new-age-of-heroes/dreamcast/europe.dci",
    ),
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        "marvel-vs-capcom-2-new-age-of-heroes/dreamcast/japan.dci",
    ),
    (
        "super-mario-galaxy",
        "super-mario-galaxy/wii/usa/GameData.bin",
    ),
    (
        "super-mario-galaxy",
        "super-mario-galaxy/wii/japan/GameData.bin",
    ),
    (
        "super-mario-galaxy",
        "super-mario-galaxy/wii/korea/GameData.bin",
    ),
    (
        "super-mario-galaxy",
        "super-mario-galaxy/wii/europeaustralia/GameData.bin",
    ),
    (
        "super-mario-galaxy-2",
        "super-mario-galaxy-2/wii/usa/GameData.bin",
    ),
    (
        "super-mario-galaxy-2",
        "super-mario-galaxy-2/wii/japan/GameData.bin",
    ),
    (
        "super-mario-galaxy-2",
        "super-mario-galaxy-2/wii/korea/GameData.bin",
    ),
    (
        "super-mario-galaxy-2",
        "super-mario-galaxy-2/wii/europe/GameData.bin",
    ),
    (
        "super-mario-galaxy-2",
        "super-mario-galaxy-2/wii/asia/GameData.bin",
    ),
    (
        "muramasa-the-demon-blade",
        "muramasa-the-demon-blade/wii/usa/save.dat",
    ),
    (
        "muramasa-the-demon-blade",
        "muramasa-the-demon-blade/wii/europe/save.dat",
    ),
    (
        "muramasa-the-demon-blade",
        "muramasa-the-demon-blade/wii/japan/save.dat",
    ),
    (
        "legend-of-zelda-the-twilight-princess-wii",
        "legend-of-zelda-the-twilight-princess/wii/usa/zeldaTp.dat",
    ),
    (
        "legend-of-zelda-the-twilight-princess-wii",
        "legend-of-zelda-the-twilight-princess/wii/europe/zeldaTp.dat",
    ),
    (
        "legend-of-zelda-the-twilight-princess-wii",
        "legend-of-zelda-the-twilight-princess/wii/japan/zeldaTp.dat",
    ),
    (
        "legend-of-zelda-the-twilight-princess-wii",
        "legend-of-zelda-the-twilight-princess/wii/empty/zeldaTp.dat",
    ),
    (
        "legend-of-zelda-the-twilight-princess-wii",
        "legend-of-zelda-the-twilight-princess/wii/deleted/zeldaTp.dat",
    ),
    (
        "legend-of-zelda-the-twilight-princess-wii",
        "legend-of-zelda-the-twilight-princess/wii/deleted-slot1/zeldaTp.dat",
    ),
    (
        "super-smash-bros-brawl",
        "super-smash-bros-brawl/wii/usa/autosv0.bin",
    ),
    (
        "super-smash-bros-brawl",
        "super-smash-bros-brawl/wii/europe/autosv0.bin",
    ),
    (
        "super-smash-bros-brawl",
        "super-smash-bros-brawl/wii/japan/autosv0.bin",
    ),
    (
        "super-smash-bros-brawl",
        "super-smash-bros-brawl/wii/korea/autosv0.bin",
    ),
    (
        "super-smash-bros-brawl-subspace-emissary",
        "super-smash-bros-brawl/wii/usa/advsv0.bin",
    ),
    (
        "super-smash-bros-brawl-subspace-emissary",
        "super-smash-bros-brawl/wii/europe/advsv0.bin",
    ),
    (
        "super-smash-bros-brawl-subspace-emissary",
        "super-smash-bros-brawl/wii/japan/advsv0.bin",
    ),
    (
        "super-smash-bros-brawl-subspace-emissary",
        "super-smash-bros-brawl/wii/korea/advsv0.bin",
    ),
    (
        "super-smash-bros-brawl-subspace-emissary",
        "super-smash-bros-brawl/wii/empty/advsv0.bin",
    ),
    (
        "half-minute-hero",
        "half-minute-hero/playstation-portable/usa.bin",
    ),
    (
        "half-minute-hero",
        "half-minute-hero/playstation-portable/europe.bin",
    ),
    (
        "half-minute-hero",
        "half-minute-hero/playstation-portable/japan.bin",
    ),
    (
        "dissidia-012-duodecim-final-fantasy",
        "dissidia-012-duodecim-final-fantasy/playstation-portable/usa.bin",
    ),
    (
        "dissidia-012-duodecim-final-fantasy",
        "dissidia-012-duodecim-final-fantasy/playstation-portable/europe.bin",
    ),
    (
        "dissidia-012-duodecim-final-fantasy",
        "dissidia-012-duodecim-final-fantasy/playstation-portable/asia.bin",
    ),
    (
        "dissidia-012-duodecim-final-fantasy-japan",
        "dissidia-012-duodecim-final-fantasy/playstation-portable/japan.bin",
    ),
    (
        "theatrhythm-final-fantasy-curtain-call",
        "theatrhythm-final-fantasy-curtain-call/nintendo-3ds/usa/savedata.bk",
    ),
    (
        "theatrhythm-final-fantasy-curtain-call",
        "theatrhythm-final-fantasy-curtain-call/nintendo-3ds/europe/savedata.bk",
    ),
    (
        "theatrhythm-final-fantasy-curtain-call",
        "theatrhythm-final-fantasy-curtain-call/nintendo-3ds/japan/savedata.bk",
    ),
    ("rogue-legacy", "rogue-legacy/steam/RogueLegacyBP.rcdat"),
    (
        "dragon-ball-z-budokai-tenkaichi-2-wii-usa",
        "dragon-ball-z-budokai-tenkaichi-2/wii/usa/DBZT2",
    ),
    (
        "dragon-ball-z-budokai-tenkaichi-2-wii-europe-japan",
        "dragon-ball-z-budokai-tenkaichi-2/wii/europe/DBZT2",
    ),
    (
        "dragon-ball-z-budokai-tenkaichi-2-wii-europe-japan",
        "dragon-ball-z-budokai-tenkaichi-2/wii/japan/DBZSN",
    ),
];

/// Games with no signature in the file, which the caller MUST select.
const SELECTION_ONLY: &[&str] = &[
    "legend-of-zelda-the-twilight-princess-wii",
    "super-smash-bros-brawl",
    "super-smash-bros-brawl-subspace-emissary",
    "theatrhythm-final-fantasy-curtain-call",
    "rogue-legacy",
    "dragon-ball-z-budokai-tenkaichi-2-wii-usa",
    "dragon-ball-z-budokai-tenkaichi-2-wii-europe-japan",
];

pub(super) fn input(bytes: &[u8], game: Option<&str>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes: bytes.to_vec(),
        selected_game: game.map(String::from),
        rom_sha1: None,
    }
}

/// A save under test: its registry, selected-game input, and identity.
struct Subject<'a> {
    registry: &'a SaveGameRegistry,
    game: &'a str,
    path: &'a str,
    bytes: &'a [u8],
    selected: SaveDetectionInput,
    identity: SaveGameIdentity,
}

/// A value the field does not hold now: its maximum or minimum, the other flag, another choice.
pub(super) fn another_value(field: &SaveField) -> Option<SaveValue> {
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

/// Applies one edit to `bytes`, then reparses the output; returns the output and the value the
/// field holds in it.
pub(super) fn apply_one(
    registry: &SaveGameRegistry,
    game: &SaveGameIdentity,
    bytes: &[u8],
    edit: SaveEdit,
) -> rom_weaver_core::Result<(Vec<u8>, Option<SaveValue>)> {
    let field = edit.field.clone();
    let result = registry.apply(&input(bytes, Some(&game.id)), game, &[edit], false)?;
    let out = result
        .bytes
        .ok_or_else(|| rom_weaver_core::RomWeaverError::Validation("no output".into()))?;
    let reparsed = registry.parse(&input(&out, Some(&game.id)), game)?;
    let value = reparsed
        .fields
        .into_iter()
        .find(|other| other.id == field)
        .map(|other| other.value);
    Ok((out, value))
}

fn is_editable_scalar(field: &SaveField) -> bool {
    field.editable
        && matches!(
            field.kind,
            SaveFieldKind::UnsignedInteger | SaveFieldKind::SignedInteger | SaveFieldKind::Boolean
        )
}

impl Subject<'_> {
    fn check_edit(&self, field: &SaveField, failures: &mut Vec<String>) {
        let path = self.path;
        let Some(wanted) = another_value(field) else {
            return;
        };
        let edit = SaveEdit {
            field: field.id.clone(),
            value: wanted.clone(),
        };
        match apply_one(self.registry, &self.identity, self.bytes, edit) {
            Ok((out, value)) => {
                if value.as_ref() != Some(&wanted) {
                    failures.push(format!(
                        "{path}: {} read back {value:?}, wanted {wanted:?}",
                        field.id
                    ));
                }
                if out.len() != self.bytes.len() {
                    failures.push(format!("{path}: {} resized the file", field.id));
                }
            }
            Err(error) => failures.push(format!("{path}: {} edit failed: {error}", field.id)),
        }
    }

    fn check_detection(&self, failures: &mut Vec<String>) {
        let unselected = input(self.bytes, None);
        let detected = format!("{:?}", self.registry.detect(&unselected).outcome);
        if !SELECTION_ONLY.contains(&self.game) && !detected.contains(self.game) {
            failures.push(format!(
                "{}: not recognized unselected: {detected}",
                self.path
            ));
        }
    }

    fn check_no_edit(&self, failures: &mut Vec<String>) {
        let path = self.path;
        match self
            .registry
            .apply(&self.selected, &self.identity, &[], false)
        {
            Ok(result) if result.bytes.as_ref().is_none_or(|out| *out == self.bytes) => {}
            Ok(_) => failures.push(format!("{path}: no-edit output differs")),
            Err(error) => failures.push(format!("{path}: no-edit apply failed: {error}")),
        }
    }

    fn check(&self, failures: &mut Vec<String>) {
        self.check_detection(failures);
        let document = match self.registry.parse(&self.selected, &self.identity) {
            Ok(document) => document,
            Err(error) => {
                failures.push(format!("{}: parse failed: {error}", self.path));
                return;
            }
        };
        self.check_no_edit(failures);
        for field in document
            .fields
            .iter()
            .filter(|field| is_editable_scalar(field))
        {
            self.check_edit(field, failures);
        }
        eprintln!("checked {}: {} fields", self.path, document.fields.len());
    }
}

#[test]
#[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
fn real_saves_load_round_trip_and_repair() {
    let root = PathBuf::from(std::env::var("GTC_SAVES_DIR").expect("set GTC_SAVES_DIR"));
    let registry = SaveGameRegistry::default();
    let definitions = registry.definitions();
    let mut failures = Vec::new();
    for (game, path) in SAVES {
        let bytes = std::fs::read(root.join(path)).expect("read the real save");
        let identity = definitions
            .iter()
            .find(|definition| definition.identity.id == *game)
            .expect("game is registered")
            .identity
            .clone();
        Subject {
            registry: &registry,
            game,
            path,
            bytes: &bytes,
            selected: input(&bytes, Some(game)),
            identity,
        }
        .check(&mut failures);
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
