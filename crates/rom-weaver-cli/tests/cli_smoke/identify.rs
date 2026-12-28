use super::shared::*;

use rom_weaver_checksum::identify_catalog::IdentifySource;
use rom_weaver_checksum::identify_pack_types::{
    PackComponent, PackComponentRole, PackGame, UpstreamSource,
};

fn rwfp1_pack(entries: &[([u8; 4], &str)]) -> Vec<u8> {
    rwfp1_pack_with_size(entries, 5)
}

fn rwfp1_pack_with_size(entries: &[([u8; 4], &str)], size: u64) -> Vec<u8> {
    encode_rwfp1(rwfp1_games(entries, size))
}

fn encode_rwfp1(games: Vec<PackGame>) -> Vec<u8> {
    rom_weaver_checksum::identify_pack_v1::encode(
        "Test System",
        IdentifySource::Libretro,
        "full_file",
        &serde_json::json!([]),
        games,
    )
    .expect("RWFP1 pack")
}

fn rwfp1_games(entries: &[([u8; 4], &str)], size: u64) -> Vec<PackGame> {
    entries
        .iter()
        .map(|(crc, name)| PackGame {
            name: (*name).to_string(),
            platform: "Test System".to_string(),
            source: IdentifySource::Libretro,
            upstream_source: UpstreamSource::Libretro,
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
            components: vec![PackComponent {
                role: PackComponentRole::PrimaryPayload,
                ordinal: 0,
                hash_scope: "full_file".to_string(),
                filename: None,
                size,
                crc32: Some(crc.iter().map(|byte| format!("{byte:02x}")).collect()),
                md5: None,
                sha1: None,
                sha256: None,
                required: true,
                discriminating: true,
                track: None,
                session: None,
            }],
        })
        .collect()
}

pub(crate) fn identify_pack_with_crc_size(crc32: [u8; 4], size: u64, name: &str) -> Vec<u8> {
    rwfp1_pack_with_size(&[(crc32, name)], size)
}

pub(crate) fn identify_pack_with_sized_entries(entries: &[([u8; 4], u64, &str)]) -> Vec<u8> {
    let games = entries
        .iter()
        .map(|(crc32, size, name)| PackGame {
            name: (*name).to_string(),
            platform: "Test System".to_string(),
            source: IdentifySource::Libretro,
            upstream_source: UpstreamSource::Libretro,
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
            components: vec![PackComponent {
                role: PackComponentRole::PrimaryPayload,
                ordinal: 0,
                hash_scope: "full_file".to_string(),
                filename: None,
                size: *size,
                crc32: Some(crc32.iter().map(|byte| format!("{byte:02x}")).collect()),
                md5: None,
                sha1: None,
                sha256: None,
                required: true,
                discriminating: true,
                track: None,
                session: None,
            }],
        })
        .collect();
    rom_weaver_checksum::identify_pack_v1::encode(
        "Test System",
        IdentifySource::Libretro,
        "full_file",
        &serde_json::json!([]),
        games,
    )
    .expect("RWFP1 pack")
}

/// A pack naming several ROMs by CRC32, for the archive tests where each member
/// needs its own verdict.
pub(crate) fn identify_pack_with_entries(entries: &[([u8; 4], &str)]) -> Vec<u8> {
    rwfp1_pack(entries)
}

pub(crate) fn identify_pack_for_disc(
    platform: &str,
    size: u64,
    crc32: [u8; 4],
    md5: [u8; 16],
    sha1: [u8; 20],
    name: &str,
) -> Vec<u8> {
    let game = PackGame {
        name: name.to_string(),
        platform: platform.to_string(),
        source: IdentifySource::Libretro,
        upstream_source: UpstreamSource::Libretro,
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
        components: vec![PackComponent {
            role: PackComponentRole::PrimaryPayload,
            ordinal: 0,
            hash_scope: "full_file".to_string(),
            filename: None,
            size,
            crc32: Some(crc32.iter().map(|byte| format!("{byte:02x}")).collect()),
            md5: Some(md5.iter().map(|byte| format!("{byte:02x}")).collect()),
            sha1: Some(sha1.iter().map(|byte| format!("{byte:02x}")).collect()),
            sha256: None,
            required: true,
            discriminating: true,
            track: None,
            session: None,
        }],
    };
    rom_weaver_checksum::identify_pack_v1::encode(
        platform,
        IdentifySource::Libretro,
        "full_file",
        &serde_json::json!([]),
        vec![game],
    )
    .expect("RWFP1 pack")
}

