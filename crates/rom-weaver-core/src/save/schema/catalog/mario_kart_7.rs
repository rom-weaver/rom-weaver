use super::checked_file::{Sum, runtime};
use super::*;

// Layout follows marcrobledo's editor at revision 2afd6b7; no code is copied.
// https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/mario-kart-7/mario-kart-7.js
// The decrypted `system0.dat`, `system1.dat`, and `system2.dat` share this layout.
// The name sits inside copied Mii data, so it is not exposed.
const SAVE_SIZE: usize = 20692;
const CRC: usize = SAVE_SIZE - 4;
const MAGIC: &[u8] = b"SSDC";

fn fields() -> Vec<FieldDefinition> {
    [
        ("coins", "Coins", 0x4c28, Storage::U24Le, 99_999),
        (
            "streetpass_tags",
            "StreetPass tags",
            0x4e24,
            Storage::U24Le,
            99_999,
        ),
        ("wins", "Online wins", 0x4e34, Storage::U16Le, 65_535),
        ("losses", "Online losses", 0x4e38, Storage::U16Le, 65_535),
        ("vr", "VR points", 0x4e3c, Storage::U16Le, 65_535),
    ]
    .map(|(id, label, offset, storage, max)| {
        catalog_field(id, label, offset, storage).min(0).max(max)
    })
    .into()
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits coins, StreetPass tags, online record, and VR points in a decrypted \
            Mario Kart 7 system file."
            .into(),
        runtime: runtime(
            "mario_kart_7",
            "Mario Kart 7",
            |bytes| bytes.starts_with(MAGIC),
            vec![Sum::new(CRC, Storage::U32Le, |bytes| {
                i64::from(crc32(&bytes[..CRC]))
            })],
        ),
        ..GameDefinition::new(
            "mario-kart-7".into(),
            "Mario Kart 7".into(),
            "nintendo-3ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::{assert_contract, assert_refuses_blank};
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 20692];
        bytes[..4].copy_from_slice(b"SSDC");
        let crc = crc32(&bytes[..20688]);
        bytes[20688..].copy_from_slice(&crc.to_le_bytes());
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[(20688, 4)],
            &[
                ("coins", SaveValue::U32(99_999), 0x4c28..0x4c2b),
                ("streetpass_tags", SaveValue::U32(99_999), 0x4e24..0x4e27),
                ("wins", SaveValue::U32(65_535), 0x4e34..0x4e36),
                ("losses", SaveValue::U32(65_535), 0x4e38..0x4e3a),
                ("vr", SaveValue::U32(65_535), 0x4e3c..0x4e3e),
            ],
        );
        assert_refuses_blank(schemas, 20692);
    }

    #[test]
    fn an_edit_repairs_the_crc() {
        let edits = [("coins", SaveValue::U32(5))];
        let out = test_run(schemas, 0, &test_input(&save()), &edits).unwrap();
        assert_eq!(out[20688..], crc32(&out[..20688]).to_le_bytes());
    }
}
