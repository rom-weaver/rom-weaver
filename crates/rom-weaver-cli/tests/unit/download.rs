use std::{
    io::Write,
    net::{TcpListener, TcpStream},
    time::Instant,
};

use rom_weaver_core::RomWeaverErrorKind;

use super::*;

/// Serves one connection with `respond`, which gets the stream once the request arrived, and keeps
/// the connection open for as long as the test runs.
fn serve(respond: impl FnOnce(&mut TcpStream) + Send + 'static) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind test server");
    let address = listener.local_addr().expect("server address");
    std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("accept");
        let mut request = [0u8; 4096];
        let _ = stream.read(&mut request);
        respond(&mut stream);
        // The client closes the connection when it is done.
        let _ = stream.read(&mut request);
    });
    format!("http://{address}/file.bin")
}

fn header(length: usize) -> Vec<u8> {
    format!("HTTP/1.1 200 OK\r\nContent-Length: {length}\r\n\r\n").into_bytes()
}

fn run(url: &str, stall: Duration, cancel: &CancellationToken) -> Result<Vec<u8>> {
    let agent = agent_config(stall).proxy(None).build().into();
    let mut bytes = Vec::new();
    download_with(
        agent,
        url,
        1 << 20,
        cancel,
        |reason| RomWeaverError::Validation(format!("cannot get the file: {reason}")),
        |data, _| {
            bytes.extend_from_slice(data);
            Ok(())
        },
    )?;
    Ok(bytes)
}

#[test]
fn a_server_that_stops_sending_ends_the_download() {
    let stalls: [(&str, fn(&mut TcpStream)); 3] = [
        ("no response", |_| {}),
        ("half a header", |stream| {
            stream.write_all(b"HTTP/1.1 200").expect("send");
        }),
        ("half a body", |stream| {
            stream.write_all(&header(1000)).expect("send");
            stream.write_all(&[1; 100]).expect("send");
        }),
    ];
    for (name, respond) in stalls {
        let started = Instant::now();
        let error = run(
            &serve(respond),
            Duration::from_millis(300),
            &CancellationToken::new(),
        )
        .expect_err(name);

        assert_eq!(
            error.to_string(),
            RomWeaverError::Validation(
                "cannot get the file: the server stopped responding".to_string()
            )
            .to_string(),
            "{name}"
        );
        assert!(started.elapsed() < Duration::from_secs(20), "{name}");
    }
}

#[test]
fn a_slow_download_that_keeps_moving_is_not_cut_off() {
    const PIECES: usize = 40;
    let stall = Duration::from_secs(1);
    let url = serve(|stream| {
        stream.write_all(&header(PIECES)).expect("send header");
        for piece in 0..PIECES {
            std::thread::sleep(Duration::from_millis(50));
            stream.write_all(&[piece as u8]).expect("send piece");
        }
    });
    let started = Instant::now();

    let bytes = run(&url, stall, &CancellationToken::new()).expect("slow download");

    assert_eq!(bytes, (0..PIECES as u8).collect::<Vec<_>>());
    assert!(started.elapsed() > stall, "longer than the stall limit");
}

#[test]
fn a_cancel_ends_a_download_that_waits_for_the_server() {
    let cancel = CancellationToken::new();
    let canceller = cancel.clone();
    let url = serve(move |stream| {
        stream.write_all(&header(1000)).expect("send header");
        canceller.cancel();
    });
    let started = Instant::now();

    let error = run(&url, Duration::from_secs(60), &cancel).expect_err("cancelled");

    assert_eq!(error.kind(), RomWeaverErrorKind::Cancelled);
    assert!(started.elapsed() < Duration::from_secs(20));
}

#[test]
fn a_connection_closed_early_and_an_oversized_file_are_errors() {
    let closed = serve(|stream| {
        stream.write_all(&header(1000)).expect("send header");
        stream
            .shutdown(std::net::Shutdown::Write)
            .expect("close early");
    });
    let oversized = serve(|stream| {
        stream.write_all(&header(2 << 20)).expect("send header");
        // The client may close before it took everything.
        let _ = stream.write_all(&vec![0; 2 << 20]);
    });
    for url in [closed, oversized] {
        let error = run(&url, Duration::from_secs(20), &CancellationToken::new())
            .expect_err("incomplete or too large");
        assert!(
            error.to_string().contains("cannot get the file: "),
            "{error}"
        );
    }
}