fn identify_pack_with_hashes(crc32: [u8; 4], md5: [u8; 16], sha1: [u8; 20], name: &str) -> Vec<u8> {
    identify_pack_for_disc("Test System", 5, crc32, md5, sha1, name)
}
pub(crate) fn identify_pack_with_crc(crc32: [u8; 4], name: &str) -> Vec<u8> {
    identify_pack_with_hashes(
        crc32,
        [
            0x5d, 0x41, 0x40, 0x2a, 0xbc, 0x4b, 0x2a, 0x76, 0xb9, 0x71, 0x9d, 0x91, 0x10, 0x17,
            0xc5, 0x92,
        ],
        [
            0xaa, 0xf4, 0xc6, 0x1d, 0xdc, 0xc5, 0xe8, 0xa2, 0xda, 0xbe, 0xde, 0x0f, 0x3b, 0x48,
            0x2c, 0xd9, 0xae, 0xa9, 0x43, 0x4d,
        ],
        name,
    )
}

pub(crate) fn identify_pack_with_md5(md5: [u8; 16], name: &str) -> Vec<u8> {
    identify_pack_with_hashes(
        [0x36, 0x10, 0xa6, 0x86],
        md5,
        [
            0xaa, 0xf4, 0xc6, 0x1d, 0xdc, 0xc5, 0xe8, 0xa2, 0xda, 0xbe, 0xde, 0x0f, 0x3b, 0x48,
            0x2c, 0xd9, 0xae, 0xa9, 0x43, 0x4d,
        ],
        name,
    )
}

fn identify_pack() -> Vec<u8> {
    identify_pack_with_crc([0x36, 0x10, 0xa6, 0x86], "Hello World (Test) [!]")
}

#[test]
fn identify_matches_an_external_pack() {
    let temp = setup_temp_dir();
    fs::write(temp.child("hello.bin").path(), b"hello").expect("ROM fixture");
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("hello.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(json["command"], "identify");
    assert_eq!(json["status"], "succeeded");
    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Hello World (Test) [!]");
    assert_eq!(identify["matches"][0]["platform"], "Test System");
    assert_eq!(identify["matches"][0]["algorithm"], "components");
    assert_eq!(identify["matches"][0]["variant"], "raw");
}

#[test]
fn identify_prints_all_names_in_the_human_output() {
    let temp = setup_temp_dir();
    fs::write(temp.child("hello.bin").path(), b"hello").expect("ROM fixture");
    let mut games = rwfp1_games(&[([0x36, 0x10, 0xa6, 0x86], "Hello World (Test) [!]")], 5);
    games[0].alternate_names = vec!["Hello World (U) [!]".to_string()];
    fs::write(temp.child("test.pack").path(), encode_rwfp1(games)).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("hello.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
        ],
        0,
    );
    let text = String::from_utf8(output).expect("utf8 stdout");

    assert!(
        text.contains("Hello World (Test) [!]") && text.contains("Hello World (U) [!]"),
        "expected all names in the human output, got: {text}"
    );
}

#[test]
fn identify_reports_the_name_another_database_uses() {
    let temp = setup_temp_dir();
    fs::write(temp.child("hello.bin").path(), b"hello").expect("ROM fixture");
    let mut games = rwfp1_games(&[([0x36, 0x10, 0xa6, 0x86], "Hello World (Test) [!]")], 5);
    games[0].alternate_names = vec!["Hello World (U) [!]".to_string()];
    fs::write(temp.child("test.pack").path(), encode_rwfp1(games)).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("hello.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let identify = &parse_single_json_line(&output)["details"]["identify"];

    assert_eq!(
        identify["matches"][0]["alternate_names"][0],
        "Hello World (U) [!]"
    );
}

#[test]
fn identify_matches_a_brotli_pack() {
    let temp = setup_temp_dir();
    fs::write(temp.child("hello.bin").path(), b"hello").expect("ROM fixture");
    let mut compressed = Vec::new();
    {
        let mut encoder = brotli::CompressorWriter::new(&mut compressed, 4096, 5, 22);
        std::io::Write::write_all(&mut encoder, &identify_pack()).expect("brotli pack");
    }
    fs::write(temp.child("test.pack.br").path(), &compressed).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("hello.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("test.pack.br")
                .path()
                .to_str()
                .expect("pack path"),
            "--json",
        ],
        0,
    );
    let identify = &parse_single_json_line(&output)["details"]["identify"];

    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Hello World (Test) [!]");
}

