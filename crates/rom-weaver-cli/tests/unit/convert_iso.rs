use super::*;

fn raw_sector(mode: u8, submode: u8) -> Vec<u8> {
    let mut sector = vec![0xEE; 2352];
    sector[..12].copy_from_slice(&SECTOR_SYNC);
    sector[15] = mode;
    sector[18] = submode;
    sector
}

#[test]
fn a_sector_gives_up_its_user_data_or_says_why_not() {
    let mode1 = raw_sector(1, 0x20);
    assert_eq!(
        sector_payload(SectorFormat::MODE1_2352, &mode1).expect("mode 1"),
        &mode1[16..2064]
    );
    let form1 = raw_sector(2, 0x08);
    assert_eq!(
        sector_payload(SectorFormat::MODE2_FORM1_2352, &form1).expect("form 1"),
        &form1[24..2072]
    );
    assert!(sector_payload(SectorFormat::MODE2_FORM1_2352, &raw_sector(2, 0x28)).is_err());
    assert!(sector_payload(SectorFormat::MODE1_2352, &form1).is_err());
    assert!(sector_payload(SectorFormat::MODE1_2352, &[0; 2352]).is_err());
    // A 2336-byte sector starts at the subheader.
    let short = &form1[16..];
    assert_eq!(
        sector_payload(SectorFormat::MODE2_2336, short).expect("2336"),
        &form1[24..2072]
    );
    assert!(sector_payload(SectorFormat::MODE2_2336, &raw_sector(2, 0x20)[16..]).is_err());
}

#[test]
fn a_cue_must_hold_one_whole_data_track_from_its_start() {
    let dir = assert_fs::TempDir::new().expect("temp dir");
    let bin = dir.path().join("a.bin");
    let cue = dir.path().join("a.cue");
    fs::write(&bin, vec![0; 2352 * 2]).expect("bin");
    let check = |body: &str| {
        fs::write(&cue, format!("FILE \"a.bin\" BINARY\n{body}")).expect("cue");
        iso_track(&cue)
    };
    let track = check("TRACK 01 MODE1/2352\nINDEX 01 00:00:00\n").expect("track");
    assert_eq!(
        track,
        Some(IsoTrack {
            path: bin.clone(),
            format: SectorFormat::MODE1_2352
        })
    );
    for (body, reason) in [
        ("TRACK 01 AUDIO\nINDEX 01 00:00:00\n", "not data"),
        (
            "TRACK 01 MODE1/2352\nINDEX 00 00:00:00\nINDEX 01 00:02:00\n",
            "pregap",
        ),
        ("TRACK 01 MODE1/2048\nINDEX 01 00:00:00\n", "whole number"),
        (
            "TRACK 01 MODE1/2352\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nINDEX 01 00:00:01\n",
            "2 tracks",
        ),
    ] {
        let error = check(body).expect_err(reason).to_string();
        assert!(error.contains(reason), "{error}");
    }
}
