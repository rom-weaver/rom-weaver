use std::collections::BTreeSet;

use crate::{Result, RomWeaverError};

#[derive(Clone, Debug)]
enum SelectionPatternKind {
    ExactOrPrefix,
    Wildcard(WildcardPattern),
}

#[derive(Clone, Debug)]
struct SelectionPattern {
    requested: String,
    kind: SelectionPatternKind,
}

impl SelectionPattern {
    fn new(requested: String) -> Self {
        if Self::contains_glob_syntax(&requested) {
            let wildcard = WildcardPattern::new(&requested);
            return Self {
                requested,
                kind: SelectionPatternKind::Wildcard(wildcard),
            };
        }
        Self {
            requested,
            kind: SelectionPatternKind::ExactOrPrefix,
        }
    }

    fn contains_glob_syntax(value: &str) -> bool {
        value
            .bytes()
            .any(|byte| matches!(byte, b'*' | b'?' | b'[' | b'{' | b']' | b'}'))
    }

    fn matches(&self, entry_name: &str) -> bool {
        if entry_name == self.requested || entry_name.starts_with(&format!("{}/", self.requested)) {
            return true;
        }
        match &self.kind {
            SelectionPatternKind::ExactOrPrefix => false,
            SelectionPatternKind::Wildcard(pattern) => pattern.matches(entry_name),
        }
    }
}

#[derive(Clone, Debug)]
struct WildcardPattern {
    segments: Vec<PathPatternSegment>,
}

#[derive(Clone, Debug)]
enum PathPatternSegment {
    AnyDepth,
    OneSegment(String),
}

impl WildcardPattern {
    fn new(pattern: &str) -> Self {
        let segments = pattern
            .split('/')
            .filter(|segment| !segment.is_empty())
            .map(|segment| {
                if segment == "**" {
                    PathPatternSegment::AnyDepth
                } else {
                    PathPatternSegment::OneSegment(segment.to_string())
                }
            })
            .collect::<Vec<_>>();
        Self { segments }
    }

    fn matches(&self, entry_name: &str) -> bool {
        let path_segments = entry_name
            .split('/')
            .filter(|segment| !segment.is_empty())
            .collect::<Vec<_>>();
        Self::matches_path_segments(&self.segments, &path_segments)
    }

    fn matches_path_segments(
        pattern_segments: &[PathPatternSegment],
        path_segments: &[&str],
    ) -> bool {
        match pattern_segments.split_first() {
            None => path_segments.is_empty(),
            Some((PathPatternSegment::AnyDepth, remaining)) => {
                if Self::matches_path_segments(remaining, path_segments) {
                    return true;
                }
                if let Some((_, tail)) = path_segments.split_first() {
                    return Self::matches_path_segments(pattern_segments, tail);
                }
                false
            }
            Some((PathPatternSegment::OneSegment(pattern), remaining)) => {
                let Some((segment, tail)) = path_segments.split_first() else {
                    return false;
                };
                if !matches_wildcard_segment(pattern, segment) {
                    return false;
                }
                Self::matches_path_segments(remaining, tail)
            }
        }
    }
}

fn matches_wildcard_segment(pattern: &str, candidate: &str) -> bool {
    let pattern_chars = pattern.chars().collect::<Vec<_>>();
    let candidate_chars = candidate.chars().collect::<Vec<_>>();
    matches_wildcard_segment_inner(&pattern_chars, &candidate_chars)
}

/// Greedy two-pointer wildcard match with one backtrack anchor for the most
/// recent `*` group. It uses O(pattern * candidate) time and O(1) extra space.
fn matches_wildcard_segment_inner(pattern: &[char], candidate: &[char]) -> bool {
    let mut pattern_index = 0usize;
    let mut candidate_index = 0usize;
    // Backtrack anchor: pattern index just past the most recent `*` group, plus the
    // candidate index that star is currently credited with having consumed.
    let mut star_pattern_index: Option<usize> = None;
    let mut star_candidate_index = 0usize;

    while candidate_index < candidate.len() {
        if pattern_index < pattern.len() && pattern[pattern_index] != '*' {
            let (matched, next_pattern_index) =
                match_single_token(pattern, pattern_index, candidate[candidate_index]);
            if matched {
                pattern_index = next_pattern_index;
                candidate_index += 1;
                continue;
            }
        }
        if pattern_index < pattern.len() && pattern[pattern_index] == '*' {
            while pattern_index < pattern.len() && pattern[pattern_index] == '*' {
                pattern_index += 1;
            }
            star_pattern_index = Some(pattern_index);
            star_candidate_index = candidate_index;
            continue;
        }
        let Some(anchor) = star_pattern_index else {
            return false;
        };
        // Let the most recent `*` swallow one more candidate char and retry from there.
        star_candidate_index += 1;
        candidate_index = star_candidate_index;
        pattern_index = anchor;
    }

    while pattern_index < pattern.len() && pattern[pattern_index] == '*' {
        pattern_index += 1;
    }
    pattern_index == pattern.len()
}