#[test]
fn identify_rejects_a_pack_that_is_neither_raw_nor_brotli() {
    let temp = setup_temp_dir();
    fs::write(temp.child("hello.bin").path(), b"hello").expect("ROM fixture");
    fs::write(temp.child("test.pack").path(), b"not a pack at all").expect("junk pack");

    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "identify",
            "--input",
            temp.child("hello.bin").path().to_str().expect("ROM path"),
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
        ])
        .assert()
        .code(1)
        .get_output()
        .stderr
        .clone();

    let text = String::from_utf8(output).expect("utf8 stderr");
    assert!(
        text.contains("does not read as an RWFP1 pack or as a Brotli-compressed one"),
        "unexpected error: {text}"
    );
}

#[test]
fn identify_uses_built_in_packs_by_default() {
    let temp = setup_temp_dir();
    fs::write(
        temp.child("unknown.bin").path(),
        b"rom-weaver unknown fixture",
    )
    .expect("ROM fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("unknown.bin").path().to_str().expect("ROM path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["command"], "identify");
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["identify"]["status"], "unknown");
    assert_eq!(
        json["details"]["identify"]["matches"],
        serde_json::json!([])
    );
}

#[test]
fn identify_reads_a_rom_from_stdin() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let output = command_stdout_with_stdin(
        &[
            "identify",
            "--input",
            "-",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        b"hello",
        0,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["identify"]["status"], "matched");
    assert_eq!(json["details"]["identify"]["matches"][0]["variant"], "raw");
}

#[test]
fn identify_matches_a_manual_hash() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--hash",
            "3610A686",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(json["command"], "identify");
    assert_eq!(json["status"], "succeeded");
    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["input"], "3610a686");
    assert_eq!(identify["checksums"]["crc32"], "3610a686");
    assert_eq!(identify["matches"][0]["name"], "Hello World (Test) [!]");
    assert_eq!(identify["matches"][0]["algorithm"], "components");
    assert_eq!(identify["matches"][0]["variant"], "manual");
    // The whole point of a checks-only lookup: the record supplies the size and
    // the checksums the caller did not have.
    let expected = &identify["matches"][0]["expected_components"][0];
    assert_eq!(expected["size"], 5);
    assert_eq!(expected["crc32"], "3610a686");
    assert_eq!(expected["md5"], "5d41402abc4b2a76b9719d911017c592");
    assert_eq!(expected["sha1"], "aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d");
    assert_eq!(expected["hash_scope"], "full_file");
    assert_eq!(
        identify["components"][0]["md5"],
        "5d41402abc4b2a76b9719d911017c592"
    );
}

#[test]
fn identify_hash_with_a_database_pack_needs_no_home_directory() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
    // `env -i`: no HOME or XDG directories, so no installed-pack location.
    command.env_clear();
    // Without this, coverage profiles land in the crate and invalidate the WebAssembly artifact cache.
    if let Some(profile_file) = std::env::var_os("LLVM_PROFILE_FILE") {
        command.env("LLVM_PROFILE_FILE", profile_file);
    }
    let output = command
        .args([
            "identify",
            "--hash",
            "3610a686",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ])
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["identify"]["status"], "matched");
}

#[test]
fn identify_matches_a_whole_rom_check() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--hash",
            "3610A686",
            "--hash",
            "5d41402abc4b2a76b9719d911017c592",
            "--size",
            "5",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["checksums"]["crc32"], "3610a686");
    assert_eq!(
        identify["checksums"]["md5"],
        "5d41402abc4b2a76b9719d911017c592"
    );
    assert_eq!(identify["matches"][0]["name"], "Hello World (Test) [!]");
    assert_eq!(
        identify["matches"][0]["expected_components"][0]["sha1"],
        "aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d"
    );
}

#[test]
fn identify_rejects_two_values_for_one_algorithm() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--hash",
            "3610a686",
            "--hash",
            "deadbeef",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        2,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("two different crc32 values")
    );
}

#[test]
fn identify_rejects_a_size_without_a_hash() {
    let temp = setup_temp_dir();
    fs::write(temp.child("hello.bin").path(), b"hello").expect("ROM fixture");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            temp.child("hello.bin").path().to_str().expect("ROM path"),
            "--size",
            "5",
            "--json",
        ],
        2,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("--size only applies with --hash")
    );
}

#[test]
fn identify_reports_an_unknown_manual_hash() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--hash",
            "deadbeef",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);

    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["identify"]["status"], "unknown");
    assert_eq!(
        json["details"]["identify"]["matches"],
        serde_json::json!([])
    );
}

