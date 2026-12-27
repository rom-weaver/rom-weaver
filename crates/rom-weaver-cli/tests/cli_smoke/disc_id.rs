use super::shared::*;
use std::path::Path;

const RAW_SECTOR: usize = 2352;

/// A PlayStation data track of raw mode 2 sectors whose ISO volume has `volume` sectors.
fn data_track(sectors: usize, volume: u32) -> Vec<u8> {
    let mut track = vec![0; sectors * RAW_SECTOR];
    for (lba, sector) in track.chunks_mut(RAW_SECTOR).enumerate() {
        sector[1..11].fill(0xff);
        sector[15] = 2;
        for (index, byte) in sector[24..24 + 2048].iter_mut().enumerate() {
            // Sectors 40 to 71 repeat, so the CHD stores some hunks as copies of an earlier one.
            *byte = (index * 7 + if (40..72).contains(&lba) { 0 } else { lba }) as u8;
        }
        if lba == 16 {
            sector[24..24 + 2048].fill(0);
            sector[24..32].copy_from_slice(b"\x01CD001\x01\0");
            sector[32..43].copy_from_slice(b"PLAYSTATION");
            sector[24 + 80..24 + 84].copy_from_slice(&volume.to_le_bytes());
        }
    }
    track
}

fn audio_track(sectors: usize) -> Vec<u8> {
    (0..sectors * RAW_SECTOR)
        .map(|index| (index % 249 + 1) as u8)
        .collect()
}

fn path(path: &Path) -> &str {
    path.to_str().expect("utf-8 path")
}

fn probe_details(input: &Path) -> serde_json::Value {
    let output = command_stdout(&["probe", "-i", path(input), "--disc-id", "--jsonl"], 0);
    parse_single_json_line(&output)["details"].clone()
}

fn ingest_checksums(input: &Path, name: &str) -> serde_json::Value {
    let temp = setup_temp_dir();
    let output = command_stdout(
        &[
            "ingest",
            "-i",
            path(input),
            "-o",
            path(temp.path()),
            "--checksum",
            "sha1,disc-id",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    json["details"]["ingest"]["assets"]
        .as_array()
        .expect("assets")
        .iter()
        .find(|asset| asset["file_name"] == name)
        .unwrap_or_else(|| panic!("no {name} in {json}"))["checksums"]
        .clone()
}

fn compress(input: &Path, output: &Path, extra: &[&str]) {
    let args = [
        &["compress", "--input", path(input), "--output", path(output)],
        extra,
    ]
    .concat();
    command_stdout(&args, 0);
}

#[test]
fn a_cd_has_one_disc_id_as_a_track_a_merged_bin_a_chd_and_an_archive() {
    let temp = setup_temp_dir();
    // The track lengths are not multiples of 4, so the CHD pads them.
    let data = data_track(203, 190);
    let audio = audio_track(303);
    let track = temp.child("disc (Track 1).bin");
    let merged = temp.child("merged.bin");
    fs::write(track.path(), &data).expect("track 1");
    fs::write(temp.child("disc (Track 2).bin").path(), &audio).expect("track 2");
    fs::write(merged.path(), [data, audio].concat()).expect("merged");
    let cue = temp.child("disc.cue");
    fs::write(
        cue.path(),
        "FILE \"disc (Track 1).bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n\
         FILE \"disc (Track 2).bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:02:00\n",
    )
    .expect("cue");

    let track_sums = ingest_checksums(track.path(), "disc (Track 1).bin");
    let merged_sums = ingest_checksums(merged.path(), "merged.bin");
    let id = track_sums["disc-id"].clone();
    assert_eq!(id.as_str().map(str::len), Some(40));
    assert_eq!(merged_sums["disc-id"], id);
    assert_ne!(merged_sums["sha1"], track_sums["sha1"]);

    for codec in ["cdlz", "cdzl", "cdzs"] {
        let chd = temp.child(format!("{codec}.chd"));
        compress(cue.path(), chd.path(), &["--codec", codec]);
        assert_eq!(probe_details(chd.path())["disc_id"], id, "{codec}");
    }

    let zip = temp.child("merged.zip");
    compress(merged.path(), zip.path(), &[]);
    assert_eq!(ingest_checksums(zip.path(), "merged.bin")["disc-id"], id);
}

#[test]
fn a_patched_disc_has_another_disc_id_in_a_chd() {
    let temp = setup_temp_dir();
    let mut data = data_track(203, 190);
    let mut ids = Vec::new();
    for name in ["original", "patched"] {
        let bin = temp.child(format!("{name}.bin"));
        let cue = temp.child(format!("{name}.cue"));
        let chd = temp.child(format!("{name}.chd"));
        fs::write(bin.path(), &data).expect("bin");
        fs::write(
            cue.path(),
            format!("FILE \"{name}.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n"),
        )
        .expect("cue");
        compress(cue.path(), chd.path(), &[]);
        ids.push(probe_details(chd.path())["disc_id"].clone());
        data[150 * RAW_SECTOR + 700] ^= 1;
    }
    assert!(ids[0].is_string() && ids[1].is_string());
    assert_ne!(ids[0], ids[1]);
}

#[test]
fn a_disc_extracted_from_a_pbp_keeps_its_disc_id() {
    let temp = setup_temp_dir();
    let data = data_track(192, 190);
    let bin = temp.child("disc.bin");
    fs::write(bin.path(), &data).expect("bin");
    let pbp = temp.child("disc.pbp");
    fs::write(
        pbp.path(),
        build_test_pbp_fixture(vec![("SLUS99999", data)]),
    )
    .expect("pbp");
    let id = ingest_checksums(bin.path(), "disc.bin")["disc-id"].clone();
    assert!(id.is_string());
    assert_eq!(ingest_checksums(pbp.path(), "disc.bin")["disc-id"], id);
}

#[test]
fn a_disc_without_one_id_for_every_container_reports_none() {
    let temp = setup_temp_dir();
    let data = data_track(203, 190);
    let bin = temp.child("disc.bin");
    let cue = temp.child("disc.cue");
    fs::write(bin.path(), &data).expect("bin");
    fs::write(
        cue.path(),
        "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");

    // An uncompressed CHD has no hunk CRCs, and a DVD CHD already carries the SHA-1 of its ISO.
    let uncompressed = temp.child("uncompressed.chd");
    compress(cue.path(), uncompressed.path(), &["--codec", "store"]);
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), vec![3; 2048 * 64]).expect("iso");
    let dvd = temp.child("dvd.chd");
    compress(iso.path(), dvd.path(), &["--format", "chd-dvd"]);
    for chd in [&uncompressed, &dvd] {
        let details = probe_details(chd.path());
        assert!(details["chd"]["raw_sha1"].is_string());
        assert!(details.get("disc_id").is_none());
    }
    assert_eq!(
        probe_details(dvd.path())["chd"]["raw_sha1"],
        checksum_value(iso.path(), "sha1")
    );
}

