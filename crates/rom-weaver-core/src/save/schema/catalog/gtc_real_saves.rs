//! Runs the Part 3 ports against the real saves in a Game Tools Collection checkout.
//! Point `GTC_SAVES_DIR` at its `tests/saves` directory and run with `--ignored`.

use std::path::PathBuf;

use crate::save::{SaveDetectionInput, SaveEdit, SaveFieldKind, SaveGameRegistry, SaveValue};

/// `(game id, path under tests/saves)`. Dreamcast VMU images are listed too.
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

/// Games with no signature in the file, which the caller must select.
const SELECTION_ONLY: &[&str] = &[
    "legend-of-zelda-the-twilight-princess-wii",
    "super-smash-bros-brawl",
    "super-smash-bros-brawl-subspace-emissary",
    "theatrhythm-final-fantasy-curtain-call",
    "rogue-legacy",
    "dragon-ball-z-budokai-tenkaichi-2-wii-usa",
    "dragon-ball-z-budokai-tenkaichi-2-wii-europe-japan",
];

fn input(bytes: &[u8], game: &str) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes: bytes.to_vec(),
        selected_game: Some(game.into()),
        rom_sha1: None,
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
        let unselected = SaveDetectionInput {
            selected_game: None,
            ..input(&bytes, game)
        };
        let detected = format!("{:?}", registry.detect(&unselected).outcome);
        if !SELECTION_ONLY.contains(game) && !detected.contains(game) {
            failures.push(format!("{path}: not recognized unselected: {detected}"));
        }
        let selected = input(&bytes, game);
        let document = match registry.parse(&selected, &identity) {
            Ok(document) => document,
            Err(error) => {
                failures.push(format!("{path}: parse failed: {error}"));
                continue;
            }
        };
        match registry.apply(&selected, &identity, &[], false) {
            Ok(result) if result.bytes.as_ref().is_none_or(|out| *out == bytes) => {}
            Ok(_) => failures.push(format!("{path}: no-edit output differs")),
            Err(error) => failures.push(format!("{path}: no-edit apply failed: {error}")),
        }
        for field in document.fields.iter().filter(|field| {
            field.editable
                && matches!(
                    field.kind,
                    SaveFieldKind::UnsignedInteger
                        | SaveFieldKind::SignedInteger
                        | SaveFieldKind::Boolean
                )
        }) {
            let wanted = match &field.value {
                SaveValue::U32(current) => {
                    let target = match field.constraints.max {
                        Some(max) if max != i64::from(*current) => max,
                        _ => field.constraints.min.unwrap_or(0),
                    };
                    SaveValue::U32(target as u32)
                }
                SaveValue::Bool(current) => SaveValue::Bool(!current),
                _ => continue,
            };
            let edit = SaveEdit {
                field: field.id.clone(),
                value: wanted.clone(),
            };
            let outcome = registry
                .apply(&selected, &identity, &[edit], false)
                .and_then(|result| {
                    let out = result
                        .bytes
                        .ok_or_else(|| crate::RomWeaverError::Validation("no output".into()))?;
                    registry
                        .parse(&input(&out, game), &identity)
                        .map(|reparsed| (out, reparsed))
                });
            match outcome {
                Ok((out, reparsed)) => {
                    let value = reparsed
                        .fields
                        .iter()
                        .find(|f| f.id == field.id)
                        .map(|f| f.value.clone());
                    if value.as_ref() != Some(&wanted) {
                        failures.push(format!(
                            "{path}: {} read back {value:?}, wanted {wanted:?}",
                            field.id
                        ));
                    }
                    if out.len() != bytes.len() {
                        failures.push(format!("{path}: {} resized the file", field.id));
                    }
                }
                Err(error) => failures.push(format!("{path}: {} edit failed: {error}", field.id)),
            }
        }
        eprintln!("checked {path}: {} fields", document.fields.len());
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
