//! The identify and cheat data compiled into this binary, addressed as files
//! under a virtual root, so the disk readers serve it without a second code
//! path. A path outside that root reads from disk. See `build.rs`.

use std::{
    borrow::Cow,
    fs, io,
    path::{Path, PathBuf},
};

include!(concat!(env!("OUT_DIR"), "/builtin_data.rs"));

/// No real directory has this name; Windows cannot even create it.
const ROOT: &str = "<built-in>";

type Files = [(&'static str, &'static [u8])];

/// The data tree compiled in, when this build has one.
pub(crate) fn root() -> Option<PathBuf> {
    (!FILES.is_empty()).then(|| PathBuf::from(ROOT))
}

pub(crate) fn is_file(path: &Path) -> bool {
    match virtual_name(path) {
        Some(name) => find(FILES, &name).is_some(),
        None => path.is_file(),
    }
}

pub(crate) fn read(path: &Path) -> io::Result<Cow<'static, [u8]>> {
    match virtual_name(path) {
        Some(name) => find(FILES, &name)
            .map(Cow::Borrowed)
            .ok_or_else(|| io::ErrorKind::NotFound.into()),
        None => fs::read(path).map(Cow::Owned),
    }
}

pub(crate) fn len(path: &Path) -> io::Result<u64> {
    match virtual_name(path) {
        Some(name) => find(FILES, &name)
            .map(|bytes| bytes.len() as u64)
            .ok_or_else(|| io::ErrorKind::NotFound.into()),
        None => fs::metadata(path).map(|metadata| metadata.len()),
    }
}

/// The names of the entries in `directory`; none when it does not exist.
pub(crate) fn entry_names(directory: &Path) -> io::Result<Vec<String>> {
    if let Some(name) = virtual_name(directory) {
        return Ok(names_in(FILES, &name));
    }
    if !directory.is_dir() {
        return Ok(Vec::new());
    }
    fs::read_dir(directory)?
        .map(|entry| entry.map(|entry| entry.file_name().to_string_lossy().into_owned()))
        .collect()
}

/// The `/`-separated name below the virtual root, or `None` for a disk path.
fn virtual_name(path: &Path) -> Option<String> {
    let below = path.strip_prefix(ROOT).ok()?;
    Some(
        below
            .components()
            .map(|component| component.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/"),
    )
}

fn find(files: &Files, name: &str) -> Option<&'static [u8]> {
    files
        .iter()
        .find(|(candidate, _)| *candidate == name)
        .map(|(_, bytes)| *bytes)
}

fn names_in(files: &Files, directory: &str) -> Vec<String> {
    files
        .iter()
        .filter_map(|(name, _)| name.strip_prefix(directory)?.strip_prefix('/'))
        .filter(|rest| !rest.contains('/'))
        .map(str::to_string)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const TABLE: &Files = &[
        ("index.json", b"{}"),
        ("packs/a.pack.br", b"a"),
        ("packs/b.pack.br", b"bb"),
    ];

    #[test]
    fn only_paths_under_the_virtual_root_name_built_in_files() {
        let pack = Path::new(ROOT).join("packs").join("a.pack.br");
        assert_eq!(virtual_name(&pack).as_deref(), Some("packs/a.pack.br"));
        assert_eq!(virtual_name(Path::new("packs/a.pack.br")), None);
    }

    #[test]
    fn a_table_lookup_finds_files_and_lists_one_directory() {
        assert_eq!(find(TABLE, "packs/b.pack.br"), Some(b"bb".as_slice()));
        assert_eq!(find(TABLE, "packs/c.pack.br"), None);
        assert_eq!(names_in(TABLE, "packs"), ["a.pack.br", "b.pack.br"]);
        assert!(names_in(TABLE, "cheats").is_empty());
    }

    #[test]
    fn a_disk_path_still_reads_from_disk() {
        let temp = assert_fs::TempDir::new().expect("temporary directory");
        let file = temp.path().join("pack");
        fs::write(&file, b"disk").expect("fixture");
        assert!(is_file(&file));
        assert_eq!(len(&file).expect("length"), 4);
        assert_eq!(read(&file).expect("bytes").as_ref(), b"disk");
        assert_eq!(entry_names(temp.path()).expect("names"), ["pack"]);
        assert!(
            entry_names(&temp.path().join("none"))
                .expect("names")
                .is_empty()
        );
    }
}
