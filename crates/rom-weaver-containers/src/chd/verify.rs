//! `chdman verify` equivalent: decode every hunk and check the stored SHA-1s, writing nothing.
use super::*;
use sha1::{Digest, Sha1};

/// Display names for the two header SHA-1s, matching chdman's "Raw SHA1" and "Overall SHA1".
const RAW_SHA1_LABEL: &str = "data sha1";
const OVERALL_SHA1_LABEL: &str = "overall sha1";

impl ChdContainerHandler {
    /// Checks a CHD's integrity without extracting it: every hunk is decoded (which also checks
    /// each compressed hunk's stored CRC), the decoded data is hashed and compared with the
    /// header's data SHA-1, and the overall SHA-1 (data plus checksummed metadata) is compared
    /// with the header's SHA-1. A differential CHD needs its `parent`.
    ///
    /// A corrupt hunk, a hunk that fails to decode, or a SHA-1 mismatch is an error naming what
    /// failed. A CHD whose header stores no SHA-1 (chdman leaves them empty in uncompressed
    /// CHDs) can only have its hunks decoded; that passes with a warning.
    pub fn verify(
        &self,
        source: &Path,
        parent: Option<&Path>,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let execution = context.plan_threads(ThreadCapability::parallel(None));
        let chd = ChdReadSession::open(source, parent)?;
        chd.require_parent_for_decode()?;
        let header = chd.header();
        debug!(
            source = %source.display(),
            parent = ?parent.map(|path| path.display().to_string()),
            version = header.version,
            hunk_count = header.hunk_count,
            logical_bytes = header.logical_bytes,
            threads = execution.effective_threads,
            "chd verify start"
        );
        let progress = self.progress_bytes_callback(
            context,
            &execution,
            (CHD.name, "verify"),
            "verify",
            header.logical_bytes,
            format!("verifying `{}`", source.display()),
        );
        let mut hasher = Sha1::new();
        chd.stream_with_progress(
            execution.effective_threads,
            Some(&progress),
            context.cancel(),
            |chunk| {
                hasher.update(chunk);
                Ok(())
            },
        )
        .map_err(|error| match error {
            RomWeaverError::Validation(message) => RomWeaverError::Validation(format!(
                "chd verify failed for `{}`: {message}",
                source.display()
            )),
            other => other,
        })?;
        let computed_raw: [u8; 20] = hasher.finalize().into();
        trace!(computed_raw = %hex_sha1(computed_raw), "chd verify hashed all hunks");

        // An all-zero SHA-1 means none was stored. V3 headers store only one SHA-1, which covers
        // the data alone; V4 and later add the overall SHA-1 over data and metadata.
        let stored =
            |sha1: Option<[u8; 20]>| sha1.filter(|sha1| sha1.iter().any(|byte| *byte != 0));
        let stored_raw = stored(header.raw_sha1)
            .or_else(|| (header.version == 3).then(|| stored(header.sha1)).flatten());
        let stored_overall = (header.version >= 4).then(|| stored(header.sha1)).flatten();

        let mut details = Map::new();
        let mut chd_details = Map::new();
        chd_details.insert("hunks".to_string(), json!(header.hunk_count));
        chd_details.insert("logical_bytes".to_string(), json!(header.logical_bytes));
        chd_details.insert(
            "computed_raw_sha1".to_string(),
            json!(hex_sha1(computed_raw)),
        );
        if let Some(parent_sha1) = header.parent_sha1 {
            chd_details.insert("parent_sha1".to_string(), json!(hex_sha1(parent_sha1)));
        }
        let mut checked = Vec::new();
        if let Some(stored_raw) = stored_raw {
            Self::require_sha1_match(source, RAW_SHA1_LABEL, stored_raw, computed_raw)?;
            chd_details.insert("raw_sha1".to_string(), json!(hex_sha1(stored_raw)));
            checked.push(format!("{RAW_SHA1_LABEL} {}", hex_sha1(stored_raw)));
            if let Some(stored_overall) = stored_overall {
                let computed_overall = chd.overall_sha1_for_raw(computed_raw)?;
                Self::require_sha1_match(
                    source,
                    OVERALL_SHA1_LABEL,
                    stored_overall,
                    computed_overall,
                )?;
                chd_details.insert("sha1".to_string(), json!(hex_sha1(stored_overall)));
                checked.push(format!("{OVERALL_SHA1_LABEL} {}", hex_sha1(stored_overall)));
            }
        }
        let verified = !checked.is_empty();
        chd_details.insert("sha1_verified".to_string(), json!(verified));
        details.insert("chd".to_string(), Value::Object(chd_details));
        let warning = (!verified).then(|| {
            format!(
                "`{}` stores no sha1, so only hunk decoding was checked; damage in a hunk without a crc would go unnoticed",
                source.display()
            )
        });
        if let Some(warning) = &warning {
            details.insert("warnings".to_string(), json!([warning]));
        }

        let label = if verified {
            format!(
                "`{}` is intact: decoded all {} hunks and matched the {}",
                source.display(),
                header.hunk_count,
                checked.join(" and the ")
            )
        } else {
            format!(
                "decoded all {} hunks of `{}`, but its header stores no sha1 to check them against",
                header.hunk_count,
                source.display()
            )
        };
        debug!(verified, "chd verify done");
        let mut report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(CHD.name.to_string()),
            "verify",
            label,
            Some(100.0),
            Some(execution),
        );
        if let Some(warning) = warning {
            report.label.push_str(&format!("; warning: {warning}"));
        }
        report.details = Some(Value::Object(details));
        Ok(report)
    }

    fn require_sha1_match(
        source: &Path,
        label: &str,
        stored: [u8; 20],
        computed: [u8; 20],
    ) -> Result<()> {
        if stored == computed {
            return Ok(());
        }
        debug!(
            source = %source.display(),
            label,
            stored = %hex_sha1(stored),
            computed = %hex_sha1(computed),
            "chd verify sha1 mismatch"
        );
        Err(RomWeaverError::Validation(format!(
            "chd verify failed for `{}`: the header's {label} is {} but the data hashes to {}; the chd is corrupt or was altered",
            source.display(),
            hex_sha1(stored),
            hex_sha1(computed)
        )))
    }
}
