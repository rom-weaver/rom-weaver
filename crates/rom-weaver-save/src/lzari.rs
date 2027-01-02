//! Decoder for Haruhiko Okumura's LZARI, which Action Replay MAX saves use.
//!
//! The model follows `lzari.py` of the public domain
//! [mymc](https://github.com/ps2dev/mymc/blob/db5d9e1c141cbbc4ba4e374f73a0518a8d75b7ef/lzari.py).
//! Its symbol order and rounding decide the output, so they MUST stay exactly as they are.

use tracing::debug;

const HISTORY: usize = 4096;
const MIN_MATCH: usize = 3;
const MAX_MATCH: usize = 60;
const SYMBOLS: usize = 256 + MAX_MATCH - MIN_MATCH + 1;
const FIRST_MATCH_SYMBOL: usize = 256;

const CODE_BITS: u32 = 15;
const QUARTER: u64 = 1 << CODE_BITS;
const HALF: u64 = QUARTER * 2;
const THREE_QUARTERS: u64 = QUARTER * 3;
const FULL: u64 = QUARTER * 4;
const MAX_CUMULATIVE: u64 = QUARTER - 1;

/// Zero bits a decoder may read past the end, because the encoder drops the last code's tail.
const TRAILING_BITS: usize = 32;

struct Bits<'a> {
    bytes: &'a [u8],
    position: usize,
}

impl Bits<'_> {
    fn next(&mut self) -> Option<u64> {
        let total = self.bytes.len() * 8;
        if self.position >= total + TRAILING_BITS {
            return None;
        }
        let bit = self
            .bytes
            .get(self.position / 8)
            .map_or(0, |byte| byte >> (7 - self.position % 8) & 1);
        self.position += 1;
        Some(u64::from(bit))
    }
}

/// Symbols are ranked from 1 by falling frequency. `cumulative[i]` is the summed frequency of the
/// `i` rarest symbols.
struct Model {
    frequency: [u64; SYMBOLS + 1],
    cumulative: [u64; SYMBOLS + 1],
    symbol_at: [usize; SYMBOLS + 1],
}

impl Model {
    fn new() -> Self {
        let mut frequency = [1; SYMBOLS + 1];
        frequency[0] = 0;
        Self {
            frequency,
            cumulative: std::array::from_fn(|index| index as u64),
            symbol_at: std::array::from_fn(|rank| rank.saturating_sub(1)),
        }
    }

    fn count(&mut self, rank: usize) {
        if self.cumulative[SYMBOLS] >= MAX_CUMULATIVE {
            let mut sum = 0;
            for index in (1..=SYMBOLS).rev() {
                self.cumulative[SYMBOLS - index] = sum;
                self.frequency[index] = self.frequency[index].div_ceil(2);
                sum += self.frequency[index];
            }
            self.cumulative[SYMBOLS] = sum;
        }
        let frequency = self.frequency[rank];
        let mut top = rank;
        while self.frequency[top - 1] == frequency {
            top -= 1;
        }
        self.symbol_at.swap(top, rank);
        self.frequency[top] += 1;
        for cumulative in &mut self.cumulative[SYMBOLS - top + 1..] {
            *cumulative += 1;
        }
    }
}

struct Decoder<'a> {
    bits: Bits<'a>,
    low: u64,
    high: u64,
    code: u64,
}

impl Decoder<'_> {
    /// The cumulative frequency, out of `total`, that the code points at.
    fn target(&self, total: u64) -> u64 {
        ((self.code - self.low + 1) * total - 1) / (self.high - self.low)
    }

    /// Narrows the interval to `below..above` out of `total`, then doubles it back up.
    fn narrow(&mut self, below: u64, above: u64, total: u64) -> Option<()> {
        let range = self.high - self.low;
        self.high = self.low + above * range / total;
        self.low += below * range / total;
        loop {
            let shift = if self.low >= HALF {
                HALF
            } else if self.low >= QUARTER && self.high <= THREE_QUARTERS {
                QUARTER
            } else if self.high <= HALF {
                0
            } else {
                return Some(());
            };
            self.low = (self.low - shift) * 2;
            self.high = (self.high - shift) * 2;
            self.code = (self.code - shift) * 2 + self.bits.next()?;
        }
    }
}

