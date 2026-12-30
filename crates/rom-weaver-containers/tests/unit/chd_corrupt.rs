//! Corrupt CHD input must return an error, never panic.
//!
//! In the browser, a panic is a WebAssembly trap. The whole job then gets no answer.

use std::io::{Cursor, Write};

use crate::chd_rs::cdrom::{CD_FRAME_SIZE, CD_MAX_SECTOR_DATA};
use crate::chd_rs::codecs::{
    AVHuffCodec, CdLzmaCodec, CdZlibCodec, CdZstdCodec, CodecImplementation, HuffmanCodec,
    RawFlacCodec,
};
use crate::chd_rs::header::{CodecType, Header, HeaderV5, Version};
use crate::chd_rs::map::{CompressionTypeV5, Map, RawMapEntryV5};
use crate::chd_rs::write::{ChdWriteOptions, ChdWriter};
use crate::chd_rs::{Chd, Error, Result};

type MemoryChd = Chd<Cursor<Vec<u8>>>;

fn open(bytes: Vec<u8>) -> Result<MemoryChd> {
    Chd::open(Cursor::new(bytes), None)
}

fn read_hunk(chd: &mut MemoryChd, hunk_num: u32) -> Result<Vec<u8>> {
    let mut hunk = chd.get_hunksized_buffer();
    chd.hunk(hunk_num)?
        .read_hunk_in(&mut Vec::new(), &mut hunk)?;
    Ok(hunk)
}

/// Pack `(value, bit count)` pairs, most significant bit first, padded to a byte.
fn pack_bits(values: impl IntoIterator<Item = (u32, u32)>) -> Vec<u8> {
    let bits: Vec<u8> = values
        .into_iter()
        .flat_map(|(value, count)| (0..count).rev().map(move |bit| (value >> bit & 1) as u8))
        .collect();
    bits.chunks(8)
        .map(|byte| {
            byte.iter()
                .enumerate()
                .fold(0, |packed, (index, bit)| packed | bit << (7 - index))
        })
        .collect()
}

/// A run-length (RLE) Huffman tree for 16-bit codes.
/// Only codes 0 and 1 are used, one bit each.
fn two_code_tree(num_codes: u32) -> Vec<u8> {
    let mut values = vec![1, 1, 1, 1];
    let mut unused = num_codes - 2;
    while unused > 0 {
        let run = unused.min(34);
        values.extend([1, 0, run - 3]);
        unused -= run;
    }
    pack_bits(values.into_iter().map(|value| (value, 5)))
}

fn v5_header(codec: CodecType, hunk_bytes: u32, unit_bytes: u32, hunk_count: u32) -> HeaderV5 {
    let logical_bytes = u64::from(hunk_bytes) * u64::from(hunk_count);
    HeaderV5 {
        version: Version::ChdV5,
        length: 124,
        compression: [codec as u32, 0, 0, 0],
        logical_bytes,
        map_offset: 124,
        meta_offset: 0,
        hunk_bytes,
        unit_bytes,
        sha1: [0; 20],
        parent_sha1: [0; 20],
        raw_sha1: [0; 20],
        unit_count: logical_bytes.div_ceil(u64::from(unit_bytes)),
        hunk_count,
        map_entry_bytes: 12,
    }
}

/// A V5 CHD with the given map entries and no hunk data.
fn chd_with_map(header: &HeaderV5, entries: Vec<RawMapEntryV5>) -> Vec<u8> {
    let map = Map::new_compressed_v5(entries)
        .to_bytes(&Header::V5Header(header.clone()))
        .unwrap();
    [&header.to_bytes()[..], &map].concat()
}

/// A V5 CHD whose compressed map holds `map_data`, starting with its Huffman tree.
fn chd_with_map_data(map_data: &[u8]) -> Vec<u8> {
    let mut chd = v5_header(CodecType::ZLibV5, 4096, 512, 1)
        .to_bytes()
        .to_vec();
    chd.extend((map_data.len() as u32).to_be_bytes());
    chd.extend([0; 12]);
    chd.extend(map_data);
    chd
}

