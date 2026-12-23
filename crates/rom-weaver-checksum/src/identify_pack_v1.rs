//! Reader for RWFP1 artifact packs.

use rom_weaver_core::Result;
use serde::Deserialize;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};

use crate::identify_catalog::IdentifySource;
use crate::identify_pack::{invalid_pack, read_members_with_magic, required_member};
use crate::identify_pack_types::{
    PackComponent, PackComponentRole, PackGame, PackProvenance, UpstreamSource,
};

pub(crate) const PACK_V1_MAGIC: &[u8] = b"RWFP1\0\0\0";
const MAX_COUNT: usize = 4_000_000;
const MAX_STRING: usize = 4096;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: String,
    platform: String,
    source: IdentifySource,
    canonicalization_profile: String,
    canonicalization_version: u32,
    #[serde(default)]
    provenance: Vec<PackProvenance>,
    #[serde(default)]
    generation_date: Option<String>,
}

#[derive(Debug)]
enum Scope {
    FullFile,
    TrackFile,
    Other(String),
}
impl Scope {
    fn as_str(&self) -> &str {
        match self {
            Self::FullFile => "full_file",
            Self::TrackFile => "track_file",
            Self::Other(value) => value,
        }
    }
}
// Scopes compare by name, as the scope strings did: a pack may spell `full_file` as an
// `Other` string, and that must still match the coded scope.
impl PartialEq for Scope {
    fn eq(&self, other: &Self) -> bool {
        self.as_str() == other.as_str()
    }
}
impl Eq for Scope {}

/// A hash row kept as raw digest bytes. Hex text is built only for the
/// components that own it, so parsing a pack does one hex pass per component.
#[derive(Debug, PartialEq, Eq)]
struct Hash {
    size: u64,
    scope: Scope,
    crc32: Option<[u8; 4]>,
    md5: Option<[u8; 16]>,
    sha1: Option<[u8; 20]>,
    sha256: Option<[u8; 32]>,
}
type HashKey = (
    u64,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);
type HashIds = BTreeMap<HashKey, u32>;

#[derive(Debug)]
pub struct ArtifactPack {
    games: Vec<PackGame>,
    hashes: Vec<Hash>,
    owners: Vec<Vec<u32>>,
    routes: Vec<u32>,
    manifest: Manifest,
    provenance: serde_json::Value,
}

impl ArtifactPack {
    pub fn parse(bytes: &[u8]) -> Result<Self> {
        let members = read_members_with_magic(bytes, PACK_V1_MAGIC, "RWFP1")?;
        let strings = Strings::parse(required_member(&members, "strings.bin")?)?;
        let hashes = parse_hashes(required_member(&members, "hashes.bin")?, &strings)?;
        let (components, component_hashes) = parse_components(
            required_member(&members, "components.bin")?,
            &hashes,
            &strings,
        )?;
        let manifest: Manifest =
            serde_json::from_slice(required_member(&members, "manifest.json")?)
                .map_err(|e| invalid_pack(format!("manifest.json is invalid JSON: {e}")))?;
        if manifest.format != "rom-weaver-identify-system-pack-v1" {
            return Err(invalid_pack("manifest format is not RWFP1"));
        }
        if manifest.canonicalization_version != 1 {
            return Err(invalid_pack(
                "manifest canonicalization version is not supported",
            ));
        }
        let (provenance_sets, tag_sets) = parse_sets(
            required_member(&members, "sets.bin")?,
            &strings,
            manifest.provenance.len(),
        )?;
        let owners = parse_owners(
            required_member(&members, "owners.bin")?,
            hashes.len(),
            components.len(),
        )?;
        validate_owners(&owners, &components, &component_hashes, &hashes)?;
        let routes = parse_routes(
            required_member(&members, "routes.bin")?,
            &hashes,
            &owners,
            &components,
        )?;
        let games = parse_games(
            required_member(&members, "games.bin")?,
            &strings,
            components,
            &manifest,
            &provenance_sets,
            &tag_sets,
            members.get("alternate-names.bin").copied(),
        )?;
        let provenance =
            serde_json::to_value(&manifest.provenance).map_err(|e| invalid_pack(e.to_string()))?;
        Ok(Self {
            games,
            hashes,
            owners,
            routes,
            manifest,
            provenance,
        })
    }
    pub fn platform(&self) -> &str {
        &self.manifest.platform
    }
    pub fn source(&self) -> IdentifySource {
        self.manifest.source
    }
    pub fn canonicalization_profile(&self) -> &str {
        &self.manifest.canonicalization_profile
    }
    pub fn provenance(&self) -> &serde_json::Value {
        &self.provenance
    }
    pub fn generation_date(&self) -> Option<&str> {
        self.manifest.generation_date.as_deref()
    }
    pub fn games(&self) -> &[PackGame] {
        &self.games
    }
    pub fn game(&self, index: u32) -> Option<&PackGame> {
        self.games.get(index as usize)
    }
    pub fn route(&self, crc: &str, size: u64) -> Result<Vec<(u32, u16)>> {
        let raw = crate::identify_pack::hex_to_bytes(&crc.to_ascii_lowercase())?;
        let crc: [u8; 4] = raw
            .as_slice()
            .try_into()
            .map_err(|_| invalid_pack("route query crc32 is not 8 hex characters"))?;
        let mut out = Vec::new();
        for &id in &self.routes {
            let h = self
                .hashes
                .get(id as usize)
                .ok_or_else(|| invalid_pack("route hash id is out of range"))?;
            if h.size != size || h.crc32 != Some(crc) {
                continue;
            }
            for &component in self
                .owners
                .get(id as usize)
                .ok_or_else(|| invalid_pack("route owner hash id is out of range"))?
            {
                let mut base = 0usize;
                for (game, g) in self.games.iter().enumerate() {
                    if (component as usize) < base + g.components.len() {
                        out.push((game as u32, (component as usize - base) as u16));
                        break;
                    }
                    base += g.components.len();
                }
            }
        }
        Ok(out)
    }

    pub fn matching_routes(
        &self,
        crc32: Option<&str>,
        md5: Option<&str>,
        sha1: Option<&str>,
    ) -> Vec<(u64, String)> {
        let crc32 = crc32.map(str::to_ascii_lowercase);
        let md5 = md5.map(str::to_ascii_lowercase);
        let sha1 = sha1.map(str::to_ascii_lowercase);
        let mut sizes = self
            .hashes
            .iter()
            .filter(|hash| {
                crc32
                    .as_deref()
                    .is_some_and(|value| hex_matches(hash.crc32.as_ref(), value))
                    || md5
                        .as_deref()
                        .is_some_and(|value| hex_matches(hash.md5.as_ref(), value))
                    || sha1
                        .as_deref()
                        .is_some_and(|value| hex_matches(hash.sha1.as_ref(), value))
            })
            .filter_map(|hash| {
                hash.crc32
                    .as_ref()
                    .map(|crc32| (hash.size, hex_lower(crc32)))
            })
            .collect::<Vec<_>>();
        sizes.sort_unstable();
        sizes.dedup();
        sizes
    }
}

