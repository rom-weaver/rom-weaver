use super::ps2_checksum::{at, stored_checksum};
use super::*;

// Fields, the table-driven checksum, and its table MUST follow this MIT-licensed source (Game Tools
// Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/kingdom-hearts-ii/saveEditor
// The edited file is one slot's file, named like its save directory (Europe/Australia `BESLES-54114`, USA
// `BASLUS-21005-N`, and the French, German, Italian, and Spanish `BESLES-5423N-N`); the container layer
// extracts the first one on the card. The checksum covers 0..0xb4e0 without its own four bytes at 8 and is
// stored at 8: start 0xffffffff, shift left by 8 and xor the table entry of `byte ^ (crc >> 24)`, then invert.
// The Japanese and Final Mix layouts differ and are not supported; the HD remix save is skipped. Party,
// abilities, items, and drive forms are not exposed.
const SAVE_SIZE: usize = 0xb4e0;
const CHECKSUM_OFFSET: usize = 8;
const CRC_TABLE: [u32; 256] = [
    0x00000000, 0x8b17e770, 0x12eed357, 0x99f93427, 0x25dda6ae, 0xaeca41de, 0x373375f9, 0xbc249289,
    0x4bbb4d5c, 0xc0acaa2c, 0x59559e0b, 0xd242797b, 0x6e66ebf2, 0xe5710c82, 0x7c8838a5, 0xf79fdfd5,
    0x97769ab8, 0x1c617dc8, 0x859849ef, 0x0e8fae9f, 0xb2ab3c16, 0x39bcdb66, 0xa045ef41, 0x2b520831,
    0xdccdd7e4, 0x57da3094, 0xce2304b3, 0x4534e3c3, 0xf910714a, 0x7207963a, 0xebfea21d, 0x60e9456d,
    0x2a2c28c7, 0xa13bcfb7, 0x38c2fb90, 0xb3d51ce0, 0x0ff18e69, 0x84e66919, 0x1d1f5d3e, 0x9608ba4e,
    0x6197659b, 0xea8082eb, 0x7379b6cc, 0xf86e51bc, 0x444ac335, 0xcf5d2445, 0x56a41062, 0xddb3f712,
    0xbd5ab27f, 0x364d550f, 0xafb46128, 0x24a38658, 0x988714d1, 0x1390f3a1, 0x8a69c786, 0x017e20f6,
    0xf6e1ff23, 0x7df61853, 0xe40f2c74, 0x6f18cb04, 0xd33c598d, 0x582bbefd, 0xc1d28ada, 0x4ac56daa,
    0x5458518e, 0xdf4fb6fe, 0x46b682d9, 0xcda165a9, 0x7185f720, 0xfa921050, 0x636b2477, 0xe87cc307,
    0x1fe31cd2, 0x94f4fba2, 0x0d0dcf85, 0x861a28f5, 0x3a3eba7c, 0xb1295d0c, 0x28d0692b, 0xa3c78e5b,
    0xc32ecb36, 0x48392c46, 0xd1c01861, 0x5ad7ff11, 0xe6f36d98, 0x6de48ae8, 0xf41dbecf, 0x7f0a59bf,
    0x8895866a, 0x0382611a, 0x9a7b553d, 0x116cb24d, 0xad4820c4, 0x265fc7b4, 0xbfa6f393, 0x34b114e3,
    0x7e747949, 0xf5639e39, 0x6c9aaa1e, 0xe78d4d6e, 0x5ba9dfe7, 0xd0be3897, 0x49470cb0, 0xc250ebc0,
    0x35cf3415, 0xbed8d365, 0x2721e742, 0xac360032, 0x101292bb, 0x9b0575cb, 0x02fc41ec, 0x89eba69c,
    0xe902e3f1, 0x62150481, 0xfbec30a6, 0x70fbd7d6, 0xccdf455f, 0x47c8a22f, 0xde319608, 0x55267178,
    0xa2b9aead, 0x29ae49dd, 0xb0577dfa, 0x3b409a8a, 0x87640803, 0x0c73ef73, 0x958adb54, 0x1e9d3c24,
    0xa8b0a31c, 0x23a7446c, 0xba5e704b, 0x3149973b, 0x8d6d05b2, 0x067ae2c2, 0x9f83d6e5, 0x14943195,
    0xe30bee40, 0x681c0930, 0xf1e53d17, 0x7af2da67, 0xc6d648ee, 0x4dc1af9e, 0xd4389bb9, 0x5f2f7cc9,
    0x3fc639a4, 0xb4d1ded4, 0x2d28eaf3, 0xa63f0d83, 0x1a1b9f0a, 0x910c787a, 0x08f54c5d, 0x83e2ab2d,
    0x747d74f8, 0xff6a9388, 0x6693a7af, 0xed8440df, 0x51a0d256, 0xdab73526, 0x434e0101, 0xc859e671,
    0x829c8bdb, 0x098b6cab, 0x9072588c, 0x1b65bffc, 0xa7412d75, 0x2c56ca05, 0xb5affe22, 0x3eb81952,
    0xc927c687, 0x423021f7, 0xdbc915d0, 0x50def2a0, 0xecfa6029, 0x67ed8759, 0xfe14b37e, 0x7503540e,
    0x15ea1163, 0x9efdf613, 0x0704c234, 0x8c132544, 0x3037b7cd, 0xbb2050bd, 0x22d9649a, 0xa9ce83ea,
    0x5e515c3f, 0xd546bb4f, 0x4cbf8f68, 0xc7a86818, 0x7b8cfa91, 0xf09b1de1, 0x696229c6, 0xe275ceb6,
    0xfce8f292, 0x77ff15e2, 0xee0621c5, 0x6511c6b5, 0xd935543c, 0x5222b34c, 0xcbdb876b, 0x40cc601b,
    0xb753bfce, 0x3c4458be, 0xa5bd6c99, 0x2eaa8be9, 0x928e1960, 0x1999fe10, 0x8060ca37, 0x0b772d47,
    0x6b9e682a, 0xe0898f5a, 0x7970bb7d, 0xf2675c0d, 0x4e43ce84, 0xc55429f4, 0x5cad1dd3, 0xd7bafaa3,
    0x20252576, 0xab32c206, 0x32cbf621, 0xb9dc1151, 0x05f883d8, 0x8eef64a8, 0x1716508f, 0x9c01b7ff,
    0xd6c4da55, 0x5dd33d25, 0xc42a0902, 0x4f3dee72, 0xf3197cfb, 0x780e9b8b, 0xe1f7afac, 0x6ae048dc,
    0x9d7f9709, 0x16687079, 0x8f91445e, 0x0486a32e, 0xb8a231a7, 0x33b5d6d7, 0xaa4ce2f0, 0x215b0580,
    0x41b240ed, 0xcaa5a79d, 0x535c93ba, 0xd84b74ca, 0x646fe643, 0xef780133, 0x76813514, 0xfd96d264,
    0x0a090db1, 0x811eeac1, 0x18e7dee6, 0x93f03996, 0x2fd4ab1f, 0xa4c34c6f, 0x3d3a7848, 0xb62d9f38,
];

