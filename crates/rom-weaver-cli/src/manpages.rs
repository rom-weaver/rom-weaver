use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
};

use clap::Command;
use rom_weaver_core::StagedOutput;

fn assert_documented(command: &Command, path: &[String]) {
    let invocation = path.join(" ");
    assert!(
        command.get_about().is_some(),
        "visible command `{invocation}` is missing about text"
    );
    for argument in command
        .get_arguments()
        .filter(|argument| !argument.is_hide_set())
    {
        assert!(
            argument.get_help().is_some(),
            "visible argument `{}` on `{invocation}` is missing help text",
            argument.get_id()
        );
    }
    for subcommand in command
        .get_subcommands()
        .filter(|subcommand| !subcommand.is_hide_set() && subcommand.get_name() != "help")
    {
        let mut subcommand_path = path.to_vec();
        subcommand_path.push(subcommand.get_name().to_string());
        assert_documented(subcommand, &subcommand_path);
    }
}

/// Subcommands carry no version of their own, so every page takes the root's.
/// Without it the `.TH` header ends in an empty source string.
fn collect_pages(
    command: &Command,
    version: &str,
    path: &[String],
    pages: &mut BTreeMap<String, Vec<u8>>,
) {
    let page_name = path.join("-");
    let invocation = path.join(" ");
    let mut page_command = command
        .clone()
        .name(page_name.clone())
        .bin_name(invocation)
        .version(version.to_string());
    for subcommand in page_command
        .get_subcommands_mut()
        .filter(|subcommand| subcommand.get_name() == "help")
    {
        *subcommand = subcommand.clone().hide(true);
    }
    page_command.build();

    let mut rendered = Vec::new();
    clap_mangen::Man::new(page_command)
        .render(&mut rendered)
        .expect("render man page");
    let rendered = String::from_utf8(rendered)
        .expect("man page is UTF-8")
        .lines()
        .map(str::trim_end)
        .collect::<Vec<_>>()
        .join("\n")
        + "\n";
    pages.insert(format!("{page_name}.1"), rendered.into_bytes());

    for subcommand in command
        .get_subcommands()
        .filter(|subcommand| !subcommand.is_hide_set() && subcommand.get_name() != "help")
    {
        let mut subcommand_path = path.to_vec();
        subcommand_path.push(subcommand.get_name().to_string());
        collect_pages(subcommand, version, &subcommand_path, pages);
    }
}

/// Render the same man pages that release packaging publishes.
pub fn generated_man_pages() -> BTreeMap<String, Vec<u8>> {
    let mut command = crate::cli::cli_command();
    command.build();
    let root = command.get_name().to_string();
    assert_documented(&command, std::slice::from_ref(&root));
    let mut pages = BTreeMap::new();
    let version = command
        .get_version()
        .expect("root command carries the package version")
        .to_string();
    collect_pages(&command, &version, &[root], &mut pages);
    for suffix in ["", "-create", "-parse", "-schema"] {
        let canonical = format!("rom-weaver-weave{suffix}.1");
        let legacy = format!("rom-weaver-bundle{suffix}.1");
        pages.insert(legacy, pages[&canonical].clone());
    }
    pages
}

pub fn page_name(topics: &[String]) -> String {
    let path = match topics {
        [root, ..] if root == "rom-weaver" => topics.to_vec(),
        [page] if page.starts_with("rom-weaver-") => topics.to_vec(),
        _ => std::iter::once("rom-weaver".to_string())
            .chain(topics.iter().cloned())
            .collect(),
    };
    format!("{}.1", path.join("-"))
}

/// The man page install directory, or `None` when no user data directory can be resolved.
pub fn default_man_dir() -> Option<PathBuf> {
    if let Some(path) = crate::env_paths::env_dir("ROM_WEAVER_MAN_DIR") {
        return Some(path);
    }

    #[cfg(windows)]
    {
        return crate::env_paths::env_dir("LOCALAPPDATA")
            .map(|path| path.join("rom-weaver").join("docs").join("man"));
    }

    #[cfg(not(windows))]
    {
        if let Some(path) = crate::env_paths::xdg_data_home() {
            return Some(path.join("man").join("man1"));
        }
        crate::env_paths::env_dir("HOME").map(|path| path.join(".local/share/man/man1"))
    }
}

pub fn write_man_pages(
    pages: &BTreeMap<String, Vec<u8>>,
    output_dir: &Path,
    selected_page: Option<&str>,
) -> io::Result<usize> {
    fs::create_dir_all(output_dir)?;
    let entries = pages.iter().filter(|(name, _)| {
        selected_page.is_none_or(|selected_page| selected_page == name.as_str())
    });
    let mut count = 0;
    for (name, contents) in entries {
        // Staged, so a failed write keeps the page already installed.
        let staged = StagedOutput::new(&output_dir.join(name)).map_err(io::Error::other)?;
        fs::write(staged.path(), contents)?;
        staged.commit().map_err(io::Error::other)?;
        count += 1;
    }
    Ok(count)
}