#[test]
fn a_gamecube_disc_has_one_disc_id_as_an_iso_an_rvz_and_an_archive() {
    let temp = setup_temp_dir();
    let iso = temp.child("disc.iso");
    let rvz = temp.child("disc.rvz");
    fs::write(iso.path(), build_test_gamecube_iso(3 * 1024 * 1024)).expect("iso");
    compress(iso.path(), rvz.path(), &[]);
    let id = probe_details(iso.path())["disc_id"].clone();
    assert_eq!(id.as_str().map(str::len), Some(40));
    assert_eq!(probe_details(rvz.path())["disc_id"], id);
    for (input, name) in [(&iso, "iso.zip"), (&rvz, "rvz.zip")] {
        let zip = temp.child(name);
        compress(input.path(), zip.path(), &[]);
        assert_eq!(ingest_checksums(zip.path(), "disc.iso")["disc-id"], id);
    }
}

#[test]
fn an_archived_gamecube_disc_gets_no_disc_id_unless_it_is_requested() {
    let temp = setup_temp_dir();
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), build_test_gamecube_iso(3 * 1024 * 1024)).expect("iso");
    let zip = temp.child("disc.zip");
    compress(iso.path(), zip.path(), &[]);
    let output = temp.child("out");
    let args = ["ingest", "-i", path(zip.path()), "-o", path(output.path())];
    let stdout = command_stdout(&[&args[..], &["--checksum", "sha1", "--jsonl"]].concat(), 0);
    let json = parse_single_json_line(&stdout);
    let asset = &json["details"]["ingest"]["assets"][0];
    assert_eq!(asset["platform"], "Nintendo GameCube");
    assert!(asset["checksums"]["sha1"].is_string(), "{asset}");
    assert!(asset["checksums"]["disc-id"].is_null(), "{asset}");
}
