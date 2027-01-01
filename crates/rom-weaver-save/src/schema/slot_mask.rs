use std::ops::Range;

/// Slots whose `range` is stored as `plain + key[index % key.len()]` per byte (wrapping), with the
/// index counted from the slot start. An all-zero slot is an empty slot and is never transformed.
#[derive(Clone, Debug)]
pub struct SlotMask {
    pub slot_size: usize,
    pub range: Range<usize>,
    pub key: Vec<u8>,
}

impl SlotMask {
    pub(super) fn validate(&self) -> bool {
        self.slot_size > 0
            && !self.key.is_empty()
            && self.range.start < self.range.end
            && self.range.end <= self.slot_size
    }

    /// Plain bytes for every slot that is not empty.
    pub(super) fn decode(&self, stored: &[u8]) -> Vec<u8> {
        let mut plain = stored.to_vec();
        self.transform(stored, &mut plain, u8::wrapping_sub);
        plain
    }

    /// Stores `plain` in place, masking the slots that `stored` (the unedited bytes) holds as
    /// non-empty.
    pub(super) fn encode(&self, stored: &[u8], plain: &mut [u8]) {
        self.transform(stored, plain, u8::wrapping_add);
    }

    fn transform(&self, stored: &[u8], bytes: &mut [u8], step: fn(u8, u8) -> u8) {
        for (slot, chunk) in stored.chunks_exact(self.slot_size).enumerate() {
            if chunk.iter().all(|byte| *byte == 0) {
                continue;
            }
            let base = slot * self.slot_size;
            for index in self.range.clone() {
                let byte = &mut bytes[base + index];
                *byte = step(*byte, self.key[index % self.key.len()]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mask() -> SlotMask {
        SlotMask {
            slot_size: 8,
            range: 2..6,
            key: vec![1, 2, 3],
        }
    }

    #[test]
    fn decode_subtracts_the_key_inside_the_range_of_non_empty_slots_only() {
        let mut stored = vec![0u8; 8];
        stored.extend([9, 9, 1, 1, 1, 1, 9, 9]);
        // Indexes count from the slot start: key positions 2, 3, 4, 5 are 3, 1, 2, 3.
        assert_eq!(
            mask().decode(&stored),
            [0, 0, 0, 0, 0, 0, 0, 0, 9, 9, 254, 0, 255, 254, 9, 9]
        );
    }

    #[test]
    fn encode_inverts_decode_and_skips_slots_empty_in_the_stored_bytes() {
        let stored: Vec<u8> = [
            vec![0u8; 8],
            (0..8u8).map(|byte| byte.wrapping_mul(37)).collect(),
        ]
        .concat();
        let mut plain = mask().decode(&stored);
        mask().encode(&stored, &mut plain);
        assert_eq!(plain, stored);
    }
}
