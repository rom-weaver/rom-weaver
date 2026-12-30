use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
};

use clap::{Args, Subcommand};
use flate2::read::GzDecoder;
use rom_weaver_core::{IoOp, IoResultExt, Result, RomWeaverError, TempPathAllocator};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

mod replaceable;

use replaceable::{ensure_replaceable, replacement_refusal};

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
const PLATFORM: &str = "linux-x64-gnu";
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
const PLATFORM: &str = "darwin-x64";
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const PLATFORM: &str = "darwin-arm64";
#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
const PLATFORM: &str = "win32-x64";
#[cfg(not(any(
    all(target_os = "linux", target_arch = "x86_64"),
    all(
        target_os = "macos",
        any(target_arch = "x86_64", target_arch = "aarch64")
    ),
    all(target_os = "windows", target_arch = "x86_64")
)))]
const PLATFORM: &str = "unsupported";
const MAX_ARCHIVE_BYTES: u64 = 256 * 1024 * 1024;
const MAX_UNPACKED_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Args)]
pub(crate) struct EmulatorCommand {
    #[command(subcommand)]
    command: EmulatorSubcommand,
}

#[derive(Debug, Subcommand)]
enum EmulatorSubcommand {
    /// Install the optional emulator runtime for this release.
    Install(InstallCommand),
    /// Check the installed runtime and show its source revisions.
    Info {
        /// Use this runtime directory instead of the versioned user data directory.
        #[arg(long, value_name = "DIR")]
        runtime_dir: Option<PathBuf>,
    },
}

#[derive(Debug, Args)]
struct InstallCommand {
    /// Install a local runtime archive instead of downloading this release's pack. Replaces a
    /// runtime that is already installed.
    #[arg(long, value_name = "FILE", requires = "sha256")]
    archive: Option<PathBuf>,
    /// Expected SHA-256 of the local archive.
    #[arg(long, value_name = "HEX", requires = "archive")]
    sha256: Option<String>,
    /// Install in this directory instead of the versioned user data directory.
    #[arg(long, value_name = "DIR")]
    runtime_dir: Option<PathBuf>,
    /// Install again over a runtime that is already installed, such as a damaged one. A directory
    /// that holds other files is not replaced.
    #[arg(long)]
    force: bool,
}

#[derive(Debug)]
pub(crate) struct EmulatorRuntime {
    pub(crate) root: PathBuf,
    pub(crate) retroarch: PathBuf,
    pub(crate) retroarch_revision: String,
    pub(crate) cores: Vec<EmulatorCore>,
    pub(crate) system_files: Vec<PathBuf>,
}

