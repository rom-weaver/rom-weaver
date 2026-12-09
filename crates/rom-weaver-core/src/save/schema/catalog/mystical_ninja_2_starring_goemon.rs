use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use tracing::{debug, trace};

// The Japanese cartridge-SRAM layout, linked costume and character writes, and CRC MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/mystical-ninja-2-starring-goemon/saveEditor
// The USA and Europe versions keep the same records in a Controller Pak note: the options record at the start and the slots at 0x100 with a 0x200 stride.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/mystical-ninja-2-starring-goemon/saveEditor
const OPTIONS_SIZE: usize = 0x10;
const SLOT_START: usize = 0x10;
const SLOT_SIZE: usize = 0x130;
const SLOTS: usize = 3;
const PLAYERS: usize = 4;
const PLAYER_START: usize = 0x7a;
const PLAYER_SIZE: usize = 0xa;
const PAK_SLOT_START: usize = 0x100;
const PAK_SLOT_STRIDE: usize = 0x200;
/// The last slot ends at 0x630; a note is a whole number of 0x100-byte pages.
const PAK_NOTE_SIZE: usize = PAK_SLOT_START + 2 * PAK_SLOT_STRIDE + SLOT_SIZE + 0xd0;
const PAK_PADDED_NOTE_SIZE: usize = 0x800;
const PAK_SAVE_FORMAT: &str = "n64_controller_pak_32k";

/// CRC-32/BZIP2 (polynomial `0x04c11db7`, init and xorout `0xffffffff`, no reflection) over one
/// record. The game ignores the record's first eight bytes when computing it; the checksum itself
/// is stored in bytes 4..8.
pub(super) fn checksum(record: &[u8]) -> u32 {
    let crc = record
        .iter()
        .enumerate()
        .fold(0xffff_ffffu32, |mut crc, (index, byte)| {
            crc ^= u32::from(if index < 8 { 0 } else { *byte }) << 24;
            for _ in 0..8 {
                crc = if crc & 0x8000_0000 != 0 {
                    (crc << 1) ^ 0x04c1_1db7
                } else {
                    crc << 1
                };
            }
            crc
        });
    trace!(
        length = record.len(),
        crc = !crc,
        "computed Mystical Ninja record CRC"
    );
    !crc
}

/// Where a profile keeps its records and how a Controller Pak note is found.
struct Variant {
    id: &'static str,
    name: &'static str,
    slot_start: usize,
    slot_stride: usize,
    size: usize,
    padded_size: Option<usize>,
    serial: Option<&'static str>,
    save_format: &'static str,
    languages: &'static [(&'static str, i64)],
}

const JAPAN_SRAM: Variant = Variant {
    id: "canonical-sram-japan",
    name: "SRAM, Japan",
    slot_start: SLOT_START,
    slot_stride: SLOT_SIZE,
    size: 32768,
    padded_size: None,
    serial: None,
    save_format: "n64_sram_32k",
    languages: &[],
};

const PAK_USA: Variant = Variant {
    id: "controller-pak-usa",
    name: "Controller Pak note, USA",
    slot_start: PAK_SLOT_START,
    slot_stride: PAK_SLOT_STRIDE,
    size: PAK_NOTE_SIZE,
    padded_size: Some(PAK_PADDED_NOTE_SIZE),
    serial: Some("NGME"),
    save_format: PAK_SAVE_FORMAT,
    languages: &[],
};

/// Europe is the only region whose options record exposes a language.
const PAK_EUROPE: Variant = Variant {
    id: "controller-pak-europe",
    name: "Controller Pak note, Europe",
    serial: Some("NGMP"),
    languages: &[("English", 0), ("French", 1), ("German", 2)],
    ..PAK_USA
};

impl Variant {
    /// Slot `None` is the options record; `Some(index)` is one of the three save slots.
    fn record(&self, slot: Option<usize>) -> (usize, usize) {
        slot.map_or((0, OPTIONS_SIZE), |index| {
            (self.slot_start + index * self.slot_stride, SLOT_SIZE)
        })
    }
}

fn bit_field(id: &str, label: &str, offset: usize, bit: u8) -> FieldDefinition {
    catalog_field(id, label, offset, Storage::Bit).bit(bit)
}

fn copy_bit(
    offset: usize,
    mask: u32,
    value: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset,
            storage: Storage::U8,
            mask: Some(mask),
        },
        value: ReadValue::new(move |bytes| Ok(i64::from(value(bytes)))),
    }
}

