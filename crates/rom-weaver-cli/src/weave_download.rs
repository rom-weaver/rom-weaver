//! Native-only downloads for rom-weaver-weave.json weave `url` entries. The wasm build
//! never compiles this module - the browser prefetches URLs with JS `fetch`
//! and hands the CLI core plain paths.

use rom_weaver_core::ValidationCodeError;

use super::*;

/// Limit each download so a response cannot stream indefinitely.
const DOWNLOAD_MAX_BYTES: u64 = 16 * 1024 * 1024 * 1024;
/// Emit a progress event at most every this many downloaded bytes.
const DOWNLOAD_PROGRESS_STRIDE: u64 = 4 * 1024 * 1024;

impl CliApp {
    /// Download one weave-referenced URL into the run's temp namespace.
    /// The URL's tail file name is preserved (compound extensions like
    /// `.tar.gz` drive container probing, and `[crc32:..]` tokens drive
    /// file-name requirement parsing downstream).
    pub(super) fn download_weave_url(
        &self,
        url: &str,
        entry_label: &str,
        context: &OperationContext,
    ) -> Result<PathBuf> {
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("bundle.url.unsupported")
                    .with_message("weave url entries must use http or https")
                    .with_field("entry", entry_label.to_owned())
                    .with_field("url", url.to_owned()),
            ));
        }
        let file_name = url_tail_file_name(url).unwrap_or_else(|| "weave-download.bin".to_string());
        let dir = context.temp_paths().next_path("weave-download", None);
        fs::create_dir_all(&dir)?;
        let target = dir.join(&file_name);
        trace!(
            url,
            entry = entry_label,
            target = %target.display(),
            "downloading weave url entry"
        );

        let mut file = File::create(&target)?;
        let mut downloaded: u64 = 0;
        let mut last_emitted: u64 = 0;
        crate::download::download(
            crate::download::DownloadRequest {
                url,
                max_bytes: DOWNLOAD_MAX_BYTES,
                cancel: context.cancel(),
            },
            |reason| {
                RomWeaverError::Validation(format!("weave download failed for `{url}`: {reason}"))
            },
            |data, total_bytes| {
                file.write_all(data)?;
                downloaded += data.len() as u64;
                if downloaded - last_emitted >= DOWNLOAD_PROGRESS_STRIDE {
                    last_emitted = downloaded;
                    self.emit_running(
                        OperationLabel {
                            command: "patch-apply",
                            family: OperationFamily::Patch,
                            format: None,
                        },
                        "download",
                        match total_bytes {
                            Some(total) => {
                                format!("downloading `{file_name}` ({downloaded} / {total} bytes)")
                            }
                            None => format!("downloading `{file_name}` ({downloaded} bytes)"),
                        },
                        download_percent(downloaded, total_bytes),
                        context.single_thread_execution(),
                    );
                }
                Ok(())
            },
        )?;
        file.flush()?;
        trace!(url, bytes = downloaded, "weave url entry downloaded");
        Ok(target)
    }
}

/// Progress of a running download, which is never complete. `None` without an announced length.
fn download_percent(downloaded: u64, total_bytes: Option<u64>) -> Option<f32> {
    total_bytes
        .filter(|total| *total > 0)
        .map(|total| ((downloaded as f64 / total as f64) * 100.0).min(99.0) as f32)
}

/// Base of a URL for resolving relative weave entry references: everything
/// up to (not including) the last path segment. Falls back to the URL itself
/// when there is no path beyond the authority.
pub(super) fn weave_url_base(url: &str) -> String {
    let trimmed = url.split(['?', '#']).next().unwrap_or(url);
    let path_start = trimmed
        .find("://")
        .map(|index| index + 3)
        .unwrap_or_default();
    match trimmed[path_start..].rfind('/') {
        Some(offset) => trimmed[..path_start + offset].to_string(),
        None => trimmed.to_string(),
    }
}

