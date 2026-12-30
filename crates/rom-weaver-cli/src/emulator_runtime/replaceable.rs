//! Which files in a runtime directory may be deleted to install a runtime there.

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

use rom_weaver_core::{IoOp, IoResultExt, Result};

use super::{Manifest, invalid, read_manifest};

/// The license files a runtime pack puts in `licenses/`, which its manifest does not list.
pub(super) const FRONTEND_LICENSES: [&str; 2] = ["RetroArch-COPYING", "FCEUmm-Copying"];

/// The license files a pack puts in `licenses/<core id>/`, from
/// `scripts/emulator-runtime/sources.json`.
pub(super) const CORE_LICENSES: &[(&str, &[&str])] = &[
    ("gambatte", &["COPYING"]),
    ("mgba", &["LICENSE"]),
    ("snes9x", &["LICENSE", "filter/snes_ntsc-license.txt"]),
    ("genesis_plus_gx", &["LICENSE.txt"]),
    ("handy", &["lynx/license.txt"]),
    ("prosystem", &["License.txt", "bupboop/License.txt"]),
    ("smsplus", &["docs/license"]),
    ("pcsx_rearmed", &["COPYING", "frontend/libpicofe/README"]),
    ("melonds", &["LICENSE"]),
    (
        "mupen64plus_next",
        &[
            "LICENSE",
            "GLideN64/LICENSE",
            "mupen64plus-core/LICENSES",
            "mupen64plus-rsp-cxd4/COPYING",
            "mupen64plus-rsp-hle/LICENSES",
            "mupen64plus-rsp-paraLLEl/LICENSE",
            "mupen64plus-rsp-paraLLEl/LICENSE.LESSER",
            "mupen64plus-rsp-paraLLEl/LICENSE.MIT",
        ],
    ),
    (
        "ppsspp",
        &[
            "LICENSE.TXT",
            "ext/armips/LICENSE.txt",
            "ext/glslang/LICENSE.txt",
            "ext/SPIRV-Cross/LICENSE",
            "ext/cpu_features/LICENSE",
            "ext/rcheevos/LICENSE",
            "ext/libchdr/LICENSE.txt",
            "ext/lua/README.md",
            "ext/miniupnp/LICENSE",
            "ext/zstd/LICENSE",
            "ext/aemu_postoffice/gpl-3.0.txt",
            "ext/OpenXR-SDK/LICENSE",
            "ext/rapidjson/license.txt",
            "ffmpeg/LICENSE.md",
            "ffmpeg/COPYING.LGPLv2.1",
        ],
    ),
    ("yabause", &["yabause/COPYING"]),
    ("beetle_pce_fast", &["COPYING"]),
    ("beetle_supergrafx", &["COPYING"]),
    ("beetle_vb", &["COPYING"]),
    ("beetle_ngp", &["COPYING"]),
    ("stella", &["License.txt"]),
    ("beetle_wswan", &["COPYING"]),
    ("pokemini", &["LICENSE"]),
    (
        "picodrive",
        &[
            "COPYING",
            "cpu/cyclone/License-GPLv2.txt",
            "cpu/cyclone/License.txt",
            "pico/cd/libchdr/LICENSE.txt",
            "pico/cd/libchdr/deps/lzma-24.05/LICENSE",
            "pico/cd/libchdr/deps/zlib-1.3.1/LICENSE",
            "pico/cd/libchdr/deps/zstd-1.5.6/COPYING",
            "pico/cd/libchdr/deps/zstd-1.5.6/LICENSE",
            "pico/sound/emu2413/LICENSE",
            "platform/common/dr_libs/LICENSE",
            "platform/common/tremor/COPYING",
            "platform/libpicofe/arm/neon_scale_license.txt",
        ],
    ),
    ("azahar", &["LICENSE.txt"]),
];

