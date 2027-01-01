//! One rule for the file names rom-weaver makes.
//! Any name it returns works on Windows, macOS, Linux, and FAT or exFAT SD cards.
//!
//! The web app has the same rule in `lib/file-name-rule.ts`, because it names files before the
//! WebAssembly module loads. Both MUST pass `tests/fixtures/file-name-rule.json`.

/// Longest name most filesystems take, in UTF-8 bytes.
const NAME_BYTE_LIMIT: usize = 255;
/// A longer "extension" is part of the title, as in `Vol. 2 The Long Way Home`.
const EXTENSION_BYTE_LIMIT: usize = 16;
const REFUSED_CHARACTERS: &str = "<>:\"/\\|?*";
/// Names Windows keeps for devices, with any extension. `COM` and `LPT` also take a digit.
const DEVICE_NAMES: [&str; 7] = ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "CLOCK$"];
const NUMBERED_DEVICE_NAMES: [&str; 2] = ["COM", "LPT"];
/// Labels of the `[crc32:1a2b3c4d]` tokens that patch commands read from a file name.
const TOKEN_LABELS: [&str; 10] = [
    "crc32", "md5", "sha1", "sha256", "blake3", "crc32c", "crc16", "adler32", "bytes", "size",
];

/// How to make a name every filesystem accepts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FileNameRule {
    /// Stands in for each refused character. `None` makes `:` read as ` - `, or a space beside a `-`.
    /// The rest read as a space.
    replacement: Option<char>,
    /// Keeps every character but folder separators, which become spaces, and control characters.
    keeps_names: bool,
}

impl FileNameRule {
    /// The rule with `replacement` in place of each refused character.
    /// `None` when a file name cannot hold `replacement` either.
    pub fn with_replacement(replacement: char) -> Option<Self> {
        (!is_refused(replacement) && !replacement.is_control()).then_some(Self {
            replacement: Some(replacement),
            keeps_names: false,
        })
    }

    /// The rule that keeps a name as spelled, even one that Windows or an SD card refuses.
    /// Folder separators and control characters still go, and the name still fits the length limit.
    pub fn keeping_names() -> Self {
        Self {
            replacement: None,
            keeps_names: true,
        }
    }

    /// `name`, one file or folder name, as every filesystem accepts it. A name that is already fine
    /// stays as it is. Empty when nothing usable is left.
    pub fn clean(&self, name: &str) -> String {
        if self.keeps_names {
            return fit(&replace_separators(name), "");
        }
        let replaced = match self.replacement {
            Some(replacement) => replace_each(name, replacement),
            None => replace_runs(name),
        };
        // Windows drops these from the end of a name.
        let trimmed = trim_end(&replaced);
        // A stem made only of refused characters would leave a hidden file with no extension.
        let stemmed = if trimmed.starts_with('.') && !name.starts_with('.') {
            format!("{}{trimmed}", self.placeholder())
        } else {
            trimmed.to_string()
        };
        let name = self.avoid_device_name(&stemmed);
        fit(&name, "")
    }

    /// Like [`Self::clean`], with a placeholder when nothing usable is left.
    pub fn clean_or_placeholder(&self, name: &str) -> String {
        let cleaned = self.clean(name);
        if cleaned.is_empty() {
            self.placeholder().to_string()
        } else {
            cleaned
        }
    }

    /// The `/`-separated `path` with each name cleaned; `.`, `..`, and a leading `/` stay unchecked.
    /// It takes text because a Windows `Path` reads the start of `A: B` as a drive.
    pub fn clean_path(&self, path: &str) -> String {
        let names: Vec<String> = path
            .split('/')
            .map(|name| match name {
                "" | "." | ".." => name.to_string(),
                _ => self.clean_or_placeholder(name),
            })
            .collect();
        names.join("/")
    }

    fn placeholder(&self) -> char {
        self.replacement
            .filter(|character| !matches!(character, '.' | ' '))
            .unwrap_or('_')
    }

    /// `CON.bin` as `CON_.bin`.
    fn avoid_device_name(&self, name: &str) -> String {
        let base = name.split('.').next().unwrap_or_default();
        let base = base.trim_end_matches(' ');
        if !is_device_name(base) {
            return name.to_string();
        }
        format!("{base}{}{}", self.placeholder(), &name[base.len()..])
    }
}

/// `name` with ` (number)` before its extension, for a second file that would get the same name.
pub fn number_file_name(name: &str, number: usize) -> String {
    fit(name, &format!(" ({number})"))
}