#[derive(Debug)]
pub(crate) struct EmulatorCore {
    pub(crate) id: String,
    pub(crate) platform: String,
    pub(crate) path: PathBuf,
    pub(crate) revision: String,
    pub(crate) extensions: Vec<String>,
    pub(crate) options: BTreeMap<String, String>,
    pub(crate) firmware: Vec<PathBuf>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema_version: u32,
    platform: String,
    retroarch: RuntimeFile,
    cores: Vec<CoreFile>,
    #[serde(default)]
    system_files: Vec<SystemFile>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RuntimeFile {
    path: String,
    revision: String,
    sha256: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CoreFile {
    id: String,
    platform: String,
    path: String,
    revision: String,
    sha256: String,
    #[serde(default)]
    extensions: Vec<String>,
    #[serde(default)]
    options: BTreeMap<String, String>,
    #[serde(default)]
    firmware: Vec<PathBuf>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SystemFile {
    path: String,
    sha256: String,
}

fn invalid(message: impl Into<String>) -> RomWeaverError {
    RomWeaverError::Validation(message.into())
}

/// The newest glibc the Linux runtime may ask for. A test keeps it equal to the
/// limit in `scripts/emulator-runtime/verify-dependencies.mjs`.
const LINUX_RUNTIME_GLIBC: (u32, u32) = (2, 35);
const LINUX_LOADER: &str = "/lib64/ld-linux-x86-64.so.2";
const MAX_LIBC_BYTES: u64 = 64 * 1024 * 1024;

/// The version from the banner that every glibc `libc.so.6` carries.
fn glibc_version(libc: &[u8]) -> Option<(u32, u32)> {
    const MARKER: &[u8] = b"release version ";
    let start = libc.windows(MARKER.len()).position(|part| part == MARKER)? + MARKER.len();
    let banner = libc[start..].get(..16).unwrap_or(&libc[start..]);
    let mut numbers = banner
        .split(|byte| !byte.is_ascii_digit())
        .map(|digits| std::str::from_utf8(digits).ok()?.parse().ok());
    Some((numbers.next()??, numbers.next()??))
}

/// The Linux runtime is a glibc program. A static musl CLI also runs on systems
/// without glibc or with an older one, where that runtime could not start.
/// A host whose glibc version cannot be read is accepted.
fn unusable_glibc(loader: &Path, loader_required: bool) -> bool {
    let Ok(loader) = loader.canonicalize() else {
        return loader_required;
    };
    // glibc installs `libc.so.6` next to its loader.
    read_bounded(&loader.with_file_name("libc.so.6"), MAX_LIBC_BYTES)
        .ok()
        .and_then(|libc| glibc_version(&libc))
        .is_some_and(|version| version < LINUX_RUNTIME_GLIBC)
}

fn supported_host() -> Result<()> {
    let glibc_unusable = cfg!(target_os = "linux")
        && unusable_glibc(Path::new(LINUX_LOADER), cfg!(target_env = "musl"));
    if PLATFORM == "unsupported" || glibc_unusable {
        return Err(invalid(
            "native ROM testing supports Linux x64/glibc, macOS x64/arm64, and Windows x64; use browser Test on this host",
        ));
    }
    Ok(())
}

fn runtime_directory(directory: Option<&Path>) -> Result<PathBuf> {
    if let Some(directory) = directory {
        return Ok(directory.to_path_buf());
    }
    let data = crate::identify_database::default_database_dir()?;
    Ok(data
        .parent()
        .expect("identify directory has a parent")
        .join("emulators")
        .join(env!("CARGO_PKG_VERSION"))
        .join(PLATFORM))
}

fn hex_digest(value: &str, length: usize) -> bool {
    value.len() == length && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn read_bounded(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(path)
        .io_op(IoOp::Open, path)?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .io_op(IoOp::Open, path)?;
    if bytes.len() as u64 > limit {
        return Err(invalid(format!(
            "{} exceeds the {limit} byte limit",
            path.display()
        )));
    }
    Ok(bytes)
}

fn checked_file(root: &Path, relative: &str) -> Result<PathBuf> {
    if !safe_runtime_path(relative) {
        return Err(invalid("runtime file paths must be safe relative paths"));
    }
    let mut path = root.to_path_buf();
    for component in Path::new(relative).components() {
        debug_assert!(matches!(component, Component::Normal(_)));
        path.push(component);
        let metadata = fs::symlink_metadata(&path).io_op(IoOp::Inspect, &path)?;
        if metadata.file_type().is_symlink() {
            return Err(invalid(format!(
                "runtime path must not be a symlink: {}",
                path.display()
            )));
        }
    }
    if !path.is_file() {
        return Err(invalid(format!(
            "runtime file is missing: {}",
            path.display()
        )));
    }
    Ok(path)
}

fn verify_file(root: &Path, file: &RuntimeFile, expected_path: &str) -> Result<PathBuf> {
    if file.path != expected_path
        || !hex_digest(&file.revision, 40)
        || !hex_digest(&file.sha256, 64)
    {
        return Err(invalid(format!(
            "invalid runtime manifest entry for {expected_path}"
        )));
    }
    let path = checked_file(root, &file.path)?;
    let digest = sha256_hex(&read_bounded(&path, MAX_ARCHIVE_BYTES)?);
    if !digest.eq_ignore_ascii_case(&file.sha256) {
        return Err(invalid(format!(
            "runtime checksum mismatch: {}",
            path.display()
        )));
    }
    Ok(path)
}

pub(crate) fn resolve(directory: Option<&Path>) -> Result<EmulatorRuntime> {
    supported_host()?;
    let directory = runtime_directory(directory)?;
    if !directory.exists() {
        return Err(invalid(format!(
            "no emulator runtime at {}; run `rom-weaver emulator install` or pass --runtime-dir",
            directory.display()
        )));
    }
    let root = fs::canonicalize(&directory).io_op(IoOp::Inspect, &directory)?;
    let manifest = read_manifest(&root)?;
    if !matches!(manifest.schema_version, 1 | 2)
        || manifest.platform != PLATFORM
        || manifest.cores.is_empty()
        || manifest.cores.len() > 256
    {
        return Err(invalid(format!(
            "unsupported emulator runtime manifest; expected v1 or v2 {PLATFORM} runtime"
        )));
    }
    let retroarch = verify_file(&root, &manifest.retroarch, retroarch_path())?;
    let mut ids = HashSet::new();
    let mut cores = Vec::new();
    for mut core in manifest.cores {
        if !safe_identifier(&core.id)
            || !safe_identifier(&core.platform)
            || !ids.insert(core.id.clone())
        {
            return Err(invalid("runtime core identifiers must be safe and unique"));
        }
        if manifest.schema_version == 1 && core.id == "fceumm" && core.extensions.is_empty() {
            core.extensions.push("nes".into());
        }
        validate_core_metadata(&core)?;
        let path = verify_file(
            &root,
            &RuntimeFile {
                path: core.path,
                revision: core.revision.clone(),
                sha256: core.sha256,
            },
            &format!("cores/{}_libretro.{}", core.id, core_extension()),
        )?;
        cores.push(EmulatorCore {
            id: core.id,
            platform: core.platform,
            path,
            revision: core.revision,
            extensions: core.extensions,
            options: core.options,
            firmware: core.firmware,
        });
    }
    let system_paths =
        verify_system_files(&root, &manifest.system_files, &manifest.retroarch.revision)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if fs::metadata(&retroarch)?.permissions().mode() & 0o111 == 0 {
            return Err(invalid(format!(
                "runtime is not executable: {}",
                retroarch.display()
            )));
        }
    }
    tracing::debug!(path = %root.display(), cores = cores.len(), "verified emulator runtime");
    Ok(EmulatorRuntime {
        root,
        retroarch,
        retroarch_revision: manifest.retroarch.revision,
        cores,
        system_files: system_paths.into_iter().collect(),
    })
}

fn verify_system_files(
    root: &Path,
    assets: &[SystemFile],
    revision: &str,
) -> Result<HashSet<PathBuf>> {
    let mut system_paths = HashSet::new();
    if assets.len() > 4096 {
        return Err(invalid("runtime contains too many system assets"));
    }
    for asset in assets {
        if !asset.path.starts_with("system/") || !system_paths.insert(PathBuf::from(&asset.path)) {
            return Err(invalid(
                "system assets must have unique paths inside system/",
            ));
        }
        verify_file(
            root,
            &RuntimeFile {
                path: asset.path.clone(),
                revision: revision.to_owned(),
                sha256: asset.sha256.clone(),
            },
            &asset.path,
        )?;
    }
    Ok(system_paths)
}

fn safe_identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'_' | b'-'))
}

