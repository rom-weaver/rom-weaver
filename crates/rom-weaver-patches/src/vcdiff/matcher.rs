//! Finds the parts of a VCDIFF target window that the source or the window's earlier bytes hold.
//!
//! This is the search of oxidelta 0.1.4 (`hash/matching.rs`, Apache-2.0), which follows xdelta3.
//! Two matches can share a few bytes where they meet, when the data around both happens to agree.
//! oxidelta then drops the shorter match whole, and the patch stores its bytes again. Here the
//! shared bytes go to one match, and the other keeps the rest.

use oxidelta::hash::{
    config::{DEFAULT_SPREVSZ, MIN_MATCH, MIN_RUN, MatcherConfig},
    rolling::{self, LargeHash, MatchFn, RunLengthFn},
    table::{LargeTable, SmallTable},
};

use super::*;

/// xdelta3 sizes the source table for at least this many source bytes.
const MIN_INDEXED_BYTES: usize = 1 << 14;
/// Loading the next table slots early pays off from this target size.
const PREFETCH_MIN_TARGET: usize = 1 << 18;

/// Where the bytes of a match come from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Origin {
    /// An offset in the source window.
    Source(u64),
    /// An offset in the target window.
    Target(u64),
    /// One byte value, repeated.
    Run,
}

impl Origin {
    fn skip(self, bytes: usize) -> Self {
        match self {
            Self::Source(offset) => Self::Source(offset + bytes as u64),
            Self::Target(offset) => Self::Target(offset + bytes as u64),
            Self::Run => Self::Run,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Match {
    start: usize,
    len: usize,
    origin: Origin,
}

impl Match {
    const fn end(&self) -> usize {
        self.start + self.len
    }
}

/// The search position with the rolling state for it.
struct Cursor {
    position: usize,
    /// A match MUST be at least this long. It starts at the length of a match just found and then
    /// drops by one per byte, so that only a better match replaces that one.
    min_match: usize,
    keeps_min_match: bool,
    small_hash: u32,
    large_hash: u64,
    run_len: usize,
    run_byte: u8,
}

struct Matcher<'a> {
    config: MatcherConfig,
    source: &'a [u8],
    target: &'a [u8],
    large_hash: LargeHash,
    large_table: LargeTable,
    small_table: SmallTable,
    forward_match: MatchFn,
    backward_match: MatchFn,
    run_length: RunLengthFn,
    cursor: Cursor,
    matches: Vec<Match>,
}

/// Describes `target` as copies, runs and new bytes, which cover it in order.
pub(super) fn find_matches(
    config: MatcherConfig,
    source: &[u8],
    target: &[u8],
) -> Vec<Instruction> {
    let matches = Matcher::new(config, source, target).search();
    let found_count = matches.len();
    let resolved = resolve_overlaps(matches);
    trace!(
        source_len = source.len(),
        target_len = target.len(),
        found_count,
        resolved_count = resolved.len(),
        "vcdiff window matched"
    );
    to_instructions(&resolved, source.len() as u64, target.len())
}

impl<'a> Matcher<'a> {
    fn new(config: MatcherConfig, source: &'a [u8], target: &'a [u8]) -> Self {
        let indexed_bytes = source
            .len()
            .checked_next_power_of_two()
            .unwrap_or(source.len())
            .max(MIN_INDEXED_BYTES);
        let small_slots = target.len().max(64);
        let chain_slots = if config.small_chain > 1 || config.small_lchain > 1 {
            small_slots.next_power_of_two().min(DEFAULT_SPREVSZ)
        } else {
            0
        };
        let mut matcher = Self {
            config,
            source,
            target,
            large_hash: LargeHash::new(config.large_look),
            large_table: LargeTable::new(indexed_bytes / config.large_step),
            small_table: SmallTable::new(small_slots, chain_slots),
            forward_match: rolling::forward_match_fn(),
            backward_match: rolling::backward_match_fn(),
            run_length: rolling::run_length_fn(),
            cursor: Cursor {
                position: 0,
                min_match: MIN_MATCH,
                keeps_min_match: false,
                small_hash: 0,
                large_hash: 0,
                run_len: 0,
                run_byte: 0,
            },
            matches: Vec::with_capacity((target.len() / 32).max(16)),
        };
        matcher.index_source();
        matcher
    }

    /// Later inserts win, so going backwards keeps the first of two places with the same bytes.
    fn index_source(&mut self) {
        let Some(last) = self.source.len().checked_sub(self.config.large_look) else {
            return;
        };
        for position in (0..=last).rev().step_by(self.config.large_step) {
            let hash = self.large_hash.checksum(&self.source[position..]);
            self.large_table.insert(hash, position as u64);
        }
    }

    fn search(mut self) -> Vec<Match> {
        self.move_to(0);
        self.match_start();
        while self.has_bytes(self.config.small_look) {
            self.prefetch();
            if !(self.try_run() || self.try_source() || self.try_target()) {
                self.step();
            }
        }
        self.matches
    }

    fn has_bytes(&self, count: usize) -> bool {
        self.cursor.position + count <= self.target.len()
    }

    /// The source index can miss its first bytes, so they are compared directly.
    fn match_start(&mut self) {
        let limit = self.source.len().min(self.target.len());
        let len = (self.forward_match)(self.source, self.target, limit);
        if len >= MIN_MATCH {
            self.matches.push(Match {
                start: 0,
                len,
                origin: Origin::Source(0),
            });
            self.move_to(len);
        }
    }

    #[inline]
    fn prefetch(&self) {
        if self.target.len() < PREFETCH_MIN_TARGET {
            return;
        }
        self.small_table
            .prefetch_bucket(u64::from(self.cursor.small_hash));
        self.large_table.prefetch_bucket(self.cursor.large_hash);
    }

    /// Continues at `position`, which no rolling state leads to.
    fn move_to(&mut self, position: usize) {
        self.cursor.position = position;
        self.cursor.min_match = MIN_MATCH;
        let rest = &self.target[position..];
        if rest.len() >= self.config.small_look {
            self.cursor.small_hash = rolling::small_cksum(rest);
            (self.cursor.run_len, self.cursor.run_byte) =
                rolling::comprun(rest, self.config.small_look);
        }
        if rest.len() >= self.config.large_look {
            self.cursor.large_hash = self.large_hash.checksum(rest);
        }
    }

    /// Continues one byte further.
    #[inline]
    fn step(&mut self) {
        let cursor = &mut self.cursor;
        if !cursor.keeps_min_match && cursor.min_match > MIN_MATCH {
            cursor.min_match -= 1;
        }
        cursor.keeps_min_match = false;
        let previous = &self.target[cursor.position..];
        cursor.position += 1;
        if previous.len() <= self.config.small_look {
            return;
        }
        cursor.small_hash = rolling::small_cksum(&previous[1..]);
        let next_byte = previous[self.config.small_look];
        if next_byte == cursor.run_byte {
            cursor.run_len += 1;
        } else {
            cursor.run_byte = next_byte;
            cursor.run_len = 1;
        }
        if previous.len() > self.config.large_look {
            cursor.large_hash = self.large_hash.update(cursor.large_hash, previous);
        }
    }

    /// Continues after `found`, or at the next byte when a short match may still be beaten there.
    /// `reach` is the length from the search position. Returns whether the position moved.
    fn accept(&mut self, found: Match, reach: usize) -> bool {
        self.matches.push(found);
        let end = self.cursor.position + reach;
        if reach < self.config.max_lazy && end + 2 <= self.target.len() {
            self.cursor.min_match = reach;
            self.cursor.keeps_min_match = true;
            return false;
        }
        self.cursor.keeps_min_match = false;
        self.move_to(end);
        true
    }

    #[inline]
    fn try_run(&mut self) -> bool {
        let Cursor {
            position,
            min_match,
            run_len,
            run_byte,
            ..
        } = self.cursor;
        if run_len != self.config.small_look {
            return false;
        }
        let rest = &self.target[position + run_len..];
        let len = run_len + (self.run_length)(rest, run_byte, rest.len());
        let found = Match {
            start: position,
            len,
            origin: Origin::Run,
        };
        len >= min_match.max(MIN_RUN) && self.accept(found, len)
    }

    #[inline]
    fn try_source(&mut self) -> bool {
        if !self.has_bytes(self.config.large_look) {
            return false;
        }
        let Some(source_position) = self.large_table.lookup(self.cursor.large_hash) else {
            return false;
        };
        let source_position = source_position as usize;
        let position = self.cursor.position;
        let (source, target) = (self.source, self.target);
        let after = (target.len() - position).min(source.len() - source_position);
        let forward = (self.forward_match)(&source[source_position..], &target[position..], after);
        if forward < self.cursor.min_match {
            return false;
        }
        let before = position.min(source_position);
        let backward = (self.backward_match)(
            &source[source_position - before..source_position],
            &target[position - before..position],
            before,
        );
        let start = position - backward;
        if backward > 0 {
            while self.matches.last().is_some_and(|last| last.start >= start) {
                self.matches.pop();
            }
        }
        let found = Match {
            start,
            len: backward + forward,
            origin: Origin::Source((source_position - backward) as u64),
        };
        self.accept(found, forward)
    }

    #[inline]
    fn try_target(&mut self) -> bool {
        let found = self.find_in_target();
        self.small_table.insert(
            u64::from(self.cursor.small_hash),
            self.cursor.position as u64,
        );
        found.is_some_and(|found| {
            found.len >= self.cursor.min_match && self.accept(found, found.len)
        })
    }

    fn find_in_target(&self) -> Option<Match> {
        let position = self.cursor.position;
        let rest = &self.target[position..];
        let mut candidate = self
            .small_table
            .lookup(u64::from(self.cursor.small_hash))
            .filter(|candidate| *candidate < position as u64);
        let mut tries = if self.cursor.min_match > MIN_MATCH {
            self.config.small_lchain
        } else {
            self.config.small_chain
        };
        let (mut best_len, mut best_start) = (0, 0);
        while let Some(start) = candidate {
            let len = (self.forward_match)(&self.target[start as usize..], rest, rest.len());
            if len > best_len {
                (best_len, best_start) = (len, start);
                if len >= self.config.long_enough || len == rest.len() {
                    break;
                }
            }
            tries -= 1;
            if tries == 0 {
                break;
            }
            candidate = self.small_table.chain_prev(start, position as u64);
        }
        // A far address takes as many bytes as a short match saves.
        let distance = position as u64 - best_start;
        let pays_off = match best_len {
            4 => distance < 1 << 14,
            5 => distance < 1 << 21,
            len => len > 5,
        };
        pays_off.then_some(Match {
            start: position,
            len: best_len,
            origin: Origin::Target(best_start),
        })
    }
}

/// Gives the bytes that two matches share to the longer one. The shorter one keeps its other bytes
/// when they are enough for a match.
fn resolve_overlaps(matches: Vec<Match>) -> Vec<Match> {
    let mut resolved: Vec<Match> = Vec::with_capacity(matches.len());
    for mut found in matches {
        while let Some(last) = resolved.last_mut() {
            let shared = last.end().saturating_sub(found.start);
            if shared == 0 {
                break;
            }
            if found.len <= last.len {
                let shared = shared.min(found.len);
                found.start += shared;
                found.len -= shared;
                found.origin = found.origin.skip(shared);
                break;
            }
            last.len = found.start.saturating_sub(last.start);
            if last.len >= MIN_MATCH {
                break;
            }
            resolved.pop();
        }
        if found.len >= MIN_MATCH {
            resolved.push(found);
        }
    }
    resolved
}

fn to_instructions(matches: &[Match], source_len: u64, target_len: usize) -> Vec<Instruction> {
    let mut instructions = Vec::with_capacity(matches.len() * 2 + 1);
    let mut covered = 0;
    let add = |from: usize, to: usize| {
        (to > from).then(|| Instruction::Add {
            len: (to - from) as u32,
        })
    };
    for found in matches {
        instructions.extend(add(covered, found.start));
        let len = found.len as u32;
        let copy = |addr| Instruction::Copy { len, addr, mode: 0 };
        instructions.push(match found.origin {
            Origin::Run => Instruction::Run { len },
            Origin::Source(offset) => copy(offset),
            Origin::Target(offset) => copy(source_len + offset),
        });
        covered = found.end();
    }
    instructions.extend(add(covered, target_len));
    instructions
}

#[cfg(test)]
#[path = "../../tests/unit/vcdiff_matcher.rs"]
mod tests;
