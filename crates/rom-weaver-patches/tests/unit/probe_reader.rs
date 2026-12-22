use std::fs;

use super::ProbeReader;
use crate::test_support::TestDir;

fn reader_over(temp: &TestDir, bytes: &[u8]) -> ProbeReader {
    let path = temp.child("probe.bin");
    fs::write(&path, bytes).expect("fixture");
    ProbeReader::open(&path).expect("open")
}

#[test]
fn reads_report_the_file_length_and_the_requested_bytes() {
    let temp = TestDir::new();
    let mut reader = reader_over(&temp, &[10, 11, 12, 13, 14, 15, 16, 17]);
    assert_eq!(reader.len(), 8);
    assert_eq!(
        reader.read_at::<4>(2).expect("read"),
        Some([12, 13, 14, 15])
    );
    assert_eq!(reader.byte_at(7).expect("byte"), Some(17));
}

#[test]
fn reads_that_end_exactly_at_the_end_of_the_file_succeed() {
    let temp = TestDir::new();
    let mut reader = reader_over(&temp, &[10, 11, 12, 13, 14, 15, 16, 17]);
    assert_eq!(
        reader.read_at::<4>(4).expect("tail"),
        Some([14, 15, 16, 17])
    );
    assert_eq!(
        reader.read_at::<8>(0).expect("whole"),
        Some([10, 11, 12, 13, 14, 15, 16, 17])
    );
}

#[test]
fn reads_that_cross_the_end_of_the_file_are_none() {
    let temp = TestDir::new();
    let mut reader = reader_over(&temp, &[10, 11, 12, 13, 14, 15, 16, 17]);
    assert_eq!(reader.read_at::<4>(5).expect("past tail"), None);
    assert_eq!(reader.read_at::<4>(6).expect("past tail"), None);
    assert_eq!(reader.read_at::<4>(8).expect("at end"), None);
    assert_eq!(reader.read_at::<9>(0).expect("too wide"), None);
    assert_eq!(reader.byte_at(8).expect("byte"), None);
}
