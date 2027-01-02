use super::shared::*;

use rom_weaver_checksum::identify_catalog::IdentifySource;
use rom_weaver_checksum::identify_pack_types::{
    PackComponent, PackComponentRole, PackGame, UpstreamSource,
};

fn crc32_of(bytes: &[u8]) -> u32 {
    let mut crc = flate2::Crc::new();
    crc.update(bytes);
    crc.sum()
}

fn component_json(
    ordinal: u32,
    size: u64,
    crc32: Option<&str>,
    required: bool,
    discriminating: bool,
) -> Value {
    let mut value = serde_json::json!({
        "role": "primary_payload",
        "ordinal": ordinal,
        "size": size,
        "required": required,
        "discriminating": discriminating,
    });
    if let Some(crc32) = crc32 {
        value["crc32"] = serde_json::json!(crc32);
    }
    value
}

/// Build an RWFP1 pack for one platform. Every discriminating component with a
/// crc32 and a size is routed.
pub(crate) fn pack_v1(platform: &str, profile: &str, games: &[(&str, Vec<Value>)]) -> Vec<u8> {
    let v1_games = games
        .iter()
        .map(|(name, components)| PackGame {
            name: (*name).to_string(),
            platform: platform.to_string(),
            source: IdentifySource::Redump,
            upstream_source: UpstreamSource::Redump,
            provenance: Vec::new(),
            legacy_variant: false,
            dump_tags: Vec::new(),
            alternate_names: Vec::new(),
            game_id: None,
            region: None,
            language: None,
            disc_number: None,
            revision: None,
            parent: None,
            components: components
                .iter()
                .enumerate()
                .map(|(ordinal, component)| PackComponent {
                    role: component
                        .get("role")
                        .cloned()
                        .map(serde_json::from_value)
                        .transpose()
                        .expect("component role")
                        .unwrap_or(PackComponentRole::PrimaryPayload),
                    ordinal: ordinal as u32,
                    hash_scope: component
                        .get("hashScope")
                        .and_then(Value::as_str)
                        .unwrap_or("full_file")
                        .to_string(),
                    filename: component
                        .get("filename")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    size: component["size"].as_u64().unwrap_or(0),
                    crc32: component["crc32"].as_str().map(str::to_owned),
                    md5: None,
                    sha1: None,
                    sha256: None,
                    required: component["required"].as_bool().unwrap_or(true),
                    discriminating: component["discriminating"].as_bool().unwrap_or(false),
                    track: component
                        .get("track")
                        .and_then(Value::as_u64)
                        .map(|x| x as u32),
                    session: component
                        .get("session")
                        .and_then(Value::as_u64)
                        .map(|x| x as u32),
                })
                .collect(),
        })
        .collect();
    rom_weaver_checksum::identify_pack_v1::encode(
        platform,
        IdentifySource::Redump,
        profile,
        &serde_json::json!([]),
        v1_games,
    )
    .expect("RWFP1 pack")
}

fn catalog_json(platforms: &[(&str, &[&str], &str, &str)]) -> Vec<u8> {
    let entries: Vec<Value> = platforms
        .iter()
        .map(|(canonical, aliases, slug, profile)| {
            serde_json::json!({
                "canonicalPlatform": canonical,
                "aliases": aliases,
                "source": "redump",
                "mediaProfiles": [profile],
                "packSlug": slug,
                "packFormat": "RWFP1",
                "canonicalizationVersion": 1,
            })
        })
        .collect();
    serde_json::to_vec_pretty(&serde_json::json!({
        "format": "rom-weaver-identify-catalog-v1",
        "platforms": entries,
    }))
    .unwrap()
}

// ---------------------------------------------------------------------------
// Minimal STORE-only zip writer for Redump DAT fixtures.
// ---------------------------------------------------------------------------

