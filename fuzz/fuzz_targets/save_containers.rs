#![no_main]
//! Fuzzes the save container locators through the public registry API.
//! They cover Controller Pak notes, Saturn backup RAM files, and PlayStation card blocks.
//! They also cover the Tekken byte codec, Dreamcast Visual Memory Unit (VMU) images, and `.dci` files.
//!
//! `save_parse` only feeds tiny inputs to generatable schemas, so it never builds a container.
//! This target builds a structurally valid container skeleton from the fuzz input. The lookup,
//! chain, and slot code then run instead of failing size or signature checks.
use libfuzzer_sys::fuzz_target;
use rom_weaver_core::save::{
    SaveDetectionInput, SaveEdit, SaveGameDefinition, SaveGameRegistry, SaveValue,
    unwrap_save_container,
};
use std::sync::OnceLock;

const PAK_SIZE: usize = 0x8000;
const CARD_SIZE: usize = 0x20000;
const CARD_BLOCK: usize = 0x2000;
const SATURN_BLOCK: usize = 0x40;
const VMU_BLOCK: usize = 0x200;
const VMU_BLOCKS: usize = 0x100;
const VMS_BLOCKS: usize = 5;
const SATURN_BLOCKS: usize = 0x8000 / SATURN_BLOCK;

/// Game id prefixes whose containers this target shapes bytes for.
const PAK_PREFIXES: &[&str] = &[
    "holy-magic-century",
    "rayman-2",
    "micro-machines-64-turbo",
    "mystical-ninja",
    "blast-corps",
    "castlevania-europe-controller-pak",
    "castlevania-usa-controller-pak",
];
const SATURN_PREFIXES: &[&str] = &["shining-"];
const CARD_PREFIXES: &[&str] = &["tekken-2", "tekken-3"];
const DREAMCAST_PREFIXES: &[&str] = &["marvel-vs-capcom-2"];
const DREAMCAST_NAMES: &[&[u8; 12]] = &[b"MVLVSCP2_SYS", b"MVLVS.C2_SYS"];
/// Note serials, Saturn file name prefixes and card product codes the catalog games look up.
/// Games are enumerated from the registry; these pools only seed the container tables, and the
/// fuzzer can still mutate any byte.
const SERIALS: &[&[u8; 4]] = &[
    b"NETP", b"NETE", b"NETJ", b"NETF", b"NETD", b"NY2P", b"NY2E", b"NV3P", b"NV3E", b"NG5P",
    b"NG5E", b"NG5J", b"NGME", b"NGMP", b"NBCE", b"NBCJ", b"ND3E", b"ND3P", b"OTHR",
];
const SATURN_NAMES: &[&[u8]] = &[b"HOLY_ARK_", b"SFORCE31_", b"SFORCE32_", b"SFORCE33_"];

enum Kind {
    Pak,
    Saturn,
    Card,
    Dreamcast,
}

/// Reads fuzz bytes in order, then a xorshift sequence seeded from them, so short inputs still
/// shape a populated container instead of an all-zero one.
struct Stream<'a> {
    data: &'a [u8],
    at: usize,
    state: u64,
}

impl Stream<'_> {
    fn byte(&mut self) -> u8 {
        let value = match self.data.get(self.at) {
            Some(value) => *value,
            None => {
                self.state ^= self.state << 13;
                self.state ^= self.state >> 7;
                self.state ^= self.state << 17;
                (self.state >> 24) as u8
            }
        };
        self.at += 1;
        value
    }

    fn u16(&mut self) -> u16 {
        u16::from_le_bytes([self.byte(), self.byte()])
    }

    fn fill(&mut self, target: &mut [u8]) {
        for byte in target {
            *byte = self.byte();
        }
    }
}

fn kind_of(id: &str) -> Option<Kind> {
    let starts = |prefixes: &[&str]| prefixes.iter().any(|prefix| id.starts_with(prefix));
    if starts(PAK_PREFIXES) {
        Some(Kind::Pak)
    } else if starts(SATURN_PREFIXES) {
        Some(Kind::Saturn)
    } else if starts(CARD_PREFIXES) {
        Some(Kind::Card)
    } else if starts(DREAMCAST_PREFIXES) {
        Some(Kind::Dreamcast)
    } else {
        None
    }
}

