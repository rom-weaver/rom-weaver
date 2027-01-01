use super::*;
use flate2::{Compression, write::GzEncoder};

fn fixture() -> Vec<(String, Vec<u8>)> {
    let runner = b"#!/bin/sh\nexit 0\n".to_vec();
    let core = b"fixture core".to_vec();
    let manifest = json!({
        "schemaVersion": 1, "platform": PLATFORM,
        "retroarch": { "path": retroarch_path(), "revision": "a".repeat(40),
            "sha256": sha256_hex(&runner) },
        "cores": [{ "id": "fceumm", "platform": "nes", "path": format!("cores/fceumm_libretro.{}", core_extension()),
            "revision": "b".repeat(40), "sha256": sha256_hex(&core) }],
    });
    vec![
        (
            "manifest.json".into(),
            serde_json::to_vec(&manifest).unwrap(),
        ),
        (retroarch_path().into(), runner),
        (format!("cores/fceumm_libretro.{}", core_extension()), core),
    ]
}

fn archive(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let encoder = GzEncoder::new(Vec::new(), Compression::default());
    let mut builder = tar::Builder::new(encoder);
    for (path, bytes) in entries {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        builder
            .append_data(&mut header, path.as_str(), bytes.as_slice())
            .unwrap();
    }
    builder.into_inner().unwrap().finish().unwrap()
}

fn dot_prefixed_archive(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let encoder = GzEncoder::new(Vec::new(), Compression::default());
    let mut builder = tar::Builder::new(encoder);
    let mut root = tar::Header::new_gnu();
    root.set_entry_type(tar::EntryType::Directory);
    root.set_size(0);
    root.set_mode(0o755);
    root.set_path("./").unwrap();
    root.set_cksum();
    builder.append(&root, std::io::empty()).unwrap();
    for (path, bytes) in entries {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        builder
            .append_data(&mut header, format!("./{path}"), bytes.as_slice())
            .unwrap();
    }
    builder.into_inner().unwrap().finish().unwrap()
}

/// Headers only, as a tar states an entry's size before its bytes.
fn header_archive(entries: &[(&str, tar::EntryType, u64)]) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    for (path, kind, size) in entries {
        let mut header = tar::Header::new_gnu();
        header.set_entry_type(*kind);
        header.set_mode(0o755);
        header.set_size(*size);
        header.set_path(path).unwrap();
        header.set_cksum();
        encoder.write_all(header.as_bytes()).unwrap();
    }
    encoder.write_all(&[0; 1024]).unwrap();
    encoder.finish().unwrap()
}

fn options(root: &Path, bytes: &[u8]) -> InstallCommand {
    let source = root.join("runtime.tar.gz");
    fs::write(&source, bytes).unwrap();
    InstallCommand {
        archive: Some(source),
        sha256: Some(sha256_hex(bytes)),
        runtime_dir: Some(root.join("installed")),
        force: false,
    }
}

#[test]
fn offline_install_verifies_files_and_preserves_existing_runtime() {
    let temp = assert_fs::TempDir::new().unwrap();
    let args = options(temp.path(), &archive(&fixture()));
    let result = install(&args, false).unwrap();
    assert_eq!(result["core"], "fceumm");
    let runtime = resolve(args.runtime_dir.as_deref()).unwrap();
    assert_eq!(fs::read(&runtime.cores[0].path).unwrap(), b"fixture core");
    assert_eq!(runtime.retroarch_revision, "a".repeat(40));
    fs::write(args.archive.as_ref().unwrap(), b"not an archive").unwrap();
    // An explicit archive is read and checked again, and a bad one changes nothing.
    assert!(
        install(&args, false)
            .unwrap_err()
            .to_string()
            .contains("SHA-256 does not match; nothing installed")
    );
    assert_eq!(fs::read(&runtime.cores[0].path).unwrap(), b"fixture core");
    let without_archive = InstallCommand {
        archive: None,
        sha256: None,
        runtime_dir: args.runtime_dir.clone(),
        force: false,
    };
    assert!(
        install(&without_archive, false).unwrap()["message"]
            .as_str()
            .unwrap()
            .contains("already installed")
    );
    assert_eq!(fs::read(&runtime.cores[0].path).unwrap(), b"fixture core");
}