fn store_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();
    for (name, data) in entries {
        let crc = crc32_of(data);
        let offset = out.len() as u32;
        out.extend_from_slice(b"PK\x03\x04");
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(name.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(data);

        central.extend_from_slice(b"PK\x01\x02");
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&(data.len() as u32).to_le_bytes());
        central.extend_from_slice(&(data.len() as u32).to_le_bytes());
        central.extend_from_slice(&(name.len() as u16).to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name.as_bytes());
    }
    let central_offset = out.len() as u32;
    out.extend_from_slice(&central);
    out.extend_from_slice(b"PK\x05\x06");
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&(central.len() as u32).to_le_bytes());
    out.extend_from_slice(&central_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/// One temp database dir with a Sony PlayStation catalog entry and (when
/// `with_pack`) a matching one-game pack for `payload`.
fn playstation_database(temp: &TempDir, payload: &[u8], with_pack: bool) -> PathBuf {
    let dir = temp.child("identify-db").path().to_path_buf();
    fs::create_dir_all(&dir).expect("database dir");
    fs::write(
        dir.join("catalog.json"),
        catalog_json(&[(
            "Sony PlayStation",
            &["psx", "ps1", "ps"],
            "sony-playstation",
            "nointro-single-image-v1",
        )]),
    )
    .expect("catalog fixture");
    if with_pack {
        let crc = format!("{:08x}", crc32_of(payload));
        let pack = pack_v1(
            "Sony PlayStation",
            "nointro-single-image-v1",
            &[(
                "Ridge Racer (USA)",
                vec![component_json(
                    0,
                    payload.len() as u64,
                    Some(&crc),
                    true,
                    true,
                )],
            )],
        );
        fs::write(dir.join("sony-playstation.pack"), pack).expect("pack fixture");
    }
    dir
}

/// A headered dump matches an artifact pack keyed on the headerless bytes:
/// the remove-header checksum variant queries the pack with the stripped
/// size, and the reported variant names the transform that matched.
#[test]
fn identify_matches_headered_rom_against_artifact_pack_via_remove_header() {
    let temp = setup_temp_dir();
    let payload: Vec<u8> = (0..64u32).map(|index| (index % 251) as u8).collect();
    let rom = temp.child("headered.nes");
    fs::write(rom.path(), with_nes_header(&payload)).expect("ROM fixture");
    let crc = format!("{:08x}", crc32_of(&payload));
    let pack = pack_v1(
        "Nintendo Entertainment System",
        "libretro-clrmamepro-v1",
        &[(
            "Headerless Quest (USA)",
            vec![component_json(
                0,
                payload.len() as u64,
                Some(&crc),
                true,
                true,
            )],
        )],
    );
    fs::write(temp.child("nes.pack").path(), pack).expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            rom.path().to_str().expect("ROM path"),
            "--database",
            temp.child("nes.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];
    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Headerless Quest (USA)");
    assert_eq!(identify["matches"][0]["variant"], "remove-header");
}

#[test]
fn identify_system_alias_routes_to_an_installed_rwfp1_pack() {
    let temp = setup_temp_dir();
    let payload = b"playstation payload".to_vec();
    fs::write(temp.child("game.bin").path(), &payload).expect("ROM fixture");
    let dir = playstation_database(&temp, &payload, true);

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--system",
            "ps",
            "--database-dir",
            dir.to_str().expect("dir path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(json["status"], "succeeded");
    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Ridge Racer (USA)");
    assert_eq!(identify["matches"][0]["platform"], "Sony PlayStation");
    assert_eq!(identify["quality"], "exact");
    assert_eq!(identify["database"]["pack_format"], "RWFP1");
    assert_eq!(
        identify["database"]["canonicalization_profile"],
        "nointro-single-image-v1"
    );
    assert_eq!(
        identify["platform_candidates"][0]["platform"],
        "Sony PlayStation"
    );
    assert_eq!(
        identify["platform_candidates"][0]["evidence"]["kind"],
        "user_override"
    );
    assert_eq!(identify["evidence"]["layout_matched"], true);
}

#[test]
fn identify_matches_an_rwfp1_pack_passed_via_database() {
    let temp = setup_temp_dir();
    let payload = b"v2 explicit pack payload".to_vec();
    fs::write(temp.child("game.bin").path(), &payload).expect("ROM fixture");
    let crc = format!("{:08x}", crc32_of(&payload));
    let pack = pack_v1(
        "Test Platform",
        "nointro-single-image-v1",
        &[(
            "Explicit Game",
            vec![component_json(
                0,
                payload.len() as u64,
                Some(&crc),
                true,
                true,
            )],
        )],
    );
    fs::write(temp.child("test-v2.pack").path(), pack).expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("test-v2.pack").path().to_str().expect("pack"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Explicit Game");
    assert_eq!(identify["matches"][0]["algorithm"], "components");
    assert_eq!(identify["matches"][0]["database"], "test-v2.pack");
    assert_eq!(identify["quality"], "exact");
}

#[test]
fn ingest_matches_an_artifact_pack_using_the_payload_size() {
    let temp = setup_temp_dir();
    let payload = b"artifact pack ingest payload".to_vec();
    fs::write(temp.child("game.bin").path(), &payload).expect("ROM fixture");
    let crc = format!("{:08x}", crc32_of(&payload));
    let pack = pack_v1(
        "Test Platform",
        "nointro-single-image-v1",
        &[(
            "Artifact Ingest Game",
            vec![component_json(
                0,
                payload.len() as u64,
                Some(&crc),
                true,
                true,
            )],
        )],
    );
    fs::write(temp.child("artifact.pack").path(), pack).expect("pack fixture");

    let json = run_single_json_event(
        &[
            "ingest",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--output",
            temp.child("ingest-out").path().to_str().expect("out path"),
            "--database",
            temp.child("artifact.pack").path().to_str().expect("pack"),
            "--json",
        ],
        0,
    );
    let identification = &json["details"]["ingest"]["assets"][0]["identification"];

    assert_eq!(identification["status"], "matched");
    assert_eq!(identification["matches"][0]["name"], "Artifact Ingest Game");
    assert_eq!(identification["matches"][0]["algorithm"], "components");
    assert_eq!(identification["matches"][0]["variant"], "raw");
    assert_eq!(identification["matches"][0]["database"], "artifact.pack");
}

#[test]
#[cfg(not(feature = "bundled-identify-data"))]
fn identify_reports_database_required_for_an_uninstalled_platform() {
    let temp = setup_temp_dir();
    let payload = b"unmatched payload".to_vec();
    fs::write(temp.child("game.bin").path(), &payload).expect("ROM fixture");
    let dir = playstation_database(&temp, &payload, false);

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--system",
            "ps1",
            "--database-dir",
            dir.to_str().expect("dir path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(json["status"], "succeeded");
    assert_eq!(identify["status"], "unknown");
    assert_eq!(identify["condition"], "database_required");
    let hint = identify["hint"].as_str().expect("hint");
    assert!(hint.contains("Sony PlayStation"));
    assert!(hint.contains("this install shipped no identify database"));
    assert!(hint.contains("`rom-weaver setup`"), "{hint}");
    for flags in [vec![], vec!["--verbose"], vec!["--quiet"]] {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args([
                "identify",
                "--input",
                temp.child("game.bin").path().to_str().unwrap(),
                "--system",
                "ps1",
                "--database-dir",
                dir.to_str().unwrap(),
            ])
            .args(flags)
            .assert()
            .success()
            .get_output()
            .clone();
        let stderr = String::from_utf8(result.stderr).expect("diagnostics");
        assert!(stderr.contains(hint), "{stderr}");
        assert!(
            !String::from_utf8(result.stdout)
                .unwrap()
                .contains("--database-dir")
        );
    }
}

#[test]
fn identify_hash_reports_that_no_database_is_available() {
    let temp = setup_temp_dir();
    let result = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .env("ROM_WEAVER_DATA_DIR", temp.path())
        .args(["identify", "--hash", "00000000", "--json"])
        .assert()
        .success()
        .get_output()
        .clone();
    let json = parse_single_json_line(&result.stdout);
    let identify = &json["details"]["identify"];

    assert_eq!(identify["status"], "unknown");
    assert_eq!(identify["condition"], "database_required");
    let hint = identify["hint"].as_str().expect("hint");
    assert!(hint.contains("`rom-weaver setup`"), "{hint}");
    assert_eq!(json["label"], "no identify database is available");
}

/// A valid `rom-weaver-identify-data.tar.br`: the release tree under
/// `share/rom-weaver/identify/v1` wrapped in a Brotli-compressed tar. The
/// reader verifies every pack's size and SHA-256 against `index.json`, so the
/// fixture builds real RWFP1 packs and records their real digests.
fn identify_data_archive(platforms: &[(&str, &str)]) -> Vec<u8> {
    identify_data_archive_for_group(platforms, None, false)
}

fn identify_data_archive_for_group(
    platforms: &[(&str, &str)],
    group: Option<&str>,
    invalid_raw_hash: bool,
) -> Vec<u8> {
    let sha256 = |bytes: &[u8]| {
        let mut checksum = rom_weaver_checksum::StreamingChecksum::new(&["sha256".to_string()])
            .expect("sha256 setup")
            .expect("sha256 support");
        checksum.update(bytes).expect("sha256 update");
        checksum
            .finalize()
            .expect("sha256 finalize")
            .remove("sha256")
            .expect("sha256 result")
    };

    let mut systems = Vec::new();
    let mut catalog_entries = Vec::new();
    let mut packs = Vec::new();
    for (platform, slug) in platforms {
        let pack = pack_v1(platform, "nointro-single-image-v1", &[]);
        let mut compressed = Vec::new();
        {
            let mut encoder = brotli::CompressorWriter::new(&mut compressed, 4096, 5, 22);
            std::io::Write::write_all(&mut encoder, &pack).expect("brotli pack");
        }
        systems.push(serde_json::json!({
            "slug": slug,
            "file": format!("packs/{slug}.pack"),
            "rawBytes": pack.len(),
            "sha256": if invalid_raw_hash { "0".repeat(64) } else { sha256(&pack) },
            "brotliFile": format!("packs/{slug}.pack.br"),
            "brotliBytes": compressed.len(),
            "brotliSha256": sha256(&compressed),
        }));
        catalog_entries.push(serde_json::json!({
            "canonicalPlatform": platform,
            "aliases": [*slug],
            "source": "libretro",
            "mediaProfiles": ["nointro-single-image-v1"],
            "packSlug": slug,
            "packFormat": "RWFP1",
            "canonicalizationVersion": 1,
        }));
        packs.push((format!("packs/{slug}.pack.br"), compressed));
    }

    let mut index = serde_json::json!({ "systems": systems });
    if let Some(group) = group {
        index["groups"] = serde_json::json!([{
            "id": group,
            "default": false,
            "systems": platforms.iter().map(|(_, slug)| *slug).collect::<Vec<_>>(),
        }]);
    }
    let mut files = vec![
        ("index.json".to_string(), index.to_string().into_bytes()),
        (
            "catalog.json".to_string(),
            serde_json::json!({
                "format": "rom-weaver-identify-catalog-v1",
                "platforms": catalog_entries,
            })
            .to_string()
            .into_bytes(),
        ),
    ];
    files.extend(packs);

    let mut tarball = Vec::new();
    {
        let mut builder = tar::Builder::new(&mut tarball);
        for (name, body) in &files {
            let mut header = tar::Header::new_gnu();
            header.set_size(body.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder
                .append_data(
                    &mut header,
                    format!("share/rom-weaver/identify/v1/{name}"),
                    body.as_slice(),
                )
                .expect("archive entry");
        }
        builder.finish().expect("archive");
    }
    let mut compressed = Vec::new();
    {
        let mut encoder = brotli::CompressorWriter::new(&mut compressed, 4096, 5, 22);
        std::io::Write::write_all(&mut encoder, &tarball).expect("brotli archive");
    }
    compressed
}

/// `setup --from` is the offline path: it installs a local archive and reaches
/// no network, so an air-gapped machine can be set up from a copied file.
#[test]
fn setup_installs_the_database_from_a_local_archive() {
    let temp = setup_temp_dir();
    let database_dir = temp.child("identify");
    let archive = temp.child("rom-weaver-identify-data.tar.br");
    fs::write(
        archive.path(),
        identify_data_archive(&[
            ("Nintendo Game Boy Advance", "nintendo-game-boy-advance"),
            ("Sony PlayStation", "sony-playstation"),
        ]),
    )
    .expect("archive fixture");

    let output = command_stdout(
        &[
            "setup",
            "--database-dir",
            database_dir.path().to_str().expect("dir path"),
            "--from",
            archive.path().to_str().expect("archive path"),
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["packs"], 2);
    assert_eq!(json["details"]["downloaded"], false);
    assert!(
        database_dir
            .path()
            .join("full-v1")
            .join("packs")
            .join("sony-playstation.pack.br")
            .exists()
    );
}

/// `--from` states the intent to install that archive, so it replaces an
/// existing database instead of reporting it as already installed.
#[test]
fn setup_from_a_local_archive_replaces_an_installed_database() {
    let temp = setup_temp_dir();
    let database_dir = temp.child("identify");
    let packs = database_dir.path().join("full-v1").join("packs");
    fs::create_dir_all(&packs).expect("packs dir");
    fs::write(packs.join("stale.pack.br"), b"pack").expect("pack fixture");
    let archive = temp.child("rom-weaver-identify-data.tar.br");
    fs::write(
        archive.path(),
        identify_data_archive(&[("Nintendo Game Boy Advance", "nintendo-game-boy-advance")]),
    )
    .expect("archive fixture");

    let output = command_stdout(
        &[
            "setup",
            "--database-dir",
            database_dir.path().to_str().expect("dir path"),
            "--from",
            archive.path().to_str().expect("archive path"),
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["packs"], 1);
    assert!(!packs.join("stale.pack.br").exists());
}

/// A missing `--from` archive fails before any network call, and the message
/// names the path the user passed.
#[test]
fn setup_rejects_a_missing_local_archive() {
    let temp = setup_temp_dir();
    let database_dir = temp.child("identify");
    let missing = temp.child("absent.tar.br");

    let output = command_stdout(
        &[
            "setup",
            "--database-dir",
            database_dir.path().to_str().expect("dir path"),
            "--from",
            missing.path().to_str().expect("archive path"),
            "--json",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("identify data archive"));
    assert!(label.contains("absent.tar.br"));
}

/// `setup` is idempotent and must not reach the network when the database is
/// already in place, which is what makes it safe to put in install docs and
/// run twice.
#[test]
fn setup_reports_an_installed_database_without_downloading() {
    let temp = setup_temp_dir();
    let database_dir = temp.child("identify");
    let packs = database_dir.path().join("full-v1").join("packs");
    fs::create_dir_all(&packs).expect("packs dir");
    fs::write(packs.join("nintendo-game-boy-advance.pack.br"), b"pack").expect("pack fixture");

    let output = command_stdout(
        &[
            "setup",
            "--database-dir",
            database_dir.path().to_str().expect("dir path"),
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["packs"], 1);
    assert_eq!(json["details"]["downloaded"], false);
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("already installed")
    );
}

/// `database install` takes a ZIP with or without a system, or a pack group.
#[test]
fn database_install_takes_a_zip_alone_a_system_or_a_group() {
    let temp = setup_temp_dir();
    let dump = temp.child("redump.zip");
    fs::write(
        dump.path(),
        store_zip(&[
            (
                "Sony - PlayStation.dat",
                &redump_dat(&[("Game (USA)", b"playstation payload")]),
            ),
            (
                "Sega - Saturn.dat",
                &redump_dat_for("Sega - Saturn", &[("Game (USA)", b"saturn payload")]),
            ),
        ]),
    )
    .expect("dump fixture");
    let dump = dump.path().to_str().expect("dump path");
    let group = temp.child("group.tar.br");
    fs::write(
        group.path(),
        identify_data_archive_for_group(
            &[("Commodore 64", "commodore-64")],
            Some("optional-computers"),
            false,
        ),
    )
    .expect("group fixture");
    let group = group.path().to_str().expect("group path");

    for (index, (args, packs)) in [
        (
            &["--from", dump][..],
            &["sega-saturn.pack", "sony-playstation.pack"][..],
        ),
        (
            &["--all", "--from", dump],
            &["sega-saturn.pack", "sony-playstation.pack"],
        ),
        (&["psx", "--from", dump], &["sony-playstation.pack"]),
        (
            &["optional-computers", "--from", group],
            &["commodore-64.pack"],
        ),
    ]
    .iter()
    .enumerate()
    {
        let dir = temp.child(format!("db-{index}"));
        fs::create_dir_all(dir.path()).expect("database dir");
        let dir_arg = dir.path().to_str().expect("dir path");
        let args = [
            &["database", "install"],
            *args,
            &["--database-dir", dir_arg, "--json"],
        ]
        .concat();
        let report = parse_single_json_line(&command_stdout(&args, 0));
        assert_eq!(report["status"], "succeeded", "{args:?}: {report}");
        let status = parse_single_json_line(&command_stdout(
            &["database", "status", "--database-dir", dir_arg, "--json"],
            0,
        ));
        let mut slugs: Vec<String> = status["details"]["packs"]
            .as_array()
            .expect("packs")
            .iter()
            .map(|pack| format!("{}.pack", pack["slug"].as_str().expect("slug")))
            .collect();
        slugs.sort();
        assert_eq!(slugs, *packs, "{args:?}: {status}");
    }
}

#[test]
fn database_install_needs_something_to_install() {
    let temp = setup_temp_dir();
    let dir = temp.child("db").path().to_path_buf();
    let dir_arg = dir.to_str().expect("dir path");
    for (args, expected) in [
        (&["install"][..], "<SYSTEM|GROUP>"),
        (&["install", "psx", "--all"], "cannot be used with"),
        (&["install", "optional-bogus"], "optional-computers"),
        (&["install", "bogus"], "database list"),
        (&["install-all"], "unrecognized subcommand"),
        (
            &["install-group", "optional-computers"],
            "unrecognized subcommand",
        ),
        (&["import-redump", "dump.zip"], "unrecognized subcommand"),
    ] {
        let args = [&["database"], args, &["--database-dir", dir_arg]].concat();
        let output = command_output_with_env(&args, &[], 2);
        let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
        assert!(stderr.contains(expected), "{args:?}: {stderr}");
    }
    assert!(!dir.exists(), "nothing is written");
}

/// A file where the database folder belongs stops `--all` before it downloads anything.
#[test]
fn database_install_all_starts_with_the_database_folder() {
    let temp = setup_temp_dir();
    let blocked = temp.child("db");
    fs::write(blocked.path(), b"not a folder").expect("blocking file");
    let report = parse_single_json_line(&command_stdout(
        &[
            "database",
            "install",
            "--all",
            "--database-dir",
            blocked.path().to_str().expect("path"),
            "--json",
        ],
        1,
    ));
    assert_eq!(report["status"], "failed");
    assert_eq!(report["error_kind"], "io", "{report}");
    assert_eq!(fs::read(blocked.path()).expect("file"), b"not a folder");
}

/// `setup` keeps an installed database unless `--from` or `--force` is given. It also replaces
/// a copy from another rom-weaver release.
#[test]
fn setup_keeps_or_replaces_an_installed_database() {
    let temp = setup_temp_dir();
    let archive = temp.child("rom-weaver-identify-data.tar.br");
    fs::write(
        archive.path(),
        identify_data_archive(&[("Nintendo Game Boy Advance", "nintendo-game-boy-advance")]),
    )
    .expect("archive fixture");
    let archive = archive.path().to_str().expect("archive path");
    let missing = temp.child("absent.tar.br");
    let missing = missing.path().to_str().expect("missing path");

    let dir = temp.child("identify");
    let packs = dir.path().join("full-v1/packs");
    fs::create_dir_all(&packs).expect("packs dir");
    fs::write(packs.join("stale.pack.br"), b"pack").expect("pack fixture");
    let base = [
        "setup",
        "--database-dir",
        dir.path().to_str().expect("dir path"),
    ];
    let run = |extra: &[&str], code: i32| {
        command_output_with_env(&[&base[..], extra].concat(), &[], code)
    };
    let json = |extra: &[&str], code: i32| {
        parse_single_json_line(&run(&[extra, &["--json"]].concat(), code).stdout)
    };

    let kept = json(&[], 0);
    assert_eq!(kept["details"]["downloaded"], false, "{kept}");
    assert_eq!(kept["details"]["packs"], 1);
    assert!(packs.join("stale.pack.br").exists());
    let told = run(&[], 0);
    assert!(told.stdout.is_empty());
    let told = String::from_utf8_lossy(&told.stderr).into_owned();
    assert!(told.contains("already installed (1 pack(s))"), "{told}");
    assert!(run(&["--quiet"], 0).stderr.is_empty());

    for extra in [&["--from", missing][..], &["--from", missing, "--dry-run"]] {
        let failed = json(extra, 1);
        assert!(
            failed["label"].to_string().contains("absent.tar.br"),
            "{failed}"
        );
    }
    let plan = json(&["--force", "--dry-run"], 0);
    assert_eq!(
        plan["details"]["downloads"],
        serde_json::json!(["identify database release assets"])
    );
    let installed = json(&["--from", archive, "--force"], 0);
    assert_eq!(installed["details"]["packs"], 1);
    assert!(!packs.join("stale.pack.br").exists());
    assert!(packs.join("nintendo-game-boy-advance.pack.br").exists());
}

#[test]
fn identify_routes_from_header_detection_without_a_system_flag() {
    let temp = setup_temp_dir();
    // fwNES FDS header: "FDS\x1a" + disk-side count + padding to the 16-byte
    // header, then payload. Detection alone must route to the FDS catalog entry.
    let mut payload = b"FDS\x1a\x01".to_vec();
    payload.resize(16, 0);
    payload.extend_from_slice(b"famicom disk system payload");
    fs::write(temp.child("game.fds").path(), &payload).expect("ROM fixture");
    let dir = temp.child("identify-db").path().to_path_buf();
    fs::create_dir_all(&dir).expect("database dir");
    fs::write(
        dir.join("catalog.json"),
        catalog_json(&[(
            "Nintendo Famicom Disk System",
            &["fds"],
            "nintendo-famicom-disk-system",
            "nointro-single-image-v1",
        )]),
    )
    .expect("catalog fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.fds").path().to_str().expect("ROM path"),
            "--database-dir",
            dir.to_str().expect("dir path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(json["status"], "succeeded");
    assert_eq!(identify["status"], "unknown");
    assert_eq!(identify["condition"], "database_required");
    let hint = identify["hint"].as_str().expect("hint");
    assert!(hint.contains("Nintendo Famicom Disk System"));
}

#[test]
fn identify_rejects_an_unknown_system_name() {
    let temp = setup_temp_dir();
    fs::write(temp.child("game.bin").path(), b"payload").expect("ROM fixture");
    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--system",
            "not-a-real-console",
            "--json",
        ],
        2,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("not-a-real-console"));
    assert!(label.contains("`rom-weaver database list`"));
}

#[test]
fn missing_required_track_is_a_partial_match() {
    let temp = setup_temp_dir();
    let track1 = b"data track payload".to_vec();
    fs::write(temp.child("track1.bin").path(), &track1).expect("track fixture");
    let crc1 = format!("{:08x}", crc32_of(&track1));
    let pack = pack_v1(
        "Test Platform",
        "nointro-single-image-v1",
        &[(
            "Two Track Game",
            vec![
                component_json(0, track1.len() as u64, Some(&crc1), true, true),
                component_json(1, 999, Some("deadbeef"), true, false),
            ],
        )],
    );
    fs::write(temp.child("disc.pack").path(), pack).expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("track1.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("disc.pack").path().to_str().expect("pack"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Two Track Game");
    assert_eq!(identify["quality"], "partial");
    assert_eq!(identify["evidence"]["required_components_matched"], 1);
    assert_eq!(identify["evidence"]["required_components_total"], 2);
    assert_eq!(identify["evidence"]["layout_matched"], false);
    assert_eq!(
        identify["evidence"]["missing_components"],
        serde_json::json!(["PrimaryPayload#1"])
    );
    assert!(identify["evidence"].get("unexpected_components").is_none());
    assert_eq!(
        identify["database"]["upstream_sources"],
        serde_json::json!(["redump"])
    );
}

#[test]
fn shared_only_component_stays_unknown() {
    let temp = setup_temp_dir();
    let shared = b"shared audio payload".to_vec();
    fs::write(temp.child("audio.bin").path(), &shared).expect("track fixture");
    let crc = format!("{:08x}", crc32_of(&shared));
    // The shared component is non-discriminating, so it is not routed and can
    // never pick a game on its own.
    let pack = pack_v1(
        "Test Platform",
        "nointro-single-image-v1",
        &[(
            "Disc Game",
            vec![
                component_json(0, 555, Some("11111111"), true, true),
                component_json(1, shared.len() as u64, Some(&crc), true, false),
            ],
        )],
    );
    fs::write(temp.child("disc.pack").path(), pack).expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("audio.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("disc.pack").path().to_str().expect("pack"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];
    assert_eq!(identify["status"], "unknown");
    assert_eq!(identify["matches"], serde_json::json!([]));
}

#[test]
fn corrupt_pack_fails_the_command_instead_of_reporting_unknown() {
    let temp = setup_temp_dir();
    fs::write(temp.child("game.bin").path(), b"payload").expect("ROM fixture");
    fs::write(temp.child("broken.pack").path(), b"RWFP1\0\0\0garbage").expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("broken.pack").path().to_str().expect("pack"),
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("broken.pack"));
}

#[test]
fn database_list_status_path_remove_round_trip() {
    let temp = setup_temp_dir();
    let payload = b"round trip payload".to_vec();
    let dir = playstation_database(&temp, &payload, true);
    let dir_arg = dir.to_str().expect("dir path");

    let list = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "list",
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    ));
    assert_eq!(list["status"], "succeeded");
    let platforms = list["details"]["platforms"].as_array().expect("platforms");
    let playstation = platforms
        .iter()
        .find(|entry| entry["platform"] == "Sony PlayStation")
        .expect("PlayStation entry");
    assert_eq!(playstation["installed"], true);
    assert_eq!(playstation["pack_format"], "RWFP1");
    // The builtin OpenGood catalog entries are listed too.
    assert!(
        platforms
            .iter()
            .any(|entry| entry["platform"] == "Nintendo Entertainment System")
    );

    let status = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "status",
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    ));
    let packs = status["details"]["packs"].as_array().expect("packs");
    assert_eq!(packs.len(), 1);
    assert_eq!(packs[0]["slug"], "sony-playstation");
    assert_eq!(packs[0]["format"], "RWFP1");
    assert_eq!(packs[0]["sha256"].as_str().expect("sha256").len(), 64);

    let path = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "path",
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    ));
    assert_eq!(
        path["details"]["database_dir"].as_str().expect("dir"),
        dir_arg
    );

    let remove = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "remove",
            "psx",
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    ));
    assert_eq!(remove["status"], "succeeded");
    assert!(!dir.join("sony-playstation.pack").is_file());

    let list_after = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "list",
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    ));
    let playstation = list_after["details"]["platforms"]
        .as_array()
        .expect("platforms")
        .iter()
        .find(|entry| entry["platform"] == "Sony PlayStation")
        .cloned()
        .expect("PlayStation entry");
    assert_eq!(playstation["installed"], false);
}