#[test]
fn cd_hunks_shorter_than_their_header_lengths_are_errors() {
    fn check<Codec: CodecImplementation>(name: &str, frames: u32) {
        let hunk_bytes = frames * CD_FRAME_SIZE;
        let hunk: Vec<u8> = (0..hunk_bytes).map(|byte| (byte / 64) as u8).collect();
        let mut codec = Codec::new(hunk_bytes).unwrap();
        let mut compressed = vec![0; hunk.len()];
        let len = codec.compress(&hunk, &mut compressed).unwrap();
        compressed.truncate(len);

        let mut output = vec![0; hunk.len()];
        codec.decompress(&compressed, &mut output).unwrap();
        assert!(output == hunk, "{name}: a valid hunk still decodes");

        // The sector data length follows the ECC flags. It takes 3 bytes for hunks of 64 KiB and up.
        let ecc_bytes = frames.div_ceil(8) as usize;
        let len_bytes = if hunk_bytes < 65536 { 2 } else { 3 };
        for len in 0..=ecc_bytes + len_bytes {
            assert!(
                matches!(
                    codec.decompress(&compressed[..len], &mut output),
                    Err(Error::DecompressionError)
                ),
                "{name}: hunk truncated to {len} bytes"
            );
        }
        compressed[ecc_bytes..ecc_bytes + len_bytes].fill(0xff);
        assert!(
            matches!(
                codec.decompress(&compressed, &mut output),
                Err(Error::DecompressionError)
            ),
            "{name}: sector data past the end of the hunk"
        );
    }

    for frames in [8, 27] {
        check::<CdLzmaCodec>("cdlz", frames);
        check::<CdZlibCodec>("cdzl", frames);
        check::<CdZstdCodec>("cdzs", frames);
    }
}

#[test]
fn cd_sector_length_takes_three_bytes_from_64_kib() {
    const SECTOR: usize = CD_MAX_SECTOR_DATA as usize;
    const FRAMES: usize = 26;

    fn deflate(data: &[u8]) -> Vec<u8> {
        let mut encoder =
            flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::none());
        encoder.write_all(data).unwrap();
        encoder.finish().unwrap()
    }

    let sectors: Vec<u8> = (0..FRAMES * SECTOR).map(|byte| (byte / 64) as u8).collect();
    let subcode: Vec<u8> = (0..FRAMES * (CD_FRAME_SIZE as usize - SECTOR))
        .map(|byte| byte as u8)
        .collect();
    let sector_data = deflate(&sectors);
    let subcode_data = deflate(&subcode);
    let mut frames = Vec::new();
    for (sector, subcode) in sectors
        .chunks(SECTOR)
        .zip(subcode.chunks(CD_FRAME_SIZE as usize - SECTOR))
    {
        frames.extend([sector, subcode].concat());
    }

    // 26 whole frames fit in either size. Only the width of the length differs.
    for (hunk_bytes, len_bytes) in [(65535, 2), (65536, 3)] {
        let length = (sector_data.len() as u32).to_be_bytes();
        let hunk = [
            &[0; 4], // no regenerated ECC
            &length[4 - len_bytes..],
            &sector_data,
            &subcode_data,
        ]
        .concat();
        let mut output = vec![0; hunk_bytes];
        let result = CdZlibCodec::new(FRAMES as u32 * CD_FRAME_SIZE)
            .unwrap()
            .decompress(&hunk, &mut output)
            .unwrap_or_else(|error| panic!("{hunk_bytes}: {error:?}"));
        assert_eq!(result.total_out(), frames.len(), "{hunk_bytes}");
        assert!(output[..frames.len()] == frames, "{hunk_bytes}");
    }
}

#[test]
fn cd_chd_with_a_corrupt_sector_length_is_an_error() {
    let hunk_bytes = 8 * CD_FRAME_SIZE;
    let data: Vec<u8> = (0..2 * hunk_bytes).map(|byte| (byte / 64) as u8).collect();
    let options = ChdWriteOptions::cd().compression(&[CodecType::LzmaCdV5]);
    let mut writer = ChdWriter::new(Cursor::new(Vec::new()), options).unwrap();
    writer.write_all(&data).unwrap();
    let mut chd = writer.finish().unwrap().into_inner();
    assert!(read_hunk(&mut open(chd.clone()).unwrap(), 0).unwrap() == data[..hunk_bytes as usize]);

    let map_offset = u64::from_be_bytes(chd[40..48].try_into().unwrap()) as usize;
    let mut first_hunk = [0; 8];
    first_hunk[2..].copy_from_slice(&chd[map_offset + 4..map_offset + 10]);
    let first_hunk = u64::from_be_bytes(first_hunk) as usize;
    chd[first_hunk + 1..first_hunk + 3].fill(0xff);
    let mut chd = open(chd).unwrap();
    assert!(matches!(
        read_hunk(&mut chd, 0),
        Err(Error::DecompressionError)
    ));
    // The other hunk is not affected.
    assert!(read_hunk(&mut chd, 1).unwrap() == data[hunk_bytes as usize..]);
}