/// Refuse to replace a directory that [`replacement_refusal`] gives a reason to keep.
pub(super) fn ensure_replaceable(directory: &Path) -> Result<()> {
    match replacement_refusal(directory)? {
        Some(refusal) => Err(invalid(refusal)),
        None => Ok(()),
    }
}

/// Why `directory` is not replaced: it holds a file which is not part of its own runtime. Without
/// a readable manifest no file can be shown to be part of one.
pub(super) fn replacement_refusal(directory: &Path) -> Result<Option<String>> {
    let manifest = read_manifest(directory)
        .ok()
        .filter(|manifest| matches!(manifest.schema_version, 1 | 2));
    let owned = manifest.as_ref().map(runtime_files).unwrap_or_default();
    let Some(foreign) = first_foreign_file(directory, &owned, manifest.is_some())? else {
        return Ok(None);
    };
    let directory = directory.display();
    let foreign = foreign.display();
    Ok(Some(if manifest.is_some() {
        format!(
            "{directory} holds `{foreign}`, which is not part of its emulator runtime, so it is not replaced; move the file or choose another --runtime-dir"
        )
    } else {
        format!(
            "{directory} holds `{foreign}` and has no emulator runtime manifest that can be read, so it is not replaced; delete or move the directory, or choose another --runtime-dir"
        )
    }))
}

/// Whether `path` is `bin/config/<core>/<core>.opt`. On Windows, `test` in releases up to v0.30.0
/// let RetroArch save each core's options there, beside its executable, so these files in a
/// runtime are RetroArch's own and do not stop a reinstall.
fn is_retroarch_core_options(path: &Path) -> bool {
    let core_directory = path.parent();
    core_directory.and_then(Path::parent) == Some(Path::new("bin/config"))
        && path.extension().is_some_and(|extension| extension == "opt")
        && path.file_stem() == core_directory.and_then(Path::file_name)
}

/// The paths, relative to the runtime directory, of the files a pack with this manifest holds.
fn runtime_files(manifest: &Manifest) -> HashSet<PathBuf> {
    let licenses = Path::new("licenses");
    let mut files = HashSet::from([
        PathBuf::from("manifest.json"),
        PathBuf::from(&manifest.retroarch.path),
    ]);
    files.extend(FRONTEND_LICENSES.iter().map(|name| licenses.join(name)));
    files.extend(
        manifest
            .system_files
            .iter()
            .map(|file| PathBuf::from(&file.path)),
    );
    for core in &manifest.cores {
        files.insert(PathBuf::from(&core.path));
        if let Some((id, names)) = CORE_LICENSES.iter().find(|(id, _)| *id == core.id) {
            files.extend(names.iter().map(|name| licenses.join(id).join(name)));
        }
    }
    files
}

/// The first file or symlink under `directory`, in name order, that is not in `owned`. A runtime
/// also keeps its RetroArch core options files. Symlinks are not followed.
fn first_foreign_file(
    directory: &Path,
    owned: &HashSet<PathBuf>,
    is_runtime: bool,
) -> Result<Option<PathBuf>> {
    let mut pending = vec![PathBuf::new()];
    while let Some(relative) = pending.pop() {
        let path = directory.join(&relative);
        let mut entries = fs::read_dir(&path)
            .and_then(Iterator::collect::<std::io::Result<Vec<_>>>)
            .io_op(IoOp::Inspect, &path)?;
        entries.sort_by_key(fs::DirEntry::file_name);
        for entry in entries {
            let child = relative.join(entry.file_name());
            let file_type = entry.file_type()?;
            if file_type.is_dir() {
                pending.push(child);
                continue;
            }
            if file_type.is_file() && entry.file_name() == ".DS_Store" {
                continue;
            }
            let is_retroarch_output =
                is_runtime && file_type.is_file() && is_retroarch_core_options(&child);
            if !owned.contains(&child) && !is_retroarch_output {
                return Ok(Some(child));
            }
        }
    }
    Ok(None)
}