#[test]
fn identify_rejects_an_invalid_hash_length() {
    let output = command_stdout(&["identify", "--hash", "12345", "--json"], 2);
    let json = parse_single_json_line(&output);

    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("8 chars for crc32, 32 for md5, 40 for sha1, or 64 for sha256")
    );
}

#[test]
fn identify_requires_an_input_or_a_hash() {
    let output = command_stdout(&["identify", "--json"], 2);
    let json = parse_single_json_line(&output);

    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("identify needs a ROM, --hash, or --name")
    );
}

#[test]
fn identify_matches_a_headerless_variant_inside_gzip() {
    let temp = setup_temp_dir();
    let payload = (0..4096)
        .map(|index| ((index * 17) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("payload.bin").path(), &payload).expect("payload fixture");
    let crc32 = u32::from_str_radix(
        &checksum_value(temp.child("payload.bin").path(), "crc32"),
        16,
    )
    .expect("CRC32")
    .to_be_bytes();
    fs::write(temp.child("headered.nes").path(), with_nes_header(&payload))
        .expect("headered ROM fixture");
    let compressed = temp.child("headered.nes.gz");
    let output = File::create(compressed.path()).expect("create gzip fixture");
    let mut encoder = GzEncoder::new(output, DeflateCompression::default());
    encoder
        .write_all(&fs::read(temp.child("headered.nes").path()).expect("read ROM fixture"))
        .expect("write gzip fixture");
    encoder.finish().expect("finish gzip fixture");
    fs::write(
        temp.child("test.pack").path(),
        rwfp1_pack_with_size(
            &[(crc32, "Compressed Header Test [!]")],
            payload.len() as u64,
        ),
    )
    .expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--input",
            compressed.path().to_str().expect("ROM path"),
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["matches"][0]["name"], "Compressed Header Test [!]");
    assert_eq!(identify["matches"][0]["variant"], "remove-header");
}

#[test]
fn identify_searches_a_pack_by_name() {
    let temp = setup_temp_dir();
    let mut games = rwfp1_games(
        &[
            ([0x00, 0x00, 0x00, 0x01], "Super Mario World (USA)"),
            ([0x00, 0x00, 0x00, 0x02], "Mario Kart (USA)"),
        ],
        5,
    );
    games[0].dump_tags = vec!["!".to_string()];
    fs::write(temp.child("test.pack").path(), encode_rwfp1(games)).expect("identify pack");

    let output = command_stdout(
        &[
            "identify",
            "--database",
            temp.child("test.pack").path().to_str().expect("pack path"),
            "--name",
            "mario world",
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];

    assert_eq!(json["status"], "succeeded");
    assert_eq!(identify["status"], "matched");
    assert_eq!(identify["input"], "mario world");
    assert_eq!(identify["matches"][0]["name"], "Super Mario World (USA)");
    assert_eq!(identify["matches"][0]["algorithm"], "name");
    assert_eq!(identify["matches"][0]["dump_tags"][0], "!");
    assert!(identify["matches"][1].is_null(), "only one title matches");
}

#[test]
fn identify_by_name_needs_a_pack_selection() {
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["identify", "--name", "mario"])
        .assert()
        .code(2)
        .get_output()
        .stderr
        .clone();
    let text = String::from_utf8(output).expect("utf8 stderr");
    assert!(
        text.contains("--system") && text.contains("--database"),
        "expected both flags in the error, got: {text}"
    );
}