#[test]
fn install_accepts_gnu_tar_dot_prefixed_entries() {
    let temp = assert_fs::TempDir::new().unwrap();
    let args = options(temp.path(), &dot_prefixed_archive(&fixture()));
    install(&args, false).unwrap();
    resolve(args.runtime_dir.as_deref()).unwrap();
}

#[test]
fn bad_archive_hash_and_dry_run_leave_no_destination() {
    let temp = assert_fs::TempDir::new().unwrap();
    let mut args = options(temp.path(), &archive(&fixture()));
    args.sha256 = Some("0".repeat(64));
    assert!(
        install(&args, false)
            .unwrap_err()
            .to_string()
            .contains("SHA-256")
    );
    assert!(!args.runtime_dir.as_ref().unwrap().exists());
    args.archive = Some(temp.path().join("missing.tar.gz"));
    assert_eq!(install(&args, true).unwrap()["dry_run"], true);
    assert!(!args.runtime_dir.as_ref().unwrap().exists());
}

#[cfg(unix)]
#[test]
fn changed_executable_and_symlinked_core_are_rejected() {
    let temp = assert_fs::TempDir::new().unwrap();
    let args = options(temp.path(), &archive(&fixture()));
    install(&args, false).unwrap();
    let runtime = resolve(args.runtime_dir.as_deref()).unwrap();
    fs::write(&runtime.retroarch, b"#!/bin/sh\necho changed\n").unwrap();
    assert!(
        resolve(args.runtime_dir.as_deref())
            .unwrap_err()
            .to_string()
            .contains("checksum mismatch")
    );
    fs::write(&runtime.retroarch, &fixture()[1].1).unwrap();
    fs::remove_file(&runtime.cores[0].path).unwrap();
    std::os::unix::fs::symlink(&runtime.retroarch, &runtime.cores[0].path).unwrap();
    assert!(
        resolve(args.runtime_dir.as_deref())
            .unwrap_err()
            .to_string()
            .contains("symlink")
    );
}

#[test]
fn bad_manifest_does_not_publish_staging_files() {
    let temp = assert_fs::TempDir::new().unwrap();
    let mut files = fixture();
    let mut manifest: Value = serde_json::from_slice(&files[0].1).unwrap();
    manifest["retroarch"]["path"] = json!("../outside");
    files[0].1 = serde_json::to_vec(&manifest).unwrap();
    let args = options(temp.path(), &archive(&files));
    assert!(install(&args, false).is_err());
    assert!(!args.runtime_dir.as_ref().unwrap().exists());
    assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);
}

#[test]
fn duplicate_archive_entries_are_rejected() {
    let temp = assert_fs::TempDir::new().unwrap();
    let mut files = fixture();
    files.push((retroarch_path().into(), b"overwrite".to_vec()));
    let args = options(temp.path(), &archive(&files));
    assert!(
        install(&args, false)
            .unwrap_err()
            .to_string()
            .contains("duplicate")
    );
    assert!(!args.runtime_dir.as_ref().unwrap().exists());
}

#[test]
fn archive_traversal_links_and_large_entries_are_rejected() {
    for kind in ["traversal", "symlink", "oversized"] {
        let temp = assert_fs::TempDir::new().unwrap();
        let mut header = tar::Header::new_gnu();
        header.set_mode(0o644);
        header.set_size(0);
        header.set_path("bad").unwrap();
        match kind {
            "traversal" => {
                let name = b"../outside";
                header.as_mut_bytes()[..100].fill(0);
                header.as_mut_bytes()[..name.len()].copy_from_slice(name);
            }
            "symlink" => {
                header.set_entry_type(tar::EntryType::Symlink);
                header.set_link_name("../outside").unwrap();
            }
            "oversized" => header.set_size(MAX_UNPACKED_BYTES + 1),
            _ => unreachable!(),
        }
        header.set_cksum();
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(header.as_bytes()).unwrap();
        encoder.write_all(&[0; 1024]).unwrap();
        let bytes = encoder.finish().unwrap();
        let args = options(temp.path(), &bytes);
        assert!(install(&args, false).is_err(), "{kind} must fail");
        assert!(!args.runtime_dir.as_ref().unwrap().exists());
        assert!(!temp.path().join("outside").exists());
    }
}

