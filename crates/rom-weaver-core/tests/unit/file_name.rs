use serde::Deserialize;

use super::{FileNameRule, NAME_BYTE_LIMIT, number_file_name};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TooLong {
    unit: String,
    count: usize,
    suffix: String,
    keeps: usize,
    #[serde(default)]
    drops_suffix: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cases {
    default: Vec<(String, String)>,
    underscore: Vec<(String, String)>,
    keep: Vec<(String, String)>,
    too_long: Vec<TooLong>,
}

fn cases() -> Cases {
    serde_json::from_str(include_str!("../fixtures/file-name-rule.json")).expect("shared cases")
}

fn underscore() -> FileNameRule {
    FileNameRule::with_replacement('_').expect("underscore")
}

#[test]
fn names_follow_the_cases_shared_with_the_web_app() {
    let cases = cases();
    for (rule, cases) in [
        (FileNameRule::default(), cases.default),
        (underscore(), cases.underscore),
        (FileNameRule::keeping_names(), cases.keep),
    ] {
        for (name, expected) in cases {
            assert_eq!(rule.clean(&name), expected, "{name:?}");
            assert_eq!(rule.clean(&expected), expected, "cleaning twice: {name:?}");
        }
    }
}

#[test]
fn long_names_are_cut_at_a_character_and_keep_their_extension() {
    for case in cases().too_long {
        let name = format!("{}{}", case.unit.repeat(case.count), case.suffix);
        let suffix = if case.drops_suffix { "" } else { &case.suffix };
        let expected = format!("{}{suffix}", case.unit.repeat(case.keeps));
        assert_eq!(FileNameRule::default().clean(&name), expected);
        assert!(expected.len() <= NAME_BYTE_LIMIT);
    }
}

#[test]
fn a_replacement_must_fit_in_a_file_name() {
    for refused in "<>:\"/\\|?*\n\0".chars() {
        assert_eq!(FileNameRule::with_replacement(refused), None, "{refused:?}");
    }
    // A dot or space cannot stand for a whole name.
    for blank in ['.', ' '] {
        let rule = FileNameRule::with_replacement(blank).expect("usable inside a name");
        assert_eq!(rule.clean("a:b"), format!("a{blank}b"));
        assert_eq!(rule.clean_or_placeholder("?"), "_");
        assert_eq!(rule.clean("CON"), "CON_");
    }
    let dash = FileNameRule::with_replacement('-').expect("dash");
    assert_eq!(dash.clean("CON.a:b"), "CON-.a-b");
}

#[test]
fn a_path_keeps_its_folders_and_a_name_with_nothing_left_gets_a_placeholder() {
    let rule = FileNameRule::default();
    assert_eq!(
        rule.clean_path("Vol. 1: A./???/b*.bin"),
        "Vol. 1 - A/_/b.bin"
    );
    assert_eq!(rule.clean_path("A: B/C:d.bin"), "A - B/C - d.bin");
    assert_eq!(rule.clean_path("/./a?/../b"), "/./a/../b");
}

#[test]
fn a_numbered_name_keeps_its_extension_and_fits() {
    assert_eq!(number_file_name("Game.bin", 2), "Game (2).bin");
    assert_eq!(number_file_name("Game", 10), "Game (10)");
    let long = number_file_name(&format!("{}.bin", "a".repeat(251)), 2);
    assert_eq!(long, format!("{} (2).bin", "a".repeat(247)));
}
