use super::pokemon_gen3::{Family, SIGNATURE, checksum};
use crate::save::{
    SaveDetectionInput, SaveEdit, SaveGameRegistry, SaveIntegrityState, SaveRecognitionOutcome,
    SaveValue,
};

const SECTION_SIZE: usize = 0x1000;
const SLOT_SIZE: usize = 0xE000;
const SECTION_DATA_SIZE: usize = 0xF80;

fn section_offset(slot: u8, id: u8) -> usize {
    usize::from(slot) * SLOT_SIZE + ((usize::from(id) + 1) % 14) * SECTION_SIZE
}

fn logical_offset(slot: u8, offset: usize) -> usize {
    section_offset(slot, (1 + offset / SECTION_DATA_SIZE) as u8) + offset % SECTION_DATA_SIZE
}

fn put_u32(bytes: &mut [u8], offset: usize, value: u32) {
    bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

fn refresh_checksums(bytes: &mut [u8], family: Family) {
    for slot in 0..2u8 {
        for id in 0..14u8 {
            let offset = section_offset(slot, id);
            let sum = checksum(&bytes[offset..offset + family.checksum_size(id)]);
            bytes[offset + 0xFF6..offset + 0xFF8].copy_from_slice(&sum.to_le_bytes());
        }
    }
}

pub(super) fn fixture(family: Family, counter_a: u32, counter_b: u32) -> Vec<u8> {
    let mut bytes = vec![0u8; 0x20_000];
    for (slot, counter) in [(0u8, counter_a), (1, counter_b)] {
        for id in 0..14u8 {
            let offset = section_offset(slot, id);
            bytes[offset + 0xFF4..offset + 0xFF6].copy_from_slice(&u16::from(id).to_le_bytes());
            bytes[offset + 0xFF8..offset + 0xFFC].copy_from_slice(&SIGNATURE.to_le_bytes());
            bytes[offset + 0xFFC..offset + 0x1000].copy_from_slice(&counter.to_le_bytes());
        }

        let small = section_offset(slot, 0);
        bytes[small..small + 7].copy_from_slice(&[0xCC, 0xBF, 0xBE, 0xFF, 0xFF, 0xFF, 0xFF]);
        bytes[small + 10..small + 14].copy_from_slice(&[0x39, 0x30, 0x31, 0xD4]);
        bytes[small + 14..small + 19].copy_from_slice(&[32, 0, 14, 22, 3]);

        let key = match family {
            Family::Rs => 0,
            Family::Emerald => {
                put_u32(&mut bytes, small + 0xAC, 0x1234_5678);
                0x1234_5678
            }
            Family::Frlg => {
                put_u32(&mut bytes, small + 0xF20, 0x8765_4321);
                0x8765_4321
            }
        };
        let money_offset = if family == Family::Frlg { 0x290 } else { 0x490 };
        put_u32(&mut bytes, logical_offset(slot, money_offset), 5_000 ^ key);
        let coins_offset = logical_offset(slot, money_offset + 4);
        bytes[coins_offset..coins_offset + 2].copy_from_slice(&(100u16 ^ key as u16).to_le_bytes());

        match family {
            Family::Rs => bytes[small + 0x900] = 0x41,
            Family::Emerald => bytes[section_offset(slot, 4) + 0xEF0] = 0x42,
            Family::Frlg => {
                bytes[small + 0xF28] = 0x43;
                bytes[section_offset(slot, 4) + 0xD00] = 0x44;
            }
        }
    }
    refresh_checksums(&mut bytes, family);
    bytes
}

fn input(bytes: Vec<u8>, game: Option<&str>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes,
        selected_game: game.map(str::to_owned),
        rom_sha1: None,
    }
}

fn game(family: Family, id: &str) -> crate::save::SaveGameIdentity {
    family.identity(id)
}

fn value(document: &crate::save::SaveDocument, id: &str) -> SaveValue {
    document
        .fields
        .iter()
        .find(|field| field.id == id)
        .unwrap()
        .value
        .clone()
}

pub(in crate::save) fn error_code(error: crate::RomWeaverError) -> String {
    match error {
        crate::RomWeaverError::ValidationCode(error) => error.code().to_owned(),
        other => panic!("expected a coded validation error, got {other:?}"),
    }
}

fn crash_bandicoot_ids() -> Vec<String> {
    let mut ids = Vec::new();
    for block in 1..=15 {
        for region in ["europe", "usa", "japan"] {
            ids.extend(
                (1..=3)
                    .map(|frames| format!("crash-bandicoot-{region}-block-{block}-icons-{frames}")),
            );
        }
    }
    ids
}

fn tales_of_phantasia_ids() -> Vec<String> {
    (1..=15)
        .map(|block| format!("tales-of-phantasia-japan-block-{block}"))
        .collect()
}

fn block_ids(games: &[(&str, &[&str])]) -> Vec<String> {
    let mut ids = Vec::new();
    for block in 1..=15 {
        for (game, regions) in games {
            ids.extend(
                regions
                    .iter()
                    .map(|region| format!("{game}-{region}-block-{block}")),
            );
        }
    }
    ids
}

