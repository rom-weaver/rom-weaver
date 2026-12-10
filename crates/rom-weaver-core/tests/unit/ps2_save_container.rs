//! PlayStation 2 save containers: memory card images (with and without ECC), `.psu`, and
//! PS2 `.psv`. Synthetic fixtures run everywhere; real Game Tools Collection saves
//! (revision ea24938c403e5e6b54a14d701b791f654080faa5) are read from `GTC_SAVES_DIR` by the ignored tests.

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
        let stride = if container == Container::CardEcc {
            528
        } else {
            512
        };
        let page = changed[0] / stride * stride;
        let allowed = page..page + stride;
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

/// Page 0 of the real memory card `007-agent-under-fire/playstation-2/usa.ps2` from the Game Tools
/// Collection (revision ea24938c403e5e6b54a14d701b791f654080faa5): the card's superblock.
const REAL_PAGE: &str = concat!(
    "536f6e7920505332204d656d6f7279204361726420466f726d617420312e322e",
    "302e30000000000000020200100000ff0020000029000000c71f000000000000",
    "ff030000fe030000000000000000000008000000000000000000000000000000",
    "0000000000000000000000000000000000000000000000000000000000000000",
    "0000000000000000000000000000000000000000000000000000000000000000",
    "0000000000000000000000000000000000000000000000000000000000000000",
    "00000000000000000000000000000000ffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffff022b0000000400000001000008000000",
    "ffffffff000000000000000000000000411f00000000000000000000ffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
);
const REAL_PAGE_TRAILER: [u8; 16] = [
    0x07, 0x34, 0x4b, 0x77, 0x7f, 0x7f, 0x25, 0x71, 0x0e, 0x77, 0x7f, 0x7f, 0, 0, 0, 0,
];

/// A page that is zero except for `byte` at `offset`.
fn sparse_page(offset: usize, byte: u8) -> Vec<u8> {
    let mut page = vec![0u8; 512];
    page[offset] = byte;
    page
}

/// An ECC trailer: the three bytes of each of the four chunks, then four zero bytes.
fn trailer(chunks: [[u8; 3]; 4]) -> [u8; 16] {
    let mut bytes = [0u8; 16];
    for (index, chunk) in chunks.iter().enumerate() {
        bytes[index * 3..index * 3 + 3].copy_from_slice(chunk);
    }
    bytes
}