fn pak_header(stream: &mut Stream, bytes: &mut [u8]) {
    stream.fill(&mut bytes[0x20..0x3c]);
    let sum = bytes[0x20..0x3c].chunks_exact(2).fold(0u16, |sum, word| {
        sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
    });
    bytes[0x3c..0x3e].copy_from_slice(&sum.to_be_bytes());
    bytes[0x3e..0x40].copy_from_slice(&0xfff2u16.wrapping_sub(sum).to_be_bytes());
}

/// Writes the note at directory `entry` with a chain of 1 to 4 pages ending in the last-page
/// mark; a data bit breaks the chain.
fn pak_note(stream: &mut Stream, bytes: &mut [u8], entry: usize, serial: &[u8; 4]) {
    let offset = 0x300 + entry * 0x20;
    bytes[offset..offset + 4].copy_from_slice(serial);
    let first = 5 + entry * 7;
    bytes[offset + 6..offset + 8].copy_from_slice(&(first as u16).to_be_bytes());
    stream.fill(&mut bytes[offset + 8..offset + 0x20]);
    let length = 1 + usize::from(stream.byte()) % 4;
    let broken = stream.byte() % 11 == 0;
    for step in 0..length {
        let page = first + step;
        let next = if step + 1 == length {
            if broken { 0 } else { 1 }
        } else {
            (page + 1) as u16
        };
        bytes[0x100 + page * 2..0x102 + page * 2].copy_from_slice(&next.to_be_bytes());
    }
}

fn pak(stream: &mut Stream) -> Vec<u8> {
    let mut bytes = vec![0u8; PAK_SIZE];
    pak_header(stream, &mut bytes);
    // Random index table so stray chains also exist.
    for page in 5..0x80usize {
        let next = stream.u16();
        bytes[0x100 + page * 2..0x102 + page * 2].copy_from_slice(&next.to_be_bytes());
    }
    // The 16 directory entries take consecutive known serials from a random start, each with its
    // own short chain, so the selected game usually finds its note; a data bit makes the last
    // entry repeat the first entry's serial to reach the ambiguous-note path.
    let rotate = usize::from(stream.byte());
    let duplicate = stream.byte() & 1 == 1;
    for entry in 0..16usize {
        if stream.byte() % 16 == 0 {
            continue;
        }
        let serial_index = if duplicate && entry == 15 { 0 } else { entry };
        pak_note(
            stream,
            &mut bytes,
            entry,
            SERIALS[(serial_index + rotate) % SERIALS.len()],
        );
    }
    stream.fill(&mut bytes[0x500..]);
    bytes
}