fn validate_core_metadata(core: &CoreFile) -> Result<()> {
    if core.extensions.len() > 128
        || core.extensions.iter().any(|ext| {
            ext.is_empty()
                || ext.len() > 16
                || !ext
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        })
    {
        return Err(invalid("invalid core extensions"));
    }
    if core.options.len() > 128
        || core.options.iter().any(|(key, value)| {
            !safe_identifier(key)
                || value.len() > 256
                || value
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '"' | '\\'))
        })
    {
        return Err(invalid("invalid core option"));
    }
    if core.firmware.len() > 64 || core.firmware.iter().any(|path| !safe_relative_path(path)) {
        return Err(invalid(
            "firmware paths must stay inside the system directory",
        ));
    }
    Ok(())
}

pub(crate) fn safe_relative_path(path: &Path) -> bool {
    !path.as_os_str().is_empty()
        && !path.to_string_lossy().contains('\\')
        && path
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

fn retroarch_path() -> &'static str {
    if cfg!(windows) {
        "bin/retroarch.exe"
    } else {
        "bin/retroarch"
    }
}

fn core_extension() -> &'static str {
    if cfg!(windows) {
        "dll"
    } else if cfg!(target_os = "macos") {
        "dylib"
    } else {
        "so"
    }
}

fn safe_runtime_path(value: &str) -> bool {
    if value.is_empty() || value.contains('\\') || value.contains(':') {
        return false;
    }
    value.split('/').all(|part| {
        if part.is_empty()
            || matches!(part, "." | "..")
            || part.ends_with('.')
            || part.ends_with(' ')
        {
            return false;
        }
        let stem = part.split('.').next().unwrap_or_default();
        !matches!(
            stem.to_ascii_lowercase().as_str(),
            "con"
                | "prn"
                | "aux"
                | "nul"
                | "com1"
                | "com2"
                | "com3"
                | "com4"
                | "com5"
                | "com6"
                | "com7"
                | "com8"
                | "com9"
                | "lpt1"
                | "lpt2"
                | "lpt3"
                | "lpt4"
                | "lpt5"
                | "lpt6"
                | "lpt7"
                | "lpt8"
                | "lpt9"
        )
    })
}

