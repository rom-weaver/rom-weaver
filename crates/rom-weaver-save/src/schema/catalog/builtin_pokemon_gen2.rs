use super::*;
use pokemon_game_boy_tables::{
    ItemList, TEXT_SPEEDS, battle_options, dex, english_codec, name_field, play_time_text,
};
use pokemon_tables::{FieldTable, KANTO_BADGES, failure, flat_place, recovery, save_layout};

const SAVE_SIZE: usize = 32768;
/// The start of the main copy, with the trainer ID and then the trainer name.
const DATA: usize = 8201;
const OPTIONS: usize = 8192;
/// English Crystal keeps a second copy of the options at 0x1200. Gold and Silver back up party data
/// there, so they MUST NOT write options to it. Their own copy is at 0x7E30 (`sBackupOptions`,
/// https://github.com/pret/pokegold), and edits leave it as it is.
const CRYSTAL_OPTIONS_COPY: usize = 4608;
const DEX_ENTRIES: usize = 251;
const CODEC: &str = "pokemon_gen2_english";
const JOHTO_BADGES: [&str; 8] = [
    "Zephyr", "Hive", "Plain", "Fog", "Storm", "Mineral", "Glacier", "Rising",
];

/// Where a game keeps the values that Crystal moved.
struct Offsets {
    /// A byte whose lowest bit says that the play time stopped counting. The time follows it.
    play_time: usize,
    money: usize,
    dex: usize,
}

const GOLD_SILVER: Offsets = Offsets {
    play_time: 8274,
    money: 9179,
    dex: 10828,
};

const CRYSTAL: Offsets = Offsets {
    play_time: 8273,
    money: 9180,
    dex: 10791,
};

impl Offsets {
    fn coins(&self) -> usize {
        self.money + 7
    }

    fn badges(&self) -> usize {
        self.money + 9
    }

    fn machines(&self) -> usize {
        self.money + 11
    }

    fn item_lists(&self) -> [ItemList; 4] {
        let list = |id, label, distance, capacity, item_size| ItemList {
            id,
            label,
            count: self.money + distance,
            capacity,
            item_size,
        };
        [
            list("items", "items", 68, 20, 2),
            list("key_items", "key items", 110, 25, 1),
            list("balls", "balls", 137, 12, 2),
            list("pc", "pc", 163, 50, 2),
        ]
    }

    /// The hours, minutes, seconds, and frames.
    fn play_time_parts(&self) -> [(usize, Storage); 4] {
        [
            (self.play_time + 1, Storage::U16Be),
            (self.play_time + 3, Storage::U8),
            (self.play_time + 4, Storage::U8),
            (self.play_time + 5, Storage::U8),
        ]
    }
}

/// The place of a trainer value in Gold and Silver, which count the money and badges from 9177.
fn gold_silver_place(offset: usize) -> (u8, u16) {
    let start = if offset < 9177 { DATA } else { 9177 };
    flat_place(offset - start)
}

fn crystal_place(offset: usize) -> (u8, u16) {
    flat_place(offset - DATA)
}

/// A big-endian number that names its encoding.
fn big_endian(
    table: &FieldTable,
    (id, label): (&str, &str),
    description: &str,
    (at, max): ((usize, Storage), i64),
) -> FieldDefinition {
    let encoding = match at.1 {
        Storage::U24Be => "big_endian_u24",
        _ => "big_endian_u16",
    };
    table
        .number(id, label, description, (at, max))
        .presentation(table.presentation(at.0).encoding(Some(encoding)))
}

fn trainer(table: &FieldTable, offsets: &Offsets) -> Vec<FieldDefinition> {
    vec![
        name_field(table, ("trainer.name", "Trainer name"), DATA + 2, CODEC),
        big_endian(
            table,
            ("trainer.id", "Trainer ID"),
            "Public trainer identifier",
            ((DATA, Storage::U16Be), 65535),
        ),
        big_endian(
            table,
            ("trainer.money", "Money"),
            "Money carried by the player",
            ((offsets.money, Storage::U24Be), 999999),
        ),
        big_endian(
            table,
            ("trainer.coins", "Coins"),
            "Coins carried by the player",
            ((offsets.coins(), Storage::U16Be), 9999),
        ),
        big_endian(
            table,
            ("trainer.stored_money", "Stored money"),
            "Money stored with the player's mother",
            ((offsets.money + 3, Storage::U24Be), 999999),
        ),
        play_time_text(table, offsets.play_time, &offsets.play_time_parts(), CODEC),
    ]
}

