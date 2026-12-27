//! `rom-weaver serve`: host the released web app on this computer.
//!
//! The server only hands out the app's files. The browser still does all the work, and it grants
//! the app's threads and storage to a plain HTTP page only on a loopback address, so nothing here
//! listens on any other.

use std::{
    fs::{self, File},
    io::{self, ErrorKind, Read, Write},
    net::{Ipv4Addr, Ipv6Addr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use clap::Args;
use rom_weaver_containers::ContainerRegistry;
use rom_weaver_core::{
    ArchiveEntryKindFilter, CancellationToken, ContainerExtractRequest, IoOp, IoResultExt,
    NoopProgressSink, OperationContext, OperationStatus, Result, RomWeaverError, TempPathAllocator,
    ThreadBudget,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tracing::{debug, trace};

use crate::native_output::{OutputMode, diagnostic};

const DEFAULT_PORT: u16 = 8080;
const ARCHIVE_NAME: &str = "rom-weaver-webapp.zip";
const MAX_ARCHIVE_BYTES: u64 = 256 * 1024 * 1024;
const MAX_REQUEST_HEAD_BYTES: usize = 16 * 1024;
const CLIENT_TIMEOUT: Duration = Duration::from_secs(30);
const STOP_POLL: Duration = Duration::from_millis(100);

#[derive(Debug, Args)]
pub(crate) struct ServeCommand {
    #[arg(long, value_name = "PORT", default_value_t = DEFAULT_PORT, help = "Port to listen on")]
    port: u16,
    #[arg(
        long = "web-dir",
        value_name = "DIR",
        help = "Serve this unpacked copy of the web app instead of downloading one"
    )]
    web_dir: Option<PathBuf>,
}

fn invalid(message: impl Into<String>) -> RomWeaverError {
    RomWeaverError::Validation(message.into())
}

/// Where this version's web app is installed, beside the identify database.
fn installed_directory() -> Result<PathBuf> {
    let data = crate::identify_database::default_database_dir()?;
    Ok(data
        .parent()
        .expect("identify directory has a parent")
        .join("web")
        .join(env!("CARGO_PKG_VERSION")))
}

fn archive_url() -> String {
    format!(
        "https://github.com/rom-weaver/rom-weaver/releases/download/v{}/{ARCHIVE_NAME}",
        env!("CARGO_PKG_VERSION")
    )
}

fn url_for(port: u16) -> String {
    format!("http://localhost:{port}/")
}

pub(crate) fn run(command: &ServeCommand, dry_run: bool, mode: OutputMode) -> Result<Value> {
    let installed = match &command.web_dir {
        Some(_) => None,
        None => Some(installed_directory()?),
    };
    let root = command
        .web_dir
        .clone()
        .or_else(|| installed.clone())
        .expect("one of the two directories is set");
    let url = url_for(command.port);
    if dry_run {
        let download = installed.is_some() && !is_web_app(&root);
        let archive = archive_url();
        return Ok(json!({
            "message": format!("Would serve {} at {url}", root.display()),
            "dry_run": true,
            "url": url,
            "web_dir": root,
            "writes": if download { vec![root.clone()] } else { vec![] },
            "downloads": if download {
                vec![archive.clone(), format!("{archive}.sha256")]
            } else {
                vec![]
            },
        }));
    }
    if command.web_dir.is_some() && !is_web_app(&root) {
        return Err(invalid(format!(
            "--web-dir has no index.html: {}",
            root.display()
        )));
    }
    // Before any download, so a busy port is reported at once.
    let (listeners, port) = bind(command.port)?;
    let cancel = rom_weaver_core::process_cancellation_token();
    if installed.is_some() && !is_web_app(&root) {
        diagnostic(
            mode.is_json(),
            "INFO",
            "serve",
            "downloading the web app for this version (about 100 MB, first run only)",
        );
        install(&root, &cancel, download_to)?;
    }
    start(listeners, Arc::new(root.clone()))?;
    let url = url_for(port);
    diagnostic(
        mode.is_json(),
        "INFO",
        "serve",
        &format!("web app ready at {url} (press Ctrl-C to stop)"),
    );
    while !cancel.is_cancelled() {
        std::thread::sleep(STOP_POLL);
    }
    Ok(json!({ "message": "Stopped serving", "url": url, "web_dir": root }))
}

fn is_web_app(directory: &Path) -> bool {
    directory.join("index.html").is_file()
}

/// Downloads `url` into `destination` and returns its SHA-256.
fn download_to(url: &str, destination: &Path, cancel: &CancellationToken) -> Result<String> {
    debug!(url, "downloading web app asset");
    let mut file = File::create(destination).io_op(IoOp::Create, destination)?;
    let mut hasher = Sha256::new();
    crate::download::download(
        url,
        MAX_ARCHIVE_BYTES,
        cancel,
        |reason| {
            invalid(format!(
                "cannot download {url}: {reason}; unpack {ARCHIVE_NAME} yourself and pass --web-dir"
            ))
        },
        |data, _| {
            hasher.update(data);
            file.write_all(data).io_op(IoOp::Write, destination)?;
            Ok(())
        },
    )?;
    file.flush().io_op(IoOp::Write, destination)?;
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

/// The digest in a release's `<digest>  <archive name>` checksum file.
fn published_digest(checksum: &str) -> Result<&str> {
    let mut fields = checksum.split_whitespace();
    let digest = fields.next().unwrap_or_default();
    if digest.len() != 64
        || !digest.bytes().all(|byte| byte.is_ascii_hexdigit())
        || fields.next() != Some(ARCHIVE_NAME)
        || fields.next().is_some()
    {
        return Err(invalid("invalid web app checksum file"));
    }
    Ok(digest)
}

/// Downloads, verifies, and unpacks the web app, then moves it into `directory` in one step.
fn install(
    directory: &Path,
    cancel: &CancellationToken,
    fetch: impl Fn(&str, &Path, &CancellationToken) -> Result<String>,
) -> Result<()> {
    if directory.try_exists()? {
        return Err(invalid(format!(
            "{} exists but has no index.html; delete it and run serve again",
            directory.display()
        )));
    }
    let parent = directory
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
    // A directory of this run's own, removed with all that is left in it when dropped.
    let temporary = TempPathAllocator::new_private(parent, ".install");
    let checksum_path = temporary.next_path("web-app-checksum", None);
    let archive = temporary.next_path("web-app-archive", Some("zip"));
    let staging = temporary.next_path("web-app", None);
    let work = checksum_path
        .parent()
        .expect("temporary paths have a parent");
    fs::create_dir_all(work).io_op(IoOp::CreateDir, work)?;

    let url = archive_url();
    fetch(&format!("{url}.sha256"), &checksum_path, cancel)?;
    let checksum = fs::read_to_string(&checksum_path).io_op(IoOp::Open, &checksum_path)?;
    let expected = published_digest(&checksum)?;
    let actual = fetch(&url, &archive, cancel)?;
    if !actual.eq_ignore_ascii_case(expected) {
        return Err(invalid(
            "web app archive SHA-256 does not match; nothing installed",
        ));
    }

    fs::create_dir_all(&staging).io_op(IoOp::CreateDir, &staging)?;
    let handler = ContainerRegistry::new()
        .find_by_name("zip")
        .ok_or_else(|| invalid("this build cannot read ZIP files"))?;
    let context = OperationContext::new(
        ThreadBudget::Auto,
        temporary.next_path("web-app-extract", None),
        Arc::new(NoopProgressSink),
        cancel.clone(),
    );
    let report = handler.extract(
        &ContainerExtractRequest {
            source: archive.clone(),
            selections: Vec::new(),
            kind_filter: ArchiveEntryKindFilter::default(),
            out_dir: staging.clone(),
            split_bin: false,
            ignore_common_files: false,
            overwrite: false,
            parent: None,
            containing_archive: None,
        },
        &context,
    )?;
    if report.status != OperationStatus::Succeeded || !is_web_app(&staging) {
        return Err(invalid(format!(
            "cannot unpack the web app: {}",
            report.label
        )));
    }
    cancel.check()?;
    fs::rename(&staging, directory).io_op(IoOp::Write, directory)?;
    debug!(path = %directory.display(), "installed the web app");
    Ok(())
}

/// Listens on both loopback addresses, since `localhost` can resolve to either.
fn bind(port: u16) -> Result<(Vec<TcpListener>, u16)> {
    let busy = |error: io::Error| {
        invalid(format!(
            "cannot listen on port {port}: {error}; pick another with --port"
        ))
    };
    let first = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).map_err(busy)?;
    let port = first.local_addr()?.port();
    let mut listeners = vec![first];
    match TcpListener::bind((Ipv6Addr::LOCALHOST, port)) {
        Ok(listener) => listeners.push(listener),
        // Another program there would answer the browser in our place.
        Err(error) if error.kind() == ErrorKind::AddrInUse => return Err(busy(error)),
        Err(error) => debug!(%error, "no IPv6 loopback"),
    }
    Ok((listeners, port))
}

fn start(listeners: Vec<TcpListener>, root: Arc<PathBuf>) -> Result<()> {
    for listener in listeners {
        let root = Arc::clone(&root);
        std::thread::Builder::new()
            .name("rom-weaver-serve".to_string())
            .spawn(move || accept(&listener, &root))?;
    }
    Ok(())
}

fn accept(listener: &TcpListener, root: &Arc<PathBuf>) {
    for stream in listener.incoming() {
        let stream = match stream {
            Ok(stream) => stream,
            Err(error) => {
                debug!(%error, "cannot accept a connection");
                std::thread::sleep(STOP_POLL);
                continue;
            }
        };
        let root = Arc::clone(root);
        let spawned = std::thread::Builder::new()
            .name("rom-weaver-serve-client".to_string())
            .spawn(move || {
                if let Err(error) = respond(stream, &root) {
                    trace!(%error, "client connection ended early");
                }
            });
        if let Err(error) = spawned {
            debug!(%error, "cannot serve a connection");
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Target {
    File(PathBuf),
    /// A directory named without its trailing slash.
    Redirect(String),
    Missing,
    Malformed,
}

fn percent_decode(path: &str) -> Option<String> {
    let mut bytes = path.bytes();
    let mut decoded = Vec::with_capacity(path.len());
    while let Some(byte) = bytes.next() {
        if byte != b'%' {
            decoded.push(byte);
            continue;
        }
        let high = char::from(bytes.next()?).to_digit(16)?;
        let low = char::from(bytes.next()?).to_digit(16)?;
        decoded.push(u8::try_from(high * 16 + low).ok()?);
    }
    String::from_utf8(decoded).ok()
}

/// Maps a request target to a file under `root`. No part of it can leave `root`.
fn resolve(root: &Path, target: &str) -> Target {
    if !target.starts_with('/') || target.bytes().any(|byte| byte.is_ascii_control()) {
        return Target::Malformed;
    }
    let (path, query) = match target.split_once('?') {
        Some((path, query)) => (path, Some(query)),
        None => (target, None),
    };
    let Some(decoded) = percent_decode(path) else {
        return Target::Malformed;
    };
    let mut file = root.to_path_buf();
    for segment in decoded.split('/').filter(|segment| !segment.is_empty()) {
        // `\` and `:` would reach other directories or drives on Windows.
        if segment == "." || segment == ".." || segment.contains(['\\', ':', '\0']) {
            return Target::Missing;
        }
        file.push(segment);
    }
    if file.is_dir() {
        if !decoded.ends_with('/') {
            // One leading slash only: `//name` would send the browser to another host.
            let mut location = format!("/{}/", path.trim_start_matches('/'));
            if let Some(query) = query {
                location.push('?');
                location.push_str(query);
            }
            return Target::Redirect(location);
        }
        file.push("index.html");
    }
    if file.is_file() {
        Target::File(file)
    } else {
        Target::Missing
    }
}

/// The app's scripts and WebAssembly only load under their own types.
fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "map") => "application/json",
        Some("webmanifest") => "application/manifest+json",
        Some("wasm") => "application/wasm",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("ico") => "image/x-icon",
        Some("txt") => "text/plain; charset=utf-8",
        Some("md") => "text/markdown; charset=utf-8",
        Some("xml") => "application/xml",
        _ => "application/octet-stream",
    }
}

/// Reads up to the blank line that ends a request's headers.
fn read_head(stream: &mut impl Read) -> io::Result<Option<String>> {
    let mut head = Vec::new();
    let mut buffer = [0_u8; 1024];
    while !head.windows(4).any(|window| window == b"\r\n\r\n") {
        let read = stream.read(&mut buffer)?;
        if read == 0 || head.len() + read > MAX_REQUEST_HEAD_BYTES {
            return Ok(None);
        }
        head.extend_from_slice(&buffer[..read]);
    }
    Ok(Some(String::from_utf8_lossy(&head).into_owned()))
}

fn respond(mut stream: TcpStream, root: &Path) -> io::Result<()> {
    stream.set_read_timeout(Some(CLIENT_TIMEOUT))?;
    stream.set_write_timeout(Some(CLIENT_TIMEOUT))?;
    let Some(head) = read_head(&mut stream)? else {
        return Ok(());
    };
    let mut request = head.split("\r\n").next().unwrap_or_default().split(' ');
    let method = request.next().unwrap_or_default();
    let target = request.next().unwrap_or_default();
    trace!(method, target, "request");

    if method != "GET" && method != "HEAD" {
        return write_head(
            &mut stream,
            "405 Method Not Allowed",
            &[("Allow", "GET, HEAD")],
            0,
        );
    }
    let (status, path) = match resolve(root, target) {
        Target::File(path) => ("200 OK", path),
        Target::Redirect(location) => {
            return write_head(
                &mut stream,
                "301 Moved Permanently",
                &[("Location", &location)],
                0,
            );
        }
        Target::Missing => ("404 Not Found", root.join("404.html")),
        Target::Malformed => return write_head(&mut stream, "400 Bad Request", &[], 0),
    };
    let Ok(mut file) = File::open(&path) else {
        return write_head(&mut stream, "404 Not Found", &[], 0);
    };
    let length = file.metadata()?.len();
    write_head(
        &mut stream,
        status,
        &[("Content-Type", content_type(&path))],
        length,
    )?;
    if method == "GET" {
        io::copy(&mut file, &mut stream)?;
    }
    Ok(())
}

fn write_head(
    stream: &mut impl Write,
    status: &str,
    headers: &[(&str, &str)],
    length: u64,
) -> io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Length: {length}\r\n\
         Connection: close\r\n\
         Cache-Control: no-cache\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Cross-Origin-Opener-Policy: same-origin\r\n\
         Cross-Origin-Embedder-Policy: require-corp\r\n\
         Cross-Origin-Resource-Policy: same-origin\r\n"
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())
}

#[cfg(test)]
#[path = "../tests/unit/serve.rs"]
mod tests;