/// Matches the single non-`*` pattern token starting at `pattern_index` against one
/// candidate char, returning whether it matched and the pattern index just past the
/// token. `?` matches any char, `[...]` matches a character class (an unterminated `[`
/// is treated as a literal `[`), and anything else matches an exact char.
fn match_single_token(pattern: &[char], pattern_index: usize, value: char) -> (bool, usize) {
    match pattern[pattern_index] {
        '?' => (true, pattern_index + 1),
        '[' => {
            let class_start = pattern_index + 1;
            match find_character_class_end(pattern, class_start) {
                Some(class_end) => (
                    character_class_matches(&pattern[class_start..class_end], value),
                    class_end + 1,
                ),
                None => (value == '[', class_start),
            }
        }
        expected => (value == expected, pattern_index + 1),
    }
}

fn find_character_class_end(pattern: &[char], class_start: usize) -> Option<usize> {
    let mut index = class_start;
    while index < pattern.len() {
        if pattern[index] == ']' {
            return Some(index);
        }
        index += 1;
    }
    None
}

fn character_class_matches(class: &[char], value: char) -> bool {
    if class.is_empty() {
        return false;
    }

    let mut index = 0usize;
    let mut negated = false;
    if matches!(class.first(), Some('!') | Some('^')) {
        negated = true;
        index = 1;
    }

    let mut matched = false;
    while index < class.len() {
        let current = class[index];
        if index + 2 < class.len() && class[index + 1] == '-' {
            let range_end = class[index + 2];
            if current <= value && value <= range_end {
                matched = true;
            }
            index += 3;
            continue;
        }

        if current == value {
            matched = true;
        }
        index += 1;
    }

    if negated { !matched } else { matched }
}

/// The selection that matches the name `name` and reads none of it as a glob.
pub fn literal_selection(name: &str) -> String {
    let mut selection = String::with_capacity(name.len());
    for character in name.chars() {
        match character {
            '*' => selection.push_str("[*]"),
            '?' => selection.push_str("[?]"),
            '[' => selection.push_str("[[]"),
            _ => selection.push(character),
        }
    }
    selection
}

#[derive(Debug, Default)]
pub struct SelectionMatcher {
    requested: Vec<SelectionPattern>,
    matched: BTreeSet<String>,
}

impl SelectionMatcher {
    pub fn new(requested: &[String]) -> Self {
        let requested = requested
            .iter()
            .map(|value| normalize_archive_name(value))
            .filter(|value| !value.is_empty())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .map(SelectionPattern::new)
            .collect::<Vec<_>>();
        Self {
            requested,
            matched: BTreeSet::new(),
        }
    }

    pub fn matches(&mut self, entry_name: &str) -> bool {
        if self.requested.is_empty() {
            return true;
        }
        let entry_name = normalize_archive_name(entry_name);
        if entry_name.is_empty() {
            return false;
        }
        // Credit *every* pattern this entry satisfies, not just the first: overlapping
        // selections (e.g. `*.bin` and `track01.bin`) must each be marked matched, or
        // `ensure_all_matched` would abort the extract claiming a selection was unused.
        let mut any_matched = false;
        for requested in &self.requested {
            if requested.matches(&entry_name) {
                self.matched.insert(requested.requested.clone());
                any_matched = true;
            }
        }
        any_matched
    }

    pub fn ensure_all_matched(&self) -> Result<()> {
        let missing = self
            .requested
            .iter()
            .filter_map(|requested| {
                (!self.matched.contains(&requested.requested))
                    .then_some(requested.requested.clone())
            })
            .collect::<Vec<_>>();
        if missing.is_empty() {
            Ok(())
        } else {
            Err(RomWeaverError::Validation(format!(
                "requested selections were not found: {}",
                missing.join(", ")
            )))
        }
    }
}