fn play_time(table: &FieldTable, offsets: &Offsets) -> impl Iterator<Item = FieldDefinition> {
    let parts = [
        ("hours", "Hours", 999),
        ("minutes", "Minutes", 59),
        ("seconds", "Seconds", 59),
        ("frames", "Frames", 59),
    ];
    let part = |((id, name, max), at)| {
        table.number(
            &format!("trainer.play_time.{id}"),
            &format!("Play time {id}"),
            &format!("{name} played"),
            (at, max),
        )
    };
    parts.into_iter().zip(offsets.play_time_parts()).map(part)
}

fn options(is_crystal: bool) -> Vec<FieldDefinition> {
    let table = FieldTable { place: &flat_place };
    let text_speed = table.choice(
        "options.text_speed",
        "Text speed",
        "Frames between text characters",
        ((OPTIONS, Storage::U8), TEXT_SPEEDS),
    );
    let sound = table.choice(
        "options.sound",
        "Sound",
        "Sound output mode",
        ((OPTIONS, Storage::U8), &[("mono", 0), ("stereo", 1)]),
    );
    let mut fields = vec![text_speed.mask(7)];
    fields.extend(battle_options(&table, OPTIONS));
    fields.extend([
        sound.mask(32),
        table
            .number(
                "options.text_box_frame",
                "Text box frame",
                "Text box border selection",
                ((OPTIONS + 2, Storage::U8), 7),
            )
            .mask(7),
        table.number(
            "options.text_box_flags",
            "Text box flags",
            "Text timing flags",
            ((OPTIONS + 3, Storage::U8), 255),
        ),
        table.number(
            "options.printer_brightness",
            "Printer brightness",
            "Game Boy Printer brightness",
            ((OPTIONS + 4, Storage::U8), 127),
        ),
        table
            .field(
                "options.menu_account",
                "Menu account",
                "Menu account option",
                (OPTIONS + 5, Storage::Bool),
            )
            .presentation(table.presentation(OPTIONS + 5).step(None)),
    ]);
    if is_crystal {
        for field in &mut fields {
            field.copies = vec![field.offset - OPTIONS + CRYSTAL_OPTIONS_COPY];
        }
    }
    fields
}

fn badges(table: &FieldTable, offset: usize) -> impl Iterator<Item = FieldDefinition> {
    let johto = table.badges(1, (offset, 0), &JOHTO_BADGES).into_iter();
    let kanto = table.badges(9, (offset + 1, 0), &KANTO_BADGES).into_iter();
    johto
        .map(|badge| badge.description("Johto Gym Badge flag".into()))
        .chain(kanto.map(|badge| badge.description("Kanto Gym Badge flag".into())))
}

/// The number of each TM, and then of each HM.
fn machines(table: &FieldTable, offset: usize) -> impl Iterator<Item = FieldDefinition> {
    (1..=57).map(move |number| {
        let name = match number {
            1..=50 => format!("TM{number:02}"),
            _ => format!("HM{:02}", number - 50),
        };
        table.number(
            &format!("inventory.tm_hm.{number}.quantity"),
            &format!("{name} quantity"),
            "Stored TM or HM quantity",
            ((offset + number - 1, Storage::U8), 99),
        )
    })
}

fn item_fields(table: &FieldTable, list: &ItemList) -> Vec<FieldDefinition> {
    list.fields(|id, label, offset| {
        let mut fields = vec![table.number(
            &format!("{id}.item_id"),
            &format!("{label} item ID"),
            "Inventory item identifier",
            ((offset, Storage::U8), 255),
        )];
        if list.item_size == 2 {
            fields.push(table.number(
                &format!("{id}.quantity"),
                &format!("{label} quantity"),
                "Inventory item quantity",
                ((offset + 1, Storage::U8), 99),
            ));
        }
        fields.into_iter().map(|field| field.min(1)).collect()
    })
}