#[test]
fn registry_lists_every_game_with_format_metadata() {
    let definitions = SaveGameRegistry::default().definitions();
    let ids = definitions
        .iter()
        .map(|definition| definition.identity.id.as_str())
        .collect::<Vec<_>>();
    let mut expected = vec![
        "pokemon-gold",
        "pokemon-silver",
        "pokemon-crystal",
        "pokemon-ruby",
        "pokemon-sapphire",
        "pokemon-emerald",
        "pokemon-firered",
        "pokemon-leafgreen",
        "pokemon-diamond",
        "pokemon-pearl",
        "pokemon-platinum",
        "pokemon-heartgold",
        "pokemon-soulsilver",
        "zelda-a-link-to-the-past",
        "pokemon-red",
        "pokemon-blue",
        "pokemon-yellow",
        "pokemon-black",
        "pokemon-white",
        "pokemon-black-2",
        "pokemon-white-2",
        "super-mario-world",
        "donkey-kong-country-2-diddy-s-kong-quest-slot-1",
        "donkey-kong-country-2-diddy-s-kong-quest-slot-2",
        "donkey-kong-country-2-diddy-s-kong-quest-slot-3",
        "donkey-kong-country-3-dixie-kong-s-double-trouble-slot-1",
        "donkey-kong-country-3-dixie-kong-s-double-trouble-slot-2",
        "donkey-kong-country-3-dixie-kong-s-double-trouble-slot-3",
        "donkey-kong-country-slot-1-player-1",
        "donkey-kong-country-slot-1-player-2",
        "donkey-kong-country-slot-2-player-1",
        "donkey-kong-country-slot-2-player-2",
        "donkey-kong-country-slot-3-player-1",
        "donkey-kong-country-slot-3-player-2",
        "final-fantasy-nes",
        "final-fantasy-tactics-advance",
        "legend-of-zelda-nes",
        "mario-party-2-canonical-eeprom",
        "mario-party-canonical-eeprom",
        "mario-party-4",
        "mario-party-5",
        "mario-party-6",
        "wave-race-blue-storm",
        "zelda-four-swords-adventures",
        "pokemon-red-schema",
        "pokemon-blue-schema",
        "pokemon-yellow-schema",
        "pokemon-gold-schema",
        "pokemon-silver-schema",
        "pokemon-crystal-schema",
        "secret-of-evermore-slot-1",
        "secret-of-evermore-slot-2",
        "secret-of-evermore-slot-3",
        "secret-of-evermore-slot-4",
        "secret-of-evermore-europe-slot-1",
        "secret-of-evermore-europe-slot-2",
        "secret-of-evermore-europe-slot-3",
        "secret-of-evermore-europe-slot-4",
        "secret-of-mana-slot-1",
        "secret-of-mana-slot-2",
        "secret-of-mana-slot-3",
        "secret-of-mana-slot-4",
        "solatorobo-red-the-hunter-desmume",
        "super-mario-64-canonical-eeprom-mario-a",
        "super-mario-64-canonical-eeprom-mario-b",
        "super-mario-64-canonical-eeprom-mario-c",
        "super-mario-64-canonical-eeprom-mario-d",
        "super-mario-kart-schema",
        "super-mario-rpg-slot-1",
        "super-mario-rpg-slot-2",
        "super-mario-rpg-slot-3",
        "super-mario-rpg-slot-4",
        "super-mario-world-schema",
        "super-mario-world-file-2-schema",
        "super-mario-world-file-3-schema",
        "super-metroid-samus-a",
        "super-metroid-samus-b",
        "super-metroid-samus-c",
        "super-metroid-samus-a-supermetroid",
        "super-metroid-samus-b-supermetroid",
        "super-metroid-samus-c-supermetroid",
        "ultima-quest-of-the-avatar",
        "wario-land-super-mario-land-3",
        "zelda-ii-the-adventure-of-link",
        "zelda-a-link-to-the-past-file-1-schema",
        "zelda-a-link-to-the-past-file-2-schema",
        "zelda-a-link-to-the-past-file-3-schema",
        "kirbys-adventure-europe-usa-rev1-france-germany-slot-1",
        "kirbys-adventure-europe-usa-rev1-france-germany-slot-2",
        "kirbys-adventure-europe-usa-rev1-france-germany-slot-3",
        "kirbys-adventure-usa-japan-slot-1",
        "kirbys-adventure-usa-japan-slot-2",
        "kirbys-adventure-usa-japan-slot-3",
        "kirbys-adventure-canada-slot-1",
        "kirbys-adventure-canada-slot-2",
        "kirbys-adventure-canada-slot-3",
        "dragon-warrior-nes",
        "dragon-warrior-iii-nes",
        "dragon-warrior-iv-nes",
        "dragon-warrior-monsters",
        "knuckles-chaotix-512",
        "knuckles-chaotix-1024",
        "f-zero",
        "game-and-watch-gallery-3",
        "final-fight-one",
        "super-street-fighter-ii-turbo-revival",
        "f-zero-x",
        "diddy-kong-racing",
        "lylat-wars",
        "mission-impossible",
        "final-fantasy-vi-slot-1",
        "final-fantasy-vi-slot-2",
        "final-fantasy-vi-slot-3",
        "final-fantasy-iv",
        "final-fantasy-v",
        "lufia-and-the-fortress-of-doom",
        "seiken-densetsu-3",
        "yoshis-island",
        "mystic-quest-legend-slot-1",
        "mystic-quest-legend-slot-2",
        "mystic-quest-legend-slot-3",
        "donkey-kong-land",
        "f-zero-maximum-velocity",
        "pokemon-trading-card-game",
        "stranded-kids-slot-1",
        "stranded-kids-slot-2",
        "stranded-kids-slot-3",
        "stranded-kids-japan-slot-1",
        "stranded-kids-japan-slot-2",
        "stranded-kids-japan-slot-3",
        "wario-land-3",
        "zelda-oracle-of-ages-slot-1",
        "zelda-oracle-of-ages-slot-2",
        "zelda-oracle-of-ages-slot-3",
        "zelda-oracle-of-seasons-slot-1",
        "zelda-oracle-of-seasons-slot-2",
        "zelda-oracle-of-seasons-slot-3",
        "mario-kart-64",
        "mario-kart-double-dash",
        "actraiser-europe",
        "actraiser-usa",
        "actraiser-japan",
        "chrono-trigger-slot-1",
        "chrono-trigger-slot-2",
        "chrono-trigger-slot-3",
        "earthbound-slot-1",
        "earthbound-slot-2",
        "earthbound-slot-3",
        "earthbound-beginnings",
        "super-punch-out-slot-1",
        "super-punch-out-slot-2",
        "super-punch-out-slot-3",
        "super-punch-out-slot-4",
        "super-punch-out-slot-5",
        "super-punch-out-slot-6",
        "super-punch-out-slot-7",
        "super-punch-out-slot-8",
        "sonic-3-604",
        "sonic-3-980",
        "sonic-3-65536",
        "shining-force-16381",
        "shining-force-16382",
        "shining-force-65536",
        "shining-force-ii",
        "shining-force-ii-packed",
        "soleil-512",
        "soleil-4608",
        "soleil-8704",
        "soleil-12800",
        "soleil-65536",
        "landstalker-packed-8192",
        "landstalker-8240",
        "landstalker-16384",
        "landstalker-32768",
        "landstalker-65536",
        "shining-in-the-darkness-packed-8192",
        "shining-in-the-darkness-16384",
        "shining-in-the-darkness-32768",
        "shining-in-the-darkness-65536",
        "shining-force-cd",
        "shining-force-cd-cartridge",
        "shining-force-cd-512k",
        "sword-of-vermilion-packed-8192",
        "sword-of-vermilion-16384",
        "sword-of-vermilion-32768",
        "sword-of-vermilion-65536",
        "phantasy-star-slot-1",
        "phantasy-star-slot-2",
        "phantasy-star-slot-3",
        "phantasy-star-slot-4",
        "phantasy-star-slot-5",
        "phantasy-star-japan-slot-1",
        "phantasy-star-japan-slot-2",
        "phantasy-star-japan-slot-3",
        "phantasy-star-japan-slot-4",
        "phantasy-star-japan-slot-5",
        "phantasy-star-ii-packed-8192",
        "phantasy-star-ii-16384",
        "phantasy-star-ii-65536",
        "phantasy-star-iv-8192",
        "phantasy-star-iv-packed-8192",
        "phantasy-star-iv-16384",
        "phantasy-star-iv-65536",
        "phantasy-star-online-episode-i-and-ii",
        "perfect-dark",
        "perfect-dark-controller-pak-usa",
        "perfect-dark-controller-pak-europe",
        "perfect-dark-controller-pak-japan",
        "pikmin",
        "pikmin-2",
        "castlevania-aria-of-sorrow",
        "castlevania-circle-of-the-moon",
        "1080-snowboarding",
        "yoshis-story-canonical-eeprom-europe",
        "yoshis-story-canonical-eeprom-usa",
        "yoshis-story-canonical-eeprom-japan",
        "wario-land-ii",
        "zelda-links-awakening-gb-international",
        "zelda-links-awakening-gb-japan-alternate",
        "zelda-links-awakening-gbc-international",
        "zelda-links-awakening-gbc-japan-alternate",
    ]
    .into_iter()
    .map(str::to_owned)
    .collect::<Vec<_>>();
    expected.push("rondo-of-blood-japan".into());
    expected.extend(["sonic-advance", "sonic-advance-2", "sonic-advance-3"].map(str::to_owned));
    expected.extend((1..=3).map(|slot| format!("bomberman-64-canonical-eeprom-slot-{slot}")));
    expected.push("blast-corps".into());
    expected.extend(["europe-usa", "japan"].iter().flat_map(|region| {
        (1..=4).map(move |slot| format!("blast-corps-controller-pak-{region}-slot-{slot}"))
    }));
    expected.push("super-smash-bros-canonical-sram".into());
    expected.extend(block_ids(&[
        ("tekken", &["europe", "usa", "japan"][..]),
        ("rayman", &["europe", "usa", "japan"][..]),
        (
            "castlevania-symphony-of-the-night",
            &["europe", "usa", "japan", "asia"][..],
        ),
        (
            "grandia",
            &["europe", "usa", "japan", "france", "germany"][..],
        ),
    ]));
    expected.push("ogre-battle-64-person-of-lordly-caliber".into());
    expected.push("ogre-battle-64-person-of-lordly-caliber-controller-pak".into());
    expected.extend((1..=4).map(|slot| format!("paper-mario-canonical-flashram-file-{slot}")));
    expected
        .extend((1..=3).map(|slot| format!("zelda-ocarina-of-time-canonical-sram-file-{slot}")));
    expected
        .extend((1..=2).map(|file| format!("zelda-majoras-mask-canonical-flashram-file-{file}")));
    expected.extend(
        [
            ("ocarina-of-time", 3),
            ("ocarina-of-time-master-quest", 3),
            ("ocarina-of-time-collectors-edition", 3),
            ("majoras-mask-collectors-edition", 2),
        ]
        .into_iter()
        .flat_map(|(game, files)| {
            (1..=files).map(move |file| format!("zelda-{game}-gamecube-file-{file}"))
        }),
    );
    for region in ["europe", "usa"] {
        expected
            .extend((1..=4).map(|slot| format!("castlevania-{region}-controller-pak-slot-{slot}")));
    }
    expected.extend(
        [
            "wario-land-4",
            "konami-krazy-racers",
            "warioware-inc-minigame-mania",
            "castlevania-harmony-of-dissonance",
            "advance-wars",
        ]
        .map(str::to_owned),
    );
    for game in ["golden-sun", "golden-sun-the-lost-age"] {
        expected.extend((1..=3).map(|slot| format!("{game}-file-{slot}")));
    }
    expected.push("golden-axe-warrior".into());
    expected.extend(
        [
            "kurukuru-kururin",
            "zelda-the-minish-cap",
            "sonic-rush",
            "castlevania-dawn-of-sorrow",
            "castlevania-order-of-ecclesia",
            "castlevania-portrait-of-ruin",
            "etrian-odyssey",
            "etrian-odyssey-ii",
            "mario-and-luigi-bowsers-inside-story",
            "wwe-smackdown-vs-raw-2010-ds",
            "tomodachi-collection",
            "final-fantasy-tactics-a2",
            "final-fantasy-tactics-a2-512k",
            "super-mario-64-ds",
            "new-super-mario-bros",
            "mario-kart-ds",
            "final-fantasy-iii-ds",
            "final-fantasy-iv-ds",
            "chrono-trigger-ds",
            "dragon-quest-iv-ds",
            "dragon-quest-iv-ds-japan",
            "dragon-quest-v-ds",
            "dragon-quest-monsters-joker",
            "dragon-quest-monsters-joker-japan",
            "dragon-quest-monsters-joker-2-professional",
            "game-boy-camera",
            "kingdom-hearts-chain-of-memories",
        ]
        .map(str::to_owned),
    );
    expected.extend((1..=3).map(|slot| format!("banjo-kazooie-canonical-eeprom-file-{slot}")));
    expected.extend(block_ids(&[("chrono-cross", &["usa", "japan"][..])]));
    expected.extend(block_ids(&[
        (
            "final-fantasy-vii",
            &[
                "europe",
                "usa",
                "japan",
                "japan-international",
                "france",
                "germany",
                "spain",
            ][..],
        ),
        (
            "final-fantasy-viii",
            &[
                "europe-australia",
                "usa",
                "japan",
                "france",
                "germany",
                "italy",
                "spain",
            ][..],
        ),
    ]));
    expected.extend(
        [
            "fire-emblem-the-blazing-blade",
            "metroid-fusion",
            "metroid-zero-mission",
            "metroid-2-return-of-samus",
            "kirby-and-the-amazing-mirror",
            "kirby-64-the-crystal-shards",
            "mega-man-battle-network",
            "mega-man-battle-network-2",
            "mega-man-battle-network-3",
            "mega-man-battle-network-4",
            "mega-man-battle-network-5",
            "mega-man-battle-network-6",
            "pokemon-pinball",
            "pokemon-pinball-ruby-sapphire",
            "pokemon-mystery-dungeon-red-rescue-team",
            "pokemon-mystery-dungeon-blue-rescue-team",
            "pokemon-mystery-dungeon-blue-rescue-team-europe",
            "pokemon-mystery-dungeon-explorers-of-sky",
            "pokemon-mystery-dungeon-explorers-of-time-darkness",
            "dragon-quest-ix",
            "fire-emblem-the-sacred-stones",
            "azure-dreams",
        ]
        .map(str::to_owned),
    );
    expected.extend(crash_bandicoot_ids());
    expected.extend(block_ids(&[("crash-bandicoot-2-ps1", &["europe"][..])]));
    expected.extend(block_ids(&[(
        "crash-bandicoot-2-ps1",
        &["usa", "japan"][..],
    )]));
    expected.push("crystalis".into());
    for block in 1..=15 {
        expected.extend(
            ["europe", "usa", "japan"]
                .iter()
                .map(|region| format!("ctr-crash-team-racing-{region}-block-{block}")),
        );
    }
    for block in 1..=11 {
        expected.extend(
            ["europe", "usa", "japan"]
                .iter()
                .map(|region| format!("gran-turismo-{region}-block-{block}")),
        );
    }
    for block in 1..=15 {
        expected.extend(
            ["europe", "usa", "japan", "france", "germany", "italy"]
                .iter()
                .map(|region| format!("tomb-raider-ii-starring-lara-croft-{region}-block-{block}")),
        );
    }
    for block in 1..=15 {
        expected.extend(
            ["europe", "usa", "japan"]
                .iter()
                .map(|region| format!("tony-hawk-s-skateboarding-{region}-block-{block}")),
        );
    }
    expected.extend(block_ids(&[(
        "tony-hawk-s-pro-skater-2",
        &["usa", "europe"][..],
    )]));
    expected.extend(
        ["options", "slot-1", "slot-2", "slot-3"]
            .map(|part| format!("mystical-ninja-2-starring-goemon-canonical-sram-japan-{part}")),
    );
    expected.extend(["europe", "usa"].iter().flat_map(|region| {
        ["options", "slot-1", "slot-2", "slot-3"].map(move |part| {
            format!("mystical-ninja-2-starring-goemon-controller-pak-{region}-{part}")
        })
    }));
    expected.extend((1..=4).map(|file| format!("goldeneye-007-canonical-eeprom-file-{file}")));
    expected.extend((1..=3).map(|file| format!("banjo-tooie-canonical-eeprom-file-{file}")));
    expected.extend((1..=3).map(|file| format!("donkey-kong-64-canonical-eeprom-file-{file}")));
    expected.extend(
        ["europe-usa-australia", "japan"]
            .map(|region| format!("pokemon-snap-canonical-flashram-{region}")),
    );
    expected.extend(
        [
            "pokemon-colosseum",
            "pokemon-xd",
            "pokemon-box-ruby-sapphire",
        ]
        .map(String::from),
    );
    for (game, regions) in [
        (
            "final-fantasy-ix",
            &[
                "europe", "usa", "japan", "france", "germany", "italy", "spain",
            ][..],
        ),
        ("final-fantasy-tactics", &["usa", "japan"][..]),
        ("kagero-deception-ii", &["europe", "usa", "japan"][..]),
        (
            "resident-evil",
            &[
                "europe",
                "directorscut-europe",
                "usa",
                "directorscut-usa",
                "japan",
                "directorscut-japan",
                "france",
                "directorscut-france",
                "germany",
                "directorscut-germany",
            ][..],
        ),
    ] {
        for block in 1..=15 {
            expected.extend(
                regions
                    .iter()
                    .map(|region| format!("{game}-{region}-block-{block}")),
            );
        }
    }
    for block in 1..=15 {
        expected.extend(
            [
                "breath-of-fire-iii-europe",
                "breath-of-fire-iii-usa",
                "breath-of-fire-iv-europe",
                "breath-of-fire-iv-usa",
                "breath-of-fire-iv-japan",
            ]
            .iter()
            .map(|prefix| format!("{prefix}-block-{block}")),
        );
    }
    expected.extend(block_ids(&[(
        "silent-hill",
        &["europe", "usa", "japan"][..],
    )]));
    expected.push("tactics-ogre-the-knight-of-lodis".into());
    expected.extend(tales_of_phantasia_ids());
    expected.push("tales-of-symphonia".into());
    expected.extend(
        ["europe", "usa", "japan", "france", "germany"]
            .map(|region| format!("holy-magic-century-controller-pak-{region}")),
    );
    expected.extend(
        ["europe", "usa", "japan"]
            .map(|region| format!("mystical-ninja-starring-goemon-controller-pak-{region}")),
    );
    expected.extend(block_ids(&[
        ("tekken-2", &["europe", "usa", "japan"][..]),
        ("tekken-3", &["europe-australia", "usa", "japan"][..]),
    ]));
    expected.extend(block_ids(&[(
        "yugioh-forbidden-memories",
        &[
            "usa", "europe", "france", "germany", "italy", "spain", "japan",
        ][..],
    )]));
    expected.extend(
        [
            "shining-force-3-scenario-1",
            "shining-force-3-scenario-1-slot-2",
            "shining-force-3-scenario-2",
            "shining-force-3-scenario-3",
            "shining-the-holy-ark",
            "shining-the-holy-ark-slot-2",
            "shining-the-holy-ark-slot-3",
            "shining-the-holy-ark-slot-4",
            "shining-the-holy-ark-slot-5",
            "shining-the-holy-ark-slot-6",
            "shining-the-holy-ark-slot-7",
            "shining-the-holy-ark-slot-8",
            "shining-the-holy-ark-slot-9",
        ]
        .map(String::from),
    );
    expected.extend(
        ["europe", "usa"]
            .map(|region| format!("rayman-2-the-great-escape-controller-pak-{region}")),
    );
    expected.extend(
        ["europe", "usa"].map(|region| format!("micro-machines-64-turbo-controller-pak-{region}")),
    );
    expected.extend(
        ["europe", "usa"].map(|region| format!("gex-64-enter-the-gecko-controller-pak-{region}")),
    );
    expected.extend(
        [
            "skies-of-arcadia-legends",
            "legend-of-zelda-the-wind-waker",
            "luigi-s-mansion",
            "super-monkey-ball",
            "super-mario-sunshine",
            "resident-evil-zero-europe",
            "resident-evil-zero-usa",
            "resident-evil-zero-japan",
            "sonic-adventure-2-battle",
            "sonic-cd",
            "sonic-cd-ram-cartridge",
            "sonic-adventure-dx",
            "sonic-adventure",
            "star-fox-adventures",
            "soulcalibur-ii-gamecube-europe",
            "soulcalibur-ii-gamecube-usa",
            "soulcalibur-ii-gamecube-japan",
            "timesplitters-2-gamecube",
            "super-smash-bros-melee",
            "007-agent-under-fire-gamecube",
            "legend-of-zelda-the-twilight-princess-gamecube",
            "final-fantasy-crystal-chronicles-gamecube",
            "final-fantasy-iii-famicom",
            "final-fantasy-ii-famicom",
            "final-fantasy-i-ii-famicom",
            "animal-crossing",
            "animal-crossing-wild-world",
            "zelda-spirit-tracks",
            "fire-emblem-path-of-radiance",
            "paper-mario-the-thousand-year-door",
        ]
        .map(String::from),
    );
    expected.extend(
        [
            "marvel-vs-capcom-2-new-age-of-heroes",
            "super-mario-galaxy",
            "super-mario-galaxy-2",
            "dragon-ball-z-budokai-tenkaichi-2-wii-usa",
            "dragon-ball-z-budokai-tenkaichi-2-wii-europe-japan",
            "rogue-legacy",
            "half-minute-hero",
            "dissidia-012-duodecim-final-fantasy",
            "dissidia-012-duodecim-final-fantasy-japan",
            "theatrhythm-final-fantasy-curtain-call",
            "animal-crossing-new-leaf-welcome-amiibo",
            "animal-crossing-new-leaf",
            "dragon-quest-vii-3ds",
            "final-fantasy-explorers",
            "kid-icarus-uprising",
            "kirbys-blowout-blast",
            "legend-of-zelda-a-link-between-worlds",
            "mario-kart-7",
            "rhythm-heaven-megamix",
            "pokemon-x-y",
            "pokemon-omega-ruby-alpha-sapphire",
            "super-smash-bros-brawl",
            "super-smash-bros-brawl-subspace-emissary",
            "muramasa-the-demon-blade",
            "legend-of-zelda-the-twilight-princess-wii",
        ]
        .map(String::from),
    );
    expected.extend(
        [
            "007-agent-under-fire-ps2",
            "dead-or-alive-2-ps2",
            "devil-may-cry-ps2-slot-1",
            "devil-may-cry-ps2-slot-2",
            "devil-may-cry-ps2-slot-3",
            "devil-may-cry-ps2-slot-4",
            "devil-may-cry-ps2-slot-5",
            "devil-may-cry-ps2-slot-6",
            "devil-may-cry-ps2-slot-7",
            "devil-may-cry-ps2-slot-8",
            "devil-may-cry-ps2-slot-9",
            "devil-may-cry-ps2-slot-10",
            "devil-may-cry-ps2-system",
            "jak-and-daxter-ps2",
            "jak-ii-ps2",
            "ratchet-and-clank-ps2",
            "ratchet-and-clank-going-commando-ps2",
            "ratchet-and-clank-up-your-arsenal-ps2",
            "dot-hack-infection-ps2-europe",
            "dot-hack-infection-ps2-usa-japan",
            "dot-hack-mutation-ps2-europe-usa",
            "dot-hack-mutation-ps2-japan",
            "dot-hack-outbreak-ps2-europe-usa",
            "dot-hack-outbreak-ps2-japan",
            "dot-hack-quarantine-ps2",
            "dragon-ball-z-budokai-tenkaichi-2-ps2",
            "dragon-quest-the-journey-of-the-cursed-king-ps2",
            "final-fantasy-x-ps2",
            "grandia-ii-ps2",
            "kingdom-hearts-ps2",
            "kingdom-hearts-ii-ps2",
            "shin-megami-tensei-lucifer-s-call-ps2",
            "persona-3-ps2-europe-usa",
            "persona-3-ps2-japan-korea",
            "persona-3-fes-ps2-europe-usa",
            "persona-3-fes-ps2-japan-korea",
            "persona-4-ps2",
            "soulcalibur-ii-ps2-europe",
            "soulcalibur-ii-ps2-usa",
            "soulcalibur-ii-ps2-japan",
            "soulcalibur-ii-ps2-korea",
            "the-bouncer-ps2",
            "timesplitters-2-ps2",
        ]
        .map(String::from),
    );
    assert_eq!(ids, expected);
    assert!(definitions[3..8].iter().all(|definition| {
        definition.platform == "gba"
            && definition.save_format == "gba_flash_128k"
            && definition.save_format_name == "Flash 128 KiB"
            && definition.supported_save_sizes == [131_072]
    }));
    assert!(definitions[..3].iter().all(|definition| {
        definition.platform == "game-boy-color"
            && definition.save_format == "game_boy_sram_32k"
            && definition.supported_save_sizes == [32_768]
    }));
    assert!(definitions[8..13].iter().all(|definition| {
        definition.platform == "nds"
            && definition.save_format == "nintendo_ds_512k"
            && definition.supported_save_sizes == [524_288]
    }));
    assert_eq!(definitions[13].platform, "snes");
    assert_eq!(definitions[13].save_format, "snes_sram_8k");
    assert_eq!(definitions[13].supported_save_sizes, [8_192]);
    assert!(definitions[14..17].iter().all(|definition| {
        definition.platform == "game-boy"
            && definition.save_format == "game_boy_sram_32k"
            && definition.supported_save_sizes == [32_768]
    }));
}

