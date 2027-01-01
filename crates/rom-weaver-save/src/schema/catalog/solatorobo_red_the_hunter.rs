use super::*;

/// The first save preview with its checksum. Deleting a save in the game clears it, but the game data
/// stays and still passes its own checksums.
const PREVIEW_START: usize = 0x14;
const CLEARED_PREVIEW: [u8; 4] = [0; 4];

/// Rejects an empty or deleted save, as the upstream editor does. An edit would write part of the preview back.
fn holds_a_save() -> rules::Check {
    rules::Check::new(
        "solatorobo_no_save",
        "this Solatorobo save is empty or was deleted in the game",
        |bytes| !bytes[PREVIEW_START..].starts_with(&CLEARED_PREVIEW),
    )
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([]);

    let games = vec![game_solatorobo_red_the_hunter_desmume()];

    build(games, codecs, true)
}

fn game_solatorobo_red_the_hunter_desmume() -> GameDefinition {
    let fields = vec![
        catalog_field(
            "general.play_time_seconds",
            "Play time (seconds)",
            92,
            Storage::U32Le,
        )
        .description("Total play time in seconds; updates both save previews".into())
        .copies(vec![76, 28]),
        catalog_field("general.level", "Level", 114, Storage::U8)
            .description("Current level; updates both save previews".into())
            .copies(vec![84, 36]),
        catalog_field("general.experience", "Experience", 116, Storage::U32Le),
        catalog_field("general.rings", "Rings", 120, Storage::U32Le)
            .description("Current rings; updates both save previews".into())
            .copies(vec![80, 32]),
        catalog_field("general.p_crystals", "P Crystals", 124, Storage::U16Le),
        catalog_field("general.hunter_rank", "Hunter rank", 1598, Storage::U16Le),
        catalog_field("general.quest_points", "Quest points", 1600, Storage::U16Le),
        catalog_field(
            "general.new_game_plus_bit_0",
            "New Game Plus raw bit 0",
            1395,
            Storage::Bit,
        )
        .bit(4),
        catalog_field(
            "general.new_game_plus_bit_1",
            "New Game Plus raw bit 1",
            1395,
            Storage::Bit,
        )
        .bit(5),
        catalog_field("position.red.x", "Red position X", 404, Storage::I32Le),
        catalog_field("position.red.y", "Red position Y", 408, Storage::I32Le),
        catalog_field("position.red.z", "Red position Z", 412, Storage::I32Le),
        catalog_field(
            "position.red.orientation",
            "Red orientation",
            416,
            Storage::I16Le,
        ),
        catalog_field("position.dahak.x", "Dahak position X", 420, Storage::I32Le),
        catalog_field("position.dahak.y", "Dahak position Y", 424, Storage::I32Le),
        catalog_field("position.dahak.z", "Dahak position Z", 428, Storage::I32Le),
    ];
    GameDefinition {
        fields,
        description: concat!(
            "Edits the normalized 8 KiB Nintendo DS save payload. The ",
            "container layer preserves a DeSmuME .dsv footer."
        )
        .into(),
        signatures: vec![SignatureDefinition {
            offset: 0,
            bytes: vec![67, 79, 68, 65, 83, 65, 86, 69, 95, 48, 48, 48, 48, 48, 98],
        }],
        checksums: vec![
            ChecksumDefinition {
                start: Some(21),
                length: Some(19),
                ..ChecksumDefinition::new(ChecksumAlgorithm::Xor8, 20)
            },
            ChecksumDefinition {
                start: Some(88),
                length: Some(1608),
                ..ChecksumDefinition::new(ChecksumAlgorithm::Xor8, 65)
            },
            ChecksumDefinition {
                start: Some(69),
                length: Some(19),
                ..ChecksumDefinition::new(ChecksumAlgorithm::Xor8, 68)
            },
        ],
        runtime: runtime::Runtime {
            checks: vec![holds_a_save()],
            ..Default::default()
        },
        ..GameDefinition::new(
            "solatorobo-red-the-hunter-desmume".into(),
            "Solatorobo: Red the Hunter (DeSmuME raw save)".into(),
            "nintendo-ds".into(),
            8192,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PREVIEW_CHECKED: std::ops::Range<usize> = 0x15..0x28;

    fn xor(bytes: &[u8]) -> u8 {
        bytes.iter().fold(0, |sum, byte| sum ^ byte)
    }

    /// A save with 55 rings in the game data and in both previews.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        bytes[..15].copy_from_slice(b"CODASAVE_00000b");
        for rings in [0x20, 0x50, 0x78] {
            bytes[rings] = 55;
        }
        bytes[PREVIEW_START] = xor(&bytes[PREVIEW_CHECKED]);
        bytes[0x44] = xor(&bytes[0x45..0x58]);
        bytes[0x41] = xor(&bytes[0x58..0x6a0]);
        bytes
    }

    fn open(bytes: Vec<u8>) -> Result<SaveDocument> {
        let handler = schemas().remove(0);
        let identity = handler.definitions().remove(0).identity;
        let input = SaveDetectionInput {
            bytes,
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        handler.parse(&input, &identity)
    }

    #[test]
    fn a_deleted_save_is_rejected() {
        let document = open(save()).unwrap();
        let rings = document
            .fields
            .iter()
            .find(|field| field.id == "general.rings");
        assert_eq!(rings.unwrap().value, SaveValue::U32(55));

        let mut deleted = save();
        deleted[PREVIEW_START..PREVIEW_CHECKED.end].fill(0);
        assert!(matches!(
            open(deleted),
            Err(rom_weaver_core::RomWeaverError::ValidationCode(error))
                if error.code() == "solatorobo_no_save"
        ));
    }
}