#[test]
fn flac_hunks_that_are_empty_or_mono_are_errors() {
    use flacenc::component::BitRepr;
    use flacenc::error::Verify;

    let mut codec = RawFlacCodec::new(1024).unwrap();
    let mut output = [0; 1024];
    assert!(matches!(
        codec.decompress(&[], &mut output),
        Err(Error::DecompressionError)
    ));

    let samples: Vec<i32> = (0..256).collect();
    let source = flacenc::source::MemSource::from_samples(&samples, 1, 16, 44100);
    let mut config = flacenc::config::Encoder::default();
    config.block_size = samples.len();
    let config = config.into_verified().unwrap();
    let stream = flacenc::encode_with_fixed_block_size(&config, source, samples.len()).unwrap();
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.frame(0).unwrap().write(&mut sink).unwrap();
    let mono = [b"B", sink.as_slice()].concat();
    assert!(matches!(
        codec.decompress(&mono, &mut output),
        Err(Error::DecompressionError)
    ));
}

#[test]
fn invalid_huffman_trees_are_errors() {
    // A run of 18 code lengths in the 16-code tree of a hunk map.
    let run_past_the_codes = pack_bits([(1, 4), (2, 4), (15, 4)]);
    // 16 codes of one bit each, when only two such codes exist.
    let too_many_codes = vec![0x11; 16];
    for (name, tree) in [
        ("run past the codes", run_past_the_codes),
        ("too many codes", too_many_codes),
    ] {
        assert!(
            matches!(
                open(chd_with_map_data(&tree)),
                Err(Error::DecompressionError)
            ),
            "{name}"
        );
    }

    // The same excess of one-bit codes in the small tree that encodes a hunk's tree.
    let small_tree = pack_bits([(1, 3), (0, 3)].into_iter().chain([(1, 3); 23]));
    assert!(matches!(
        HuffmanCodec::new(64)
            .unwrap()
            .decompress(&small_tree, &mut [0; 64]),
        Err(Error::DecompressionError)
    ));
}

/// The parts of a compressed A/V hunk. `data` is the metadata, the audio and then the video.
#[derive(Default)]
struct AvHunk<'a> {
    meta_size: u8,
    samples: u16,
    dimensions: (u16, u16),
    tree_size: u16,
    channel_sizes: &'a [u16],
    data: &'a [u8],
}

impl AvHunk<'_> {
    fn bytes(&self) -> Vec<u8> {
        let mut hunk = vec![self.meta_size, self.channel_sizes.len() as u8];
        let (width, height) = self.dimensions;
        for value in [self.samples, width, height, self.tree_size] {
            hunk.extend(value.to_be_bytes());
        }
        for size in self.channel_sizes {
            hunk.extend(size.to_be_bytes());
        }
        hunk.extend(self.data);
        hunk
    }
}