#[test]
fn registry_requires_a_game_made_template_for_pokemon_creation() {
    let registry = SaveGameRegistry::default();
    let fresh_ids = registry
        .generation_definitions()
        .into_iter()
        .map(|definition| definition.identity.id)
        .collect::<Vec<_>>();
    assert_eq!(
        fresh_ids,
        [
            "zelda-a-link-to-the-past",
            "super-mario-world",
            "super-mario-64-canonical-eeprom-mario-a",
            "super-mario-world-schema",
            "zelda-a-link-to-the-past-file-1-schema",
            "mario-kart-64",
            "goldeneye-007-canonical-eeprom-file-1"
        ]
    );
    assert_eq!(
        error_code(registry.generate("pokemon-emerald").unwrap_err()),
        "save_generation_unsupported"
    );
}

#[test]
fn registry_accepts_new_handlers_without_generic_dispatch_changes() {
    let registry = SaveGameRegistry::default().with_handler(
        super::schema::catalog::builtin_pokemon_gen3::schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == "pokemon-emerald")
            .unwrap(),
    );
    let recognition = registry.detect(&input(fixture(Family::Emerald, 7, 6), None));
    assert!(matches!(
        recognition.outcome,
        SaveRecognitionOutcome::Ambiguous { ref candidates } if candidates.len() == 2
    ));
}