/// Known pages and their stored ECC trailers. The sparse pages were worked out by hand: a lone
/// byte of odd parity at index `i` of a chunk flips the column parity by the parity of its bits
/// under the masks `0x55 0x33 0x0f 0x00 0xaa 0xcc 0xf0` and both line parities by `i`, so `0x01` at
/// index 0 gives column 0x70 and `0x80` at index 127 gives column 0x07. The last page is real.
#[test]
fn a_changed_card_page_gets_the_ecc_trailer_of_known_pages() {
    const EMPTY: [u8; 3] = [0x77, 0x7f, 0x7f];
    let hex = |text: &str| -> Vec<u8> {
        (0..text.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&text[index..index + 2], 16).unwrap())
            .collect()
    };
    let vectors = [
        (vec![0u8; 512], trailer([EMPTY; 4])),
        (
            sparse_page(0, 0x01),
            trailer([[0x70, 0x00, 0x7f], EMPTY, EMPTY, EMPTY]),
        ),
        (
            sparse_page(511, 0x80),
            trailer([EMPTY, EMPTY, EMPTY, [0x07, 0x7f, 0x00]]),
        ),
        (hex(REAL_PAGE), REAL_PAGE_TRAILER),
    ];
    let outer = synthetic(Container::CardEcc, &save_bytes());
    let (found, inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
    let page_start = outer
        .windows(12)
        .position(|window| window == b"Version 1.07")
        .unwrap();
    for (page, expected) in vectors {
        let mut edited = inner.clone();
        edited[..512].copy_from_slice(&page);
        let output = found.wrap(&edited).unwrap();
        assert_eq!(output[page_start..page_start + 512], page[..]);
        assert_eq!(output[page_start + 512..page_start + 528], expected);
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
fn an_unselected_card_offers_the_save_of_every_catalog_game_on_it() {
    const KINGDOM_HEARTS: &str = "kingdom-hearts-ps2";
    const KINGDOM_HEARTS_DIRECTORY: &str = "BASLUS-20370-00";
    let mut slot = vec![0u8; 93_184];
    slot[0] = 4;
    let kingdom_hearts = (
        KINGDOM_HEARTS_DIRECTORY,
        vec![(KINGDOM_HEARTS_DIRECTORY, slot)],
    );
    // The first catalog file on the card belongs to Kingdom Hearts, not to 007.
    let outer = ps2_fixtures::build(
        Container::CardEcc,
        &[kingdom_hearts, (DIRECTORY, files(&save_bytes()))],
    );
    let recognition = detect_save(&SaveDetectionInput {
        bytes: outer,
        selected_game: None,
        rom_sha1: None,
    });
    let mut found: Vec<&str> = recognition
        .candidates
        .iter()
        .map(|candidate| candidate.identity.id.as_str())
        .collect();
    found.sort_unstable();
    assert_eq!(found, [GAME, KINGDOM_HEARTS]);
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
    assert_eq!(
        found.warnings(),
        [format!(
            "the file holds 1 other save of this game; only \"{DIRECTORY}\" is edited and the other is untouched (select \"{GAME}@<directory>\" to edit another)"
        )]
    );
    let mut edited = inner.clone();
    edited[0x20] ^= 1;
    let output = found.wrap(&edited).unwrap();
    // Putting the original bytes back restores the whole card, so the second save never changed.
    let (after, _) = unwrap_save_container_for(&output, Some(GAME)).unwrap();
    assert_eq!(after.wrap(&inner).unwrap(), outer);
}

#[test]
fn two_other_saves_are_reported_in_the_plural() {
    let outer = ps2_fixtures::build(
        Container::CardEcc,
        &[
            (DIRECTORY, files(&save_bytes())),
            ("BASLUS-20265B", files(&other_save())),
            ("BASLUS-20265C", files(&other_save())),
        ],
    );
    let (found, _) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
    assert_eq!(
        found.warnings(),
        [format!(
            "the file holds 2 other saves of this game; only \"{DIRECTORY}\" is edited and the others are untouched (select \"{GAME}@<directory>\" to edit another)"
        )]
    );
}

const SECOND_DIRECTORY: &str = "BASLUS-20265B";

fn card_with_two_slot_directories(container: Container) -> Vec<u8> {
    let mut second = save_bytes();
    second[0x1000] = 0x5a;
    ps2_fixtures::build(
        container,
        &[
            (DIRECTORY, files(&save_bytes())),
            (SECOND_DIRECTORY, files(&second)),
        ],
    )
}

fn detection(bytes: Vec<u8>, selection: Option<&str>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes,
        selected_game: selection.map(str::to_string),
        rom_sha1: None,
    }
}

#[test]
fn a_directory_selection_edits_only_that_directory() {
    let registry = SaveGameRegistry::default();
    for container in [Container::CardEcc, Container::CardRaw] {
        let outer = card_with_two_slot_directories(container);
        let selection = format!("{GAME}@{SECOND_DIRECTORY}");
        let input = detection(outer.clone(), Some(&selection));
        registry.ensure_selection(&input).expect("known directory");
        let recognition = registry.detect(&input);
        let [candidate] = recognition.candidates.as_slice() else {
            panic!("one candidate expected: {recognition:?}");
        };
        assert_eq!(candidate.identity.id, selection, "{container:?}");
        let document = registry.parse(&input, &candidate.identity).unwrap();
        assert_eq!(document.identity.id, selection, "{container:?}");
        let (found, inner) = unwrap_save_container_for(&outer, Some(&selection)).unwrap();
        assert_eq!(inner[0x1000], 0x5a, "{container:?}");
        let mut edited = inner.clone();
        edited[0x20] ^= 1;
        let output = found.wrap(&edited).unwrap();
        // The first directory still reads back unchanged and the second one carries the edit.
        let (_, first) = unwrap_save_container_for(&output, Some(GAME)).unwrap();
        assert_eq!(first, save_bytes(), "{container:?}");
        let (_, second) = unwrap_save_container_for(&output, Some(&selection)).unwrap();
        assert_eq!(second, edited, "{container:?}");
        assert_eq!(found.wrap(&inner).unwrap(), outer, "{container:?}");
    }
}

/// A Final Fantasy X save with its checksum stored at 0x64f4 and copied to 0x1a.
fn ffx_save() -> Vec<u8> {
    let mut bytes: Vec<u8> = (0..0x64f8usize)
        .map(|index| (index * 31 + 7) as u8)
        .collect();
    for offset in [0x64f4, 0x1a] {
        bytes[offset..offset + 2].copy_from_slice(&[0xa2, 0x25]);
    }
    bytes
}

#[test]
fn an_unselected_card_reads_the_directory_detection_chose() {
    const FIRST: &str = "BASLUS-20312FF090600";
    const SECOND: &str = "BASLUS-20312FF090601";
    let valid = ffx_save();
    let mut damaged = valid.clone();
    damaged[0x40] ^= 1;
    let outer = ps2_fixtures::build(
        Container::CardEcc,
        &[
            (FIRST, vec![(FIRST, damaged)]),
            (SECOND, vec![(SECOND, valid)]),
        ],
    );
    let registry = SaveGameRegistry::default();
    let input = detection(outer, None);
    let recognition = registry.detect(&input);
    let candidate = recognition
        .candidates
        .iter()
        .find(|candidate| candidate.identity.id.ends_with(SECOND))
        .unwrap_or_else(|| panic!("a candidate for {SECOND}: {recognition:?}"));
    let document = registry.parse(&input, &candidate.identity).unwrap();
    assert_eq!(document.identity.id, candidate.identity.id);
    assert_ne!(document.integrity.state, SaveIntegrityState::Invalid);
}

#[test]
fn an_unselected_apply_and_raw_save_use_the_directory_detection_chose() {
    const FIRST: &str = "BASLUS-20312FF090600";
    const SECOND: &str = "BASLUS-20312FF090601";
    let valid = ffx_save();
    let mut damaged = valid.clone();
    damaged[0x40] ^= 1;
    let outer = ps2_fixtures::build(
        Container::CardEcc,
        &[
            (FIRST, vec![(FIRST, damaged.clone())]),
            (SECOND, vec![(SECOND, valid.clone())]),
        ],
    );
    let registry = SaveGameRegistry::default();
    let input = detection(outer, None);
    let recognition = registry.detect(&input);
    let game = recognition
        .candidates
        .iter()
        .find(|candidate| candidate.identity.id.ends_with(SECOND))
        .unwrap_or_else(|| panic!("a candidate for {SECOND}: {recognition:?}"))
        .identity
        .clone();
    assert_eq!(registry.raw_save(&input, &game).unwrap(), valid);
    let edit = SaveEdit {
        field: "gil".into(),
        value: SaveValue::U32(1234),
    };
    let output = registry
        .apply(&input, &game, &[edit], false)
        .unwrap()
        .bytes
        .expect("edited card");
    let (_, first) =
        unwrap_save_container_for(&output, Some(&format!("{}@{FIRST}", game_id(&game)))).unwrap();
    let (_, second) =
        unwrap_save_container_for(&output, Some(&format!("{}@{SECOND}", game_id(&game)))).unwrap();
    assert_eq!(first, damaged);
    assert_ne!(second, valid);
}

fn game_id(game: &SaveGameIdentity) -> &str {
    split_game_selection(&game.id).0
}

#[test]
fn a_plain_game_id_still_means_the_first_directory() {
    let outer = card_with_two_slot_directories(Container::CardEcc);
    let registry = SaveGameRegistry::default();
    registry
        .ensure_selection(&detection(outer.clone(), Some(GAME)))
        .unwrap();
    let (_, inner) = unwrap_save_container_for(&outer, Some(GAME)).unwrap();
    assert_eq!(inner, save_bytes());
}

#[test]
fn a_bad_directory_selection_is_an_error_naming_the_available_directories() {
    let registry = SaveGameRegistry::default();
    let card = card_with_two_slot_directories(Container::CardEcc);
    let other_game_directory = "BESLES-50498G02";
    let card_with_other_game = ps2_fixtures::build(
        Container::CardEcc,
        &[
            (DIRECTORY, files(&save_bytes())),
            (
                other_game_directory,
                vec![(other_game_directory, other_save())],
            ),
        ],
    );
    let cases = [
        (
            card.clone(),
            format!("{GAME}@NOPE"),
            format!("available directories: {DIRECTORY}, {SECOND_DIRECTORY}"),
        ),
        (
            card_with_other_game,
            format!("{GAME}@{other_game_directory}"),
            format!("available directories: {DIRECTORY}"),
        ),
        (
            synthetic(Container::Psu, &save_bytes()),
            format!("{GAME}@{DIRECTORY}"),
            "only be selected on a PlayStation 2 memory card".to_string(),
        ),
        (card, "not-a-game@x".to_string(), "unsupported".to_string()),
    ];
    for (bytes, selection, expected) in cases {
        let error = registry
            .ensure_selection(&detection(bytes, Some(&selection)))
            .unwrap_err();
        assert!(
            matches!(error, RomWeaverError::ValidationCode(_)),
            "{error:?}"
        );
        let message = error.to_string();
        assert!(message.contains(&expected), "{selection}: {message}");
    }
}

#[test]
fn an_unselected_card_lists_one_candidate_per_slot_directory() {
    let outer = card_with_two_slot_directories(Container::CardEcc);
    let recognition = detect_save(&detection(outer, None));
    let mut found: Vec<&str> = recognition
        .candidates
        .iter()
        .map(|candidate| candidate.identity.id.as_str())
        .collect();
    found.sort_unstable();
    assert_eq!(
        found,
        [
            format!("{GAME}@{DIRECTORY}"),
            format!("{GAME}@{SECOND_DIRECTORY}")
        ]
    );
}

#[test]
fn damaged_containers_are_not_unwrapped() {
    let card = synthetic(Container::CardEcc, &save_bytes());
    let mut bad_geometry = card.clone();
    bad_geometry[0x28] = 1;
    let mut bad_flags = card.clone();
    bad_flags[0x151] &= !1;
    // 0x100 + 0xffffff00 is 2^32: a 32-bit usize sum wraps to 0 and passes the bounds check.
    let mut wrapping_allocation = card.clone();
    wrapping_allocation[0x34..0x38].copy_from_slice(&0x100u32.to_le_bytes());
    wrapping_allocation[0x38..0x3c].copy_from_slice(&0xffff_ff00u32.to_le_bytes());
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
    let cases: [(&str, Vec<u8>); 11] = [
        ("empty", Vec::new()),
        ("card truncated", card[..card.len() - 1].to_vec()),
        ("card geometry", bad_geometry),
        ("card ECC flag", bad_flags),
        ("card allocation range wraps", wrapping_allocation),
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
#[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
fn real_saves_unwrap_and_rewrite_exactly() {
    let saves = ps2_fixtures::saves_dir();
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

#[test]
fn files_sharing_one_long_chain_are_rejected_without_collecting_their_extents() {
    const SHARED: usize = 600 * 1024;
    const SHARING_FILES: usize = 40;
    let mut files = vec![("Savegame", vec![0u8; SHARED])];
    files.extend((0..SHARING_FILES).map(|_| ("Savegame", vec![0u8; 16])));
    let mut card = ps2_fixtures::build(Container::CardRaw, &[(DIRECTORY, files)]);
    let honest_entries = |card: &[u8]| -> Vec<usize> {
        (0..card.len() / 512)
            .map(|page| page * 512)
            .filter(|&offset| {
                card[offset..offset + 2] == 0x8497u16.to_le_bytes()
                    && card[offset + 0x40..].starts_with(b"Savegame\0")
            })
            .collect()
    };
    assert!(ps2_container::parse(&card, Some(GAME)).is_some());
    let entries = honest_entries(&card);
    assert_eq!(entries.len(), SHARING_FILES + 1);
    let shared_start: [u8; 4] = card[entries[0] + 0x10..entries[0] + 0x14]
        .try_into()
        .unwrap();
    for &offset in &entries[1..] {
        card[offset + 4..offset + 8].copy_from_slice(&(SHARED as u32).to_le_bytes());
        card[offset + 0x10..offset + 0x14].copy_from_slice(&shared_start);
    }
    assert!(ps2_container::parse(&card, Some(GAME)).is_none());
    assert!(ps2_container::games_in(&card).is_empty());
}