fn slot_fields(base: usize) -> Vec<FieldDefinition> {
    let characters = base + 9;
    let mut fields = vec![
        catalog_field("location", "Location", base + 8, Storage::U8).choices(choices(&[
            ("Lost'n Town", 1),
            ("Otohime Town", 2),
            ("Spook Village", 3),
            ("Tree Stump Village", 4),
            ("Floating World Town", 5),
            ("Creep Village", 6),
            ("Home of Wiseman", 7),
            ("Kappa Road", 8),
            ("Kokeshi Road", 9),
            ("Kaiware Road", 10),
            ("Cloud Fortress", 11),
        ])),
        // The count at +9 drives the character roster; Sasuke and Yae each also keep an unlock bit.
        catalog_field(
            "unlocked_characters",
            "Unlocked characters",
            characters,
            Storage::U8,
        )
        .choices(choices(&[
            ("Goemon and Ebisumaru", 2),
            ("Goemon, Ebisumaru and Sasuke", 3),
            ("Goemon, Ebisumaru, Sasuke and Yae", 4),
        ]))
        .behavior(field::FieldBehavior {
            on_edit: vec![
                copy_bit(base + 0x10f, 0x80, move |bytes| bytes[characters] >= 3),
                copy_bit(base + 0x112, 0x80, move |bytes| bytes[characters] == 4),
            ],
            ..Default::default()
        }),
        bit_field("chain_pipe", "Chain Pipe unlocked", base + 0x22, 2),
        bit_field(
            "underwater_device",
            "Underwater Device unlocked",
            base + 0x23,
            3,
        ),
        bit_field(
            "costumes_purchasable",
            "Alternative costumes can be bought",
            base + 0x30,
            5,
        ),
    ];
    let costumes = [
        ("goemon_impact", "Goemon: Impact", 0x11c),
        ("goemon_satchel", "Goemon: Satchel", 0x11d),
        ("goemon_turban", "Goemon: Turban", 0x11e),
        ("ebisumaru_sumo_belt", "Ebisumaru: Sumo belt", 0x120),
        ("ebisumaru_tights", "Ebisumaru: Tights", 0x121),
        ("ebisumaru_raccoon", "Ebisumaru: Raccoon", 0x122),
        ("sasuke_bloomers", "Sasuke: Bloomers", 0x124),
        ("sasuke_maid_outfit", "Sasuke: Maid outfit", 0x125),
        ("sasuke_fur_coat", "Sasuke: Fur coat", 0x126),
        ("yae_kirameki_uniform", "Yae: Kirameki Uniform", 0x128),
        ("yae_rabbit_fur", "Yae: Rabbit fur", 0x129),
        ("yae_swimsuit", "Yae: Swimsuit", 0x12a),
    ];
    for (index, (id, label, offset)) in costumes.into_iter().enumerate() {
        let source = base + offset;
        // Owning a costume also sets its "bought" bit.
        fields.push(
            bit_field(&format!("costume.{id}"), label, source, 0).behavior(field::FieldBehavior {
                on_edit: vec![copy_bit(
                    base + 0x31 + index / 8,
                    1 << (index % 8),
                    move |bytes| bytes[source] & 1 != 0,
                )],
                ..Default::default()
            }),
        );
    }
    for player in 0..PLAYERS {
        let start = base + PLAYER_START + player * PLAYER_SIZE;
        let prefix = format!("player_{}", player + 1);
        let name = format!("Player {}", player + 1);
        fields.extend([
            // Game Tools Collection shows lives as the stored byte minus one (2 to 99).
            catalog_field(
                &format!("{prefix}.lives"),
                &format!("{name} lives (stored value)"),
                start + 1,
                Storage::U8,
            )
            .min(3)
            .max(100),
            catalog_field(
                &format!("{prefix}.armor"),
                &format!("{name} armor"),
                start + 3,
                Storage::U8,
            )
            .max(3),
            catalog_field(
                &format!("{prefix}.coins"),
                &format!("{name} coins"),
                start + 4,
                Storage::U16Be,
            )
            .max(999),
            catalog_field(
                &format!("{prefix}.weapon_level"),
                &format!("{name} weapon level"),
                start + 7,
                Storage::U8,
            )
            .max(2),
            catalog_field(
                &format!("{prefix}.item"),
                &format!("{name} item"),
                start + 8,
                Storage::U8,
            )
            .choices(choices(&[
                ("None", 0),
                ("Rice balls", 1),
                ("Plum rice balls", 2),
                ("Fish rice balls", 3),
            ])),
        ]);
    }
    fields
}