fn fields(offsets: &Offsets, is_crystal: bool) -> Vec<FieldDefinition> {
    let trainer_table = FieldTable {
        place: if is_crystal {
            &crystal_place
        } else {
            &gold_silver_place
        },
    };
    let table = FieldTable { place: &flat_place };
    let mut fields = trainer(&trainer_table, offsets);
    fields.extend(options(is_crystal));
    fields.extend(play_time(&trainer_table, offsets));
    fields.extend(badges(&trainer_table, offsets.badges()));
    fields.extend(dex(&table, "owned", offsets.dex, DEX_ENTRIES));
    fields.extend(dex(&table, "seen", offsets.dex + 32, DEX_ENTRIES));
    fields.extend(machines(&table, offsets.machines()));
    // Crystal reports each PC item one byte before its real place.
    let crystal_pc_table = FieldTable {
        place: &|offset| flat_place(offset - 1),
    };
    for list in offsets.item_lists() {
        let is_crystal_pc = is_crystal && list.id == "pc";
        let table = if is_crystal_pc {
            &crystal_pc_table
        } else {
            &table
        };
        fields.extend(item_fields(table, &list));
    }
    fields
}

/// Marks the play time as stopped once it reaches 999:59:59.
fn stop_play_time(offsets: &Offsets) -> rules::Store {
    let limits = [999, 59, 59, 0];
    let parts = offsets
        .play_time_parts()
        .map(|(at, storage)| scalar(at, storage));
    let stopped = rules::Scalar {
        mask: Some(1),
        ..scalar(offsets.play_time, Storage::U8)
    };
    rules::Store::new(stopped, move |bytes| {
        for (part, limit) in parts.iter().zip(limits) {
            if part.read(bytes)? != limit {
                return Ok(0);
            }
        }
        Ok(1)
    })
}

/// One copy of the save. `spans` lists its parts as `(physical offset, length)` in logical order.
/// The checksum adds them up in the order of `checksum`. Each marker is a byte that the copy must
/// hold.
fn save_copy(
    id: u8,
    spans: &[(usize, usize)],
    checksum: ChecksumDefinition,
    markers: [usize; 2],
) -> layout::Candidate {
    let mut logical_offset = DATA;
    let spans = spans.iter().map(|&(physical_offset, length)| {
        let span = layout::Span {
            logical_offset,
            physical_offset,
            length,
        };
        logical_offset += length;
        span
    });
    let start = checksum
        .start
        .or(checksum.spans.first().map(|span| span.start));
    let [first, last] = markers;
    layout::Candidate {
        spans: spans.collect(),
        signatures: [(first, 99), (last, 127)]
            .map(|(offset, byte)| layout::Signature {
                offset,
                bytes: vec![byte],
            })
            .into(),
        checksums: vec![checksum.clone()],
        sections: vec![layout::FixedSection {
            id,
            physical_offset: start.unwrap_or_default(),
            checksum,
            signature: None,
            counter: None,
        }],
        ..Default::default()
    }
}

/// A copy in one piece. Its checksum follows the data, which a marker comes before.
fn whole_copy(id: u8, start: usize, length: usize, checksum_offset: usize) -> layout::Candidate {
    let checksum = ChecksumDefinition {
        start: Some(start),
        length: Some(length),
        ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Le, checksum_offset)
    };
    save_copy(
        id,
        &[(start, length)],
        checksum,
        [start - 1, checksum_offset + 2],
    )
}

fn two_copies(length: usize, candidates: Vec<layout::Candidate>) -> layout::Layout {
    let mut layout = save_layout(
        DATA..DATA + length,
        layout::Copies::Fixed { candidates },
        layout::Selection::FirstValid,
        vec![0],
    );
    for group in &mut layout.groups {
        group.write = layout::WritePolicy::PatchAllValid;
        group.empty_if_no_signature = true;
    }
    layout
}

/// Gold and Silver split their backup into five parts.
fn gold_silver_layout() -> layout::Layout {
    const LENGTH: usize = 3424;
    const PARTS: [(usize, usize); 5] = [
        (5575, 550),
        (15766, 426),
        (3179, 1149),
        (4328, 1247),
        (32313, 52),
    ];
    let checksum = ChecksumDefinition {
        spans: [3, 2, 0, 1, 4]
            .map(|part: usize| PARTS[part])
            .map(|(start, length)| ChecksumSpan { start, length })
            .into(),
        ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Le, 32365)
    };
    two_copies(
        LENGTH,
        vec![
            whole_copy(0, DATA, LENGTH, 11625),
            save_copy(1, &PARTS, checksum, [32312, 32367]),
        ],
    )
}

fn crystal_layout() -> layout::Layout {
    const LENGTH: usize = 2938;
    let mut copies = vec![
        whole_copy(0, DATA, LENGTH, 11533),
        whole_copy(1, 4617, LENGTH, 7949),
    ];
    for copy in &mut copies {
        copy.predicates.push(is_not_japanese_gold_silver());
    }
    two_copies(LENGTH, copies)
}