#[test]
fn recognition_is_safe_for_wrong_sizes_and_shared_title_layouts() {
    for size in [4, 8_192, 32_768, 524_288] {
        assert!(matches!(
            SaveGameRegistry::default()
                .detect(&input(vec![0xA5; size], None))
                .outcome,
            SaveRecognitionOutcome::Unsupported { .. }
        ));
    }
    assert!(matches!(
        SaveGameRegistry::default()
            .detect(&input(fixture(Family::Rs, 7, 6), None))
            .outcome,
        SaveRecognitionOutcome::Ambiguous { ref candidates } if candidates.len() == 2
    ));
    assert!(matches!(
        SaveGameRegistry::default()
            .detect(&input(fixture(Family::Frlg, 7, 6), None))
            .outcome,
        SaveRecognitionOutcome::Ambiguous { ref candidates } if candidates.len() == 2
    ));
}

#[test]
fn emerald_is_recognized_from_its_valid_layout() {
    let recognition =
        SaveGameRegistry::default().detect(&input(fixture(Family::Emerald, 7, 6), None));
    assert!(matches!(
        recognition.outcome,
        SaveRecognitionOutcome::Recognized { ref candidate }
            if candidate.identity.id == "pokemon-emerald"
    ));
}

#[test]
fn manual_selection_keeps_the_exact_title_identity() {
    for (family, id, name) in [
        (Family::Rs, "pokemon-ruby", "Pokémon Ruby"),
        (Family::Rs, "pokemon-sapphire", "Pokémon Sapphire"),
        (Family::Frlg, "pokemon-firered", "Pokémon FireRed"),
        (Family::Frlg, "pokemon-leafgreen", "Pokémon LeafGreen"),
    ] {
        let recognition =
            SaveGameRegistry::default().detect(&input(fixture(family, 2, 1), Some(id)));
        assert!(matches!(
            recognition.outcome,
            SaveRecognitionOutcome::Recognized { ref candidate }
                if candidate.identity.id == id && candidate.identity.name == name
        ));
    }
}

