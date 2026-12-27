use super::*;

#[test]
fn bad_dump_tags_are_the_b_codes_only() {
    for tag in [
        "b",
        "b1",
        "b10",
        "ba",
        "b1C",
        "b1+C",
        "b1+2C",
        "b corrupt file",
    ] {
        assert!(is_bad_dump_tag(tag), "{tag}");
    }
    for tag in [
        "",
        "!",
        "a1",
        "o1",
        "h1",
        "BF",
        "basic",
        "budget",
        "bootleg",
        "background blue",
    ] {
        assert!(!is_bad_dump_tag(tag), "{tag}");
    }
}

#[test]
fn kept_extension_treats_a_known_pair_as_one() {
    for (name, extension) in [
        ("game.nes", ".nes"),
        ("Game (v1.0).SFC", ".SFC"),
        ("game.sfc.zip", ".zip"),
        ("game.XISO.iso", ".XISO.iso"),
        ("game.tar.gz", ".tar.gz"),
        ("game", ""),
        ("Dr. Mario", ""),
    ] {
        assert_eq!(kept_extension(name), extension, "{name}");
    }
}

#[test]
fn set_parts_are_found_by_name() {
    let beside = |names: &[&str]| names.iter().map(|name| (*name).to_string()).collect();
    for (name, partners) in [
        ("Game.7z.001", &[][..]),
        ("Game.part1.rar", &[]),
        ("Game.wbfs", &["game.wbf1"]),
        ("Game.IMG", &["game.ccd"]),
        ("Game.zip", &["game.z01"]),
    ] {
        assert!(is_part_of_a_set(name, &beside(partners)), "{name}");
    }
    for (name, partners) in [
        ("Game.wbfs", &["other.wbf1"][..]),
        ("Game (v1.1).nes", &[]),
        ("Game part 1.nes", &[]),
        ("Game.32x", &[]),
    ] {
        assert!(!is_part_of_a_set(name, &beside(partners)), "{name}");
    }
}
