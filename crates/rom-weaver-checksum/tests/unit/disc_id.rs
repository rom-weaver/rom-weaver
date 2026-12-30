use super::*;
use crc16::{CCITT_FALSE, State};

const AUDIO: [u8; RAW_SECTOR_BYTES] = [0x5a; RAW_SECTOR_BYTES];

/// A raw data sector. Sector 16 holds a volume descriptor when `volume` is set.
fn data_sector(lba: u32, volume: Option<u32>, mode2: bool) -> Vec<u8> {
    let mut sector = vec![0; RAW_SECTOR_BYTES];
    sector[..12].copy_from_slice(&CD_SYNC);
    sector[15] = if mode2 { 2 } else { 1 };
    let data = if mode2 { 24 } else { 16 };
    sector[data..data + 4].copy_from_slice(&lba.to_be_bytes());
    if let (DISC_ID_VOLUME_SECTOR, Some(volume)) = (lba, volume) {
        sector[data + 1..data + 6].copy_from_slice(b"CD001");
        sector[data + 80..data + 84].copy_from_slice(&volume.to_le_bytes());
    }
    sector
}

fn data_track(sectors: u32, volume: Option<u32>) -> Vec<u8> {
    (0..sectors)
        .flat_map(|lba| data_sector(lba, volume, true))
        .collect()
}

fn disc_id(image: &[u8]) -> Option<String> {
    let mut hasher = DiscIdHasher::new();
    hasher.update(image);
    hasher.finalize()
}

fn expected_disc_id(track: &[u8]) -> String {
    disc_id_from_hunk_crcs(track.chunks(RAW_SECTOR_BYTES * 8).map(|sectors| {
        let hunk = sectors
            .chunks(RAW_SECTOR_BYTES)
            .flat_map(|sector| [sector, &[0; 96]].concat())
            .collect::<Vec<_>>();
        assert_eq!(hunk.len(), DISC_ID_HUNK_BYTES as usize);
        State::<CCITT_FALSE>::calculate(&hunk)
    }))
}

#[test]
fn hunk_crc_matches_the_reference_at_every_length() {
    let bytes = (0..700_u32)
        .map(|index| (index * 31 % 253) as u8)
        .collect::<Vec<_>>();
    for len in [0, 1, 15, 16, 17, 31, 32, 96, 699, 700] {
        assert_eq!(
            HUNK_CRC.checksum(&bytes[..len]),
            State::<CCITT_FALSE>::calculate(&bytes[..len]),
            "{len} bytes"
        );
    }
}

#[test]
fn id_is_the_sha1_of_the_crcs_a_chd_stores() {
    let image = data_track(24, None);
    assert_eq!(disc_id(&image), Some(expected_disc_id(&image)));
}

#[test]
fn id_does_not_depend_on_chunk_sizes() {
    let image = data_track(41, Some(40));
    let whole = disc_id(&image);
    assert!(whole.is_some());
    for size in [1, 11, 2351, 2352, 2353, 40_000] {
        let mut hasher = DiscIdHasher::new();
        for chunk in image.chunks(size) {
            hasher.update(chunk);
        }
        assert_eq!(hasher.finalize(), whole, "{size}-byte chunks");
    }
}

#[test]
fn id_ignores_audio_tracks_and_sectors_after_the_volume() {
    let volume = Some(40);
    let track = data_track(40, volume);
    let id = disc_id(&track);
    assert_eq!(id, Some(expected_disc_id(&track)));
    // The track runs past its volume, as a PlayStation postgap does.
    assert_eq!(disc_id(&data_track(47, volume)), id);
    assert_eq!(disc_id(&data_track(48, volume)), id);
    assert_eq!(
        disc_id(&[data_track(40, volume), AUDIO.repeat(30)].concat()),
        id
    );
    // Some discs count their audio tracks in the volume size.
    let long_volume = Some(400);
    assert_eq!(
        disc_id(&[data_track(40, long_volume), AUDIO.repeat(30)].concat()),
        disc_id(&data_track(40, long_volume))
    );
    // A volume smaller than the minimum is not believed, so the whole track is hashed.
    let short_volume_track = data_track(40, Some(23));
    assert_eq!(
        disc_id(&short_volume_track),
        Some(expected_disc_id(&short_volume_track))
    );
}