/// Encode a deterministic RWFP1 pack. The input games are sorted by platform,
/// name, and game id; all table ids are assigned from sorted keys.
pub fn encode(
    platform: &str,
    source: IdentifySource,
    profile: &str,
    provenance: &serde_json::Value,
    mut games: Vec<PackGame>,
) -> Result<Vec<u8>> {
    (|| {
        games.sort_by(|a, b| {
            (&a.platform, &a.name, a.game_id.as_deref().unwrap_or("")).cmp(&(
                &b.platform,
                &b.name,
                b.game_id.as_deref().unwrap_or(""),
            ))
        });
        let mut strings = BTreeMap::<String, u32>::new();
        let mut intern = |s: String| {
            let n = strings.len() as u32;
            *strings.entry(s).or_insert(n)
        };
        (|| -> Result<()> {
            for g in &games {
                if g.platform != platform || g.source != source {
                    return Err(invalid_pack(
                        "RWFP1 game platform or source does not match the pack",
                    ));
                }
                intern(g.name.clone());
                for x in [&g.game_id, &g.region, &g.language, &g.revision, &g.parent]
                    .into_iter()
                    .flatten()
                {
                    intern(x.clone());
                }
                for c in &g.components {
                    if let Some(x) = &c.filename {
                        intern(x.clone());
                    }
                    intern(c.hash_scope.clone());
                }
                for x in &g.dump_tags {
                    intern(x.clone());
                }
                for x in &g.alternate_names {
                    intern(x.clone());
                }
            }
            Ok(())
        })()?;
        for (id, value) in strings.values_mut().enumerate() {
            *value = u32::try_from(id).map_err(|_| invalid_pack("RWFP1 string count overflows"))?;
        }
        let mut hashes = HashIds::new();
        let mut components = Vec::new();
        let mut owners = Vec::<Vec<u32>>::new();
        for game in &games {
            for c in &game.components {
                let key = (
                    c.size,
                    c.hash_scope.clone(),
                    c.crc32.clone(),
                    c.md5.clone(),
                    c.sha1.clone(),
                    c.sha256.clone(),
                );
                let next = hashes.len() as u32;
                hashes.entry(key).or_insert(next);
            }
        }
        for (id, value) in hashes.values_mut().enumerate() {
            *value = u32::try_from(id).map_err(|_| invalid_pack("RWFP1 hash count overflows"))?;
        }
        owners.resize_with(hashes.len(), Vec::new);
        for game in &games {
            for component in &game.components {
                let key = (
                    component.size,
                    component.hash_scope.clone(),
                    component.crc32.clone(),
                    component.md5.clone(),
                    component.sha1.clone(),
                    component.sha256.clone(),
                );
                let id = hashes[&key];
                let component_id = u32::try_from(components.len())
                    .map_err(|_| invalid_pack("RWFP1 component count overflows"))?;
                owners[id as usize].push(component_id);
                components.push((id, component.clone()));
            }
        }
        let mut out = Vec::new();
        let mut strings_bytes = b"RWS5\x01".to_vec();
        strings_bytes.extend(enc(strings.len() as u64));
        for s in strings.keys() {
            strings_bytes.extend(enc(s.len() as u64));
            strings_bytes.extend(s.as_bytes());
        }
        let hb = encode_hashes(&hashes, &strings);
        let (cb, ob) = encode_component_tables(&components, &owners, &strings, hashes.len());
        let mut route_ids = hashes
            .iter()
            .filter(|((size, _, crc, _, _, _), id)| {
                *size > 0
                    && crc.is_some()
                    && owners[**id as usize]
                        .iter()
                        .any(|owner| components[*owner as usize].1.discriminating)
            })
            .map(|((size, scope, crc, _, _, _), id)| {
                (
                    crc.clone().expect("filtered crc"),
                    *size,
                    scope.clone(),
                    *id,
                )
            })
            .collect::<Vec<_>>();
        route_ids.sort();
        let mut rb = b"RWR5\x01".to_vec();
        rb.extend(enc(route_ids.len() as u64));
        for (_, _, _, id) in route_ids {
            rb.extend(enc(id as u64));
        }
        let manifest_provenance: Vec<PackProvenance> = if provenance.is_array() {
            serde_json::from_value(provenance.clone())
                .map_err(|error| invalid_pack(format!("RWFP1 provenance is invalid: {error}")))?
        } else {
            Vec::new()
        };
        let provenance_ids = manifest_provenance
            .iter()
            .cloned()
            .enumerate()
            .map(|(index, value)| (value, index as u32))
            .collect::<BTreeMap<_, _>>();
        let mut provenance_sets = BTreeSet::from([Vec::<u32>::new()]);
        let mut tag_sets = BTreeSet::from([Vec::<u32>::new()]);
        let mut game_sets = Vec::with_capacity(games.len());
        for game in &games {
            let mut game_provenance =
                game.provenance
                    .iter()
                    .map(|value| {
                        provenance_ids.get(value).copied().ok_or_else(|| {
                            invalid_pack("RWFP1 game provenance is not in the manifest")
                        })
                    })
                    .collect::<Result<Vec<_>>>()?;
            game_provenance.sort_unstable();
            game_provenance.dedup();
            let mut game_tags = game
                .dump_tags
                .iter()
                .map(|value| *strings.get(value).expect("dump tag was interned"))
                .collect::<Vec<_>>();
            game_tags.sort_unstable();
            game_tags.dedup();
            provenance_sets.insert(game_provenance.clone());
            tag_sets.insert(game_tags.clone());
            game_sets.push((game_provenance, game_tags));
        }
        let provenance_set_ids = provenance_sets
            .iter()
            .cloned()
            .enumerate()
            .map(|(index, value)| (value, index as u32))
            .collect::<BTreeMap<_, _>>();
        let tag_set_ids = tag_sets
            .iter()
            .cloned()
            .enumerate()
            .map(|(index, value)| (value, index as u32))
            .collect::<BTreeMap<_, _>>();
        let mut sets = b"RWX5\x01".to_vec();
        for values in [&provenance_sets, &tag_sets] {
            sets.extend(enc(values.len() as u64));
            for set in values {
                sets.extend(enc(set.len() as u64));
                for &id in set {
                    sets.extend(enc(id as u64));
                }
            }
        }
        let (gb, alternate_bytes, has_alternate_names) = encode_game_tables(
            games,
            &game_sets,
            &strings,
            &provenance_set_ids,
            &tag_set_ids,
        );
        let manifest=serde_json::to_vec(&json!({"format":"rom-weaver-identify-system-pack-v1","platform":platform,"source":source,"canonicalizationProfile":profile,"canonicalizationVersion":1,"provenance":manifest_provenance})).map_err(|e|invalid_pack(e.to_string()))?;
        let mut members = vec![
            ("strings.bin", strings_bytes),
            ("hashes.bin", hb),
            ("components.bin", cb),
            ("games.bin", gb),
            ("owners.bin", ob),
            ("routes.bin", rb),
            ("sets.bin", sets),
            ("manifest.json", manifest),
        ];
        if has_alternate_names {
            members.push(("alternate-names.bin", alternate_bytes));
        }
        out.extend_from_slice(PACK_V1_MAGIC);
        out.extend_from_slice(&(members.len() as u32).to_le_bytes());
        for (n, b) in &members {
            out.extend_from_slice(&(n.len() as u16).to_le_bytes());
            out.extend_from_slice(&(b.len() as u64).to_le_bytes());
            out.extend_from_slice(n.as_bytes())
        }
        for (_, b) in members {
            out.extend(b)
        }
        Ok(out)
    })()
}
/// The game table plus its optional alternate-name companion. Both are written
/// in one pass so the rows stay index-aligned with `games.bin`; the third value
/// says whether any alternate name exists, which decides if that member is
/// written at all.
fn encode_game_tables(
    games: Vec<PackGame>,
    game_sets: &[(Vec<u32>, Vec<u32>)],
    strings: &BTreeMap<String, u32>,
    provenance_set_ids: &BTreeMap<Vec<u32>, u32>,
    tag_set_ids: &BTreeMap<Vec<u32>, u32>,
) -> (Vec<u8>, Vec<u8>, bool) {
    let mut alternate_bytes = b"RWN5\x01".to_vec();
    alternate_bytes.extend(enc(games.len() as u64));
    let mut has_alternate_names = false;
    let mut gb = b"RWG5\x01".to_vec();
    gb.extend(enc(games.len() as u64));
    for (g, (game_provenance, game_tags)) in games.into_iter().zip(game_sets) {
        has_alternate_names |=
            encode_alternate_names(&mut alternate_bytes, &g.alternate_names, strings);
        gb.extend(enc(*strings.get(&g.name).unwrap() as u64));
        let mut bits = 0;
        for (b, x) in [
            (1, &g.game_id),
            (2, &g.region),
            (4, &g.language),
            (8, &g.revision),
            (16, &g.parent),
        ] {
            if x.is_some() {
                bits |= b
            }
        }
        if g.disc_number.is_some() {
            bits |= 32
        }
        if g.upstream_source != UpstreamSource::Unknown {
            bits |= 64
        }
        if g.legacy_variant {
            bits |= 128
        }
        gb.push(bits);
        for x in [&g.game_id, &g.region, &g.language, &g.revision, &g.parent]
            .into_iter()
            .flatten()
        {
            gb.extend(enc(*strings.get(x).unwrap() as u64))
        }
        gb.extend(enc(g.components.len() as u64));
        gb.extend(enc(provenance_set_ids[game_provenance] as u64));
        gb.extend(enc(tag_set_ids[game_tags] as u64));
        if let Some(x) = g.disc_number {
            gb.extend(enc(x as u64))
        }
        if g.upstream_source != UpstreamSource::Unknown {
            gb.push(upstream(g.upstream_source));
        }
    }
    (gb, alternate_bytes, has_alternate_names)
}

/// Append one game's alternate-name row: its string ids, sorted and deduped.
/// Returns whether the row holds anything, which decides if the member is
/// written at all.
fn encode_alternate_names(
    out: &mut Vec<u8>,
    names: &[String],
    strings: &BTreeMap<String, u32>,
) -> bool {
    let mut ids = names
        .iter()
        .map(|value| *strings.get(value).expect("alternate name was interned"))
        .collect::<Vec<_>>();
    ids.sort_unstable();
    ids.dedup();
    out.extend(enc(ids.len() as u64));
    for id in &ids {
        out.extend(enc(*id as u64));
    }
    !ids.is_empty()
}