#[test]
fn parser_reconstructs_sections_and_decodes_trainer_fields() {
    let input = input(fixture(Family::Emerald, 7, 6), Some("pokemon-emerald"));
    let document = SaveGameRegistry::default()
        .parse(&input, &game(Family::Emerald, "pokemon-emerald"))
        .unwrap();
    assert_eq!(document.active_slot, 0);
    assert_eq!(document.counter, 7);
    assert_eq!(document.sections.len(), 14);
    assert!(
        document.sections.iter().all(|section| {
            section.valid && section.checksum_expected == section.checksum_actual
        })
    );
    assert_eq!(
        value(&document, "trainer.name"),
        SaveValue::Text("RED".into())
    );
    assert_eq!(value(&document, "trainer.money"), SaveValue::U32(5_000));
    assert_eq!(value(&document, "trainer.id"), SaveValue::U32(12_345));
    assert_eq!(
        value(&document, "trainer.secret_id"),
        SaveValue::U32(54_321)
    );
    assert_eq!(
        value(&document, "trainer.play_time"),
        SaveValue::Text("32:14:22:03".into())
    );
}

#[test]
fn trainer_name_codec_accepts_every_english_keyboard_symbol() {
    let input = input(fixture(Family::Emerald, 7, 6), Some("pokemon-emerald"));
    let identity = game(Family::Emerald, "pokemon-emerald");
    let result = SaveGameRegistry::default()
        .apply(
            &input,
            &identity,
            &[SaveEdit {
                field: "trainer.name".into(),
                value: SaveValue::Text("A/B♂♀…".into()),
            }],
            false,
        )
        .unwrap();
    assert_eq!(
        value(&result.document, "trainer.name"),
        SaveValue::Text("A/B♂♀…".into())
    );
}

#[test]
fn active_slot_uses_wrapping_counters_and_rejects_ties() {
    let wrapped = input(
        fixture(Family::Emerald, 0, u32::MAX),
        Some("pokemon-emerald"),
    );
    let identity = game(Family::Emerald, "pokemon-emerald");
    assert_eq!(
        SaveGameRegistry::default()
            .parse(&wrapped, &identity)
            .unwrap()
            .active_slot,
        0
    );

    let wide_gap = input(
        fixture(Family::Emerald, 0x8000_0000, 0),
        Some("pokemon-emerald"),
    );
    assert_eq!(
        SaveGameRegistry::default()
            .parse(&wide_gap, &identity)
            .unwrap()
            .active_slot,
        0
    );

    let tied = input(fixture(Family::Emerald, 4, 4), Some("pokemon-emerald"));
    assert_eq!(
        error_code(
            SaveGameRegistry::default()
                .parse(&tied, &identity)
                .unwrap_err()
        ),
        "save_slot_counter"
    );
}

#[test]
fn multi_field_edit_reparses_and_preserves_the_backup_slot() {
    let bytes = fixture(Family::Emerald, 9, 8);
    let original = bytes.clone();
    let input = input(bytes, Some("pokemon-emerald"));
    let result = SaveGameRegistry::default()
        .apply(
            &input,
            &game(Family::Emerald, "pokemon-emerald"),
            &[
                SaveEdit {
                    field: "trainer.name".into(),
                    value: SaveValue::Text("ASH".into()),
                },
                SaveEdit {
                    field: "trainer.money".into(),
                    value: SaveValue::U32(999_999),
                },
                SaveEdit {
                    field: "progress.badge_1".into(),
                    value: SaveValue::Bool(true),
                },
            ],
            false,
        )
        .unwrap();
    let output = result.bytes.unwrap();
    assert_eq!(
        value(&result.document, "trainer.name"),
        SaveValue::Text("ASH".into())
    );
    assert_eq!(
        value(&result.document, "trainer.money"),
        SaveValue::U32(999_999)
    );
    assert_eq!(
        value(&result.document, "progress.badge_1"),
        SaveValue::Bool(true)
    );
    assert_eq!(
        &output[SLOT_SIZE..2 * SLOT_SIZE],
        &original[SLOT_SIZE..2 * SLOT_SIZE]
    );
    assert_eq!(
        output[section_offset(0, 12) + 0x700],
        original[section_offset(0, 12) + 0x700]
    );
}

#[test]
fn encrypted_money_uses_each_family_key() {
    for (family, id, key, offset) in [
        (Family::Emerald, "pokemon-emerald", 0x1234_5678, 0x490),
        (Family::Frlg, "pokemon-firered", 0x8765_4321, 0x290),
    ] {
        let input = input(fixture(family, 3, 2), Some(id));
        let result = SaveGameRegistry::default()
            .apply(
                &input,
                &game(family, id),
                &[SaveEdit {
                    field: "trainer.money".into(),
                    value: SaveValue::U32(42_000),
                }],
                false,
            )
            .unwrap();
        let bytes = result.bytes.unwrap();
        let raw = logical_offset(0, offset);
        assert_eq!(
            u32::from_le_bytes(bytes[raw..raw + 4].try_into().unwrap()),
            42_000 ^ key
        );
    }
}

#[test]
fn dry_run_reparses_and_no_op_avoids_output() {
    let input = input(fixture(Family::Rs, 3, 2), Some("pokemon-ruby"));
    let identity = game(Family::Rs, "pokemon-ruby");
    let dry_run = SaveGameRegistry::default()
        .apply(
            &input,
            &identity,
            &[SaveEdit {
                field: "trainer.name".into(),
                value: SaveValue::Text("May".into()),
            }],
            true,
        )
        .unwrap();
    assert!(dry_run.bytes.is_none());
    assert!(dry_run.preview.output_valid);
    assert_eq!(
        value(&dry_run.document, "trainer.name"),
        SaveValue::Text("May".into())
    );

    let no_op = SaveGameRegistry::default()
        .apply(
            &input,
            &identity,
            &[SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(5_000),
            }],
            false,
        )
        .unwrap();
    assert!(!no_op.preview.changed);
    assert!(!no_op.preview.integrity_recalculated);
    assert!(no_op.bytes.is_none());
}

#[test]
fn edit_validation_rejects_each_invalid_request() {
    let input = input(fixture(Family::Emerald, 3, 2), Some("pokemon-emerald"));
    let identity = game(Family::Emerald, "pokemon-emerald");
    let cases = [
        (
            SaveEdit {
                field: "missing".into(),
                value: SaveValue::Bool(true),
            },
            "save_field_unknown",
        ),
        (
            SaveEdit {
                field: "trainer.security_key".into(),
                value: SaveValue::U32(1),
            },
            "save_field_read_only",
        ),
        (
            SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(1_000_000),
            },
            "save_value_range",
        ),
        (
            SaveEdit {
                field: "trainer.name".into(),
                value: SaveValue::Text("TOO-LONG".into()),
            },
            "save_name_length",
        ),
        (
            SaveEdit {
                field: "trainer.name".into(),
                value: SaveValue::Text("ASH@".into()),
            },
            "save_text_codec",
        ),
        (
            SaveEdit {
                field: "trainer.gender".into(),
                value: SaveValue::Enum("other".into()),
            },
            "save_value_choice",
        ),
        (
            SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::Text("1".into()),
            },
            "save_value_kind",
        ),
    ];
    for (edit, code) in cases {
        let error = SaveGameRegistry::default()
            .apply(&input, &identity, &[edit], true)
            .unwrap_err();
        assert_eq!(error_code(error), code);
    }

    let duplicate = SaveGameRegistry::default()
        .apply(
            &input,
            &identity,
            &[
                SaveEdit {
                    field: "trainer.money".into(),
                    value: SaveValue::U32(1),
                },
                SaveEdit {
                    field: "trainer.money".into(),
                    value: SaveValue::U32(2),
                },
            ],
            true,
        )
        .unwrap_err();
    assert_eq!(error_code(duplicate), "save_edit_conflict");
}

#[test]
fn corrupt_slot_is_readable_but_not_editable() {
    let mut bytes = fixture(Family::Emerald, 5, 4);
    bytes[section_offset(1, 3) + 4] ^= 0xFF;
    let input = input(bytes, Some("pokemon-emerald"));
    let identity = game(Family::Emerald, "pokemon-emerald");
    let document = SaveGameRegistry::default()
        .parse(&input, &identity)
        .unwrap();
    assert_eq!(
        document.integrity.state,
        SaveIntegrityState::PartiallyRecoverable
    );
    let error = SaveGameRegistry::default()
        .apply(
            &input,
            &identity,
            &[SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(1),
            }],
            false,
        )
        .unwrap_err();
    assert_eq!(error_code(error), "save_integrity_partial");
}