#[test]
fn identify_searches_title_index_including_partial_names_and_typos() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["nes", "snes"],
            "titles": [
                ["The Legend of Zelda", [0]],
                ["Zelda II - The Adventure of Link", [0]],
                ["The Legend of Zelda - A Link to the Past", [1]],
                ["Super Mario World", [1]]
            ]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");
    for query in ["zelda", "zelad"] {
        let output = command_stdout(
            &[
                "identify",
                "--title-index",
                index.path().to_str().expect("index path"),
                "--name",
                query,
                "--json",
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        let hits = json["details"]["identifyTitles"]["matches"]
            .as_array()
            .expect("title matches");
        assert_eq!(hits.len(), 3, "query {query}");
        assert!(hits.iter().any(|hit| hit["name"] == "The Legend of Zelda"));
        assert!(
            hits.iter()
                .any(|hit| hit["name"] == "Zelda II - The Adventure of Link")
        );
        assert!(hits.iter().all(|hit| hit["score"].is_number()));
    }
}

#[test]
fn identify_title_index_searches_roman_and_decimal_numerals_without_merging_rows() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["default", "optional"],
            "defaultPacks": [true, false],
            "titles": [
                ["Mega Man X", [0]],
                ["Mega Man 10", [1]],
                ["Mega Man XIV", [1]]
            ]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");

    for (query, expected) in [
        ("mega man 10", vec!["Mega Man 10", "Mega Man X"]),
        // Numeral literals are full tokens, so `x` cannot match inside `xiv`.
        ("MEGA MAN x", vec!["Mega Man X", "Mega Man 10"]),
    ] {
        let output = command_stdout(
            &[
                "identify",
                "--title-index",
                index.path().to_str().expect("index path"),
                "--name",
                query,
                "--json",
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        let hits = json["details"]["identifyTitles"]["matches"]
            .as_array()
            .expect("title matches")
            .iter()
            .map(|hit| hit["name"].as_str().expect("title name"))
            .collect::<Vec<_>>();
        assert_eq!(hits, expected, "query {query}");
    }
}

#[test]
fn identify_title_index_searches_system_names_and_aliases() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["nes", "snes", "sony-playstation", "sony-playstation-2"],
            "systems": [
                ["Nintendo Entertainment System", "nes", "famicom", "fc"],
                ["Nintendo Super Nintendo Entertainment System", "snes", "sfc", "super nintendo", "super famicom"],
                ["Sony PlayStation", "playstation", "psx", "ps1", "ps"],
                ["Sony PlayStation 2", "playstation 2", "play station 2", "ps2"]
            ],
            "titles": [
                ["Mario's Time Machine", [0, 1]],
                ["Super Mario World", [1]],
                ["Crash Bandicoot", [2]],
                ["Gran Turismo 4", [3]]
            ]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");
    for (query, expected_name, expected_slugs) in [
        ("mario snes", "Mario's Time Machine", vec!["snes"]),
        ("super famicom mario", "Super Mario World", vec!["snes"]),
        ("fc mario", "Mario's Time Machine", vec!["nes"]),
        (
            "playstation crahs",
            "Crash Bandicoot",
            vec!["sony-playstation"],
        ),
        ("ps crash", "Crash Bandicoot", vec!["sony-playstation"]),
        (
            "play station 2 gran turismo",
            "Gran Turismo 4",
            vec!["sony-playstation-2"],
        ),
        ("sfc", "Super Mario World", vec!["snes"]),
        ("snes", "Super Mario World", vec!["snes"]),
    ] {
        let output = command_stdout(
            &[
                "identify",
                "--title-index",
                index.path().to_str().expect("index path"),
                "--name",
                query,
                "--json",
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        let hits = json["details"]["identifyTitles"]["matches"]
            .as_array()
            .expect("title matches");
        let hit = hits
            .iter()
            .find(|hit| hit["name"] == expected_name)
            .unwrap_or_else(|| panic!("missing {expected_name} for {query}"));
        assert_eq!(hit["slugs"], serde_json::json!(expected_slugs), "{query}");
    }
}

#[test]
fn identify_title_index_uses_builtin_system_aliases_when_systems_are_absent() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["nintendo-super-nintendo-entertainment-system"],
            "titles": [["Super Mario World", [0]]]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");
    let output = command_stdout(
        &[
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "super famicom mario",
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let hits = json["details"]["identifyTitles"]["matches"]
        .as_array()
        .expect("title matches");
    assert_eq!(hits.len(), 1);
    assert_eq!(
        hits[0]["slugs"],
        serde_json::json!(["nintendo-super-nintendo-entertainment-system"])
    );
}

#[test]
fn identify_title_index_rejects_invalid_rows_even_when_query_does_not_match() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(index.path(), r#"{"format":"rom-weaver-identify-title-index-v1","packs":["nes"],"titles":[["Zelda",[1]]]}"#).expect("write invalid index");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "mario",
        ])
        .assert()
        .code(1)
        .get_output()
        .stderr
        .clone();
    assert!(
        String::from_utf8(output)
            .expect("stderr")
            .contains("invalid pack indexes")
    );
}

#[test]
fn identify_title_index_can_return_matches_beyond_the_default_limit() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    let titles: Vec<_> = (0..60)
        .map(|number| serde_json::json!([format!("Zelda {number}"), [0]]))
        .collect();
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1", "packs": ["nes"], "titles": titles
        }))
        .expect("index JSON"),
    )
    .expect("write title index");
    for (limit, expected) in [("50", 50), ("4294967295", 60)] {
        let output = command_stdout(
            &[
                "identify",
                "--title-index",
                index.path().to_str().expect("index path"),
                "--name",
                "zelda",
                "--limit",
                limit,
                "--json",
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        assert_eq!(
            json["details"]["identifyTitles"]["matches"]
                .as_array()
                .expect("matches")
                .len(),
            expected
        );
    }
}

#[test]
fn identify_title_index_prefers_default_packs_at_equal_scores_and_in_slug_order() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["optional", "default-a", "default-b"],
            "defaultPacks": [false, true, true],
            "titles": [
                ["Mario A", [0]],
                ["Mario B", [1]],
                ["Mario Shared", [0, 2, 1]]
            ]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");

    let output = command_stdout(
        &[
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "mario",
            "--limit",
            "1",
            "--json",
        ],
        0,
    );
    let hits = parse_single_json_line(&output)["details"]["identifyTitles"]["matches"]
        .as_array()
        .expect("title matches")
        .clone();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0]["name"], "Mario B");

    let output = command_stdout(
        &[
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "shared",
            "--json",
        ],
        0,
    );
    let hit = &parse_single_json_line(&output)["details"]["identifyTitles"]["matches"][0];
    assert_eq!(
        hit["slugs"],
        serde_json::json!(["default-b", "default-a", "optional"])
    );
}