/// Decodes LZARI data a part at a time, so a reader can give up on a damaged save before it has
/// unpacked all of it.
pub(super) struct Unpacker<'a> {
    decoder: Decoder<'a>,
    model: Model,
    positions: [u64; HISTORY + 1],
    history: [u8; HISTORY],
    write: usize,
    out: Vec<u8>,
    size: usize,
}

impl<'a> Unpacker<'a> {
    /// `size` is what `packed` unpacks to. `None` when the data ends early.
    pub(super) fn new(packed: &'a [u8], size: usize) -> Option<Self> {
        let mut decoder = Decoder {
            bits: Bits {
                bytes: packed,
                position: 0,
            },
            low: 0,
            high: FULL,
            code: 0,
        };
        for _ in 0..CODE_BITS + 2 {
            decoder.code = decoder.code * 2 + decoder.bits.next()?;
        }
        let mut history = [b' '; HISTORY];
        let write = HISTORY - MAX_MATCH;
        history[write..].fill(0);
        Some(Self {
            decoder,
            model: Model::new(),
            positions: position_table(),
            history,
            write,
            out: Vec::new(),
            size,
        })
    }

    /// The first `len` unpacked bytes, and perhaps a few more. `None` when `len` is past the size
    /// or the data ends early.
    pub(super) fn first(&mut self, len: usize) -> Option<&[u8]> {
        if len > self.size {
            return None;
        }
        while self.out.len() < len {
            self.step()?;
        }
        Some(&self.out)
    }

    /// All of the unpacked data. `None` when the data ends early or overruns.
    pub(super) fn finish(mut self) -> Option<Vec<u8>> {
        self.first(self.size)?;
        if self.out.len() != self.size {
            debug!(
                size = self.size,
                decoded = self.out.len(),
                "an LZARI match overran the data"
            );
            return None;
        }
        Some(self.out)
    }

    /// Unpacks one literal or one match.
    fn step(&mut self) -> Option<()> {
        let total = self.model.cumulative[SYMBOLS];
        let target = self.decoder.target(total);
        let index = self.model.cumulative.partition_point(|sum| *sum <= target);
        self.decoder.narrow(
            self.model.cumulative[index - 1],
            self.model.cumulative[index],
            total,
        )?;
        let rank = SYMBOLS + 1 - index;
        let symbol = self.model.symbol_at[rank];
        self.model.count(rank);
        if let Ok(literal) = u8::try_from(symbol) {
            self.push(literal);
            return Some(());
        }
        let total = self.positions[0];
        let target = self.decoder.target(total);
        let distance = self.positions.partition_point(|sum| *sum > target) - 1;
        self.decoder.narrow(
            self.positions[distance + 1],
            self.positions[distance],
            total,
        )?;
        let start = (self.write + HISTORY - distance - 1) % HISTORY;
        for offset in 0..symbol - FIRST_MATCH_SYMBOL + MIN_MATCH {
            self.push(self.history[(start + offset) % HISTORY]);
        }
        Some(())
    }

    fn push(&mut self, byte: u8) {
        self.history[self.write] = byte;
        self.write = (self.write + 1) % HISTORY;
        self.out.push(byte);
    }
}

/// Decodes `packed` to exactly `size` bytes. `None` when the data ends early or overruns.
#[cfg(test)]
pub(super) fn decode(packed: &[u8], size: usize) -> Option<Vec<u8>> {
    Unpacker::new(packed, size)?.finish()
}

/// Fixed, falling cumulative weights of the match distances: near ones are likelier.
fn position_table() -> [u64; HISTORY + 1] {
    let mut table = [0; HISTORY + 1];
    for distance in (1..=HISTORY).rev() {
        table[distance - 1] = table[distance] + 10_000 / (200 + distance as u64);
    }
    table
}
