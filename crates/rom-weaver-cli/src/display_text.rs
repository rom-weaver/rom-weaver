use std::borrow::Cow;

/// Untrusted labels MUST NOT inject terminal controls or split table rows.
pub(crate) fn display_text(text: &str) -> Cow<'_, str> {
    let unsafe_control = char::is_control;
    if !text.chars().any(unsafe_control) {
        return Cow::Borrowed(text);
    }
    let mut escaped = String::with_capacity(text.len());
    for character in text.chars() {
        if unsafe_control(character) {
            escaped.extend(character.escape_default());
        } else {
            escaped.push(character);
        }
    }
    Cow::Owned(escaped)
}
