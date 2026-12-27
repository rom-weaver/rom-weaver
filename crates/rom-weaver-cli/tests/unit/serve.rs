use std::cell::RefCell;

use super::*;

/// A ZIP holding `index.html` and `assets/app.js`, stored without compression.
fn web_app_zip() -> Vec<u8> {
    let files: [(&str, &[u8]); 2] = [
        ("index.html", b"<!doctype html>home"),
        ("assets/app.js", b"run()"),
    ];
    let mut zip = Vec::new();
    let mut directory = Vec::new();
    for (name, data) in files {
        let offset = u32::try_from(zip.len()).expect("offset");
        let mut crc = flate2::Crc::new();
        crc.update(data);
        let mut common = Vec::new();
        common.extend(20_u16.to_le_bytes()); // version needed
        common.extend([0_u8; 8]); // flags, method, time, date
        common.extend(crc.sum().to_le_bytes());
        let size = u32::try_from(data.len()).expect("size").to_le_bytes();
        common.extend(size);
        common.extend(size);
        common.extend(u16::try_from(name.len()).expect("name").to_le_bytes());
        common.extend([0_u8; 2]); // extra length

        zip.extend(0x0403_4b50_u32.to_le_bytes());
        zip.extend(&common);
        zip.extend(name.as_bytes());
        zip.extend(data);

        directory.extend(0x0201_4b50_u32.to_le_bytes());
        directory.extend(20_u16.to_le_bytes()); // version made by
        directory.extend(&common);
        directory.extend([0_u8; 10]); // comment, disk, attributes
        directory.extend(offset.to_le_bytes());
        directory.extend(name.as_bytes());
    }
    let start = u32::try_from(zip.len()).expect("directory offset");
    let length = u32::try_from(directory.len()).expect("directory length");
    zip.extend(directory);
    zip.extend(0x0605_4b50_u32.to_le_bytes());
    zip.extend([0_u8; 4]); // disk numbers
    zip.extend(2_u16.to_le_bytes());
    zip.extend(2_u16.to_le_bytes());
    zip.extend(length.to_le_bytes());
    zip.extend(start.to_le_bytes());
    zip.extend([0_u8; 2]); // comment length
    zip
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Serves `archive` and a checksum file for `checksummed` in place of the release.
fn release<'a>(
    archive: &'a [u8],
    checksummed: &'a [u8],
    asked: &'a RefCell<Vec<String>>,
) -> impl Fn(&str, &Path, &CancellationToken) -> Result<String> + 'a {
    move |url, destination, _| {
        asked.borrow_mut().push(url.to_string());
        let body = if url.ends_with(".sha256") {
            format!("{}  {ARCHIVE_NAME}\n", digest(checksummed)).into_bytes()
        } else {
            archive.to_vec()
        };
        fs::write(destination, &body)?;
        Ok(digest(&body))
    }
}

fn entries(directory: &Path) -> usize {
    fs::read_dir(directory).expect("read directory").count()
}

#[test]
fn install_verifies_and_unpacks_the_release_archive() {
    let temp = assert_fs::TempDir::new().expect("tempdir");
    let directory = temp.path().join("web").join("1.0.0");
    let archive = web_app_zip();
    let asked = RefCell::new(Vec::new());

    install(
        &directory,
        &CancellationToken::default(),
        release(&archive, &archive, &asked),
    )
    .expect("install");

    assert_eq!(
        fs::read(directory.join("assets/app.js")).expect("script"),
        b"run()"
    );
    assert!(is_web_app(&directory));
    assert_eq!(
        asked.into_inner(),
        [format!("{}.sha256", archive_url()), archive_url()]
    );
    assert_eq!(entries(&temp.path().join("web")), 1, "no temporary files");
}

#[test]
fn install_keeps_nothing_when_the_digest_differs() {
    let temp = assert_fs::TempDir::new().expect("tempdir");
    let directory = temp.path().join("web").join("1.0.0");
    let archive = web_app_zip();
    let asked = RefCell::new(Vec::new());

    let error = install(
        &directory,
        &CancellationToken::default(),
        release(&archive, b"another archive", &asked),
    )
    .expect_err("digest mismatch");

    assert!(
        error.to_string().contains("SHA-256 does not match"),
        "{error}"
    );
    assert_eq!(entries(&temp.path().join("web")), 0);
}