fn download(url: &str, limit: u64) -> Result<Vec<u8>> {
    tracing::debug!(url, "downloading emulator runtime asset");
    crate::download::download_bytes(
        url,
        limit,
        &rom_weaver_core::process_cancellation_token(),
        |reason| {
            invalid(format!(
                "cannot download {url}: {reason}; use --archive and --sha256 for offline installation"
            ))
        },
    )
}

fn unpack(bytes: &[u8], destination: &Path) -> Result<()> {
    let mut archive =
        tar::Archive::new(GzDecoder::new(bytes).take(MAX_UNPACKED_BYTES + 1024 * 1024));
    let mut paths = HashSet::new();
    let mut size = 0_u64;
    for entry in archive.entries()? {
        rom_weaver_core::process_cancellation_token().check()?;
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let mut relative = PathBuf::new();
        let path_text = path
            .to_str()
            .ok_or_else(|| invalid("runtime archive path is not UTF-8"))?;
        let mut normalized = path_text.trim_end_matches('/');
        while let Some(stripped) = normalized.strip_prefix("./") {
            normalized = stripped;
        }
        if normalized == "." {
            normalized = "";
        }
        if !normalized.is_empty() && !safe_runtime_path(normalized) {
            return Err(invalid("runtime archive contains an unsafe path"));
        }
        for part in Path::new(normalized).components() {
            match part {
                Component::CurDir => {}
                Component::Normal(name) => relative.push(name),
                _ => return Err(invalid("runtime archive contains an unsafe path")),
            }
        }
        let kind = entry.header().entry_type();
        if !kind.is_file() && !kind.is_dir() {
            return Err(invalid(
                "runtime archive may contain only regular files and directories",
            ));
        }
        if relative.as_os_str().is_empty() && kind.is_dir() {
            continue;
        }
        let collision_key = relative.to_string_lossy().to_ascii_lowercase();
        if relative.as_os_str().is_empty() || !paths.insert(collision_key) || paths.len() > 8192 {
            return Err(invalid(
                "runtime archive contains duplicate or excessive entries",
            ));
        }
        size = size
            .checked_add(entry.size())
            .ok_or_else(|| invalid("runtime archive is too large"))?;
        if size > MAX_UNPACKED_BYTES {
            return Err(invalid("runtime archive exceeds the unpacked size limit"));
        }
        let path = destination.join(&relative);
        if kind.is_dir() {
            fs::create_dir_all(&path).io_op(IoOp::CreateDir, &path)?;
            continue;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .io_op(IoOp::Create, &path)?;
        std::io::copy(&mut entry, &mut file).io_op(IoOp::Write, &path)?;
        file.flush().io_op(IoOp::Write, &path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = if relative == Path::new(retroarch_path()) {
                0o755
            } else {
                0o644
            };
            fs::set_permissions(&path, fs::Permissions::from_mode(mode))?;
        }
    }
    Ok(())
}

/// The digest in a release's `<digest>  <archive name>` checksum file.
fn published_digest(checksum: &[u8], archive_name: &str) -> Result<String> {
    let checksum =
        std::str::from_utf8(checksum).map_err(|_| invalid("runtime checksum is not UTF-8"))?;
    let mut fields = checksum.split_whitespace();
    let digest = fields.next().unwrap_or_default();
    if !hex_digest(digest, 64) || fields.next() != Some(archive_name) || fields.next().is_some() {
        return Err(invalid("invalid runtime archive checksum file"));
    }
    Ok(digest.to_owned())
}

fn read_manifest(root: &Path) -> Result<Manifest> {
    let path = checked_file(root, "manifest.json")?;
    serde_json::from_slice(&read_bounded(&path, 1024 * 1024)?)
        .map_err(|error| invalid(format!("invalid runtime manifest: {error}")))
}

/// Put the verified runtime from `staging` in place of the one in `directory`. The old one comes
/// back if that fails.
fn replace_runtime(staging: &Path, directory: &Path, temporary: &TempPathAllocator) -> Result<()> {
    let replaced = temporary.next_path("emulator-runtime-replaced", None);
    fs::rename(directory, &replaced).io_op(IoOp::Write, directory)?;
    if let Err(error) = fs::rename(staging, directory).io_op(IoOp::Write, directory) {
        fs::rename(&replaced, directory).io_op(IoOp::Write, directory)?;
        return Err(error);
    }
    tracing::debug!(path = %directory.display(), "replaced the installed emulator runtime");
    if let Err(error) = fs::remove_dir_all(&replaced) {
        tracing::warn!(path = %replaced.display(), %error, "failed to remove the replaced emulator runtime");
    }
    Ok(())
}

/// The error for a runtime that is installed and does not verify, with the way to replace it.
fn unusable_runtime_error(error: RomWeaverError, directory: &Path) -> RomWeaverError {
    // The new error adds the kind prefix, so the reason goes in without its own.
    let reason = match error {
        RomWeaverError::Validation(reason) => reason,
        other => other.to_string(),
    };
    // `--force` is only a way on for a directory that it replaces.
    match replacement_refusal(directory) {
        Ok(None) => invalid(format!(
            "{reason}; run `rom-weaver emulator install --force` to install the runtime again"
        )),
        Ok(Some(refusal)) => invalid(format!("{reason}; {refusal}")),
        Err(error) => invalid(format!("{reason}; {error}")),
    }
}

fn install(args: &InstallCommand, dry_run: bool) -> Result<Value> {
    supported_host()?;
    let directory = runtime_directory(args.runtime_dir.as_deref())?;
    let archive_name = format!("rom-weaver-emulator-{PLATFORM}.tar.gz");
    let url = format!(
        "https://github.com/rom-weaver/rom-weaver/releases/download/v{}/{archive_name}",
        env!("CARGO_PKG_VERSION")
    );
    if let Some(digest) = &args.sha256
        && !hex_digest(digest, 64)
    {
        return Err(RomWeaverError::usage(
            "--sha256 requires exactly 64 hexadecimal digits",
        ));
    }
    // An explicit archive is an install request, so it replaces an installed runtime, like
    // `--force`.
    let reinstall = args.force || args.archive.is_some();
    let installed = directory.try_exists()?;
    if installed && reinstall {
        ensure_replaceable(&directory)?;
    }
    if installed && !reinstall {
        let runtime =
            resolve(Some(&directory)).map_err(|error| unusable_runtime_error(error, &directory))?;
        let mut report = runtime_report(&runtime, "Emulator runtime is already installed");
        if dry_run {
            report["dry_run"] = json!(true);
            report["writes"] = json!([]);
        }
        return Ok(report);
    }
    if dry_run {
        return Ok(
            json!({"message": format!("Would install the emulator runtime in {}", directory.display()),
            "dry_run": true, "runtime_dir": directory, "writes": [directory],
            "downloads": if args.archive.is_none() { vec![url.clone(), format!("{url}.sha256")] } else { vec![] }}),
        );
    }
    let (bytes, digest) = if let Some(path) = &args.archive {
        (
            read_bounded(path, MAX_ARCHIVE_BYTES)?,
            args.sha256
                .clone()
                .ok_or_else(|| RomWeaverError::usage("--archive requires --sha256"))?,
        )
    } else {
        let checksum = download(&format!("{url}.sha256"), 1024)?;
        let digest = published_digest(&checksum, &archive_name)?;
        (download(&url, MAX_ARCHIVE_BYTES)?, digest)
    };
    if !sha256_hex(&bytes).eq_ignore_ascii_case(&digest) {
        return Err(invalid(
            "runtime archive SHA-256 does not match; nothing installed",
        ));
    }
    // Replace the directory a link names, not the link.
    let directory = if installed {
        fs::canonicalize(&directory).io_op(IoOp::Inspect, &directory)?
    } else {
        directory
    };
    let parent = directory
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
    let temporary = TempPathAllocator::new(parent.to_path_buf());
    let staging = temporary.next_path("emulator-runtime", None);
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&staging).io_op(IoOp::CreateDir, &staging)?;
    unpack(&bytes, &staging)?;
    resolve(Some(&staging))?;
    rom_weaver_core::process_cancellation_token().check()?;
    if installed {
        replace_runtime(&staging, &directory, &temporary)?;
    } else {
        if directory.try_exists()? {
            return Err(invalid(format!(
                "runtime destination already exists: {}",
                directory.display()
            )));
        }
        fs::rename(&staging, &directory).io_op(IoOp::Write, &directory)?;
    }
    let runtime = resolve(Some(&directory))?;
    tracing::info!(path = %runtime.root.display(), "installed emulator runtime");
    Ok(runtime_report(&runtime, "Installed the emulator runtime"))
}