#[test]
fn identify_title_index_keeps_a_better_optional_match_ahead_of_default_packs() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["optional", "default"],
            "defaultPacks": [false, true],
            "titles": [["Mario World", [0]], ["Mario World Extra", [1]]]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");
    let output = command_stdout(
        &[
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "mario world",
            "--limit",
            "1",
            "--json",
        ],
        0,
    );
    let hit = &parse_single_json_line(&output)["details"]["identifyTitles"]["matches"][0];
    assert_eq!(hit["name"], "Mario World");
}

#[test]
fn identify_title_index_does_not_restore_default_packs_excluded_by_system_matches() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        serde_json::to_vec(&serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["optional", "default"],
            "defaultPacks": [false, true],
            "systems": [["Optional Console"], ["Default Console"]],
            "titles": [["Mario", [0, 1]]]
        }))
        .expect("index JSON"),
    )
    .expect("write title index");
    let output = command_stdout(
        &[
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "mario optional console",
            "--json",
        ],
        0,
    );
    let hit = &parse_single_json_line(&output)["details"]["identifyTitles"]["matches"][0];
    assert_eq!(hit["slugs"], serde_json::json!(["optional"]));
}

#[test]
fn identify_title_index_keeps_alphabetical_order_without_default_pack_metadata() {
    let temp = setup_temp_dir();
    for default_packs in [None, Some(serde_json::json!([]))] {
        let index = temp.child("titles.json");
        let mut value = serde_json::json!({
            "format": "rom-weaver-identify-title-index-v1",
            "packs": ["optional", "default"],
            "titles": [["Mario A", [0]], ["Mario B", [1]]]
        });
        if let Some(default_packs) = default_packs {
            value["defaultPacks"] = default_packs;
        }
        fs::write(
            index.path(),
            serde_json::to_vec(&value).expect("index JSON"),
        )
        .expect("write title index");
        let output = command_stdout(
            &[
                "identify",
                "--title-index",
                index.path().to_str().expect("index path"),
                "--name",
                "mario",
                "--limit",
                "1",
                "--json",
            ],
            0,
        );
        let hit = &parse_single_json_line(&output)["details"]["identifyTitles"]["matches"][0];
        assert_eq!(hit["name"], "Mario A");
    }
}

#[test]
fn identify_title_index_rejects_misaligned_default_pack_metadata() {
    let temp = setup_temp_dir();
    let index = temp.child("titles.json");
    fs::write(
        index.path(),
        r#"{"format":"rom-weaver-identify-title-index-v1","packs":["nes","snes"],"defaultPacks":[true],"titles":[["Mario",[0]]]}"#,
    )
    .expect("write invalid index");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "identify",
            "--title-index",
            index.path().to_str().expect("index path"),
            "--name",
            "mario",
        ])
        .assert()
        .code(1)
        .get_output()
        .stderr
        .clone();
    assert!(
        String::from_utf8(output)
            .expect("stderr")
            .contains("defaultPacks must align with packs")
    );
}