fn saturn(stream: &mut Stream) -> Vec<u8> {
    const SIZES: [usize; 7] = [0x400, 0x800, 0x1000, 0x2000, 0x3288, 0x3f98, 0x5f38];
    let mut logical = vec![0u8; 0x8000];
    for copy in 0..4 {
        logical[copy * 16..(copy + 1) * 16].copy_from_slice(b"BackUpRam Format");
    }
    let files = 1 + usize::from(stream.byte() & 1);
    let offset = usize::from(stream.byte());
    let mut cursor = 1 + usize::from(stream.byte()) % 4;
    for file in 0..files {
        let data =
            (SIZES[usize::from(stream.byte()) % SIZES.len()] + usize::from(stream.byte())) & 0xffff;
        // The file spans its first block and `count` more, whose numbers fill the block list.
        let count = (0..)
            .find(|count| 0x20 + 0x3c * count >= 2 + 2 * count + 2 + data)
            .expect("a block count exists");
        if cursor + count >= SATURN_BLOCKS {
            break;
        }
        let mut head = [0u8; 0x20];
        stream.fill(&mut head);
        head[0] = 0x80;
        head[4..16].fill(0);
        let name = SATURN_NAMES[(file + offset) % SATURN_NAMES.len()];
        head[4..4 + name.len()].copy_from_slice(name);
        head[4 + name.len()] = b'0' + file as u8;
        let mut body = (data as u16).to_be_bytes().to_vec();
        for step in 1..=count {
            body.extend(((cursor + step) as u16).to_be_bytes());
        }
        body.extend([0, 0]);
        let listed = body.len();
        body.resize(listed + data, 0);
        stream.fill(&mut body[listed..]);
        let base = cursor * SATURN_BLOCK;
        logical[base..base + 0x20].copy_from_slice(&head);
        let mut rest = body.as_slice();
        for position in 0..=count {
            let block = (cursor + position) * SATURN_BLOCK;
            let shift = if position == 0 {
                0x20
            } else {
                // A used mark in a continuation tag must not start a file.
                logical[block] = 0x80;
                4
            };
            let take = (SATURN_BLOCK - shift).min(rest.len());
            logical[block + shift..block + shift + take].copy_from_slice(&rest[..take]);
            rest = &rest[take..];
        }
        cursor += count + 1;
    }
    if stream.byte() & 1 == 0 {
        return logical;
    }
    // Interleaved dump: every logical byte on an odd physical byte.
    logical
        .iter()
        .enumerate()
        .flat_map(|(index, byte)| [0xa0 | (index % 16) as u8, *byte])
        .collect()
}

/// The product code a Tekken save of this game id carries.
fn tekken_product(id: &str) -> &'static [u8; 10] {
    let tekken_3 = id.starts_with("tekken-3");
    match (tekken_3, id) {
        (false, id) if id.contains("-europe") => b"SCES-00255",
        (false, id) if id.contains("-usa") => b"SLUS-00213",
        (false, _) => b"SLPS-00300",
        (true, id) if id.contains("-europe") => b"SCES-01237",
        (true, id) if id.contains("-usa") => b"SLUS-00402",
        (true, _) => b"SLPS-01300",
    }
}