#[test]
fn existing_unrecognized_directory_is_preserved() {
    let temp = assert_fs::TempDir::new().unwrap();
    let args = options(temp.path(), &archive(&fixture()));
    let destination = args.runtime_dir.as_ref().unwrap();
    fs::create_dir(destination).unwrap();
    fs::write(destination.join("keep"), b"existing data").unwrap();
    assert!(install(&args, false).is_err());
    assert_eq!(
        fs::read(destination.join("keep")).unwrap(),
        b"existing data"
    );
}

#[test]
fn multiple_cores_and_system_assets_are_verified() {
    let temp = assert_fs::TempDir::new().unwrap();
    let mut files = fixture();
    let mut manifest: Value = serde_json::from_slice(&files[0].1).unwrap();
    manifest["schemaVersion"] = json!(2);
    manifest["cores"][0]["extensions"] = json!(["nes"]);
    manifest["cores"].as_array_mut().unwrap().push(json!({
        "id": "gambatte", "platform": "gb", "path": format!("cores/gambatte_libretro.{}", core_extension()),
        "revision": "c".repeat(40), "sha256": sha256_hex(b"gb core"),
        "extensions": ["gb", "gbc"], "options": {"gambatte_gb_colorization": "disabled"},
        "firmware": ["dmg_boot.bin"]
    }));
    manifest["systemFiles"] =
        json!([{"path": "system/dmg_boot.bin", "sha256": sha256_hex(b"firmware")}]);
    files[0].1 = serde_json::to_vec(&manifest).unwrap();
    files.push((
        format!("cores/gambatte_libretro.{}", core_extension()),
        b"gb core".to_vec(),
    ));
    files.push(("system/dmg_boot.bin".into(), b"firmware".to_vec()));
    let args = options(temp.path(), &archive(&files));
    install(&args, false).unwrap();
    let runtime = resolve(args.runtime_dir.as_deref()).unwrap();
    assert_eq!(runtime.cores.len(), 2);
    assert_eq!(runtime.cores[1].extensions, ["gb", "gbc"]);
    fs::write(runtime.root.join("system/dmg_boot.bin"), b"modified").unwrap();
    assert!(
        resolve(args.runtime_dir.as_deref())
            .unwrap_err()
            .to_string()
            .contains("checksum mismatch")
    );
}

#[test]
fn windows_ambiguous_paths_are_rejected_on_every_host() {
    for path in [
        "system/CON",
        "system/game:stream",
        "system/trailing. ",
        "system/trailing ",
        "system/trailing.",
        "system//firmware.bin",
        "system/./firmware.bin",
        "system/../firmware.bin",
        "system\\outside",
    ] {
        assert!(!safe_runtime_path(path), "{path} must be unsafe");
    }
    assert!(safe_runtime_path("system/firmware.bin"));
}

#[test]
fn archive_rejects_case_insensitive_path_collisions() {
    let temp = assert_fs::TempDir::new().unwrap();
    let mut files = fixture();
    files.push(("SYSTEM/Firmware.bin".into(), b"first".to_vec()));
    files.push(("system/firmware.bin".into(), b"second".to_vec()));
    let args = options(temp.path(), &archive(&files));
    assert!(
        install(&args, false)
            .unwrap_err()
            .to_string()
            .contains("duplicate")
    );
}

