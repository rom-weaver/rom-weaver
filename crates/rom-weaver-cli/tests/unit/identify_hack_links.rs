use super::*;

const NES: &str = "Nintendo - Nintendo Entertainment System";
const SNES: &str = "Nintendo - Super Nintendo Entertainment System";

const DATA: &str = r#"{
  "format": "rom-weaver-hack-links-v1",
  "hubs": [{
    "site": "SMW Central",
    "label": "Super Mario World hacks",
    "url": "https://www.smwcentral.net/?p=section&s=smwhacks",
    "platforms": ["nintendo-super-nintendo-entertainment-system"],
    "titles": ["Super Mario World"]
  }],
  "games": [
    {"id": 1, "platforms": ["nintendo-nintendo-entertainment-system"],
     "titles": ["The Legend of Zelda"], "hasHacks": true, "hasTranslations": true},
    {"id": 2, "platforms": ["nintendo-super-nintendo-entertainment-system"],
     "titles": ["The Legend of Zelda: A Link to the Past"], "hasHacks": true},
    {"id": 3, "platforms": ["nintendo-super-nintendo-entertainment-system"],
     "titles": ["Super Mario World"], "crc32": ["b19ed489"], "hasHacks": true},
    {"id": 4, "platforms": ["nintendo-nintendo-entertainment-system"],
     "titles": ["Hashed Game"], "sha1": ["6b47bb75d16514b6a476aa0c73a683a2a4c18765"]}
  ]
}"#;

fn title(name: &str, platform: &str) -> IdentifyTitleMatch {
    serde_json::from_value(json!({
        "name": name, "platform": platform, "algorithm": "crc32",
        "variant": "raw", "database": "test.pack",
    }))
    .expect("title match")
}

fn with_hash(mut title: IdentifyTitleMatch, algorithm: &str, hash: &str) -> IdentifyTitleMatch {
    let component = json!({"role": "primary_payload", "ordinal": 0, "size": 1, algorithm: hash});
    title.expected_components = vec![serde_json::from_value(component).expect("component")];
    title
}

fn source(data: &str) -> (assert_fs::TempDir, HackLinkSource) {
    let dir = assert_fs::TempDir::new().expect("temp dir");
    let path = dir.path().join("links.json");
    fs::write(&path, data).expect("write links");
    (dir, HackLinkSource::new(Some(path), None))
}

fn annotated(source: &HackLinkSource, title: IdentifyTitleMatch) -> Vec<IdentifyHackLink> {
    let mut matches = [title];
    source.annotate(&mut matches);
    std::mem::take(&mut matches[0].hack_links)
}

fn urls(links: &[IdentifyHackLink]) -> Vec<&str> {
    links.iter().map(|link| link.url.as_str()).collect()
}

#[test]
fn titles_match_across_database_naming_styles_on_the_same_platform() {
    let (_dir, source) = source(DATA);
    for (name, platform, expected) in [
        ("Legend of Zelda, The (USA) (Rev 1)", NES, 1),
        ("Legend of Zelda, The - A Link to the Past (USA)", SNES, 2),
    ] {
        let links = annotated(&source, title(name, platform));
        assert_eq!(
            urls(&links),
            [format!("https://www.romhacking.net/games/{expected}/")],
            "{name}"
        );
        assert_eq!(links[0].kind, IdentifyHackLinkKind::Direct);
    }
    let other_platform = annotated(&source, title("Legend of Zelda, The (USA)", SNES));
    assert!(
        other_platform
            .iter()
            .all(|link| link.kind == IdentifyHackLinkKind::Search)
    );
}

#[test]
fn an_alternate_name_reaches_the_direct_page() {
    let (_dir, source) = source(DATA);
    let mut renamed = title("Zelda no Densetsu (Japan)", NES);
    renamed.alternate_names = vec!["Legend of Zelda, The (J)".to_string()];
    assert_eq!(
        urls(&annotated(&source, renamed)),
        ["https://www.romhacking.net/games/1/"]
    );
}

#[test]
fn a_rom_hash_wins_over_the_title() {
    let (_dir, source) = source(DATA);
    let by_crc32 = with_hash(title("Legend of Zelda, The", NES), "crc32", "B19ED489");
    assert_eq!(
        urls(&annotated(&source, by_crc32)),
        ["https://www.romhacking.net/games/3/"]
    );
    let by_sha1 = with_hash(
        title("Unlisted Name", NES),
        "sha1",
        "6b47bb75d16514b6a476aa0c73a683a2a4c18765",
    );
    assert_eq!(
        urls(&annotated(&source, by_sha1)),
        ["https://www.romhacking.net/games/4/"]
    );
}

#[test]
fn a_franchise_hub_joins_the_game_page() {
    let (_dir, source) = source(DATA);
    assert_eq!(
        urls(&annotated(&source, title("Super Mario World (USA)", SNES))),
        [
            "https://www.romhacking.net/games/3/",
            "https://www.smwcentral.net/?p=section&s=smwhacks"
        ]
    );
}

#[test]
fn missing_and_invalid_data_fall_back_to_encoded_searches() {
    let missing = HackLinkSource::new(Some(PathBuf::from("/nonexistent/links.json")), None);
    let (_dir, invalid) = source(r#"{"format":"other","games":[],"hubs":[]}"#);
    for source in [missing, invalid] {
        let links = annotated(&source, title("Tom & Jerry, The - Pokémon (USA) [!]", NES));
        assert_eq!(
            urls(&links),
            [
                "https://www.romhacking.net/?page=games&perpage=20&title=Tom%20%26%20Jerry%3A%20Pok%C3%A9mon",
                "https://romhackplaza.org/?s=Tom%20%26%20Jerry%3A%20Pok%C3%A9mon"
            ]
        );
        assert!(
            links
                .iter()
                .all(|link| link.kind == IdentifyHackLinkKind::Search)
        );
    }
}

#[test]
fn a_title_with_only_tags_gets_no_links() {
    let (_dir, source) = source(DATA);
    assert!(annotated(&source, title("(USA)", NES)).is_empty());
}