#[test]
fn id_changes_with_any_covered_byte() {
    let image = data_track(40, Some(40));
    let id = disc_id(&image);
    for offset in [30, 20 * RAW_SECTOR_BYTES + 99, 40 * RAW_SECTOR_BYTES - 1] {
        let mut patched = image.clone();
        patched[offset] ^= 1;
        assert_ne!(disc_id(&patched), id, "byte {offset}");
    }
}

#[test]
fn volume_size_is_read_from_mode_1_and_mode_2_sectors() {
    for mode2 in [false, true] {
        assert_eq!(
            raw_volume_sectors(&data_sector(16, Some(1234), mode2)),
            Some(1234)
        );
        assert_eq!(raw_volume_sectors(&data_sector(16, None, mode2)), None);
    }
    assert_eq!(raw_volume_sectors(&AUDIO), None);
    assert_eq!(
        raw_volume_sectors(&data_sector(16, Some(1234), true)[..100]),
        None
    );
}

#[test]
fn covered_hunks_stop_at_the_volume_or_the_track() {
    assert_eq!(disc_id_hunks(100, Some(50)), Some(6));
    assert_eq!(disc_id_hunks(50, Some(100)), Some(6));
    assert_eq!(disc_id_hunks(50, None), Some(6));
    // A volume shorter than 24 sectors ends before a whole hunk follows its descriptor.
    assert_eq!(disc_id_hunks(50, Some(23)), Some(6));
    assert_eq!(disc_id_hunks(24, Some(24)), Some(3));
    assert_eq!(disc_id_hunks(23, None), None);
}

#[test]
fn images_that_are_not_raw_cd_data_have_no_id() {
    assert_eq!(disc_id(b""), None);
    assert_eq!(disc_id(&AUDIO.repeat(100)), None);
    assert_eq!(disc_id(&vec![0; 2048 * 100]), None);
    assert_eq!(disc_id(&data_track(23, None)), None);
}

#[test]
fn hashing_adds_the_id_only_for_a_cd_image() {
    let algorithms = ["sha1", DISC_ID_ALGORITHM].map(String::from);
    let digest = |image: &[u8], name: &str| {
        let mut engine =
            crate::StreamingVariantChecksums::new(&algorithms, image.len() as u64, Some(name), 4)
                .expect("engine");
        for chunk in image.chunks(100_000) {
            engine.update(chunk).expect("update");
        }
        engine.finalize().expect("finalize").rows
    };
    let image = data_track(200, Some(190));
    let rows = digest(&image, "disc.bin");
    assert_eq!(rows.len(), 1);
    assert_eq!(
        rows[0].checksums.get(DISC_ID_ALGORITHM),
        disc_id(&image).as_ref()
    );
    assert_eq!(rows[0].checksums.len(), 2);

    // An iNES ROM also has a header-removed row, and neither row carries a disc ID.
    let mut nes = b"NES\x1a\x02\x01".to_vec();
    nes.resize(16 + 40_960, 7);
    let rows = digest(&nes, "game.nes");
    assert_eq!(rows.len(), 2);
    for row in rows {
        assert_eq!(row.checksums.keys().collect::<Vec<_>>(), ["sha1"]);
    }
}

#[test]
fn requesting_only_a_disc_id_streams_nothing_for_a_cartridge() {
    let algorithms = [DISC_ID_ALGORITHM.to_string()];
    let mut nes = b"NES\x1a\x02\x01".to_vec();
    nes.resize(16 + 40_960, 7);
    let mut engine =
        crate::StreamingVariantChecksums::new(&algorithms, nes.len() as u64, Some("game.nes"), 4)
            .expect("engine");
    engine.update(&nes).expect("update");
    let output = engine.finalize().expect("finalize");
    assert!(output.rows.is_empty(), "{:?}", output.rows);
}