#[test]
fn identify_reports_a_missing_input_as_its_own_command_failure() {
    let temp = setup_temp_dir();
    let missing = temp.child("missing.bin");
    let json = run_single_json_event(
        &[
            "identify",
            "--input",
            missing.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    assert_eq!(json["command"], "identify");
    assert_eq!(json["family"], "command");
    assert_eq!(json["format"], "identify");
    assert_eq!(json["status"], "failed");
}

#[test]
fn identify_hash_rejects_an_unknown_system() {
    let output = command_stdout(
        &[
            "identify", "--hash", "aaaaaaaa", "--system", "bogus", "--json",
        ],
        2,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("unknown system `bogus`"),
        "{json}"
    );
}

#[test]
fn identify_hash_with_size_matches_md5_and_sha1() {
    let temp = setup_temp_dir();
    fs::write(temp.child("test.pack").path(), identify_pack()).expect("identify pack");
    let pack = temp
        .child("test.pack")
        .path()
        .to_str()
        .expect("path")
        .to_owned();
    for (hash, size, status) in [
        ("5d41402abc4b2a76b9719d911017c592", "5", "matched"),
        ("aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d", "5", "matched"),
        ("aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d", "6", "unknown"),
    ] {
        let output = command_stdout(
            &[
                "identify",
                "--hash",
                hash,
                "--size",
                size,
                "--database",
                &pack,
                "--json",
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        assert_eq!(
            json["details"]["identify"]["status"], status,
            "hash={hash} size={size}"
        );
    }
}

#[test]
fn identify_title_index_error_names_the_path() {
    let output = command_stdout(
        &[
            "identify",
            "--title-index",
            "missing-title-index.json",
            "--name",
            "foo",
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    assert!(
        json.to_string().contains("missing-title-index.json"),
        "{json}"
    );
}

fn assert_default_pbp_rom_resolution(command: &str, source_name: &str) {
    let temp = setup_temp_dir();
    let source = temp.child(source_name);
    fs::write(source.path(), build_test_empty_psar_pbp()).expect("PBP fixture");
    let database = temp.child("test.pack");
    fs::write(database.path(), identify_pack()).expect("database fixture");
    let checksum = isolated_json_event(
        &temp,
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--no-extract",
            "--json",
        ],
        0,
    );
    let archive = temp.child("homebrew.zip");
    isolated_json_event(
        &temp,
        &[
            "compress",
            "--input",
            source.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let outer = temp.child("outer.tar.gz");
    write_tar_gz_fixture(&[(archive.path(), "homebrew.zip")], outer.path());
    for input in [source.path(), archive.path(), outer.path()] {
        let mut args = vec![command, "--input", input.to_str().expect("path"), "--json"];
        if command == "identify" {
            args.extend(["--database", database.path().to_str().expect("path")]);
        }
        let terminal = isolated_json_event(&temp, &args, 0);
        let details = if command == "identify" {
            &terminal["details"]["identify"]
        } else {
            &terminal["details"]
        };
        assert_eq!(
            details["checksums"]["sha1"],
            checksum["details"]["checksums"]["sha1"]
        );
        if command == "identify" {
            assert_eq!(details["detected_platform"], "Sony Playstation Portable");
        } else {
            assert_eq!(details["platform"], "Sony Playstation Portable");
            assert_eq!(details["size"], 256);
        }
    }
}

#[test]
fn checksum_default_preserves_empty_psar_pbp_rom() {
    assert_default_pbp_rom_resolution("checksum", "EBOOT.PBP");
}

#[test]
fn identify_default_preserves_empty_psar_pbp_rom() {
    assert_default_pbp_rom_resolution("identify", "EBOOT.PBP");
}

#[test]
fn checksum_and_identify_default_still_extract_disc_pbp() {
    let temp = setup_temp_dir();
    let disc = build_test_pbp_iso(72, 63);
    let raw = temp.child("expected.bin");
    fs::write(raw.path(), &disc).expect("raw fixture");
    let expected = isolated_json_event(
        &temp,
        &[
            "checksum",
            "--input",
            raw.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--no-extract",
            "--json",
        ],
        0,
    )["details"]["checksums"]["sha1"]
        .clone();
    let source = temp.child("disc.pbp");
    fs::write(
        source.path(),
        build_test_pbp_fixture(vec![("SLUS00001", disc)]),
    )
    .expect("PBP fixture");
    let database = temp.child("test.pack");
    fs::write(database.path(), identify_pack()).expect("database fixture");
    for command in ["checksum", "identify"] {
        let mut args = vec![
            command,
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ];
        if command == "identify" {
            args.extend(["--database", database.path().to_str().expect("path")]);
        }
        let ambiguous = isolated_json_event(&temp, &args, 1);
        assert!(
            ambiguous["label"]
                .as_str()
                .expect("label")
                .contains("ambiguous")
        );
        args.extend(["--select", "disc.bin"]);
        let terminal = isolated_json_event(&temp, &args, 0);
        let details = if command == "identify" {
            &terminal["details"]["identify"]
        } else {
            &terminal["details"]
        };
        assert_eq!(details["checksums"]["sha1"], expected);
    }
}

#[test]
fn checksum_default_preserves_extensionless_empty_psar_pbp_rom() {
    assert_default_pbp_rom_resolution("checksum", "homebrew");
}

#[test]
fn identify_default_preserves_extensionless_empty_psar_pbp_rom() {
    assert_default_pbp_rom_resolution("identify", "homebrew");
}

fn assert_stdin_pbp_rom_resolution(command: &str) {
    let temp = setup_temp_dir();
    let database = temp.child("test.pack");
    fs::write(database.path(), identify_pack()).expect("database fixture");
    let mut args = vec![command, "--input", "-", "--json"];
    if command == "identify" {
        args.extend(["--database", database.path().to_str().expect("path")]);
    }
    let mut process = Command::cargo_bin("rom-weaver").expect("binary");
    for key in [
        "HOME",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "XDG_STATE_HOME",
        "XDG_DATA_HOME",
        "TMPDIR",
    ] {
        process.env(key, temp.path());
    }
    let output = process
        .args(args)
        .write_stdin(build_test_empty_psar_pbp())
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();
    let terminal = parse_single_json_line(&output);
    let details = if command == "identify" {
        &terminal["details"]["identify"]
    } else {
        &terminal["details"]
    };
    let source = temp.child("expected.PBP");
    fs::write(source.path(), build_test_empty_psar_pbp()).expect("raw fixture");
    let expected = isolated_json_event(
        &temp,
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--no-extract",
            "--json",
        ],
        0,
    );
    assert_eq!(
        details["checksums"]["sha1"],
        expected["details"]["checksums"]["sha1"]
    );
    if command == "identify" {
        assert_eq!(details["detected_platform"], "Sony Playstation Portable");
    }
}

#[test]
fn checksum_stdin_preserves_empty_psar_pbp_rom() {
    assert_stdin_pbp_rom_resolution("checksum");
}

#[test]
fn identify_stdin_preserves_empty_psar_pbp_rom() {
    assert_stdin_pbp_rom_resolution("identify");
}

#[test]
fn identify_prints_the_hack_links_that_its_json_reports() {
    let temp = setup_temp_dir();
    let pack = temp.child("test.pack");
    fs::write(
        pack.path(),
        rwfp1_pack(&[([0xde, 0xad, 0xbe, 0xef], "Fixture Quest (USA)")]),
    )
    .expect("pack");
    let links = temp.child("links.json");
    fs::write(
        links.path(),
        r#"{"format":"rom-weaver-hack-links-v1","hubs":[],"games":[
            {"id":77,"platforms":["test-system"],"titles":["Fixture Quest"],"hasHacks":true}],
            "romhackPlaza":[{"url":"https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=84","platforms":["test-system"],"titles":["Fixture Quest"],"hasHacks":true}],
            "gamebanana":[{"id":6449,"platforms":["test-system"],"titles":["Fixture Quest"]}]}"#,
    )
    .expect("links");
    let pack_path = pack.path().to_str().expect("pack path");
    let links_path = links.path().to_str().expect("links path");
    let args = [
        "identify",
        "--hash",
        "deadbeef",
        "--database",
        pack_path,
        "--hack-links",
        links_path,
    ];
    let run = |extra: &[&str]| {
        String::from_utf8(command_stdout(&[&args[..], extra].concat(), 0)).expect("utf8")
    };
    let text = run(&[]);
    assert!(text.contains("Hack links:"), "{text}");
    assert!(
        text.contains("https://www.romhacking.net/games/77/"),
        "{text}"
    );
    assert!(
        text.contains("https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=84"),
        "{text}"
    );
    assert!(text.contains("https://gamebanana.com/games/6449"), "{text}");
    let json = run(&["--json"]);
    assert!(
        json.contains(r#""url":"https://www.romhacking.net/games/77/""#),
        "{json}"
    );
    assert!(
        json.contains(
            r#""url":"https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=84""#
        ),
        "{json}"
    );
    assert!(
        json.contains(r#""url":"https://gamebanana.com/games/6449""#),
        "{json}"
    );
    assert!(!json.contains(r#""kind":"search""#), "{json}");
}