/// Resolve a weave entry URL: absolute http(s) URLs pass through; a plain
/// relative reference joins onto the weave's own URL base.
pub(super) fn resolve_weave_entry_url(
    url: &str,
    weave_base_url: Option<&str>,
    entry_label: &str,
) -> Result<String> {
    if url.starts_with("http://") || url.starts_with("https://") {
        return Ok(url.to_string());
    }
    if url.starts_with('/') || url.starts_with('\\') {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("bundle.url.unsupported")
                .with_message(
                    "relative weave urls must not start with a slash; use a full http(s) url or a plain relative reference",
                )
                .with_field("entry", entry_label.to_owned())
                .with_field("url", url.to_owned()),
        ));
    }
    let Some(base) = weave_base_url else {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("bundle.url.unsupported")
                .with_message(
                    "relative weave urls only resolve when the weave itself was fetched from a url",
                )
                .with_field("entry", entry_label.to_owned())
                .with_field("url", url.to_owned()),
        ));
    };
    Ok(format!("{base}/{url}"))
}

fn url_tail_file_name(url: &str) -> Option<String> {
    let without_query = url.split(['?', '#']).next().unwrap_or(url);
    let path_start = without_query.find("://").map(|index| index + 3)?;
    // Trailing slashes go first: an authority alone (which can hold credentials) has no
    // path segment to name the download after.
    let (_, tail) = without_query[path_start..]
        .trim_end_matches('/')
        .rsplit_once('/')?;
    if tail.is_empty() {
        return None;
    }
    // Keep `:` - `[crc32:..]` file-name requirement tokens depend on it.
    let sanitized: String = tail
        .chars()
        .map(|value| if value == '\\' { '-' } else { value })
        .collect();
    Some(sanitized)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_base_strips_last_segment_only() {
        assert_eq!(
            weave_url_base("https://example.test/packs/rom-weaver-weave.json"),
            "https://example.test/packs"
        );
        assert_eq!(
            weave_url_base("https://example.test/rom-weaver-weave.json?token=1"),
            "https://example.test"
        );
        assert_eq!(
            weave_url_base("https://example.test"),
            "https://example.test"
        );
    }

    #[test]
    fn relative_urls_join_onto_weave_base() {
        let resolved = resolve_weave_entry_url(
            "patches/main.ips",
            Some("https://example.test/packs"),
            "patches[0]",
        )
        .expect("relative url resolves");
        assert_eq!(resolved, "https://example.test/packs/patches/main.ips");
    }

    #[test]
    fn relative_urls_without_base_or_with_leading_slash_fail() {
        assert!(resolve_weave_entry_url("main.ips", None, "patches[0]").is_err());
        assert!(
            resolve_weave_entry_url("/main.ips", Some("https://example.test"), "patches[0]")
                .is_err()
        );
    }

    #[test]
    fn url_tail_preserves_compound_extensions() {
        assert_eq!(
            url_tail_file_name("https://example.test/weave.tar.gz?dl=1").as_deref(),
            Some("weave.tar.gz")
        );
        assert_eq!(
            url_tail_file_name("https://example.test/Main%20Hack%20[crc32:1a2b3c4d].ips")
                .as_deref(),
            Some("Main%20Hack%20[crc32:1a2b3c4d].ips")
        );
        assert_eq!(url_tail_file_name("https://example.test"), None);
    }

    #[test]
    fn download_progress_needs_an_announced_length_and_stays_below_the_end() {
        assert_eq!(download_percent(25, Some(100)), Some(25.0));
        assert_eq!(download_percent(100, Some(100)), Some(99.0));
        assert_eq!(download_percent(25, Some(0)), None);
        assert_eq!(download_percent(25, None), None);
    }

    #[test]
    fn only_http_urls_are_downloaded() {
        let temp = assert_fs::TempDir::new().expect("temp dir");
        let app = CliApp::new(
            Arc::new(rom_weaver_core::NoopProgressSink),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let context = OperationContext::new(
            ThreadBudget::Fixed(1),
            temp.path().to_path_buf(),
            Arc::new(rom_weaver_core::NoopProgressSink),
            rom_weaver_core::CancellationToken::new(),
        );
        for url in ["ftp://example.test/main.ips", "main.ips"] {
            let error = app
                .download_weave_url(url, "patches[0]", &context)
                .expect_err("not an http url");
            assert!(error.to_string().contains("http or https"), "{error}");
        }
    }
}