#[test]
fn install_rejects_an_opengood_system() {
    let temp = setup_temp_dir();
    let dir = temp.child("identify-db").path().to_path_buf();
    fs::create_dir_all(&dir).expect("database dir");
    let output = command_stdout(
        &[
            "identify",
            "database",
            "install",
            "Atari 2600",
            "--database-dir",
            dir.to_str().expect("dir path"),
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("never installed from Redump"));
}

fn redump_dat_for(platform: &str, games: &[(&str, &[u8])]) -> Vec<u8> {
    let mut xml =
        format!("<?xml version=\"1.0\"?><datafile><header><name>{platform}</name></header>");
    for (name, payload) in games {
        xml.push_str(&format!(
            "<game name=\"{name}\"><rom name=\"{name}.bin\" size=\"{}\" crc=\"{:08x}\"/></game>",
            payload.len(),
            crc32_of(payload)
        ));
    }
    xml.push_str("</datafile>");
    xml.into_bytes()
}

fn redump_dat(games: &[(&str, &[u8])]) -> Vec<u8> {
    redump_dat_for("Sony - PlayStation", games)
}

#[test]
fn database_update_empty_database_fails_and_local_update_recovers() {
    let temp = setup_temp_dir();
    let dir = temp.child("identify-db");
    fs::create_dir(dir.path()).unwrap();
    let report = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "update",
            "--database-dir",
            dir.to_str().unwrap(),
            "--json",
        ],
        1,
    ));
    assert_eq!(report["status"], "failed");
    assert!(
        report["label"]
            .as_str()
            .unwrap()
            .contains("no installed Redump packs to update")
    );
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    let archive = temp.child("update.zip");
    let dat = redump_dat(&[("Updated Game", b"updated payload")]);
    fs::write(
        archive.path(),
        store_zip(&[("Sony - PlayStation.dat", &dat)]),
    )
    .unwrap();
    let archive_bytes = fs::read(archive.path()).unwrap();
    let update = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "update",
            "psx",
            "--from",
            archive.to_str().unwrap(),
            "--database-dir",
            dir.to_str().unwrap(),
            "--json",
        ],
        0,
    ));
    assert_eq!(update["status"], "succeeded");
    assert_eq!(update["details"]["imported"].as_array().unwrap().len(), 1);
    assert!(dir.path().join("sony-playstation.pack").is_file());
    let rom = temp.child("updated.bin");
    fs::write(rom.path(), b"updated payload").unwrap();
    let identified = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "--input",
            rom.to_str().unwrap(),
            "--system",
            "psx",
            "--database-dir",
            dir.to_str().unwrap(),
            "--json",
        ],
        0,
    ));
    assert_eq!(identified["details"]["identify"]["status"], "matched");
    assert_eq!(
        identified["details"]["identify"]["matches"][0]["name"],
        "Updated Game"
    );
    let missing = temp.child("missing.zip");
    let installed = fs::read(dir.path().join("sony-playstation.pack")).unwrap();
    let failed = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "update",
            "psx",
            "--from",
            missing.to_str().unwrap(),
            "--database-dir",
            dir.to_str().unwrap(),
            "--json",
        ],
        1,
    ));
    assert_eq!(failed["status"], "failed");
    assert_eq!(
        fs::read(dir.path().join("sony-playstation.pack")).unwrap(),
        installed
    );
    assert_eq!(fs::read(archive.path()).unwrap(), archive_bytes);
}