fn card(stream: &mut Stream, id: &str) -> Vec<u8> {
    let block = id
        .rsplit('-')
        .next()
        .and_then(|digits| digits.parse::<usize>().ok())
        .filter(|block| (1..=15).contains(block))
        .unwrap_or(1 + usize::from(stream.byte()) % 15);
    let mut bytes = vec![0u8; CARD_SIZE];
    bytes[..2].copy_from_slice(b"MC");
    bytes[0x7f] = bytes[..0x7f].iter().fold(0, |xor, value| xor ^ value);
    let frame = block * 0x80;
    bytes[frame] = 0x51;
    bytes[frame + 4..frame + 8].copy_from_slice(&(CARD_BLOCK as u32).to_le_bytes());
    bytes[frame + 8..frame + 10].copy_from_slice(&[0xff, 0xff]);
    // A data bit uses a foreign product so the directory mismatch path runs too.
    let product = if stream.byte() % 8 == 0 {
        b"SLUS-00000"
    } else {
        tekken_product(id)
    };
    bytes[frame + 0xc..frame + 0x16].copy_from_slice(product);
    bytes[frame + 0x7f] = bytes[frame..frame + 0x7f]
        .iter()
        .fold(0, |xor, value| xor ^ value);
    let base = block * CARD_BLOCK;
    bytes[base..base + 4].copy_from_slice(&[b'S', b'C', 0x11, 1]);
    stream.fill(&mut bytes[base + 0x400..base + CARD_BLOCK]);
    // Independent model of the Tekken payload codec: a checksum byte over the plain payload, then
    // each byte stored plus five times the previous stored byte plus one.
    let mut plain = [0u8; 0x200];
    stream.fill(&mut plain);
    if stream.byte() % 8 != 0 {
        let sum = plain[1..]
            .iter()
            .fold(0u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
        plain[0] = (sum.wrapping_neg() & 0xff) as u8;
    }
    let mut stored = plain;
    for index in 1..stored.len() {
        stored[index] = plain[index]
            .wrapping_add(stored[index - 1].wrapping_mul(5))
            .wrapping_add(1);
    }
    bytes[base + 0x200..base + 0x400].copy_from_slice(&stored);
    bytes
}

/// A 2560-byte Marvel vs. Capcom 2 Visual Memory System (VMS) file.
/// It has one icon, no eyecatch, and 1832 data bytes.
/// Its game checksum is valid unless a data bit breaks it.
fn vms_file(stream: &mut Stream) -> Vec<u8> {
    let mut file = vec![0u8; VMS_BLOCKS * VMU_BLOCK];
    stream.fill(&mut file[0x80..]);
    file[..0x40].fill(0);
    file[..13].copy_from_slice(b"MVS.C2_SYSTEM");
    file[0x40..0x42].copy_from_slice(&1u16.to_le_bytes());
    file[0x42..0x48].fill(0);
    file[0x48..0x4c].copy_from_slice(&1832u32.to_le_bytes());
    if stream.byte() % 8 != 0 {
        file[0x9a4..0x9a8].fill(0);
        let (mut words, mut sum) = (0u32, 0u32);
        for pair in file[0x280..0x9a8].chunks_exact(2) {
            words = words.wrapping_add(u32::from(u16::from_le_bytes([pair[0], pair[1]])));
            sum = sum.wrapping_add(u32::from(pair[0]) + u32::from(pair[1]));
        }
        let checksum = (words & 0xffff) | ((sum & 0xffff) << 16);
        file[0x9a4..0x9a8].copy_from_slice(&checksum.to_le_bytes());
    }
    file
}

/// A VMU image holding the file in a descending block chain, or a word-swapped `.dci` export.
fn dreamcast(stream: &mut Stream) -> Vec<u8> {
    let name = DREAMCAST_NAMES[usize::from(stream.byte()) % DREAMCAST_NAMES.len()];
    let file = vms_file(stream);
    if stream.byte() & 1 == 0 {
        let mut bytes = vec![0u8; 0x20];
        bytes[0] = 0x33;
        bytes[4..16].copy_from_slice(name);
        bytes[0x18..0x1a].copy_from_slice(&(VMS_BLOCKS as u16).to_le_bytes());
        bytes.extend(
            file.chunks_exact(4)
                .flat_map(|word| word.iter().rev().copied()),
        );
        return bytes;
    }
    let mut image = vec![0u8; VMU_BLOCKS * VMU_BLOCK];
    let root = 0xff * VMU_BLOCK;
    image[root..root + 16].fill(0x55);
    for (offset, value) in [(0x46, 254u16), (0x48, 1), (0x4a, 253), (0x4c, 13)] {
        image[root + offset..root + offset + 2].copy_from_slice(&value.to_le_bytes());
    }
    let first = 100 + usize::from(stream.byte()) % 100;
    let entry = 253 * VMU_BLOCK + usize::from(stream.byte() % 16) * 0x20;
    image[entry] = 0x33;
    image[entry + 2..entry + 4].copy_from_slice(&(first as u16).to_le_bytes());
    image[entry + 4..entry + 16].copy_from_slice(name);
    image[entry + 0x18..entry + 0x1a].copy_from_slice(&(VMS_BLOCKS as u16).to_le_bytes());
    for part in 0..VMS_BLOCKS {
        let block = first - part;
        image[block * VMU_BLOCK..(block + 1) * VMU_BLOCK]
            .copy_from_slice(&file[part * VMU_BLOCK..(part + 1) * VMU_BLOCK]);
        let next = if part + 1 == VMS_BLOCKS {
            0xfffau16
        } else {
            (block - 1) as u16
        };
        let fat = 254 * VMU_BLOCK + block * 2;
        image[fat..fat + 2].copy_from_slice(&next.to_le_bytes());
    }
    image
}

fn no_op_edits(document: &rom_weaver_core::save::SaveDocument) -> Vec<SaveEdit> {
    document
        .fields
        .iter()
        .filter(|field| field.editable)
        .map(|field| SaveEdit {
            field: field.id.clone(),
            value: field.value.clone(),
        })
        .collect()
}

fn bump_edit(document: &rom_weaver_core::save::SaveDocument) -> Option<SaveEdit> {
    document
        .fields
        .iter()
        .find_map(|field| match (&field.value, field.editable) {
            (SaveValue::U32(value), true) => Some(SaveEdit {
                field: field.id.clone(),
                value: SaveValue::U32(value.wrapping_add(1)),
            }),
            _ => None,
        })
}

fn run(registry: &SaveGameRegistry, definition: &SaveGameDefinition, input: SaveDetectionInput) {
    let recognition = registry.detect(&input);
    assert_eq!(
        recognition,
        registry.detect(&input),
        "detect must be deterministic"
    );
    let len = input.bytes.len();
    // A document describes the file inside a recognized container (a Dreamcast VMU holds a 2560-byte file).
    let document_len = unwrap_save_container(&input.bytes).map_or(len, |(_, inner)| inner.len());
    // The selected game is always parsed, even when detection rejects the bytes.
    let mut identities = vec![definition.identity.clone()];
    identities.extend(
        recognition
            .candidates
            .into_iter()
            .take(4)
            .map(|candidate| candidate.identity),
    );
    for identity in identities {
        let Ok(document) = registry.parse(&input, &identity) else {
            continue;
        };
        assert_eq!(document.save_size as usize, document_len);
        assert!(
            document
                .sections
                .iter()
                .all(|section| (section.physical_offset as usize) < document_len)
        );
        assert!(
            document
                .fields
                .iter()
                .all(|field| field.offset as usize <= document_len)
        );
        let noop = no_op_edits(&document);
        if let Ok(result) = registry.apply(&input, &identity, &noop, false) {
            assert!(
                !result.preview.changed,
                "re-applying parsed values changed {}",
                identity.id
            );
            if let Some(bytes) = result.bytes {
                assert_eq!(bytes, input.bytes, "no-op edit altered {}", identity.id);
            }
        }
        if let Some(edit) = bump_edit(&document)
            && let Ok(result) = registry.apply(&input, &identity, &[edit], false)
            && let Some(bytes) = result.bytes
        {
            assert_eq!(
                bytes.len(),
                len,
                "edit changed the length for {}",
                identity.id
            );
        }
    }
}

static CATALOG: OnceLock<(SaveGameRegistry, Vec<SaveGameDefinition>)> = OnceLock::new();

fuzz_target!(|data: &[u8]| {
    if data.len() < 4 {
        return;
    }
    // Building the registry compiles every schema, so build it once per process.
    let (registry, definitions) = CATALOG.get_or_init(|| {
        let registry = SaveGameRegistry::default();
        let definitions: Vec<_> = registry
            .definitions()
            .into_iter()
            .filter(|definition| kind_of(&definition.identity.id).is_some())
            .collect();
        (registry, definitions)
    });
    assert!(
        !definitions.is_empty(),
        "no container save games are registered"
    );
    let selector = usize::from(u16::from_le_bytes([data[0], data[1]]));
    let definition = &definitions[selector % definitions.len()];
    let seed = data.iter().fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3)
    }) | 1;
    let mut stream = Stream {
        data,
        at: 2,
        state: seed,
    };
    let mut bytes = match kind_of(&definition.identity.id).expect("filtered") {
        Kind::Pak => pak(&mut stream),
        Kind::Saturn => saturn(&mut stream),
        Kind::Card => card(&mut stream, &definition.identity.id),
        Kind::Dreamcast => dreamcast(&mut stream),
    };
    // Mutate the skeleton with the remaining bytes as (offset, xor) triples.
    let rest = data.get(stream.at.min(data.len())..).unwrap_or(&[]);
    for triple in rest.chunks_exact(3).take(32) {
        let offset = usize::from(u16::from_le_bytes([triple[0], triple[1]])) % bytes.len();
        bytes[offset] ^= triple[2];
    }
    let input = SaveDetectionInput {
        bytes,
        selected_game: Some(definition.identity.id.clone()),
        rom_sha1: None,
    };
    run(registry, definition, input);
});
