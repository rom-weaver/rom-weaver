//! Unit coverage for the streamed ZIP snapshot (`src/libarchive/read.rs`).

use super::*;

/// A ZIP local header for `name` with `extra` bytes of extra field.
fn local_header(name: &str, extra: usize) -> Vec<u8> {
    let mut header = b"PK\x03\x04".to_vec();
    header.resize(26, 0);
    header.extend((name.len() as u16).to_le_bytes());
    header.extend((extra as u16).to_le_bytes());
    header.extend(name.as_bytes());
    header.resize(header.len() + extra, 0xEE);
    header
}

#[test]
fn a_local_header_is_found_by_its_name_and_extra_field() {
    for extra in [0, 9] {
        let header = local_header("game.bin", extra);
        let mut tail = vec![0x5A; 12];
        tail.extend(&header);
        let end = 100 + tail.len() as i64;
        let data = StreamCallbackData {
            reader: &mut io::empty(),
            buffer: Vec::new(),
            bytes: end as u64,
            tail: tail.into(),
        };
        assert_eq!(
            data.zip_header_offset(100, end, "game.bin"),
            Some(112),
            "{extra} extra bytes"
        );
        assert_eq!(data.zip_header_offset(100, end, "game.sav"), None);
        assert_eq!(data.zip_header_offset(100, end - 1, "game.bin"), None);
        assert_eq!(data.zip_header_offset(113, end, "game.bin"), None);
    }
}