#[test]
fn database_install_group_rejects_invalid_names_and_wrong_archives_without_writes() {
    let temp = setup_temp_dir();
    let dir = full_database_fixture(&temp);
    let pack = dir.join("full-v1/packs/sony-playstation.pack.br");
    let original = fs::read(&pack).unwrap();
    let index = fs::read(dir.join("full-v1/index.json")).unwrap();
    let archive = temp.child("full.tar.br");
    for (group, expected) in [
        ("optional-../escape", "invalid identify pack group"),
        ("optional-computers", "does not contain group"),
    ] {
        let report = parse_single_json_line(&command_stdout(
            &[
                "identify",
                "database",
                "install",
                group,
                "--from",
                archive.to_str().unwrap(),
                "--database-dir",
                dir.to_str().unwrap(),
                "--json",
            ],
            1,
        ));
        assert_eq!(report["status"], "failed");
        assert!(
            report["label"].as_str().unwrap().contains(expected),
            "{report}"
        );
        assert_eq!(fs::read(&pack).unwrap(), original);
        assert_eq!(fs::read(dir.join("full-v1/index.json")).unwrap(), index);
        assert!(fs::read_dir(temp.path()).unwrap().all(|entry| {
            !entry
                .unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with(".identify-group-")
        }));
    }
}