#[test]
fn checksum_file_must_name_the_web_app() {
    let digest = "a".repeat(64);
    assert!(published_digest(&format!("{digest}  {ARCHIVE_NAME}\n")).is_ok());
    for bad in [
        format!("{digest}  other.zip"),
        format!("abc  {ARCHIVE_NAME}"),
        digest.clone(),
        String::new(),
    ] {
        assert!(published_digest(&bad).is_err(), "{bad}");
    }
}

fn site() -> assert_fs::TempDir {
    let temp = assert_fs::TempDir::new().expect("tempdir");
    let root = temp.path().join("site");
    fs::create_dir_all(root.join("apply")).expect("directories");
    fs::write(root.join("index.html"), "home").expect("index");
    fs::write(root.join("404.html"), "not here").expect("404");
    fs::write(root.join("apply/index.html"), "apply").expect("apply");
    fs::write(root.join("app.wasm"), "wasm").expect("wasm");
    fs::write(temp.path().join("secret.txt"), "secret").expect("outside file");
    temp
}

#[test]
fn requests_never_leave_the_web_directory() {
    let temp = site();
    let root = temp.path().join("site");
    for target in [
        "/../secret.txt",
        "/%2e%2e/secret.txt",
        "/apply/../../secret.txt",
        "/..%5csecret.txt",
        "/%2fetc/passwd",
        "/C:/secret.txt",
    ] {
        assert_eq!(resolve(&root, target), Target::Missing, "{target}");
    }
    for target in ["secret.txt", "/%zz", "/%2", "/bad\nheader"] {
        assert_eq!(resolve(&root, target), Target::Malformed, "{target}");
    }
}

#[test]
fn directories_resolve_to_their_index() {
    let temp = site();
    let root = temp.path().join("site");
    assert_eq!(resolve(&root, "/"), Target::File(root.join("index.html")));
    assert_eq!(
        resolve(&root, "/apply/?guide=1"),
        Target::File(root.join("apply/index.html"))
    );
    assert_eq!(
        resolve(&root, "/apply?guide=1"),
        Target::Redirect("/apply/?guide=1".to_string())
    );
    assert_eq!(
        resolve(&root, "//apply"),
        Target::Redirect("/apply/".to_string())
    );
}

fn request(port: u16, line: &str) -> String {
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).expect("connect");
    write!(stream, "{line} HTTP/1.1\r\nHost: localhost\r\n\r\n").expect("request");
    let mut response = String::new();
    stream.read_to_string(&mut response).expect("response");
    response
}

#[test]
fn server_sends_isolated_files() {
    let temp = site();
    let (listeners, port) = bind(0).expect("bind");
    start(listeners, Arc::new(temp.path().join("site"))).expect("start");

    let response = request(port, "GET /app.wasm");
    assert!(response.starts_with("HTTP/1.1 200 OK\r\n"), "{response}");
    for header in [
        "Content-Type: application/wasm",
        "Content-Length: 4",
        "Cross-Origin-Opener-Policy: same-origin",
        "Cross-Origin-Embedder-Policy: require-corp",
        "Cross-Origin-Resource-Policy: same-origin",
    ] {
        assert!(response.contains(header), "{header}: {response}");
    }
    assert!(response.ends_with("\r\n\r\nwasm"), "{response}");

    let response = request(port, "HEAD /app.wasm");
    assert!(response.contains("Content-Length: 4"), "{response}");
    assert!(response.ends_with("\r\n\r\n"), "{response}");

    let response = request(port, "GET /missing");
    assert!(response.starts_with("HTTP/1.1 404 "), "{response}");
    assert!(response.ends_with("not here"), "{response}");

    let response = request(port, "GET /apply");
    assert!(response.contains("Location: /apply/\r\n"), "{response}");

    let response = request(port, "POST /");
    assert!(response.starts_with("HTTP/1.1 405 "), "{response}");
}

#[test]
fn a_busy_port_is_reported() {
    let (_listeners, port) = bind(0).expect("bind");
    let error = bind(port).expect_err("busy port");
    assert!(error.to_string().contains("--port"), "{error}");
}
