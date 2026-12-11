use super::*;

// Expected values were computed with Python hashlib over the byte ranges
// rcheevos hashes, not with this implementation.
const BODY_MD5: &str = "239c55b0c6dcac81344234ca75b93e54";
const N64_Z64_MD5: &str = "0b528c3a82ffdcf836800f61e7990bf2";
const NDS_MD5: &str = "234653c0537d8a635142630fe5c5e45a";
const NDS_SHORT_ICON_MD5: &str = "65c40f0f06e5b329d1f28d75236b3ac0";

fn body() -> Vec<u8> {
    (0..0x4000usize)
        .map(|i| ((i * 7 + 3) & 0xff) as u8)
        .collect()
}

fn with_header(header: &[u8], len: usize) -> Vec<u8> {
    let mut out = header.to_vec();
    out.resize(len, 0);
    out.extend(body());
    out
}

#[test]
fn headerless_whole_file_consoles_hash_the_input() {
    for name in [
        platform::GAME_BOY,
        platform::GAME_BOY_COLOR,
        platform::GBA,
        platform::GENESIS,
        platform::MASTER_SYSTEM,
        platform::GAME_GEAR,
        platform::NEO_GEO_POCKET,
        platform::NEO_GEO_POCKET_COLOR,
        platform::NES,
        platform::FDS,
        platform::SNES,
        platform::LYNX,
        platform::ATARI_7800,
        platform::PCE,
    ] {
        assert_eq!(
            ra_hash_cartridge(name, &body()).as_deref(),
            Some(BODY_MD5),
            "{name}"
        );
    }
}

#[test]
fn nes_and_fds_headers_are_stripped() {
    assert_eq!(
        ra_hash_cartridge(platform::NES, &with_header(b"NES\x1a", 16)).as_deref(),
        Some(BODY_MD5)
    );
    assert_eq!(
        ra_hash_cartridge(platform::FDS, &with_header(b"FDS\x1a", 16)).as_deref(),
        Some(BODY_MD5)
    );
}

#[test]
fn snes_copier_header_is_stripped() {
    assert_eq!(
        ra_hash_cartridge(platform::SNES, &with_header(&[], 512)).as_deref(),
        Some(BODY_MD5)
    );
}

#[test]
fn lynx_and_7800_headers_are_stripped() {
    assert_eq!(
        ra_hash_cartridge(platform::LYNX, &with_header(b"LYNX\0", 64)).as_deref(),
        Some(BODY_MD5)
    );
    assert_eq!(
        ra_hash_cartridge(platform::ATARI_7800, &with_header(b"\x01ATARI7800", 128)).as_deref(),
        Some(BODY_MD5)
    );
}

#[test]
fn pce_header_is_stripped() {
    assert_eq!(
        ra_hash_cartridge(platform::PCE, &with_header(&[], 512)).as_deref(),
        Some(BODY_MD5)
    );
}

#[test]
fn n64_byte_orders_normalise_to_z64() {
    let mut z64 = body();
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    let mut v64 = z64.clone();
    for pair in v64.chunks_exact_mut(2) {
        pair.swap(0, 1);
    }
    let mut n64 = z64.clone();
    for word in n64.chunks_exact_mut(4) {
        word.reverse();
    }
    assert_eq!(v64[0], 0x37);
    assert_eq!(n64[0], 0x40);
    for image in [&z64, &v64, &n64] {
        assert_eq!(
            ra_hash_cartridge(platform::N64, image).as_deref(),
            Some(N64_Z64_MD5)
        );
    }
}

/// rcheevos swaps the last partial N64 block in whole 4-byte words of a reused buffer.
/// So a 2-byte v64 tail is swapped, not left raw. Python hashlib gave the expected values.
fn n64_partial_tail_image(len: usize) -> Vec<u8> {
    let mut z64: Vec<u8> = (0..len).map(|i| ((i * 13 + 5) & 0xff) as u8).collect();
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    z64
}