#[test]
fn empty_backup_slot_is_editable_and_stays_empty() {
    let mut bytes = fixture(Family::Emerald, 5, 4);
    bytes[SLOT_SIZE..2 * SLOT_SIZE].fill(0xFF);
    let original_backup = bytes[SLOT_SIZE..2 * SLOT_SIZE].to_vec();
    let input = input(bytes, Some("pokemon-emerald"));
    let identity = game(Family::Emerald, "pokemon-emerald");
    let document = SaveGameRegistry::default()
        .parse(&input, &identity)
        .unwrap();
    assert_eq!(
        document.integrity.state,
        SaveIntegrityState::ValidWithWarnings
    );
    assert!(document.fields.iter().any(|field| field.editable));

    let result = SaveGameRegistry::default()
        .apply(
            &input,
            &identity,
            &[SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(9_000),
            }],
            false,
        )
        .unwrap();
    assert_eq!(
        &result.bytes.unwrap()[SLOT_SIZE..2 * SLOT_SIZE],
        original_backup.as_slice()
    );
}

#[test]
fn corrupt_or_missing_sections_in_both_slots_are_unsupported() {
    let mut corrupt = fixture(Family::Emerald, 5, 4);
    corrupt[section_offset(0, 3) + 4] ^= 0xFF;
    corrupt[section_offset(1, 3) + 4] ^= 0xFF;
    assert!(matches!(
        SaveGameRegistry::default()
            .detect(&input(corrupt, None))
            .outcome,
        SaveRecognitionOutcome::Unsupported { .. }
    ));

    let mut missing = fixture(Family::Emerald, 5, 4);
    for slot in 0..2u8 {
        let section = section_offset(slot, 13);
        missing[section + 0xFF4..section + 0xFF6].copy_from_slice(&12u16.to_le_bytes());
    }
    assert!(matches!(
        SaveGameRegistry::default()
            .detect(&input(missing, None))
            .outcome,
        SaveRecognitionOutcome::Unsupported { .. }
    ));
}

#[test]
fn section_ids_with_high_bytes_cannot_alias_valid_sections() {
    let identity = game(Family::Emerald, "pokemon-emerald");
    for id in [0, 13] {
        for high_byte in [1, 255] {
            let mut bytes = fixture(Family::Emerald, 5, 4);
            bytes[section_offset(0, id) + 0xFF5] = high_byte;
            let source = input(bytes.clone(), Some(&identity.id));
            let document = SaveGameRegistry::default()
                .parse(&source, &identity)
                .unwrap();
            assert_eq!(document.active_slot, 1);
            assert_eq!(document.counter, 4);
            assert_eq!(
                document.integrity.state,
                SaveIntegrityState::PartiallyRecoverable
            );
            let edit = [SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(1),
            }];
            assert_eq!(
                error_code(
                    SaveGameRegistry::default()
                        .apply(&source, &identity, &edit, false)
                        .unwrap_err()
                ),
                "save_integrity_partial"
            );

            bytes[section_offset(1, id) + 0xFF5] = high_byte;
            let source = input(bytes, Some(&identity.id));
            assert!(matches!(
                SaveGameRegistry::default().detect(&source).outcome,
                SaveRecognitionOutcome::Unsupported { .. }
            ));
            assert!(
                SaveGameRegistry::default()
                    .parse(&source, &identity)
                    .is_err()
            );
            assert!(
                SaveGameRegistry::default()
                    .apply(&source, &identity, &edit, false)
                    .is_err()
            );
        }
    }
}

#[test]
fn field_schema_json_has_stable_generic_fields_without_offsets() {
    let input = input(fixture(Family::Emerald, 5, 4), Some("pokemon-emerald"));
    let document = SaveGameRegistry::default()
        .parse(&input, &game(Family::Emerald, "pokemon-emerald"))
        .unwrap();
    let json = serde_json::to_value(&document).unwrap();
    let money = json["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|field| field["id"] == "trainer.money")
        .unwrap();
    assert_eq!(money["kind"], "unsigned_integer");
    assert_eq!(money["constraints"]["max"], 999_999);
    assert!(money.get("offset").is_none());
}

fn shark_port_fixture(save: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&13u32.to_le_bytes());
    bytes.extend_from_slice(b"SharkPortSave");
    bytes.extend_from_slice(&0x000f_0000u32.to_le_bytes());
    for text in ["POKEMON EMER", "2026-08-27", "notes"] {
        bytes.extend_from_slice(&(text.len() as u32).to_le_bytes());
        bytes.extend_from_slice(text.as_bytes());
    }
    let mut payload = vec![0u8; 0x1c];
    payload[..12].copy_from_slice(b"POKEMON EMER");
    payload[0x14] = 1;
    payload.extend_from_slice(save);
    bytes.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    let crc = crate::save::container::shark_port_checksum(&payload);
    bytes.extend_from_slice(&payload);
    bytes.extend_from_slice(&crc.to_le_bytes());
    bytes
}

fn gsv_fixture(save: &[u8]) -> Vec<u8> {
    assert_eq!(save.len(), 0x20_000);
    let mut bytes = vec![0u8; 0x430];
    bytes[0x0c..0x18].copy_from_slice(b"POKEMON EMER");
    bytes[0x42c..0x430].copy_from_slice(b"xV4\x12");
    bytes.extend_from_slice(save);
    bytes
}

#[test]
fn shark_port_checksum_sign_extends_high_bytes_like_vba() {
    // 0x80 sign-extends to 0xffffff80 before the first shift (crc % 24 == 0).
    assert_eq!(
        crate::save::container::shark_port_checksum(&[0x80]),
        0xffff_ff80
    );
    assert_eq!(
        crate::save::container::shark_port_checksum(&[0x01, 0x02]),
        {
            let crc = 1u32;
            crc.wrapping_add(2u32.wrapping_shl(crc % 0x18))
        }
    );
}

#[test]
fn shark_port_save_is_recognized_and_parsed_with_a_wrapper_warning() {
    let wrapped = shark_port_fixture(&fixture(Family::Emerald, 5, 4));
    let registry = SaveGameRegistry::default();
    let recognition = registry.detect(&input(wrapped.clone(), None));
    assert!(matches!(
        recognition.outcome,
        SaveRecognitionOutcome::Recognized { .. }
    ));
    let document = registry
        .parse(
            &input(wrapped, Some("pokemon-emerald")),
            &game(Family::Emerald, "pokemon-emerald"),
        )
        .unwrap();
    assert_eq!(document.save_size, 0x20_000);
    assert!(
        document
            .warnings
            .iter()
            .any(|warning| warning.contains("SharkPortSave"))
    );
}

#[test]
fn shark_port_edit_round_trips_and_updates_only_the_save_and_checksum() {
    let raw = fixture(Family::Emerald, 5, 4);
    let wrapped = shark_port_fixture(&raw);
    let registry = SaveGameRegistry::default();
    let identity = game(Family::Emerald, "pokemon-emerald");
    let result = registry
        .apply(
            &input(wrapped.clone(), Some("pokemon-emerald")),
            &identity,
            &[SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(777),
            }],
            false,
        )
        .unwrap();
    let output = result.bytes.unwrap();
    assert_eq!(output.len(), wrapped.len());
    // Every byte before the payload (magic, version, strings, game info)
    // survives verbatim.
    let payload_start = wrapped.len() - 4 - 0x20_000 - 0x1c;
    assert_eq!(
        output[..payload_start + 0x1c],
        wrapped[..payload_start + 0x1c]
    );
    assert_ne!(
        output[payload_start + 0x1c..],
        wrapped[payload_start + 0x1c..]
    );
    let stored = u32::from_le_bytes(output[output.len() - 4..].try_into().unwrap());
    let computed =
        crate::save::container::shark_port_checksum(&output[payload_start..output.len() - 4]);
    assert_eq!(stored, computed);
    // The edited wrapper reparses through the same path.
    let document = registry
        .parse(&input(output, Some("pokemon-emerald")), &identity)
        .unwrap();
    assert_eq!(value(&document, "trainer.money"), SaveValue::U32(777));
    assert_eq!(document.integrity.state, SaveIntegrityState::Valid);
}

#[test]
fn shark_port_checksum_mismatch_warns_but_still_parses() {
    let mut wrapped = shark_port_fixture(&fixture(Family::Emerald, 5, 4));
    let end = wrapped.len();
    wrapped[end - 1] ^= 0xff;
    let document = SaveGameRegistry::default()
        .parse(
            &input(wrapped, Some("pokemon-emerald")),
            &game(Family::Emerald, "pokemon-emerald"),
        )
        .unwrap();
    assert!(
        document
            .warnings
            .iter()
            .any(|warning| warning.contains("checksum does not match"))
    );
}

#[test]
fn truncated_shark_port_wrapper_stays_unsupported() {
    let mut wrapped = shark_port_fixture(&fixture(Family::Emerald, 5, 4));
    wrapped.truncate(0x40);
    let recognition = SaveGameRegistry::default().detect(&input(wrapped, None));
    assert!(matches!(
        recognition.outcome,
        SaveRecognitionOutcome::Unsupported { .. }
    ));
}

