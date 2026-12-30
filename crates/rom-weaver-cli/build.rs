//! Compiles the identify and cheat data into release binaries.
//!
//! `ROM_WEAVER_BUILTIN_IDENTIFY_DIR` names a data tree (`index.json`,
//! `catalog.json`, `packs/`, `cheats/`), absolute or relative to the workspace
//! root. When `ROM_WEAVER_BUILTIN_IDENTIFY_DIR` is unset, the table is empty.
//! The binary then reads this data from disk only, which keeps the published
//! crate small.

use std::{
    env,
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
};

const DIR_ENV: &str = "ROM_WEAVER_BUILTIN_IDENTIFY_DIR";

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-env-changed={DIR_ENV}");

    let mut files = Vec::new();
    let wasm = env::var("CARGO_CFG_TARGET_ARCH").is_ok_and(|arch| arch == "wasm32");
    let bundled = env::var_os("CARGO_FEATURE_BUNDLED_IDENTIFY_DATA").is_some();
    if bundled
        && !wasm
        && let Some(value) = env::var_os(DIR_ENV).filter(|value| !value.is_empty())
    {
        let manifest_dir = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").expect("manifest dir"));
        // `join` keeps an absolute value as it is.
        let root = manifest_dir.join("../..").join(value);
        for required in ["index.json", "catalog.json"] {
            assert!(
                root.join(required).is_file(),
                "{DIR_ENV} has no {required}: {}",
                root.display()
            );
        }
        println!("cargo:rerun-if-changed={}", root.display());
        collect(&root, &root, &mut files);
        files.sort();
    }

    let mut table = String::from("static FILES: &[(&str, &[u8])] = &[\n");
    for (name, path) in &files {
        let path = path.to_str().expect("identify data path is UTF-8");
        writeln!(table, "    ({name:?}, include_bytes!({path:?})),").expect("write table");
    }
    table.push_str("];\n");
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("out dir"));
    fs::write(out.join("builtin_data.rs"), table).expect("write built-in data table");
}

/// Every file under `directory`, keyed by its `/`-separated path below `root`.
fn collect(root: &Path, directory: &Path, files: &mut Vec<(String, PathBuf)>) {
    for entry in fs::read_dir(directory).expect("read identify data directory") {
        let path = entry.expect("read identify data entry").path();
        if path.is_dir() {
            collect(root, &path, files);
            continue;
        }
        let name = path
            .strip_prefix(root)
            .expect("entry is below the root")
            .components()
            .map(|component| {
                component
                    .as_os_str()
                    .to_str()
                    .expect("identify data name is UTF-8")
            })
            .collect::<Vec<_>>()
            .join("/");
        files.push((name, path));
    }
}