fn encode_component_tables(
    components: &[(u32, PackComponent)],
    owners: &[Vec<u32>],
    strings: &BTreeMap<String, u32>,
    hash_count: usize,
) -> (Vec<u8>, Vec<u8>) {
    let mut component_bytes = b"RWC5\x01".to_vec();
    component_bytes.extend(enc(components.len() as u64));
    for (hash_id, component) in components {
        component_bytes.extend(enc(*hash_id as u64));
        let presence = u8::from(component.filename.is_some())
            + (u8::from(component.track.is_some()) << 1)
            + (u8::from(component.session.is_some()) << 2);
        component_bytes.push(presence);
        if let Some(filename) = &component.filename {
            component_bytes.extend(enc(strings[filename] as u64));
        }
        if let Some(track) = component.track {
            component_bytes.extend(enc(track as u64));
        }
        if let Some(session) = component.session {
            component_bytes.extend(enc(session as u64));
        }
        component_bytes.push(role(component.role));
        component_bytes.push((component.required as u8) + ((component.discriminating as u8) << 1));
    }
    let mut owner_bytes = b"RWO5\x01".to_vec();
    owner_bytes.extend(enc(hash_count as u64));
    for ids in owners {
        owner_bytes.extend(enc(ids.len() as u64));
        let mut previous = 0;
        for &id in ids {
            owner_bytes.extend(enc((id - previous) as u64));
            previous = id;
        }
    }
    (component_bytes, owner_bytes)
}

fn encode_hashes(hashes: &HashIds, strings: &BTreeMap<String, u32>) -> Vec<u8> {
    let mut bytes = b"RWH5\x01".to_vec();
    bytes.extend(enc(hashes.len() as u64));
    let mut previous_size = 0;
    for (size, scope, crc, md5, sha1, sha256) in hashes.keys() {
        bytes.extend(enc(size - previous_size));
        previous_size = *size;
        bytes.push(if scope == "full_file" {
            0
        } else if scope == "track_file" {
            1
        } else {
            255
        });
        if scope != "full_file" && scope != "track_file" {
            bytes.extend(enc(
                *strings.get(scope).expect("hash scope was interned") as u64
            ));
        }
        let mut mask = 0;
        for (bit, value) in [(1, crc), (2, md5), (4, sha1), (8, sha256)] {
            if value.is_some() {
                mask |= bit;
            }
        }
        bytes.push(mask);
        for value in [crc, md5, sha1, sha256].into_iter().flatten() {
            for pair in value.as_bytes().chunks(2) {
                bytes.push(
                    u8::from_str_radix(std::str::from_utf8(pair).expect("ASCII hex"), 16)
                        .expect("validated hash hex"),
                );
            }
        }
    }
    bytes
}
fn enc(mut n: u64) -> Vec<u8> {
    let mut o = Vec::new();
    loop {
        let mut b = (n & 127) as u8;
        n >>= 7;
        if n > 0 {
            b |= 128
        }
        o.push(b);
        if n == 0 {
            return o;
        }
    }
}
fn role(r: PackComponentRole) -> u8 {
    match r {
        PackComponentRole::PrimaryPayload => 0,
        PackComponentRole::DataTrack => 1,
        PackComponentRole::AudioTrack => 2,
        PackComponentRole::ArcadeRom => 3,
        PackComponentRole::Partition => 4,
        PackComponentRole::ContentFile => 5,
        PackComponentRole::DiskSide => 6,
        PackComponentRole::ChildDisc => 7,
    }
}
fn upstream(r: UpstreamSource) -> u8 {
    match r {
        UpstreamSource::Libretro => 0,
        UpstreamSource::Redump => 1,
        UpstreamSource::NoIntro => 2,
        UpstreamSource::Tosec => 3,
        UpstreamSource::Mame => 4,
        UpstreamSource::Fbneo => 5,
        UpstreamSource::OpenGood => 6,
        UpstreamSource::Unknown => 255,
    }
}

struct Cursor<'a> {
    b: &'a [u8],
    p: usize,
}
impl<'a> Cursor<'a> {
    fn new(b: &'a [u8], magic: &[u8; 4]) -> Result<Self> {
        if b.len() < 5 || &b[..4] != magic || b[4] != 1 {
            return Err(invalid_pack("RWFP1 table header is invalid"));
        }
        Ok(Self { b, p: 5 })
    }
    fn var(&mut self) -> Result<u64> {
        let start = self.p;
        let mut v = 0u64;
        for shift in (0..=63).step_by(7) {
            let x = *self
                .b
                .get(self.p)
                .ok_or_else(|| invalid_pack("RWFP1 variable integer is truncated"))?;
            self.p += 1;
            if shift == 63 && x > 1 {
                return Err(invalid_pack("RWFP1 variable integer overflows u64"));
            }
            v |= u64::from(x & 127) << shift;
            if x & 128 == 0 {
                if self.p - start > 1 && x == 0 {
                    return Err(invalid_pack("RWFP1 variable integer is not canonical"));
                }
                return Ok(v);
            }
        }
        Err(invalid_pack("RWFP1 variable integer is too long"))
    }
    fn u32(&mut self) -> Result<u32> {
        u32::try_from(self.var()?).map_err(|_| invalid_pack("RWFP1 integer overflows u32"))
    }
    fn count(&mut self) -> Result<usize> {
        let n = usize::try_from(self.var()?)
            .map_err(|_| invalid_pack("RWFP1 count overflows platform"))?;
        if n > MAX_COUNT {
            return Err(invalid_pack("RWFP1 count exceeds limit"));
        }
        Ok(n)
    }
    fn byte(&mut self) -> Result<u8> {
        let x = *self
            .b
            .get(self.p)
            .ok_or_else(|| invalid_pack("RWFP1 record is truncated"))?;
        self.p += 1;
        Ok(x)
    }
    fn finish(&self) -> Result<()> {
        if self.p != self.b.len() {
            Err(invalid_pack("RWFP1 table has trailing bytes"))
        } else {
            Ok(())
        }
    }
}

struct Strings {
    values: Vec<String>,
}
impl Strings {
    fn parse(b: &[u8]) -> Result<Self> {
        let mut c = Cursor::new(b, b"RWS5")?;
        let n = c.count()?;
        let mut v = Vec::with_capacity(n);
        for _ in 0..n {
            let l = usize::try_from(c.var()?)
                .map_err(|_| invalid_pack("RWFP1 string length overflows"))?;
            if l > MAX_STRING {
                return Err(invalid_pack("RWFP1 string is too long"));
            }
            let end =
                c.p.checked_add(l)
                    .ok_or_else(|| invalid_pack("RWFP1 string offset overflows"))?;
            let s = std::str::from_utf8(
                c.b.get(c.p..end)
                    .ok_or_else(|| invalid_pack("RWFP1 string is truncated"))?,
            )
            .map_err(|e| invalid_pack(format!("RWFP1 string is not UTF-8: {e}")))?
            .to_string();
            c.p = end;
            v.push(s)
        }
        c.finish()?;
        Ok(Self { values: v })
    }
    fn get(&self, id: u32) -> Result<String> {
        self.values
            .get(id as usize)
            .cloned()
            .ok_or_else(|| invalid_pack("RWFP1 string id is out of range"))
    }
}

/// Lowercase hex of `bytes`, written into one preallocated string.
fn hex_lower(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(char::from(DIGITS[usize::from(b >> 4)]));
        out.push(char::from(DIGITS[usize::from(b & 15)]));
    }
    out
}

/// Copy a slice that `Cursor` already length-checked into a fixed array.
fn digest<const N: usize>(bytes: &[u8]) -> [u8; N] {
    let mut out = [0u8; N];
    out.copy_from_slice(bytes);
    out
}

/// Whether lowercase `hex` spells exactly `digest`.
fn hex_matches<const N: usize>(digest: Option<&[u8; N]>, hex: &str) -> bool {
    digest.is_some_and(|digest| {
        const DIGITS: &[u8; 16] = b"0123456789abcdef";
        let hex = hex.as_bytes();
        hex.len() == N * 2
            && digest.iter().enumerate().all(|(i, &b)| {
                hex[i * 2] == DIGITS[usize::from(b >> 4)]
                    && hex[i * 2 + 1] == DIGITS[usize::from(b & 15)]
            })
    })
}

