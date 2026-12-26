use super::checked_file::runtime;
use super::*;

// Offsets follow these two independent editors, which write no checksum. No code is copied.
// https://github.com/Xzonn/KirbysBlowoutBlastSaveEditor/blob/195bb6f6a3/KBB_Save_Editor.cs
// https://github.com/newluigidev/Kirby-Blowout-Blast-Save-Editor/blob/90e8fdc563/Form1.cs
// marcrobledo's editor agrees on the amiibo statue bytes.
// https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/kirbys-blowout-blast/kirbys-blowout-blast.js
// Nothing in the file names the game, so the caller MUST pick it.
const SAVE_SIZE: usize = 1736;
const STATUES: usize = 7;
const STATUE_COUNT: usize = 5;
const SCORE_LIMIT: i64 = 999_999;
// Stage counts of worlds 1 to 5. The EX worlds repeat them.
const STAGES: [usize; 5] = [4, 4, 5, 5, 5];
const MEDALS: [(&str, i64); 4] = [("Platinum", 0), ("Gold", 1), ("Silver", 2), ("Bronze", 3)];

// The offset of each stage record, with its world, stage, and EX suffix.
fn stages() -> impl Iterator<Item = (usize, usize, usize, &'static str)> {
    ["", "_ex"].into_iter().enumerate().flat_map(|(set, ex)| {
        STAGES.iter().enumerate().flat_map(move |(world, &count)| {
            let block = set * STAGES.len() + world + 1;
            (1..=count).map(move |stage| (block * 156 + stage * 28 - 144, world + 1, stage, ex))
        })
    })
}

fn fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for index in 0..STATUE_COUNT {
        fields.push(catalog_field(
            &format!("statues.amiibo_{}", index + 1),
            &format!("amiibo statue {}", index + 1),
            STATUES + index * 2,
            Storage::Bool,
        ));
    }
    for (offset, world, stage, ex) in stages() {
        let id = format!("stage_{world}_{stage}{ex}");
        let name = format!(
            "Stage {world}-{stage}{}",
            if ex.is_empty() { "" } else { " EX" }
        );
        // An unplayed stage has no score.
        let played =
            rules::Condition::new(
                move |bytes| Ok(scalar(offset, Storage::U32Le).read(bytes)? != 0),
            );
        let score = catalog_field(
            &format!("{id}.best_score"),
            &format!("{name} best score"),
            offset,
            Storage::U32Le,
        )
        .min(1)
        .max(SCORE_LIMIT);
        let medal = catalog_field(
            &format!("{id}.medal"),
            &format!("{name} medal"),
            offset + 12,
            Storage::U8,
        )
        .choices(choices(&MEDALS));
        for mut field in [score, medal] {
            field.behavior.present_when = Some(played.clone());
            fields.push(field);
        }
    }
    fields
}

// Each record holds three scores from best to worst, then a medal word.
fn plausible_stage(bytes: &[u8], offset: usize) -> bool {
    let word = |index: usize| {
        let at = offset + index * 4;
        u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
    };
    i64::from(word(0)) <= SCORE_LIMIT && word(0) >= word(1) && word(1) >= word(2) && word(3) <= 3
}

fn plausible(bytes: &[u8]) -> bool {
    let flags = &bytes[4..0x18];
    bytes[..4] == [0; 4]
        && flags.contains(&1)
        && flags.iter().all(|&byte| byte <= 1)
        && stages().all(|(offset, ..)| plausible_stage(bytes, offset))
}

fn score_checks() -> Vec<rules::Store> {
    stages()
        .map(|(offset, ..)| {
            within_maximum(
                scalar(offset + 4, Storage::U32Le),
                scalar(offset, Storage::U32Le),
                "kirby_best_score",
                "the best score cannot be below the second score",
            )
        })
        .collect()
}

fn game() -> GameDefinition {
    let mut runtime = runtime(
        "kirbys_blowout_blast",
        "Kirby's Blowout Blast",
        plausible,
        Vec::new(),
    );
    runtime.after_edit.splice(0..0, score_checks());
    GameDefinition {
        fields: fields(),
        description: "Edits the amiibo statues and each played stage's best score and medal in a decrypted Kirby's Blowout Blast savedata.dat. A best score cannot drop below the second score.".into(),
        runtime,
        ..GameDefinition::new(
            "kirbys-blowout-blast".into(),
            "Kirby's Blowout Blast".into(),
            "nintendo-3ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::{apply, assert_contract, assert_refuses_blank};
    use super::*;

    // Stage 1-1 holds scores 500 and 400.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 1736];
        bytes[5] = 1;
        bytes[0x28..0x2c].copy_from_slice(&500u32.to_le_bytes());
        bytes[0x2c..0x30].copy_from_slice(&400u32.to_le_bytes());
        // Stage 5-5 EX is the last record.
        bytes[0x614..0x618].copy_from_slice(&9u32.to_le_bytes());
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[],
            &[
                ("statues.amiibo_1", SaveValue::Bool(true), 7..8),
                ("statues.amiibo_5", SaveValue::Bool(true), 15..16),
                ("stage_1_1.best_score", SaveValue::U32(999_999), 0x28..0x2c),
                (
                    "stage_1_1.medal",
                    SaveValue::Enum("Bronze".into()),
                    0x34..0x35,
                ),
                ("stage_5_5_ex.best_score", SaveValue::U32(10), 0x614..0x618),
                (
                    "stage_5_5_ex.medal",
                    SaveValue::Enum("Gold".into()),
                    0x620..0x621,
                ),
            ],
        );
        assert_refuses_blank(schemas, 1736);
    }

    #[test]
    fn stage_offsets_match_the_editors() {
        let offsets: Vec<_> = stages().map(|(offset, ..)| offset).collect();
        assert_eq!(offsets.len(), 46);
        assert_eq!(offsets[..5], [0x28, 0x44, 0x60, 0x7c, 0xc4]);
        assert_eq!(offsets[45], 0x614);
    }

    #[test]
    fn a_best_score_below_the_second_names_the_rule() {
        let edit = [("stage_1_1.best_score", SaveValue::U32(399))];
        let error = apply(schemas, &save(), &edit).unwrap_err();
        assert!(error.to_string().contains("kirby_best_score"), "{error}");
    }

    #[test]
    fn broken_records_and_edits_are_refused() {
        for (offset, value) in [(0, 1), (4, 2), (0x31, 2), (0x34, 4), (0x2b, 1)] {
            let mut bytes = save();
            bytes[offset] = value;
            assert!(apply(schemas, &bytes, &[]).is_err(), "{offset:#x}");
        }
        for edit in [("stage_1_1.best_score", 399), ("stage_1_2.best_score", 5)] {
            let edits = [(edit.0, SaveValue::U32(edit.1))];
            assert!(apply(schemas, &save(), &edits).is_err(), "{}", edit.0);
        }
    }
}
