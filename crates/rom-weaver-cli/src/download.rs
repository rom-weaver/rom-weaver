//! Native-only HTTP downloads that end when the server stalls or the run is cancelled.

use std::{
    io::{self, Read},
    sync::mpsc,
    time::Duration,
};

use rom_weaver_core::{CancellationToken, Result, RomWeaverError};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// How long the server may send nothing. Any data starts it again, so a slow download goes on.
const STALL_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_REDIRECTS: u32 = 5;
const READ_CHUNK_BYTES: usize = 64 * 1024;
/// Chunks the reader may be ahead of `on_data`.
const QUEUED_CHUNKS: usize = 4;
/// How often a wait for the server looks at the cancellation token.
const CANCEL_POLL: Duration = Duration::from_millis(100);

enum Event {
    /// Body bytes, with the length the server announced for the whole body.
    Data(Vec<u8>, Option<u64>),
    Done(std::result::Result<(), String>),
}

/// What to download, and when to give up on it.
pub(crate) struct DownloadRequest<'a> {
    pub(crate) url: &'a str,
    pub(crate) max_bytes: u64,
    pub(crate) cancel: &'a CancellationToken,
}

/// Downloads `url` and passes its body to `on_data` piece by piece, with the announced length.
/// `failed` turns the reason of a failed download into the caller's error.
pub(crate) fn download(
    request: DownloadRequest<'_>,
    failed: impl Fn(&str) -> RomWeaverError,
    on_data: impl FnMut(&[u8], Option<u64>) -> Result<()>,
) -> Result<()> {
    let agent = agent_config(STALL_TIMEOUT).build().into();
    download_with(agent, request, failed, on_data)
}

/// [`download`] into memory.
pub(crate) fn download_bytes(
    url: &str,
    max_bytes: u64,
    cancel: &CancellationToken,
    failed: impl Fn(&str) -> RomWeaverError,
) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let request = DownloadRequest {
        url,
        max_bytes,
        cancel,
    };
    download(request, failed, |data, _| {
        bytes.extend_from_slice(data);
        Ok(())
    })?;
    Ok(bytes)
}

fn agent_config(stall: Duration) -> ureq::config::ConfigBuilder<ureq::typestate::AgentScope> {
    ureq::Agent::config_builder()
        .timeout_resolve(Some(CONNECT_TIMEOUT))
        .timeout_connect(Some(CONNECT_TIMEOUT))
        .timeout_per_read(Some(stall))
        .timeout_per_write(Some(stall))
        .max_redirects(MAX_REDIRECTS)
}

/// The request blocks in the kernel, where a cancel cannot reach it. It runs on its own thread, and
/// this one waits for it in short steps. A cancelled run leaves that thread behind; it ends with
/// the process, or when the server sends more or stalls.
fn download_with(
    agent: ureq::Agent,
    request: DownloadRequest<'_>,
    failed: impl Fn(&str) -> RomWeaverError,
    mut on_data: impl FnMut(&[u8], Option<u64>) -> Result<()>,
) -> Result<()> {
    let (events, received) = mpsc::sync_channel(QUEUED_CHUNKS);
    let DownloadRequest {
        url,
        max_bytes,
        cancel,
    } = request;
    let request_url = url.to_string();
    std::thread::Builder::new()
        .name("rom-weaver-download".to_string())
        .spawn(move || {
            let result = fetch(&agent, &request_url, max_bytes, &events);
            let _ = events.send(Event::Done(result));
        })
        .map_err(|error| failed(&error.to_string()))?;
    loop {
        cancel.check()?;
        match received.recv_timeout(CANCEL_POLL) {
            Ok(Event::Data(data, total)) => on_data(&data, total)?,
            Ok(Event::Done(result)) => return result.map_err(|reason| failed(&reason)),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err(failed("the download stopped unexpectedly"));
            }
        }
    }
}

fn fetch(
    agent: &ureq::Agent,
    url: &str,
    max_bytes: u64,
    events: &mpsc::SyncSender<Event>,
) -> std::result::Result<(), String> {
    // Non-2xx statuses surface as Err from call() (ureq's default).
    let mut response = agent.get(url).call().map_err(|error| reason(&error))?;
    let total = response.body().content_length();
    let mut reader = response.body_mut().with_config().limit(max_bytes).reader();
    let mut buffer = vec![0u8; READ_CHUNK_BYTES];
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|error| read_timeout(&error).map_or_else(|| error.to_string(), reason))?;
        // The receiver is gone once the run is cancelled or could not store the data.
        if read == 0
            || events
                .send(Event::Data(buffer[..read].to_vec(), total))
                .is_err()
        {
            return Ok(());
        }
    }
}

fn read_timeout(error: &io::Error) -> Option<&ureq::Error> {
    error
        .get_ref()
        .and_then(|error| error.downcast_ref())
        .filter(|error| matches!(error, ureq::Error::Timeout(_)))
}

fn reason(error: &ureq::Error) -> String {
    match error {
        ureq::Error::Timeout(ureq::Timeout::PerRead | ureq::Timeout::PerWrite) => {
            "the server stopped responding".to_string()
        }
        error => error.to_string(),
    }
}

#[cfg(test)]
#[path = "../tests/unit/download.rs"]
mod tests;
