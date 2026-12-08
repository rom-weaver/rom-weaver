use std::cmp::Ordering;

fn digits_end(bytes: &[u8], from: usize) -> usize {
    from + bytes[from..]
        .iter()
        .take_while(|byte| byte.is_ascii_digit())
        .count()
}

fn without_leading_zeros(digits: &[u8]) -> &[u8] {
    let zeros = digits.iter().take_while(|digit| **digit == b'0').count();
    &digits[zeros..]
}

/// Compare names so `Disc 2` sorts before `Disc 10`: digit runs compare as numbers (leading zeros
/// ignored) and every other byte pair compares with `byte_order`. A name that is a prefix of the
/// other sorts first.
///
/// Works on the UTF-8 bytes, so a caller folding only ASCII case matches comparing lowercased
/// characters by code point.
pub fn natural_cmp_by(
    left: &[u8],
    right: &[u8],
    byte_order: impl Fn(u8, u8) -> Ordering,
) -> Ordering {
    let (mut at_left, mut at_right) = (0, 0);
    loop {
        match (left.get(at_left), right.get(at_right)) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(a), Some(b)) if a.is_ascii_digit() && b.is_ascii_digit() => {
                let (end_left, end_right) =
                    (digits_end(left, at_left), digits_end(right, at_right));
                let a = without_leading_zeros(&left[at_left..end_left]);
                let b = without_leading_zeros(&right[at_right..end_right]);
                let order = a.len().cmp(&b.len()).then_with(|| a.cmp(b));
                if order != Ordering::Equal {
                    return order;
                }
                (at_left, at_right) = (end_left, end_right);
            }
            (Some(&a), Some(&b)) => {
                let order = byte_order(a, b);
                if order != Ordering::Equal {
                    return order;
                }
                at_left += 1;
                at_right += 1;
            }
        }
    }
}

/// `natural_cmp_by` folding ASCII case, for display names such as disc titles.
pub fn natural_cmp_ignore_case(left: &str, right: &str) -> Ordering {
    natural_cmp_by(left.as_bytes(), right.as_bytes(), |a, b| {
        a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase())
    })
}