fn is_refused(character: char) -> bool {
    REFUSED_CHARACTERS.contains(character)
}

fn trim_end(name: &str) -> &str {
    name.trim_end_matches(|character: char| character == '.' || character.is_whitespace())
}

fn is_device_name(base: &str) -> bool {
    let base = base.to_ascii_uppercase();
    DEVICE_NAMES.contains(&base.as_str())
        || NUMBERED_DEVICE_NAMES.iter().any(|device| {
            // Windows reads the superscript digits as 1, 2, and 3.
            base.strip_prefix(device).is_some_and(|digit| {
                matches!(
                    digit,
                    "1" | "2"
                        | "3"
                        | "4"
                        | "5"
                        | "6"
                        | "7"
                        | "8"
                        | "9"
                        | "\u{b9}"
                        | "\u{b2}"
                        | "\u{b3}"
                )
            })
        })
}

/// Whether the `:` between `before` and `after` belongs to a token such as `crc32:1a2b3c4d`. It
/// becomes `=`, which the token reader also takes, so an extracted patch keeps its check.
fn separates_token(before: &str, after: Option<char>) -> bool {
    if !after.is_some_and(|character| character.is_ascii_hexdigit()) {
        return false;
    }
    let label_start = before
        .rfind(|character: char| !character.is_ascii_alphanumeric())
        .map_or(0, |index| {
            index + before[index..].chars().next().map_or(0, char::len_utf8)
        });
    let label = before[label_start..].to_ascii_lowercase();
    TOKEN_LABELS.contains(&label.as_str())
}

fn replace_separators(name: &str) -> String {
    let replaced: String = name
        .chars()
        .filter(|character| !character.is_control())
        .map(|character| match character {
            '/' | '\\' => ' ',
            _ => character,
        })
        .collect();
    match replaced.trim() {
        // These name a folder, not a file.
        "." | ".." => String::new(),
        trimmed => trimmed.to_string(),
    }
}

fn replace_each(name: &str, replacement: char) -> String {
    let characters: Vec<char> = name.chars().filter(|c| !c.is_control()).collect();
    let mut output = String::with_capacity(name.len());
    for (index, &character) in characters.iter().enumerate() {
        output.push(match character {
            ':' if separates_token(&output, characters.get(index + 1).copied()) => '=',
            _ if is_refused(character) => replacement,
            _ => character,
        });
    }
    output
}

/// Each run of refused characters, with the spaces around it, becomes one separator. A run at the
/// start, at the end, or before a dot is dropped.
fn replace_runs(name: &str) -> String {
    let characters: Vec<char> = name.chars().filter(|c| !c.is_control()).collect();
    let mut output = String::with_capacity(name.len());
    let mut index = 0;
    while index < characters.len() {
        let character = characters[index];
        if !is_refused(character) {
            output.push(character);
            index += 1;
            continue;
        }
        if character == ':' && separates_token(&output, characters.get(index + 1).copied()) {
            output.push('=');
            index += 1;
            continue;
        }
        let run = characters[index..]
            .iter()
            .take_while(|&&c| is_refused(c) || c.is_whitespace())
            .count();
        let has_colon = characters[index..index + run].contains(&':');
        index += run;
        let next = characters.get(index).copied();
        output.truncate(output.trim_end().len());
        if output.is_empty() || matches!(next, None | Some('.')) {
            continue;
        }
        let has_dash = output.ends_with('-') || next == Some('-');
        output.push_str(if has_colon && !has_dash { " - " } else { " " });
    }
    output
}

/// `name` with `suffix` before its extension, its stem cut so the whole fits the byte limit.
fn fit(name: &str, suffix: &str) -> String {
    let extension_start = name
        .rfind('.')
        .filter(|&index| index > 0 && name.len() - index <= EXTENSION_BYTE_LIMIT)
        .unwrap_or(name.len());
    let (stem, extension) = name.split_at(extension_start);
    let stem = shorten_file_stem(stem, suffix.len() + extension.len());
    format!("{stem}{suffix}{extension}")
}

/// `stem`, cut so that it and `reserved_bytes` more fit in one file name.
pub fn shorten_file_stem(stem: &str, reserved_bytes: usize) -> &str {
    let room = NAME_BYTE_LIMIT.saturating_sub(reserved_bytes);
    if stem.len() <= room {
        return stem;
    }
    trim_end(&stem[..stem.floor_char_boundary(room)])
}

#[cfg(test)]
#[path = "../tests/unit/file_name.rs"]
mod tests;
