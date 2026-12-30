use serde::Deserialize;
use serde_json::Value;

use super::{
    IdentifiedRom, LplSource, RetroArchPlaylist, build_playlist, check_paths_are_unique,
    db_name_field, device_path, render_playlist,
};

/// Cases the webapp's `lpl-playlist.test.ts` also runs. Both sides MUST write the same playlist.
const CASES: &str = include_str!("../fixtures/retroarch-lpl-cases.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cases {
    header: serde_json::Map<String, Value>,
    device_paths: Vec<DevicePathCase>,
    db_names: Vec<DbNameCase>,
    playlists: Vec<PlaylistCase>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DevicePathCase {
    prefix: String,
    file_name: String,
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DbNameCase {
    name: String,
    db_name: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlaylistCase {
    name: String,
    db_name: String,
    allow_unidentified: bool,
    files: Vec<FileCase>,
    expected: Value,
}

#[derive(Deserialize)]
struct FileCase {
    input: String,
    path: String,
    roms: Vec<RomCase>,
}

#[derive(Deserialize)]
struct RomCase {
    crc32: Option<String>,
    titles: Vec<String>,
}

fn cases() -> Cases {
    serde_json::from_str(CASES).expect("RetroArch playlist cases")
}

fn sources(files: Vec<FileCase>) -> Vec<LplSource> {
    files
        .into_iter()
        .map(|file| LplSource {
            file_name: file.input.clone(),
            input: file.input,
            path: file.path,
            roms: file
                .roms
                .into_iter()
                .map(|rom| IdentifiedRom {
                    crc32: rom.crc32,
                    titles: rom.titles,
                })
                .collect(),
            reason: None,
        })
        .collect()
}

/// Runs a case as a `.lpl` playlist run does. Paths are checked before anything is identified.
fn plan(case: PlaylistCase) -> super::Result<(RetroArchPlaylist, Vec<String>)> {
    let sources = sources(case.files);
    check_paths_are_unique(sources.iter().map(|source| source.path.as_str()))?;
    build_playlist(&sources, &case.db_name, case.allow_unidentified)
}

#[test]
fn device_paths_follow_the_prefix_separator() {
    for case in cases().device_paths {
        assert_eq!(
            device_path(&case.prefix, &case.file_name),
            case.path,
            "{}",
            case.prefix
        );
    }
}

#[test]
fn database_names_end_in_lpl_and_refuse_path_characters() {
    for case in cases().db_names {
        assert_eq!(
            db_name_field(&case.name).ok(),
            case.db_name,
            "{:?}",
            case.name
        );
    }
}

#[test]
fn playlists_match_the_shared_cases() {
    let Cases {
        header, playlists, ..
    } = cases();
    for case in playlists {
        let name = case.name.clone();
        let expected = case.expected.clone();
        let result = plan(case);
        match expected.get("error").and_then(Value::as_str) {
            Some("unidentified") => {
                let message = result.expect_err(&name).to_string();
                for file in expected["files"].as_array().expect("files") {
                    let file = file.as_str().expect("file");
                    assert!(
                        message.contains(&format!("`{file}`: ")),
                        "{name}: {message}"
                    );
                }
                assert!(
                    message.contains("--allow-unidentified"),
                    "{name}: {message}"
                );
            }
            Some("duplicate") => {
                let message = result.expect_err(&name).to_string();
                let path = expected["path"].as_str().expect("path");
                assert!(message.contains(&format!("`{path}`")), "{name}: {message}");
            }
            Some(other) => panic!("{name}: unknown expected error {other}"),
            None => {
                let (playlist, unidentified) = result.expect(&name);
                let mut document = header.clone();
                document.insert("items".to_string(), expected["items"].clone());
                assert_eq!(
                    serde_json::to_value(&playlist).expect("playlist"),
                    Value::Object(document),
                    "{name}"
                );
                assert_eq!(
                    serde_json::to_value(unidentified).expect("unidentified"),
                    expected["unidentified"],
                    "{name}"
                );
            }
        }
    }
}

/// RetroArch writes two-space indented JSON; the webapp's `JSON.stringify(playlist, null, 2)`
/// gives the same bytes.
#[test]
fn renders_two_space_json_with_a_final_newline() {
    let case = cases().playlists.into_iter().next().expect("first case");
    let (playlist, _) = plan(case).expect("first case builds");
    let text = render_playlist(&playlist).expect("render");
    assert!(
        text.starts_with("{\n  \"version\": \"1.5\",\n  \"default_core_path\": \"\",\n"),
        "{text}"
    );
    assert!(
        text.contains("\n      \"crc32\": \"B19ED489|crc\",\n"),
        "{text}"
    );
    assert!(text.ends_with("\n  ]\n}\n"), "{text}");
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn identify_progress_counts_the_inputs_already_done() {
    use std::sync::Arc;

    use rom_weaver_core::{NoninteractivePrompter, ProgressSink, RecordingProgressSink};

    use super::{CliApp, IdentifyPackRequest, IdentifyPackSources, LplInput, ThreadBudget};

    let dir = std::env::temp_dir().join(format!("rw-lpl-progress-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("scratch dir");
    let sink = Arc::new(RecordingProgressSink::default());
    let app = CliApp::new(
        Arc::clone(&sink) as Arc<dyn ProgressSink>,
        Arc::new(NoninteractivePrompter),
        // Emit progress events.
        true,
        false,
        false,
    );
    let packs = IdentifyPackSources::open(IdentifyPackRequest {
        database: Vec::new(),
        system: None,
        database_dir: Some(dir.clone()),
        exhaustive_database_search: false,
        hack_links: None,
    })
    .unwrap_or_else(|_| panic!("open an empty identify database"));
    let inputs: Vec<LplInput> = ["a.bin", "b.bin"]
        .into_iter()
        .map(|name| {
            std::fs::write(dir.join(name), name).expect("write input");
            LplInput {
                input: dir.join(name),
                path: name.to_string(),
                file_name: name.to_string(),
            }
        })
        .collect();

    app.identify_lpl_inputs(&inputs, &packs, ThreadBudget::Fixed(1))
        .expect("identify both inputs");

    let percents: Vec<Option<f32>> = sink
        .snapshot()
        .into_iter()
        .filter(|event| event.label.starts_with("identifying "))
        .filter(|event| event.command == super::LPL_COMMAND)
        .map(|event| event.percent)
        .collect();
    assert_eq!(percents, [Some(0.0), Some(50.0)]);
    let _ = std::fs::remove_dir_all(&dir);
}
