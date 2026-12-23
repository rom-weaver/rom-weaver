/// Bind positional flag occurrences to their patch positions, producing an
/// index-aligned vector (`default` fills unbound positions). Shared by the
/// per-patch flag aligners.
pub(super) fn bind_per_patch<T: Clone>(
    values: Vec<T>,
    indices: Vec<usize>,
    count: usize,
    default: T,
    patch_position: &impl Fn(usize) -> usize,
) -> Vec<T> {
    let mut aligned = vec![default; count];
    if indices.len() == values.len() {
        for (occurrence, value_index) in indices.into_iter().enumerate() {
            aligned[patch_position(value_index)] = values[occurrence].clone();
        }
    }
    aligned
}

/// Bind positional comma-separable check flag occurrences to their patch
/// positions, accumulating repeated occurrences for the same `--patch` in
/// order.
pub(super) fn bind_per_patch_checks(
    values: Vec<String>,
    indices: Vec<usize>,
    count: usize,
    patch_position: &impl Fn(usize) -> usize,
) -> Vec<String> {
    let mut aligned = vec![String::new(); count];
    if indices.len() == values.len() {
        for (value, value_index) in values.into_iter().zip(indices) {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                continue;
            }
            let slot = &mut aligned[patch_position(value_index)];
            if !slot.is_empty() {
                slot.push(',');
            }
            slot.push_str(trimmed);
        }
    }
    aligned
}