fn database_file_snapshot(root: &Path) -> std::collections::BTreeMap<PathBuf, Vec<u8>> {
    fn collect(
        root: &Path,
        directory: &Path,
        files: &mut std::collections::BTreeMap<PathBuf, Vec<u8>>,
    ) {
        for entry in fs::read_dir(directory).unwrap() {
            let entry = entry.unwrap();
            let path = entry.path();
            if entry.file_type().unwrap().is_dir() {
                collect(root, &path, files);
            } else {
                files.insert(
                    path.strip_prefix(root).unwrap().to_path_buf(),
                    fs::read(&path).unwrap(),
                );
            }
        }
    }
    let mut files = std::collections::BTreeMap::new();
    collect(root, root, &mut files);
    files
}

fn assert_database_payloads_preserved(
    before: &std::collections::BTreeMap<PathBuf, Vec<u8>>,
    after: &std::collections::BTreeMap<PathBuf, Vec<u8>>,
) {
    for (path, bytes) in before {
        if path == Path::new("index.json") || path == Path::new("catalog.json") {
            continue;
        }
        assert_eq!(after.get(path), Some(bytes), "preserve {}", path.display());
    }
}

#[test]
fn database_install_group_merges_reinstalls_and_preserves_data_on_digest_failure() {
    let temp = setup_temp_dir();
    let dir = full_database_fixture(&temp);
    fs::write(dir.join("user-note.txt"), b"keep user data").unwrap();
    let seed = temp.child("optional-consoles.tar.br");
    fs::write(
        seed.path(),
        identify_data_archive_for_group(
            &[("Sega Saturn", "sega-saturn")],
            Some("optional-consoles"),
            false,
        ),
    )
    .unwrap();
    let seeded = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "install",
            "optional-consoles",
            "--from",
            seed.to_str().unwrap(),
            "--database-dir",
            dir.to_str().unwrap(),
            "--json",
        ],
        0,
    ));
    assert_eq!(seeded["status"], "succeeded");
    let before = database_file_snapshot(&dir);
    let archive = temp.child("optional-computers.tar.br");
    let platforms = [("Commodore 64", "commodore-64")];
    let valid = identify_data_archive_for_group(&platforms, Some("optional-computers"), false);
    fs::write(archive.path(), &valid).unwrap();
    let args = [
        "identify",
        "database",
        "install",
        "optional-computers",
        "--from",
        archive.to_str().unwrap(),
        "--database-dir",
        dir.to_str().unwrap(),
        "--json",
    ];
    let report = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(report["status"], "succeeded");
    assert_eq!(report["details"]["group"], "optional-computers");
    assert_eq!(report["details"]["packs"], 1);
    let after = database_file_snapshot(&dir);
    assert_database_payloads_preserved(&before, &after);
    assert_eq!(
        fs::read(dir.join("commodore-64.pack")).unwrap(),
        pack_v1("Commodore 64", "nointro-single-image-v1", &[]),
    );
    let status = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "status",
            "--database-dir",
            dir.to_str().unwrap(),
            "--json",
        ],
        0,
    ));
    let packs = status["details"]["packs"].as_array().unwrap();
    let index: Value = serde_json::from_slice(&fs::read(dir.join("index.json")).unwrap()).unwrap();
    assert_eq!(index["systems"].as_array().unwrap().len(), 2);
    assert_eq!(index["groups"].as_array().unwrap().len(), 2);
    let catalog: Value =
        serde_json::from_slice(&fs::read(dir.join("catalog.json")).unwrap()).unwrap();
    assert_eq!(catalog["platforms"].as_array().unwrap().len(), 2);
    assert_eq!(packs.len(), 3);
    for slug in ["sony-playstation", "sega-saturn", "commodore-64"] {
        assert!(
            packs
                .iter()
                .any(|pack| pack["slug"] == slug && pack["format"] == "RWFP1")
        );
    }
    let repeated = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(repeated["details"]["packs"], 1);
    assert_eq!(database_file_snapshot(&dir), after);
    let bad = identify_data_archive_for_group(&platforms, Some("optional-computers"), true);
    fs::write(archive.path(), &bad).unwrap();
    let rejected = parse_single_json_line(&command_stdout(&args, 1));
    assert_eq!(rejected["status"], "failed");
    assert_eq!(rejected["error_kind"], "validation");
    assert!(
        rejected["label"]
            .as_str()
            .unwrap()
            .contains("invalid decompressed data"),
        "{rejected}"
    );
    assert_eq!(database_file_snapshot(&dir), after);
    assert_eq!(fs::read(archive.path()).unwrap(), bad);
    assert!(fs::read_dir(temp.path()).unwrap().all(|entry| {
        !entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with(".identify-group-")
    }));
    fs::write(archive.path(), &valid).unwrap();
    let recovered = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(recovered["status"], "succeeded");
    assert_eq!(database_file_snapshot(&dir), after);
    assert_eq!(fs::read(archive.path()).unwrap(), valid);
}

