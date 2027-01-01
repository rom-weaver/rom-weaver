use super::controller_pak::test_support::pak;
use super::*;

const SERIAL: &str = "NTST";
const NOTE_PAGES: [usize; 3] = [9, 6, 7];

fn handler() -> SchemaSaveHandler {
    let mut raw = GameDefinition::new("pak-demo".into(), "Pak demo".into(), "test".into(), 0x300);
    raw.fields = vec![
        FieldDefinition::new("first".into(), "first".into(), 0x00, Storage::U8),
        FieldDefinition::new("second".into(), "second".into(), 0x100, Storage::U8),
        FieldDefinition::new("third".into(), "third".into(), 0x2ff, Storage::U8),
    ];
    raw.runtime.controller_pak = Some(SERIAL.into());
    SchemaSaveHandler::new(raw, BTreeMap::new()).unwrap()
}

fn input(bytes: Vec<u8>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes,
        selected_game: Some("pak-demo".into()),
        rom_sha1: None,
    }
}

fn edit(field: &str, value: u32) -> SaveEdit {
    SaveEdit {
        field: field.into(),
        value: SaveValue::U32(value),
    }
}

fn error_code(error: RomWeaverError) -> String {
    match error {
        RomWeaverError::ValidationCode(error) => error.code().to_string(),
        other => panic!("unexpected error: {other}"),
    }
}

#[test]
fn an_edit_lands_in_the_fragmented_note_pages_and_nowhere_else() {
    let schema = handler();
    let game = schema.definitions().remove(0).identity;
    let original = pak(&[("OTHR", &[5, 8]), (SERIAL, &NOTE_PAGES)]);
    let result = schema
        .apply(
            &input(original.clone()),
            &game,
            &[
                edit("first", 0xa1),
                edit("second", 0xb2),
                edit("third", 0xc3),
            ],
            false,
        )
        .unwrap();
    let edited = result.bytes.unwrap();
    // Logical offsets 0x000, 0x100 and 0x2ff sit in the chain's first, second and third pages.
    let changed: Vec<(usize, u8)> = original
        .iter()
        .zip(&edited)
        .enumerate()
        .filter(|(_, (before, after))| before != after)
        .map(|(offset, (_, after))| (offset, *after))
        .collect();
    assert_eq!(
        changed,
        vec![
            (6 * 0x100, 0xb2),
            (7 * 0x100 + 0xff, 0xc3),
            (9 * 0x100, 0xa1)
        ]
    );
    assert_eq!(result.document.save_size, 0x8000);
}

#[test]
fn parsing_reads_the_note_pages_in_chain_order() {
    let schema = handler();
    let game = schema.definitions().remove(0).identity;
    let document = schema
        .parse(&input(pak(&[(SERIAL, &NOTE_PAGES)])), &game)
        .unwrap();
    let value = |id: &str| {
        document
            .fields
            .iter()
            .find(|field| field.id == id)
            .unwrap()
            .value
            .clone()
    };
    assert_eq!(value("first"), SaveValue::U32(9));
    assert_eq!(value("second"), SaveValue::U32(6));
    assert_eq!(value("third"), SaveValue::U32(7));
}

#[test]
fn a_pak_without_the_note_or_with_two_is_rejected() {
    let schema = handler();
    let game = schema.definitions().remove(0).identity;
    let missing = pak(&[("OTHR", &[5, 8, 10])]);
    let error = schema.parse(&input(missing), &game).unwrap_err();
    assert_eq!(error_code(error), "save_note_missing");
    let twice = pak(&[(SERIAL, &NOTE_PAGES), (SERIAL, &[20, 21, 22])]);
    let error = schema.parse(&input(twice), &game).unwrap_err();
    assert_eq!(error_code(error), "save_note_ambiguous");
}