#[test]
fn gsv_snapshot_is_recognized_and_round_trips_its_header() {
    let raw = fixture(Family::Emerald, 5, 4);
    let wrapped = gsv_fixture(&raw);
    let registry = SaveGameRegistry::default();
    let recognition = registry.detect(&input(wrapped.clone(), None));
    assert!(matches!(
        recognition.outcome,
        SaveRecognitionOutcome::Recognized { .. }
    ));
    let identity = game(Family::Emerald, "pokemon-emerald");
    let result = registry
        .apply(
            &input(wrapped.clone(), Some("pokemon-emerald")),
            &identity,
            &[SaveEdit {
                field: "trainer.money".into(),
                value: SaveValue::U32(4242),
            }],
            false,
        )
        .unwrap();
    let output = result.bytes.unwrap();
    assert_eq!(output[..0x430], wrapped[..0x430]);
    let document = registry
        .parse(&input(output, Some("pokemon-emerald")), &identity)
        .unwrap();
    assert_eq!(value(&document, "trainer.money"), SaveValue::U32(4242));
    assert!(
        document
            .warnings
            .iter()
            .any(|warning| warning.contains("GameShark SP snapshot"))
    );
}

#[test]
fn gen3_inventory_can_fill_clear_and_replace_every_pocket_slot() {
    for family in [Family::Rs, Family::Emerald, Family::Frlg] {
        let identity = family.identity(match family {
            Family::Rs => "pokemon-ruby",
            Family::Emerald => "pokemon-emerald",
            Family::Frlg => "pokemon-firered",
        });
        let source = input(fixture(family, 2, 3), Some(&identity.id));
        let document = SaveGameRegistry::default()
            .parse(&source, &identity)
            .unwrap();
        let item_fields = document
            .fields
            .iter()
            .filter(|field| field.id.ends_with(".item_id"))
            .collect::<Vec<_>>();
        assert_eq!(
            item_fields.len(),
            match family {
                Family::Rs => 216,
                Family::Emerald => 236,
                Family::Frlg => 216,
            }
        );
        let mut edits = Vec::new();
        for field in item_fields {
            let quantity = field.id.replace(".item_id", ".quantity");
            let max = document
                .fields
                .iter()
                .find(|field| field.id == quantity)
                .unwrap()
                .constraints
                .max
                .unwrap();
            edits.push(SaveEdit {
                field: field.id.clone(),
                value: SaveValue::U32(1),
            });
            edits.push(SaveEdit {
                field: quantity,
                value: SaveValue::U32(max as u32),
            });
        }
        edits.push(SaveEdit {
            field: "trainer.id".into(),
            value: SaveValue::U32(65535),
        });
        edits.push(SaveEdit {
            field: "trainer.secret_id".into(),
            value: SaveValue::U32(0),
        });
        edits.push(SaveEdit {
            field: "trainer.play_time_frames".into(),
            value: SaveValue::U32(59),
        });
        let result = SaveGameRegistry::default()
            .apply(&source, &identity, &edits, false)
            .unwrap();
        for edit in &edits {
            assert_eq!(value(&result.document, &edit.field), edit.value);
        }
        let output = result.bytes.unwrap();
        assert_eq!(&output[..SLOT_SIZE], &source.bytes[..SLOT_SIZE]);
        assert_eq!(&output[2 * SLOT_SIZE..], &source.bytes[2 * SLOT_SIZE..]);
        let active = result.document.active_slot;
        let section = result
            .document
            .sections
            .iter()
            .find(|section| section.id == 1)
            .unwrap()
            .physical_offset as usize;
        let pc = if family == Family::Frlg { 0x298 } else { 0x498 };
        assert_eq!(
            &output[section + pc + 2..section + pc + 4],
            &999u16.to_le_bytes()
        );
        assert_eq!(active, 1);
        let filled = input(output, Some(&identity.id));
        let clear = edits
            .iter()
            .filter(|edit| edit.field.starts_with("inventory."))
            .map(|edit| SaveEdit {
                field: edit.field.clone(),
                value: SaveValue::U32(0),
            })
            .collect::<Vec<_>>();
        let cleared = SaveGameRegistry::default()
            .apply(&filled, &identity, &clear, false)
            .unwrap();
        assert!(
            cleared
                .document
                .fields
                .iter()
                .filter(|field| field.id.starts_with("inventory."))
                .all(|field| field.value == SaveValue::U32(0))
        );
        for (field, value) in [
            ("trainer.id", 65536),
            ("trainer.secret_id", 65536),
            ("trainer.play_time_frames", 60),
            ("inventory.items_1.item_id", 65535),
        ] {
            assert!(
                SaveGameRegistry::default()
                    .apply(
                        &source,
                        &identity,
                        &[SaveEdit {
                            field: field.into(),
                            value: SaveValue::U32(value)
                        }],
                        false
                    )
                    .is_err()
            );
        }
    }
}

#[test]
fn gen3_pokedex_keeps_seen_mirrors_and_reports_implicit_changes() {
    for family in [Family::Rs, Family::Emerald, Family::Frlg] {
        let identity = family.identity(match family {
            Family::Rs => "pokemon-ruby",
            Family::Emerald => "pokemon-emerald",
            Family::Frlg => "pokemon-firered",
        });
        let source = input(fixture(family, 2, 3), Some(&identity.id));
        let edits = (1..=386)
            .map(|number| SaveEdit {
                field: format!("pokedex.owned_{number:03}"),
                value: SaveValue::Bool(true),
            })
            .collect::<Vec<_>>();
        let result = SaveGameRegistry::default()
            .apply(&source, &identity, &edits, false)
            .unwrap();
        assert_eq!(result.preview.changes.len(), 772);
        assert_eq!(result.preview.touched_sections, [0, 1, 4]);
        let bytes = result.bytes.unwrap();
        let small = result
            .document
            .sections
            .iter()
            .find(|section| section.id == 0)
            .unwrap()
            .physical_offset as usize;
        let mirrors = match family {
            Family::Rs => [0x938, 0x3a8c],
            Family::Emerald => [0x988, 0x3b24],
            Family::Frlg => [0x5f8, 0x3a18],
        };
        for mirror in mirrors {
            let section_id = (1 + mirror / SECTION_DATA_SIZE) as u8;
            let base = result
                .document
                .sections
                .iter()
                .find(|section| section.id == section_id)
                .unwrap()
                .physical_offset as usize
                + mirror % SECTION_DATA_SIZE;
            assert_eq!(
                &bytes[base..base + 49],
                &bytes[small + 0x5c..small + 0x5c + 49]
            );
            assert_eq!(bytes[base], 255);
            assert_eq!(bytes[base + 48], 3);
        }
        assert_eq!(&bytes[..SLOT_SIZE], &source.bytes[..SLOT_SIZE]);
        let filled = input(bytes.clone(), Some(&identity.id));
        let clear = SaveEdit {
            field: "pokedex.seen_386".into(),
            value: SaveValue::Bool(false),
        };
        let dry = SaveGameRegistry::default()
            .apply(&filled, &identity, &[clear], true)
            .unwrap();
        assert!(dry.bytes.is_none());
        assert_eq!(
            value(&dry.document, "pokedex.owned_386"),
            SaveValue::Bool(false)
        );
        assert_eq!(filled.bytes, bytes);
        assert!(
            SaveGameRegistry::default()
                .apply(
                    &source,
                    &identity,
                    &[
                        SaveEdit {
                            field: "pokedex.owned_001".into(),
                            value: SaveValue::Bool(true)
                        },
                        SaveEdit {
                            field: "pokedex.seen_001".into(),
                            value: SaveValue::Bool(false)
                        },
                    ],
                    false
                )
                .is_err()
        );
    }
}

#[test]
fn gen4_trainer_ids_cover_full_u16_range_and_preserve_backup() {
    let handler = SaveGameRegistry::default();
    for definition in handler
        .definitions()
        .into_iter()
        .filter(|definition| definition.identity.family.starts_with("pokemon-gen4"))
    {
        let identity = definition.identity;
        let source = input(
            super::pokemon_gen4::fixture_for_id(&identity.id),
            Some(&identity.id),
        );
        for boundary in [0, 65535] {
            let edits = [
                SaveEdit {
                    field: "trainer.id".into(),
                    value: SaveValue::U32(boundary),
                },
                SaveEdit {
                    field: "trainer.secret_id".into(),
                    value: SaveValue::U32(boundary),
                },
            ];
            let result = handler.apply(&source, &identity, &edits, false).unwrap();
            assert_eq!(
                value(&result.document, "trainer.id"),
                SaveValue::U32(boundary)
            );
            assert_eq!(
                value(&result.document, "trainer.secret_id"),
                SaveValue::U32(boundary)
            );
            if let Some(bytes) = result.bytes {
                assert_eq!(&bytes[..0x40000], &source.bytes[..0x40000]);
            }
        }
        assert!(
            handler
                .apply(
                    &source,
                    &identity,
                    &[SaveEdit {
                        field: "trainer.id".into(),
                        value: SaveValue::U32(65536)
                    }],
                    false
                )
                .is_err()
        );
    }
}