fn parse_hashes(b: &[u8], s: &Strings) -> Result<Vec<Hash>> {
    let mut c = Cursor::new(b, b"RWH5")?;
    let n = c.count()?;
    let mut out = Vec::with_capacity(n);
    let mut size = 0u64;
    for i in 0..n {
        let d = c.var()?;
        size = if i == 0 {
            d
        } else {
            size.checked_add(d)
                .ok_or_else(|| invalid_pack("RWFP1 hash size overflows"))?
        };
        let scope = match c.byte()? {
            0 => Scope::FullFile,
            1 => Scope::TrackFile,
            255 => Scope::Other(s.get(c.u32()?)?),
            x => return Err(invalid_pack(format!("RWFP1 hash scope {x} is invalid"))),
        };
        let mask = c.byte()?;
        if mask & !15 != 0 {
            return Err(invalid_pack("RWFP1 hash mask is invalid"));
        }
        let mut next = |width: usize| -> Result<&[u8]> {
            let end =
                c.p.checked_add(width)
                    .ok_or_else(|| invalid_pack("RWFP1 hash offset overflows"))?;
            let x =
                c.b.get(c.p..end)
                    .ok_or_else(|| invalid_pack("RWFP1 hash is truncated"))?;
            c.p = end;
            Ok(x)
        };
        let crc = if mask & 1 != 0 {
            Some(digest::<4>(next(4)?))
        } else {
            None
        };
        let md5 = if mask & 2 != 0 {
            Some(digest::<16>(next(16)?))
        } else {
            None
        };
        let sha1 = if mask & 4 != 0 {
            Some(digest::<20>(next(20)?))
        } else {
            None
        };
        let sha256 = if mask & 8 != 0 {
            Some(digest::<32>(next(32)?))
        } else {
            None
        };
        out.push(Hash {
            size,
            scope,
            crc32: crc,
            md5,
            sha1,
            sha256,
        })
    }
    c.finish()?;
    Ok(out)
}

/// Each component also reports the hash row it was built from.
fn parse_components(
    b: &[u8],
    hashes: &[Hash],
    s: &Strings,
) -> Result<(Vec<PackComponent>, Vec<u32>)> {
    let mut c = Cursor::new(b, b"RWC5")?;
    let n = c.count()?;
    let mut out = Vec::with_capacity(n);
    let mut hash_ids = Vec::with_capacity(n);
    for _ in 0..n {
        let h = c.u32()?;
        if h as usize >= hashes.len() {
            return Err(invalid_pack("RWFP1 component hash id is out of range"));
        }
        let presence = c.byte()?;
        if presence & !7 != 0 {
            return Err(invalid_pack("RWFP1 component presence mask is invalid"));
        }
        let filename = if presence & 1 != 0 {
            Some(s.get(c.u32()?)?)
        } else {
            None
        };
        let track = if presence & 2 != 0 {
            Some(c.u32()?)
        } else {
            None
        };
        let session = if presence & 4 != 0 {
            Some(c.u32()?)
        } else {
            None
        };
        let role = match c.byte()? {
            0 => PackComponentRole::PrimaryPayload,
            1 => PackComponentRole::DataTrack,
            2 => PackComponentRole::AudioTrack,
            3 => PackComponentRole::ArcadeRom,
            4 => PackComponentRole::Partition,
            5 => PackComponentRole::ContentFile,
            6 => PackComponentRole::DiskSide,
            7 => PackComponentRole::ChildDisc,
            x => return Err(invalid_pack(format!("RWFP1 component role {x} is invalid"))),
        };
        let flags = c.byte()?;
        if flags & !3 != 0 {
            return Err(invalid_pack("RWFP1 component flags are invalid"));
        }
        let x = &hashes[h as usize];
        out.push(PackComponent {
            role,
            ordinal: 0,
            hash_scope: x.scope.as_str().to_string(),
            filename,
            size: x.size,
            crc32: x.crc32.as_ref().map(|v| hex_lower(v)),
            md5: x.md5.as_ref().map(|v| hex_lower(v)),
            sha1: x.sha1.as_ref().map(|v| hex_lower(v)),
            sha256: x.sha256.as_ref().map(|v| hex_lower(v)),
            required: flags & 1 != 0,
            discriminating: flags & 2 != 0,
            track,
            session,
        });
        hash_ids.push(h);
    }
    c.finish()?;
    Ok((out, hash_ids))
}

fn parse_owners(b: &[u8], hashes: usize, components: usize) -> Result<Vec<Vec<u32>>> {
    let mut c = Cursor::new(b, b"RWO5")?;
    let n = c.count()?;
    if n != hashes {
        return Err(invalid_pack("RWFP1 owner hash count does not match hashes"));
    }
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        let count = c.count()?;
        let mut ids = Vec::with_capacity(count);
        let mut last = 0u32;
        for i in 0..count {
            let d = c.u32()?;
            let id = if i == 0 {
                d
            } else {
                last.checked_add(d)
                    .ok_or_else(|| invalid_pack("RWFP1 owner id overflows"))?
            };
            if id as usize >= components || i > 0 && id <= last {
                return Err(invalid_pack("RWFP1 owner ids are not ascending"));
            }
            last = id;
            ids.push(id)
        }
        out.push(ids)
    }
    c.finish()?;
    Ok(out)
}

fn validate_owners(
    owners: &[Vec<u32>],
    components: &[PackComponent],
    component_hashes: &[u32],
    hashes: &[Hash],
) -> Result<()> {
    let mut seen = vec![false; components.len()];
    for (hash_id, component_ids) in owners.iter().enumerate() {
        let hash = &hashes[hash_id];
        for &component_id in component_ids {
            if seen[component_id as usize]
                || hashes[component_hashes[component_id as usize] as usize] != *hash
            {
                return Err(invalid_pack("RWFP1 owner mapping is invalid"));
            }
            seen[component_id as usize] = true;
        }
    }
    if seen.iter().any(|value| !value) {
        return Err(invalid_pack("RWFP1 owners do not cover all components"));
    }
    Ok(())
}

fn parse_routes(
    b: &[u8],
    hashes: &[Hash],
    owners: &[Vec<u32>],
    components: &[PackComponent],
) -> Result<Vec<u32>> {
    let mut c = Cursor::new(b, b"RWR5")?;
    let n = c.count()?;
    let mut out = Vec::with_capacity(n);
    let mut previous: Option<([u8; 4], u64, &str, u32)> = None;
    for _ in 0..n {
        let id = c.u32()?;
        let hash = hashes
            .get(id as usize)
            .ok_or_else(|| invalid_pack("RWFP1 route hash id is out of range"))?;
        let crc = hash
            .crc32
            .ok_or_else(|| invalid_pack("RWFP1 routed hash has no crc32"))?;
        if hash.size == 0
            || !owners[id as usize]
                .iter()
                .any(|owner| components[*owner as usize].discriminating)
        {
            return Err(invalid_pack("RWFP1 route references an ineligible hash"));
        }
        let key = (crc, hash.size, hash.scope.as_str(), id);
        if previous.as_ref().is_some_and(|prior| prior >= &key) {
            return Err(invalid_pack("RWFP1 route ids are not in key order"));
        }
        previous = Some(key);
        if id as usize >= hashes.len() {
            return Err(invalid_pack("RWFP1 route hash id is out of range"));
        }
        out.push(id)
    }
    c.finish()?;
    let mut expected = hashes
        .iter()
        .enumerate()
        .filter(|(id, hash)| {
            hash.size > 0
                && hash.crc32.is_some()
                && owners[*id]
                    .iter()
                    .any(|owner| components[*owner as usize].discriminating)
        })
        .map(|(id, hash)| {
            (
                hash.crc32.expect("filtered crc32"),
                hash.size,
                hash.scope.as_str(),
                id as u32,
            )
        })
        .collect::<Vec<_>>();
    expected.sort_unstable();
    let expected = expected
        .into_iter()
        .map(|(_, _, _, id)| id)
        .collect::<Vec<_>>();
    if out != expected {
        return Err(invalid_pack(
            "RWFP1 routes do not cover all eligible hashes",
        ));
    }
    Ok(out)
}

type Sets = (Vec<Vec<u32>>, Vec<Vec<u32>>);
fn parse_sets(b: &[u8], s: &Strings, provenance: usize) -> Result<Sets> {
    let mut c = Cursor::new(b, b"RWX5")?;
    let pn = c.count()?;
    let mut ps = Vec::with_capacity(pn);
    for _ in 0..pn {
        let n = c.count()?;
        let mut x = Vec::with_capacity(n);
        for _ in 0..n {
            let id = c.u32()?;
            if id as usize >= provenance {
                return Err(invalid_pack("RWFP1 provenance id is out of range"));
            }
            x.push(id);
        }
        ps.push(x)
    }
    let tn = c.count()?;
    let mut ts = Vec::with_capacity(tn);
    for _ in 0..tn {
        let n = c.count()?;
        let mut x = Vec::with_capacity(n);
        for _ in 0..n {
            let id = c.u32()?;
            x.push(id);
            if x.last().copied().unwrap() as usize >= s.values.len() {
                return Err(invalid_pack("RWFP1 tag string id is out of range"));
            }
        }
        ts.push(x)
    }
    c.finish()?;
    Ok((ps, ts))
}