#[test]
fn install_from_imports_only_the_requested_redump_system() {
    let temp = setup_temp_dir();
    let playstation = redump_dat(&[("PlayStation Game", b"playstation")]);
    let saturn = redump_dat_for("Sega - Saturn", &[("Saturn Game", b"saturn")]);
    let zip = store_zip(&[
        ("Sony - PlayStation.dat", &playstation),
        ("Sega - Saturn.dat", &saturn),
    ]);
    fs::write(temp.child("redump.zip").path(), zip).expect("dump fixture");
    let dir = temp.child("identify-db").path().to_path_buf();
    fs::create_dir_all(&dir).expect("database dir");

    let install = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "install",
            "Sony PlayStation",
            "--from",
            temp.child("redump.zip").path().to_str().expect("zip path"),
            "--database-dir",
            dir.to_str().expect("dir path"),
            "--json",
        ],
        0,
    ));
    assert_eq!(
        install["details"]["imported"]
            .as_array()
            .expect("imported")
            .len(),
        1
    );
    assert!(dir.join("sony-playstation.pack").is_file());
    assert!(!dir.join("sega-saturn.pack").is_file());
}

#[test]
fn import_skips_records_over_pack_caps_and_reports_the_count() {
    let temp = setup_temp_dir();
    let oversized_name = "A".repeat(5000);
    let dat = redump_dat(&[
        ("Good Game (USA)", b"good payload"),
        (&oversized_name, b"oversized payload"),
    ]);
    let zip = store_zip(&[("Sony - PlayStation.dat", &dat)]);
    fs::write(temp.child("redump.zip").path(), zip).expect("dump fixture");
    let dir = temp.child("identify-db").path().to_path_buf();
    fs::create_dir_all(&dir).expect("database dir");

    let import = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "install",
            "--from",
            temp.child("redump.zip").path().to_str().expect("zip path"),
            "--database-dir",
            dir.to_str().expect("dir path"),
            "--json",
        ],
        0,
    ));
    assert_eq!(import["status"], "succeeded");
    assert_eq!(import["details"]["skipped_over_caps"], 1);
    let imported = import["details"]["imported"].as_array().expect("imported");
    assert_eq!(imported.len(), 1);
    assert_eq!(imported[0]["games"], 1);
}

#[test]
fn database_changes_say_what_they_did_on_stderr() {
    let temp = setup_temp_dir();
    let oversized_name = "A".repeat(5000);
    let dat = redump_dat(&[
        ("Good Game (USA)", b"good payload"),
        (&oversized_name, b"oversized payload"),
    ]);
    let saturn = redump_dat_for("Sega - Saturn", &[("Saturn Game (USA)", b"saturn payload")]);
    let dump = temp.child("redump.zip");
    fs::write(
        dump.path(),
        store_zip(&[
            ("Sony - PlayStation.dat", &dat),
            ("Sega - Saturn.dat", &saturn),
        ]),
    )
    .expect("dump fixture");
    let dump = dump.path().to_str().expect("dump path");
    let group = temp.child("group.tar.br");
    fs::write(
        group.path(),
        identify_data_archive_for_group(
            &[("Commodore 64", "commodore-64")],
            Some("optional-computers"),
            false,
        ),
    )
    .expect("group fixture");
    let group = group.path().to_str().expect("group path");
    let dir = temp.child("identify-db");
    fs::create_dir_all(dir.path()).expect("database dir");
    let dir = dir.path().to_str().expect("dir path");

    const SKIPPED: &str = "warning: skipped 1 game(s) over the size limits of an identify pack; `identify` will not recognize them\n";
    const PLAYSTATION: &str = "installed the Sony PlayStation pack (1 game(s))\n";
    for (args, warning, line) in [
        (
            &["install", "--from", dump][..],
            SKIPPED,
            "installed 2 packs (2 game(s))\n",
        ),
        (&["install", "psx", "--from", dump], SKIPPED, PLAYSTATION),
        (&["update", "psx", "--from", dump], SKIPPED, PLAYSTATION),
        (
            &["install", "Sega Saturn", "--from", dump],
            "",
            "installed the Sega Saturn pack (1 game(s))\n",
        ),
        (
            &["install", "optional-computers", "--from", group],
            "",
            "installed 1 identify pack(s) from group `optional-computers`\n",
        ),
        (
            &["remove", "psx"],
            "",
            "removed the Sony PlayStation pack\n",
        ),
    ] {
        let args = [&["database"], args, &["--database-dir", dir]].concat();
        let output = command_output_with_env(&args, &[], 0);
        assert!(output.stdout.is_empty(), "{args:?}: {output:?}");
        assert_eq!(
            String::from_utf8_lossy(&output.stderr),
            format!("{warning}{line}"),
            "{args:?}"
        );
    }
    let quiet = [
        "database",
        "install",
        "--from",
        dump,
        "--database-dir",
        dir,
        "-q",
    ];
    let output = command_output_with_env(&quiet, &[], 0);
    assert!(output.stdout.is_empty(), "{output:?}");
    assert_eq!(String::from_utf8_lossy(&output.stderr), SKIPPED);
}

