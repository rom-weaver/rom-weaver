//! PlayStation 2 save containers: memory card images (with and without ECC), `.psu`, and
//! PS2 `.psv`. Synthetic fixtures run everywhere; real Game Tools Collection saves
//! (revision ea24938c403e5e6b54a14d701b791f654080faa5) are read from `ps2_fixtures::saves_dir`.

use super::ps2_fixtures::{self, Container};
use super::*;

const GAME: &str = "007-agent-under-fire-ps2";
const DIRECTORY: &str = "BASLUS-20265";
const SAVE_LEN: usize = 5776;

fn save_bytes() -> Vec<u8> {
    let mut bytes = vec![0u8; SAVE_LEN];
    bytes[..12].copy_from_slice(b"Version 1.07");
    bytes
}

fn other_save() -> Vec<u8> {
    (0..3000u32).map(|value| (value * 7) as u8).collect()
}

fn files(save: &[u8]) -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("icon.sys", vec![0x11; 964]),
        ("Savegame", save.to_vec()),
        (DIRECTORY, vec![0x22; 32]),
    ]
}

fn synthetic(container: Container, save: &[u8]) -> Vec<u8> {
    ps2_fixtures::build(container, &[(DIRECTORY, files(save))])
}

fn selected(bytes: Vec<u8>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes,
        selected_game: Some(GAME.into()),
        rom_sha1: None,
    }
}

#[test]
fn every_container_hands_the_game_file_to_the_schema() {
    for container in Container::ALL {
        let outer = synthetic(container, &save_bytes());
        let (found, inner) = unwrap_save_container_for(&outer, Some(GAME)).expect("container");
        assert_eq!(inner, save_bytes(), "{container:?}");
        assert_eq!(found.kind(), container.kind(), "{container:?}");
        assert_eq!(found.wrap(&inner).unwrap().len(), outer.len());
    }
}