/// The optional `alternate-names.bin` member: one string-id list per game, in
/// the game table's order. A pack written before the member existed has none.
fn parse_alternate_names(bytes: Option<&[u8]>, s: &Strings) -> Result<Option<Vec<Vec<String>>>> {
    let Some(bytes) = bytes else {
        return Ok(None);
    };
    let mut c = Cursor::new(bytes, b"RWN5")?;
    let games = c.count()?;
    let mut out = Vec::with_capacity(games);
    for _ in 0..games {
        let count = c.count()?;
        let mut names = Vec::with_capacity(count);
        for _ in 0..count {
            names.push(s.get(c.u32()?)?);
        }
        out.push(names);
    }
    c.finish()?;
    Ok(Some(out))
}

fn parse_games(
    b: &[u8],
    s: &Strings,
    all: Vec<PackComponent>,
    m: &Manifest,
    ps: &[Vec<u32>],
    ts: &[Vec<u32>],
    alternates: Option<&[u8]>,
) -> Result<Vec<PackGame>> {
    let mut c = Cursor::new(b, b"RWG5")?;
    let n = c.count()?;
    let mut alternate_names = parse_alternate_names(alternates, s)?;
    if let Some(names) = &alternate_names
        && names.len() != n
    {
        return Err(invalid_pack(
            "RWFP1 alternate name count does not match the game count",
        ));
    }
    let mut out = Vec::with_capacity(n);
    let total = all.len();
    let mut component = 0usize;
    let mut remaining = all.into_iter();
    for index in 0..n {
        let name = s.get(c.u32()?)?;
        let bits = c.byte()?;
        let get = |c: &mut Cursor<'_>, bit: u8, s: &Strings, bits: u8| -> Result<Option<String>> {
            if bits & bit != 0 {
                Ok(Some(s.get(c.u32()?)?))
            } else {
                Ok(None)
            }
        };
        let game_id = get(&mut c, 1, s, bits)?;
        let region = get(&mut c, 2, s, bits)?;
        let language = get(&mut c, 4, s, bits)?;
        let revision = get(&mut c, 8, s, bits)?;
        let parent = get(&mut c, 16, s, bits)?;
        let count = c.count()?;
        let pset = c.u32()?;
        let tset = c.u32()?;
        if pset as usize >= ps.len() || tset as usize >= ts.len() {
            return Err(invalid_pack("RWFP1 set id is out of range"));
        }
        let disc = if bits & 32 != 0 { Some(c.u32()?) } else { None };
        let upstream = if bits & 64 != 0 {
            match c.byte()? {
                0 => UpstreamSource::Libretro,
                1 => UpstreamSource::Redump,
                2 => UpstreamSource::NoIntro,
                3 => UpstreamSource::Tosec,
                4 => UpstreamSource::Mame,
                5 => UpstreamSource::Fbneo,
                6 => UpstreamSource::OpenGood,
                x => {
                    return Err(invalid_pack(format!(
                        "RWFP1 upstream source {x} is invalid"
                    )));
                }
            }
        } else {
            UpstreamSource::Unknown
        };
        let end = component
            .checked_add(count)
            .ok_or_else(|| invalid_pack("RWFP1 component range overflows"))?;
        if end > total {
            return Err(invalid_pack("RWFP1 game component range is out of bounds"));
        }
        let mut components: Vec<PackComponent> = remaining.by_ref().take(count).collect();
        for (i, x) in components.iter_mut().enumerate() {
            x.ordinal = i as u32;
        }
        component = end;
        let provenance = ps[pset as usize]
            .iter()
            .map(|&id| m.provenance[id as usize].clone())
            .collect();
        let dump_tags = ts[tset as usize]
            .iter()
            .map(|&id| s.values[id as usize].clone())
            .collect();
        out.push(PackGame {
            name,
            platform: m.platform.clone(),
            source: m.source,
            upstream_source: upstream,
            provenance,
            legacy_variant: bits & 128 != 0,
            dump_tags,
            alternate_names: alternate_names
                .as_mut()
                .map(|names| std::mem::take(&mut names[index]))
                .unwrap_or_default(),
            game_id,
            region,
            language,
            disc_number: disc,
            revision,
            parent,
            components,
        });
    }
    c.finish()?;
    if component != total {
        return Err(invalid_pack("RWFP1 unused components remain"));
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> PackGame {
        PackGame {
            name: "Example".to_string(),
            platform: "Test".to_string(),
            source: IdentifySource::Redump,
            upstream_source: UpstreamSource::Redump,
            provenance: Vec::new(),
            legacy_variant: false,
            dump_tags: Vec::new(),
            alternate_names: Vec::new(),
            game_id: None,
            region: None,
            language: None,
            disc_number: None,
            revision: None,
            parent: None,
            components: vec![PackComponent {
                role: PackComponentRole::PrimaryPayload,
                ordinal: 99,
                hash_scope: "full_file".to_string(),
                filename: Some("example.bin".to_string()),
                size: 4,
                crc32: Some("aabbccdd".to_string()),
                md5: Some("d41d8cd98f00b204e9800998ecf8427e".to_string()),
                sha1: Some("da39a3ee5e6b4b0d3255bfef95601890afd80709".to_string()),
                sha256: Some(
                    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855".to_string(),
                ),
                required: true,
                discriminating: true,
                track: None,
                session: None,
            }],
        }
    }

    #[test]
    fn encode_is_deterministic_and_round_trips() {
        let provenance = PackProvenance {
            source: "redump".to_string(),
            source_name: Some("Redump".to_string()),
            source_url: None,
            source_commit: None,
            license: None,
        };
        let mut input_game = game();
        input_game.provenance.push(provenance.clone());
        input_game.dump_tags.push("verified".to_string());
        let first = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([provenance]),
            vec![input_game.clone()],
        )
        .expect("pack encodes");
        let second = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([input_game.provenance[0].clone()]),
            vec![input_game.clone()],
        )
        .expect("pack encodes again");
        assert_eq!(first, second);
        let pack = ArtifactPack::parse(&first).expect("pack parses");
        let component = &pack.games()[0].components[0];
        assert_eq!(component.ordinal, 0);
        assert_eq!(component.crc32, input_game.components[0].crc32);
        assert_eq!(component.md5, input_game.components[0].md5);
        assert_eq!(component.sha1, input_game.components[0].sha1);
        assert_eq!(component.sha256, input_game.components[0].sha256);
        assert_eq!(pack.games()[0].provenance, input_game.provenance);
        assert_eq!(pack.games()[0].dump_tags, input_game.dump_tags);
        assert_eq!(pack.route("aabbccdd", 4).unwrap(), vec![(0, 0)]);
    }

    fn component(crc32: &str, size: u64) -> PackComponent {
        let mut component = game().components.remove(0);
        component.crc32 = Some(crc32.to_string());
        component.md5 = None;
        component.sha1 = None;
        component.sha256 = None;
        component.size = size;
        component.filename = None;
        component
    }

    /// Rewrites one member of an encoded pack, fixing up the member table.
    fn replace_member(pack: &[u8], member: &str, bytes: &[u8]) -> Vec<u8> {
        let count = u32::from_le_bytes(pack[8..12].try_into().unwrap()) as usize;
        let mut cursor = 12;
        let mut table = Vec::new();
        for _ in 0..count {
            let name_len = u16::from_le_bytes(pack[cursor..cursor + 2].try_into().unwrap());
            let len = u64::from_le_bytes(pack[cursor + 2..cursor + 10].try_into().unwrap());
            let name = &pack[cursor + 10..cursor + 10 + name_len as usize];
            table.push((name.to_vec(), len as usize));
            cursor += 10 + name_len as usize;
        }
        let mut out = pack[..8].to_vec();
        out.extend_from_slice(&(count as u32).to_le_bytes());
        for (name, len) in &table {
            let len = if name == member.as_bytes() {
                bytes.len()
            } else {
                *len
            };
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&(len as u64).to_le_bytes());
            out.extend_from_slice(name);
        }
        let mut body = cursor;
        for (name, len) in &table {
            if name == member.as_bytes() {
                out.extend_from_slice(bytes);
            } else {
                out.extend_from_slice(&pack[body..body + len]);
            }
            body += len;
        }
        out
    }

    #[test]
    fn game_and_component_fields_round_trip() {
        let mut full = game();
        full.name = "Full".to_string();
        full.upstream_source = UpstreamSource::NoIntro;
        full.legacy_variant = true;
        full.game_id = Some("ID1".to_string());
        full.region = Some("USA".to_string());
        full.language = Some("En".to_string());
        full.revision = Some("Rev A".to_string());
        full.parent = Some("Parent".to_string());
        full.disc_number = Some(2);
        full.dump_tags = vec!["verified".to_string()];
        full.provenance = vec![PackProvenance {
            source: "no-intro".to_string(),
            source_name: None,
            source_url: None,
            source_commit: None,
            license: None,
        }];
        let mut with_filename = component("00000001", 8);
        with_filename.filename = Some("a.bin".to_string());
        let mut with_track = component("00000002", 8);
        with_track.track = Some(3);
        let mut with_session = component("00000003", 8);
        with_session.session = Some(2);
        let mut with_all = component("00000004", 8);
        with_all.filename = Some("b.bin".to_string());
        with_all.track = Some(1);
        with_all.session = Some(1);
        full.components = vec![with_filename, with_track.clone(), with_session, with_all];

        // Shares its hash with the second component above, so one hash has two owners.
        let mut sharing = game();
        sharing.name = "Sharing".to_string();
        sharing.components = vec![with_track.clone()];
        // Zero-size, non-discriminating, or crc-less hashes MUST stay out of the routes.
        let mut unrouted = game();
        unrouted.name = "Unrouted".to_string();
        let empty = component("00000005", 0);
        let mut passive = component("00000006", 8);
        passive.discriminating = false;
        let mut digest_only = component("00000007", 8);
        digest_only.crc32 = None;
        digest_only.md5 = Some("d41d8cd98f00b204e9800998ecf8427e".to_string());
        unrouted.components = vec![empty, passive, digest_only];

        let encoded = encode(
            "Test",
            IdentifySource::Redump,
            "profile-1",
            &json!([{"source": "no-intro"}]),
            vec![full.clone(), sharing, unrouted],
        )
        .expect("pack encodes");
        let pack = ArtifactPack::parse(&encoded).expect("pack parses");

        assert_eq!(pack.platform(), "Test");
        assert_eq!(pack.canonicalization_profile(), "profile-1");
        assert_eq!(pack.provenance(), &json!([{"source": "no-intro"}]));
        assert_eq!(pack.generation_date(), None);
        let round_tripped = &pack.games()[0];
        assert_eq!(round_tripped.name, "Full");
        for (actual, expected) in round_tripped.components.iter().zip(&full.components) {
            assert_eq!(actual.filename, expected.filename);
            assert_eq!(actual.track, expected.track);
            assert_eq!(actual.session, expected.session);
            assert_eq!(actual.crc32, expected.crc32);
        }
        assert_eq!(round_tripped.upstream_source, UpstreamSource::NoIntro);
        assert!(round_tripped.legacy_variant);
        assert!(!pack.games()[1].legacy_variant);
        assert_eq!(round_tripped.game_id, full.game_id);
        assert_eq!(round_tripped.region, full.region);
        assert_eq!(round_tripped.language, full.language);
        assert_eq!(round_tripped.revision, full.revision);
        assert_eq!(round_tripped.parent, full.parent);
        assert_eq!(round_tripped.disc_number, Some(2));
        assert_eq!(pack.route("00000002", 8).unwrap(), vec![(0, 1), (1, 0)]);
        for unrouted_crc in ["00000005", "00000006", "00000007"] {
            assert!(pack.route(unrouted_crc, 8).unwrap().is_empty());
        }
        assert!(pack.route("00000005", 0).unwrap().is_empty());

        let dated = replace_member(
            &encoded,
            "manifest.json",
            br#"{"format":"rom-weaver-identify-system-pack-v1","platform":"Test","source":"redump","canonicalizationProfile":"profile-1","canonicalizationVersion":1,"provenance":[{"source":"no-intro"}],"generationDate":"2026-01-02"}"#,
        );
        assert_eq!(
            ArtifactPack::parse(&dated).unwrap().generation_date(),
            Some("2026-01-02")
        );
    }

    #[test]
    fn required_and_discriminating_flags_round_trip_in_every_combination() {
        let mut flags_game = game();
        flags_game.components = Vec::new();
        for (index, (required, discriminating)) in
            [(false, false), (true, false), (false, true), (true, true)]
                .into_iter()
                .enumerate()
        {
            let mut flagged = component(&format!("0000001{index}"), 8);
            flagged.required = required;
            flagged.discriminating = discriminating;
            flags_game.components.push(flagged);
        }
        let encoded = encode(
            "Test",
            IdentifySource::Redump,
            "profile-1",
            &json!([{"source": "no-intro"}]),
            vec![flags_game],
        )
        .expect("pack encodes");
        let pack = ArtifactPack::parse(&encoded).expect("pack parses");
        let flags: Vec<_> = pack.games()[0]
            .components
            .iter()
            .map(|component| (component.required, component.discriminating))
            .collect();
        assert_eq!(
            flags,
            [(false, false), (true, false), (false, true), (true, true)]
        );
    }

    #[test]
    fn routes_must_not_reference_zero_size_or_non_discriminating_hashes() {
        let mut empty = game();
        empty.components = vec![component("00000001", 0)];
        let mut passive = game();
        passive.components = vec![component("00000002", 8)];
        passive.components[0].discriminating = false;
        for game in [empty, passive] {
            let encoded = encode(
                "Test",
                IdentifySource::Redump,
                "test-v1",
                &json!([]),
                vec![game],
            )
            .expect("pack encodes");
            // One route entry pointing at hash 0, which is not eligible for routing.
            let corrupt = replace_member(&encoded, "routes.bin", b"RWR5\x01\x01\x00");
            let error = ArtifactPack::parse(&corrupt).unwrap_err().to_string();
            assert!(error.contains("ineligible hash"), "{error}");
        }
    }

    #[test]
    fn a_game_with_either_set_id_out_of_range_is_rejected() {
        let mut plain = game();
        plain.upstream_source = UpstreamSource::Unknown;
        let encoded = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![plain],
        )
        .expect("pack encodes");
        let games = read_members_with_magic(&encoded, PACK_V1_MAGIC, "RWFP1")
            .unwrap()
            .remove("games.bin")
            .unwrap()
            .to_vec();
        // With no optional fields, the row ends: component count, provenance set id, tag set id.
        let tail = games.len() - 3;
        assert_eq!(&games[tail..], &[1, 0, 0]);
        for set_offset in [1, 2] {
            let mut corrupt = games.clone();
            corrupt[tail + set_offset] = 9;
            let corrupt = replace_member(&encoded, "games.bin", &corrupt);
            let error = ArtifactPack::parse(&corrupt).unwrap_err().to_string();
            assert!(error.contains("set id is out of range"), "{error}");
        }
    }

    #[test]
    fn hex_lower_writes_every_nibble_in_order() {
        assert_eq!(hex_lower(&[]), "");
        assert_eq!(hex_lower(&[0x00, 0x0f, 0xa5, 0xff]), "000fa5ff");
        assert_eq!(hex_lower(&[0x12, 0x34, 0xab, 0xcd]), "1234abcd");
    }

    #[test]
    fn hex_matches_compares_every_nibble_and_the_length() {
        let digest = [0x12u8, 0xab, 0x0f];
        assert!(hex_matches(Some(&digest), "12ab0f"));
        assert!(!hex_matches(Some(&digest), "12ab0e"));
        assert!(!hex_matches(Some(&digest), "02ab0f"));
        assert!(!hex_matches(Some(&digest), "13ab0f"));
        assert!(!hex_matches(Some(&digest), "12bb0f"));
        assert!(!hex_matches(Some(&digest), "12ab1f"));
        assert!(!hex_matches(Some(&digest), "12ab"));
        assert!(!hex_matches(Some(&digest), "12ab0f00"));
        assert!(!hex_matches(None::<&[u8; 3]>, "12ab0f"));
    }

    #[test]
    fn route_and_matching_routes_use_the_decoded_digests() {
        let first = game();
        let mut second = game();
        second.name = "Second".to_string();
        second.components[0].size = 8;
        second.components[0].crc32 = Some("11223344".to_string());
        second.components[0].md5 = Some("00112233445566778899aabbccddeeff".to_string());
        second.components[0].sha1 = Some("0123456789abcdef0123456789abcdef01234567".to_string());
        second.components[0].sha256 = None;
        // A hash row without a crc32 cannot be routed; its other digests
        // still have to decode from the right offsets.
        let mut third = game();
        third.name = "Third".to_string();
        third.components[0].size = 12;
        third.components[0].crc32 = None;
        third.components[0].md5 = Some("ffeeddccbbaa99887766554433221100".to_string());
        third.components[0].sha1 = None;
        third.components[0].sha256 =
            Some("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff".to_string());
        third.components[0].discriminating = false;
        let bytes = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![first.clone(), second.clone(), third.clone()],
        )
        .expect("pack encodes");
        let pack = ArtifactPack::parse(&bytes).expect("pack parses");
        let games = pack.games();
        assert_eq!(games.len(), 3);
        for (decoded, expected) in games.iter().zip([&first, &second, &third]) {
            assert_eq!(decoded.name, expected.name);
            let (got, want) = (&decoded.components[0], &expected.components[0]);
            assert_eq!(got.size, want.size);
            assert_eq!(got.crc32, want.crc32);
            assert_eq!(got.md5, want.md5);
            assert_eq!(got.sha1, want.sha1);
            assert_eq!(got.sha256, want.sha256);
            assert_eq!(got.hash_scope, "full_file");
        }

        assert_eq!(pack.route("aabbccdd", 4).unwrap(), vec![(0, 0)]);
        assert_eq!(pack.route("AABBCCDD", 4).unwrap(), vec![(0, 0)]);
        assert_eq!(pack.route("11223344", 8).unwrap(), vec![(1, 0)]);
        assert!(pack.route("aabbccdd", 8).unwrap().is_empty());
        assert!(pack.route("11223344", 4).unwrap().is_empty());
        assert!(pack.route("aabbccde", 4).unwrap().is_empty());
        assert!(pack.route("aabbcc", 4).is_err());

        assert_eq!(
            pack.matching_routes(Some("AABBCCDD"), None, None),
            vec![(4, "aabbccdd".to_string())]
        );
        assert_eq!(
            pack.matching_routes(None, Some("00112233445566778899AABBCCDDEEFF"), None),
            vec![(8, "11223344".to_string())]
        );
        assert_eq!(
            pack.matching_routes(None, None, Some("da39a3ee5e6b4b0d3255bfef95601890afd80709")),
            vec![(4, "aabbccdd".to_string())]
        );
        assert_eq!(
            pack.matching_routes(
                Some("aabbccdd"),
                Some("00112233445566778899aabbccddeeff"),
                None
            ),
            vec![(4, "aabbccdd".to_string()), (8, "11223344".to_string())]
        );
        assert!(
            pack.matching_routes(None, Some("ffeeddccbbaa99887766554433221100"), None)
                .is_empty()
        );
        assert!(
            pack.matching_routes(Some("aabbccdf"), None, None)
                .is_empty()
        );
    }

    #[test]
    fn alternate_names_round_trip_and_cost_nothing_when_unused() {
        let plain = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![game()],
        )
        .expect("pack encodes");

        let mut named = game();
        named.alternate_names = vec!["Example (U) [!]".to_string(), "Example (U) [!]".to_string()];
        let with_names = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![named],
        )
        .expect("pack encodes");

        // A pack whose games carry no alternate name keeps the bytes it had
        // before the member existed.
        assert!(with_names.len() > plain.len());
        assert!(
            ArtifactPack::parse(&plain)
                .expect("plain pack parses")
                .games()[0]
                .alternate_names
                .is_empty()
        );
        assert_eq!(
            ArtifactPack::parse(&with_names)
                .expect("named pack parses")
                .games()[0]
                .alternate_names,
            ["Example (U) [!]"]
        );
    }

    #[test]
    fn rejects_wrong_pack_invariants_and_truncation() {
        let mut wrong = game();
        wrong.platform = "Other".to_string();
        assert!(
            encode(
                "Test",
                IdentifySource::Redump,
                "test-v1",
                &json!([]),
                vec![wrong]
            )
            .unwrap_err()
            .to_string()
            .contains("does not match")
        );

        let mut bytes = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![game()],
        )
        .expect("pack encodes");
        bytes.pop();
        assert!(
            ArtifactPack::parse(&bytes)
                .unwrap_err()
                .to_string()
                .contains("bounds")
        );
    }

    #[test]
    fn rejects_missing_eligible_routes() {
        let bytes = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![game()],
        )
        .expect("pack encodes");
        let corrupt = replace_member(&bytes, "routes.bin", b"RWR5\x01\x00");
        assert!(
            ArtifactPack::parse(&corrupt)
                .unwrap_err()
                .to_string()
                .contains("do not cover")
        );
    }

    #[test]
    fn rejects_noncanonical_and_overflowing_varints() {
        assert!(
            Cursor::new(b"RWS5\x01\x80\x00", b"RWS5")
                .unwrap()
                .var()
                .unwrap_err()
                .to_string()
                .contains("not canonical")
        );
        assert!(
            Cursor::new(b"RWS5\x01\xff\xff\xff\xff\xff\xff\xff\xff\xff\x02", b"RWS5")
                .unwrap()
                .var()
                .unwrap_err()
                .to_string()
                .contains("overflows")
        );
    }

    fn owner_component() -> PackComponent {
        PackComponent {
            role: PackComponentRole::PrimaryPayload,
            ordinal: 0,
            hash_scope: "full_file".to_string(),
            filename: None,
            size: 1,
            crc32: None,
            md5: None,
            sha1: None,
            sha256: None,
            required: true,
            discriminating: true,
            track: None,
            session: None,
        }
    }

    fn owner_hash(size: u64) -> Hash {
        Hash {
            size,
            scope: Scope::FullFile,
            crc32: Some([0, 0, 0, 1]),
            md5: None,
            sha1: None,
            sha256: None,
        }
    }

    fn owner_error(
        owners: &[Vec<u32>],
        component_count: usize,
        component_hashes: &[u32],
        hashes: &[Hash],
    ) -> String {
        let components = vec![owner_component(); component_count];
        validate_owners(owners, &components, component_hashes, hashes)
            .expect_err("owners must be rejected")
            .to_string()
    }

    #[test]
    fn validate_owners_accepts_matching_cover() {
        let hashes = [owner_hash(1), owner_hash(2)];
        let components = vec![owner_component(); 2];
        validate_owners(&[vec![0], vec![1]], &components, &[0, 1], &hashes)
            .expect("matching owners are valid");
    }

    #[test]
    fn validate_owners_rejects_owner_with_different_hash() {
        // Component 0 is not claimed twice; only its hash disagrees.
        let hashes = [owner_hash(1), owner_hash(2)];
        let error = owner_error(&[vec![0], vec![]], 1, &[1], &hashes);
        assert!(error.contains("owner mapping is invalid"), "{error}");
    }

    #[test]
    fn validate_owners_rejects_component_claimed_twice() {
        // Both owner lists point at the same hash row, so only the repeat is wrong.
        let hashes = [owner_hash(1)];
        let error = owner_error(&[vec![0, 0]], 1, &[0], &hashes);
        assert!(error.contains("owner mapping is invalid"), "{error}");
    }

    #[test]
    fn validate_owners_rejects_uncovered_component() {
        let hashes = [owner_hash(1)];
        let error = owner_error(&[vec![0]], 2, &[0, 0], &hashes);
        assert!(error.contains("do not cover all components"), "{error}");
    }

    #[test]
    fn validate_owners_matches_a_scope_spelled_as_a_string() {
        // Row 1 stores `full_file` as an `Other` string; it must still match row 0's coded scope.
        let spelled = Hash {
            scope: Scope::Other("full_file".to_owned()),
            ..owner_hash(1)
        };
        let hashes = [owner_hash(1), spelled];
        let components = vec![owner_component(); 1];
        validate_owners(&[vec![0], vec![]], &components, &[1], &hashes)
            .expect("a scope string equal to the coded scope matches it");
    }

    #[test]
    fn validate_owners_rejects_owner_with_different_scope() {
        let track = Hash {
            scope: Scope::TrackFile,
            ..owner_hash(1)
        };
        let hashes = [owner_hash(1), track];
        let error = owner_error(&[vec![0], vec![]], 1, &[1], &hashes);
        assert!(error.contains("owner mapping is invalid"), "{error}");
    }

    #[test]
    fn role_and_upstream_codes_round_trip_every_variant() {
        let roles = [
            (PackComponentRole::PrimaryPayload, 0u8),
            (PackComponentRole::DataTrack, 1),
            (PackComponentRole::AudioTrack, 2),
            (PackComponentRole::ArcadeRom, 3),
            (PackComponentRole::Partition, 4),
            (PackComponentRole::ContentFile, 5),
            (PackComponentRole::DiskSide, 6),
            (PackComponentRole::ChildDisc, 7),
        ];
        for (variant, code) in roles {
            assert_eq!(role(variant), code);
        }
        let upstreams = [
            (UpstreamSource::Libretro, 0u8),
            (UpstreamSource::Redump, 1),
            (UpstreamSource::NoIntro, 2),
            (UpstreamSource::Tosec, 3),
            (UpstreamSource::Mame, 4),
            (UpstreamSource::Fbneo, 5),
            (UpstreamSource::OpenGood, 6),
            (UpstreamSource::Unknown, 255),
        ];
        for (variant, code) in upstreams {
            assert_eq!(upstream(variant), code);
        }

        let games: Vec<PackGame> = roles
            .iter()
            .zip(upstreams.iter())
            .enumerate()
            .map(|(i, (&(comp_role, _), &(src, _)))| {
                let mut g = game();
                g.name = format!("Variant {i}");
                g.upstream_source = src;
                g.components[0].role = comp_role;
                g.components[0].size = 1000 + i as u64;
                g.components[0].crc32 = Some(format!("{:08x}", 0x1000_0000 + i));
                g.components[0].sha1 = None;
                g.components[0].md5 = None;
                g.components[0].sha256 = None;
                g
            })
            .collect();
        let bytes = encode("Test", IdentifySource::Redump, "test-v1", &json!([]), games)
            .expect("variant pack encodes");
        let pack = ArtifactPack::parse(&bytes).expect("variant pack parses");
        for (i, (&(comp_role, _), &(src, _))) in roles.iter().zip(upstreams.iter()).enumerate() {
            let decoded = pack.game(i as u32).expect("decoded game exists");
            assert_eq!(decoded.upstream_source, src);
            assert_eq!(decoded.components[0].role, comp_role);
        }
    }

    #[test]
    fn cursor_and_strings_enforce_varint_count_string_and_trailing_bounds() {
        // u64::MAX encodes as 9 bytes of 0xff followed by 0x01 (shift 63, x == 1).
        let mut max_var = b"RWS5\x01".to_vec();
        max_var.extend_from_slice(&[0xff; 9]);
        max_var.push(0x01);
        let mut cursor = Cursor::new(&max_var, b"RWS5").unwrap();
        assert_eq!(cursor.var().unwrap(), u64::MAX);
        cursor.finish().unwrap();

        // Trailing bytes are rejected by finish().
        let trailing = b"RWS5\x01\x00\x99";
        let mut trailing_cursor = Cursor::new(trailing, b"RWS5").unwrap();
        assert_eq!(trailing_cursor.var().unwrap(), 0);
        assert!(
            trailing_cursor
                .finish()
                .unwrap_err()
                .to_string()
                .contains("trailing")
        );

        // Count at MAX_COUNT is accepted; MAX_COUNT + 1 is rejected.
        let mut at_max_count = b"RWS5\x01".to_vec();
        at_max_count.extend_from_slice(&enc(MAX_COUNT as u64));
        assert_eq!(
            Cursor::new(&at_max_count, b"RWS5")
                .unwrap()
                .count()
                .unwrap(),
            MAX_COUNT
        );
        let mut over_max_count = b"RWS5\x01".to_vec();
        over_max_count.extend_from_slice(&enc((MAX_COUNT + 1) as u64));
        assert!(
            Cursor::new(&over_max_count, b"RWS5")
                .unwrap()
                .count()
                .unwrap_err()
                .to_string()
                .contains("exceeds limit")
        );

        // String length at MAX_STRING parses; MAX_STRING + 1 is rejected.
        let mut at_max_str = b"RWS5\x01\x01".to_vec();
        at_max_str.extend_from_slice(&enc(MAX_STRING as u64));
        at_max_str.extend(std::iter::repeat_n(b'a', MAX_STRING));
        assert_eq!(
            Strings::parse(&at_max_str).unwrap().values[0].len(),
            MAX_STRING
        );

        let mut over_max_str = b"RWS5\x01\x01".to_vec();
        over_max_str.extend_from_slice(&enc((MAX_STRING + 1) as u64));
        assert!(
            Strings::parse(&over_max_str)
                .err()
                .expect("oversized string must fail")
                .to_string()
                .contains("too long")
        );
    }

    #[test]
    fn parse_components_and_owners_enforce_presence_flags_and_ascending_ids() {
        let mut strings_bytes = b"RWS5\x01\x01".to_vec();
        strings_bytes.extend_from_slice(&enc(5));
        strings_bytes.extend_from_slice(b"a.bin");
        let strings = Strings::parse(&strings_bytes).unwrap();
        let hashes = [owner_hash(10)];

        // Four components covering filename presence (0/1) and all 4 (required, discriminating) flag pairs.
        let mut comp_bytes = b"RWC5\x01\x04".to_vec();
        for (presence, flags) in [(0u8, 0u8), (1, 1), (0, 2), (1, 3)] {
            comp_bytes.push(0); // hash id 0
            comp_bytes.push(presence);
            if presence & 1 != 0 {
                comp_bytes.push(0); // string id 0
            }
            comp_bytes.push(0); // PrimaryPayload
            comp_bytes.push(flags);
        }
        let (comps, _) = parse_components(&comp_bytes, &hashes, &strings).unwrap();
        assert_eq!(comps[0].filename, None);
        assert!(!comps[0].required && !comps[0].discriminating);
        assert_eq!(comps[1].filename.as_deref(), Some("a.bin"));
        assert!(comps[1].required && !comps[1].discriminating);
        assert_eq!(comps[2].filename, None);
        assert!(!comps[2].required && comps[2].discriminating);
        assert_eq!(comps[3].filename.as_deref(), Some("a.bin"));
        assert!(comps[3].required && comps[3].discriminating);

        // Multi-owner ascending deltas: first id = 1, second delta = 2 -> [1, 3] within components = 4.
        let ok_owners = b"RWO5\x01\x01\x02\x01\x02";
        assert_eq!(parse_owners(ok_owners, 1, 4).unwrap(), vec![vec![1, 3]]);

        // Zero delta on second entry (id == last) is not ascending and must fail.
        let dup_owners = b"RWO5\x01\x01\x02\x01\x00";
        assert!(
            parse_owners(dup_owners, 1, 4)
                .unwrap_err()
                .to_string()
                .contains("not ascending")
        );

        // Owner id equal to component count is out of range.
        let oob_owners = b"RWO5\x01\x01\x01\x04";
        assert!(
            parse_owners(oob_owners, 1, 4)
                .unwrap_err()
                .to_string()
                .contains("not ascending")
        );
    }

    #[test]
    fn real_artifact_pack_routes_second_game_through_artifact_match() {
        use crate::artifact_match::{
            ArtifactFingerprint, ArtifactMatchQuality, ArtifactMatchStatus, match_artifact,
        };

        let first = game();
        let mut second = game();
        second.name = "Second Game".to_string();
        second.components[0].size = 2048;
        second.components[0].crc32 = Some("22222222".to_string());
        second.components[0].sha1 = None;
        second.components[0].md5 = None;
        second.components[0].sha256 = None;
        let bytes = encode(
            "Test",
            IdentifySource::Redump,
            "test-v1",
            &json!([]),
            vec![first, second],
        )
        .expect("pack encodes");
        let pack = ArtifactPack::parse(&bytes).expect("pack parses");
        let outcome = match_artifact(
            &pack,
            &ArtifactFingerprint::from_single_blob(2048, Some("22222222"), None, None),
        )
        .expect("match succeeds");
        assert_eq!(outcome.status, ArtifactMatchStatus::Matched);
        assert_eq!(outcome.quality, Some(ArtifactMatchQuality::Exact));
        assert_eq!(outcome.matches.len(), 1);
        assert_eq!(outcome.matches[0].name, "Second Game");
    }

    #[test]
    fn hash_scopes_encode_as_their_own_byte_and_only_other_scopes_carry_a_string_id() {
        let key = |size: u64, scope: &str| -> HashKey {
            (
                size,
                scope.to_string(),
                Some("00000001".to_string()),
                None,
                None,
                None,
            )
        };
        let mut hashes = HashIds::new();
        hashes.insert(key(1, "full_file"), 0);
        hashes.insert(key(3, "track_file"), 1);
        hashes.insert(key(3, "zone"), 2);
        let strings = BTreeMap::from([("zone".to_string(), 7u32)]);
        assert_eq!(
            encode_hashes(&hashes, &strings),
            [
                b"RWH5\x01".as_slice(),
                &[3],
                &[1, 0, 1, 0, 0, 0, 1],
                &[2, 1, 1, 0, 0, 0, 1],
                &[0, 255, 7, 1, 0, 0, 0, 1],
            ]
            .concat()
        );
    }
}
