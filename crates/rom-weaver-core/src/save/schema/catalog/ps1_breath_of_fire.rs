use super::playstation_card::{self, BLOCK_SIZE, Integrity};
use super::*;

// Breath of Fire III layout and checksum (unlicensed source; facts only).
// https://github.com/glitch-in-the-herring/bof3-save-editor/tree/7c93fd3ef7328eae119594aaf1ed20e81a177e85/src/utils
// Breath of Fire IV layout and checksum (MIT source).
// https://github.com/glitch-in-the-herring/bof4-save-editor/tree/94b37a85af64c3a7a28d265afbc3efefcd5e4343
// Both games keep one save in one card block. The level in the card title is not rewritten.
// Names, stats, skills, items, and masters are not exposed.

/// Offsets of one game's fields inside its card block.
struct Game {
    id: &'static str,
    title: &'static str,
    releases: &'static [(&'static str, &'static str)],
    characters: &'static [&'static str],
    first_character: usize,
    stride: usize,
    level: usize,
    experience: usize,
    /// HP, AP, current maximum HP, current maximum AP, base maximum HP, base maximum AP.
    gauges: [usize; 6],
    gauge_storage: Storage,
    hp_max: i64,
    money: &'static [(&'static str, &'static str, usize)],
    /// The first character's level and experience copies for the load screen.
    summary: Option<(usize, usize)>,
}

const BOF3: Game = Game {
    id: "breath-of-fire-iii",
    title: "Breath of Fire III",
    releases: &[("europe", "SLES-01304"), ("usa", "SLUS-00422")],
    characters: &["Ryu", "Nina", "Garr", "Teepo", "Rei", "Momo", "Peco"],
    first_character: 0x290,
    stride: 0xa4,
    level: 6,
    experience: 8,
    gauges: [20, 22, 28, 30, 60, 62],
    gauge_storage: Storage::U16Le,
    hp_max: 999,
    money: &[("zenny", "Zenny", 0x878)],
    summary: Some((0xea8, 0xeb0)),
};
const BOF4: Game = Game {
    id: "breath-of-fire-iv",
    title: "Breath of Fire IV",
    releases: &[
        ("europe", "SLES-03552"),
        ("usa", "SLUS-01324"),
        ("japan", "SLPS-02728"),
    ],
    characters: &["Ryu", "Nina", "Cray", "Scias", "Ursula", "Ershin", "Fou-Lu"],
    first_character: 0x180,
    stride: 0x98,
    level: 10,
    experience: 12,
    gauges: [20, 24, 56, 60, 92, 96],
    gauge_storage: Storage::U32Le,
    hp_max: 9999,
    money: &[
        ("zenny", "Zenny", 0x5b4),
        ("game_points", "Game points", 0xf98),
    ],
    summary: None,
};
const AP_MAX: i64 = 999;

/// Fields of the character record at `base`.
fn character_fields(game: &Game, base: usize, name: &str) -> Vec<FieldDefinition> {
    let prefix = name.to_ascii_lowercase().replace('-', "_");
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("{prefix}.{id}"),
            &format!("{name}: {label}"),
            base + offset,
            storage,
        )
        .min(0)
    };
    let [hp, ap, _, _, max_hp, max_ap] = game.gauges;
    let storage = game.gauge_storage;
    let mut fields = vec![
        field("level", "level", game.level, Storage::U8)
            .min(1)
            .max(99),
        field("experience", "experience", game.experience, Storage::U32Le).max(9_999_999),
    ];
    for (id, label, current, base_max, limit) in [
        ("hp", "HP", hp, max_hp, game.hp_max),
        ("ap", "AP", ap, max_ap, AP_MAX),
    ] {
        fields.push(field(id, label, current, storage).max(limit));
        fields.push(
            field(
                &format!("max_{id}"),
                &format!("maximum {label}"),
                base_max,
                storage,
            )
            .max(limit),
        );
    }
    fields
}

/// The writes that keep the values of the character record at `base` consistent.
fn character_stores(game: &Game, base: usize) -> Vec<rules::Store> {
    let [hp, ap, current_max_hp, current_max_ap, max_hp, max_ap] = game.gauges;
    let at = |offset: usize| scalar(base + offset, game.gauge_storage);
    [(hp, current_max_hp, max_hp), (ap, current_max_ap, max_ap)]
        .into_iter()
        .flat_map(|(current, current_max, base_max)| {
            [
                copied_when_changed(at(base_max), at(current_max)),
                within_maximum(
                    at(current),
                    at(current_max),
                    "breath_of_fire_capacity",
                    "current HP and AP cannot exceed their maximum",
                ),
            ]
        })
        .collect()
}