fn variant_games(variant: Variant) -> impl Iterator<Item = GameDefinition> {
    std::iter::once(None).chain((0..SLOTS).map(Some)).map(move |slot| {
        let (start, length) = variant.record(slot);
        let valid = move |bytes: &[u8]| {
            checksum(&bytes[start..start + length])
                == u32::from_be_bytes(bytes[start + 4..start + 8].try_into().unwrap())
        };
        let mut checks = Vec::new();
        // A slot is empty only when its record is all zeros or its CRC is valid and the occupied
        // marker is clear. A non-zero record that fails the CRC (damaged, or in a byte order this
        // module does not support, where the marker byte lands elsewhere) is never called empty.
        if slot.is_some() {
            checks.push(Check {
                when: None,
                assert: Condition::new(move |bytes| {
                    let record = &bytes[start..start + length];
                    let empty = record.iter().all(|byte| *byte == 0) || (valid(bytes) && record[8] == 0);
                    Ok(!empty)
                }),
                code: "save_slot_empty".into(),
                message: "The selected Mystical Ninja 2 slot is empty.".into(),
                section_id: None,
                warning: None,
            });
        }
        checks.push(Check {
            when: None,
            assert: Condition::new(move |bytes| Ok(valid(bytes))),
            code: "save_checksum_mismatch".into(),
            message: "The Mystical Ninja 2 record checksum is invalid.".into(),
            section_id: None,
            warning: None,
        });
        let (fields, id, name, description) = match slot {
            None => (
                options_fields(&variant),
                format!("mystical-ninja-2-starring-goemon-{}-options", variant.id),
                format!("Mystical Ninja 2 Starring Goemon ({}, Options)", variant.name),
                "Edits the sound setting, and the language where the region has a choice, in the options record and repairs its CRC. Slots and the other options bytes are preserved. Byte-swapped images are unsupported. Requires a game-made template.",
            ),
            Some(index) => (
                slot_fields(start),
                format!("mystical-ninja-2-starring-goemon-{}-slot-{}", variant.id, index + 1),
                format!("Mystical Ninja 2 Starring Goemon ({}, Slot {})", variant.name, index + 1),
                "Edits the location, character roster, powers, costumes and per-player stats of one occupied slot and repairs the slot CRC. Linked unlock bits are written together. Stage, entry pass and flag data are unsupported, as are byte-swapped images. Requires a game-made template.",
            ),
        };
        GameDefinition {
            fields,
            description: description.into(),
            runtime: runtime::Runtime {
                recognition: Some(runtime::Recognition {
                    checks: checks.clone(),
                    reasons: vec![SaveRecognitionReason::ChecksumValid],
                    confidence: SaveRecognitionConfidence::High,
                    incomplete_confidence: None,
                    selected_reason: true,
                    empty_top_level_reasons: false,
                }),
                checks,
                after_edit: vec![Store {
                    when: None,
                    destination: Scalar { offset: start + 4, storage: Storage::U32Be, mask: None },
                    value: ReadValue::new(move |bytes| Ok(i64::from(checksum(&bytes[start..start + length])))),
                }],
                controller_pak: variant.serial.map(str::to_owned),
                save_format: Some(variant.save_format.into()),
                ..Default::default()
            },
            padded_sizes: variant.padded_size.into_iter().collect(),
            ..GameDefinition::new(id, name, "nintendo-64".into(), variant.size)
        }
    })
}

fn options_fields(variant: &Variant) -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("sound", "Sound", 9, Storage::U8)
            .choices(choices(&[("Stereo", 0), ("Monaural", 1)])),
    ];
    if !variant.languages.is_empty() {
        fields.push(
            catalog_field("language", "Language", 8, Storage::U8)
                .choices(choices(variant.languages)),
        );
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // The record CRC identifies the game, so an image is recognized unselected.
    build(variant_games(JAPAN_SRAM).collect(), BTreeMap::new(), false)
}