/// Hidden old command paths, which get no page, and the paths that replaced them.
const MOVED_COMMANDS: &[(&[&str], &[&str])] = &[
    (&["identify", "database"], &["database"]),
    (&["tools", "ppf-undo"], &["patch", "undo"]),
    (&["tools", "chd-verify"], &["verify"]),
    (&["tools", "msu1"], &["rename"]),
    (&["tools", "lpl"], &["playlist"]),
];

/// Like [`page_name`], but maps alternate names (`inspect`, `bundle`, ...) and
/// [`MOVED_COMMANDS`] to canonical commands.
pub fn page_name_with_aliases(topics: &[String]) -> String {
    let mut command = crate::cli::cli_command();
    command.build();
    let mut canonical = Vec::new();
    let mut current = &command;
    for (index, topic) in topics.iter().enumerate() {
        if index == 0 && topic == current.get_name() {
            continue;
        }
        let Some(sub) = current
            .get_subcommands()
            .find(|sub| sub.get_name() == topic || sub.get_all_aliases().any(|a| a == topic))
        else {
            canonical.extend(topics[index..].iter().cloned());
            break;
        };
        canonical.push(sub.get_name().to_string());
        current = sub;
    }
    let moved = MOVED_COMMANDS.iter().find(|(old, _)| {
        let start = canonical.iter().take(old.len()).map(String::as_str);
        start.eq(old.iter().copied())
    });
    if let Some((old, new)) = moved {
        canonical.splice(..old.len(), new.iter().map(ToString::to_string));
    }
    tracing::debug!(?topics, ?canonical, "resolved man page alias");
    page_name(&canonical)
}

#[cfg(test)]
mod tests {
    use assert_fs::TempDir;

    use super::{default_man_dir, generated_man_pages, page_name, write_man_pages};

    #[test]
    fn generated_pages_include_the_man_installer() {
        let pages = generated_man_pages();
        assert!(pages.contains_key("rom-weaver.1"));
        assert!(pages.contains_key("rom-weaver-man.1"));
    }

    #[test]
    fn every_page_header_carries_the_version() {
        let version = format!("\"rom-weaver-checksum {}\"", env!("CARGO_PKG_VERSION"));
        let pages = generated_man_pages();
        let checksum = String::from_utf8(pages["rom-weaver-checksum.1"].clone()).expect("utf-8");
        assert!(checksum.contains(&version), "{checksum}");
        for (name, page) in &pages {
            let page = String::from_utf8(page.clone()).expect("utf-8");
            let header = page
                .lines()
                .find(|line| line.starts_with(".TH"))
                .expect("header");
            assert!(
                header.ends_with(&format!("{}\"", env!("CARGO_PKG_VERSION"))),
                "{name}: {header}"
            );
        }
    }

    #[test]
    fn legacy_recipe_pages_match_canonical_pages() {
        let pages = generated_man_pages();
        for suffix in ["", "-create", "-parse", "-schema"] {
            assert_eq!(
                pages[&format!("rom-weaver-bundle{suffix}.1")],
                pages[&format!("rom-weaver-weave{suffix}.1")],
            );
        }
    }

    #[test]
    fn page_names_accept_paths_and_canonical_names() {
        assert_eq!(page_name(&[]), "rom-weaver.1");
        assert_eq!(
            page_name(&["patch".to_string(), "apply".to_string()]),
            "rom-weaver-patch-apply.1"
        );
        assert_eq!(
            page_name(&["rom-weaver-patch-apply".to_string()]),
            "rom-weaver-patch-apply.1"
        );
    }

    #[test]
    fn writes_all_or_one_page_without_removing_other_files() {
        let pages = generated_man_pages();
        let directory = TempDir::new().expect("create temp directory");
        std::fs::write(directory.path().join("keep.txt"), "keep").expect("write sentinel");

        let count = write_man_pages(&pages, directory.path(), None).expect("write pages");
        assert_eq!(count, pages.len());
        assert_eq!(
            std::fs::read_to_string(directory.path().join("keep.txt")).expect("read sentinel"),
            "keep"
        );

        let selected = TempDir::new().expect("create selected temp directory");
        let count = write_man_pages(&pages, selected.path(), Some("rom-weaver-extract.1"))
            .expect("write selected page");
        assert_eq!(count, 1);
        assert!(selected.path().join("rom-weaver-extract.1").is_file());
        assert!(!selected.path().join("rom-weaver.1").exists());
    }

    #[test]
    fn default_path_has_a_user_scope() {
        use crate::env_paths::env_dir;

        let path = default_man_dir().expect("a user man directory");
        if let Some(selected) = env_dir("ROM_WEAVER_MAN_DIR") {
            assert_eq!(path, selected);
        } else if cfg!(windows) {
            let local = env_dir("LOCALAPPDATA").expect("LOCALAPPDATA");
            assert_eq!(path, local.join("rom-weaver").join("docs").join("man"));
        } else {
            let data = crate::env_paths::xdg_data_home()
                .or_else(|| env_dir("HOME").map(|home| home.join(".local/share")))
                .expect("XDG_DATA_HOME or HOME");
            assert_eq!(path, data.join("man").join("man1"));
        }
    }
}