pub fn normalize_archive_name(name: &str) -> String {
    name.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_matches('/')
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::{
        SelectionMatcher, literal_selection, matches_wildcard_segment, normalize_archive_name,
    };
    use std::sync::mpsc;
    use std::time::Duration;

    /// Mutated matcher loops spin forever, so run the body on a thread and fail on timeout.
    fn within_deadline(body: impl FnOnce() + Send + 'static) {
        let (done, finished) = mpsc::channel();
        std::thread::spawn(move || {
            body();
            let _ = done.send(());
        });
        finished
            .recv_timeout(Duration::from_secs(10))
            .expect("glob matching hung or panicked");
    }

    #[test]
    fn normalizes_archive_paths() {
        assert_eq!(
            normalize_archive_name(" ./content\\disc.bin/ "),
            "content/disc.bin"
        );
    }

    #[test]
    fn selection_matcher_preserves_exact_and_prefix_matches() {
        let mut selections =
            SelectionMatcher::new(&["content".to_string(), "disc.iso".to_string()]);
        assert!(selections.matches("content/track01.bin"));
        assert!(selections.matches("disc.iso"));
        assert!(selections.ensure_all_matched().is_ok());
    }

    #[test]
    fn selection_matcher_preserves_bracketed_exact_matches() {
        let mut selections = SelectionMatcher::new(&["bundle/game [Hack].bps".to_string()]);
        assert!(selections.matches("bundle/game [Hack].bps"));
        assert!(selections.ensure_all_matched().is_ok());
    }

    #[test]
    fn selection_matcher_supports_glob_patterns() {
        within_deadline(|| {
            let mut selections =
                SelectionMatcher::new(&["content/**/*.bin".to_string(), "cover.???".to_string()]);
            assert!(selections.matches("content/disc.bin"));
            assert!(selections.matches("content/tracks/track01.bin"));
            assert!(selections.matches("cover.png"));
            assert!(selections.ensure_all_matched().is_ok());
        });
    }

    #[test]
    fn selection_matcher_reports_missing_matches() {
        within_deadline(|| {
            let mut selections = SelectionMatcher::new(&["*.cue".to_string()]);
            assert!(!selections.matches("disc.bin"));
            let error = selections
                .ensure_all_matched()
                .expect_err("missing selection");
            assert!(
                error
                    .to_string()
                    .contains("requested selections were not found: *.cue")
            );
        });
    }

    #[test]
    fn selection_matcher_credits_all_overlapping_patterns() {
        within_deadline(|| {
            // A single entry that satisfies both an exact name and a wildcard must credit
            // *both* selections, or ensure_all_matched would wrongly abort the extract.
            let mut selections =
                SelectionMatcher::new(&["*.bin".to_string(), "track01.bin".to_string()]);
            assert!(selections.matches("track01.bin"));
            assert!(
                selections.ensure_all_matched().is_ok(),
                "both overlapping selections should be marked matched"
            );
        });
    }

    #[test]
    fn selection_matcher_credits_overlapping_glob_and_prefix() {
        within_deadline(|| {
            let mut selections =
                SelectionMatcher::new(&["content/**/*.bin".to_string(), "content".to_string()]);
            assert!(selections.matches("content/tracks/track01.bin"));
            assert!(selections.ensure_all_matched().is_ok());
        });
    }

    #[test]
    fn glob_matcher_handles_multi_star_and_classes() {
        within_deadline(|| {
            let mut selections = SelectionMatcher::new(&[
                "a*b*c".to_string(),
                "cover.[0-9][0-9][0-9]".to_string(),
                "weird[name".to_string(),
            ]);
            // Multi-star with interleaved literals.
            assert!(selections.matches("axxbyyc"));
            // Adjacent character classes.
            assert!(selections.matches("cover.123"));
            // Unterminated `[` falls back to a literal bracket.
            assert!(selections.matches("weird[name"));
            assert!(selections.ensure_all_matched().is_ok());
        });
    }

    #[test]
    fn glob_matcher_rejects_non_matches() {
        within_deadline(|| {
            let mut selections = SelectionMatcher::new(&["a*b*c".to_string()]);
            assert!(!selections.matches("axxbyyd"));
            assert!(!selections.matches("ab"));
            assert!(selections.ensure_all_matched().is_err());
        });
    }

    #[test]
    fn glob_matcher_does_not_blow_up_on_adversarial_stars() {
        within_deadline(|| {
            // The previous recursive matcher was exponential on long multi-star patterns
            // against a non-matching candidate; the greedy matcher returns promptly.
            let pattern = "*".repeat(40);
            let mut selections = SelectionMatcher::new(&[format!("{pattern}z")]);
            let candidate = "a".repeat(64);
            assert!(!selections.matches(&candidate));
        });
    }

    #[test]
    fn exact_selection_does_not_collapse_internal_empty_segments() {
        let mut selections = SelectionMatcher::new(&["dir/file.bin".to_string()]);
        assert!(!selections.matches("dir//file.bin"));
    }

    #[test]
    fn glob_matcher_handles_star_edges_and_unterminated_brackets() {
        within_deadline(|| {
            let mut trailing_star =
                SelectionMatcher::new(&["foo*".to_string(), "bar**".to_string()]);
            assert!(trailing_star.matches("foo"));
            assert!(trailing_star.matches("foobar"));
            assert!(trailing_star.matches("bar"));

            let mut literal_star_candidate = SelectionMatcher::new(&["a*c".to_string()]);
            assert!(literal_star_candidate.matches("a*bc"));

            let mut shorter_pattern = SelectionMatcher::new(&["a?b".to_string()]);
            assert!(!shorter_pattern.matches("axbc"));

            let mut unterminated = SelectionMatcher::new(&["*a[b".to_string()]);
            assert!(unterminated.matches("xa[b"));
            assert!(!unterminated.matches("xaxb"));
        });
    }

    #[test]
    fn glob_matcher_handles_character_class_ranges_negation_and_edges() {
        within_deadline(|| {
            let mut empty = SelectionMatcher::new(&["*[]".to_string()]);
            assert!(!empty.matches("x"));

            let mut range = SelectionMatcher::new(&["[b-d]*".to_string()]);
            assert!(!range.matches("ax"));
            assert!(range.matches("bx"));
            assert!(range.matches("cx"));
            assert!(range.matches("dx"));
            assert!(!range.matches("ex"));
            assert!(!range.matches("[x"));

            let mut offset_class = SelectionMatcher::new(&["ab[x]*".to_string()]);
            assert!(offset_class.matches("abxy"));
            assert!(!offset_class.matches("abby"));
            assert!(!offset_class.matches("ab[y"));

            let mut late_range = SelectionMatcher::new(&["*[xyzb-d]".to_string()]);
            assert!(late_range.matches("px"));
            assert!(late_range.matches("pc"));
            assert!(!late_range.matches("pa"));

            let mut non_range_triple = SelectionMatcher::new(&["*[azm]".to_string()]);
            assert!(non_range_triple.matches("pa"));
            assert!(non_range_triple.matches("pm"));
            assert!(!non_range_triple.matches("pb"));

            let mut trailing_dash = SelectionMatcher::new(&["*[a-]".to_string()]);
            assert!(trailing_dash.matches("pa"));
            assert!(trailing_dash.matches("p-"));
            assert!(!trailing_dash.matches("pb"));
        });
    }

    #[test]
    fn glob_matcher_handles_negated_character_classes() {
        within_deadline(|| {
            let mut negated = SelectionMatcher::new(&["*[!b-d]".to_string()]);
            assert!(negated.matches("pa"));
            assert!(negated.matches("p!"));
            assert!(!negated.matches("pc"));
            let mut caret_negated = SelectionMatcher::new(&["*[^x]".to_string()]);
            assert!(!caret_negated.matches("px"));
            assert!(caret_negated.matches("p^"));
            assert!(caret_negated.matches("py"));
        });
    }

    #[test]
    fn a_literal_selection_matches_only_its_own_name() {
        within_deadline(|| {
            for (name, expected) in [
                ("plain ]name!.bin", "plain ]name!.bin"),
                ("a*b.bin", "a[*]b.bin"),
                ("a?b.bin", "a[?]b.bin"),
                ("a[x]b.bin", "a[[]x]b.bin"),
            ] {
                let selection = literal_selection(name);
                assert_eq!(selection, expected);
                assert!(matches_wildcard_segment(&selection, name), "{name}");
            }
            for (name, other) in [("a*b", "axxb"), ("a?b", "axb"), ("a[x]b", "axb")] {
                assert!(!matches_wildcard_segment(&literal_selection(name), other));
            }
        });
    }
}