/// The fields that every release of `game` shares for the save in `block`.
fn fields(game: &Game, block: usize) -> Vec<FieldDefinition> {
    let base = block * BLOCK_SIZE;
    let money = game.money.iter().map(|&(id, label, offset)| {
        catalog_field(id, label, base + offset, Storage::U32Le)
            .min(0)
            .max(9_999_999)
    });
    let characters = game
        .characters
        .iter()
        .enumerate()
        .flat_map(|(index, name)| {
            let record = base + game.first_character + index * game.stride;
            character_fields(game, record, name)
        });
    money.chain(characters).collect()
}

/// The profile of one release, without fields.
fn profile(game: &Game, block: usize, release: (&str, &'static str)) -> GameDefinition {
    let base = block * BLOCK_SIZE;
    let (region, product) = release;
    let mut definition =
        playstation_card::definition(game.id, game.title, region, product, block, 1, Vec::new());
    // The linked writes MUST run before the checksum is computed.
    let stores = &mut definition.runtime.after_edit;
    for index in 0..game.characters.len() {
        let record = base + game.first_character + index * game.stride;
        stores.extend(character_stores(game, record));
    }
    if let Some((level, experience)) = game.summary {
        let record = base + game.first_character;
        stores.push(copied_when_changed(
            scalar(record + game.level, Storage::U8),
            scalar(base + level, Storage::U8),
        ));
        stores.push(copied_when_changed(
            scalar(record + game.experience, Storage::U32Le),
            scalar(base + experience, Storage::U32Le),
        ));
    }
    definition
}

fn bof3_integrity(game: &mut GameDefinition, base: usize) {
    let spec = Integrity {
        code: "breath_of_fire_iii_checksum",
        message: "the Breath of Fire III checksum is invalid",
        storage: Storage::U16Le,
        offsets: &[0x270],
        span: 0x12b0,
    };
    playstation_card::integrity(
        game,
        base,
        &spec,
        |_| true,
        |block| {
            // The sum skips the stored checksum's own two bytes.
            let sum: u32 = block[0x200..].iter().map(|&byte| u32::from(byte)).sum();
            (sum - u32::from(block[0x270]) - u32::from(block[0x271])) & 0xffff
        },
    );
}

fn bof4_integrity(game: &mut GameDefinition, base: usize) {
    let spec = Integrity {
        code: "breath_of_fire_iv_checksum",
        message: "the Breath of Fire IV checksum is invalid",
        storage: Storage::U8,
        offsets: &[0x184f],
        span: 0x1850,
    };
    playstation_card::integrity(
        game,
        base,
        &spec,
        |_| true,
        |block| u32::from(block[..0x184f].iter().fold(0, |xor, byte| xor ^ byte)),
    );
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut handlers = Vec::new();
    for block in 1..=playstation_card::BLOCKS {
        for (game, integrity) in [
            (&BOF3, bof3_integrity as fn(&mut GameDefinition, usize)),
            (&BOF4, bof4_integrity),
        ] {
            let profiles = game
                .releases
                .iter()
                .map(|&release| {
                    let mut definition = profile(game, block, release);
                    integrity(&mut definition, block * BLOCK_SIZE);
                    definition
                })
                .collect();
            handlers.extend(build_shared_fields(
                profiles,
                BTreeMap::new(),
                false,
                &|_| fields(game, block),
            ));
        }
    }
    handlers
}

#[cfg(test)]
mod tests {
    use super::playstation_card::{apply, edit, fixture};
    use super::*;

    const BLOCK: usize = 2;
    const BASE: usize = BLOCK * BLOCK_SIZE;

    // The expected checksums follow the source editors, not this module's closures.
    fn seal(game: &Game, bytes: &mut [u8]) {
        if game.id == BOF3.id {
            bytes[BASE + 0x270..BASE + 0x272].fill(0);
            let sum: u32 = bytes[BASE + 0x200..BASE + 0x12b0]
                .iter()
                .map(|&byte| u32::from(byte))
                .sum();
            bytes[BASE + 0x270..BASE + 0x272].copy_from_slice(&(sum as u16).to_le_bytes());
        } else {
            let mut xor = 0;
            for &byte in &bytes[BASE..BASE + 0x184f] {
                xor ^= byte;
            }
            bytes[BASE + 0x184f] = xor;
        }
    }

    fn sealed(game: &Game, product: &str) -> Vec<u8> {
        let mut bytes = fixture(product, BLOCK);
        seal(game, &mut bytes);
        bytes
    }

    fn id(game: &Game, region: &str) -> String {
        format!("{}-{region}-block-{BLOCK}", game.id)
    }

    /// The bytes that differ between two cards, as block offsets.
    fn changed(before: &[u8], after: &[u8]) -> Vec<usize> {
        (0..before.len())
            .filter(|&at| before[at] != after[at])
            .map(|at| at - BASE)
            .collect()
    }

    fn checksum_offsets(game: &Game) -> std::ops::Range<usize> {
        if game.id == BOF3.id {
            0x270..0x272
        } else {
            0x184f..0x1850
        }
    }

    fn maximum(game: &Game, id: &str) -> u32 {
        match id {
            "level" => 99,
            "experience" => 9_999_999,
            "hp" | "max_hp" => game.hp_max as u32,
            "ap" | "max_ap" => 999,
            _ => 9_999_999,
        }
    }

    #[test]
    fn every_field_accepts_its_limits_and_rejects_the_next_value() {
        let releases = [&BOF3, &BOF4]
            .into_iter()
            .flat_map(|game| game.releases.iter().map(move |&release| (game, release)));
        for (game, (region, product)) in releases {
            let card = sealed(game, product);
            let id = id(game, region);
            let handler = schemas()
                .into_iter()
                .find(|handler| handler.definitions()[0].identity.id == id)
                .unwrap();
            for field in handler.game.fields.iter() {
                let name = field.id.rsplit('.').next().unwrap();
                let max = maximum(game, name);
                let prefix = field.id.strip_suffix(name).unwrap();
                let mut edits = Vec::new();
                if matches!(name, "hp" | "ap") {
                    edits.push(edit(&format!("{prefix}max_{name}"), max));
                }
                edits.push(edit(&field.id, max));
                let output = apply(schemas, &id, &card, &edits).unwrap();
                let mut resealed = output.clone();
                seal(game, &mut resealed);
                assert_eq!(output, resealed, "{id} {}", field.id);
                edits.pop();
                edits.push(edit(&field.id, max + 1));
                assert!(apply(schemas, &id, &card, &edits).is_err(), "{}", field.id);
            }
            assert_eq!(apply(schemas, &id, &card, &[]).unwrap(), card);
        }
    }

    #[test]
    fn edits_write_their_linked_copies_and_nothing_else() {
        for (game, level, expected) in [
            (&BOF3, 0x296, vec![0x296, 0xea8]),
            (&BOF4, 0x18a, vec![0x18a]),
        ] {
            let (region, product) = game.releases[0];
            let card = sealed(game, product);
            let output = apply(schemas, &id(game, region), &card, &[edit("ryu.level", 7)]).unwrap();
            let mut touched = changed(&card, &output);
            touched.retain(|at| !checksum_offsets(game).contains(at));
            assert_eq!(touched, expected, "{}", game.id);
            assert_eq!(output[BASE + level], 7);
        }
        let card = sealed(&BOF3, "SLUS-00422");
        let edits = [edit("nina.max_hp", 0x123)];
        let output = apply(schemas, &id(&BOF3, "usa"), &card, &edits).unwrap();
        for offset in [0x290 + 0xa4 + 60, 0x290 + 0xa4 + 28] {
            assert_eq!(output[BASE + offset..BASE + offset + 2], [0x23, 1]);
        }
    }

    #[test]
    fn current_values_cannot_pass_their_maximum() {
        for game in [&BOF3, &BOF4] {
            let (region, product) = game.releases[0];
            let card = sealed(game, product);
            for gauge in ["hp", "ap"] {
                let field = format!("ryu.{gauge}");
                let result = apply(schemas, &id(game, region), &card, &[edit(&field, 1)]);
                assert!(result.is_err(), "{} {field}", game.id);
            }
        }
    }

    #[test]
    fn a_card_is_recognized_only_as_its_own_block_and_release() {
        for game in [&BOF3, &BOF4] {
            let (region, product) = game.releases[0];
            let input = SaveDetectionInput {
                bytes: sealed(game, product),
                selected_game: None,
                rom_sha1: None,
            };
            let found: Vec<String> = schemas()
                .iter()
                .filter(|handler| !handler.recognize(&input).candidates.is_empty())
                .map(|handler| handler.definitions()[0].identity.id.clone())
                .collect();
            assert_eq!(found, [id(game, region)]);
        }
    }

    #[test]
    fn damaged_blank_and_foreign_cards_are_rejected() {
        for game in [&BOF3, &BOF4] {
            let (region, product) = game.releases[0];
            let id = id(game, region);
            let card = sealed(game, product);
            let mut damaged = card.clone();
            damaged[BASE + 0x300] ^= 1;
            let other = if game.id == BOF3.id { &BOF4 } else { &BOF3 };
            let foreign = sealed(other, other.releases[0].1);
            for bytes in [
                damaged,
                foreign,
                vec![0; card.len()],
                vec![0xff; card.len()],
                vec![0xa5; card.len()],
            ] {
                assert!(apply(schemas, &id, &bytes, &[]).is_err(), "{id}");
            }
        }
    }
}
