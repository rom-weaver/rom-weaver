use super::checked_file::runtime;
use super::*;

// Gil and CP offsets follow marcrobledo's editor at revision 2afd6b7; no code is copied.
// https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/final-fantasy-explorers/final-fantasy-explorers.js
// The editor writes no checksum.
// The file header repeats gil and CP, so an edit writes both places.
// Nothing in the file names the game, so the caller MUST pick it.
const SAVE_SIZE: usize = 201_816;
// The UTF-16 character name starts the file.
const NAME: usize = 0x18;
const AMOUNTS: [(&str, &str, usize, usize); 2] =
    [("gil", "Gil", 0x31424, 0x1c), ("cp", "CP", 0x3142c, 0x28)];
const LIMIT: i64 = 9_999_999;

fn fields() -> Vec<FieldDefinition> {
    AMOUNTS
        .map(|(id, label, offset, _)| {
            catalog_field(id, label, offset, Storage::U32Le)
                .min(0)
                .max(LIMIT)
        })
        .into()
}

fn plausible(bytes: &[u8]) -> bool {
    let mut name = bytes[..NAME].chunks_exact(2);
    let named = name.next().is_some_and(|unit| unit != [0, 0]) && name.any(|unit| unit == [0, 0]);
    named
        && AMOUNTS.iter().all(|&(_, _, offset, header)| {
            let value = &bytes[offset..offset + 4];
            value == &bytes[header..header + 4]
                && scalar(offset, Storage::U32Le)
                    .read(bytes)
                    .is_ok_and(|amount| amount <= LIMIT)
        })
}

fn game() -> GameDefinition {
    let mut runtime = runtime(
        "final_fantasy_explorers",
        "Final Fantasy Explorers",
        plausible,
        Vec::new(),
    );
    runtime.after_edit = AMOUNTS
        .iter()
        .map(|&(_, _, offset, header)| {
            copied_when_changed(
                scalar(offset, Storage::U32Le),
                scalar(header, Storage::U32Le),
            )
        })
        .collect();
    GameDefinition {
        fields: fields(),
        description: "Edits the gil and CP in a decrypted Final Fantasy Explorers game0 save. Items and equipment are unsupported.".into(),
        runtime,
        ..GameDefinition::new(
            "final-fantasy-explorers".into(),
            "Final Fantasy Explorers".into(),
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

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 201_816];
        bytes[0] = b'M';
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(schemas, &save(), &[], &[]);
        assert_refuses_blank(schemas, 201_816);
    }

    #[test]
    fn an_edit_writes_the_value_and_its_header_copy() {
        for (field, offsets) in [("gil", [0x1c, 0x31424]), ("cp", [0x28, 0x3142c])] {
            let edits = [(field, SaveValue::U32(9_999_999))];
            let out = apply(schemas, &save(), &edits).unwrap();
            let expected: Vec<_> = offsets.iter().flat_map(|&at| at..at + 3).collect();
            assert_eq!(changed_offsets(&save(), &out), expected, "{field}");
        }
    }

    #[test]
    fn a_header_that_differs_is_refused() {
        for offset in [0x1c, 0x28] {
            let mut bytes = save();
            bytes[offset] = 1;
            assert!(apply(schemas, &bytes, &[]).is_err(), "{offset:#x}");
        }
    }
}
