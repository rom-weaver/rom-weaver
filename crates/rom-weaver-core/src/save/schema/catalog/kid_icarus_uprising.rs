use super::checked_file::runtime;
use super::*;

// Three independent editors read these offsets and write no checksum. No code is copied.
// https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/kid-icarus-uprising/kid-icarus-uprising.js
// https://github.com/GolyBidoof/Kid-Icarus-Uprising-Save-Editor/blob/e055e44e94/Form1.cs
// https://github.com/SchuyBlu/KIUEdit/blob/362eaa531b/src/file.c
// Nothing in the file names the game, so the caller MUST pick it.
const SAVE_SIZE: usize = 66_296;
const HEARTS: usize = 0x1e8;
const HEART_COUNTS: [(&str, &str, usize); 3] = [
    ("hearts", "Hearts", HEARTS),
    ("palutena_offering", "Hearts offered to Palutena", 0x1ec),
    ("viridi_offering", "Hearts offered to Viridi", 0x1f0),
];
const HEART_LIMIT: i64 = 9_999_999;

fn fields() -> Vec<FieldDefinition> {
    HEART_COUNTS
        .map(|(id, label, offset)| {
            catalog_field(id, label, offset, Storage::U32Le)
                .min(0)
                .max(HEART_LIMIT)
        })
        .into()
}

// The file starts with 12 zero bytes, then holds Treasure Hunt states.
fn plausible(bytes: &[u8]) -> bool {
    bytes[..0x0c].iter().all(|&byte| byte == 0)
        && bytes[0x0c..HEARTS].iter().any(|&byte| byte != 0)
        && HEART_COUNTS.iter().all(|&(_, _, offset)| {
            scalar(offset, Storage::U32Le)
                .read(bytes)
                .is_ok_and(|hearts| hearts <= HEART_LIMIT)
        })
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits the held and offered hearts in a decrypted Kid Icarus: Uprising save. Weapons and records are unsupported.".into(),
        runtime: runtime("kid_icarus_uprising", "Kid Icarus: Uprising", plausible, Vec::new()),
        ..GameDefinition::new(
            "kid-icarus-uprising".into(),
            "Kid Icarus: Uprising".into(),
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
    use super::super::checked_file::test_support::{assert_contract, assert_refuses_blank};
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 66_296];
        bytes[0x0c] = 2;
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[],
            &[
                ("hearts", SaveValue::U32(9_999_999), 0x1e8..0x1ec),
                ("palutena_offering", SaveValue::U32(9_999_999), 0x1ec..0x1f0),
                ("viridi_offering", SaveValue::U32(9_999_999), 0x1f0..0x1f4),
            ],
        );
        assert_refuses_blank(schemas, 66_296);
    }

    #[test]
    fn each_guard_is_needed() {
        use super::super::checked_file::test_support::apply;
        for (offset, value) in [(0x0b, 1), (0x1eb, 1), (0x0c, 0)] {
            let mut bytes = save();
            bytes[offset] = value;
            assert!(apply(schemas, &bytes, &[]).is_err(), "{offset:#x}");
        }
    }
}