#[test]
fn av_hunks_with_sizes_past_their_data_are_errors() {
    const FLAC: u16 = 0xffff;
    let audio_tree = [two_code_tree(256), two_code_tree(256)].concat();
    let audio_tree_len = audio_tree.len() as u16;
    let video_tree = two_code_tree(256 + 16);
    let video = [&[0x80][..], &video_tree, &video_tree, &video_tree].concat();

    let cases = [
        ("no header", vec![0; 9], 64),
        (
            "too many channels",
            AvHunk {
                channel_sizes: &[0; 17],
                data: &[0],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "output below the header",
            AvHunk {
                data: &[0],
                ..Default::default()
            }
            .bytes(),
            8,
        ),
        (
            "metadata past the output",
            AvHunk {
                meta_size: 200,
                data: &[0; 201],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "audio past the output",
            AvHunk {
                samples: 1000,
                channel_sizes: &[1],
                data: &[0; 2],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "FLAC audio past the input",
            AvHunk {
                meta_size: 10,
                samples: 1,
                tree_size: FLAC,
                channel_sizes: &[20],
                data: &[0; 21],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "raw audio past the input",
            AvHunk {
                meta_size: 10,
                samples: 1,
                channel_sizes: &[20],
                data: &[0; 21],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "audio tree past the input",
            AvHunk {
                meta_size: 10,
                samples: 1,
                tree_size: 20,
                channel_sizes: &[0],
                data: &[0; 21],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "Huffman audio past the input",
            AvHunk {
                meta_size: 4,
                samples: 1,
                tree_size: audio_tree_len,
                channel_sizes: &[4],
                data: &[&[0; 4], &audio_tree[..], &[0; 1]].concat(),
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "Huffman audio past its own size",
            AvHunk {
                samples: 8,
                dimensions: (2, 1),
                tree_size: audio_tree_len,
                channel_sizes: &[0, 0],
                data: &[&audio_tree[..], &[0; 2]].concat(),
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "no video",
            AvHunk {
                meta_size: 1,
                dimensions: (2, 1),
                data: &[0],
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "video past the output",
            AvHunk {
                dimensions: (1, 100),
                data: &video,
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "tall video past the output",
            AvHunk {
                dimensions: (1, 30),
                data: &video,
                ..Default::default()
            }
            .bytes(),
            64,
        ),
        (
            "wide video past the output",
            AvHunk {
                dimensions: (40000, 1),
                data: &video,
                ..Default::default()
            }
            .bytes(),
            64,
        ),
    ];
    let mut codec = AVHuffCodec::new(64).unwrap();
    for (name, input, output_len) in cases {
        assert!(
            matches!(
                codec.decompress(&input, &mut vec![0; output_len]),
                Err(Error::DecompressionError)
            ),
            "{name}"
        );
    }
}

#[test]
fn av_hunk_with_huffman_audio_and_video_is_read_to_its_end() {
    // Every tree has the codes 0 and 1, so each one takes the bit of the same value.
    let audio_tree = [two_code_tree(256), two_code_tree(256)].concat();
    let video_tree = two_code_tree(256 + 16);
    // Each sample is a high and a low delta bit, for 8 samples in 2 bytes.
    let left = [0b00_01_00_10, 0b01_11_00_00];
    let right = [0b10_10_00_00, 0b00_00_00_01];
    // Y, Cb, Y and Cr deltas for each pair of pixels, for 2 rows in 2 bytes.
    let video = [0b1011_0010, 0b0101_1000];
    let hunk = AvHunk {
        meta_size: 3,
        samples: 8,
        dimensions: (4, 2),
        tree_size: audio_tree.len() as u16,
        channel_sizes: &[2, 2],
        data: &[
            b"tag",
            &audio_tree[..],
            &left,
            &right,
            &[0x80],
            &video_tree,
            &video_tree,
            &video_tree,
            &video,
        ]
        .concat(),
    }
    .bytes();

    let mut expected = b"chav\x03\x02\x00\x08\x00\x04\x00\x02tag".to_vec();
    let audio: [[u16; 8]; 2] = [
        [0x000, 0x001, 0x001, 0x101, 0x102, 0x203, 0x203, 0x203],
        [0x100, 0x200, 0x200, 0x200, 0x200, 0x200, 0x200, 0x201],
    ];
    expected.extend(audio.as_flattened().iter().flat_map(|v| v.to_be_bytes()));
    // The values carry over between rows.
    expected.extend([1, 0, 2, 1, 2, 0, 3, 1]);
    expected.extend([3, 1, 3, 2, 4, 1, 4, 2]);

    let mut output = vec![0xaa; expected.len()];
    let result = AVHuffCodec::new(expected.len() as u32)
        .unwrap()
        .decompress(&hunk, &mut output)
        .unwrap();
    assert_eq!(output, expected);
    assert_eq!(result.total_in(), hunk.len());
    assert_eq!(result.total_out(), expected.len());
}

#[test]
fn av_video_that_is_not_lossless_is_unsupported() {
    let video_tree = two_code_tree(256 + 16);
    for (format, supported) in [(0x80, true), (0xff, true), (0x00, false), (0x7f, false)] {
        let hunk = AvHunk {
            dimensions: (2, 1),
            data: &[&[format][..], &video_tree, &video_tree, &video_tree, &[0]].concat(),
            ..Default::default()
        }
        .bytes();
        let result = AVHuffCodec::new(16)
            .unwrap()
            .decompress(&hunk, &mut [0; 16]);
        if supported {
            assert!(result.is_ok(), "{format:#x}");
        } else {
            assert!(
                matches!(result, Err(Error::UnsupportedFormat)),
                "{format:#x}"
            );
        }
    }
}

#[test]
fn av_audio_deltas_wrap() {
    // Raw audio stores the difference between samples: 0xffff, then two more.
    let input = AvHunk {
        samples: 2,
        channel_sizes: &[4],
        data: &[0xff, 0xff, 0x00, 0x02, 0x00],
        ..Default::default()
    }
    .bytes();
    let mut output = [0; 16];
    AVHuffCodec::new(16)
        .unwrap()
        .decompress(&input, &mut output)
        .unwrap();
    assert_eq!(output[12..], [0xff, 0xff, 0x00, 0x01]);
}

#[test]
fn self_references_that_loop_are_errors() {
    let reference =
        |target| RawMapEntryV5::new(CompressionTypeV5::CompressionSelf as u8, 0, target, 0);
    let header = v5_header(CodecType::ZLibV5, 4096, 512, 4);
    // Hunk 0 copies itself. Hunks 1 and 2 copy each other. Hunk 3 leads into that loop.
    let chd = chd_with_map(&header, [0, 2, 1, 1].map(reference).to_vec());
    let mut chd = open(chd).unwrap();
    for hunk_num in 0..4 {
        assert!(
            matches!(read_hunk(&mut chd, hunk_num), Err(Error::InvalidData)),
            "hunk {hunk_num}"
        );
    }

    let mut chd = open(chd_with_map(&header, [9; 4].map(reference).to_vec())).unwrap();
    assert!(matches!(read_hunk(&mut chd, 0), Err(Error::HunkOutOfRange)));
}

#[test]
fn parent_references_need_whole_units_in_a_hunk() {
    let options = ChdWriteOptions::new(4096, 512).compression(&[CodecType::ZLibV5]);
    let mut writer = ChdWriter::new(Cursor::new(Vec::new()), options).unwrap();
    writer.write_all(&[7; 3 * 4096]).unwrap();
    let parent = writer.finish().unwrap().into_inner();
    let parent_sha1 = open(parent.clone()).unwrap().header().sha1().unwrap();

    // 512 is a valid size of a unit. A hunk holds 2.7 units of 1500 bytes, and no unit of 8192.
    for unit_bytes in [512, 1500, 8192] {
        let header = HeaderV5 {
            parent_sha1,
            ..v5_header(CodecType::ZLibV5, 4096, unit_bytes, 1)
        };
        let entry = RawMapEntryV5::new(CompressionTypeV5::CompressionParent as u8, 0, 1, 0);
        let mut chd = Chd::open(
            Cursor::new(chd_with_map(&header, vec![entry])),
            Some(Box::new(open(parent.clone()).unwrap())),
        )
        .unwrap();
        let hunk = read_hunk(&mut chd, 0);
        if unit_bytes == 512 {
            assert!(hunk.unwrap() == [7; 4096]);
        } else {
            assert!(matches!(hunk, Err(Error::InvalidData)), "{unit_bytes}");
        }
    }
}

#[test]
fn legacy_headers_with_empty_hunks_or_units_are_errors() {
    fn legacy(version: u32, hunk_bytes: u32, metadata: &[u8]) -> Vec<u8> {
        let length: u32 = if version == 3 { 120 } else { 108 };
        let meta_offset = if metadata.is_empty() { 0 } else { 124 };
        let mut chd = b"MComprHD".to_vec();
        for value in [length, version, 0, 1, 1] {
            // header length, version, flags, zlib, total hunks
            chd.extend(value.to_be_bytes());
        }
        chd.extend(4096_u64.to_be_bytes()); // logical bytes
        chd.extend(u64::to_be_bytes(meta_offset));
        if version == 3 {
            chd.extend([0; 32]); // MD5 and parent MD5
        }
        chd.extend(hunk_bytes.to_be_bytes());
        chd.resize(124, 0);
        if !metadata.is_empty() {
            chd.extend(b"GDDD");
            chd.extend((metadata.len() as u32).to_be_bytes()); // no flags, 24-bit length
            chd.extend(0_u64.to_be_bytes()); // no next entry
            chd.extend(metadata);
        }
        chd
    }

    for version in [3, 4] {
        for (name, chd) in [
            ("hunk size", legacy(version, 0, &[])),
            (
                "sector size",
                legacy(version, 4096, b"CYLS:1,HEADS:1,SECS:8,BPS:0\0"),
            ),
        ] {
            assert!(
                matches!(open(chd), Err(Error::InvalidData)),
                "V{version} with a {name} of 0"
            );
        }
    }
}

#[test]
fn v1_geometry_past_64_bits_is_an_error() {
    let mut chd = b"MComprHD".to_vec();
    // header length, version, flags, zlib, hunk size in sectors, total hunks
    for value in [76_u32, 1, 0, 1, 8, 1] {
        chd.extend(value.to_be_bytes());
    }
    chd.extend([0xff; 12]); // cylinders, heads, sectors
    chd.resize(124, 0);
    assert!(matches!(open(chd), Err(Error::InvalidData)));
}