#[test]
fn a_no_op_wrap_is_byte_identical() {
    for container in [Container::CardEcc, Container::CardRaw, Container::Psu] {
        let outer = synthetic(container, &save_bytes());
        let (found, inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
        assert_eq!(found.wrap(&inner).unwrap(), outer, "{container:?}");
    }
}

#[test]
fn a_card_edit_changes_only_the_file_pages_and_their_ecc() {
    for container in [Container::CardEcc, Container::CardRaw] {
        let outer = synthetic(container, &save_bytes());
        let (found, mut inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
        inner[0x1000] ^= 0xff;
        let edited = found.wrap(&inner).unwrap();
        assert_ne!(edited, outer);
        let changed: Vec<usize> = (0..outer.len())
            .filter(|&i| outer[i] != edited[i])
            .collect();
        let page = changed[0] / 528 * 528;
        let allowed = page..page
            + if container == Container::CardEcc {
                528
            } else {
                512
            };
        assert!(
            changed.iter().all(|index| allowed.contains(index)),
            "{container:?}"
        );
        // Editing back restores the original card, including the page ECC.
        let (again, _) = unwrap_save_container_for(&edited, Some(GAME)).unwrap();
        inner[0x1000] ^= 0xff;
        assert_eq!(again.wrap(&inner).unwrap(), outer, "{container:?}");
    }
}

#[test]
fn a_psu_edit_changes_only_the_file_bytes() {
    let outer = synthetic(Container::Psu, &save_bytes());
    let (found, mut inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
    inner[0x40] ^= 1;
    let edited = found.wrap(&inner).unwrap();
    let changed: Vec<usize> = (0..outer.len())
        .filter(|&i| outer[i] != edited[i])
        .collect();
    assert_eq!(changed.len(), 1);
    assert_eq!(edited.len(), outer.len());
}

#[test]
fn the_selected_game_picks_its_own_directory() {
    let grandia = ("BESLES-50498G02", vec![("BESLES-50498G02", other_save())]);
    let outer = ps2_fixtures::build(
        Container::CardEcc,
        &[grandia, (DIRECTORY, files(&save_bytes()))],
    );
    let (_, inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
    assert_eq!(inner, save_bytes());
    // With no selection the first catalog save on the card wins.
    let (_, first) = unwrap_save_container_for(&outer, None).unwrap();
    assert_eq!(first, other_save());
    assert!(unwrap_save_container_for(&outer, Some("not-a-game")).is_none());
}

#[test]
fn a_second_save_of_the_game_is_reported_and_left_alone() {
    let second = ("BASLUS-20265B", files(&other_save()));
    let outer = ps2_fixtures::build(
        Container::CardEcc,
        &[(DIRECTORY, files(&save_bytes())), second],
    );
    let (found, inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
    assert_eq!(inner, save_bytes());
    assert_eq!(found.warnings().len(), 1);
    let mut edited = inner.clone();
    edited[0x20] ^= 1;
    let output = found.wrap(&edited).unwrap();
    // Putting the original bytes back restores the whole card, so the second save never changed.
    let (after, _) = unwrap_save_container_for(&output, Some(GAME)).unwrap();
    assert_eq!(after.wrap(&inner).unwrap(), outer);
}

#[test]
fn damaged_containers_are_not_unwrapped() {
    let card = synthetic(Container::CardEcc, &save_bytes());
    let mut bad_geometry = card.clone();
    bad_geometry[0x28] = 1;
    let mut bad_flags = card.clone();
    bad_flags[0x151] &= !1;
    let mut loop_in_fat = card.clone();
    let fat = ps2_fixtures::fat_entry_offset(&card, 2);
    loop_in_fat[fat..fat + 4].copy_from_slice(&0x8000_0002u32.to_le_bytes());
    let psu = synthetic(Container::Psu, &save_bytes());
    let mut huge_psu = psu.clone();
    huge_psu[0x600 + 4..0x600 + 8].copy_from_slice(&0x7fff_ffffu32.to_le_bytes());
    let psv = synthetic(Container::Psv, &save_bytes());
    let mut bad_psv_offset = psv.clone();
    bad_psv_offset[0x68 + 0x38 + 0x38..0x68 + 0x38 + 0x38 + 4]
        .copy_from_slice(&u32::MAX.to_le_bytes());
    let cases: [(&str, Vec<u8>); 10] = [
        ("empty", Vec::new()),
        ("card truncated", card[..card.len() - 1].to_vec()),
        ("card geometry", bad_geometry),
        ("card ECC flag", bad_flags),
        ("card FAT loop", loop_in_fat),
        ("card garbage", vec![0x5a; card.len()]),
        ("psu oversized file", huge_psu),
        ("psu truncated", psu[..0x500].to_vec()),
        ("psv truncated", psv[..0x90].to_vec()),
        ("psv data outside the file", bad_psv_offset),
    ];
    for (name, bytes) in cases {
        let unwrapped = unwrap_save_container_for(&bytes, Some(GAME));
        assert!(unwrapped.is_none(), "{name} was unwrapped");
    }
}

#[test]
fn wrong_size_files_are_rejected_by_the_game() {
    let registry = SaveGameRegistry::default();
    let game = registry
        .definitions()
        .into_iter()
        .find(|definition| definition.identity.id == GAME)
        .unwrap()
        .identity;
    for len in [0, SAVE_LEN - 1, SAVE_LEN + 1] {
        let mut save = save_bytes();
        save.resize(len, 0);
        let outer = synthetic(Container::CardEcc, &save);
        assert!(registry.parse(&selected(outer), &game).is_err(), "{len}");
    }
}

#[test]
fn real_saves_unwrap_and_rewrite_exactly() {
    let Some(saves) = ps2_fixtures::saves_dir() else {
        // quality-reason: the Game Tools Collection saves are an external fixture set kept outside the repository.
        return;
    };
    let paths = ps2_fixtures::real_saves(&saves, "007-agent-under-fire");
    assert!(!paths.is_empty());
    for path in paths {
        let outer = std::fs::read(&path).unwrap();
        let Some((found, inner)) = unwrap_save_container_for(&outer, Some(GAME)) else {
            let name = path.file_name().unwrap().to_string_lossy().to_string();
            assert!(
                name.starts_with("deleted") || name.starts_with("filled"),
                "{name}"
            );
            continue;
        };
        let signature_warnings = found
            .warnings()
            .iter()
            .filter(|warning| warning.contains("signature"))
            .count();
        let is_psv = path.extension().is_some_and(|extension| extension == "psv");
        assert_eq!(
            signature_warnings,
            usize::from(is_psv),
            "{}: {:?}",
            path.display(),
            found.warnings()
        );
        assert_eq!(found.wrap(&inner).unwrap(), outer, "{}", path.display());
        // Flip one byte in every page, then flip it back: the ECC of every page must return
        // to the value the real card stores.
        let mut flipped = inner.clone();
        for index in (0..flipped.len()).step_by(512) {
            flipped[index] ^= 0x5a;
        }
        let changed = found.wrap(&flipped).unwrap();
        let (again, _) = unwrap_save_container_for(&changed, Some(GAME)).unwrap();
        assert_eq!(again.wrap(&inner).unwrap(), outer, "{}", path.display());
    }
}