#[test]
fn install_from_a_zip_builds_packs_and_identify_uses_them() {
    let temp = setup_temp_dir();
    let payload = b"imported redump payload".to_vec();
    let dat = redump_dat(&[("Imported Game (USA)", &payload)]);
    let zip = store_zip(&[("Sony - PlayStation.dat", &dat)]);
    fs::write(temp.child("redump.zip").path(), zip).expect("dump fixture");
    let dir = temp.child("identify-db").path().to_path_buf();
    fs::create_dir_all(&dir).expect("database dir");
    let dir_arg = dir.to_str().expect("dir path");

    let import = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "install",
            "--from",
            temp.child("redump.zip").path().to_str().expect("zip path"),
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    ));
    assert_eq!(import["status"], "succeeded");
    let imported = import["details"]["imported"].as_array().expect("imported");
    assert_eq!(imported.len(), 1);
    assert_eq!(imported[0]["platform"], "Sony PlayStation");
    assert_eq!(imported[0]["slug"], "sony-playstation");
    assert_eq!(import["details"]["skipped_opengood"], serde_json::json!([]));
    assert!(dir.join("sony-playstation.pack").is_file());
    assert!(dir.join("catalog.json").is_file());

    // The imported pack identifies the payload through the catalog alias.
    fs::write(temp.child("game.bin").path(), &payload).expect("ROM fixture");
    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--system",
            "psx",
            "--database-dir",
            dir_arg,
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];
    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Imported Game (USA)");
    assert_eq!(identify["database"]["source"], "redump");
    assert_eq!(identify["database"]["pack_format"], "RWFP1");
    // The imported game's SignatureSource is Redump.
    assert_eq!(
        identify["database"]["upstream_sources"],
        serde_json::json!(["redump"])
    );
    // An exact match reports no missing or unexpected components.
    assert!(identify["evidence"].get("missing_components").is_none());
    assert!(identify["evidence"].get("unexpected_components").is_none());
}

fn full_database_fixture(temp: &TempDir) -> PathBuf {
    let dir = temp.child("identify-db").path().to_path_buf();
    let archive = temp.child("full.tar.br");
    fs::write(
        archive.path(),
        identify_data_archive(&[("Sony PlayStation", "sony-playstation")]),
    )
    .expect("archive");
    command_stdout(
        &[
            "setup",
            "--database-dir",
            dir.to_str().expect("dir"),
            "--from",
            archive.path().to_str().expect("archive"),
            "--json",
        ],
        0,
    );
    dir
}

#[test]
fn database_status_reports_setup_packs() {
    let temp = setup_temp_dir();
    let dir = full_database_fixture(&temp);
    let json = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "status",
            "--database-dir",
            dir.to_str().expect("dir"),
            "--json",
        ],
        0,
    ));
    let packs = json["details"]["packs"].as_array().expect("packs");
    assert_eq!(packs.len(), 1);
    assert_eq!(packs[0]["slug"], "sony-playstation");
    assert_eq!(packs[0]["format"], "RWFP1");
    assert_eq!(
        packs[0]["bytes"],
        fs::metadata(dir.join("full-v1/packs/sony-playstation.pack.br"))
            .expect("pack metadata")
            .len()
    );
}

#[test]
fn database_remove_removes_setup_packs_and_cheats() {
    let temp = setup_temp_dir();
    let dir = full_database_fixture(&temp);
    let root_pack = dir.join("sony-playstation.pack");
    fs::write(
        &root_pack,
        pack_v1("Sony PlayStation", "nointro-single-image-v1", &[]),
    )
    .expect("root pack");
    let full_pack = dir.join("full-v1/packs/sony-playstation.pack.br");
    for root in [dir.clone(), dir.join("full-v1")] {
        fs::create_dir_all(root.join("cheats")).expect("cheats dir");
        fs::write(root.join("cheats/sony-playstation.json.br"), b"cheats").expect("cheats");
    }
    command_stdout(
        &[
            "identify",
            "database",
            "remove",
            "sony-playstation",
            "--database-dir",
            dir.to_str().expect("dir"),
            "--json",
        ],
        0,
    );
    assert!(!root_pack.exists());
    assert!(!full_pack.exists());
    assert!(!dir.join("cheats/sony-playstation.json.br").exists());
    assert!(!dir.join("full-v1/cheats/sony-playstation.json.br").exists());
}

#[test]
fn setup_reports_completion_with_an_implicit_destination() {
    let temp = setup_temp_dir();
    let archive = temp.child("full.tar.br");
    fs::write(
        archive.path(),
        identify_data_archive(&[("Sony PlayStation", "sony-playstation")]),
    )
    .expect("archive");
    let data_home = temp.child("data");
    for mode in [None, Some("-v"), Some("--quiet")] {
        let mut args = vec!["setup", "--from", archive.path().to_str().expect("archive")];
        if let Some(mode) = mode {
            args.push(mode);
        }
        let output = command_output_with_env(
            &args,
            &[(
                "ROM_WEAVER_DATA_DIR",
                data_home.path().to_str().expect("data"),
            )],
            0,
        );
        assert!(
            output.stdout.is_empty(),
            "setup stdout: {:?}",
            output.stdout
        );
        let text = String::from_utf8_lossy(&output.stderr);
        assert_eq!(
            text.matches("installed 1 identify pack(s)").count(),
            usize::from(mode != Some("--quiet")),
            "completion count for {mode:?}: {text}"
        );
    }
    let output = command_output_with_env(
        &["setup"],
        &[(
            "ROM_WEAVER_DATA_DIR",
            data_home.path().to_str().expect("data"),
        )],
        0,
    );
    assert!(String::from_utf8_lossy(&output.stderr).contains("already installed (1 pack(s))"));
}

#[test]
fn install_accepts_a_redump_alias_in_a_fresh_database() {
    let temp = setup_temp_dir();
    let dat = redump_dat(&[("PlayStation Game", b"playstation")]);
    let zip = temp.child("redump.zip");
    fs::write(zip.path(), store_zip(&[("Sony - PlayStation.dat", &dat)])).expect("zip");
    let dir = temp.child("fresh-db");
    command_stdout(
        &[
            "identify",
            "database",
            "install",
            "psx",
            "--from",
            zip.path().to_str().expect("zip"),
            "--database-dir",
            dir.path().to_str().expect("dir"),
            "--json",
        ],
        0,
    );
    assert!(dir.path().join("sony-playstation.pack").is_file());
}

#[test]
fn database_remove_accepts_a_setup_only_pack() {
    let temp = setup_temp_dir();
    let dir = full_database_fixture(&temp);
    command_stdout(
        &[
            "identify",
            "database",
            "remove",
            "sony-playstation",
            "--database-dir",
            dir.to_str().expect("dir"),
            "--json",
        ],
        0,
    );
    assert!(!dir.join("full-v1/packs/sony-playstation.pack.br").exists());
}

#[test]
fn database_install_from_rejects_a_non_zip_file() {
    let temp = setup_temp_dir();
    let dump = temp.child("notzip.zip");
    fs::write(dump.path(), b"plain text, not an archive").expect("fixture");
    let report = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "install",
            "--from",
            dump.path().to_str().unwrap(),
            "--database-dir",
            temp.child("db").path().to_str().unwrap(),
            "--json",
        ],
        1,
    ));
    assert!(report.to_string().contains("not a ZIP"), "{report}");
}

#[test]
fn database_install_group_rejects_unknown_groups_before_downloading() {
    let temp = setup_temp_dir();
    let report = parse_single_json_line(&command_stdout(
        &[
            "identify",
            "database",
            "install",
            "optional-bogus",
            "--database-dir",
            temp.path().to_str().unwrap(),
            "--json",
        ],
        2,
    ));
    let text = report.to_string();
    assert!(text.contains("unknown identify pack group"), "{report}");
    assert!(text.contains("optional-computers"), "{report}");
    assert!(!text.contains("download"), "{report}");
}