#[test]
fn n64_v64_swaps_trailing_partial_word() {
    let z64 = n64_partial_tail_image(0x1_0002);
    let mut v64 = z64.clone();
    for pair in v64.chunks_exact_mut(2) {
        pair.swap(0, 1);
    }
    assert_eq!(v64[0], 0x37);
    assert_eq!(
        ra_hash_cartridge(platform::N64, &v64).as_deref(),
        Some("24519cd091771f44c98472f61f9eae41")
    );
}

#[test]
fn n64_n64_order_tail_reuses_previous_block_bytes_like_rcheevos() {
    let z64 = n64_partial_tail_image(0x1_0002);
    let mut n64 = z64.clone();
    for word in n64[..0x1_0000].chunks_exact_mut(4) {
        word.reverse();
    }
    assert_eq!(n64[0], 0x40);
    assert_eq!(
        ra_hash_cartridge(platform::N64, &n64).as_deref(),
        Some("d155662612210dbc65f26d2886b41c1c")
    );
}

#[test]
fn n64_rejects_unknown_first_byte_and_empty() {
    assert_eq!(ra_hash_cartridge(platform::N64, &body()), None);
    assert_eq!(ra_hash_cartridge(platform::N64, &[]), None);
}

fn nds_image(len: usize) -> Vec<u8> {
    let mut rom: Vec<u8> = (0..len).map(|i| ((i * 7 + 3) & 0xff) as u8).collect();
    for (offset, value) in [
        (0x20, 0x200u32),
        (0x2C, 0x100),
        (0x30, 0x300),
        (0x3C, 0x80),
        (0x68, 0x400),
    ] {
        rom[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }
    rom
}

#[test]
fn nds_hashes_header_code_and_icon() {
    assert_eq!(
        ra_hash_cartridge(platform::NDS, &nds_image(0xE00)).as_deref(),
        Some(NDS_MD5)
    );
}

#[test]
fn nds_supercard_header_is_ignored() {
    let mut header = vec![0u8; 512];
    header[..4].copy_from_slice(&[0x2E, 0, 0, 0xEA]);
    header[0xB0..0xB4].copy_from_slice(&[0x44, 0x46, 0x96, 0]);
    header.extend(nds_image(0xE00));
    assert_eq!(
        ra_hash_cartridge(platform::NDS, &header).as_deref(),
        Some(NDS_MD5)
    );
}

#[test]
fn nds_short_icon_block_is_zero_padded() {
    assert_eq!(
        ra_hash_cartridge(platform::NDS, &nds_image(0x410)).as_deref(),
        Some(NDS_SHORT_ICON_MD5)
    );
}

#[test]
fn nds_truncated_input_is_none() {
    assert_eq!(ra_hash_cartridge(platform::NDS, &[0u8; 100]), None);
}

#[test]
fn unsupported_platform_is_none() {
    assert_eq!(ra_hash_cartridge(platform::PS1, &body()), None);
    assert_eq!(ra_hash_cartridge("nonsense", &body()), None);
}

// Hashes below come from Python hashlib over the explicit bytes rcheevos hashes.
const HEADER_ONLY_CASES: [(&str, &[u8], usize, &str); 3] = [
    (
        platform::NES,
        b"NES\x1a",
        16,
        "8751db7637d81c6d2b7dcdc2b6e8c455",
    ),
    (
        platform::LYNX,
        b"LYNX\0",
        64,
        "a6684f8dc16180ca480a5d40420e567e",
    ),
    (
        platform::ATARI_7800,
        b"\x01ATARI7800",
        128,
        "4e5066ab2bdf455c5801b4835199300e",
    ),
];

#[test]
fn header_only_files_are_hashed_whole_not_stripped_to_nothing() {
    for (name, magic, len, expected) in HEADER_ONLY_CASES {
        let mut image = magic.to_vec();
        image.resize(len, 0);
        assert_eq!(
            ra_hash_cartridge(name, &image).as_deref(),
            Some(expected),
            "{name}"
        );
    }
}

const NDS_CAP_BYTES: u32 = 16 * 1024 * 1024;

/// Hashes a synthetic NDS whose ARM9 and ARM7 sizes are given; code regions read as zeros.
fn nds_with_code_sizes(arm9_size: u32, arm7_size: u32) -> Option<String> {
    let mut header = vec![0u8; 512];
    for (offset, value) in [
        (0x20, 0x200u32),
        (0x2C, arm9_size),
        (0x30, 0x300),
        (0x3C, arm7_size),
        (0x68, 0x400),
    ] {
        header[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }
    hash_nds(&mut |offset, len| {
        Some(if offset == 0 {
            header[..len].to_vec()
        } else {
            vec![0; len]
        })
    })
}

#[test]
fn nds_code_total_of_exactly_16_mib_is_hashed() {
    assert_eq!(
        nds_with_code_sizes(NDS_CAP_BYTES / 2, NDS_CAP_BYTES / 2).as_deref(),
        Some("74caf77061cad93140a089459c900226")
    );
}

#[test]
fn nds_code_total_over_16_mib_is_rejected() {
    for (arm9, arm7) in [
        (NDS_CAP_BYTES + 1, 0),
        (0, NDS_CAP_BYTES + 1),
        (NDS_CAP_BYTES / 2 + 1, NDS_CAP_BYTES / 2 + 1),
    ] {
        assert_eq!(nds_with_code_sizes(arm9, arm7), None, "{arm9} + {arm7}");
    }
}

#[test]
fn nds_header_cut_after_the_hashed_fields_is_none() {
    let mut supercard = vec![0u8; 512];
    supercard[..4].copy_from_slice(&[0x2E, 0, 0, 0xEA]);
    supercard[0xB0..0xB4].copy_from_slice(&[0x44, 0x46, 0x96, 0]);
    supercard.extend([0u8; 400]);
    assert_eq!(ra_hash_cartridge(platform::NDS, &[0u8; 400]), None);
    assert_eq!(ra_hash_cartridge(platform::NDS, &supercard), None);
}

#[test]
fn nds_needs_both_supercard_markers_to_skip_a_header() {
    let mut first_only = nds_image(0xE00);
    first_only[..4].copy_from_slice(&[0x2E, 0, 0, 0xEA]);
    let mut second_only = nds_image(0xE00);
    second_only[0xB0..0xB4].copy_from_slice(&[0x44, 0x46, 0x96, 0]);
    assert_eq!(
        ra_hash_cartridge(platform::NDS, &first_only).as_deref(),
        Some("050975f710045137fbd67e236019a689")
    );
    assert_eq!(
        ra_hash_cartridge(platform::NDS, &second_only).as_deref(),
        Some("0b0aebf6b1f9cffe818d0b060bc60a5e")
    );
}

#[test]
fn headered_nes_hash_ends_at_the_64_mib_file_buffer() {
    const MIB64: usize = 64 * 1024 * 1024;
    // MD5 of MIB64 - 16 zero bytes (Python hashlib): rcheevos hashes buf[16..64 MiB].
    const EXPECTED: &str = "a7c1d95c223911f64cc2cc4ce0b750ae";
    let mut image = vec![0_u8; MIB64 + 100];
    image[..4].copy_from_slice(b"NES\x1a");
    image[MIB64 + 8] = 0xff;
    assert_eq!(
        ra_hash_cartridge(platform::NES, &image).as_deref(),
        Some(EXPECTED)
    );
    assert_eq!(cartridge_hash_prefix_bytes(platform::NES), Some(MIB64));
    assert_eq!(
        ra_hash_cartridge(platform::NES, &image[..MIB64]).as_deref(),
        Some(EXPECTED)
    );
}

#[test]
fn snes_header_test_uses_the_64_mib_capped_buffer() {
    const MIB64: usize = 64 * 1024 * 1024;
    // rcheevos tests the capped buffer: 64 MiB is bank-aligned, so no header is stripped.
    let image = vec![0_u8; MIB64 + 512];
    assert_eq!(
        ra_hash_cartridge(platform::SNES, &image).as_deref(),
        Some("7f614da9329cd3aebf59b91aadc30bf0")
    );
    assert_eq!(cartridge_hash_prefix_bytes(platform::SNES), Some(MIB64));
}
