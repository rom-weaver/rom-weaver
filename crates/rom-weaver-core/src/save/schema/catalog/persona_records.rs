use super::rules::{Check, Store};
use super::*;
use tracing::trace;

// Persona 3 and Persona 4 save files hold a summary and then a stream of records.
// Each record is a u32 tag, a u32 length, and the data. The last record has tag 0x2000.
// Its single byte is the byte sum of all earlier records. Four 0xFF bytes follow it.
// The summary ends with the byte sum from byte 4 to that checksum. One zero byte follows.
// https://github.com/Raikaru/Izanagi/blob/049379852c3a907620a32a30885af4ca30ef40dc/src/platform/memcard/save_image.c
const SUMMARY_START: usize = 4;
const END_TAG: u32 = 0x2000;
/// Bytes of the end record and the 0xFF word after it.
const END_SIZE: usize = 13;
/// Offset of the summary's copy of the protagonist level.
pub(super) const SUMMARY_LEVEL: usize = 0x0c;

fn byte_sum(bytes: &[u8]) -> u8 {
    bytes.iter().fold(0, |sum, byte| sum.wrapping_add(*byte))
}

fn u32_at(bytes: &[u8], offset: usize) -> Option<u32> {
    let word = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes(word.try_into().ok()?))
}

/// Whether records fill the file from `start` to the end record.
fn records_reach_end(bytes: &[u8], start: usize) -> bool {
    let end = bytes.len() - END_SIZE;
    let mut offset = start;
    while offset < end {
        let Some(length) = u32_at(bytes, offset + 4) else {
            return false;
        };
        // The record MUST end by `end`. `8 + length` can overflow a 32-bit `usize`.
        let fits = (end - offset)
            .checked_sub(8)
            .is_some_and(|room| length as usize <= room);
        if !fits || length == 0 || u32_at(bytes, offset) == Some(END_TAG) {
            return false;
        }
        offset += 8 + length as usize;
    }
    offset == end
}

fn valid(bytes: &[u8], summary_checksum: usize) -> bool {
    let start = summary_checksum + 2;
    let end = bytes.len() - END_SIZE;
    let summary_ok = bytes[summary_checksum] == byte_sum(&bytes[SUMMARY_START..summary_checksum])
        && bytes[summary_checksum + 1] == 0;
    let end_record_ok = u32_at(bytes, end) == Some(END_TAG)
        && u32_at(bytes, end + 4) == Some(1)
        && bytes[end + 9..] == [0xff; 4];
    let ok = summary_ok
        && end_record_ok
        && records_reach_end(bytes, start)
        && bytes[end + 8] == byte_sum(&bytes[start..end]);
    trace!(summary_checksum, ok, "checked Persona save records");
    ok
}

fn checksum_store(offset: usize, range: std::ops::Range<usize>) -> Store {
    byte_store(offset, None, move |bytes| {
        byte_sum(&bytes[range.clone()]).into()
    })
}

/// Recognizes a save by its records and both checksums, and rewrites the checksums after edits.
/// Callers MUST register copies into the summary first.
pub(super) fn guard(game: &mut GameDefinition, summary_checksum: usize) {
    let check = Check::new(
        "persona_save_records",
        "the Persona save records or a checksum are invalid",
        move |bytes| valid(bytes, summary_checksum),
    );
    let copies = std::mem::take(&mut game.runtime.after_edit);
    game.runtime = recognized_runtime(check);
    game.runtime.verifies_checksums = true;
    game.runtime.after_edit = copies;
    let end = game.save_size - END_SIZE;
    game.runtime.after_edit.extend([
        checksum_store(summary_checksum, SUMMARY_START..summary_checksum),
        checksum_store(end + 8, summary_checksum + 2..end),
    ]);
}

/// A number field limited to `0..=max`.
pub(super) fn number(id: &str, label: &str, at: (usize, Storage), max: i64) -> FieldDefinition {
    catalog_field(id, label, at.0, at.1).min(0).max(max)
}

/// Level, experience, HP, and SP fields for one character.
pub(super) fn character(prefix: &str, name: &str, offsets: [usize; 4]) -> [FieldDefinition; 4] {
    let [level, experience, hp, sp] = offsets;
    [
        number(
            &format!("{prefix}level"),
            &format!("{name}level"),
            (level, Storage::U8),
            99,
        )
        .min(1),
        number(
            &format!("{prefix}experience"),
            &format!("{name}experience"),
            (experience, Storage::U32Le),
            9_999_999,
        ),
        number(
            &format!("{prefix}hp"),
            &format!("{name}HP"),
            (hp, Storage::U16Le),
            999,
        ),
        number(
            &format!("{prefix}sp"),
            &format!("{name}SP"),
            (sp, Storage::U16Le),
            999,
        ),
    ]
}

/// Writes an edited protagonist level to the summary shown on the load screen.
pub(super) fn copy_level_to_summary(game: &mut GameDefinition, level: usize) {
    game.runtime.after_edit.push(copied_when_changed(
        scalar(level, Storage::U8),
        scalar(SUMMARY_LEVEL, Storage::U8),
    ));
}

/// A blank save of `size` bytes with a single filler record and valid checksums.
#[cfg(test)]
pub(super) fn fixture(size: usize, summary_checksum: usize) -> Vec<u8> {
    let start = summary_checksum + 2;
    let end = size - END_SIZE;
    let mut bytes = vec![0; size];
    bytes[start..start + 4].copy_from_slice(&1u32.to_le_bytes());
    bytes[start + 4..start + 8].copy_from_slice(&((end - start - 8) as u32).to_le_bytes());
    bytes[end..end + 4].copy_from_slice(&END_TAG.to_le_bytes());
    bytes[end + 4..end + 8].copy_from_slice(&1u32.to_le_bytes());
    bytes[end + 9..].fill(0xff);
    bytes[SUMMARY_LEVEL] = 1;
    seal(&mut bytes, summary_checksum);
    bytes
}