fn checksum(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for (offset, byte) in bytes.iter().enumerate() {
        if !(CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4).contains(&offset) {
            let index = (u32::from(*byte) ^ (crc >> 24)) & 0xff;
            crc = (crc << 8) ^ CRC_TABLE[index as usize];
        }
    }
    !crc
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "kingdom-hearts-ii-ps2".into(),
        "Kingdom Hearts II (PlayStation 2, Europe/USA)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits Munny, difficulty, and the bonus level in one slot file of a Europe or USA PlayStation 2 save (memory card, .psu, or .psv). The checksum is validated and rewritten. Requires a game-made save.".into();
    game.fields = vec![
        catalog_field("munny", "Munny", 0x1600, Storage::U32Le)
            .min(0)
            .max(999_999),
        catalog_field("difficulty", "Difficulty", 0x1658, Storage::U8)
            .min(0)
            .max(2)
            .choices(choices(&[
                ("Beginner Mode", 0),
                ("Standard Mode", 1),
                ("Proud Mode", 2),
            ])),
        catalog_field("bonus_level", "Bonus level", 0x2608, Storage::U8)
            .min(0)
            .max(50),
    ];
    stored_checksum(
        &mut game,
        "the Kingdom Hearts II checksum is invalid".into(),
        None,
        at(CHECKSUM_OFFSET, Storage::U32Le),
        |bytes| i64::from(checksum(bytes)),
    );
    build(vec![game], BTreeMap::new(), true)
}