/// Japanese Gold and Silver put their main copy where English Crystal does, with the same
/// length and checksum, but keep the backup copy at 0x7209 with its checksum at 0x7F0D.
/// English Crystal rejects a save holding that valid backup.
fn is_not_japanese_gold_silver() -> rules::Condition {
    const BACKUP_SENTINEL: usize = 0x7208;
    const BACKUP_START: usize = 0x7209;
    const BACKUP_LENGTH: usize = 2938;
    const BACKUP_CHECKSUM: usize = 0x7F0D;
    rules::Condition::new(|bytes| {
        let (Some(block), Some(stored)) = (
            bytes.get(BACKUP_START..BACKUP_START + BACKUP_LENGTH),
            bytes.get(BACKUP_CHECKSUM..BACKUP_CHECKSUM + 2),
        ) else {
            return Ok(true);
        };
        let sum = block
            .iter()
            .fold(0u16, |sum, byte| sum.wrapping_add(u16::from(*byte)));
        Ok(!(bytes[BACKUP_SENTINEL] == 99 && sum == u16::from_le_bytes([stored[0], stored[1]])))
    })
}

/// A save whose other copy is damaged can be read but not edited.
fn one_copy_left() -> runtime::RecoveryOutcome {
    runtime::RecoveryOutcome {
        state: SaveIntegrityState::PartiallyRecoverable,
        disable_editing: true,
        issue: Some(failure(
            "redundant_slot_invalid",
            "One primary or backup save copy failed integrity checks",
        )),
        warning: Some("One save copy is invalid; editing is disabled".into()),
        field_warning: Some("Editing needs valid primary and backup save data".into()),
        edit_error: Some(failure(
            "save_integrity_partial",
            "normal edits need valid primary and backup save data",
        )),
        parse_error: None,
        section_id: false,
    }
}

fn game(id: &str, name: &str, is_crystal: bool) -> GameDefinition {
    let (offsets, family, layout) = if is_crystal {
        (CRYSTAL, "pokemon-gen2-crystal", crystal_layout())
    } else {
        (GOLD_SILVER, "pokemon-gen2-gs", gold_silver_layout())
    };
    let pocket_checks = |list: &ItemList| {
        list.checks(
            "save_inventory",
            "the save contains an invalid inventory pocket",
        )
    };
    GameDefinition {
        fields: fields(&offsets, is_crystal),
        description: "English 32 KiB SRAM layout with primary and backup save copies.".into(),
        runtime: runtime::Runtime {
            verifies_checksums: true,
            family: Some(family.into()),
            handler_id: Some("pokemon-gen2".into()),
            save_format: Some("game_boy_sram_32k".into()),
            save_format_name: Some("Battery SRAM 32 KiB".into()),
            logical_size: Some(SAVE_SIZE),
            layout: Some(layout),
            recognition: Some(runtime::Recognition {
                checks: Vec::new(),
                reasons: vec![SaveRecognitionReason::ChecksumValid],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: false,
                empty_top_level_reasons: true,
            }),
            checks: offsets
                .item_lists()
                .iter()
                .flat_map(pocket_checks)
                .collect(),
            after_edit: vec![stop_play_time(&offsets)],
            recovery: Some(runtime::Recovery {
                incomplete: Some(one_copy_left()),
                damaged: Some(one_copy_left()),
                zero_counter: true,
                ..recovery("the save has no valid primary or backup data")
            }),
            all_copy_sections: true,
            ..Default::default()
        },
        ..GameDefinition::new(id.into(), name.into(), "game-boy-color".into(), SAVE_SIZE)
    }
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let missing_terminator = text::MissingTerminator::Literal {
        value: "Trainer name has no terminator".into(),
    };
    let glyphs = [
        ('Ä', 192),
        ('Ö', 193),
        ('Ü', 194),
        ('ä', 195),
        ('ö', 196),
        ('ü', 197),
        ('←', 223),
        ('&', 233),
        ('é', 234),
        ('→', 235),
    ];
    let codecs = BTreeMap::from([(
        CODEC.into(),
        english_codec("Gen II", &glyphs, missing_terminator),
    )]);

    let games = vec![
        game("pokemon-gold", "Pokémon Gold", false),
        game("pokemon-silver", "Pokémon Silver", false),
        game("pokemon-crystal", "Pokémon Crystal", true),
    ];

    build(games, codecs, false)
}