/// Rewrites both checksums of a fixture.
#[cfg(test)]
pub(super) fn seal(bytes: &mut [u8], summary_checksum: usize) {
    let end = bytes.len() - END_SIZE;
    bytes[summary_checksum] = bytes[4..summary_checksum]
        .iter()
        .map(|&byte| u32::from(byte))
        .sum::<u32>() as u8;
    bytes[end + 8] = bytes[summary_checksum + 2..end]
        .iter()
        .map(|&byte| u32::from(byte))
        .sum::<u32>() as u8;
}

#[cfg(test)]
mod tests {
    use super::playstation_card::{apply, edit};
    use super::*;

    type Schemas = fn() -> Vec<SchemaSaveHandler>;

    /// Each profile's builder, ID, save size, and summary checksum offset.
    fn layouts() -> Vec<(Schemas, String, usize, usize)> {
        let mut layouts = Vec::new();
        for schemas in [ps2_persona_3::schemas as Schemas, ps2_persona_4::schemas] {
            for handler in schemas() {
                let definition = handler.definitions()[0].identity.clone();
                let size = handler.definitions()[0].supported_save_sizes[0] as usize;
                let summary = if definition.id.contains("japan") {
                    0x22
                } else {
                    0x36
                };
                layouts.push((schemas, definition.id, size, summary));
            }
        }
        layouts
    }

    fn fields(schemas: Schemas, id: &str) -> Vec<String> {
        schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == id)
            .unwrap()
            .game
            .fields
            .iter()
            .map(|field| field.id.to_string())
            .collect()
    }

    fn maximum(field: &str) -> u32 {
        match field.rsplit('.').next().unwrap() {
            "level" => 99,
            "experience" | "yen" => 9_999_999,
            _ => 999,
        }
    }

    #[test]
    fn every_field_accepts_its_limits_and_rejects_the_next_value() {
        for (schemas, id, size, summary) in layouts() {
            let save = fixture(size, summary);
            assert_eq!(apply(schemas, &id, &save, &[]).unwrap(), save);
            for field in fields(schemas, &id) {
                let max = maximum(&field);
                let output = apply(schemas, &id, &save, &[edit(&field, max)]).unwrap();
                let mut resealed = output.clone();
                seal(&mut resealed, summary);
                assert_eq!(output, resealed, "{id} {field}");
                let changed = (0..size)
                    .filter(|&at| output[at] != save[at])
                    .filter(|&at| at != summary && at != size - 5 && at != SUMMARY_LEVEL)
                    .count();
                assert!((1..=4).contains(&changed), "{id} {field}: {changed}");
                let past = apply(schemas, &id, &save, &[edit(&field, max + 1)]);
                assert!(past.is_err(), "{id} {field}");
            }
        }
    }

    #[test]
    fn only_the_protagonist_level_reaches_the_summary() {
        for (schemas, id, size, summary) in layouts() {
            let mut save = fixture(size, summary);
            save[SUMMARY_LEVEL] = 5;
            seal(&mut save, summary);
            let output = apply(schemas, &id, &save, &[edit("level", 42)]).unwrap();
            assert_eq!(output[SUMMARY_LEVEL], 42, "{id}");
            let output = apply(schemas, &id, &save, &[edit("yen", 42)]).unwrap();
            assert_eq!(output[SUMMARY_LEVEL], 5, "{id}");
        }
    }

    // Offsets come from the source layouts for one value of each kind.
    #[test]
    fn values_are_written_at_their_release_offsets() {
        for (id, field, offset) in [
            ("persona-3-ps2-europe-usa", "yen", 0x5d60),
            ("persona-3-ps2-japan-korea", "yen", 0x5d38),
            ("persona-3-fes-ps2-europe-usa", "yen", 0x5d60),
            ("persona-3-ps2-europe-usa", "yukari.hp", 0x63b9),
            ("persona-3-fes-ps2-europe-usa", "yukari.hp", 0x63c5),
            ("persona-3-fes-ps2-japan-korea", "koromaru.sp", 0x81bf),
            ("persona-4-ps2", "yen", 0x41a6),
            ("persona-4-ps2", "expression", 0xa4),
            ("persona-4-ps2", "yosuke.level", 0x29605),
            ("persona-4-ps2", "teddie.hp", 0x299bf),
        ] {
            let (schemas, _, size, summary) =
                layouts().into_iter().find(|layout| layout.1 == id).unwrap();
            let save = fixture(size, summary);
            let output = apply(schemas, id, &save, &[edit(field, 7)]).unwrap();
            assert_eq!(output[offset], 7, "{id} {field}");
        }
    }

    #[test]
    fn damaged_and_blank_saves_are_rejected() {
        for (schemas, id, size, summary) in layouts() {
            let save = fixture(size, summary);
            let start = summary + 2;
            let end = size - END_SIZE;
            let damaged = |offset: usize| {
                let mut bytes = save.clone();
                bytes[offset] ^= 1;
                bytes
            };
            let resealed = |offset: usize| {
                let mut bytes = damaged(offset);
                seal(&mut bytes, summary);
                bytes
            };
            for bytes in [
                damaged(4),
                damaged(0x1000),
                resealed(summary + 1),
                resealed(start + 4),
                resealed(end),
                resealed(end + 4),
                resealed(end + 9),
                vec![0; size],
                vec![0xff; size],
                vec![0xa5; size],
            ] {
                assert!(apply(schemas, &id, &bytes, &[]).is_err(), "{id}");
            }
        }
    }
}