#[test]
fn super_mario_world_profiles_share_generation_and_all_field_edit_bytes() {
    let registry = SaveGameRegistry::default();
    let schema = registry.generate("super-mario-world-schema").unwrap();
    let mut builtin = registry.generate("super-mario-world").unwrap();
    assert_eq!(schema.bytes, builtin.bytes);
    builtin.bytes[0x700] = 0xa5;
    let schema = SaveDetectionInput {
        bytes: builtin.bytes.clone(),
        selected_game: Some("super-mario-world-schema".into()),
        rom_sha1: None,
    };
    let definitions = registry.definitions();
    let game = |id: &str| {
        definitions
            .iter()
            .find(|entry| entry.identity.id == id)
            .unwrap()
            .identity
            .clone()
    };
    let builtin_game = game("super-mario-world");
    let schema_game = game("super-mario-world-schema");
    let document = registry.parse(&builtin, &builtin_game).unwrap();
    let schema_document = registry.parse(&schema, &schema_game).unwrap();
    assert_eq!(schema_document.fields.len(), 233);
    for field in &document.fields {
        assert_eq!(value(&schema_document, &field.id), field.value);
    }
    let edits = document
        .fields
        .iter()
        .map(|field| SaveEdit {
            field: field.id.clone(),
            value: match field.value {
                SaveValue::U32(_) => SaveValue::U32(field.constraints.max.unwrap() as u32),
                SaveValue::Bool(_) => SaveValue::Bool(true),
                _ => panic!("unexpected Super Mario World field type"),
            },
        })
        .collect::<Vec<_>>();
    let expected = registry
        .apply(&builtin, &builtin_game, &edits, false)
        .unwrap();
    let actual = registry
        .apply(&schema, &schema_game, &edits, false)
        .unwrap();
    assert_eq!(actual.bytes, expected.bytes);
    let bytes = actual.bytes.unwrap();
    assert_eq!(bytes[0x700], 0xa5);
    assert_eq!(&bytes[143..429], &schema.bytes[143..429]);
    assert_eq!(&bytes[572..858], &schema.bytes[572..858]);
    assert!(
        registry
            .apply(&schema, &schema_game, &edits, true)
            .unwrap()
            .bytes
            .is_none()
    );
}

#[test]
fn compiled_and_custom_handlers_have_unique_registry_ids() {
    let definitions = SaveGameRegistry::default().definitions();
    let mut ids = std::collections::HashSet::new();
    for definition in definitions {
        assert!(
            ids.insert(definition.identity.id.clone()),
            "duplicate save handler ID: {}",
            definition.identity.id
        );
    }
    assert!(ids.contains("super-mario-world"));
    assert!(ids.contains("super-mario-world-schema"));
}

#[test]
fn single_money_edit_preserves_all_unrelated_fields_and_bytes() {
    let registry = SaveGameRegistry::default();
    let mut amounts = vec![0, 1, 255, 256, 65_535, 65_536, 999_999];
    let mut seed = 0xcafe_u32;
    for _ in 0..16 {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        amounts.push(seed % 1_000_000);
    }
    for (family, id, money_offset) in [
        (Family::Rs, "pokemon-ruby", 0x490),
        (Family::Emerald, "pokemon-emerald", 0x490),
        (Family::Frlg, "pokemon-firered", 0x290),
    ] {
        for active_slot in [0, 1] {
            let (counter_a, counter_b) = if active_slot == 0 { (9, 8) } else { (8, 9) };
            let input = input(fixture(family, counter_a, counter_b), Some(id));
            let identity = game(family, id);
            let before = registry
                .parse(&input, &identity)
                .expect("original document");
            let money_start = logical_offset(active_slot, money_offset);
            let checksum_start = section_offset(active_slot, 1) + 0xFF6;
            for amount in &amounts {
                let result = registry
                    .apply(
                        &input,
                        &identity,
                        &[SaveEdit {
                            field: "trainer.money".into(),
                            value: SaveValue::U32(*amount),
                        }],
                        false,
                    )
                    .expect("single-field edit");
                let output = result.bytes.expect("edited bytes");
                assert_eq!(output.len(), input.bytes.len());
                for (offset, (original, edited)) in input.bytes.iter().zip(&output).enumerate() {
                    if !(money_start..money_start + 4).contains(&offset)
                        && !(checksum_start..checksum_start + 2).contains(&offset)
                    {
                        assert_eq!(
                            original, edited,
                            "{id}, slot={active_slot}, amount={amount}, offset={offset:#x}"
                        );
                    }
                }
                for field in &before.fields {
                    let expected = if field.id == "trainer.money" {
                        SaveValue::U32(*amount)
                    } else {
                        field.value.clone()
                    };
                    assert_eq!(value(&result.document, &field.id), expected);
                }
                assert_eq!(result.document.integrity, before.integrity);
            }
        }
    }
}

#[test]
fn per_file_profiles_report_their_game_and_file_number() {
    let definitions = SaveGameRegistry::default().definitions();
    let file_of = |id: &str| {
        definitions
            .iter()
            .find(|definition| definition.identity.id == id)
            .unwrap_or_else(|| panic!("{id} is not in the catalog"))
            .file
            .as_ref()
            .map(|file| (file.game.as_str(), file.number))
    };
    assert_eq!(
        file_of("super-mario-world-schema"),
        Some(("Super Mario World", 1))
    );
    assert_eq!(
        file_of("super-mario-world-file-3-schema"),
        Some(("Super Mario World", 3))
    );
    assert_eq!(
        file_of("paper-mario-canonical-flashram-file-4"),
        Some(("Paper Mario (FlashRAM)", 4))
    );
    assert_eq!(
        file_of("golden-sun-the-lost-age-file-2"),
        Some(("Golden Sun: The Lost Age", 2))
    );
    assert_eq!(file_of("super-mario-world"), None);
    assert_eq!(file_of("pokemon-gold"), None);
}

#[test]
fn every_file_named_profile_reports_the_matching_file_number() {
    for definition in SaveGameRegistry::default().definitions() {
        let name = definition.identity.name.as_str();
        let named_number = name
            .strip_suffix(')')
            .unwrap_or(name)
            .rsplit_once("File ")
            .and_then(|(_, digits)| digits.parse::<u8>().ok());
        assert_eq!(
            definition.file.as_ref().map(|file| file.number),
            named_number,
            "{name} reports a different file than its name"
        );
    }
}

#[test]
fn every_playstation_profile_reports_its_game_and_region_block_label() {
    for definition in SaveGameRegistry::default().definitions() {
        if definition.platform != "playstation" {
            continue;
        }
        let name = definition.identity.name.as_str();
        let variant = definition
            .variant
            .as_ref()
            .unwrap_or_else(|| panic!("{name} has no variant"));
        assert_eq!(
            name,
            format!("{} ({})", variant.game, variant.label),
            "variant of {name} does not rebuild its name"
        );
    }
}

#[test]
fn a_vmu_card_with_two_games_offers_each_one() {
    use super::vmu_fixtures::{card, marvel, sonic};
    let registry = SaveGameRegistry::default();
    let input = SaveDetectionInput {
        bytes: card(&[(b"SONICADV_INT", sonic()), (b"MVLVSCP2_SYS", marvel())]),
        selected_game: None,
        rom_sha1: None,
    };

    let recognition = registry.detect(&input);
    assert!(matches!(
        recognition.outcome,
        SaveRecognitionOutcome::Ambiguous { .. }
    ));
    let expected = [
        (
            "marvel-vs-capcom-2-new-age-of-heroes",
            2560,
            card(&[(b"MVLVSCP2_SYS", marvel())]),
        ),
        ("sonic-adventure", 5120, card(&[(b"SONICADV_INT", sonic())])),
    ];
    assert_eq!(recognition.candidates.len(), expected.len());
    for (candidate, (game, size, alone)) in recognition.candidates.iter().zip(expected) {
        assert_eq!(candidate.identity.id, game);
        let alone = registry.detect(&SaveDetectionInput {
            bytes: alone,
            ..input.clone()
        });
        assert_eq!(alone.candidates, std::slice::from_ref(candidate), "{game}");
        let document = registry.parse(&input, &candidate.identity).expect(game);
        assert_eq!(document.save_size, size, "{game}");
    }
}