#[test]
fn a_note_with_a_broken_page_chain_is_ignored() {
    let schema = handler();
    let game = schema.definitions().remove(0).identity;
    for broken in [3u16, 4, 128, 9] {
        let mut bytes = pak(&[(SERIAL, &NOTE_PAGES)]);
        // The first page of the chain points at a free page, a system page, a page past the
        // pak, or back at itself.
        let table = 0x100 + 9 * 2;
        bytes[table..table + 2].copy_from_slice(&broken.to_be_bytes());
        let error = schema.parse(&input(bytes), &game).unwrap_err();
        assert_eq!(error_code(error), "save_note_missing", "next page {broken}");
    }
}

#[test]
fn a_pak_with_a_bad_id_checksum_is_read_as_a_raw_save() {
    let schema = handler();
    let game = schema.definitions().remove(0).identity;
    let mut bytes = pak(&[(SERIAL, &NOTE_PAGES)]);
    bytes[0x3f] ^= 0xff;
    let error = schema.parse(&input(bytes), &game).unwrap_err();
    assert_eq!(error_code(error), "save_wrong_size");
}

#[test]
fn a_raw_note_still_edits_without_a_pak() {
    let schema = handler();
    let game = schema.definitions().remove(0).identity;
    let result = schema
        .apply(&input(vec![0; 0x300]), &game, &[edit("third", 5)], false)
        .unwrap();
    assert_eq!(result.bytes.unwrap()[0x2ff], 5);
}

#[test]
fn recognition_needs_a_selected_pak_note_and_the_definition_lists_the_pak_size() {
    let schema = handler();
    let found = schema.recognize(&input(pak(&[(SERIAL, &NOTE_PAGES)])));
    assert!(matches!(
        found.outcome,
        SaveRecognitionOutcome::Recognized { .. }
    ));
    let missing = schema.recognize(&input(pak(&[("OTHR", &[5, 8, 10])])));
    assert!(matches!(
        missing.outcome,
        SaveRecognitionOutcome::Unsupported { .. }
    ));
    assert!(
        schema.definitions()[0]
            .supported_save_sizes
            .contains(&0x8000)
    );
}

fn slotted_handler(save_size: usize) -> SchemaSaveHandler {
    let mut raw = GameDefinition::new(
        "pak-demo".into(),
        "Pak demo".into(),
        "test".into(),
        save_size,
    );
    raw.fields = vec![FieldDefinition::new(
        "first".into(),
        "first".into(),
        0x00,
        Storage::U8,
    )];
    raw.runtime.controller_pak = Some(SERIAL.into());
    raw.runtime.controller_pak_slots = Some(runtime::PakSlots {
        note_size: 0x100,
        skip_other_sizes: false,
    });
    SchemaSaveHandler::new(raw, BTreeMap::new()).unwrap()
}

fn parse_first_field(schema: &SchemaSaveHandler, bytes: Vec<u8>) -> Result<String> {
    let game = schema.definitions().remove(0).identity;
    schema
        .parse(&input(bytes), &game)
        .map(|document| document.fields[0].id.clone())
}

#[test]
fn slotted_notes_fill_the_save_exactly_but_never_exceed_it() {
    // Two one-page notes fit a 0x200-byte save; a third does not.
    let two = pak(&[(SERIAL, &[5]), (SERIAL, &[6])]);
    assert!(parse_first_field(&slotted_handler(0x200), two).is_ok());
    let three = pak(&[(SERIAL, &[5]), (SERIAL, &[6]), (SERIAL, &[7])]);
    let error = parse_first_field(&slotted_handler(0x200), three).unwrap_err();
    assert_eq!(error_code(error), "save_note_ambiguous");
}

#[test]
fn slotted_notes_sharing_a_page_are_rejected() {
    let shared = pak(&[(SERIAL, &[5]), (SERIAL, &[5])]);
    let error = parse_first_field(&slotted_handler(0x200), shared).unwrap_err();
    assert_eq!(error_code(error), "save_note_ambiguous");
    let disjoint = pak(&[(SERIAL, &[5]), (SERIAL, &[6])]);
    assert!(parse_first_field(&slotted_handler(0x200), disjoint).is_ok());
}