#[test]
fn unsafe_core_metadata_never_publishes_a_runtime() {
    for (key, value) in [
        ("id", json!("../fceumm")),
        ("extensions", json!(["../nes"])),
        ("firmware", json!(["../outside"])),
        (
            "options",
            json!({"option": "value\"\nconfig_save_on_exit = true"}),
        ),
    ] {
        let temp = assert_fs::TempDir::new().unwrap();
        let mut files = fixture();
        let mut manifest: Value = serde_json::from_slice(&files[0].1).unwrap();
        manifest["schemaVersion"] = json!(2);
        manifest["cores"][0][key] = value;
        files[0].1 = serde_json::to_vec(&manifest).unwrap();
        let args = options(temp.path(), &archive(&files));
        assert!(install(&args, false).is_err(), "{key} must fail");
        assert!(!args.runtime_dir.as_ref().unwrap().exists());
    }
}

#[test]
fn a_published_checksum_must_name_this_archive_and_nothing_else() {
    let name = "rom-weaver-emulator.tar.gz";
    let digest = "a1".repeat(32);
    let parse = |text: &str| published_digest(text.as_bytes(), name);

    assert_eq!(parse(&format!("{digest}  {name}\n")).unwrap(), digest);
    for text in [
        String::new(),
        digest.clone(),
        format!("{}  {name}", &digest[1..]),
        format!("{}  {name}", "z".repeat(64)),
        format!("{digest}  another.tar.gz"),
        format!("{digest}  {name} {digest}"),
    ] {
        let error = parse(&text).expect_err(&text).to_string();
        assert!(error.contains("invalid runtime archive checksum"), "{text}");
    }
    assert!(published_digest(&[0xff], name).is_err());
}

#[test]
fn a_failed_download_names_the_url_and_the_offline_install() {
    // Port 9 on this host has no server, so the connection is refused.
    let url = "http://127.0.0.1:9/runtime.tar.gz";
    let error = download(url, 1024).unwrap_err().to_string();
    assert!(error.contains(url), "{error}");
    assert!(error.contains("use --archive and --sha256"), "{error}");
}

#[test]
fn unpacking_keeps_empty_directories_and_checks_them_for_duplicates() {
    let temp = assert_fs::TempDir::new().unwrap();
    let directory = tar::EntryType::Directory;
    unpack(
        &header_archive(&[("./", directory, 0), ("system/saves/", directory, 0)]),
        temp.path(),
    )
    .unwrap();
    assert!(temp.path().join("system/saves").is_dir());

    let twice = header_archive(&[("system/", directory, 0), ("System/", directory, 0)]);
    let error = unpack(&twice, temp.path()).unwrap_err().to_string();
    assert!(error.contains("duplicate"), "{error}");
}

#[test]
fn unpacking_accepts_8192_entries_and_no_more() {
    let names: Vec<_> = (0..8193).map(|index| format!("d{index}/")).collect();
    let entries: Vec<_> = names
        .iter()
        .map(|name| (name.as_str(), tar::EntryType::Directory, 0))
        .collect();
    let temp = assert_fs::TempDir::new().unwrap();
    unpack(&header_archive(&entries[..8192]), &temp.path().join("fits")).unwrap();
    let error = unpack(&header_archive(&entries), &temp.path().join("over"))
        .unwrap_err()
        .to_string();
    assert!(error.contains("excessive entries"), "{error}");
}

#[test]
fn the_unpacked_size_limit_allows_its_exact_size() {
    let unpack_file = |size| {
        let temp = assert_fs::TempDir::new().unwrap();
        let archive = header_archive(&[("core.bin", tar::EntryType::Regular, size)]);
        // The archive ends before the stated size, so both sizes fail, for different reasons.
        unpack(&archive, temp.path()).map_err(|error| error.to_string())
    };
    let limit = "exceeds the unpacked size limit";
    assert!(!unpack_file(MAX_UNPACKED_BYTES).is_err_and(|error| error.contains(limit)));
    assert!(unpack_file(MAX_UNPACKED_BYTES + 1).is_err_and(|error| error.contains(limit)));
    assert!(unpack_file(MAX_UNPACKED_BYTES + 2).is_err_and(|error| error.contains(limit)));
}

