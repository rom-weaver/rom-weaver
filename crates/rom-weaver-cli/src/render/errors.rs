//! The wording of every human error line. JSON keeps the raw text, which holds the error kind
//! prefix, the `[code]` tag, and the tag's `(key=value, ...)` fields.

use rom_weaver_core::{ProgressEvent, RomWeaverErrorKind, ValidationCodeError};
use serde_json::{Map, Value};

/// `label` without the parts that only programs read: kind prefixes such as
/// `validation failed:` and the code tag. A field value that the sentence does not hold is
/// added to it, so the short form loses nothing but the code.
pub(crate) fn human_error_text(label: &str) -> String {
    error_sentence(label, None, None)
}

/// [`human_error_text`] of a failed event, whose own code and fields are exact.
pub(crate) fn human_event_error(event: &ProgressEvent) -> String {
    error_sentence(
        &event.label,
        event.error_code.as_deref(),
        event.error_fields.as_ref(),
    )
}

/// What to do about a failure whose own text cannot say it, because the engine also runs
/// where these flags do not exist. Human output prints it as `hint:`, JSON as `error.hint`.
pub(crate) fn next_step(event: &ProgressEvent) -> Option<&'static str> {
    let code = event.error_code.as_deref()?;
    let applies_patches = matches!(event.command.as_str(), "patch-apply" | "patch-validate");
    match code {
        rom_weaver_core::ERROR_CODE_PATCH_CHECKSUM_MISMATCH if applies_patches => Some(
            "use the exact ROM the patch was made for (region, revision, and header can differ); \
             --ignore-checksum-validation skips the patch's own checksum checks, not --expect-in or \
             --expect-out, and can produce a broken ROM",
        ),
        rom_weaver_core::ERROR_CODE_PATCH_CHECKSUM_MISMATCH
        | rom_weaver_core::ERROR_CODE_PATCH_SIZE_MISMATCH
        | "DPS_SOURCE_SIZE_MISMATCH"
        | "HDIFF_SOURCE_SIZE_MISMATCH"
        | "SOLID_SOURCE_MD5_MISMATCH" => Some(
            "use the exact ROM the patch was made for (region, revision, and header can differ)",
        ),
        rom_weaver_core::ERROR_CODE_OPERATION_UNSUPPORTED if event.stage == "recognize" => Some(
            "`rom-weaver save identify SAVE` shows what the file looks like, and `rom-weaver save \
             list-games` the supported games",
        ),
        _ => None,
    }
}

fn error_sentence(label: &str, code: Option<&str>, fields: Option<&Map<String, Value>>) -> String {
    let (head, tag_fields) = match code.and_then(|code| split_own_tag(label, code)) {
        // A field value can hold `, `, so the fields in the text are not always readable.
        Some(head) => (head, None),
        None => match ValidationCodeError::split_display_tag(label) {
            Some((head, _, fields)) => (head, fields),
            None => (label, None),
        },
    };
    let mut sentence = without_kind_prefixes(head);
    let tag = &label[head.len()..];
    let Some(fields) = fields.or(tag_fields.as_ref()).filter(|_| !tag.is_empty()) else {
        // Fields that could not be read stay as they are.
        if let Some((_, fields)) = tag.split_once("] ") {
            sentence.push_str(&format!(" {fields}"));
        }
        return sentence;
    };
    let mut extra = Vec::new();
    for (key, value) in fields {
        let value = match value {
            Value::String(text) => human_error_text(text),
            other => other.to_string(),
        };
        if value.is_empty() || sentence.contains(&value) {
            continue;
        }
        if key == "detail" {
            sentence = format!("{sentence}: {value}");
        } else {
            extra.push(format!("{}: {value}", key.replace('_', " ")));
        }
    }
    if !extra.is_empty() {
        sentence.push_str(&format!(" ({})", extra.join(", ")));
    }
    sentence
}

/// The text before a trailing ` [code]` or ` [code] (fields)` of the failure's own code. Save
/// codes have no dot, so [`ValidationCodeError::split_display_tag`] does not find them.
fn split_own_tag<'a>(label: &'a str, code: &str) -> Option<&'a str> {
    let tag = format!(" [{code}]");
    label
        .match_indices(&tag)
        .find(|(index, _)| {
            let tail = &label[index + tag.len()..];
            tail.is_empty() || (tail.starts_with(" (") && tail.ends_with(')'))
        })
        .map(|(index, _)| &label[..index])
}

/// Drops the kind prefixes, which only repeat the `error:` label, from the start of the text
/// and after each `: ` where an error wraps another one.
fn without_kind_prefixes(text: &str) -> String {
    let mut text = text.to_owned();
    for (prefix, kind) in RomWeaverErrorKind::MESSAGE_PREFIXES {
        // The other prefixes are part of the sentence, such as `unknown format for path`.
        if !matches!(
            kind,
            RomWeaverErrorKind::Validation
                | RomWeaverErrorKind::Unsupported
                | RomWeaverErrorKind::Io
        ) {
            continue;
        }
        while let Some(rest) = text.strip_prefix(prefix) {
            text = rest.trim_start().to_owned();
        }
        text = text.replace(&format!(": {prefix} "), ": ");
    }
    text
}

#[cfg(test)]
#[path = "../../tests/unit/render_errors.rs"]
mod tests;
