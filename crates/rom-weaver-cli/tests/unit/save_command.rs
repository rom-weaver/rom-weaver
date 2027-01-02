use super::*;

#[test]
fn an_edited_save_is_named_after_its_source() {
    let temp = assert_fs::TempDir::new().expect("temp dir");
    let folder = temp.path();
    let named = |input: &str, extension: Option<&str>| {
        let output = resolve_save_output(&folder.join(input), None, extension).expect("a name");
        output.strip_prefix(folder).expect("same folder").to_owned()
    };
    assert_eq!(named("game.srm", None), Path::new("game-edited.srm"));
    assert_eq!(named("game.srm", Some("sav")), Path::new("game-edited.sav"));
    assert_eq!(named("game", None), Path::new("game-edited"));
    // A name that ends in a dot has an empty extension.
    assert_eq!(named("game.", None), Path::new("game-edited"));
}