#[test]
fn the_info_command_reports_the_verified_runtime() {
    let temp = assert_fs::TempDir::new().unwrap();
    let args = options(temp.path(), &archive(&fixture()));
    install(&args, false).unwrap();
    let info = EmulatorCommand {
        command: EmulatorSubcommand::Info {
            runtime_dir: args.runtime_dir.clone(),
        },
    };
    let report = run(&info, false).unwrap();
    assert_eq!(report["platform"], PLATFORM);
    assert_eq!(report["retroarch_revision"], "a".repeat(40));
    assert_eq!(report["cores"][0]["id"], "fceumm");
    assert!(
        report["message"]
            .as_str()
            .unwrap()
            .starts_with("Verified the emulator runtime")
    );
}

/// A license the table misses would stop a reinstall over a runtime a release pack installed.
#[test]
fn replaceable_license_files_match_the_runtime_pack_sources() {
    let scripts = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/emulator-runtime");
    let sources: Value =
        serde_json::from_slice(&fs::read(scripts.join("sources.json")).unwrap()).unwrap();
    let packed = sources["cores"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|core| {
            let names = core["licenses"].as_array()?;
            let names = names.iter().map(|name| name.as_str().unwrap()).collect();
            Some((core["id"].as_str().unwrap(), names))
        })
        .collect::<Vec<(&str, Vec<&str>)>>();
    let listed = replaceable::CORE_LICENSES
        .iter()
        .map(|(id, names)| (*id, names.to_vec()))
        .collect::<Vec<_>>();
    assert_eq!(listed, packed);

    let build = fs::read_to_string(scripts.join("build.sh")).unwrap();
    for name in replaceable::FRONTEND_LICENSES {
        assert!(
            build.contains(&format!("runtime/licenses/{name}")),
            "{name}"
        );
    }
}

#[test]
fn glibc_version_is_read_from_the_libc_banner() {
    for (banner, version) in [
        (
            "GNU C Library (Debian GLIBC 2.31-13+deb11u11) stable release version 2.31.\n",
            Some((2, 31)),
        ),
        (
            "GNU C Library (GNU libc) development release version 2.39.9000.\n",
            Some((2, 39)),
        ),
        ("release version 2", None),
        ("release version unknown", None),
        ("not a C library", None),
    ] {
        assert_eq!(glibc_version(banner.as_bytes()), version, "{banner}");
    }
}

#[test]
fn hosts_with_an_older_glibc_than_the_runtime_are_unsupported() {
    let root = assert_fs::TempDir::new().unwrap();
    let loader = root.path().join("ld-linux-x86-64.so.2");
    assert!(unusable_glibc(&loader, true));
    assert!(!unusable_glibc(&loader, false));

    fs::write(&loader, "loader").unwrap();
    assert!(!unusable_glibc(&loader, true), "unreadable version");
    for (version, unusable) in [
        ("2.9", true),
        ("2.34", true),
        ("2.35", false),
        ("3.0", false),
    ] {
        fs::write(
            root.path().join("libc.so.6"),
            format!("stable release version {version}.\n"),
        )
        .unwrap();
        assert_eq!(unusable_glibc(&loader, true), unusable, "{version}");
    }
}

#[test]
fn runtime_glibc_matches_the_limit_the_build_enforces() {
    let verifier = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scripts/emulator-runtime/verify-dependencies.mjs");
    let (major, minor) = LINUX_RUNTIME_GLIBC;
    assert!(
        fs::read_to_string(verifier)
            .unwrap()
            .contains(&format!("GLIBC: \"{major}.{minor}\""))
    );
}

#[test]
fn a_core_option_value_holds_at_most_256_bytes() {
    let check = |len: usize| {
        let core = CoreFile {
            id: "core".into(),
            platform: "nes".into(),
            path: "core.so".into(),
            revision: String::new(),
            sha256: String::new(),
            extensions: vec!["nes".into()],
            options: BTreeMap::from([("option".to_string(), "v".repeat(len))]),
            firmware: Vec::new(),
        };
        validate_core_metadata(&core)
    };
    check(256).unwrap();
    for len in [257, 1000] {
        let error = check(len).unwrap_err();
        assert!(error.to_string().contains("core option"), "{error}");
    }
}