#[test]
fn identify_hashes_a_headerless_rom_for_the_platform_its_database_match_names() {
    let temp = setup_temp_dir();
    let payload: Vec<u8> = (0..=255_u8).cycle().take(16 * 1024).collect();
    fs::write(temp.child("game.bin").path(), &payload).expect("ROM fixture");
    let crc = format!("{:08x}", crc32_of(&payload));
    let pack = pack_v1(
        "Nintendo Entertainment System",
        "nointro-single-image-v1",
        &[(
            "Headerless Game",
            vec![component_json(
                0,
                payload.len() as u64,
                Some(&crc),
                true,
                true,
            )],
        )],
    );
    fs::write(temp.child("nes.pack").path(), pack).expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("nes.pack").path().to_str().expect("pack"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["details"]["identify"]["status"], "matched", "{json}");
    // MD5 of the 16 KiB payload, computed with Python hashlib.
    assert_eq!(
        json["details"]["identify"]["ra_hash"], "3df67097cee5e4cea36e0f941c134ffc",
        "{json}"
    );
    let warnings = json["details"]["warnings"].to_string();
    assert!(warnings.contains("database matched"), "{json}");
}

#[test]
fn identify_does_not_report_the_archive_hash_for_a_headerless_rom_inside_a_zip() {
    let temp = setup_temp_dir();
    let payload: Vec<u8> = (0..=255_u8).cycle().take(16 * 1024).collect();
    let zip = store_zip(&[("game.nes", &payload)]);
    fs::write(temp.child("game.zip").path(), &zip).expect("zip fixture");
    let crc = format!("{:08x}", crc32_of(&payload));
    let pack = pack_v1(
        "Nintendo Entertainment System",
        "nointro-single-image-v1",
        &[(
            "Headerless Game",
            vec![component_json(
                0,
                payload.len() as u64,
                Some(&crc),
                true,
                true,
            )],
        )],
    );
    fs::write(temp.child("nes.pack").path(), pack).expect("pack fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("game.zip").path().to_str().expect("zip path"),
            "--database",
            temp.child("nes.pack").path().to_str().expect("pack"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["details"]["identify"]["status"], "matched", "{json}");
    assert!(json["details"]["identify"]["ra_hash"].is_null(), "{json}");
    let warnings = json["details"]["warnings"].to_string();
    assert!(!warnings.contains("database matched"), "{json}");
}

/// Runs one database subcommand under its top-level and legacy spellings.
fn both_database_spellings(tail: &[&str]) -> [Vec<u8>; 2] {
    let spellings: [&[&str]; 2] = [&["database"], &["identify", "database"]];
    spellings.map(|prefix| command_stdout(&[prefix, tail].concat(), 0))
}

fn report_without_timing(output: &[u8]) -> Value {
    let mut report = parse_single_json_line(output);
    report
        .as_object_mut()
        .expect("report object")
        .remove("elapsed_ms");
    report
}

#[test]
fn database_spellings_accept_the_same_subcommands_and_flags() {
    let temp = setup_temp_dir();
    let zip = temp.child("redump.zip");
    fs::write(zip.path(), b"unread by a dry run").expect("zip fixture");
    let zip = zip.path().to_str().expect("zip path");
    let dir = temp.child("untouched-db").path().to_path_buf();
    let dir_arg = dir.to_str().expect("dir path");

    let subcommands: [&[&str]; 9] = [
        &["list"],
        &["status"],
        &["path"],
        &["remove", "Sony PlayStation"],
        &["install", "--from", zip],
        &["install", "Sony PlayStation"],
        &["install", "--all", "--from", zip],
        &["install", "optional-computers"],
        &["update", "--from", zip],
    ];
    for subcommand in subcommands {
        let tail = [
            subcommand,
            &["--database-dir", dir_arg, "--dry-run", "--json"],
        ]
        .concat();
        let [new, old] = both_database_spellings(&tail).map(|out| report_without_timing(&out));
        assert_eq!(new["command"], "database", "{subcommand:?}: {new}");
        assert_eq!(new, old, "{subcommand:?}");
        if subcommand == ["install", "optional-computers"] {
            assert_eq!(
                new["details"]["downloads"],
                serde_json::json!(["identify pack group archive"])
            );
        }
    }
    assert!(!dir.exists(), "a dry run writes nothing");
}

#[test]
fn database_spellings_report_the_same_results() {
    let temp = setup_temp_dir();
    let dir = playstation_database(&temp, b"spelling parity payload", true);
    let dir_arg = dir.to_str().expect("dir path");

    for subcommand in ["list", "status", "path"] {
        let [new, old] =
            both_database_spellings(&[subcommand, "--database-dir", dir_arg, "--json"])
                .map(|out| report_without_timing(&out));
        assert_eq!(new["command"], "database", "{subcommand}: {new}");
        assert_eq!(new["format"], "database", "{subcommand}: {new}");
        assert_eq!(new, old, "{subcommand}");

        let [new, old] = both_database_spellings(&[subcommand, "--database-dir", dir_arg]);
        assert_eq!(
            String::from_utf8_lossy(&new),
            String::from_utf8_lossy(&old),
            "{subcommand}"
        );
    }
}

#[test]
fn old_database_topics_open_the_database_man_pages() {
    for (old, new) in [
        (
            &["man", "identify", "database"][..],
            &["man", "database"][..],
        ),
        (
            &["man", "identify", "database", "install"],
            &["man", "database", "install"],
        ),
    ] {
        assert_eq!(command_stdout(old, 0), command_stdout(new, 0), "{old:?}");
    }
}

#[test]
fn legacy_database_spelling_is_hidden_from_help() {
    let help = |args: &[&str]| String::from_utf8(command_stdout(args, 0)).expect("UTF-8 help");

    let identify = help(&["identify", "--help"]);
    assert!(!identify.contains("Commands:"), "{identify}");
    assert!(help(&["identify", "database", "--help"]).contains("Usage:"));
    let database = help(&["database", "--help"]);
    for subcommand in ["list", "status", "path", "remove", "install", "update"] {
        assert!(
            database
                .lines()
                .any(|line| line.split_whitespace().next() == Some(subcommand)),
            "{subcommand}: {database}"
        );
    }
}

#[test]
fn root_help_groups_commands_in_order() {
    for flag in ["--help", "-h"] {
        let help = String::from_utf8(command_stdout(&[flag], 0)).expect("UTF-8 help");
        // Each group is a heading and its rows, ended by a blank line.
        let listed: Vec<(&str, Vec<&str>)> = help
            .split("\n\n")
            .skip_while(|section| !section.starts_with("Inspect:"))
            .take(5)
            .map(|section| {
                let mut lines = section.lines();
                let title = lines.next().expect("group heading").trim_end_matches(':');
                let names = lines
                    .filter(|line| line.starts_with("  ") && !line.starts_with("   "))
                    .filter_map(|line| line.split_whitespace().next())
                    .collect();
                (title, names)
            })
            .collect();
        assert_eq!(
            listed,
            [
                (
                    "Inspect",
                    vec![
                        "probe", "identify", "audit", "checksum", "verify", "cheat", "formats",
                        "test"
                    ]
                ),
                (
                    "Convert",
                    vec!["convert", "extract", "compress", "trim", "header"]
                ),
                ("Patch", vec!["patch", "weave"]),
                ("Organize", vec!["rename", "playlist", "save"]),
                (
                    "Setup",
                    vec![
                        "setup",
                        "database",
                        "emulator",
                        "completions",
                        "man",
                        "help"
                    ]
                ),
            ],
            "{flag}: {help}"
        );
        assert!(!help.contains("\n  tools "), "{flag}: {help}");
        assert!(!help.contains("Commands:"), "{flag}: {help}");
        assert!(
            help.contains("Usage: rom-weaver [OPTIONS] <COMMAND>"),
            "{help}"
        );
    }
}