fn runtime_report(runtime: &EmulatorRuntime, message: &str) -> Value {
    let cores = runtime
        .cores
        .iter()
        .map(|core| {
            json!({
                "id": core.id, "platform": core.platform, "revision": core.revision,
                "extensions": core.extensions, "firmware": core.firmware,
            })
        })
        .collect::<Vec<_>>();
    json!({"message": format!("{message}: {} ({} cores)", runtime.root.display(), cores.len()),
        "runtime_dir": runtime.root, "platform": PLATFORM,
        "core": if runtime.cores.len() == 1 { Some(&runtime.cores[0].id) } else { None },
        "retroarch_revision": runtime.retroarch_revision, "cores": cores})
}

pub(crate) fn run(command: &EmulatorCommand, dry_run: bool) -> Result<Value> {
    match &command.command {
        EmulatorSubcommand::Install(args) => install(args, dry_run),
        EmulatorSubcommand::Info { runtime_dir } => {
            let runtime = resolve(runtime_dir.as_deref())?;
            Ok(runtime_report(&runtime, "Verified the emulator runtime"))
        }
    }
}

#[cfg(all(
    test,
    any(
        all(target_os = "linux", target_arch = "x86_64"),
        all(
            target_os = "macos",
            any(target_arch = "x86_64", target_arch = "aarch64")
        ),
        all(target_os = "windows", target_arch = "x86_64")
    )
))]
#[path = "emulator_runtime/tests.rs"]
mod tests;