/// The USA and Europe Controller Pak notes.
pub(in crate::save) fn controller_pak_schemas() -> Vec<SchemaSaveHandler> {
    debug!("building Mystical Ninja 2 Controller Pak schemas");
    build(
        [PAK_EUROPE, PAK_USA]
            .into_iter()
            .flat_map(variant_games)
            .collect(),
        BTreeMap::new(),
        // The note serial and record CRC identify the game, so a pak is recognized unselected.
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Table-driven CRC-32/BZIP2, written independently of the production bit loop.
    fn crc_bzip2(data: &[u8]) -> u32 {
        let table: Vec<u32> = (0..256u32)
            .map(|byte| {
                (0..8).fold(byte << 24, |value, _| {
                    (value << 1) ^ if value >> 31 != 0 { 0x04c1_1db7 } else { 0 }
                })
            })
            .collect();
        !data.iter().fold(0xffff_ffffu32, |crc, byte| {
            (crc << 8) ^ table[usize::from((crc >> 24) as u8 ^ byte)]
        })
    }

    fn expected_crc(record: &[u8]) -> u32 {
        let mut zeroed = record.to_vec();
        zeroed[..8].fill(0);
        crc_bzip2(&zeroed)
    }

    fn repair(bytes: &mut [u8], start: usize, length: usize) {
        let crc = expected_crc(&bytes[start..start + length]);
        bytes[start + 4..start + 8].copy_from_slice(&crc.to_be_bytes());
    }

    fn fixture() -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..32768).map(|index| (index * 7 + 3) as u8).collect();
        for slot in 0..SLOTS {
            let start = SLOT_START + slot * SLOT_SIZE;
            bytes[start + 8] = 1 + slot as u8;
            bytes[start + 9] = 2;
            bytes[start + 0x10f] &= 0x7f;
            bytes[start + 0x112] &= 0x7f;
            repair(&mut bytes, start, SLOT_SIZE);
        }
        repair(&mut bytes, 0, OPTIONS_SIZE);
        bytes
    }

    fn input(
        handler: &SchemaSaveHandler,
        bytes: Vec<u8>,
    ) -> (SaveDetectionInput, SaveGameIdentity) {
        let identity = handler.definitions().remove(0).identity;
        let input = SaveDetectionInput {
            bytes,
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        (input, identity)
    }

    fn edit(field: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value,
        }
    }

    fn apply(handler: &SchemaSaveHandler, bytes: &[u8], edits: &[SaveEdit]) -> Result<Vec<u8>> {
        let (input, identity) = input(handler, bytes.to_vec());
        Ok(handler
            .apply(&input, &identity, edits, false)?
            .bytes
            .unwrap_or_else(|| bytes.to_vec()))
    }

    fn value(handler: &SchemaSaveHandler, bytes: &[u8], field: &str) -> SaveValue {
        let (input, identity) = input(handler, bytes.to_vec());
        let document = handler.parse(&input, &identity).unwrap();
        document
            .fields
            .into_iter()
            .find(|candidate| candidate.id == field)
            .unwrap()
            .value
    }

    #[test]
    fn crc_matches_the_standard_check_value() {
        assert_eq!(crc_bzip2(b"123456789"), 0xfc89_1918);
        let mut record = [0u8; 9];
        record.copy_from_slice(b"123456789");
        // Production zeroes the first eight bytes, so only the last byte contributes.
        assert_eq!(
            checksum(&record),
            crc_bzip2(&[0, 0, 0, 0, 0, 0, 0, 0, b'9'])
        );
        assert_eq!(checksum(&[0xff; 0x130]), expected_crc(&[0xff; 0x130]));
    }

    #[test]
    fn profiles_cover_the_options_record_and_three_slots() {
        let ids: Vec<_> = schemas()
            .iter()
            .map(|handler| handler.definitions().remove(0).identity.id)
            .collect();
        assert_eq!(
            ids,
            [
                "mystical-ninja-2-starring-goemon-canonical-sram-japan-options",
                "mystical-ninja-2-starring-goemon-canonical-sram-japan-slot-1",
                "mystical-ninja-2-starring-goemon-canonical-sram-japan-slot-2",
                "mystical-ninja-2-starring-goemon-canonical-sram-japan-slot-3",
            ]
        );
    }

    #[test]
    fn slot_edits_write_linked_bits_and_repair_only_that_slot_crc() {
        for (index, handler) in schemas().into_iter().skip(1).enumerate() {
            let base = SLOT_START + index * SLOT_SIZE;
            let original = fixture();
            let edits = [
                edit("location", SaveValue::Enum("Kappa Road".into())),
                edit(
                    "unlocked_characters",
                    SaveValue::Enum("Goemon, Ebisumaru, Sasuke and Yae".into()),
                ),
                edit("chain_pipe", SaveValue::Bool(true)),
                edit("underwater_device", SaveValue::Bool(true)),
                edit("costumes_purchasable", SaveValue::Bool(true)),
                edit("costume.goemon_impact", SaveValue::Bool(true)),
                edit("costume.sasuke_fur_coat", SaveValue::Bool(true)),
                edit("costume.yae_swimsuit", SaveValue::Bool(true)),
                edit("player_1.lives", SaveValue::U32(100)),
                edit("player_2.armor", SaveValue::U32(3)),
                edit("player_3.coins", SaveValue::U32(999)),
                edit("player_4.weapon_level", SaveValue::U32(2)),
                edit("player_4.item", SaveValue::Enum("Fish rice balls".into())),
            ];
            let output = apply(&handler, &original, &edits).unwrap();
            let mut expected = original.clone();
            expected[base + 8] = 8;
            expected[base + 9] = 4;
            expected[base + 0x10f] |= 0x80;
            expected[base + 0x112] |= 0x80;
            expected[base + 0x22] |= 1 << 2;
            expected[base + 0x23] |= 1 << 3;
            expected[base + 0x30] |= 1 << 5;
            expected[base + 0x11c] |= 1;
            expected[base + 0x126] |= 1;
            expected[base + 0x12a] |= 1;
            expected[base + 0x31] |= 1 << 0;
            expected[base + 0x32] |= 1 << 0;
            expected[base + 0x32] |= 1 << 3;
            expected[base + 0x7a + 1] = 100;
            expected[base + 0x7a + 0xa + 3] = 3;
            expected[base + 0x7a + 2 * 0xa + 4..base + 0x7a + 2 * 0xa + 6]
                .copy_from_slice(&999u16.to_be_bytes());
            expected[base + 0x7a + 3 * 0xa + 7] = 2;
            expected[base + 0x7a + 3 * 0xa + 8] = 3;
            repair(&mut expected, base, SLOT_SIZE);
            assert_eq!(output, expected);
            assert_eq!(
                output[base + 4..base + 8],
                crc_bzip2(&{
                    let mut record = output[base..base + SLOT_SIZE].to_vec();
                    record[..8].fill(0);
                    record
                })
                .to_be_bytes()
            );
            assert_eq!(
                value(&handler, &output, "location"),
                SaveValue::Enum("Kappa Road".into())
            );
            assert_eq!(
                value(&handler, &output, "player_3.coins"),
                SaveValue::U32(999)
            );
            assert_eq!(
                value(&handler, &output, "costume.yae_swimsuit"),
                SaveValue::Bool(true)
            );
            for other in (0..SLOTS).filter(|other| *other != index) {
                let start = SLOT_START + other * SLOT_SIZE;
                assert_eq!(
                    output[start..start + SLOT_SIZE],
                    original[start..start + SLOT_SIZE]
                );
            }
            assert_eq!(output[..SLOT_START], original[..SLOT_START]);
        }
    }

    #[test]
    fn reverting_unlocks_clears_the_linked_bits() {
        let handler = schemas().remove(1);
        let mut start = fixture();
        start[SLOT_START + 9] = 4;
        start[SLOT_START + 0x10f] |= 0x80;
        start[SLOT_START + 0x112] |= 0x80;
        start[SLOT_START + 0x11d] |= 1;
        start[SLOT_START + 0x31] |= 0b10;
        start[SLOT_START + 0x32] |= 1;
        repair(&mut start, SLOT_START, SLOT_SIZE);
        let output = apply(
            &handler,
            &start,
            &[
                edit(
                    "unlocked_characters",
                    SaveValue::Enum("Goemon and Ebisumaru".into()),
                ),
                edit("costume.goemon_satchel", SaveValue::Bool(false)),
            ],
        )
        .unwrap();
        let mut expected = start.clone();
        expected[SLOT_START + 9] = 2;
        expected[SLOT_START + 0x10f] &= 0x7f;
        expected[SLOT_START + 0x112] &= 0x7f;
        expected[SLOT_START + 0x11d] &= !1;
        expected[SLOT_START + 0x31] &= !0b10;
        repair(&mut expected, SLOT_START, SLOT_SIZE);
        assert_eq!(output, expected);
        // Sasuke alone keeps his bit and leaves Yae's clear.
        let output = apply(
            &handler,
            &start,
            &[edit(
                "unlocked_characters",
                SaveValue::Enum("Goemon, Ebisumaru and Sasuke".into()),
            )],
        )
        .unwrap();
        assert_ne!(output[SLOT_START + 0x10f] & 0x80, 0);
        assert_eq!(output[SLOT_START + 0x112] & 0x80, 0);
    }

    #[test]
    fn options_edit_repairs_the_options_crc() {
        let handler = schemas().remove(0);
        let original = fixture();
        let output = apply(
            &handler,
            &original,
            &[edit("sound", SaveValue::Enum("Monaural".into()))],
        )
        .unwrap();
        let mut expected = original.clone();
        expected[9] = 1;
        repair(&mut expected, 0, OPTIONS_SIZE);
        assert_eq!(output, expected);
        assert_ne!(output[4..8], original[4..8]);
        assert_eq!(
            value(&handler, &output, "sound"),
            SaveValue::Enum("Monaural".into())
        );
    }

    fn error_code(result: Result<Vec<u8>>) -> String {
        let Err(RomWeaverError::ValidationCode(error)) = result else {
            panic!("expected a validation code error");
        };
        error.code().to_owned()
    }

    #[test]
    fn word_swapped_slot_is_present_not_empty() {
        let handlers = schemas();
        let mut original = fixture();
        // Put the occupied marker where a word-swapped image maps it to a zero byte.
        original[SLOT_START + 8] = 5;
        original[SLOT_START + 11] = 0;
        repair(&mut original, SLOT_START, SLOT_SIZE);
        let mut swapped = original.clone();
        for word in swapped.chunks_exact_mut(4) {
            word.reverse();
        }
        // The swapped marker byte reads as zero, but the record is not empty.
        assert_eq!(swapped[SLOT_START + 8], 0);
        assert!(
            swapped[SLOT_START..SLOT_START + SLOT_SIZE]
                .iter()
                .any(|byte| *byte != 0)
        );
        assert_eq!(
            error_code(apply(&handlers[1], &swapped, &[])),
            "save_checksum_mismatch"
        );
        assert!(apply(&handlers[1], &original, &[]).is_ok());
    }

    #[test]
    fn damaged_empty_and_out_of_range_inputs_are_rejected() {
        let handlers = schemas();
        let original = fixture();
        for (profile, start, length) in [
            (0, 0, OPTIONS_SIZE),
            (1, SLOT_START, SLOT_SIZE),
            (3, SLOT_START + 2 * SLOT_SIZE, SLOT_SIZE),
        ] {
            let handler = &handlers[profile];
            let (input, identity) = input(handler, original.clone());
            assert!(
                handler
                    .apply(&input, &identity, &[], false)
                    .unwrap()
                    .bytes
                    .is_none()
            );
            for index in [start + 8, start + length - 1] {
                let mut damaged = original.clone();
                damaged[index] ^= 1;
                assert!(
                    apply(handler, &damaged, &[]).is_err(),
                    "profile {profile} byte {index}"
                );
            }
            // The first four bytes of a record are outside the stored CRC.
            let mut ignored = original.clone();
            ignored[start] ^= 0xff;
            assert!(apply(handler, &ignored, &[]).is_ok());
            assert!(apply(handler, &[0; 32768], &[]).is_err());
            assert!(apply(handler, &original[..32767], &[]).is_err());
        }
        let mut empty = original.clone();
        empty[SLOT_START + 8] = 0;
        repair(&mut empty, SLOT_START, SLOT_SIZE);
        assert!(apply(&handlers[1], &empty, &[]).is_err());
        // A non-zero record with a stale CRC is damaged, not empty.
        let mut stale = original.clone();
        stale[SLOT_START + 8] = 0;
        assert_ne!(
            u32::from_be_bytes(stale[SLOT_START + 4..SLOT_START + 8].try_into().unwrap()),
            expected_crc(&stale[SLOT_START..SLOT_START + SLOT_SIZE])
        );
        assert_eq!(
            error_code(apply(&handlers[1], &stale, &[])),
            "save_checksum_mismatch"
        );
        // A valid CRC with a clear marker, and an all-zero record, are both empty.
        assert_eq!(
            error_code(apply(&handlers[1], &empty, &[])),
            "save_slot_empty"
        );
        let mut zeroed = original.clone();
        zeroed[SLOT_START..SLOT_START + SLOT_SIZE].fill(0);
        assert_eq!(
            error_code(apply(&handlers[1], &zeroed, &[])),
            "save_slot_empty"
        );
        // A damaged neighbouring slot does not block an edit of a healthy one.
        let mut neighbour = original.clone();
        neighbour[SLOT_START + SLOT_SIZE + 20] ^= 1;
        assert!(
            apply(
                &handlers[1],
                &neighbour,
                &[edit("chain_pipe", SaveValue::Bool(true))]
            )
            .is_ok()
        );
        for (field, bad) in [
            ("player_1.coins", 1000),
            ("player_1.lives", 2),
            ("player_1.lives", 101),
            ("player_1.armor", 4),
            ("player_1.weapon_level", 3),
        ] {
            assert!(
                apply(&handlers[1], &original, &[edit(field, SaveValue::U32(bad))]).is_err(),
                "{field} {bad}"
            );
        }
        assert!(
            apply(
                &handlers[1],
                &original,
                &[edit(
                    "unlocked_characters",
                    SaveValue::Enum("Nobody".into())
                )]
            )
            .is_err()
        );
    }

    // Controller Pak profiles.

    const PAK_SERIALS: [(&str, &str); 2] = [("europe", "NGMP"), ("usa", "NGME")];
    const PAK_CHAIN: [usize; 7] = [20, 7, 9, 30, 31, 12, 13];

    fn pak_handlers(region: &str) -> Vec<SchemaSaveHandler> {
        controller_pak_schemas()
            .into_iter()
            .filter(|handler| {
                handler.definitions()[0]
                    .identity
                    .id
                    .contains(&format!("controller-pak-{region}-"))
            })
            .collect()
    }

    fn note_fixture() -> Vec<u8> {
        let mut note: Vec<u8> = (0..PAK_NOTE_SIZE)
            .map(|index| (index * 5 + 1) as u8)
            .collect();
        for slot in 0..SLOTS {
            let start = PAK_SLOT_START + slot * PAK_SLOT_STRIDE;
            note[start + 8] = 1 + slot as u8;
            note[start + 9] = 2;
            note[start + 0x10f] &= 0x7f;
            note[start + 0x112] &= 0x7f;
            repair(&mut note, start, SLOT_SIZE);
        }
        repair(&mut note, 0, OPTIONS_SIZE);
        note
    }

    fn pak_with(serial: &str, note: &[u8]) -> Vec<u8> {
        use crate::save::schema::controller_pak::{
            ControllerPakNote, NoteLookup, test_support::pak,
        };
        let empty = pak(&[(serial, &PAK_CHAIN)]);
        let NoteLookup::Found(found) = ControllerPakNote::find(&empty, serial) else {
            panic!("the synthetic pak lists the note");
        };
        found.write(&empty, note).unwrap()
    }

    fn note_of(pak: &[u8], serial: &str) -> Vec<u8> {
        use crate::save::schema::controller_pak::{ControllerPakNote, NoteLookup};
        let NoteLookup::Found(found) = ControllerPakNote::find(pak, serial) else {
            panic!("the pak lists the note");
        };
        found.read(pak)
    }

    #[test]
    fn pak_profiles_cover_both_regions_with_options_and_three_slots() {
        let ids: Vec<_> = controller_pak_schemas()
            .iter()
            .map(|handler| handler.definitions().remove(0).identity.id)
            .collect();
        let expected: Vec<String> = ["europe", "usa"]
            .iter()
            .flat_map(|region| {
                ["options", "slot-1", "slot-2", "slot-3"].map(|part| {
                    format!("mystical-ninja-2-starring-goemon-controller-pak-{region}-{part}")
                })
            })
            .collect();
        assert_eq!(ids, expected);
    }

    #[test]
    fn pak_slot_edits_round_trip_repair_and_keep_other_pak_bytes() {
        for (region, serial) in PAK_SERIALS {
            let handlers = pak_handlers(region);
            for slot in 0..SLOTS {
                let base = PAK_SLOT_START + slot * PAK_SLOT_STRIDE;
                let note = note_fixture();
                let pak = pak_with(serial, &note);
                let edits = [
                    edit("location", SaveValue::Enum("Kappa Road".into())),
                    edit(
                        "unlocked_characters",
                        SaveValue::Enum("Goemon, Ebisumaru, Sasuke and Yae".into()),
                    ),
                    edit("costume.yae_swimsuit", SaveValue::Bool(true)),
                    edit("player_3.coins", SaveValue::U32(999)),
                ];
                let output = apply(&handlers[slot + 1], &pak, &edits).unwrap();
                let mut expected = note.clone();
                expected[base + 8] = 8;
                expected[base + 9] = 4;
                expected[base + 0x10f] |= 0x80;
                expected[base + 0x112] |= 0x80;
                expected[base + 0x12a] |= 1;
                expected[base + 0x32] |= 1 << 3;
                expected[base + 0x7a + 2 * 0xa + 4..base + 0x7a + 2 * 0xa + 6]
                    .copy_from_slice(&999u16.to_be_bytes());
                repair(&mut expected, base, SLOT_SIZE);
                assert_eq!(note_of(&output, serial), expected, "{region} slot {slot}");
                assert_eq!(output, pak_with(serial, &expected));
                assert_eq!(
                    value(&handlers[slot + 1], &output, "location"),
                    SaveValue::Enum("Kappa Road".into())
                );
                // A raw note image edits the same bytes as the pak does.
                assert_eq!(apply(&handlers[slot + 1], &note, &edits).unwrap(), expected);
            }
        }
    }

    #[test]
    fn pak_no_op_edit_is_byte_identical_and_padding_survives() {
        let handlers = pak_handlers("usa");
        let note = note_fixture();
        let pak = pak_with("NGME", &note);
        let same = [edit("location", SaveValue::Enum("Lost'n Town".into()))];
        assert_eq!(apply(&handlers[1], &pak, &same).unwrap(), pak);
        let mut padded = note.clone();
        padded.resize(PAK_PADDED_NOTE_SIZE, 0xa5);
        let output = apply(
            &handlers[1],
            &padded,
            &[edit("chain_pipe", SaveValue::Bool(true))],
        )
        .unwrap();
        assert_eq!(output[PAK_NOTE_SIZE..], padded[PAK_NOTE_SIZE..]);
    }

    #[test]
    fn pak_options_edit_repairs_the_options_crc_and_only_europe_has_language() {
        let note = note_fixture();
        for (region, serial) in PAK_SERIALS {
            let handlers = pak_handlers(region);
            let pak = pak_with(serial, &note);
            let output = apply(
                &handlers[0],
                &pak,
                &[edit("sound", SaveValue::Enum("Monaural".into()))],
            )
            .unwrap();
            let mut expected = note.clone();
            expected[9] = 1;
            repair(&mut expected, 0, OPTIONS_SIZE);
            assert_eq!(note_of(&output, serial), expected);
            let language = apply(
                &handlers[0],
                &pak,
                &[edit("language", SaveValue::Enum("German".into()))],
            );
            if region == "europe" {
                let mut expected = note.clone();
                expected[8] = 2;
                repair(&mut expected, 0, OPTIONS_SIZE);
                assert_eq!(note_of(&language.unwrap(), serial), expected);
            } else {
                assert!(language.is_err(), "usa has no language field");
            }
        }
    }

    #[test]
    fn pak_rejects_bad_crc_empty_slot_wrong_size_and_missing_note() {
        let handlers = pak_handlers("usa");
        let chain = [edit("chain_pipe", SaveValue::Bool(true))];
        let mut corrupt = note_fixture();
        corrupt[PAK_SLOT_START + 0x40] ^= 1;
        assert_eq!(
            error_code(apply(&handlers[1], &pak_with("NGME", &corrupt), &chain)),
            "save_checksum_mismatch"
        );
        let mut empty = note_fixture();
        empty[PAK_SLOT_START + 2 * PAK_SLOT_STRIDE..][..SLOT_SIZE].fill(0);
        assert_eq!(
            error_code(apply(&handlers[3], &pak_with("NGME", &empty), &chain)),
            "save_slot_empty"
        );
        assert!(apply(&handlers[1], &note_fixture()[..0x600], &chain).is_err());
        let other = pak_with("NGME", &note_fixture());
        assert!(apply(&pak_handlers("europe")[1], &other, &chain).is_err());
    }
}
