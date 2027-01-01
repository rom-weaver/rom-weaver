import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { MessageId } from "./catalog.ts";

/**
 * English source messages keyed by stable MessageId. Lingui statically extracts
 * these calls into translation catalogs.
 *
 * App code must use compiled `MESSAGE_CATALOGS`; the macro import resolves only
 * during Babel transforms. Plurals use ICU `{count, plural, ...}` messages.
 */
const MESSAGES: Record<MessageId, MessageDescriptor> = {
  "ui.hero.checksumThesis": msg({ id: "ui.hero.checksumThesis", message: "Calculate file checksums." }),
  "ui.hero.checksumDescription": msg({
    id: "ui.hero.checksumDescription",
    message:
      "Calculate CRC32, MD5, SHA-1, SHA-256, and other file hashes. Compare them with expected checksums. Auto extract opens archives and containers.",
  }),
  "ui.hero.compressThesis": msg({ id: "ui.hero.compressThesis", message: "Compress ROMs and disc images." }),
  "ui.hero.compressDescription": msg({
    id: "ui.hero.compressDescription",
    message:
      "Compress ISO, BIN/CUE, or GDI disc images to CHD, and GameCube or Wii ISO to RVZ. Create Z3DS ROMs, ZIP, or 7z archives.",
  }),
  "ui.compress.drop": msg({ id: "ui.compress.drop", message: "Drop files to compress them" }),
  "ui.compress.tap": msg({ id: "ui.compress.tap", message: "Tap to add files to compress" }),
  "ui.compress.local": msg({
    id: "ui.compress.local",
    message: "Archives and compressed disc images open so you can choose the files inside.",
  }),
  "ui.compress.xisoTrimNotice": msg({
    id: "ui.compress.xisoTrimNotice",
    message: "Compress cannot write XISO images, but Trim can rebuild this Xbox disc image as an XISO.",
  }),
  "ui.compress.xisoTrimAction": msg({ id: "ui.compress.xisoTrimAction", message: "Trim to XISO instead" }),
  "ui.compress.keepPacked": msg({ id: "ui.compress.keepPacked", message: "Keep packed" }),
  "ui.compress.reading": msg({ id: "ui.compress.reading", message: "Reading" }),
  "ui.compress.opening": msg({ id: "ui.compress.opening", message: "Extracting" }),
  "ui.compress.removeFile": msg({ id: "ui.compress.removeFile", message: "Remove {name}" }),
  "ui.compress.addCueSheet": msg({
    id: "ui.compress.addCueSheet",
    message:
      "A lone .bin is one track of a disc. Add its .cue sheet and every track it names. {format} is selected once they are all in.",
  }),
  "ui.compress.running": msg({ id: "ui.compress.running", message: "Compressing files…" }),
  "ui.compress.pbpNeedsDisc": msg({
    id: "ui.compress.pbpNeedsDisc",
    message: "PBP only stores PlayStation 1 CD images, and {name} is not one. Choose another output format.",
  }),
  "ui.compress.rvzNeedsDisc": msg({
    id: "ui.compress.rvzNeedsDisc",
    message: "RVZ only stores GameCube and Wii disc images, and {name} is not one. Choose another output format.",
  }),
  "ui.compress.z3dsNeeds3ds": msg({
    id: "ui.compress.z3dsNeeds3ds",
    message: "Z3DS only stores Nintendo 3DS files, and {name} is not one. Choose another output format.",
  }),
  "ui.confirm.discardCancel": msg({ id: "ui.confirm.discardCancel", message: "Keep editing" }),
  "ui.confirm.discardConfirm": msg({ id: "ui.confirm.discardConfirm", message: "Discard changes" }),
  "ui.confirm.leaveBody": msg({
    id: "ui.confirm.leaveBody",
    message: "Leaving the app may lose your added files and finished output. Open the link anyway?",
  }),
  "ui.confirm.leaveConfirm": msg({ id: "ui.confirm.leaveConfirm", message: "Open link" }),
  "ui.confirm.leaveTitle": msg({ id: "ui.confirm.leaveTitle", message: "Leave and lose work?" }),
  "ui.confirm.reloadConfirm": msg({ id: "ui.confirm.reloadConfirm", message: "Reload now" }),
  "ui.confirm.reloadPlaylist": msg({
    id: "ui.confirm.reloadPlaylist",
    message: "Leaving Make playlist now can leave discs half renamed or lose its ZIP. Leave anyway?",
  }),
  "ui.confirm.reloadTitle": msg({ id: "ui.confirm.reloadTitle", message: "Reload and lose changes?" }),
  "ui.confirm.reloadWork": msg({
    id: "ui.confirm.reloadWork",
    message: "This removes the files, changes, and results you have open. Your saved settings are kept.",
  }),
  "ui.confirm.resetBody": msg({
    id: "ui.confirm.resetBody",
    message: "This removes the files and results in every tool. Your saved settings are kept.",
  }),
  "ui.confirm.resetTitle": msg({ id: "ui.confirm.resetTitle", message: "Clear everything?" }),
  "ui.confirm.stay": msg({ id: "ui.confirm.stay", message: "Stay here" }),
  "ui.workflow.startOver": msg({ id: "ui.workflow.startOver", message: "Clear and start over" }),
  "ui.workflow.startOverBody": msg({
    id: "ui.workflow.startOverBody",
    message: "This removes the files and results on this page. Your saved settings and other tabs are kept.",
  }),
  "ui.workflow.startOverTitle": msg({ id: "ui.workflow.startOverTitle", message: "Clear this page?" }),
  "ui.compress.run": msg({ id: "ui.compress.run", message: "Compress" }),
  "ui.compress.runDownload": msg({ id: "ui.compress.runDownload", message: "Compress & download" }),
  "ui.hero.convertThesis": msg({ id: "ui.hero.convertThesis", message: "Convert ROMs and disc images in one step." }),
  "ui.hero.convertDescription": msg({
    id: "ui.hero.convertDescription",
    message:
      "Compress ISO, BIN/CUE, or GDI to CHD, GameCube or Wii ISO to RVZ, and 3DS ROMs to Z3DS. Turn CHD, RVZ, Z3DS, and archives back into raw files.",
  }),
  "ui.convert.modeLabel": msg({ id: "ui.convert.modeLabel", message: "What to convert" }),
  "ui.convert.modeFiles": msg({ id: "ui.convert.modeFiles", message: "ROMs and files" }),
  "ui.convert.modeSaves": msg({ id: "ui.convert.modeSaves", message: "Saves" }),
  "ui.convert.drop": msg({ id: "ui.convert.drop", message: "Drop a ROM or disc image to convert it" }),
  "ui.convert.tap": msg({ id: "ui.convert.tap", message: "Tap to add a ROM or disc image to convert" }),
  "ui.convert.local": msg({
    id: "ui.convert.local",
    message: "Raw files compress to the format you pick. Compressed files and archives extract to raw files.",
  }),
  "ui.convert.raw": msg({ id: "ui.convert.raw", message: "Raw / extracted" }),
  "ui.convert.running": msg({ id: "ui.convert.running", message: "Converting…" }),
  "ui.convert.patchNotice": msg({
    id: "ui.convert.patchNotice",
    message: "Changing a patch's format needs the original ROM. Add both in Create, then pick the new format.",
  }),
  "ui.convert.patchAction": msg({ id: "ui.convert.patchAction", message: "Open in Create" }),
  "ui.convert.run": msg({ id: "ui.convert.run", message: "Convert" }),
  "ui.convert.runDownload": msg({ id: "ui.convert.runDownload", message: "Convert & download" }),
  "ui.selection.selectAll": msg({ id: "ui.selection.selectAll", message: "Select all" }),
  "ui.selection.clearAll": msg({ id: "ui.selection.clearAll", message: "Clear all" }),
  "ui.selection.count": msg({ id: "ui.selection.count", message: "{selected} of {total} selected" }),
  "ui.selection.addSelected": msg({ id: "ui.selection.addSelected", message: "Add {count} selected" }),
  "ui.extract.archive": msg({ id: "ui.extract.archive", message: "Archive" }),
  "ui.extract.replaceFile": msg({ id: "ui.extract.replaceFile", message: "Replace the file" }),
  "ui.extract.drop": msg({ id: "ui.extract.drop", message: "Drop an archive or disc image to extract it" }),
  "ui.extract.tap": msg({ id: "ui.extract.tap", message: "Tap to add an archive or disc image" }),
  "ui.extract.local": msg({
    id: "ui.extract.local",
    message:
      "For NFS, select the hif_*.nfs parts and htk.bin together. For a split WBFS, select the .wbfs and every .wbf1, .wbf2, ... part together.",
  }),
  "ui.convert.usedGdi": msg({
    id: "ui.convert.usedGdi",
    message: "Used {gdi} instead of {cue} to keep the track positions.",
  }),
  "ui.extract.skipped": msg({
    id: "ui.extract.skipped",
    message:
      "Extract opens one archive per run: only {used} was used; {skipped} {count, plural, one {was} other {were}} skipped.",
  }),
  "ui.extract.extracting": msg({ id: "ui.extract.extracting", message: "Extracting {name}…" }),
  "ui.extract.nested": msg({ id: "ui.extract.nested", message: "Checking for archives inside {name}…" }),
  "ui.extract.readingTracks": msg({ id: "ui.extract.readingTracks", message: "Reading the tracks in {name}…" }),
  "ui.extract.creatingZip": msg({ id: "ui.extract.creatingZip", message: "Creating {name}…" }),
  "ui.extract.unavailable": msg({
    id: "ui.extract.unavailable",
    message: "Extraction is not available in this browser.",
  }),
  "ui.extract.readUnavailable": msg({
    id: "ui.extract.readUnavailable",
    message: "Reading files is not available in this browser.",
  }),
  "ui.extract.zipUnavailable": msg({
    id: "ui.extract.zipUnavailable",
    message: "ZIP downloads are not available in this browser.",
  }),
  "ui.extract.zipNotCreated": msg({ id: "ui.extract.zipNotCreated", message: "The ZIP file was not created." }),
  "ui.extract.waitForDownload": msg({
    id: "ui.extract.waitForDownload",
    message: "Wait for the download to finish, then add the file again.",
  }),
  "ui.extract.cancelled": msg({
    id: "ui.extract.cancelled",
    message: "Extraction cancelled. Choose Extract again to pick a track layout.",
  }),
  "ui.extract.ciaUseConvert": msg({
    id: "ui.extract.ciaUseConvert",
    message: "{name} is a Nintendo 3DS package, not an archive. Convert turns it into a CCI cartridge image.",
  }),
  "ui.extract.openInConvert": msg({ id: "ui.extract.openInConvert", message: "Open in Convert" }),
  "ui.extract.ciaEncrypted": msg({
    id: "ui.extract.ciaEncrypted",
    message: "{name} is encrypted, and ROM Weaver has no console keys. Decrypt it first, then convert it.",
  }),
  "ui.extract.ciaUnsupportedTitle": msg({
    id: "ui.extract.ciaUnsupportedTitle",
    message:
      "{name} is an update, downloadable content, or a system title. Only games, demos, and homebrew convert to CCI.",
  }),
  "ui.extract.noContainer": msg({
    id: "ui.extract.noContainer",
    message: "{name} is not an archive or disc image that Extract can open.",
  }),
  "ui.extract.wbfsShort": msg({
    id: "ui.extract.wbfsShort",
    message:
      "{name} is shorter than its WBFS header says. If it is split, add it together with every .wbf1, .wbf2, ... part; otherwise the file is incomplete.",
  }),
  "ui.extract.wbfsLong": msg({
    id: "ui.extract.wbfsLong",
    message:
      "{name} and its parts are longer than its WBFS header says. Remove any .wbf part that does not belong to this set.",
  }),
  "ui.extract.fileCount": msg({
    id: "ui.extract.fileCount",
    message: "{count, plural, one {# file} other {# files}}",
  }),
  "ui.extract.selectFiles": msg({
    id: "ui.extract.selectFiles",
    message:
      "Select the files to download. Several files download together as one ZIP. The files stay in this browser until you add another file or leave this page.",
  }),
  "ui.extract.downloadFiles": msg({
    id: "ui.extract.downloadFiles",
    message: "{count, plural, one {Download # file} other {Download # files as ZIP}}",
  }),
  "ui.extract.zipReady": msg({
    id: "ui.extract.zipReady",
    message: "{name} is ready. If it did not download, select the download button.",
  }),
  "ui.extract.downloadZip": msg({ id: "ui.extract.downloadZip", message: "Download {name}" }),
  "ui.extract.again": msg({ id: "ui.extract.again", message: "Extract again" }),
  "ui.disc.split": msg({ id: "ui.disc.split", message: "Split BIN by track" }),
  "ui.disc.binChip": msg({ id: "ui.disc.binChip", message: "BIN" }),
  "ui.disc.chipMerged": msg({ id: "ui.disc.chipMerged", message: "merged" }),
  "ui.disc.chipSplit": msg({ id: "ui.disc.chipSplit", message: "split" }),
  "ui.disc.title": msg({
    id: "ui.disc.title",
    message: "{count, plural, one {Disc · # track · {size}} other {Disc · # tracks · {size}}}",
  }),
  "ui.disc.ps1Title": msg({
    id: "ui.disc.ps1Title",
    message: "{count, plural, one {PS1 disc · # track · {size}} other {PS1 disc · # tracks · {size}}}",
  }),
  "ui.disc.dreamcastTitle": msg({
    id: "ui.disc.dreamcastTitle",
    message: "{count, plural, one {Dreamcast disc · # track · {size}} other {Dreamcast disc · # tracks · {size}}}",
  }),
  "ui.disc.track": msg({ id: "ui.disc.track", message: "Track {number}" }),
  "ui.disc.data": msg({ id: "ui.disc.data", message: "Data" }),
  "ui.disc.audio": msg({ id: "ui.disc.audio", message: "Audio" }),
  "ui.disc.missing": msg({ id: "ui.disc.missing", message: "missing" }),
  "ui.disc.bins": msg({ id: "ui.disc.bins", message: "{count, plural, one {# BIN} other {# BINs}}" }),
  "ui.disc.fromCue": msg({
    id: "ui.disc.fromCue",
    message: "{count, plural, one {From CUE + # BIN} other {From CUE + # BINs}}",
  }),
  "ui.disc.fromGdi": msg({
    id: "ui.disc.fromGdi",
    message: "{count, plural, one {From GDI + # track file} other {From GDI + # track files}}",
  }),
  "ui.disc.fromPartial": msg({ id: "ui.disc.fromPartial", message: "From CUE + {present} of {count} BINs" }),
  "ui.disc.fromPrefix": msg({ id: "ui.disc.fromPrefix", message: "From " }),
  "ui.disc.fromFile": msg({ id: "ui.disc.fromFile", message: "From {name}" }),
  "ui.disc.fromArchive": msg({ id: "ui.disc.fromArchive", message: "From {name}: {source}" }),
  "ui.disc.missingCount": msg({
    id: "ui.disc.missingCount",
    message: "{count, plural, one {# file is missing.} other {# files are missing.}}",
  }),
  "ui.disc.add": msg({ id: "ui.disc.add", message: "Add {names}." }),
  "ui.disc.binFile": msg({ id: "ui.disc.binFile", message: "BIN file · {size}" }),
  "ui.disc.noCue": msg({ id: "ui.disc.noCue", message: "No CUE" }),
  "ui.disc.addCue": msg({ id: "ui.disc.addCue", message: "Add the CUE that goes with this BIN." }),
  "ui.disc.cueSays": msg({ id: "ui.disc.cueSays", message: "It says where each track starts." }),
  "ui.disc.flow": msg({ id: "ui.disc.flow", message: "{input} in, {output} out." }),
  "ui.disc.unchanged": msg({ id: "ui.disc.unchanged", message: "Unchanged." }),
  "ui.disc.needsTracks": msg({ id: "ui.disc.needsTracks", message: "Needs every track first." }),
  "ui.disc.needsCue": msg({ id: "ui.disc.needsCue", message: "Needs the CUE first." }),
  "ui.disc.dreamcastWarning": msg({
    id: "ui.disc.dreamcastWarning",
    message: "Some Dreamcast emulators may only load a GDI with one file per track. Turn Split on for that.",
  }),
  "ui.disc.noIndexWarning": msg({
    id: "ui.disc.noIndexWarning",
    message: "This CUE doesn’t mark where the audio gap starts.",
  }),
  "ui.disc.noIndexDetail": msg({
    id: "ui.disc.noIndexDetail",
    message: "Each gap stays at the end of the track before it, so the split BINs may not match Redump checksums.",
  }),
  "ui.disc.patchNote": msg({
    id: "ui.disc.patchNote",
    message: "The patch is applied to the layout it was made for. The switch only sets what you save.",
  }),
  "ui.disc.youllGet": msg({ id: "ui.disc.youllGet", message: "You’ll get" }),
  "ui.disc.holds": msg({ id: "ui.disc.holds", message: "holds CUE + {bins}" }),
  "ui.disc.noSwitchChd": msg({
    id: "ui.disc.noSwitchChd",
    message: "A CHD has no BIN files, so there is no split switch.",
  }),
  "ui.disc.noSwitchPbp": msg({
    id: "ui.disc.noSwitchPbp",
    message: "A PBP has no separate BIN files, so there is no split switch.",
  }),
  "ui.disc.compressed": msg({ id: "ui.disc.compressed", message: "compressed" }),
  "ui.drop.inputHandling": msg({ id: "ui.drop.inputHandling", message: "How files are opened" }),
  "ui.drop.inputs": msg({ id: "ui.drop.inputs", message: "Inputs" }),
  "ui.identifyDrawer.archiveMember": msg({ id: "ui.identifyDrawer.archiveMember", message: "Archive member" }),
  "ui.identifyDrawer.candidates": msg({ id: "ui.identifyDrawer.candidates", message: "Possible matches" }),
  "ui.identifyDrawer.components": msg({ id: "ui.identifyDrawer.components", message: "Components" }),
  "ui.identifyDrawer.condition.database_required": msg({
    id: "ui.identifyDrawer.condition.database_required",
    message: "Database required",
  }),
  "ui.identifyDrawer.condition.unsupported_media_profile": msg({
    id: "ui.identifyDrawer.condition.unsupported_media_profile",
    message: "Disc layout can't be matched",
  }),
  "ui.identifyDrawer.copyName": msg({ id: "ui.identifyDrawer.copyName", message: "Copy name {name}" }),
  "ui.identifyDrawer.database": msg({ id: "ui.identifyDrawer.database", message: "Database" }),
  "ui.identifyDrawer.disc": msg({ id: "ui.identifyDrawer.disc", message: "Disc" }),
  "ui.identifyDrawer.discNumber": msg({ id: "ui.identifyDrawer.discNumber", message: "Disc {n}" }),
  "ui.identifyDrawer.dumpStatus": msg({ id: "ui.identifyDrawer.dumpStatus", message: "Dump status" }),
  "ui.identify.hackLinks": msg({ id: "ui.identify.hackLinks", message: "ROM hack websites" }),
  "ui.identify.hackSearch": msg({ id: "ui.identify.hackSearch", message: "Search for ROM hacks" }),
  "ui.identifyDrawer.evidence": msg({ id: "ui.identifyDrawer.evidence", message: "Evidence" }),
  "ui.identifyDrawer.identify": msg({ id: "ui.identifyDrawer.identify", message: "Identify" }),
  "ui.identifyDrawer.identifying": msg({ id: "ui.identifyDrawer.identifying", message: "Identifying…" }),
  "ui.identifyDrawer.language": msg({ id: "ui.identifyDrawer.language", message: "Language" }),
  "ui.identifyDrawer.layoutDiffers": msg({ id: "ui.identifyDrawer.layoutDiffers", message: "layout differs" }),
  "ui.identifyDrawer.legacyVariant": msg({ id: "ui.identifyDrawer.legacyVariant", message: "Legacy variant" }),
  "ui.identifyDrawer.matchedBy": msg({ id: "ui.identifyDrawer.matchedBy", message: "Matched by" }),
  "ui.identifyDrawer.missing": msg({ id: "ui.identifyDrawer.missing", message: "Missing" }),
  "ui.identifyDrawer.names": msg({ id: "ui.identifyDrawer.names", message: "Names" }),
  "ui.identifyDrawer.pending": msg({
    id: "ui.identifyDrawer.pending",
    message: "Looking this ROM up in the title database. The rows below fill in once its checksums land.",
  }),
  "ui.identifyDrawer.platform": msg({ id: "ui.identifyDrawer.platform", message: "Platform" }),
  "ui.identifyDrawer.platformCandidates": msg({
    id: "ui.identifyDrawer.platformCandidates",
    message: "Platform candidates",
  }),
  "ui.identifyDrawer.quality": msg({ id: "ui.identifyDrawer.quality", message: "Match" }),
  "ui.identifyDrawer.quality.exact": msg({ id: "ui.identifyDrawer.quality.exact", message: "Exact match" }),
  "ui.identifyDrawer.quality.metadata_only": msg({
    id: "ui.identifyDrawer.quality.metadata_only",
    message: "Metadata only",
  }),
  "ui.identifyDrawer.quality.partial": msg({ id: "ui.identifyDrawer.quality.partial", message: "Partial match" }),
  "ui.identifyDrawer.region": msg({ id: "ui.identifyDrawer.region", message: "Region" }),
  "ui.identifyDrawer.revision": msg({ id: "ui.identifyDrawer.revision", message: "Revision" }),
  "ui.identifyDrawer.source": msg({ id: "ui.identifyDrawer.source", message: "Source" }),
  "ui.identifyDrawer.standard": msg({ id: "ui.identifyDrawer.standard", message: "Standard" }),
  "ui.identifyDrawer.system": msg({ id: "ui.identifyDrawer.system", message: "System" }),
  "ui.identifyDrawer.unexpected": msg({ id: "ui.identifyDrawer.unexpected", message: "Unexpected" }),
  "ui.identifyDrawer.unidentified": msg({ id: "ui.identifyDrawer.unidentified", message: "ROM not identified" }),
  "ui.identifyDrawer.unsupported": msg({
    id: "ui.identifyDrawer.unsupported",
    message: "The identification data does not support this input.",
  }),
  "ui.identifyDrawer.variant": msg({ id: "ui.identifyDrawer.variant", message: "Variant" }),
  "ui.identifyDrawer.variantClass": msg({ id: "ui.identifyDrawer.variantClass", message: "Variant class" }),
  "ui.output.doubledExtension.after": msg({
    id: "ui.output.doubledExtension.after",
    message: ", an output extension. The format selector adds the extension; remove it to avoid a doubled name.",
  }),
  "ui.output.doubledExtension.before": msg({ id: "ui.output.doubledExtension.before", message: "The name ends in" }),
  "ui.output.extensionMismatch": msg({
    id: "ui.output.extensionMismatch",
    message: "The name ends in .{extension}, but the output is .{expected}.",
  }),
  "ui.output.filename": msg({ id: "ui.output.filename", message: "Output filename" }),
  "ui.output.format": msg({ id: "ui.output.format", message: "Output format" }),
  "ui.output.nameFromIdentified": msg({ id: "ui.output.nameFromIdentified", message: "Name from identified title" }),
  "ui.output.notSaved": msg({
    id: "ui.output.notSaved",
    message: "These choices are not saved. Change your defaults in Settings.",
  }),
  "ui.output.options": msg({ id: "ui.output.options", message: "Options" }),
  "ui.output.profile": msg({ id: "ui.output.profile", message: "Profile" }),
  "ui.output.showDetails": msg({ id: "ui.output.showDetails", message: "Show {label} details" }),
  "ui.settings.aboutField": msg({ id: "ui.settings.aboutField", message: "About {label}" }),
  "ui.output.standard": msg({ id: "ui.output.standard", message: "Standard" }),
  "ui.output.type": msg({ id: "ui.output.type", message: "Type" }),
  "ui.patch.headerAuto": msg({ id: "ui.patch.headerAuto", message: "Automatic" }),
  "ui.patch.headerAutoResolved": msg({ id: "ui.patch.headerAutoResolved", message: "Automatic ({mode})" }),
  "ui.patch.headerMode.keep": msg({ id: "ui.patch.headerMode.keep", message: "keep" }),
  "ui.patch.headerMode.strip": msg({ id: "ui.patch.headerMode.strip", message: "strip" }),
  "ui.sourceInfo.checksum": msg({ id: "ui.sourceInfo.checksum", message: "CHECKSUM" }),
  "ui.sourceInfo.computed": msg({ id: "ui.sourceInfo.computed", message: "Computed" }),
  "ui.sourceInfo.copyDatabase": msg({
    id: "ui.sourceInfo.copyDatabase",
    message: "Copy {label} {value} from the identification database",
  }),
  "ui.sourceInfo.database": msg({ id: "ui.sourceInfo.database", message: "database" }),
  "ui.sourceInfo.decode": msg({ id: "ui.sourceInfo.decode", message: "DECODE" }),
  "ui.sourceInfo.expectationAuthorityWeave": msg({
    id: "ui.sourceInfo.expectationAuthorityWeave",
    message: "by the weave",
  }),
  "ui.sourceInfo.expectationAuthorityManual": msg({
    id: "ui.sourceInfo.expectationAuthorityManual",
    message: "your checksum",
  }),
  "ui.sourceInfo.expectationAuthorityName": msg({
    id: "ui.sourceInfo.expectationAuthorityName",
    message: "your search",
  }),
  "ui.sourceInfo.expectationAuthorityPatch": msg({
    id: "ui.sourceInfo.expectationAuthorityPatch",
    message: "by the patch",
  }),
  "ui.sourceInfo.expectationMetaWeave": msg({
    id: "ui.sourceInfo.expectationMetaWeave",
    message: "ROM not included - provide it yourself",
  }),
  "ui.sourceInfo.expectationMetaManual": msg({
    id: "ui.sourceInfo.expectationMetaManual",
    message: "Found by checksum - add the ROM to verify it",
  }),
  "ui.sourceInfo.expectationMetaName": msg({
    id: "ui.sourceInfo.expectationMetaName",
    message: "Found by game search - add the ROM to verify it",
  }),
  "ui.sourceInfo.expectationMetaPatch": msg({
    id: "ui.sourceInfo.expectationMetaPatch",
    message: "Expected by a patch - provide this ROM",
  }),
  "ui.sourceInfo.discMatched": msg({ id: "ui.sourceInfo.discMatched", message: "Matched your search" }),
  "ui.sourceInfo.expected": msg({ id: "ui.sourceInfo.expected", message: "Expected" }),
  "ui.sourceInfo.expectedMatch": msg({
    id: "ui.sourceInfo.expectedMatch",
    message: "This is the expected ROM",
  }),
  "ui.sourceInfo.expectedMismatch": msg({ id: "ui.sourceInfo.expectedMismatch", message: "Not the expected ROM" }),
  "ui.sourceInfo.expectedMismatchContinue": msg({
    id: "ui.sourceInfo.expectedMismatchContinue",
    message: "You can still continue, but the result may not be what you expect.",
  }),
  "ui.sourceInfo.expectedMismatchDetails": msg({
    id: "ui.sourceInfo.expectedMismatchDetails",
    message: "This ROM's name or checksums don't match the expected ROM. See the Expected rows below.",
  }),
  "ui.sourceInfo.expectedRom": msg({ id: "ui.sourceInfo.expectedRom", message: "Expected ROM" }),
  "ui.sourceInfo.extractTiming": msg({ id: "ui.sourceInfo.extractTiming", message: "Extract timing" }),
  "ui.sourceInfo.extractTimingThreads": msg({
    id: "ui.sourceInfo.extractTimingThreads",
    message: "Extract timing ({workers} threads)",
  }),
  "ui.sourceInfo.hideVariants": msg({
    id: "ui.sourceInfo.hideVariants",
    message: "Hide {count} more {count, plural, one {variant} other {variants}}",
  }),
  "ui.sourceInfo.identifyData": msg({ id: "ui.sourceInfo.identifyData", message: "identify data" }),
  "ui.sourceInfo.noMatch": msg({ id: "ui.sourceInfo.noMatch", message: "Checksum mismatch" }),
  "ui.sourceInfo.overlap": msg({ id: "ui.sourceInfo.overlap", message: "OVERLAP" }),
  "ui.sourceInfo.showVariants": msg({
    id: "ui.sourceInfo.showVariants",
    message: "Show {count} more {count, plural, one {variant} other {variants}}",
  }),
  "ui.sourceInfo.total": msg({ id: "ui.sourceInfo.total", message: "TOTAL" }),
  "ui.sourceInfo.trim": msg({ id: "ui.sourceInfo.trim", message: "Trim" }),
  "ui.sourceInfo.trimCert": msg({ id: "ui.sourceInfo.trimCert", message: "download-play certificate preserved" }),
  "ui.sourceInfo.trimDetected": msg({ id: "ui.sourceInfo.trimDetected", message: "Detected" }),
  "ui.sourceInfo.trimDetectedDetails": msg({
    id: "ui.sourceInfo.trimDetectedDetails",
    message: "Detected ({details})",
  }),
  "ui.sourceInfo.trimMode": msg({ id: "ui.sourceInfo.trimMode", message: "mode {mode}" }),
  "ui.sourceInfo.unchanged": msg({ id: "ui.sourceInfo.unchanged", message: "Unchanged" }),
  "ui.stage.extractingWith": msg({ id: "ui.stage.extractingWith", message: "Extracting & {verb}…" }),
  "ui.apply.bytes": msg({ id: "ui.apply.bytes", message: "BYTES" }),
  "ui.apply.compress": msg({ id: "ui.apply.compress", message: "Compress" }),
  "ui.apply.disc": msg({ id: "ui.apply.disc", message: "Disc" }),
  "ui.apply.checksumTiming": msg({ id: "ui.apply.checksumTiming", message: "Checksum {timing}" }),
  "ui.apply.checksumming": msg({ id: "ui.apply.checksumming", message: "Checksumming" }),
  "ui.apply.checksummingProgress": msg({ id: "ui.apply.checksummingProgress", message: "Checksumming…" }),
  "ui.file.test": msg({ id: "ui.file.test", message: "Test ROM" }),
  "ui.apply.testOriginal": msg({ id: "ui.apply.testOriginal", message: "Test this ROM as loaded" }),
  "ui.apply.clearRom": msg({ id: "ui.apply.clearRom", message: "Remove ROM" }),
  "ui.apply.fileTypes.archives": msg({ id: "ui.apply.fileTypes.archives", message: "Archives & containers" }),
  "ui.apply.fileTypes.patches": msg({ id: "ui.apply.fileTypes.patches", message: "Patches" }),
  "ui.apply.fileTypes.roms": msg({ id: "ui.apply.fileTypes.roms", message: "ROMs" }),
  "ui.apply.removeDisc": msg({ id: "ui.apply.removeDisc", message: "Remove disc" }),
  "ui.apply.removeRom": msg({ id: "ui.apply.removeRom", message: "Remove ROM" }),
  "ui.apply.titleLookupUnavailable": msg({
    id: "ui.apply.titleLookupUnavailable",
    message: "Title lookup unavailable",
  }),
  "ui.home.commandLine": msg({ id: "ui.home.commandLine", message: "Command line" }),
  "ui.home.flowApply": msg({ id: "ui.home.flowApply", message: "Apply Patches" }),
  "ui.home.webapp": msg({ id: "ui.home.webapp", message: "Webapp" }),
  "ui.patch.addCheck": msg({ id: "ui.patch.addCheck", message: "Add {side} check" }),
  "ui.patch.addCheckLabel": msg({ id: "ui.patch.addCheckLabel", message: "Add" }),
  "ui.patch.applyToAll": msg({ id: "ui.patch.applyToAll", message: "Apply to all" }),
  "ui.patch.archiveSupport": msg({
    id: "ui.patch.archiveSupport",
    message: "Patches can be chosen from supported, including nested, archives.",
  }),
  "ui.patch.basisHelp": msg({
    id: "ui.patch.basisHelp",
    message: "Choose whether these checks are for the original ROM or for the previous patch's result.",
  }),
  "ui.patch.basisLabel": msg({ id: "ui.patch.basisLabel", message: "These checks are for" }),
  "ui.patch.bulkEdit": msg({ id: "ui.patch.bulkEdit", message: "Bulk edit" }),
  "ui.patch.bulkEditHelp": msg({ id: "ui.patch.bulkEditHelp", message: "Set metadata values for every patch." }),
  "ui.patch.checks": msg({ id: "ui.patch.checks", message: "Properties" }),
  "ui.patch.disabledCount": msg({
    id: "ui.patch.disabledCount",
    message: "{count, plural, one {# off} other {# off}}",
  }),
  "ui.patch.differsFromPatch": msg({
    id: "ui.patch.differsFromPatch",
    message: "Differs from the {check} built into the patch",
  }),
  "ui.patch.doesNotMatchRom": msg({ id: "ui.patch.doesNotMatchRom", message: "Does not match the ROM" }),
  "ui.patch.editCheck": msg({ id: "ui.patch.editCheck", message: "Edit {check} check" }),
  "ui.patch.editPosition": msg({
    id: "ui.patch.editPosition",
    message: "Edit patch position, currently {position} of {total}",
  }),
  "ui.patch.expectedHexCharacters": msg({
    id: "ui.patch.expectedHexCharacters",
    message: "Expected {count} hex characters",
  }),
  "ui.patch.expectedWholeBytes": msg({
    id: "ui.patch.expectedWholeBytes",
    message: "Expected a whole number of bytes",
  }),
  "ui.patch.fileCount": msg({ id: "ui.patch.fileCount", message: "{count, plural, one {# file} other {# files}}" }),
  "ui.patch.header": msg({ id: "ui.patch.header", message: "header" }),
  "ui.patch.headerHandling": msg({ id: "ui.patch.headerHandling", message: "ROM header handling before patching" }),
  "ui.patch.headerHandlingHelp": msg({
    id: "ui.patch.headerHandlingHelp",
    message:
      "Strip patches the headerless bytes when the patch was made for a ROM without its copier header. The output card controls the final ROM header.",
  }),
  "ui.patch.headerWithSize": msg({ id: "ui.patch.headerWithSize", message: "{bytes} B header" }),
  "ui.patch.input": msg({ id: "ui.patch.input", message: "Input" }),
  "ui.patch.keepHeader": msg({ id: "ui.patch.keepHeader", message: "Keep {header}" }),
  "ui.patch.matchesRom": msg({ id: "ui.patch.matchesRom", message: "Matches the ROM" }),
  "ui.patch.multipleValues": msg({ id: "ui.patch.multipleValues", message: "Multiple values" }),
  "ui.patch.n64Auto": msg({ id: "ui.patch.n64Auto", message: "Automatic: {order}" }),
  "ui.patch.n64ByteOrder": msg({ id: "ui.patch.n64ByteOrder", message: "N64 byte order before patching" }),
  "ui.patch.n64ByteOrderHelp": msg({
    id: "ui.patch.n64ByteOrderHelp",
    message:
      "Auto matches the patch source checksum against all three N64 byte orders. The original ROM order is restored on output.",
  }),
  "ui.patch.n64CurrentOrder": msg({ id: "ui.patch.n64CurrentOrder", message: "current order" }),
  "ui.patch.n64KeepCurrent": msg({ id: "ui.patch.n64KeepCurrent", message: "Keep current: {order}" }),
  "ui.patch.n64Order.big-endian": msg({ id: "ui.patch.n64Order.big-endian", message: "Big endian (.z64)" }),
  "ui.patch.n64Order.byte-swapped": msg({ id: "ui.patch.n64Order.byte-swapped", message: "Byte-swapped (.v64)" }),
  "ui.patch.n64Order.keep": msg({ id: "ui.patch.n64Order.keep", message: "keep current" }),
  "ui.patch.n64Order.little-endian": msg({ id: "ui.patch.n64Order.little-endian", message: "Little endian (.n64)" }),
  "ui.patch.ninjaUnsupported": msg({
    id: "ui.patch.ninjaUnsupported",
    message: "NINJA1 headers are recognized, but NINJA1 patches cannot be applied.",
  }),
  "ui.patch.output": msg({ id: "ui.patch.output", message: "Output" }),
  "ui.patch.outputCheckHint": msg({
    id: "ui.patch.outputCheckHint",
    message: "The expected output is verified only when every patch in the weave is applied.",
  }),
  "ui.patch.pdsUnsupported": msg({
    id: "ui.patch.pdsUnsupported",
    message: "PDS patches and HDIFF19 directory patches are not supported.",
  }),
  "ui.patch.position": msg({ id: "ui.patch.position", message: "Patch position" }),
  "ui.patch.reading": msg({ id: "ui.patch.reading", message: "Reading" }),
  "ui.patch.removeCheck": msg({ id: "ui.patch.removeCheck", message: "Remove {check} check" }),
  "ui.patch.reorderHelp": msg({
    id: "ui.patch.reorderHelp",
    message:
      "Patch {position} of {total}. Drag to reorder, click to edit its position, or press the up and down arrow keys.",
  }),
  "ui.patch.reorderTitle": msg({
    id: "ui.patch.reorderTitle",
    message: "Drag to reorder, click to edit the position, or use the up and down arrow keys",
  }),
  "ui.patch.reorderUnavailable": msg({
    id: "ui.patch.reorderUnavailable",
    message: "Patch {position} of {total}. Reordering unavailable.",
  }),
  "ui.patch.stripHeader": msg({ id: "ui.patch.stripHeader", message: "Strip {header}" }),
  "ui.patch.supportedTypes": msg({ id: "ui.patch.supportedTypes", message: "Supported patch types" }),
  "ui.patch.supportedTypesList": msg({
    id: "ui.patch.supportedTypesList",
    message:
      "IPS, IPS32, SOLID, BPS, UPS, VCDIFF/xdelta, GDIFF, HDiffPatch, APS, APSGBA, RUP, PPF, EBP, BSDIFF, and more.",
  }),
  "ui.patch.runsOn": msg({ id: "ui.patch.runsOn", message: "Patch {n} applies to" }),
  "ui.patch.runsOnLabel": msg({ id: "ui.patch.runsOnLabel", message: "Applies to" }),
  "ui.patch.headerLabel": msg({ id: "ui.patch.headerLabel", message: "ROM header" }),
  "ui.patch.n64Label": msg({ id: "ui.patch.n64Label", message: "Byte order" }),
  "ui.patch.track": msg({ id: "ui.patch.track", message: "Track" }),
  "ui.patch.selectTrack": msg({ id: "ui.patch.selectTrack", message: "Select track" }),
  "ui.select.multipleCandidates": msg({
    id: "ui.select.multipleCandidates",
    message: "More than one file matches. Choose one.",
  }),
  "ui.select.multipleRoms": msg({ id: "ui.select.multipleRoms", message: "Select the ROM to use" }),
  "ui.select.noSelectableFiles": msg({
    id: "ui.select.noSelectableFiles",
    message: "No selectable files in this source",
  }),
  "ui.select.romsTitle": msg({ id: "ui.select.romsTitle", message: "More than one ROM was dropped" }),
  "ui.select.foundIn": msg({ id: "ui.select.foundIn", message: "Found in {source}" }),
  "ui.select.whichPatches": msg({ id: "ui.select.whichPatches", message: "Which patches?" }),
  "ui.select.whichFiles": msg({ id: "ui.select.whichFiles", message: "Which files?" }),
  "ui.drop.splitWbfs": msg({
    id: "ui.drop.splitWbfs",
    message:
      "{count, plural, one {{names} is part of a split WBFS disc.} other {{names} are parts of a split WBFS disc.}} Apply cannot read split WBFS. Join the parts with Extract, then drop the extracted disc here.",
  }),
  "ui.drop.unsupportedPatch": msg({
    id: "ui.drop.unsupportedPatch",
    message:
      "{count, plural, one {{names} is not a recognised ROM or patch format and was not used.} other {{names} are not recognised ROM or patch formats and were not used.}}",
  }),
  "ui.apply.add.replaceOrPatches": msg({
    id: "ui.apply.add.replaceOrPatches",
    message: "Replace the ROM or add patches",
  }),
  "ui.apply.add.romOrPatches": msg({ id: "ui.apply.add.romOrPatches", message: "Add the ROM or patches" }),
  "ui.apply.reviewOutput": msg({ id: "ui.apply.reviewOutput", message: "Review output" }),
  "ui.apply.archive.info.apply": msg({
    id: "ui.apply.archive.info.apply",
    message: "The weave supplies instructions and verification data; ROM Weaver still applies the patches.",
  }),
  "ui.apply.archive.info.contents": msg({
    id: "ui.apply.archive.info.contents",
    message:
      "The archive holds that index and the patch files. Including the original ROM is optional; a patch-only weave asks the player for a matching file.",
  }),
  "ui.apply.archive.info.index": msg({
    id: "ui.apply.archive.info.index",
    message:
      "The required rom-weaver-weave.json index contains the schema version, ROM details and checks, ordered patches, and output defaults and checks.",
  }),
  "ui.apply.archive.info.recipe": msg({
    id: "ui.apply.archive.info.recipe",
    message:
      "A ROM Weaver weave is a portable recipe for applying a patch chain to a ROM; it is not a pre-patched ROM.",
  }),
  "ui.apply.archive.summary": msg({
    id: "ui.apply.archive.summary",
    message: "Exports this session as a portable ROM Weaver weave defined by rom-weaver-weave.json.",
  }),
  "ui.apply.archive.title": msg({ id: "ui.apply.archive.title", message: "Archive" }),
  "ui.apply.archive.type": msg({ id: "ui.apply.archive.type", message: "Archive type" }),
  "ui.apply.weaveTutorial.weavePatches": msg({
    id: "ui.apply.weaveTutorial.weavePatches",
    message: "Weave + patches",
  }),
  "ui.apply.weaveTutorial.download.body": msg({
    id: "ui.apply.weaveTutorial.download.body",
    message:
      "Exporting a recipe does not apply patches. Press Share weave to check and download the setup; the control then becomes Download ZIP weave.",
  }),
  "ui.apply.weaveTutorial.download.title": msg({
    id: "ui.apply.weaveTutorial.download.title",
    message: "Build and download",
  }),
  "ui.apply.weaveTutorial.optional": msg({ id: "ui.apply.weaveTutorial.optional", message: "Required or optional" }),
  "ui.apply.weaveTutorial.patches.body": msg({
    id: "ui.apply.weaveTutorial.patches.body",
    message:
      "These patches target the original ROM, so players can change their order or skip either one. Use Patch details to edit each patch's label, version, author, and description.",
  }),
  "ui.apply.weaveTutorial.patches.title": msg({
    id: "ui.apply.weaveTutorial.patches.title",
    message: "Describe the patch recipe",
  }),
  "ui.apply.weaveTutorial.rom.body": msg({
    id: "ui.apply.weaveTutorial.rom.body",
    message:
      "A weave is a recipe, so it starts with the ROM the patches expect. The sample uses a tiny legal practice ROM.",
  }),
  "ui.apply.weaveTutorial.rom.title": msg({
    id: "ui.apply.weaveTutorial.rom.title",
    message: "Check the original ROM",
  }),
  "ui.apply.weaveTutorial.safeWeave.body": msg({
    id: "ui.apply.weaveTutorial.safeWeave.body",
    message:
      "The weave download is separate from Apply. Weave + patches shares the recipe and patches without putting a copyrighted ROM in the download.",
  }),
  "ui.apply.weaveTutorial.safeWeave.title": msg({
    id: "ui.apply.weaveTutorial.safeWeave.title",
    message: "Choose a safe weave",
  }),
  "ui.apply.weavePlay.bench": msg({
    id: "ui.apply.weavePlay.bench",
    message: "Apply already had patches, so the weave was added to them. Start over and open it again to play it.",
  }),
  "ui.apply.weavePlay.cheats": msg({
    id: "ui.apply.weavePlay.cheats",
    message: "This weave records cheats. Pick the ones you want, then apply it to play.",
  }),
  "ui.apply.weavePlay.choose": msg({
    id: "ui.apply.weavePlay.choose",
    message: "This weave has optional patches. Choose them, then apply it to play.",
  }),
  "ui.apply.weavePlay.rom": msg({
    id: "ui.apply.weavePlay.rom",
    message: "Add the ROM this weave is for to play it.",
  }),
  "ui.apply.weavePlay.unsupported": msg({
    id: "ui.apply.weavePlay.unsupported",
    message: "The Emulator can't play this system. Apply the weave, then download the result.",
  }),
  "ui.apply.weavePlay.waiting": msg({
    id: "ui.apply.weavePlay.waiting",
    message: "The game starts once the weave is applied.",
  }),
  "ui.apply.cancelWeaveExport": msg({ id: "ui.apply.cancelWeaveExport", message: "Cancel weave export" }),
  "ui.apply.clearExpectedRom": msg({ id: "ui.apply.clearExpectedRom", message: "Clear the expected ROM" }),
  "ui.apply.drop.hero": msg({
    id: "ui.apply.drop.hero",
    message: "Drop or click to add ROMs, patches, weaves, or archives",
  }),
  "ui.apply.drop.heroCoarse": msg({
    id: "ui.apply.drop.heroCoarse",
    message: "Tap to add ROMs, patches, weaves, or archives",
  }),
  "ui.apply.drop.identified": msg({ id: "ui.apply.drop.identified", message: "Identified" }),
  "ui.apply.drop.identifying": msg({ id: "ui.apply.drop.identifying", message: "Identifying" }),
  "ui.apply.drop.info.weave": msg({
    id: "ui.apply.drop.info.weave",
    message:
      "A ROM Weaver weave is a portable patch recipe: a rom-weaver-weave.json index, archived with its patches and optionally a ROM.",
  }),
  "ui.apply.drop.info.compressed": msg({
    id: "ui.apply.drop.info.compressed",
    message: "chd, rvz, and z3ds are decompressed to raw formats before patching.",
  }),
  "ui.apply.drop.info.nested": msg({
    id: "ui.apply.drop.info.nested",
    message: "Nested archives are decompressed; ROMs and patches are located automatically.",
  }),
  "ui.apply.drop.info.retroArch": msg({
    id: "ui.apply.drop.info.retroArch",
    message: "RetroArch softpatch naming is supported.",
  }),
  "ui.apply.drop.readingWeave": msg({ id: "ui.apply.drop.readingWeave", message: "Reading weave" }),
  "ui.apply.emulator.missingChecksum": msg({
    id: "ui.apply.emulator.missingChecksum",
    message: "The retained ROM has no SHA-1 checksum.",
  }),
  "ui.apply.emulator.prepareFailed": msg({
    id: "ui.apply.emulator.prepareFailed",
    message: "Could not prepare the output for EmulatorJS.",
  }),
  "ui.apply.emulator.preparing": msg({ id: "ui.apply.emulator.preparing", message: "Preparing emulator…" }),
  "ui.apply.emulator.unavailable": msg({
    id: "ui.apply.emulator.unavailable",
    message: "Cannot test this ROM with EmulatorJS",
  }),
  "ui.apply.emulator.unavailableOutput": msg({
    id: "ui.apply.emulator.unavailableOutput",
    message: "The finished output cannot be opened in EmulatorJS.",
  }),
  "ui.apply.emulator.unavailablePlatform": msg({
    id: "ui.apply.emulator.unavailablePlatform",
    message: "Cannot test {platform} with EmulatorJS",
  }),
  "ui.apply.files": msg({ id: "ui.apply.files", message: "Files" }),
  "ui.extract.cdHelp": msg({
    id: "ui.extract.cdHelp",
    message:
      "This CHD contains a CD. Its tracks are BIN files, and the CUE sheet describes their order. Emulators need that sheet and every track, so a CD is not a single ISO. Select the CUE and all tracks, then download the ZIP. Unzip them together and open the CUE in your emulator.",
  }),
  "ui.apply.header.autoKeep": msg({ id: "ui.apply.header.autoKeep", message: "auto (keep)" }),
  "ui.apply.header.autoRetain": msg({
    id: "ui.apply.header.autoRetain",
    message: "Auto keeps headers emulators require and drops junk copier headers.",
  }),
  "ui.apply.header.autoStrip": msg({
    id: "ui.apply.header.autoStrip",
    message: "Auto drops this ROM's junk copier header.",
  }),
  "ui.apply.header.autoStripOption": msg({ id: "ui.apply.header.autoStripOption", message: "auto (strip)" }),
  "ui.apply.header.extensionInfo": msg({
    id: "ui.apply.header.extensionInfo",
    message:
      "The output extension follows the choice: {headeredExtension} with the header, {headerlessExtension} without.",
  }),
  "ui.apply.header.keep": msg({ id: "ui.apply.header.keep", message: "keep" }),
  "ui.apply.header.keepInfo": msg({
    id: "ui.apply.header.keepInfo",
    message: "Keep header: the patched output carries the ROM header.",
  }),
  "ui.apply.header.strip": msg({ id: "ui.apply.header.strip", message: "strip" }),
  "ui.apply.header.stripInfo": msg({
    id: "ui.apply.header.stripInfo",
    message: "Headerless: the patched output has no ROM header.",
  }),
  "ui.apply.header.summary": msg({
    id: "ui.apply.header.summary",
    message: "Controls whether the patched output carries the ROM's copier header.",
  }),
  "ui.apply.header.title": msg({ id: "ui.apply.header.title", message: "Output Header" }),
  "ui.apply.inputHandling.archives": msg({
    id: "ui.apply.inputHandling.archives",
    message: "Archives are decompressed; we find the ROM or let you choose.",
  }),
  "ui.apply.inputHandling.weaveContents": msg({
    id: "ui.apply.inputHandling.weaveContents",
    message:
      "A weave can be a JSON file or an archive with that file and its patches. It may include the ROM; otherwise, provide the matching ROM separately.",
  }),
  "ui.apply.inputHandling.weaveIndex": msg({
    id: "ui.apply.inputHandling.weaveIndex",
    message:
      "A ROM Weaver weave is a recipe for applying a patch chain to a ROM. Its rom-weaver-weave.json file is the required index.",
  }),
  "ui.apply.inputHandling.compressed": msg({
    id: "ui.apply.inputHandling.compressed",
    message: "chd, rvz/wia/gcz, and z3ds files are decompressed before patching.",
  }),
  "ui.apply.inputHandling.nested": msg({
    id: "ui.apply.inputHandling.nested",
    message: "Nested archives are handled recursively.",
  }),
  "ui.apply.inputHandling.patchEntries": msg({
    id: "ui.apply.inputHandling.patchEntries",
    message:
      "Patch entries can be required or optional, and record names, sources, header rules, and expected ROM checks.",
  }),
  "ui.apply.inputHandling.title": msg({ id: "ui.apply.inputHandling.title", message: "How files are opened" }),
  "ui.apply.itemCount": msg({ id: "ui.apply.itemCount", message: "{count, plural, one {# item} other {# items}}" }),
  "ui.apply.loadFailed": msg({ id: "ui.apply.loadFailed", message: "ROM Weaver didn't load. Reload the page." }),
  "ui.apply.needsPatches": msg({ id: "ui.apply.needsPatches", message: "Add your patch files" }),
  "ui.apply.needsPatchesOptional": msg({
    id: "ui.apply.needsPatchesOptional",
    message: "Add your patch files (optional)",
  }),
  "ui.create.sourceMode.label": msg({ id: "ui.create.sourceMode.label", message: "Create patch from" }),
  "ui.create.sourceMode.rom": msg({ id: "ui.create.sourceMode.rom", message: "Modified ROM" }),
  "ui.create.sourceMode.patches": msg({ id: "ui.create.sourceMode.patches", message: "Patches & cheats" }),
  "ui.create.changes": msg({ id: "ui.create.changes", message: "Changes" }),
  "ui.combinedPatch.filename": msg({ id: "ui.combinedPatch.filename", message: "Patch filename" }),
  "ui.combinedPatch.format": msg({ id: "ui.combinedPatch.format", message: "Patch format" }),
  "ui.combinedPatch.description": msg({
    id: "ui.combinedPatch.description",
    message: "Combine the enabled patches and cheats into one patch for the original ROM.",
  }),
  "ui.combinedPatch.working": msg({ id: "ui.combinedPatch.working", message: "Creating combined patch…" }),
  "ui.combinedPatch.download": msg({ id: "ui.combinedPatch.download", message: "Download patch" }),
  "ui.combinedPatch.create": msg({ id: "ui.combinedPatch.create", message: "Create patch & download" }),
  "ui.combinedPatch.title": msg({ id: "ui.combinedPatch.title", message: "Create patch" }),
  "ui.combinedPatch.downloadTitle": msg({ id: "ui.combinedPatch.downloadTitle", message: "Download a combined patch" }),
  "ui.combinedPatch.needsRom": msg({
    id: "ui.combinedPatch.needsRom",
    message: "Add one original ROM to create a combined patch.",
  }),
  "ui.player.menu": msg({ id: "ui.player.menu", message: "Menu" }),
  "ui.player.sound": msg({ id: "ui.player.sound", message: "Sound" }),
  "ui.player.startFailed": msg({
    id: "ui.player.startFailed",
    message: "The game did not start. The app log has the details.",
  }),
  "ui.player.startRetryDefaults": msg({
    id: "ui.player.startRetryDefaults",
    message: "The game did not start. Trying default settings. Your settings are kept.",
  }),
  "ui.player.startRetryDownload": msg({
    id: "ui.player.startRetryDownload",
    message: "The game did not start. Downloading the emulator again.",
  }),
  "ui.player.startedWithDefaults": msg({
    id: "ui.player.startedWithDefaults",
    message: "Started with default settings. Your settings are kept, and one of them may stop this game.",
  }),
  "ui.player.resume": msg({ id: "ui.player.resume", message: "Resume" }),
  "ui.player.loading": msg({ id: "ui.player.loading", message: "Loading…" }),
  "ui.player.restartNeeded": msg({
    id: "ui.player.restartNeeded",
    message: "This setting applies after the game restarts. Unsaved progress is lost.",
  }),
  "ui.player.restartToApply": msg({ id: "ui.player.restartToApply", message: "Restart to apply" }),
  "ui.player.playerLabel": msg({ id: "ui.player.playerLabel", message: "Player" }),
  "ui.player.playerNumber": msg({ id: "ui.player.playerNumber", message: "Player {player}" }),
  "ui.player.gamepad": msg({ id: "ui.player.gamepad", message: "Gamepad" }),
  "ui.player.keyboard": msg({ id: "ui.player.keyboard", message: "Keyboard" }),
  "ui.player.notConnected": msg({ id: "ui.player.notConnected", message: "Not connected" }),
  "ui.player.bindWaiting": msg({ id: "ui.player.bindWaiting", message: "Press a key or a gamepad button…" }),
  "ui.player.set": msg({ id: "ui.player.set", message: "Set" }),
  "ui.player.cancel": msg({ id: "ui.player.cancel", message: "Cancel" }),
  "ui.player.clear": msg({ id: "ui.player.clear", message: "Clear" }),
  "ui.player.autofire": msg({ id: "ui.player.autofire", message: "Autofire" }),
  "ui.player.resetControls": msg({ id: "ui.player.resetControls", message: "Reset to defaults" }),
  "ui.player.clearControls": msg({ id: "ui.player.clearControls", message: "Clear all" }),
  "ui.player.noCheats": msg({ id: "ui.player.noCheats", message: "No cheats yet." }),
  "ui.player.cheatName": msg({ id: "ui.player.cheatName", message: "Name" }),
  "ui.player.cheatCode": msg({ id: "ui.player.cheatCode", message: "Code" }),
  "ui.player.addCheat": msg({ id: "ui.player.addCheat", message: "Add cheat" }),
  "ui.player.removeCheat": msg({ id: "ui.player.removeCheat", message: "Remove {name}" }),
  "ui.player.editCheat": msg({ id: "ui.player.editCheat", message: "Edit {name}" }),
  "ui.player.editCheatTitle": msg({ id: "ui.player.editCheatTitle", message: "Edit cheat" }),
  "ui.player.saveCheat": msg({ id: "ui.player.saveCheat", message: "Save cheat" }),
  "ui.player.cheatDatabase": msg({ id: "ui.player.cheatDatabase", message: "Cheat database" }),
  "ui.player.cheatNoGame": msg({
    id: "ui.player.cheatNoGame",
    message: "No game in the {platform} cheat database matches this ROM. Choose a game below.",
  }),
  "ui.player.record": msg({ id: "ui.player.record", message: "Start recording" }),
  "ui.player.stopRecording": msg({ id: "ui.player.stopRecording", message: "Stop recording" }),
  "ui.player.about": msg({ id: "ui.player.about", message: "Powered by" }),
  "ui.player.bar.stop": msg({ id: "ui.player.bar.stop", message: "Stop" }),
  "ui.player.bar.slow": msg({ id: "ui.player.bar.slow", message: "Slow" }),
  "ui.player.bar.fast": msg({ id: "ui.player.bar.fast", message: "Fast" }),
  "ui.player.bar.max": msg({ id: "ui.player.bar.max", message: "Max" }),
  "ui.player.bar.rewind": msg({ id: "ui.player.bar.rewind", message: "Rewind" }),
  "ui.player.bar.save": msg({ id: "ui.player.bar.save", message: "Save" }),
  "ui.player.bar.load": msg({ id: "ui.player.bar.load", message: "Load" }),
  "ui.player.bar.disc": msg({ id: "ui.player.bar.disc", message: "Disc {disc}" }),
  "ui.player.bar.muted": msg({ id: "ui.player.bar.muted", message: "Muted" }),
  "ui.player.bar.capture": msg({ id: "ui.player.bar.capture", message: "Capture" }),
  "ui.player.bar.record": msg({ id: "ui.player.bar.record", message: "Record" }),
  "ui.player.bar.full": msg({ id: "ui.player.bar.full", message: "Full" }),
  "ui.player.bar.exit": msg({ id: "ui.player.bar.exit", message: "Exit" }),
  "ui.player.slowMotion": msg({ id: "ui.player.slowMotion", message: "Slow motion" }),
  "ui.player.saveToSlot": msg({ id: "ui.player.saveToSlot", message: "Save state to slot {slot}" }),
  "ui.player.loadState": msg({ id: "ui.player.loadState", message: "Load a save state" }),
  "ui.player.fullscreen": msg({ id: "ui.player.fullscreen", message: "Fullscreen" }),
  "ui.player.undo": msg({ id: "ui.player.undo", message: "Undo" }),
  "ui.player.savedSlot": msg({ id: "ui.player.savedSlot", message: "Saved to slot {slot}" }),
  "ui.player.replacedSlot": msg({ id: "ui.player.replacedSlot", message: "Replaced slot {slot}" }),
  "ui.player.loadedSlot": msg({ id: "ui.player.loadedSlot", message: "Loaded slot {slot}" }),
  "ui.player.restarted": msg({ id: "ui.player.restarted", message: "Restarted" }),
  "ui.player.screenshotTaken": msg({ id: "ui.player.screenshotTaken", message: "Screenshot taken: {fileName}" }),
  "ui.player.recordingFinished": msg({ id: "ui.player.recordingFinished", message: "Recording finished" }),
  "ui.player.resumed": msg({ id: "ui.player.resumed", message: "Back where you stopped" }),
  "ui.player.resumeFailed": msg({
    id: "ui.player.resumeFailed",
    message: "Could not resume. The game started from your in-game save.",
  }),
  "ui.player.saveStored": msg({ id: "ui.player.saveStored", message: "In-game save stored {age}" }),
  "ui.player.saveStoredJustNow": msg({
    id: "ui.player.saveStoredJustNow",
    message: "In-game save stored just now",
  }),
  "ui.player.saveStoredShort": msg({ id: "ui.player.saveStoredShort", message: "Saved {age}" }),
  "ui.player.saveStoredShortJustNow": msg({ id: "ui.player.saveStoredShortJustNow", message: "Saved just now" }),
  "ui.player.close.title": msg({ id: "ui.player.close.title", message: "Close this game?" }),
  "ui.player.close.confirm": msg({ id: "ui.player.close.confirm", message: "Close game" }),
  "ui.player.close.stored": msg({
    id: "ui.player.close.stored",
    message: "Your place stays saved. Add the same ROM to get Resume again.",
  }),
  "ui.player.close.held": msg({
    id: "ui.player.close.held",
    message: "Only this page holds your place. Closing the game loses it.",
  }),
  "ui.player.close.plain": msg({ id: "ui.player.close.plain", message: "The game closes." }),
  "ui.player.stopped.title": msg({ id: "ui.player.stopped.title", message: "Stopped" }),
  "ui.player.stopped.saved": msg({
    id: "ui.player.stopped.saved",
    message: "Your place is saved, and so is the in-game save.",
  }),
  "ui.player.stopped.page": msg({
    id: "ui.player.stopped.page",
    message: "Save storage is off, so your place is kept only until you close this page.",
  }),
  "ui.player.stopped.noStates": msg({
    id: "ui.player.stopped.noStates",
    message: "The in-game save is kept. This system cannot save your place.",
  }),
  "ui.player.stopped.unsaved": msg({
    id: "ui.player.stopped.unsaved",
    message: "Your place was not saved. The in-game save is kept.",
  }),
  "ui.player.stopped.failed": msg({
    id: "ui.player.stopped.failed",
    message: "Your place could not be saved. The in-game save is kept.",
  }),
  "ui.player.stopped.savedNoSave": msg({ id: "ui.player.stopped.savedNoSave", message: "Your place is saved." }),
  "ui.player.stopped.noStatesNoSave": msg({
    id: "ui.player.stopped.noStatesNoSave",
    message: "This system cannot save your place.",
  }),
  "ui.player.stopped.unsavedNoSave": msg({
    id: "ui.player.stopped.unsavedNoSave",
    message: "Your place was not saved.",
  }),
  "ui.player.stopped.failedNoSave": msg({
    id: "ui.player.stopped.failedNoSave",
    message: "Your place could not be saved.",
  }),
  "ui.player.stopped.held": msg({
    id: "ui.player.stopped.held",
    message: "You can still resume until you close this page.",
  }),
  "ui.player.stopped.unstored": msg({
    id: "ui.player.stopped.unstored",
    message: "The in-game save could not be stored.",
  }),
  "ui.player.stopped.startOver": msg({ id: "ui.player.stopped.startOver", message: "Start from the beginning" }),
  "ui.player.crashed.title": msg({ id: "ui.player.crashed.title", message: "The game stopped working" }),
  "ui.player.crashed.saved": msg({ id: "ui.player.crashed.saved", message: "Your last in-game save is kept." }),
  "ui.player.crashed.startAgain": msg({ id: "ui.player.crashed.startAgain", message: "Start again" }),
  "ui.player.failed.title": msg({ id: "ui.player.failed.title", message: "This game didn't start" }),
  "ui.player.failed.game": msg({
    id: "ui.player.failed.game",
    message: "The {system} emulator can't read {fileName}. The file may be damaged, or for another system.",
  }),
  "ui.player.failed.core": msg({ id: "ui.player.failed.core", message: "The emulator could not start this game." }),
  "ui.player.failed.download": msg({ id: "ui.player.failed.download", message: "The emulator didn't download" }),
  "ui.player.failed.start": msg({
    id: "ui.player.failed.start",
    message: "The emulator ran into a problem while it was starting.",
  }),
  "ui.player.loading.download": msg({ id: "ui.player.loading.download", message: "Downloading the {system} emulator" }),
  "ui.player.loading.start": msg({ id: "ui.player.loading.start", message: "Starting the game" }),
  "ui.player.loading.unpack": msg({ id: "ui.player.loading.unpack", message: "Unpacking the {system} emulator" }),
  "ui.player.stopFailed.summary": msg({ id: "ui.player.stopFailed.summary", message: "The game is still running." }),
  "ui.player.stopFailed.detail": msg({
    id: "ui.player.stopFailed.detail",
    message: "Its in-game save could not be stored. Press Stop again to stop anyway.",
  }),
  "ui.player.toolbar": msg({ id: "ui.player.toolbar", message: "Player controls" }),
  "ui.player.play": msg({ id: "ui.player.play", message: "Play" }),
  "ui.player.pause": msg({ id: "ui.player.pause", message: "Pause" }),
  "ui.player.copied": msg({ id: "ui.player.copied", message: "Copied" }),
  "ui.netplay.title": msg({ id: "ui.netplay.title", message: "Play with a friend (alpha)" }),
  "ui.netplay.note": msg({
    id: "ui.netplay.note",
    message: "Your friend sees the game as video and plays as player 2. They need no ROM.",
  }),
  "ui.netplay.invite": msg({ id: "ui.netplay.invite", message: "Invite" }),
  "ui.netplay.end": msg({ id: "ui.netplay.end", message: "Stop sharing" }),
  "ui.netplay.link": msg({ id: "ui.netplay.link", message: "Invite link" }),
  "ui.netplay.copy": msg({ id: "ui.netplay.copy", message: "Copy link" }),
  "ui.netplay.share": msg({ id: "ui.netplay.share", message: "Share link" }),
  "ui.netplay.privacy": msg({
    id: "ui.netplay.privacy",
    message:
      "You and your friend can see each other's IP address. Public relay servers help your browsers find each other. Then the game goes straight between you.",
  }),
  "ui.netplay.failed": msg({ id: "ui.netplay.failed", message: "This browser could not share the game." }),
  "ui.netplay.joined": msg({ id: "ui.netplay.joined", message: "Your friend joined" }),
  "ui.netplay.left": msg({ id: "ui.netplay.left", message: "Your friend left" }),
  "ui.netplay.unreachable": msg({
    id: "ui.netplay.unreachable",
    message:
      "You found each other, but your two networks do not allow a direct connection. Try another network, such as mobile data, on one side.",
  }),
  "ui.netplay.offline": msg({
    id: "ui.netplay.offline",
    message: "No relay server answered. Check your internet connection. This page keeps trying.",
  }),
  "ui.netplay.host.waiting": msg({
    id: "ui.netplay.host.waiting",
    message: "Send this link to your friend and keep this page open. Anyone with the link can join.",
  }),
  "ui.netplay.host.connected": msg({
    id: "ui.netplay.host.connected",
    message: "Your friend is connected as player 2.",
  }),
  "ui.netplay.host.lost": msg({
    id: "ui.netplay.host.lost",
    message: "Your friend left. They can come back with the same link.",
  }),
  "ui.netplay.guest.title": msg({ id: "ui.netplay.guest.title", message: "Your friend invites you to play" }),
  "ui.netplay.guest.intro": msg({
    id: "ui.netplay.guest.intro",
    message: "The game runs on your friend's device. You see it as video and play as player 2. You need no ROM.",
  }),
  "ui.netplay.guest.join": msg({ id: "ui.netplay.guest.join", message: "Join" }),
  "ui.netplay.guest.decline": msg({ id: "ui.netplay.guest.decline", message: "Not now" }),
  "ui.netplay.guest.leave": msg({ id: "ui.netplay.guest.leave", message: "Leave" }),
  "ui.netplay.guest.game": msg({ id: "ui.netplay.guest.game", message: "Your friend's game" }),
  "ui.netplay.guest.sound": msg({ id: "ui.netplay.guest.sound", message: "Turn on sound" }),
  "ui.netplay.guest.waiting": msg({
    id: "ui.netplay.guest.waiting",
    message: "Looking for your friend. Their game has to be open on their screen.",
  }),
  "ui.netplay.guest.connected": msg({ id: "ui.netplay.guest.connected", message: "You are player 2." }),
  "ui.netplay.guest.full": msg({ id: "ui.netplay.guest.full", message: "Someone else has already joined this game." }),
  "ui.netplay.guest.lost": msg({
    id: "ui.netplay.guest.lost",
    message: "Your friend's game is gone. It comes back by itself if their page was only in the background.",
  }),
  "ui.player.betaNotice.summary": msg({
    id: "ui.player.betaNotice.summary",
    message: "{system} support is in beta",
  }),
  "ui.player.betaNotice.detail": msg({
    id: "ui.player.betaNotice.detail",
    message: "Some games may run slowly or not work.",
  }),
  "ui.player.copyFromMenu": msg({
    id: "ui.player.copyFromMenu",
    message: "You can still copy it from the menu, under In-game save",
  }),
  "ui.player.coreIntro": msg({
    id: "ui.player.coreIntro",
    message: "These come from the core that runs the game, in its own words. Another system shows a different list.",
  }),
  "ui.player.delete": msg({ id: "ui.player.delete", message: "Delete" }),
  "ui.player.deletedSave": msg({ id: "ui.player.deletedSave", message: "Deleted that save" }),
  "ui.player.deletedSlot": msg({ id: "ui.player.deletedSlot", message: "Deleted slot {slot}" }),
  "ui.player.download": msg({ id: "ui.player.download", message: "Download" }),
  "ui.player.export": msg({ id: "ui.player.export", message: "Export" }),
  "ui.player.group.keyboard": msg({ id: "ui.player.group.keyboard", message: "Keyboard and mouse" }),
  "ui.player.group.options": msg({ id: "ui.player.group.options", message: "Options" }),
  "ui.player.group.recording": msg({ id: "ui.player.group.recording", message: "Recording" }),
  "ui.player.group.screenshot": msg({ id: "ui.player.group.screenshot", message: "Screenshot" }),
  "ui.player.group.speed": msg({ id: "ui.player.group.speed", message: "Speed" }),
  "ui.player.group.touch": msg({ id: "ui.player.group.touch", message: "Touch" }),
  "ui.player.import": msg({ id: "ui.player.import", message: "Import" }),
  "ui.player.inUse": msg({ id: "ui.player.inUse", message: "In use" }),
  "ui.player.loadSlot": msg({ id: "ui.player.loadSlot", message: "Load slot {slot}" }),
  "ui.player.loadedFile": msg({ id: "ui.player.loadedFile", message: "Loaded {fileName}" }),
  "ui.player.loadedStopped": msg({ id: "ui.player.loadedStopped", message: "Loaded where you stopped" }),
  "ui.player.needsGame": msg({ id: "ui.player.needsGame", message: "Start the game to use these." }),
  "ui.player.noMatches": msg({ id: "ui.player.noMatches", message: 'Nothing matches "{query}". Try a shorter word.' }),
  "ui.player.noSaveList": msg({
    id: "ui.player.noSaveList",
    message: "This system saves to a shared card or folders, so there is no list of earlier saves.",
  }),
  "ui.player.noSaves": msg({
    id: "ui.player.noSaves",
    message: "No in-game save yet. It shows here as soon as the game saves.",
  }),
  "ui.player.open": msg({ id: "ui.player.open", message: "Open" }),
  "ui.player.otherVersions": msg({ id: "ui.player.otherVersions", message: "From other versions of this game" }),
  "ui.player.otherVersionsNote": msg({
    id: "ui.player.otherVersionsNote",
    message: "Copying restarts the game. Your saves and the other version's stay as they are.",
  }),
  "ui.player.replace": msg({ id: "ui.player.replace", message: "Replace" }),
  "ui.player.restartWithSave": msg({ id: "ui.player.restartWithSave", message: "Restart with the save from {time}" }),
  "ui.player.restartedWithSave": msg({ id: "ui.player.restartedWithSave", message: "Restarted with that save" }),
  "ui.player.saveHere": msg({ id: "ui.player.saveHere", message: "Save here" }),
  "ui.player.saveHereNext": msg({ id: "ui.player.saveHereNext", message: "Save here next" }),
  "ui.player.savedByStop": msg({ id: "ui.player.savedByStop", message: "Saved by Stop, {age}" }),
  "ui.player.savesIntro": msg({
    id: "ui.player.savesIntro",
    message: "Stored as soon as the game saves. Pick one to restart the game from it.",
  }),
  "ui.player.search": msg({ id: "ui.player.search", message: "Find a setting" }),
  "ui.player.section": msg({ id: "ui.player.section", message: "Menu section" }),
  "ui.player.setting.addCheat": msg({ id: "ui.player.setting.addCheat", message: "Add or remove a cheat" }),
  "ui.player.setting.altKey": msg({ id: "ui.player.setting.altKey", message: "Send the Alt key too" }),
  "ui.player.setting.audioQuality": msg({ id: "ui.player.setting.audioQuality", message: "Audio quality" }),
  "ui.player.setting.barTrigger": msg({
    id: "ui.player.setting.barTrigger",
    message: "In fullscreen, show the bar when the mouse moves",
  }),
  "ui.player.setting.bindings": msg({
    id: "ui.player.setting.bindings",
    message: "Keys and gamepad buttons for 4 players",
  }),
  "ui.player.setting.choose": msg({ id: "ui.player.setting.choose", message: "Choose" }),
  "ui.player.setting.chooseSlot": msg({ id: "ui.player.setting.chooseSlot", message: "Choose the slot" }),
  "ui.player.setting.contextMenu": msg({
    id: "ui.player.setting.contextMenu",
    message: "Open this menu by right-clicking the game",
  }),
  "ui.player.setting.copySaves": msg({
    id: "ui.player.setting.copySaves",
    message: "Copy a save from another version",
  }),
  "ui.player.setting.coreOptions": msg({ id: "ui.player.setting.coreOptions", message: "Options from the core" }),
  "ui.player.setting.directKeyboard": msg({
    id: "ui.player.setting.directKeyboard",
    message: "Send the keyboard straight to the game",
  }),
  "ui.player.setting.disc": msg({ id: "ui.player.setting.disc", message: "Disc" }),
  "ui.player.setting.enter": msg({ id: "ui.player.setting.enter", message: "Enter" }),
  "ui.player.setting.exportSave": msg({ id: "ui.player.setting.exportSave", message: "Export save file" }),
  "ui.player.setting.fastRatio": msg({ id: "ui.player.setting.fastRatio", message: "Fast forward speed" }),
  "ui.player.setting.format": msg({ id: "ui.player.setting.format", message: "Format" }),
  "ui.player.setting.fps": msg({ id: "ui.player.setting.fps", message: "Show frame rate" }),
  "ui.player.setting.frameRate": msg({ id: "ui.player.setting.frameRate", message: "Frame rate" }),
  "ui.player.setting.gamepad": msg({ id: "ui.player.setting.gamepad", message: "Choose a gamepad" }),
  "ui.player.setting.hotkeys": msg({ id: "ui.player.setting.hotkeys", message: "Keys for states, speed and rewind" }),
  "ui.player.setting.importSave": msg({ id: "ui.player.setting.importSave", message: "Import save file" }),
  "ui.player.setting.instantSave": msg({
    id: "ui.player.setting.instantSave",
    message: "Stored as soon as the game saves",
  }),
  "ui.player.setting.leftHanded": msg({ id: "ui.player.setting.leftHanded", message: "Left-handed layout" }),
  "ui.player.setting.loadSlot": msg({ id: "ui.player.setting.loadSlot", message: "Load a slot" }),
  "ui.player.setting.lockMouse": msg({ id: "ui.player.setting.lockMouse", message: "Lock the mouse to the game" }),
  "ui.player.setting.pictureSize": msg({ id: "ui.player.setting.pictureSize", message: "Picture size" }),
  "ui.player.setting.playPause": msg({ id: "ui.player.setting.playPause", message: "Play or pause" }),
  "ui.player.setting.recentSaves": msg({ id: "ui.player.setting.recentSaves", message: "Go back to an earlier save" }),
  "ui.player.setting.resetBindings": msg({ id: "ui.player.setting.resetBindings", message: "Reset or clear all" }),
  "ui.player.setting.rewindNote": msg({
    id: "ui.player.setting.rewindNote",
    message: "Adds a button to the bar. Restarts the game",
  }),
  "ui.player.setting.rewindStep": msg({ id: "ui.player.setting.rewindStep", message: "Rewind step" }),
  "ui.player.setting.rewindStepNote": msg({ id: "ui.player.setting.rewindStepNote", message: "Frames per step" }),
  "ui.player.setting.rotation": msg({ id: "ui.player.setting.rotation", message: "Rotation" }),
  "ui.player.setting.saveInterval": msg({ id: "ui.player.setting.saveInterval", message: "Save interval" }),
  "ui.player.setting.saveSlot": msg({ id: "ui.player.setting.saveSlot", message: "Save to a slot" }),
  "ui.player.setting.savesKept": msg({ id: "ui.player.setting.savesKept", message: "Saves to keep" }),
  "ui.player.setting.savesKeptNote": msg({ id: "ui.player.setting.savesKeptNote", message: "The oldest go first" }),
  "ui.player.setting.screenshot": msg({ id: "ui.player.setting.screenshot", message: "Take a screenshot" }),
  "ui.player.setting.shader": msg({ id: "ui.player.setting.shader", message: "Screen filter" }),
  "ui.player.setting.size": msg({ id: "ui.player.setting.size", message: "Size" }),
  "ui.player.setting.slowRatio": msg({ id: "ui.player.setting.slowRatio", message: "Slow motion speed" }),
  "ui.player.setting.source": msg({ id: "ui.player.setting.source", message: "Source" }),
  "ui.player.setting.stateFile": msg({ id: "ui.player.setting.stateFile", message: "Load a state file" }),
  "ui.player.setting.stateLocation": msg({ id: "ui.player.setting.stateLocation", message: "When you save a state" }),
  "ui.player.setting.stopNote": msg({ id: "ui.player.setting.stopNote", message: "Saves a state by itself" }),
  "ui.player.setting.take": msg({ id: "ui.player.setting.take", message: "Take" }),
  "ui.player.setting.timesSlower": msg({ id: "ui.player.setting.timesSlower", message: "Times slower" }),
  "ui.player.setting.toggleCheat": msg({ id: "ui.player.setting.toggleCheat", message: "Turn cheats on and off" }),
  "ui.player.setting.touchMenuButton": msg({
    id: "ui.player.setting.touchMenuButton",
    message: "Menu button on touch screens",
  }),
  "ui.player.bar.pad": msg({ id: "ui.player.bar.pad", message: "Pad" }),
  "ui.player.pad": msg({ id: "ui.player.pad", message: "On-screen pad" }),
  "ui.player.pad.auto": msg({ id: "ui.player.pad.auto", message: "Automatic" }),
  "ui.player.pad.on": msg({ id: "ui.player.pad.on", message: "On" }),
  "ui.player.pad.off": msg({ id: "ui.player.pad.off", message: "Off" }),
  "ui.player.pad.dpad": msg({ id: "ui.player.pad.dpad", message: "D-pad" }),
  "ui.player.pad.stick": msg({ id: "ui.player.pad.stick", message: "Stick" }),
  "ui.player.setting.padMode": msg({ id: "ui.player.setting.padMode", message: "Show the pad" }),
  "ui.player.setting.padDirection": msg({ id: "ui.player.setting.padDirection", message: "Direction control" }),
  "ui.player.setting.padDoubleTap": msg({
    id: "ui.player.setting.padDoubleTap",
    message: "Double-tap a stick to press it in",
  }),
  "ui.player.setting.padSize": msg({ id: "ui.player.setting.padSize", message: "Button size" }),
  "ui.player.setting.padOpacity": msg({ id: "ui.player.setting.padOpacity", message: "Opacity" }),
  "ui.player.setting.padKeys": msg({ id: "ui.player.setting.padKeys", message: "Show keys on the pad" }),
  "ui.player.setting.videoQuality": msg({ id: "ui.player.setting.videoQuality", message: "Video quality" }),
  "ui.player.setting.vsync": msg({ id: "ui.player.setting.vsync", message: "VSync" }),
  "ui.player.size.large": msg({ id: "ui.player.size.large", message: "Large" }),
  "ui.player.size.medium": msg({ id: "ui.player.size.medium", message: "Medium" }),
  "ui.player.size.small": msg({ id: "ui.player.size.small", message: "Small" }),
  "ui.player.startToSee": msg({ id: "ui.player.startToSee", message: "Start the game to see these." }),
  "ui.player.stateDownloaded": msg({ id: "ui.player.stateDownloaded", message: "Downloaded {fileName}" }),
  "ui.player.statesIntro": msg({
    id: "ui.player.statesIntro",
    message: "Pick a picture to load it. Saves go to the outlined slot.",
  }),
  "ui.player.tab.capture": msg({ id: "ui.player.tab.capture", message: "Capture" }),
  "ui.player.tab.core": msg({ id: "ui.player.tab.core", message: "Core options" }),
  "ui.player.tab.picture": msg({ id: "ui.player.tab.picture", message: "Picture" }),
  "ui.player.tab.play": msg({ id: "ui.player.tab.play", message: "Play" }),
  "ui.player.tab.save": msg({ id: "ui.player.tab.save", message: "In-game save" }),
  "ui.player.tab.states": msg({ id: "ui.player.tab.states", message: "Save states" }),
  "ui.player.whereStopped": msg({ id: "ui.player.whereStopped", message: "Where you stopped" }),
  "ui.player.saveInSlot": msg({ id: "ui.player.saveInSlot", message: "Save to slot {slot}" }),
  "ui.player.restart": msg({ id: "ui.player.restart", message: "Restart" }),
  "ui.player.rewind": msg({ id: "ui.player.rewind", message: "Rewind (hold)" }),
  "ui.player.fastForward": msg({ id: "ui.player.fastForward", message: "Fast forward" }),
  "ui.player.load": msg({ id: "ui.player.load", message: "Load" }),
  "ui.player.mute": msg({ id: "ui.player.mute", message: "Mute" }),
  "ui.player.unmute": msg({ id: "ui.player.unmute", message: "Unmute" }),
  "ui.player.volume": msg({ id: "ui.player.volume", message: "Volume" }),
  "ui.player.disc": msg({ id: "ui.player.disc", message: "Disc {disc} of {count}, switch disc" }),
  "ui.player.exitFullscreen": msg({ id: "ui.player.exitFullscreen", message: "Exit fullscreen" }),
  "ui.player.controls": msg({ id: "ui.player.controls", message: "Controls" }),
  "ui.player.cheats": msg({ id: "ui.player.cheats", message: "Cheats" }),
  "ui.player.screenshot": msg({ id: "ui.player.screenshot", message: "Screenshot" }),
  "ui.player.slot": msg({ id: "ui.player.slot", message: "Slot {slot}" }),
  "ui.player.slotEmpty": msg({ id: "ui.player.slotEmpty", message: "Slot {slot} is empty" }),
  "ui.player.loadSlotFailed": msg({ id: "ui.player.loadSlotFailed", message: "Slot {slot} could not be loaded." }),
  "ui.player.emptySlot": msg({ id: "ui.player.emptySlot", message: "Empty" }),
  "ui.player.storageOff": msg({
    id: "ui.player.storageOff",
    message: "Save storage is off, so save states cannot be stored or loaded.",
  }),
  "ui.player.savesOff": msg({
    id: "ui.player.savesOff",
    message: "Save storage is off, so in-game saves are not stored.",
  }),
  "ui.player.stateFailed": msg({ id: "ui.player.stateFailed", message: "The save state could not be stored." }),
  "ui.saves.emulator.slotLabel": msg({ id: "ui.saves.emulator.slotLabel", message: "Slot" }),
  "ui.saves.emulator.slot": msg({ id: "ui.saves.emulator.slot", message: "Slot {slot}: {size}, {date}" }),
  "ui.saves.emulator.deleteSlot": msg({ id: "ui.saves.emulator.deleteSlot", message: "Delete slot {slot}" }),
  "ui.test.msu1.add": msg({ id: "ui.test.msu1.add", message: "Add MSU-1 pack" }),
  "ui.test.msu1.replace": msg({ id: "ui.test.msu1.replace", message: "Replace MSU-1 pack" }),
  "ui.test.msu1.remove": msg({ id: "ui.test.msu1.remove", message: "Remove MSU-1 pack" }),
  "ui.test.msu1.loading": msg({ id: "ui.test.msu1.loading", message: "Preparing MSU-1 pack…" }),
  "ui.test.msu1.attached": msg({ id: "ui.test.msu1.attached", message: "MSU-1 pack attached" }),
  "ui.test.msu1.failed": msg({ id: "ui.test.msu1.failed", message: "Could not attach the MSU-1 pack." }),
  "ui.test.saveId": msg({ id: "ui.test.saveId", message: "Save ID" }),
  "ui.test.playerFailed.summary": msg({
    id: "ui.test.playerFailed.summary",
    message: "The emulator could not be loaded.",
  }),
  "ui.test.playerFailed.detail": msg({
    id: "ui.test.playerFailed.detail",
    message: "Check your connection, then try again.",
  }),
  "ui.test.playerSlow.summary": msg({
    id: "ui.test.playerSlow.summary",
    message: "The emulator is taking a long time to load.",
  }),
  "ui.test.playerSlow.detail": msg({
    id: "ui.test.playerSlow.detail",
    message: "Check your connection. The game starts as soon as it has loaded.",
  }),
  "ui.test.msu1.readFailed": msg({ id: "ui.test.msu1.readFailed", message: "The MSU-1 pack could not be read." }),
  "ui.test.msu1.snesRequired": msg({
    id: "ui.test.msu1.snesRequired",
    message: "Load a Super Nintendo ROM to play an MSU-1 pack.",
  }),
  "ui.weaveExport.includeMsu1": msg({ id: "ui.weaveExport.includeMsu1", message: "Include the selected MSU-1 pack" }),
  "ui.msu1.title": msg({ id: "ui.msu1.title", message: "Rename an MSU-1 audio pack" }),
  "ui.msu1.description": msg({
    id: "ui.msu1.description",
    message:
      "Choose a folder, a ZIP or .msu1 archive, or individual .msu and .pcm files. Download the pack named for {name}, test it with the ROM or include it in a weave.",
  }),
  "ui.msu1.chooseFolder": msg({ id: "ui.msu1.chooseFolder", message: "Choose pack folder" }),
  "ui.msu1.chooseFiles": msg({ id: "ui.msu1.chooseFiles", message: "Choose pack files" }),
  "ui.msu1.needsName": msg({ id: "ui.msu1.needsName", message: "Enter an output file name to name the pack after." }),
  "ui.msu1.reading": msg({ id: "ui.msu1.reading", message: "Reading the pack…" }),
  "ui.msu1.summary": msg({
    id: "ui.msu1.summary",
    message: "{count} {count, plural, one {track} other {tracks}} from {pack}, renamed to {name}.",
  }),
  "ui.msu1.noDataFile": msg({
    id: "ui.msu1.noDataFile",
    message: "The pack has no .msu file. Most emulators turn MSU-1 on only when {file} is beside the ROM.",
  }),
  "ui.msu1.missingTracks": msg({ id: "ui.msu1.missingTracks", message: "Tracks with no file: {tracks}." }),
  "ui.msu1.badTracks": msg({
    id: "ui.msu1.badTracks",
    message: "Check the header, audio frames or loop point of tracks {tracks}.",
  }),
  "ui.msu1.download": msg({ id: "ui.msu1.download", message: "Download renamed pack" }),
  "ui.msu1.working": msg({ id: "ui.msu1.working", message: "Writing ZIP…" }),
  "ui.msu1.downloadAgain": msg({ id: "ui.msu1.downloadAgain", message: "Download {fileName}" }),
  "ui.lpl.title": msg({ id: "ui.lpl.title", message: "Make a RetroArch playlist" }),
  "ui.lpl.description": msg({
    id: "ui.lpl.description",
    message:
      "RetroArch lists each game in the playlist under the name Identify found. Enter the database name and the folder these files are in on the device that runs RetroArch, then copy the .lpl file to RetroArch's playlists folder.",
  }),
  "ui.lpl.dbName": msg({ id: "ui.lpl.dbName", message: "Database name" }),
  "ui.lpl.pathPrefix": msg({ id: "ui.lpl.pathPrefix", message: "Folder on the device" }),
  "ui.lpl.badDbName": msg({
    id: "ui.lpl.badDbName",
    message: "A database name is a file name: leave out / and \\.",
  }),
  "ui.lpl.unidentified": msg({
    id: "ui.lpl.unidentified",
    message: "Identify could not name {count, plural, one {this file} other {these files}}:",
  }),
  "ui.lpl.allowUnidentified": msg({
    id: "ui.lpl.allowUnidentified",
    message: "{count, plural, one {List it under its file name} other {List them under their file names}}",
  }),
  "ui.lpl.duplicate": msg({
    id: "ui.lpl.duplicate",
    message: "Two files give the path {path}. Add each game once.",
  }),
  "ui.lpl.download": msg({ id: "ui.lpl.download", message: "Download playlist" }),
  "ui.lpl.downloadFile": msg({ id: "ui.lpl.downloadFile", message: "Download {fileName}" }),
  "ui.romHeader.title": msg({ id: "ui.romHeader.title", message: "ROM header" }),
  "ui.romHeader.description": msg({
    id: "ui.romHeader.description",
    message:
      "The details the game stores in its own header. The buttons write a copy with a header change and leave your file as it is.",
  }),
  "ui.romHeader.reading": msg({ id: "ui.romHeader.reading", message: "Reading the header…" }),
  "ui.romHeader.system": msg({ id: "ui.romHeader.system", message: "System" }),
  "ui.romHeader.gameTitle": msg({ id: "ui.romHeader.gameTitle", message: "Title" }),
  "ui.romHeader.gameCode": msg({ id: "ui.romHeader.gameCode", message: "Game code" }),
  "ui.romHeader.maker": msg({ id: "ui.romHeader.maker", message: "Maker" }),
  "ui.romHeader.region": msg({ id: "ui.romHeader.region", message: "Region" }),
  "ui.romHeader.version": msg({ id: "ui.romHeader.version", message: "Version" }),
  "ui.romHeader.cartridge": msg({ id: "ui.romHeader.cartridge", message: "Cartridge" }),
  "ui.romHeader.romSize": msg({ id: "ui.romHeader.romSize", message: "ROM size" }),
  "ui.romHeader.saveType": msg({ id: "ui.romHeader.saveType", message: "Save type" }),
  "ui.romHeader.saveSize": msg({ id: "ui.romHeader.saveSize", message: "Save size" }),
  "ui.romHeader.byteOrder": msg({ id: "ui.romHeader.byteOrder", message: "Byte order" }),
  "ui.romHeader.removableHeader": msg({ id: "ui.romHeader.removableHeader", message: "Copier header" }),
  "ui.romHeader.removableHeaderValue": msg({
    id: "ui.romHeader.removableHeaderValue",
    message: "{kind}, {bytes} bytes",
  }),
  "ui.romHeader.checksum": msg({ id: "ui.romHeader.checksum", message: "Checksum" }),
  "ui.romHeader.checksumValid": msg({ id: "ui.romHeader.checksumValid", message: "{stored}, correct" }),
  "ui.romHeader.checksumInvalid": msg({
    id: "ui.romHeader.checksumInvalid",
    message: "{stored}, should be {expected}",
  }),
  "ui.romHeader.removeHeader": msg({ id: "ui.romHeader.removeHeader", message: "Remove {bytes}-byte header" }),
  "ui.romHeader.addHeader": msg({ id: "ui.romHeader.addHeader", message: "Add a blank copier header" }),
  "ui.romHeader.repairChecksum": msg({ id: "ui.romHeader.repairChecksum", message: "Fix the checksum" }),
  "ui.romHeader.byteOrderAction": msg({ id: "ui.romHeader.byteOrderAction", message: "Convert to .{order}" }),
  "ui.romHeader.working": msg({ id: "ui.romHeader.working", message: "Writing the copy…" }),
  "ui.romHeader.download": msg({ id: "ui.romHeader.download", message: "Download {fileName}" }),
  "ui.romHeader.nothingToFix": msg({ id: "ui.romHeader.nothingToFix", message: "The header needs no changes." }),
  "ui.romHeader.severalRoms": msg({
    id: "ui.romHeader.severalRoms",
    message: "This archive holds several ROMs. Extract one of them first.",
  }),
  "ui.romHeader.noHeader": msg({
    id: "ui.romHeader.noHeader",
    message: "ROM Weaver found no ROM header that it can read in {fileName}.",
  }),
  "ui.combinedPatch.romChoice.title": msg({ id: "ui.combinedPatch.romChoice.title", message: "Use this ROM as" }),
  "ui.combinedPatch.romChoice.subtitle": msg({
    id: "ui.combinedPatch.romChoice.subtitle",
    message: "{name} - an Original ROM is already loaded.",
  }),
  "ui.combinedPatch.romChoice.replace": msg({
    id: "ui.combinedPatch.romChoice.replace",
    message: "Replace the Original ROM",
  }),
  "ui.combinedPatch.romChoice.replaceNote": msg({
    id: "ui.combinedPatch.romChoice.replaceNote",
    message: "Stay in Patches & cheats with this ROM as the original.",
  }),
  "ui.combinedPatch.romChoice.modified": msg({
    id: "ui.combinedPatch.romChoice.modified",
    message: "Use as the Modified ROM",
  }),
  "ui.combinedPatch.romChoice.modifiedNote": msg({
    id: "ui.combinedPatch.romChoice.modifiedNote",
    message: "Switch to Modified ROM and compare it with the current original.",
  }),
  "ui.combinedPatch.unavailable": msg({
    id: "ui.combinedPatch.unavailable",
    message: "The combined patch is unavailable in this browser.",
  }),
  "ui.secondary.downloadRom": msg({ id: "ui.secondary.downloadRom", message: "Download patched ROM" }),
  "ui.secondary.downloadThisRom": msg({ id: "ui.secondary.downloadThisRom", message: "Download this ROM" }),
  "ui.secondary.downloadWeave": msg({ id: "ui.secondary.downloadWeave", message: "Download the weave" }),
  "ui.weaveExport.cheatSteps": msg({
    id: "ui.weaveExport.cheatSteps",
    message: "Each enabled cheat becomes a separate patch. Recipients can switch cheats on or off.",
  }),
  "ui.create.needsModified": msg({ id: "ui.create.needsModified", message: "Add your modified ROM" }),
  "ui.apply.needsRom": msg({ id: "ui.apply.needsRom", message: "Choose your original ROM" }),
  "ui.apply.outputFilename": msg({ id: "ui.apply.outputFilename", message: "Output filename (no extension)" }),
  "ui.apply.outputOptions.compression": msg({
    id: "ui.apply.outputOptions.compression",
    message: "Compression defaults come from Settings › Compression and apply to compressed output.",
  }),
  "ui.apply.outputOptions.containers": msg({
    id: "ui.apply.outputOptions.containers",
    message: "Container formats are produced directly.",
  }),
  "ui.apply.outputOptions.filename": msg({
    id: "ui.apply.outputOptions.filename",
    message: "Set the filename without an extension; the format selector controls it.",
  }),
  "ui.apply.outputOptions.output": msg({ id: "ui.apply.outputOptions.output", message: "Output" }),
  "ui.apply.outputOptions.title": msg({ id: "ui.apply.outputOptions.title", message: "Output options" }),
  "ui.apply.postDownload": msg({ id: "ui.apply.postDownload", message: "Download after patching" }),
  "ui.apply.postTest": msg({ id: "ui.apply.postTest", message: "Open the Emulator after patching" }),
  "ui.apply.tutorial.addFiles.body": msg({
    id: "ui.apply.tutorial.addFiles.body",
    message:
      "Drop a ROM and its patches here: single files, a folder, a ZIP or 7z archive, or a weave. ROM Weaver sorts each file onto the right card.",
  }),
  "ui.apply.tutorial.addFiles.title": msg({ id: "ui.apply.tutorial.addFiles.title", message: "Add your files" }),
  "ui.apply.tutorial.applyDownload": msg({ id: "ui.apply.tutorial.applyDownload", message: "Apply & download" }),
  "ui.apply.tutorial.browse": msg({ id: "ui.apply.tutorial.browse", message: "Add files" }),
  "ui.apply.tutorial.checks": msg({ id: "ui.apply.tutorial.checks", message: "Properties" }),
  "ui.apply.tutorial.createWeave": msg({ id: "ui.apply.tutorial.createWeave", message: "Start a practice weave" }),
  "ui.apply.tutorial.downloadTestWeave": msg({
    id: "ui.apply.tutorial.downloadTestWeave",
    message: "Download a test weave",
  }),
  "ui.apply.tutorial.dropFiles": msg({ id: "ui.apply.tutorial.dropFiles", message: "Drop files or a folder" }),
  "ui.apply.tutorial.header": msg({ id: "ui.apply.tutorial.header", message: "Header options" }),
  "ui.apply.tutorial.loading": msg({
    id: "ui.apply.tutorial.loading",
    message: "Unpacking a tiny ROM and two patches, then checking each one.",
  }),
  "ui.apply.tutorial.moveDown": msg({ id: "ui.apply.tutorial.moveDown", message: "Move down" }),
  "ui.apply.tutorial.moveUp": msg({ id: "ui.apply.tutorial.moveUp", message: "Move up" }),
  "ui.apply.tutorial.output.body": msg({
    id: "ui.apply.tutorial.output.body",
    message:
      "Choose a name and a format. The ROM's own format, such as .nes, downloads the patched ROM itself; ZIP or 7z wraps it in an archive. Your original file is not changed.",
  }),
  "ui.apply.tutorial.output.title": msg({ id: "ui.apply.tutorial.output.title", message: "Apply & download" }),
  "ui.apply.tutorial.patchDetails": msg({ id: "ui.apply.tutorial.patchDetails", message: "Patch details" }),
  "ui.apply.tutorial.patches.body": msg({
    id: "ui.apply.tutorial.patches.body",
    message:
      "Patches apply from the top of the list down; switch one off to leave it out. The practice patches turn HELLO into ROM and WORLD into WEAVER, and both were made for the original ROM, so their order doesn't matter. Cheats join this list and apply like any other patch; leave them off for the expected ROM WEAVER result.",
  }),
  "ui.apply.tutorial.patches.title": msg({ id: "ui.apply.tutorial.patches.title", message: "Patches and cheats" }),
  "ui.apply.tutorial.remove": msg({ id: "ui.apply.tutorial.remove", message: "Remove" }),
  "ui.apply.tutorial.replacePatch": msg({ id: "ui.apply.tutorial.replacePatch", message: "Replace patch" }),
  "ui.apply.tutorial.identify.title": msg({
    id: "ui.apply.tutorial.identify.title",
    message: "Or identify your original ROM",
  }),
  "ui.apply.tutorial.identify.body": msg({
    id: "ui.apply.tutorial.identify.body",
    message:
      "Before adding a ROM, Identify can search by game name or checksum. Choose a title, then its release, to set the expected ROM checks. This search hides once a ROM is added or the patches already supply checks. In Detailed view, the ROM’s Identify drawer shows database matches, region and revision when available. The homebrew practice ROM has no public database entry.",
  }),
  "ui.apply.tutorial.identify.tryIt": msg({
    id: "ui.apply.tutorial.identify.tryIt",
    message: "Search a game name or checksum, or press Continue to use the practice files.",
  }),
  "ui.apply.tutorial.rom.body": msg({
    id: "ui.apply.tutorial.rom.body",
    message:
      "A patch only works on the exact ROM it was made for, so this card lists the ROM's checksums. The practice ROM, hello-world.nes, is a tiny homebrew game made for this guide.",
  }),
  "ui.apply.tutorial.rom.title": msg({ id: "ui.apply.tutorial.rom.title", message: "Check your original ROM" }),
  "ui.apply.tutorial.sampleBusy": msg({
    id: "ui.apply.tutorial.sampleBusy",
    message: "Your files are still on the bench. Remove them first to load the sample files.",
  }),
  "ui.apply.tutorial.sampleLoadFailed": msg({
    id: "ui.apply.tutorial.sampleLoadFailed",
    message: "Couldn't load the practice files. Check your connection and try again.",
  }),
  "ui.apply.tutorial.startApply": msg({ id: "ui.apply.tutorial.startApply", message: "Start a practice run" }),
  "ui.apply.tutorial.toggle": msg({ id: "ui.apply.tutorial.toggle", message: "On / Off" }),
  "ui.apply.tutorial.rom.tryIt": msg({
    id: "ui.apply.tutorial.rom.tryIt",
    message: "Open Properties to see the CRC32, MD5 and SHA-1.",
  }),
  "ui.apply.tutorial.patches.tryIt": msg({
    id: "ui.apply.tutorial.patches.tryIt",
    message: "Switch a patch off, or open its menu to add a practice cheat.",
  }),
  "ui.apply.tutorial.addFiles.tryIt": msg({
    id: "ui.apply.tutorial.addFiles.tryIt",
    message: "Add a ROM and at least one patch. No files yet? Use ours: a tiny free game and two patches.",
  }),
  "ui.apply.tutorial.addFiles.readyTryIt": msg({
    id: "ui.apply.tutorial.addFiles.readyTryIt",
    message: "Your files are in. Continue to look at them.",
  }),
  "ui.apply.tutorial.archives": msg({ id: "ui.apply.tutorial.archives", message: "ZIP, 7z and weaves" }),
  "ui.apply.tutorial.practiceFiles": msg({ id: "ui.apply.tutorial.practiceFiles", message: "Practice files" }),
  "ui.apply.tutorial.addCheats": msg({ id: "ui.apply.tutorial.addCheats", message: "Add cheats to the patch order" }),
  "ui.apply.tutorial.output.tryIt": msg({
    id: "ui.apply.tutorial.output.tryIt",
    message: "Press Apply & download. The guide closes when the download starts.",
  }),
  "ui.apply.tutorial.outputName": msg({ id: "ui.apply.tutorial.outputName", message: "Output name" }),
  "ui.apply.tutorial.format": msg({ id: "ui.apply.tutorial.format", message: "Format" }),
  "ui.create.tutorial.original.title": msg({
    id: "ui.create.tutorial.original.title",
    message: "Start from the original ROM",
  }),
  "ui.create.tutorial.original.body": msg({
    id: "ui.create.tutorial.original.body",
    message: "This is the unchanged game. The patch you make records every byte that differs from it.",
  }),
  "ui.create.tutorial.original.tryIt": msg({
    id: "ui.create.tutorial.original.tryIt",
    message: "Open Properties to see its checksums.",
  }),
  "ui.create.tutorial.modified.title": msg({ id: "ui.create.tutorial.modified.title", message: "Add the changed ROM" }),
  "ui.create.tutorial.modified.body": msg({
    id: "ui.create.tutorial.modified.body",
    message:
      "Modified is the result you want the patch to produce. If the two files landed in the wrong slots, Swap trades them.",
  }),
  "ui.create.tutorial.modified.tryIt": msg({
    id: "ui.create.tutorial.modified.tryIt",
    message: "Press Swap twice to see it flip and flip back.",
  }),
  "ui.create.tutorial.addFiles.body": msg({
    id: "ui.create.tutorial.addFiles.body",
    message: "Drop files here or press Add files to replace either ROM.",
  }),
  "ui.create.tutorial.addFiles.title": msg({
    id: "ui.create.tutorial.addFiles.title",
    message: "Add more files any time",
  }),
  "ui.create.tutorial.addFiles.tryIt": msg({
    id: "ui.create.tutorial.addFiles.tryIt",
    message: "Nothing to add for this run. Continue.",
  }),
  "ui.create.tutorial.cheats.title": msg({
    id: "ui.create.tutorial.cheats.title",
    message: "Optional: build from patches & cheats",
  }),
  "ui.create.tutorial.cheats.body": msg({
    id: "ui.create.tutorial.cheats.body",
    message:
      "Choose Patches & cheats above the file picker to build from ordered changes. Modified ROM is the default; switching modes keeps your inputs.",
  }),
  "ui.create.tutorial.cheats.tryIt": msg({
    id: "ui.create.tutorial.cheats.tryIt",
    message: "Switch to Patches & cheats and open the practice catalog.",
  }),
  "ui.create.tutorial.cheatCodes": msg({ id: "ui.create.tutorial.cheatCodes", message: "Patches & cheats" }),
  "ui.create.tutorial.pickCheats": msg({
    id: "ui.create.tutorial.pickCheats",
    message: "Pick from the cheat database",
  }),
  "ui.create.tutorial.output.title": msg({
    id: "ui.create.tutorial.output.title",
    message: "Create and download the patch",
  }),
  "ui.create.tutorial.output.body": msg({
    id: "ui.create.tutorial.output.body",
    message: "Pick a name and a patch format. Your two ROMs are not changed.",
  }),
  "ui.create.tutorial.output.tryIt": msg({
    id: "ui.create.tutorial.output.tryIt",
    message: "Press Create & download patch. The guide closes when the download starts.",
  }),
  "ui.create.tutorial.swap": msg({ id: "ui.create.tutorial.swap", message: "Swap" }),
  "ui.create.tutorial.archive": msg({ id: "ui.create.tutorial.archive", message: "Archive" }),
  "ui.create.tutorial.createDownload": msg({ id: "ui.create.tutorial.createDownload", message: "Create & download" }),
  "ui.test.save.preview": msg({
    id: "ui.test.save.preview",
    message:
      "Save loaded and game restarted as a preview: progress in it is not stored. Import it in Saves & storage to keep it.",
  }),
  "ui.test.save.cardPreview": msg({
    id: "ui.test.save.cardPreview",
    message:
      "Save loaded as a preview: it comes from the Save editor, your GameCube card already has this save, or save storage is off. Progress in this game is not stored.",
  }),
  "ui.test.save.warnings": msg({ id: "ui.test.save.warnings", message: "Check the save in the game: {warnings}." }),
  "ui.test.closedGame.summary": msg({
    id: "ui.test.closedGame.summary",
    message: "{fileName} was closed to free memory.",
  }),
  "ui.test.closedGame.detail": msg({
    id: "ui.test.closedGame.detail",
    message:
      "Another action started, or more than 1 GiB of files was added, while it was paused. Its in-game save is kept, so load it again to continue.",
  }),
  "ui.test.weaveSavesSkipped": msg({
    id: "ui.test.weaveSavesSkipped",
    message: "A save does not load with a weave. Add {fileNames} again once the game is running.",
  }),
  "ui.test.saveOffer.summary": msg({
    id: "ui.test.saveOffer.summary",
    message: "Copy this save?",
  }),
  "ui.test.saveOffer.summaryMany": msg({
    id: "ui.test.saveOffer.summaryMany",
    message: "Copy one of these saves?",
  }),
  "ui.test.saveOffer.source": msg({
    id: "ui.test.saveOffer.source",
    message: "{fileName}, {date}",
  }),
  "ui.test.saveOffer.copied.summary": msg({
    id: "ui.test.saveOffer.copied.summary",
    message: "Copied from {fileName}",
  }),
  "ui.test.saveOffer.copied.detail": msg({
    id: "ui.test.saveOffer.copied.detail",
    message: "The game restarted.",
  }),
  "ui.test.saveOffer.undo": msg({
    id: "ui.test.saveOffer.undo",
    message: "Undo",
  }),
  "ui.test.saveOffer.undoFailed": msg({
    id: "ui.test.saveOffer.undoFailed",
    message: "Could not undo the copy.",
  }),
  "ui.test.saveOffer.copy": msg({
    id: "ui.test.saveOffer.copy",
    message: "Copy save",
  }),
  "ui.test.saveOffer.copyNamed": msg({
    id: "ui.test.saveOffer.copyNamed",
    message: "Copy save from {fileName}",
  }),
  "ui.test.saveOffer.failed": msg({
    id: "ui.test.saveOffer.failed",
    message: "Could not copy the save.",
  }),
  "ui.test.saveUnread.summary": msg({
    id: "ui.test.saveUnread.summary",
    message: "The stored save could not be read, so the game started without it.",
  }),
  "ui.test.saveUnread.detail": msg({
    id: "ui.test.saveUnread.detail",
    message:
      "Any stored save is unchanged. If there is one, an in-game save you make now is kept beside it in Saves & storage. Load the game again to retry.",
  }),
  "ui.test.cardSetAside.summary": msg({
    id: "ui.test.cardSetAside.summary",
    message: "The stored memory card was the wrong size, so the game started with a new one.",
  }),
  "ui.test.cardSetAside.detail": msg({
    id: "ui.test.cardSetAside.detail",
    message:
      "The old card is kept in Saves & storage as “PlayStation 2 memory card (wrong size)”. The new card saves as usual.",
  }),
  "ui.test.storageOff.summary": msg({
    id: "ui.test.storageOff.summary",
    message: "Your saves are not being kept.",
  }),
  "ui.test.storageOff.detail": msg({
    id: "ui.test.storageOff.detail",
    message:
      "Save storage is off, so in-game saves are lost when the game closes. To keep them, turn on “Store emulator saves on this device” in Settings.",
  }),
  "ui.test.saveNotStored.summary": msg({
    id: "ui.test.saveNotStored.summary",
    message: "Your last save could not be stored.",
  }),
  "ui.test.saveNotStored.detail": msg({
    id: "ui.test.saveNotStored.detail",
    message: "Free up storage space, then save again.",
  }),
  "ui.test.tutorial.load.title": msg({ id: "ui.test.tutorial.load.title", message: "A game is loaded" }),
  "ui.test.tutorial.load.body": msg({
    id: "ui.test.tutorial.load.body",
    message: "The practice ROM is a tiny homebrew NES game. You can also drop your own ROMs or archives here.",
  }),
  "ui.test.tutorial.chooseRom": msg({ id: "ui.test.tutorial.chooseRom", message: "Choose another ROM" }),
  "ui.test.tutorial.unload": msg({ id: "ui.test.tutorial.unload", message: "Stop and unload" }),
  "ui.test.tutorial.play.title": msg({ id: "ui.test.tutorial.play.title", message: "Play it" }),
  "ui.test.tutorial.play.body": msg({
    id: "ui.test.tutorial.play.body",
    message: "The game runs in your browser. The player menu has controls, save states and in-game saves.",
  }),
  "ui.test.tutorial.play.tryIt": msg({
    id: "ui.test.tutorial.play.tryIt",
    message: "Start the game, then open the player menu.",
  }),
  "ui.test.tutorial.controls": msg({ id: "ui.test.tutorial.controls", message: "Emulator controls" }),
  "ui.apply.validation.conflictingChecksum": msg({
    id: "ui.apply.validation.conflictingChecksum",
    message: "Patch {index} {side} {algorithm} conflicts with the checksum built into the patch",
  }),
  "ui.apply.validation.malformedChecksum": msg({
    id: "ui.apply.validation.malformedChecksum",
    message: "Patch {index} {side} {algorithm} is malformed",
  }),
  "ui.apply.validation.overrideChecksum": msg({
    id: "ui.apply.validation.overrideChecksum",
    message: "Apply anyway despite patch and ROM check mismatch",
  }),
  "ui.file.identified": msg({ id: "ui.file.identified", message: "Identified" }),
  "ui.checks.copy": msg({ id: "ui.checks.copy", message: "Copy {label} {value}" }),
  "ui.checks.matches": msg({ id: "ui.checks.matches", message: "matches" }),
  "ui.checks.matchesRom": msg({ id: "ui.checks.matchesRom", message: "Matches the ROM" }),
  "ui.checks.mismatch": msg({ id: "ui.checks.mismatch", message: "mismatch" }),
  "ui.checks.mismatchesRom": msg({ id: "ui.checks.mismatchesRom", message: "Does not match the ROM" }),
  "ui.checks.title": msg({ id: "ui.checks.title", message: "Properties" }),
  "ui.checks.value": msg({ id: "ui.checks.value", message: "value" }),
  "ui.common.cancelOperation": msg({ id: "ui.common.cancelOperation", message: "Cancel operation" }),
  "ui.common.download": msg({ id: "ui.common.download", message: "Download" }),
  "ui.common.file": msg({ id: "ui.common.file", message: "file" }),
  "ui.common.moreInfo": msg({ id: "ui.common.moreInfo", message: "More info" }),
  "ui.common.remove": msg({ id: "ui.common.remove", message: "Remove" }),
  "ui.drop.addFiles": msg({ id: "ui.drop.addFiles", message: "Add files" }),
  "ui.drop.readingFolder": msg({ id: "ui.drop.readingFolder", message: "Reading folder…" }),
  "ui.file.files": msg({ id: "ui.file.files", message: "Files" }),
  "ui.file.patchTarget": msg({ id: "ui.file.patchTarget", message: "Apply patch into" }),
  "ui.home.bring": msg({ id: "ui.home.bring", message: "Bring" }),
  "ui.home.weaveProof": msg({ id: "ui.home.weaveProof", message: "The weave is the proof" }),
  "ui.home.weaveProofDescription": msg({
    id: "ui.home.weaveProofDescription",
    message:
      "A weave records the input checksum, every patch in order, and the expected output. Months later you can show where a file came from, or hand the weave to someone and they get the same bytes.",
  }),
  "ui.home.cliFoot": msg({
    id: "ui.home.cliFoot",
    message:
      "Release binaries have the identify and cheat databases built in, including those from cargo-binstall and mise. A cargo install source build needs rom-weaver setup to download them. Every install method, with checksums and shell completions, is in the install guide.",
  }),
  "ui.home.cliItem2": msg({
    id: "ui.home.cliItem2",
    message: "Every command can print line-delimited JSON for scripts.",
  }),
  "ui.home.cliItem3": msg({
    id: "ui.home.cliItem3",
    message: "Script batch jobs: compress, verify, and patch from the command line.",
  }),
  "ui.home.cliWalkthrough": msg({ id: "ui.home.cliWalkthrough", message: "Get started with the CLI" }),
  "ui.home.codecCompressionSettings": msg({
    id: "ui.home.codecCompressionSettings",
    message: "with codec-aware compression settings",
  }),
  "ui.home.containers": msg({ id: "ui.home.containers", message: "Containers" }),
  "ui.home.copierHeader": msg({ id: "ui.home.copierHeader", message: "with copier-header detection and repair" }),
  "ui.home.filesStayDescription": msg({
    id: "ui.home.filesStayDescription",
    message: "Files are read and saved on your device.",
  }),
  "ui.home.flowApplyBring": msg({
    id: "ui.home.flowApplyBring",
    message: "A ROM and one or more patches, in any order you choose.",
  }),
  "ui.home.flowApplyGet": msg({
    id: "ui.home.flowApplyGet",
    message: "The patched ROM with checksums checked. Save the chain as a weave to replay or share it.",
  }),
  "ui.home.flowWeaveBringAfter": msg({ id: "ui.home.flowWeaveBringAfter", message: "someone sent you." }),
  "ui.home.flowWeaveBringBefore": msg({
    id: "ui.home.flowWeaveBringBefore",
    message: "A patch chain you have set up in Apply, or a",
  }),
  "ui.home.flowWeaveGet": msg({
    id: "ui.home.flowWeaveGet",
    message:
      "One file that pins patch order, expected checksums, and output names. Open it and the workflow is ready to run.",
  }),
  "ui.home.flowCreateBring": msg({
    id: "ui.home.flowCreateBring",
    message: "An original file and your modified copy.",
  }),
  "ui.home.flowCreateGet": msg({
    id: "ui.home.flowCreateGet",
    message: "A patch in the format you choose, small enough to share.",
  }),
  "ui.home.flowTestBring": msg({ id: "ui.home.flowTestBring", message: "A ROM you just patched, or one from disk." }),
  "ui.home.flowTestGet": msg({
    id: "ui.home.flowTestGet",
    message: "The ROM running in this tab, so you can check the patch before you save it.",
  }),
  "ui.home.formatsTitle": msg({
    id: "ui.home.formatsTitle",
    message: "Open any of these directly, with no need to extract first.",
  }),
  "ui.home.frontendsDescription": msg({
    id: "ui.home.frontendsDescription",
    message: "Pick the one that fits the job. Both use the same engine.",
  }),
  "ui.home.frontendsEyebrow": msg({ id: "ui.home.frontendsEyebrow", message: "One engine, two frontends" }),
  "ui.home.frontendsTitle": msg({
    id: "ui.home.frontendsTitle",
    message: "The same Rust core, in a tab or in a shell.",
  }),
  "ui.home.fullInstallGuide": msg({ id: "ui.home.fullInstallGuide", message: "Other install methods" }),
  "ui.home.fullTable": msg({ id: "ui.home.fullTable", message: "full table" }),
  "ui.home.get": msg({ id: "ui.home.get", message: "Get" }),
  "ui.home.installCli": msg({ id: "ui.home.installCli", message: "Install the CLI" }),
  "ui.home.installWith": msg({ id: "ui.home.installWith", message: "Install with one of" }),
  "ui.home.lede": msg({
    id: "ui.home.lede",
    message:
      "Add a ROM and its patches, an original and an edited ROM, or a ROM and its save. ROM Weaver opens the right tool.",
  }),
  "ui.home.localFirstEyebrow": msg({ id: "ui.home.localFirstEyebrow", message: "Why local-first" }),
  "ui.home.localFirstTitle": msg({
    id: "ui.home.localFirstTitle",
    message: "Your collection is yours. The tool should act like it.",
  }),
  "ui.home.loomCaption": msg({
    id: "ui.home.loomCaption",
    message:
      "Patches apply in the order shown, straight from their archives, with no files left in between. Save the list as a weave file so someone else can repeat it.",
  }),
  "ui.home.loomChecked": msg({ id: "ui.home.loomChecked", message: "SHA-1 checked" }),
  "ui.home.loomOriginal": msg({ id: "ui.home.loomOriginal", message: "Original" }),
  "ui.home.loomPatched": msg({ id: "ui.home.loomPatched", message: "Patched" }),
  "ui.home.mostUsed": msg({ id: "ui.home.mostUsed", message: "most used" }),
  "ui.home.nestedArchives": msg({ id: "ui.home.nestedArchives", message: "and nested archives" }),
  "ui.home.open": msg({ id: "ui.home.open", message: "Open" }),
  "ui.home.openFlow": msg({ id: "ui.home.openFlow", message: "Open {flow}" }),
  "ui.home.openSource": msg({ id: "ui.home.openSource", message: "Open source" }),
  "ui.home.openSourceDescription": msg({
    id: "ui.home.openSourceDescription",
    message: "AGPL-3.0 licensed. Read the code, build it yourself, or host the webapp on your own domain.",
  }),
  "ui.home.applyPatchCta": msg({ id: "ui.home.applyPatchCta", message: "Apply Patches" }),
  "ui.home.patches": msg({ id: "ui.home.patches", message: "Patches" }),
  "ui.home.reads": msg({ id: "ui.home.reads", message: "reads" }),
  "ui.home.readsAndWrites": msg({ id: "ui.home.readsAndWrites", message: "reads and writes" }),
  "ui.home.selfHostingGuide": msg({ id: "ui.home.selfHostingGuide", message: "Self-hosting guide" }),
  "ui.home.title": msg({ id: "ui.home.title", message: "Online ROM patcher and toolkit." }),
  "ui.home.titleEmphasis": msg({ id: "ui.home.titleEmphasis", message: "Keep your files on your device." }),
  "ui.home.practicePrompt": msg({ id: "ui.home.practicePrompt", message: "No files yet?" }),
  "ui.home.tryLink": msg({ id: "ui.home.tryLink", message: "Patch a practice ROM, step by step" }),
  "ui.home.webappFoot": msg({
    id: "ui.home.webappFoot",
    message: "Want your own copy? Host it yourself from static files or a Docker image.",
  }),
  "ui.home.webappItem1": msg({
    id: "ui.home.webappItem1",
    message: "No install, no account. Open a page and drop files in.",
  }),
  "ui.home.webappItem2": msg({
    id: "ui.home.webappItem2",
    message:
      "Cache the app in Settings before going offline. Databases, practice files, and emulator cores may need separate downloads.",
  }),
  "ui.home.webappItem4": msg({
    id: "ui.home.webappItem4",
    message: "Open a weave link and the patch chain is staged for you.",
  }),
  "ui.home.workflowsEyebrow": msg({ id: "ui.home.workflowsEyebrow", message: "Pick a workflow" }),
  "ui.home.writes": msg({ id: "ui.home.writes", message: "writes" }),
  "ui.home.aboutAudience": msg({
    id: "ui.home.aboutAudience",
    message:
      "It is made for people who play translations, fixes, and romhacks, and for anyone who keeps a library of dumps to check, convert, or tidy. The same engine also powers a command-line tool for batch jobs. You may also see the name written as Rom Weaver or RomWeaver.",
  }),
  "ui.home.aboutBody": msg({
    id: "ui.home.aboutBody",
    message:
      "ROM Weaver is a free, open-source ROM patcher and ROM toolkit that runs in your browser. Apply BPS, IPS, UPS, and xdelta patches, make a patch from an original and an edited ROM, compress disc images to CHD or RVZ, extract archives, identify a dump by its checksum, and add supported cheat codes, with nothing to install.",
  }),
  "ui.home.aboutTitle": msg({ id: "ui.home.aboutTitle", message: "What is ROM Weaver?" }),
  "ui.home.checksumTypes": msg({ id: "ui.home.checksumTypes", message: "{count} checksum types" }),
  "ui.home.containerFormats": msg({ id: "ui.home.containerFormats", message: "{count} archive and disc formats" }),
  "ui.home.factNoTelemetry": msg({ id: "ui.home.factNoTelemetry", message: "No account, no telemetry" }),
  "ui.home.factNoUpload": msg({ id: "ui.home.factNoUpload", message: "Nothing is uploaded" }),
  "ui.home.factOffline": msg({ id: "ui.home.factOffline", message: "Works offline" }),
  "ui.home.faqArchiveAnswer": msg({
    id: "ui.home.faqArchiveAnswer",
    message: "Yes. ROMs and patches inside ZIP, 7z, RAR, and nested archives open in place.",
  }),
  "ui.home.faqArchiveQuestion": msg({
    id: "ui.home.faqArchiveQuestion",
    message: "Can I drop a ZIP or 7z without extracting it?",
  }),
  "ui.home.faqCreateAnswer": msg({
    id: "ui.home.faqCreateAnswer",
    message:
      "Yes. Add the original ROM and your edited ROM, pick a format such as BPS, IPS, UPS, or xdelta, and download a patch you can share without sharing the game.",
  }),
  "ui.home.faqCreateQuestion": msg({ id: "ui.home.faqCreateQuestion", message: "Can I make my own ROM patch?" }),
  "ui.home.faqDiscAnswer": msg({
    id: "ui.home.faqDiscAnswer",
    message:
      "Open Compress, add the ISO, BIN/CUE, or GDI image, and choose CHD. GameCube and Wii ISOs can become RVZ. Extract turns CHD and RVZ files back into disc images.",
  }),
  "ui.home.faqDiscQuestion": msg({
    id: "ui.home.faqDiscQuestion",
    message: "How do I convert a disc image to CHD or RVZ?",
  }),
  "ui.home.faqFormatsAnswer": msg({
    id: "ui.home.faqFormatsAnswer",
    message:
      "IPS, BPS, UPS, xdelta, PPF, and many more, including patches inside ZIP, 7z, or RAR archives. The supported formats list above shows every one.",
  }),
  "ui.home.faqFormatsQuestion": msg({ id: "ui.home.faqFormatsQuestion", message: "Which patch formats can I apply?" }),
  "ui.home.faqFreeAnswer": msg({
    id: "ui.home.faqFreeAnswer",
    message: "Yes. It is free and open source under AGPL-3.0, and it needs no account.",
  }),
  "ui.home.faqFreeQuestion": msg({ id: "ui.home.faqFreeQuestion", message: "Is ROM Weaver free?" }),
  "ui.home.faqGamesAnswer": msg({
    id: "ui.home.faqGamesAnswer",
    message: "No. Bring your own files. Practice runs use a tiny homebrew NES ROM made for them.",
  }),
  "ui.home.faqGamesQuestion": msg({ id: "ui.home.faqGamesQuestion", message: "Does ROM Weaver include games?" }),
  "ui.home.faqMore": msg({ id: "ui.home.faqMore", message: "Read the full FAQ" }),
  "ui.home.faqOriginalAnswer": msg({
    id: "ui.home.faqOriginalAnswer",
    message: "Not in the browser. Any result downloads as a new file.",
  }),
  "ui.home.faqOriginalQuestion": msg({ id: "ui.home.faqOriginalQuestion", message: "Will it overwrite my original?" }),
  "ui.home.faqTitle": msg({ id: "ui.home.faqTitle", message: "Questions" }),
  "ui.home.faqUploadAnswer": msg({
    id: "ui.home.faqUploadAnswer",
    message: "No. Files are read and written on your device. There is no server that receives them.",
  }),
  "ui.home.faqUploadQuestion": msg({ id: "ui.home.faqUploadQuestion", message: "Are my ROMs or patches uploaded?" }),
  "ui.home.formatsEyebrow": msg({ id: "ui.home.formatsEyebrow", message: "See what’s supported" }),
  "ui.home.formatsHeading": msg({ id: "ui.home.formatsHeading", message: "Supported formats" }),
  "ui.home.formatsLink": msg({ id: "ui.home.formatsLink", message: "See every format" }),
  "ui.home.goCheats": msg({ id: "ui.home.goCheats", message: "Add cheats" }),
  "ui.home.prepareOffline": msg({ id: "ui.home.prepareOffline", message: "Prepare for offline use" }),
  "ui.apply.validation.fixChecksum": msg({
    id: "ui.apply.validation.fixChecksum",
    message: "Compare the expected ROM before bypassing checks (opens in a new tab)",
  }),
  "ui.home.goPpfUndo": msg({ id: "ui.home.goPpfUndo", message: "PPF undo" }),
  "ui.home.installMethod": msg({ id: "ui.home.installMethod", message: "Install method" }),
  "ui.home.installMethodGuide": msg({ id: "ui.home.installMethodGuide", message: "{method} install guide" }),
  "ui.home.patchFormats": msg({ id: "ui.home.patchFormats", message: "{count} patch formats" }),
  "ui.home.eyebrow": msg({
    id: "ui.home.eyebrow",
    message: "Patch, convert, identify, and test ROMs · free and open source",
  }),
  "ui.home.alsoMore": msg({
    id: "ui.home.alsoMore",
    message: "Also compress disc images, edit saves, trim ROMs, add cheats, and more.",
  }),
  "ui.home.seeEveryTool": msg({ id: "ui.home.seeEveryTool", message: "See every tool" }),
  "ui.about.mismatchQuestion": msg({
    id: "ui.about.mismatchQuestion",
    message: "Why does my ROM not match the patch?",
  }),
  "ui.about.mismatchAnswer": msg({
    id: "ui.about.mismatchAnswer",
    message: "It is usually the wrong region or revision, has a header, or is already patched.",
  }),
  "ui.about.supportedFormats": msg({ id: "ui.about.supportedFormats", message: "See all supported formats" }),
  "ui.nav.groupCheats": msg({ id: "ui.nav.groupCheats", message: "Cheats" }),
  "ui.home.routeExtract": msg({ id: "ui.home.routeExtract", message: "Extract files" }),
  "ui.home.routeExtractBody": msg({
    id: "ui.home.routeExtractBody",
    message: "Extract a CHD to ISO or BIN/CUE, or open an archive.",
  }),
  "ui.home.routeSave": msg({ id: "ui.home.routeSave", message: "Edit a save" }),
  "ui.home.routeSaveBody": msg({
    id: "ui.home.routeSaveBody",
    message: "Edit a game save in the browser and download it with every checksum recalculated.",
  }),
  "ui.home.routeTrim": msg({ id: "ui.home.routeTrim", message: "Trim a ROM" }),
  "ui.home.routeTrimBody": msg({
    id: "ui.home.routeTrimBody",
    message: "Remove unused padding from Nintendo DS, Game Boy Advance, Nintendo 3DS, and Xbox XISO images.",
  }),
  "ui.home.routePlaylist": msg({ id: "ui.home.routePlaylist", message: "Make a playlist" }),
  "ui.home.routePlaylistBody": msg({
    id: "ui.home.routePlaylistBody",
    message: "List every disc of a multi-disc game in an .m3u playlist, so an emulator can change discs.",
  }),
  "ui.home.patchCreateSome": msg({
    id: "ui.home.patchCreateSome",
    message: "Create can write {count} of these formats: {formats}.",
  }),
  "ui.home.patchCreateAll": msg({
    id: "ui.home.patchCreateAll",
    message: "Create can write all of these formats.",
  }),
  "ui.home.containerCompressNote": msg({
    id: "ui.home.containerCompressNote",
    message: "Compress can write {formats}. The rest are extract-only.",
  }),
  "ui.home.routeWeave": msg({ id: "ui.home.routeWeave", message: "Weave patches" }),
  "ui.home.routeWeaveBody": msg({
    id: "ui.home.routeWeaveBody",
    message: "Save their order and checksums in one weave file that others can apply.",
  }),
  "ui.home.routeCheats": msg({ id: "ui.home.routeCheats", message: "Add cheats" }),
  "ui.home.routeCheatsBody": msg({
    id: "ui.home.routeCheatsBody",
    message: "Write supported codes into the ROM so they work in any emulator.",
  }),
  "ui.home.routeChecksum": msg({ id: "ui.home.routeChecksum", message: "Compare checksums" }),
  "ui.home.routeChecksumBody": msg({
    id: "ui.home.routeChecksumBody",
    message: "Calculate checksums to see if two files match, even when the names differ.",
  }),
  "ui.home.routeConvert": msg({ id: "ui.home.routeConvert", message: "Convert a file" }),
  "ui.home.routeConvertBody": msg({
    id: "ui.home.routeConvertBody",
    message: "Turn a disc image or ROM into another format, such as CHD, RVZ, ISO, or ZIP.",
  }),
  "ui.home.guidesPatching": msg({ id: "ui.home.guidesPatching", message: "Patching guides" }),
  "ui.home.guidesConverting": msg({ id: "ui.home.guidesConverting", message: "Converting guides" }),
  "ui.home.guidesChecksums": msg({ id: "ui.home.guidesChecksums", message: "Checksum guides" }),
  "ui.home.guideBps": msg({ id: "ui.home.guideBps", message: "BPS guide" }),
  "ui.home.guideChecksum": msg({ id: "ui.home.guideChecksum", message: "Checksum guide" }),
  "ui.home.guideFixChecksum": msg({ id: "ui.home.guideFixChecksum", message: "Fix checksum errors" }),
  "ui.home.guideIps": msg({ id: "ui.home.guideIps", message: "IPS guide" }),
  "ui.home.guideSearchChecksum": msg({ id: "ui.home.guideSearchChecksum", message: "Search by checksum" }),
  "ui.home.guideUps": msg({ id: "ui.home.guideUps", message: "UPS guide" }),
  "ui.home.guideXdelta": msg({ id: "ui.home.guideXdelta", message: "xdelta guide" }),
  "ui.home.routesCompressBefore": msg({
    id: "ui.home.routesCompressBefore",
    message: "Packing files into a ZIP or 7z? Open",
  }),
  "ui.home.goCompress": msg({ id: "ui.home.goCompress", message: "Compress" }),
  "ui.home.routesMoreBefore": msg({
    id: "ui.home.routesMoreBefore",
    message: "Need to undo a PPF3 patch? Open",
  }),
  "ui.home.routeEdited": msg({ id: "ui.home.routeEdited", message: "Create a patch" }),
  "ui.home.routeEditedBody": msg({
    id: "ui.home.routeEditedBody",
    message: "Compare your edited ROM with the original to make a patch you can share.",
  }),
  "ui.home.routePatch": msg({ id: "ui.home.routePatch", message: "Apply a patch" }),
  "ui.home.routePatchBody": msg({
    id: "ui.home.routePatchBody",
    message: "Translations, fixes, and hacks. Add the game it changes.",
  }),
  "ui.home.routeTest": msg({ id: "ui.home.routeTest", message: "Emulate a ROM" }),
  "ui.home.routeTestBody": msg({
    id: "ui.home.routeTestBody",
    message: "Play supported games in this tab before you save anything.",
  }),
  "ui.home.routeUnknown": msg({ id: "ui.home.routeUnknown", message: "Identify a ROM" }),
  "ui.home.routeUnknownBody": msg({
    id: "ui.home.routeUnknownBody",
    message: "Look up its checksum to find the game, region, and revision.",
  }),
  "ui.home.routesDescription": msg({
    id: "ui.home.routesDescription",
    message: "Pick a tool, or choose files above and ROM Weaver opens the right one.",
  }),
  "ui.home.routesTitle": msg({ id: "ui.home.routesTitle", message: "What ROM Weaver can do" }),
  "ui.home.trustOriginals": msg({ id: "ui.home.trustOriginals", message: "Originals stay as they were" }),
  "ui.home.trustOriginalsBody": msg({ id: "ui.home.trustOriginalsBody", message: "Every result is a new file." }),
  "ui.home.trustTitle": msg({ id: "ui.home.trustTitle", message: "There is no server to send your files to" }),
  "ui.output.applyDownload": msg({ id: "ui.output.applyDownload", message: "Apply & download" }),
  "ui.output.applyBlocked": msg({
    id: "ui.output.applyBlocked",
    message:
      "Apply is blocked by a failed patch check. Fix the patch or ROM, or turn on “Apply anyway” where it is offered.",
  }),
  "ui.output.cancelApply": msg({ id: "ui.output.cancelApply", message: "Cancel applying" }),
  "ui.output.downloadFormatAgain": msg({ id: "ui.output.downloadFormatAgain", message: "Download {format} again" }),
  "ui.output.details": msg({ id: "ui.output.details", message: "Details" }),
  "ui.output.originalSize": msg({ id: "ui.output.originalSize", message: "Original size" }),
  "ui.output.finalSize": msg({ id: "ui.output.finalSize", message: "Final size" }),
  "ui.output.ratio": msg({ id: "ui.output.ratio", message: "Ratio" }),
  "ui.output.compressTime": msg({ id: "ui.output.compressTime", message: "Compress time" }),
  "ui.output.total": msg({ id: "ui.output.total", message: "Total" }),
  "ui.output.totalTime": msg({ id: "ui.output.totalTime", message: "Total time" }),
  "ui.output.downloadFile": msg({ id: "ui.output.downloadFile", message: "Download {name}" }),
  "ui.output.downloadFileAgain": msg({ id: "ui.output.downloadFileAgain", message: "Download {name} again" }),
  "ui.output.patchedFormat": msg({ id: "ui.output.patchedFormat", message: "Patched {format}" }),
  "ui.output.savedSize": msg({ id: "ui.output.savedSize", message: "saved {size}" }),
  "ui.patch.actions": msg({ id: "ui.patch.actions", message: "Patch actions" }),
  "ui.patch.author": msg({ id: "ui.patch.author", message: "Author" }),
  "ui.patch.authorPlaceholder": msg({ id: "ui.patch.authorPlaceholder", message: "Who made it" }),
  "ui.patch.description": msg({ id: "ui.patch.description", message: "Description" }),
  "ui.patch.descriptionPlaceholder": msg({ id: "ui.patch.descriptionPlaceholder", message: "What this patch changes" }),
  "ui.patch.done": msg({ id: "ui.patch.done", message: "Done" }),
  "ui.patch.doneEditing": msg({ id: "ui.patch.doneEditing", message: "Done editing patch details" }),
  "ui.patch.editDetails": msg({ id: "ui.patch.editDetails", message: "Edit details" }),
  "ui.patch.include": msg({ id: "ui.patch.include", message: "Include {name}" }),
  "ui.patch.moveDown": msg({ id: "ui.patch.moveDown", message: "Move down" }),
  "ui.patch.moveUp": msg({ id: "ui.patch.moveUp", message: "Move up" }),
  "ui.patch.name": msg({ id: "ui.patch.name", message: "Name" }),
  "ui.patch.noChecksum": msg({ id: "ui.patch.noChecksum", message: "Patch has no checksum" }),
  "ui.patch.off": msg({ id: "ui.patch.off", message: "Off" }),
  "ui.patch.on": msg({ id: "ui.patch.on", message: "On" }),
  "ui.patch.preflightApplied": msg({
    id: "ui.patch.preflightApplied",
    message: "The patch applies, but it has no checksum to compare.",
  }),
  "ui.patch.preflightCompared": msg({
    id: "ui.patch.preflightCompared",
    message: "The patch's source checksum was compared and passed.",
  }),
  "ui.patch.preflightMatched": msg({
    id: "ui.patch.preflightMatched",
    message: "The input matches what this patch was made for.",
  }),
  "ui.patch.preflightMatchedReverse": msg({
    id: "ui.patch.preflightMatchedReverse",
    message: "The input matches what this patch produces.",
  }),
  "ui.patch.preflightOutputPending": msg({
    id: "ui.patch.preflightOutputPending",
    message: "The output has not been created yet.",
  }),
  "ui.patch.preflightPassed": msg({ id: "ui.patch.preflightPassed", message: "Ready to apply" }),
  "ui.patch.preflightPassedUncompared": msg({
    id: "ui.patch.preflightPassedUncompared",
    message: "Ready to apply, not checked",
  }),
  "ui.patch.preflightUncomparedShort": msg({
    id: "ui.patch.preflightUncomparedShort",
    message: "Ready, not checked",
  }),
  "ui.patch.remove": msg({ id: "ui.patch.remove", message: "Remove" }),
  "ui.patch.replace": msg({ id: "ui.patch.replace", message: "Replace patch" }),
  "ui.patch.replaceHelp": msg({
    id: "ui.patch.replaceHelp",
    message: "Choose a patch file or archive to replace this patch.",
  }),
  "ui.patch.replacementInput": msg({ id: "ui.patch.replacementInput", message: "Replacement patch file or archive" }),
  "ui.patch.validationFailed": msg({ id: "ui.patch.validationFailed", message: "Checks failed" }),
  "ui.patch.validationMismatch": msg({
    id: "ui.patch.validationMismatch",
    message: "The patch checks did not match this ROM.",
  }),
  "ui.patch.validationCorruptHint": msg({
    id: "ui.patch.validationCorruptHint",
    message:
      "The patch file is damaged. Obtain a fresh copy and replace this patch. The ROM was not checked against it either.",
  }),
  "ui.patchChecks.corrupt": msg({ id: "ui.patchChecks.corrupt", message: "Patch file is damaged" }),
  "ui.apply.validation.overrideDamagedPatch": msg({
    id: "ui.apply.validation.overrideDamagedPatch",
    message: "Apply anyway despite the damaged patch file's checksum (the ROM is not checked either)",
  }),
  "ui.apply.validation.damagedPatchWarning": msg({
    id: "ui.apply.validation.damagedPatchWarning",
    message:
      "Warning: applying anyway uses the damaged patch as is and may produce a wrong or corrupt result. The ROM is not verified.",
  }),
  "ui.output.applyBlockedDcpPatch": msg({
    id: "ui.output.applyBlockedDcpPatch",
    message: "Apply is blocked by the Dreamcast DCP patch. Follow the message on its card.",
  }),
  "ui.output.applyBlockedDamagedPatch": msg({
    id: "ui.output.applyBlockedDamagedPatch",
    message:
      "Apply is blocked because the patch file is damaged. Replace the patch, or turn on “Apply anyway” to use it as is.",
  }),
  "ui.patch.validationUnreadableHint": msg({
    id: "ui.patch.validationUnreadableHint",
    message: "Remove this patch and choose a valid patch file.",
  }),
  "ui.patch.validationMismatchHint": msg({
    id: "ui.patch.validationMismatchHint",
    message: "Choose the ROM that this patch was made for.",
  }),
  "ui.patch.validationMismatchOverride": msg({
    id: "ui.patch.validationMismatchOverride",
    message: "Choose the ROM that this patch was made for, or turn on Apply anyway in step 4.",
  }),
  "ui.finished.saved": msg({ id: "ui.finished.saved", message: "Done. {fileName} is in your downloads." }),
  "ui.finished.ready": msg({ id: "ui.finished.ready", message: "Done. {fileName} is ready to download." }),
  "ui.finished.downloadAgain": msg({ id: "ui.finished.downloadAgain", message: "Download again" }),
  "ui.finished.play": msg({ id: "ui.finished.play", message: "Play it" }),
  "ui.finished.tryPatch": msg({ id: "ui.finished.tryPatch", message: "Try the patch" }),
  "ui.patch.version": msg({ id: "ui.patch.version", message: "Version" }),
  "ui.wrongRom.title": msg({ id: "ui.wrongRom.title", message: "This patch needs a different ROM" }),
  "ui.wrongRom.needs": msg({ id: "ui.wrongRom.needs", message: "It needs" }),
  "ui.wrongRom.needsUnknown": msg({
    id: "ui.wrongRom.needsUnknown",
    message: "the ROM named on the page you downloaded the patch from",
  }),
  "ui.wrongRom.added": msg({ id: "ui.wrongRom.added", message: "You added" }),
  "ui.wrongRom.sizeAndCrc": msg({ id: "ui.wrongRom.sizeAndCrc", message: "a {size} ROM with CRC32 {crc32}" }),
  "ui.wrongRom.sizeOnly": msg({ id: "ui.wrongRom.sizeOnly", message: "a {size} ROM" }),
  "ui.wrongRom.crcOnly": msg({ id: "ui.wrongRom.crcOnly", message: "a ROM with CRC32 {crc32}" }),
  "ui.wrongRom.choose": msg({ id: "ui.wrongRom.choose", message: "Choose another ROM" }),
  "ui.wrongRom.help": msg({ id: "ui.wrongRom.help", message: "How to find the right ROM (opens in a new tab)" }),
  "ui.wrongRom.anyway": msg({ id: "ui.wrongRom.anyway", message: "Patch it anyway" }),
  "ui.wrongRom.anywayRisk": msg({
    id: "ui.wrongRom.anywayRisk",
    message: "The game may not start, or may break later.",
  }),
  "ui.wrongRom.anywayOn": msg({
    id: "ui.wrongRom.anywayOn",
    message: "You chose to patch it anyway. The game may not start, or may break later.",
  }),
  "ui.wrongRom.allowedTitle": msg({ id: "ui.wrongRom.allowedTitle", message: "Made for a different ROM" }),
  "ui.wrongRom.allowedBySetting": msg({
    id: "ui.wrongRom.allowedBySetting",
    message: "Made for a different ROM. Patching anyway because of your settings.",
  }),
  "ui.wrongRom.always": msg({
    id: "ui.wrongRom.always",
    message: "Always patch anyway, for every patch. You can change this in Settings.",
  }),
  "ui.wrongRom.goBack": msg({ id: "ui.wrongRom.goBack", message: "Go back" }),
  "ui.wrongRom.undo": msg({ id: "ui.wrongRom.undo", message: "Undo" }),
  "ui.output.waitingForRom": msg({ id: "ui.output.waitingForRom", message: "Waiting for a matching ROM." }),
  "ui.tutorial.actions": msg({ id: "ui.tutorial.actions", message: "On this card" }),
  "ui.tutorial.back": msg({ id: "ui.tutorial.back", message: "Back" }),
  "ui.tutorial.continue": msg({ id: "ui.tutorial.continue", message: "Continue" }),
  "ui.tutorial.dismiss": msg({ id: "ui.tutorial.dismiss", message: "Hide practice-run links" }),
  "ui.tutorial.reenable": msg({ id: "ui.tutorial.reenable", message: "Turn them back on in Settings" }),
  "ui.tutorial.done": msg({ id: "ui.tutorial.done", message: "Done" }),
  "ui.tutorial.endHint": msg({ id: "ui.tutorial.endHint", message: "Esc or ✕ leaves the guide." }),
  "ui.tutorial.exit": msg({ id: "ui.tutorial.exit", message: "Leave the guide" }),
  "ui.tutorial.instructions": msg({ id: "ui.tutorial.instructions", message: "Practice run steps" }),
  "ui.tutorial.less": msg({ id: "ui.tutorial.less", message: "Less" }),
  "ui.tutorial.more": msg({ id: "ui.tutorial.more", message: "More" }),
  "ui.tutorial.loading": msg({ id: "ui.tutorial.loading", message: "Loading practice files…" }),
  "ui.tutorial.loadingProgress": msg({ id: "ui.tutorial.loadingProgress", message: "Loading practice files" }),
  "ui.tutorial.loadingTitle": msg({ id: "ui.tutorial.loadingTitle", message: "Loading practice files" }),
  "ui.tutorial.practiceFiles": msg({ id: "ui.tutorial.practiceFiles", message: "Practice files:" }),
  "ui.tutorial.usePractice": msg({ id: "ui.tutorial.usePractice", message: "Use practice files" }),
  "ui.tutorial.downloadPractice": msg({ id: "ui.tutorial.downloadPractice", message: "Download {file}" }),
  "ui.tutorial.preparing": msg({ id: "ui.tutorial.preparing", message: "Preparing practice files…" }),
  "ui.tutorial.preparingProgress": msg({ id: "ui.tutorial.preparingProgress", message: "Preparing practice files" }),
  "ui.tutorial.start": msg({ id: "ui.tutorial.start", message: "Practice runs" }),
  "ui.tutorial.step": msg({ id: "ui.tutorial.step", message: "Step {step} of {total}" }),
  "ui.tutorial.tryApply": msg({ id: "ui.tutorial.tryApply", message: "Patch a practice ROM" }),
  "ui.tutorial.tryWeave": msg({ id: "ui.tutorial.tryWeave", message: "Share practice patches as a weave" }),
  "ui.tutorial.tryCreate": msg({ id: "ui.tutorial.tryCreate", message: "Make a patch from practice ROMs" }),
  "ui.tutorial.tryIt": msg({ id: "ui.tutorial.tryIt", message: "Try it" }),
  "ui.tutorial.tryTest": msg({ id: "ui.tutorial.tryTest", message: "Play a practice ROM" }),
  "ui.tutorial.view.title": msg({ id: "ui.tutorial.view.title", message: "Choose how much to see" }),
  "ui.tutorial.view.simpleBody": msg({
    id: "ui.tutorial.view.simpleBody",
    message: "You're in Simple view: one Properties drawer per file.",
  }),
  "ui.tutorial.view.detailedBody": msg({
    id: "ui.tutorial.view.detailedBody",
    message: "You're in Detailed view: Files and Identify drawers on every file, plus timings.",
  }),
  "ui.tutorial.view.simpleTryIt": msg({
    id: "ui.tutorial.view.simpleTryIt",
    message: "Switch to Detailed and watch the highlighted card change. Your choice is saved.",
  }),
  "ui.tutorial.view.detailedTryIt": msg({
    id: "ui.tutorial.view.detailedTryIt",
    message: "Switch to Simple to go back to one drawer per file. Your choice is saved.",
  }),
  "ui.tutorial.view.simple": msg({ id: "ui.tutorial.view.simple", message: "Simple" }),
  "ui.tutorial.view.simpleSummary": msg({
    id: "ui.tutorial.view.simpleSummary",
    message: "One Properties drawer per file: console, identified or not, checksums.",
  }),
  "ui.tutorial.view.detailedSummary": msg({
    id: "ui.tutorial.view.detailedSummary",
    message: "Adds Files, Identify and disc-sheet drawers, plus timings.",
  }),
  "ui.tutorial.view.current": msg({ id: "ui.tutorial.view.current", message: "Now" }),
  "candidate.warningCount": msg({ id: "candidate.warningCount", message: "{count} warning(s)" }),
  "ui.errorRecovery.selection": msg({
    id: "ui.errorRecovery.selection",
    message:
      "Remove the affected input and add the required file again. For an archive, check its contents first; keep disc sheets and companion tracks together.",
  }),
  "ui.errorRecovery.archiveDepth": msg({
    id: "ui.errorRecovery.archiveDepth",
    message: "Extract the outer archive on your device, then add the required file or a less deeply nested archive.",
  }),
  "ui.errorRecovery.archiveRead": msg({
    id: "ui.errorRecovery.archiveRead",
    message: "This archive is damaged or unsupported. Choose another archive or extract it on your device first.",
  }),
  "ui.errorRecovery.details": msg({ id: "ui.errorRecovery.details", message: "Technical details" }),
  "ui.create.outputHelp": msg({
    id: "ui.create.outputHelp",
    message:
      "Options → Type sets the download: None gives the raw patch file, and ZIP or 7z packages it in an archive. New settings start on None.",
  }),
  "ui.errorRecovery.memory": msg({
    id: "ui.errorRecovery.memory",
    message:
      "Close other memory-heavy tabs before trying again. If this keeps happening, use the native CLI for this file.",
  }),
  "ui.errorRecovery.cliGuide": msg({
    id: "ui.errorRecovery.cliGuide",
    message: "Get started with the CLI (opens in a new tab)",
  }),
  "ui.errorRecovery.fixGuide": msg({
    id: "ui.errorRecovery.fixGuide",
    message: "Steps to fix this (opens in a new tab)",
  }),
  "ui.errorRecovery.archiveGuide": msg({
    id: "ui.errorRecovery.archiveGuide",
    message: "Extract files guide (opens in a new tab)",
  }),
  "error.AMBIGUOUS_SELECTION": msg({
    id: "error.AMBIGUOUS_SELECTION",
    message: "More than one file matches. Choose one.",
  }),
  "error.CANCELLED": msg({ id: "error.CANCELLED", message: "Cancelled." }),
  "error.CHECKSUM_MISMATCH": msg({
    id: "error.CHECKSUM_MISMATCH",
    message: "This file's checksum doesn't match the expected one. Check that you chose the right ROM.",
  }),
  "error.PATCH_FILE_DAMAGED": msg({
    id: "error.PATCH_FILE_DAMAGED",
    message: "The patch file is damaged (its checksum is invalid). Obtain a fresh copy and replace this patch.",
  }),
  "error.NOT_3DS_INPUT": msg({
    id: "error.NOT_3DS_INPUT",
    message: "Z3DS only stores Nintendo 3DS files, and the input is not one. Choose another output format.",
  }),
  "error.COMPRESSION_FAILED": msg({ id: "error.COMPRESSION_FAILED", message: "Compression failed." }),
  "error.INVALID_INPUT": msg({ id: "error.INVALID_INPUT", message: "ROM Weaver couldn't use the files you added." }),
  "error.INVALID_SETTINGS": msg({
    id: "error.INVALID_SETTINGS",
    message: "A setting has a value ROM Weaver can't use. Check Settings, or press Reset.",
  }),
  "error.NO_COMPATIBLE_PATCH": msg({
    id: "error.NO_COMPATIBLE_PATCH",
    message: "None of these patches fit this ROM. Choose the ROM they were made for.",
  }),
  "error.NO_SELECTABLE_CANDIDATE": msg({
    id: "error.NO_SELECTABLE_CANDIDATE",
    message: "None of the files you added can be used here.",
  }),
  "error.OUT_OF_MEMORY": msg({
    id: "error.OUT_OF_MEMORY",
    message: "There wasn't enough memory to finish this.",
  }),
  "error.OUTPUT_WRITE_FAILED": msg({
    id: "error.OUTPUT_WRITE_FAILED",
    message: "Couldn't save the result. Choose a folder the browser is allowed to write to.",
  }),
  "error.PATCH_APPLY_FAILED": msg({
    id: "error.PATCH_APPLY_FAILED",
    message: "The patch couldn't be applied. Check that it was made for this ROM.",
  }),
  "error.PATCH_CREATE_FAILED": msg({ id: "error.PATCH_CREATE_FAILED", message: "Couldn't create the patch." }),
  "error.PATCH_PARSE_FAILED": msg({
    id: "error.PATCH_PARSE_FAILED",
    message: "This patch file is damaged or in a format ROM Weaver doesn't support.",
  }),
  "error.PATCH_TARGET_MISMATCH": msg({
    id: "error.PATCH_TARGET_MISMATCH",
    message: "This patch was made for a different ROM. Choose the ROM it expects.",
  }),
  "error.SELECTION_NOT_FOUND": msg({
    id: "error.SELECTION_NOT_FOUND",
    message: "That file is no longer available. Add it again.",
  }),
  "error.SOURCE_NOT_FOUND": msg({
    id: "error.SOURCE_NOT_FOUND",
    message: "That file is no longer available. Add it again.",
  }),
  "error.SOURCE_UNSUPPORTED": msg({
    id: "error.SOURCE_UNSUPPORTED",
    message: "ROM Weaver can't open this kind of file.",
  }),
  "error.STORAGE_FULL": msg({
    id: "error.STORAGE_FULL",
    message: "Couldn't save the result. Free up storage, or choose a folder the browser can write to.",
  }),
  "error.STORAGE_UNAVAILABLE": msg({
    id: "error.STORAGE_UNAVAILABLE",
    message: "This browser's file storage isn't available. Reload the page and try again.",
  }),
  "error.UNSUPPORTED_FORMAT": msg({
    id: "error.UNSUPPORTED_FORMAT",
    message: "ROM Weaver doesn't support this file format.",
  }),
  "error.WORKER_FAILED": msg({
    id: "error.WORKER_FAILED",
    message: "The task stopped unexpectedly. Reload the page and try again.",
  }),
  "error.WORKER_UNAVAILABLE": msg({
    id: "error.WORKER_UNAVAILABLE",
    message: "This browser couldn't start the background task this needs. Reload the page, or try another browser.",
  }),
  "settings.accent": msg({ id: "settings.accent", message: "Accent" }),
  "settings.weavePackage": msg({ id: "settings.weavePackage", message: "What a shared weave includes" }),
  "settings.alphaToolsEnabled": msg({
    id: "settings.alphaToolsEnabled",
    message: "Enable alpha tools",
  }),
  "settings.byteUnits": msg({ id: "settings.byteUnits", message: "File size units" }),
  "settings.chdCreateCdCodecs": msg({ id: "settings.chdCreateCdCodecs", message: "CD codecs" }),
  "settings.chdCreateDvdCodecs": msg({ id: "settings.chdCreateDvdCodecs", message: "DVD codecs" }),
  "settings.compressionProfile": msg({ id: "settings.compressionProfile", message: "Compression level" }),
  "settings.detailedViewEnabled": msg({
    id: "settings.detailedViewEnabled",
    message: "Show detailed file information",
  }),
  "settings.defaultCompression": msg({ id: "settings.defaultCompression", message: "Download format" }),
  "settings.keepTestedRomsEnabled": msg({
    id: "settings.keepTestedRomsEnabled",
    message: "Keep tested ROMs on this device",
  }),
  "ui.keptRoms.title": msg({ id: "ui.keptRoms.title", message: "Kept ROMs" }),
  "ui.keptRoms.description": msg({
    id: "ui.keptRoms.description",
    message:
      "ROMs you play are kept only while “Keep tested ROMs on this device” is on, except ones from your server, which are always kept. Turning it off keeps existing files.",
  }),
  "ui.keptRoms.protect": msg({ id: "ui.keptRoms.protect", message: "Protect saves and ROMs from automatic removal" }),
  "ui.keptRoms.persistence.granted": msg({
    id: "ui.keptRoms.persistence.granted",
    message: "Persistent storage granted. Export saves for a separate backup.",
  }),
  "ui.keptRoms.persistence.denied": msg({
    id: "ui.keptRoms.persistence.denied",
    message: "Persistent storage was not granted. The browser may remove saves and ROMs. Export saves for backup.",
  }),
  "ui.keptRoms.removed": msg({ id: "ui.keptRoms.removed", message: "Removed by the browser" }),
  "ui.keptRoms.unreadable": msg({ id: "ui.keptRoms.unreadable", message: "Can't read this version" }),
  "ui.keptRoms.play": msg({ id: "ui.keptRoms.play", message: "Play" }),
  "ui.keptRoms.delete": msg({ id: "ui.keptRoms.delete", message: "Delete" }),
  "ui.keptRoms.deleteConfirm": msg({ id: "ui.keptRoms.deleteConfirm", message: "Delete this ROM?" }),
  "ui.keptRoms.deleteBody": msg({
    id: "ui.keptRoms.deleteBody",
    message: "{name} is deleted from this device. This cannot be undone. Its saves are kept.",
  }),
  "ui.keptRoms.empty": msg({ id: "ui.keptRoms.empty", message: "No ROMs are kept on this device." }),
  "ui.keptRoms.keepFailed": msg({
    id: "ui.keptRoms.keepFailed",
    message: "The game started, but its ROM could not be kept. Free space in Saves & storage and try again.",
  }),
  "ui.localFolder.title": msg({ id: "ui.localFolder.title", message: "Local folder" }),
  "ui.localFolder.description": msg({
    id: "ui.localFolder.description",
    message: "Play ROMs from a folder on this device without copying them into browser storage.",
  }),
  "ui.localFolder.mount": msg({ id: "ui.localFolder.mount", message: "Choose ROMs folder" }),
  "ui.localFolder.change": msg({ id: "ui.localFolder.change", message: "Change folder" }),
  "ui.localFolder.forget": msg({ id: "ui.localFolder.forget", message: "Forget folder" }),
  "ui.localFolder.reconnect": msg({ id: "ui.localFolder.reconnect", message: "Reconnect folder" }),
  "ui.localFolder.refresh": msg({ id: "ui.localFolder.refresh", message: "Refresh folder" }),
  "ui.localFolder.unreadable": msg({
    id: "ui.localFolder.unreadable",
    message: "This local folder record can't be read by this app version.",
  }),
  "ui.localFolder.romsFolder": msg({ id: "ui.localFolder.romsFolder", message: "ROMs folder: {name}" }),
  "ui.localFolder.permissionNeeded": msg({
    id: "ui.localFolder.permissionNeeded",
    message: "Select Reconnect folder to allow access to this folder again.",
  }),
  "ui.localFolder.permissionDenied": msg({
    id: "ui.localFolder.permissionDenied",
    message: "Permission was not granted. Select Reconnect and try again.",
  }),
  "ui.localFolder.savesDescription": msg({
    id: "ui.localFolder.savesDescription",
    message: "Optionally sync in-game saves and save states with a saves subfolder on this device.",
  }),
  "ui.localFolder.savesFolder": msg({ id: "ui.localFolder.savesFolder", message: "Saves folder: {name}" }),
  "ui.localFolder.savesChoose": msg({ id: "ui.localFolder.savesChoose", message: "Choose saves folder" }),
  "ui.localFolder.savesChange": msg({ id: "ui.localFolder.savesChange", message: "Change saves folder" }),
  "ui.localFolder.savesDisconnect": msg({
    id: "ui.localFolder.savesDisconnect",
    message: "Disconnect saves folder",
  }),
  "ui.localFolder.savesSync": msg({
    id: "ui.localFolder.savesSync",
    message: "Sync saves with this folder",
  }),
  "ui.localFolder.reconnectSaves": msg({
    id: "ui.localFolder.reconnectSaves",
    message: "Reconnect saves folder",
  }),
  "ui.localFolder.savesPermissionNeeded": msg({
    id: "ui.localFolder.savesPermissionNeeded",
    message: "Select Reconnect saves folder to resume syncing saves to disk.",
  }),
  "ui.localFolder.syncNow": msg({ id: "ui.localFolder.syncNow", message: "Sync now" }),
  "ui.localFolder.syncStorageOff": msg({
    id: "ui.localFolder.syncStorageOff",
    message: "Turn on Store emulator saves on this device to sync saves.",
  }),
  "ui.localFolder.sync.reconnectToResume": msg({
    id: "ui.localFolder.sync.reconnectToResume",
    message: "Reconnect your saves folder to resume syncing saves to disk.",
  }),
  "ui.localFolder.sync.reconnectToSync": msg({
    id: "ui.localFolder.sync.reconnectToSync",
    message: "Reconnect your saves folder to sync SRAM and save states with disk.",
  }),
  "ui.localFolder.sync.permissionRevoked": msg({
    id: "ui.localFolder.sync.permissionRevoked",
    message: "Permission to write to the saves folder was revoked. Reconnect it to sync saves.",
  }),
  "ui.localFolder.sync.permissionDenied": msg({
    id: "ui.localFolder.sync.permissionDenied",
    message: "Permission to access your saves folder was denied. Reconnect it to sync saves.",
  }),
  "ui.localFolder.sync.writeConflict": msg({
    id: "ui.localFolder.sync.writeConflict",
    message: "Existing disk save {fileName} changed outside ROM Weaver; saved your copy as {conflictFileName}.",
  }),
  "ui.localFolder.sync.writeFailed": msg({
    id: "ui.localFolder.sync.writeFailed",
    message: "Could not sync {fileName} to your saves folder.",
  }),
  "ui.localFolder.sync.otherTabConflict": msg({
    id: "ui.localFolder.sync.otherTabConflict",
    message: "Another tab or import changed this game's save; this session's copy was kept in browser storage.",
  }),
  "ui.localFolder.sync.launchConflict": msg({
    id: "ui.localFolder.sync.launchConflict",
    message:
      "Your browser and saves folder both have different saves for {fileNames}. Loaded browser save without overwriting disk.",
  }),
  "ui.localFolder.sync.readFailed": msg({
    id: "ui.localFolder.sync.readFailed",
    message: "Could not read your saves folder. Playing with browser saves.",
  }),
  "ui.localFolder.sync.allFailed": msg({
    id: "ui.localFolder.sync.allFailed",
    message: "Could not finish syncing your saves folder.",
  }),
  "ui.localFolder.sync.allDiverged": msg({
    id: "ui.localFolder.sync.allDiverged",
    message: "Skipped overwriting diverged disk saves: {fileNames}.",
  }),
  "ui.localFolder.sync.synced": msg({
    id: "ui.localFolder.sync.synced",
    message: "{count, plural, one {Synced saves for # game.} other {Synced saves for # games.}}",
  }),
  "ui.localFolder.sync.ready": msg({
    id: "ui.localFolder.sync.ready",
    message: "Saves folder is connected and ready.",
  }),
  "ui.localFolder.search": msg({ id: "ui.localFolder.search", message: "Search this folder" }),
  "ui.localFolder.searchClear": msg({ id: "ui.localFolder.searchClear", message: "Clear search" }),
  "ui.localFolder.indexing": msg({ id: "ui.localFolder.indexing", message: "Reading folder…" }),
  "ui.localFolder.empty": msg({ id: "ui.localFolder.empty", message: "No playable ROMs found in this folder." }),
  "ui.localFolder.searchEmpty": msg({ id: "ui.localFolder.searchEmpty", message: "No ROMs match your search." }),
  "ui.localFolder.truncatedDepth": msg({
    id: "ui.localFolder.truncatedDepth",
    message: "Subfolders deeper than {depth} levels are not listed.",
  }),
  "ui.localFolder.truncatedFiles": msg({
    id: "ui.localFolder.truncatedFiles",
    message: "Only the first {count} playable files are listed.",
  }),
  "ui.localFolder.showMore": msg({ id: "ui.localFolder.showMore", message: "Show more" }),
  "ui.localFolder.play": msg({ id: "ui.localFolder.play", message: "Play" }),
  "ui.localFolder.missingFile": msg({
    id: "ui.localFolder.missingFile",
    message: "That file is no longer in the folder. Refresh the list and try again.",
  }),
  "ui.localFolder.permissionExpired": msg({
    id: "ui.localFolder.permissionExpired",
    message: "Access to the folder expired. Reconnect folder and try again.",
  }),
  "ui.remoteSave.settingsNote": msg({
    id: "ui.remoteSave.settingsNote",
    message: "With WebDAV, exporting a save can write it there too.",
  }),
  "ui.remoteSave.title": msg({ id: "ui.remoteSave.title", message: "Save to your server" }),
  "ui.remoteSave.file": msg({ id: "ui.remoteSave.file", message: "File: {fileName}" }),
  "ui.remoteSave.download": msg({ id: "ui.remoteSave.download", message: "Download to this device" }),
  "ui.remoteSave.save": msg({ id: "ui.remoteSave.save", message: "Save here" }),
  "ui.remoteSave.replace": msg({ id: "ui.remoteSave.replace", message: "Replace" }),
  "ui.remoteSave.replaces": msg({ id: "ui.remoteSave.replaces", message: "{fileName} is already in this folder." }),
  "ui.remoteSave.saved": msg({ id: "ui.remoteSave.saved", message: "Saved {fileName} to {folder} on your server." }),
  "ui.remoteSave.done": msg({ id: "ui.remoteSave.done", message: "Done" }),
  "ui.remoteSave.emptyFolder": msg({ id: "ui.remoteSave.emptyFolder", message: "This folder is empty." }),
  "ui.remoteSave.error.blocked": msg({
    id: "ui.remoteSave.error.blocked",
    message: "Your server did not allow saving. It must allow PUT requests from this site with CORS.",
  }),
  "ui.remoteSave.error.readOnly": msg({
    id: "ui.remoteSave.error.readOnly",
    message: "Your server does not allow writing to this folder.",
  }),
  "ui.remoteSave.error.full": msg({ id: "ui.remoteSave.error.full", message: "Your server is out of space." }),
  "ui.saveSync.label": msg({ id: "ui.saveSync.label", message: "Sync saves and emulator settings" }),
  "ui.saveSync.note": msg({
    id: "ui.saveSync.note",
    message: "In-game saves, save states, and emulator settings are copied to {folder} on your server.",
  }),
  "ui.saveSync.now": msg({ id: "ui.saveSync.now", message: "Sync now" }),
  "ui.saveSync.syncing": msg({ id: "ui.saveSync.syncing", message: "Syncing…" }),
  "ui.saveSync.synced": msg({ id: "ui.saveSync.synced", message: "Saves and settings are in sync with your server." }),
  "ui.saveSync.failed": msg({ id: "ui.saveSync.failed", message: "Could not sync with your server." }),
  "ui.saveSync.denied": msg({
    id: "ui.saveSync.denied",
    message: "Your server refused the sign-in. Check the user name and password in Settings.",
  }),
  "ui.saveSync.skipped": msg({
    id: "ui.saveSync.skipped",
    message: "Not synced, because your server has a different copy. Start the game again or select Sync now to choose.",
  }),
  "ui.saveSync.unreadable": msg({
    id: "ui.saveSync.unreadable",
    message: "{fileName} on your server is not a file this app can use, so it was left as it is.",
  }),
  "ui.saveSync.conflictTitle": msg({ id: "ui.saveSync.conflictTitle", message: "Which copy do you want to keep?" }),
  "ui.saveSync.conflictNote": msg({
    id: "ui.saveSync.conflictNote",
    message:
      "This device and your server have different copies. The one you do not keep stays on your server as a conflict file.",
  }),
  "ui.saveSync.conflictSram": msg({ id: "ui.saveSync.conflictSram", message: "In-game save: {game}" }),
  "ui.saveSync.conflictState": msg({ id: "ui.saveSync.conflictState", message: "Save state {slot}: {game}" }),
  "ui.saveSync.conflictSettings": msg({ id: "ui.saveSync.conflictSettings", message: "Emulator settings" }),
  "ui.saveSync.conflictServerTime": msg({
    id: "ui.saveSync.conflictServerTime",
    message: "Changed on your server {date}",
  }),
  "ui.saveSync.keepDevice": msg({ id: "ui.saveSync.keepDevice", message: "Keep this device's" }),
  "ui.saveSync.keepServer": msg({ id: "ui.saveSync.keepServer", message: "Use the server's" }),
  "ui.saveSync.later": msg({ id: "ui.saveSync.later", message: "Not now" }),
  "ui.remoteLibrary.title": msg({ id: "ui.remoteLibrary.title", message: "Your server" }),
  "ui.remoteLibrary.edit": msg({ id: "ui.remoteLibrary.edit", message: "Change server" }),
  "ui.remoteLibrary.forget": msg({ id: "ui.remoteLibrary.forget", message: "Forget server" }),
  "ui.remoteLibrary.cancel": msg({ id: "ui.remoteLibrary.cancel", message: "Cancel" }),
  "ui.remoteLibrary.kind": msg({ id: "ui.remoteLibrary.kind", message: "Server type" }),
  "ui.remoteLibrary.kindHttp": msg({ id: "ui.remoteLibrary.kindHttp", message: "Web folder listing" }),
  "ui.remoteLibrary.kindS3": msg({ id: "ui.remoteLibrary.kindS3", message: "Public S3 bucket" }),
  "ui.remoteLibrary.address": msg({ id: "ui.remoteLibrary.address", message: "Folder address (https://…)" }),
  "ui.remoteLibrary.username": msg({ id: "ui.remoteLibrary.username", message: "User name" }),
  "ui.remoteLibrary.password": msg({ id: "ui.remoteLibrary.password", message: "Password" }),
  "ui.remoteLibrary.settingsNote": msg({
    id: "ui.remoteLibrary.settingsNote",
    message:
      "Add files lists this server on every page, and the Emulator plays ROMs from it. Changes here save as you type. The password is forgotten when you close the tab.",
  }),
  "ui.remoteLibrary.emptyFiles": msg({
    id: "ui.remoteLibrary.emptyFiles",
    message: "This folder has no files this page can use.",
  }),
  "ui.remoteLibrary.emptyTitle": msg({ id: "ui.remoteLibrary.emptyTitle", message: "Nothing to add here" }),
  "ui.remoteLibrary.emptyPlayTitle": msg({ id: "ui.remoteLibrary.emptyPlayTitle", message: "No ROMs or patches here" }),
  "ui.remoteLibrary.backToRoot": msg({ id: "ui.remoteLibrary.backToRoot", message: "Back to your server" }),
  "ui.remoteLibrary.thisDevice": msg({ id: "ui.remoteLibrary.thisDevice", message: "This device" }),
  "ui.remoteLibrary.columnName": msg({ id: "ui.remoteLibrary.columnName", message: "Name" }),
  "ui.remoteLibrary.columnModified": msg({ id: "ui.remoteLibrary.columnModified", message: "Modified" }),
  "ui.remoteLibrary.columnSize": msg({ id: "ui.remoteLibrary.columnSize", message: "Size" }),
  "ui.remoteLibrary.selectedCount": msg({ id: "ui.remoteLibrary.selectedCount", message: "{count} selected" }),
  "ui.remoteLibrary.pick": msg({ id: "ui.remoteLibrary.pick", message: "Add" }),
  "ui.remoteLibrary.pickNamed": msg({ id: "ui.remoteLibrary.pickNamed", message: "Add {fileName}" }),
  "ui.remoteLibrary.selectNamed": msg({ id: "ui.remoteLibrary.selectNamed", message: "Select {fileName}" }),
  "ui.remoteLibrary.fromDevice": msg({ id: "ui.remoteLibrary.fromDevice", message: "Choose from this device" }),
  "ui.remoteLibrary.addressInvalid": msg({
    id: "ui.remoteLibrary.addressInvalid",
    message: "Enter a full address that starts with https:// or http://. It is not saved yet.",
  }),
  "ui.remoteLibrary.browse": msg({ id: "ui.remoteLibrary.browse", message: "Browse" }),
  "ui.remoteLibrary.up": msg({ id: "ui.remoteLibrary.up", message: "Up one folder" }),
  "ui.remoteLibrary.refresh": msg({ id: "ui.remoteLibrary.refresh", message: "Refresh" }),
  "ui.remoteLibrary.open": msg({ id: "ui.remoteLibrary.open", message: "Open" }),
  "ui.remoteLibrary.openNamed": msg({ id: "ui.remoteLibrary.openNamed", message: "Open {fileName}" }),
  "ui.remoteLibrary.search": msg({ id: "ui.remoteLibrary.search", message: "Search all folders" }),
  "ui.remoteLibrary.searchClear": msg({ id: "ui.remoteLibrary.searchClear", message: "Clear search" }),
  "ui.remoteLibrary.searchRead": msg({ id: "ui.remoteLibrary.searchRead", message: "Search your server" }),
  "ui.remoteLibrary.reading": msg({ id: "ui.remoteLibrary.reading", message: "Reading your folders" }),
  "ui.remoteLibrary.readingCount": msg({
    id: "ui.remoteLibrary.readingCount",
    message: "{folders} folders, {files} files so far",
  }),
  "ui.remoteLibrary.readAgain": msg({ id: "ui.remoteLibrary.readAgain", message: "Read the folders again" }),
  "ui.remoteLibrary.matchCount": msg({ id: "ui.remoteLibrary.matchCount", message: "Matches in all folders: {count}" }),
  "ui.remoteLibrary.matchesShown": msg({
    id: "ui.remoteLibrary.matchesShown",
    message: "Matches shown: {shown} of {count}",
  }),
  "ui.remoteLibrary.noMatches": msg({ id: "ui.remoteLibrary.noMatches", message: 'No files match "{query}"' }),
  "ui.remoteLibrary.searched": msg({
    id: "ui.remoteLibrary.searched",
    message: "Files searched in all folders: {count}",
  }),
  "ui.remoteLibrary.skipped": msg({
    id: "ui.remoteLibrary.skipped",
    message: "Folders that could not be read: {count}",
  }),
  "ui.remoteLibrary.truncated": msg({
    id: "ui.remoteLibrary.truncated",
    message: "This server holds more than a search reads, so some files are missing.",
  }),
  "ui.remoteLibrary.columnFolder": msg({ id: "ui.remoteLibrary.columnFolder", message: "Folder" }),
  "ui.remoteLibrary.onDevice": msg({ id: "ui.remoteLibrary.onDevice", message: "On this device" }),
  "ui.find.kindServer": msg({ id: "ui.find.kindServer", message: "Server" }),
  "ui.find.serverSearch": msg({ id: "ui.find.serverSearch", message: 'Search your server for "{query}"' }),
  "ui.find.serverSearchHint": msg({
    id: "ui.find.serverSearchHint",
    message: "Reads your folders once, then matches show here",
  }),
  "ui.find.serverFailed": msg({
    id: "ui.find.serverFailed",
    message: "Your server could not be read. Select to try again.",
  }),
  "ui.find.serverNone": msg({ id: "ui.find.serverNone", message: 'Nothing on your server matches "{query}"' }),
  "ui.find.serverNoneHint": msg({ id: "ui.find.serverNoneHint", message: "Select to read your folders again" }),
  "ui.find.serverHint": msg({ id: "ui.find.serverHint", message: "On your server · {details}" }),
  "ui.identify.serverTitle": msg({ id: "ui.identify.serverTitle", message: "On your server" }),
  "ui.identify.serverSearch": msg({ id: "ui.identify.serverSearch", message: "Search your server" }),
  "ui.identify.serverNone": msg({
    id: "ui.identify.serverNone",
    message: "No file on your server has this game's name.",
  }),
  "ui.identify.serverNote": msg({
    id: "ui.identify.serverNote",
    message: "Matched by file name. Add the ROM to check that it is this exact dump.",
  }),
  "ui.identify.disc": msg({ id: "ui.identify.disc", message: "Disc {disc}" }),
  "ui.identify.open": msg({ id: "ui.identify.open", message: "Open" }),
  "ui.identify.serverPatches": msg({ id: "ui.identify.serverPatches", message: "Patches" }),
  "ui.find.serverPatchHint": msg({ id: "ui.find.serverPatchHint", message: "Patch on your server · {details}" }),
  "ui.drop.routePatchTitle": msg({ id: "ui.drop.routePatchTitle", message: "What do you want to do with this patch?" }),
  "ui.drop.notePatchApply": msg({ id: "ui.drop.notePatchApply", message: "Add its ROM and patch it." }),
  "ui.drop.notePatchWeave": msg({ id: "ui.drop.notePatchWeave", message: "Start a weave you can share." }),
  "ui.remoteLibrary.empty": msg({
    id: "ui.remoteLibrary.empty",
    message: "This folder has no ROMs or patches.",
  }),
  "ui.remoteLibrary.downloading": msg({
    id: "ui.remoteLibrary.downloading",
    message: "Downloading {fileName}: {size}",
  }),
  "ui.remoteLibrary.error.blocked": msg({
    id: "ui.remoteLibrary.error.blocked",
    message: "Couldn't reach the server. Check the address, and that the server allows this site (CORS).",
  }),
  "ui.remoteLibrary.error.denied": msg({
    id: "ui.remoteLibrary.error.denied",
    message: "The server refused the request. Check the user name and password.",
  }),
  "ui.saves.emulator.exportSkipped": msg({
    id: "ui.saves.emulator.exportSkipped",
    message: "These games are not in the backup: {games}. Export one of them on its own to see why.",
  }),
  "ui.saves.emulator.exportAll": msg({ id: "ui.saves.emulator.exportAll", message: "Export all saves" }),
  "ui.storageFull.keptUsage": msg({
    id: "ui.storageFull.keptUsage",
    message: "Browser storage is full. Kept ROMs use {size}. Delete kept ROMs to free space.",
  }),
  "ui.storageFull.openStorage": msg({ id: "ui.storageFull.openStorage", message: "Open Saves & storage" }),
  "ui.storageFull.tryAgain": msg({ id: "ui.storageFull.tryAgain", message: "Try again" }),
  "settings.emulatorSaveStorageEnabled": msg({
    id: "settings.emulatorSaveStorageEnabled",
    message: "Store emulator saves on this device",
  }),
  "settings.fixChecksum": msg({ id: "settings.fixChecksum", message: "Repair the header checksum" }),
  "settings.identifiedOutputName": msg({
    id: "settings.identifiedOutputName",
    message: "Name outputs after the identified title",
  }),
  "settings.keepFileNames": msg({
    id: "settings.keepFileNames",
    message: "Keep original file names",
  }),
  "settings.fileNameReplaceChar": msg({
    id: "settings.fileNameReplaceChar",
    message: "Replacement character",
  }),
  "settings.language": msg({ id: "settings.language", message: "Language" }),
  "settings.levelOverride": msg({ id: "settings.levelOverride", message: "Custom compression level" }),
  "settings.logLevel": msg({ id: "settings.logLevel", message: "Log level" }),
  "settings.onboardingEnabled": msg({
    id: "settings.onboardingEnabled",
    message: "Show practice-run links",
  }),
  "settings.offlineCopyEnabled": msg({ id: "settings.offlineCopyEnabled", message: "Keep an offline copy" }),
  "settings.supportPromptEnabled": msg({
    id: "settings.supportPromptEnabled",
    message: "Ask for support after a run",
  }),
  "settings.alphaToolsHelp": msg({
    id: "settings.alphaToolsHelp",
    message: "Adds unfinished features: saving to a WebDAV server and playing with a friend online. They may not work.",
  }),
  "settings.keepTestedRomsHelp": msg({
    id: "settings.keepTestedRomsHelp",
    message:
      "Keeps a copy of each ROM you play in the Emulator, so you can open it again without adding the file. Turning this off keeps the copies you already have.",
  }),
  "settings.fixChecksumHelp": msg({
    id: "settings.fixChecksumHelp",
    message:
      "After patching, corrects the checksum stored inside the game file, for systems that have one. Some consoles and emulators reject a ROM when it is wrong.",
  }),
  "settings.onboardingHelp": msg({
    id: "settings.onboardingHelp",
    message:
      "Adds a link such as “Patch a practice ROM” below empty drop zones. It starts a guided run with files that ROM Weaver supplies.",
  }),
  "settings.supportPromptHelp": msg({
    id: "settings.supportPromptHelp",
    message: "Shows a small card under the download, with links to buy a coffee or star the project.",
  }),
  "settings.requireInputChecksumMatchHelp": msg({
    id: "settings.requireInputChecksumMatchHelp",
    message: "Stops Apply when a patch was made for a different ROM. You can still choose to patch it anyway.",
  }),
  "settings.offlineCopyHelp": msg({
    id: "settings.offlineCopyHelp",
    message: "Automatically download the app for offline use unless data saver is on.",
  }),
  "settings.postApplyDownloadBehavior": msg({
    id: "settings.postApplyDownloadBehavior",
    message: "Download after patching",
  }),
  "settings.postApplyTestBehavior": msg({
    id: "settings.postApplyTestBehavior",
    message: "Open the Emulator after patching",
  }),
  "ui.apply.verifyBoot.blank": msg({ id: "ui.apply.verifyBoot.blank", message: "Blank or crashed" }),
  "ui.apply.verifyBoot.boots": msg({ id: "ui.apply.verifyBoot.boots", message: "Boots" }),
  "ui.apply.verifyBoot.checking": msg({ id: "ui.apply.verifyBoot.checking", message: "Checking boot…" }),
  "ui.apply.verifyBoot.error": msg({
    id: "ui.apply.verifyBoot.error",
    message: "The boot check could not run: {message}",
  }),
  "ui.apply.verifyBoot.failedToStart": msg({
    id: "ui.apply.verifyBoot.failedToStart",
    message: "The emulator could not start this ROM.",
  }),
  "ui.apply.verifyBoot.hint": msg({
    id: "ui.apply.verifyBoot.hint",
    message:
      "Boots the result in a hidden emulator after Apply. Only systems that the built-in Emulator can play are checked.",
  }),
  "ui.apply.verifyBoot.label": msg({ id: "ui.apply.verifyBoot.label", message: "Verify boot after Apply" }),
  "ui.apply.verifyBoot.timedOut": msg({ id: "ui.apply.verifyBoot.timedOut", message: "Timed out" }),
  "ui.apply.verifyBoot.timeout": msg({
    id: "ui.apply.verifyBoot.timeout",
    message: "The check stopped after {seconds} s without a result. Open it in the Emulator to check.",
  }),
  "settings.verifyBootAfterApply": msg({
    id: "settings.verifyBootAfterApply",
    message: "Verify boot after Apply",
  }),
  "settings.verifyBootAfterApplyHelp": msg({
    id: "settings.verifyBootAfterApplyHelp",
    message:
      "Boots the result in a hidden emulator after Apply. Only systems that the built-in Emulator can play are checked.",
  }),
  "settings.requireInputChecksumMatch": msg({
    id: "settings.requireInputChecksumMatch",
    message: "Only patch ROMs whose checksum matches",
  }),
  "settings.rvzBlockSize": msg({ id: "settings.rvzBlockSize", message: "RVZ block size" }),
  "settings.rvzCodec": msg({ id: "settings.rvzCodec", message: "RVZ codec" }),
  "settings.sevenZipCodec": msg({ id: "settings.sevenZipCodec", message: "7z codec" }),
  "settings.theme": msg({ id: "settings.theme", message: "Theme" }),
  "settings.threads": msg({ id: "settings.threads", message: "Threads" }),
  "settings.zipCodec": msg({ id: "settings.zipCodec", message: "ZIP codec" }),
  "ui.basis.auto": msg({ id: "ui.basis.auto", message: "auto" }),
  "ui.basis.autoBase": msg({ id: "ui.basis.autoBase", message: "Original ROM (detected)" }),
  "ui.basis.autoPrevious": msg({ id: "ui.basis.autoPrevious", message: "Previous patch's result (detected)" }),
  "ui.basis.base": msg({ id: "ui.basis.base", message: "original ROM" }),
  "ui.basis.previous": msg({ id: "ui.basis.previous", message: "previous patch's result" }),
  "ui.patchInputs.auto": msg({ id: "ui.patchInputs.auto", message: "Automatic" }),
  "ui.patchInputs.original": msg({ id: "ui.patchInputs.original", message: "Original ROM" }),
  "ui.patchInputs.previous": msg({ id: "ui.patchInputs.previous", message: "Previous patch's result" }),
  "ui.patchChecks.identified": msg({ id: "ui.patchChecks.identified", message: "{title}: {platform}" }),
  "ui.patchChecks.input": msg({ id: "ui.patchChecks.input", message: "Input: {basis}" }),
  "ui.patchChecks.deferred": msg({ id: "ui.patchChecks.deferred", message: "Checks during apply: {input}" }),
  "ui.patchChecks.embeddedOutput": msg({
    id: "ui.patchChecks.embeddedOutput",
    message: "Patch result",
  }),
  "ui.patchChecks.expects": msg({ id: "ui.patchChecks.expects", message: "Requires {patch} first" }),
  "ui.patchChecks.precedingPatchOutput": msg({
    id: "ui.patchChecks.precedingPatchOutput",
    message: "Previous patch's result",
  }),
  "ui.patchChecks.sharedInput": msg({ id: "ui.patchChecks.sharedInput", message: "Shared input: {input}" }),
  "ui.patchChecks.stackOutput": msg({
    id: "ui.patchChecks.stackOutput",
    message: "Combined result",
  }),
  "ui.patchChecks.unknown": msg({ id: "ui.patchChecks.unknown", message: "Not checked yet" }),
  "ui.patchChecks.unreadable": msg({ id: "ui.patchChecks.unreadable", message: "Patch file is not valid" }),
  "ui.patchChecks.failed": msg({ id: "ui.patchChecks.failed", message: "Check failed: {input}" }),
  "ui.patchChecks.patchOutput": msg({ id: "ui.patchChecks.patchOutput", message: "Output of {patch}" }),
  "ui.patchChecks.unknownPatchOutput": msg({
    id: "ui.patchChecks.unknownPatchOutput",
    message: "Unknown patch output ({patch})",
  }),
  "ui.patchChecks.patchNumber": msg({ id: "ui.patchChecks.patchNumber", message: "Patch {n}" }),
  "ui.patchChecks.automatic": msg({ id: "ui.patchChecks.automatic", message: "Automatic detection" }),
  "ui.patchChecks.autoBase": msg({ id: "ui.patchChecks.autoBase", message: "Original ROM (detected)" }),
  "ui.patchChecks.autoPrevious": msg({
    id: "ui.patchChecks.autoPrevious",
    message: "Previous patch's result (detected)",
  }),
  "ui.weaveExport.create": msg({ id: "ui.weaveExport.create", message: "Create {format} weave" }),
  "ui.weaveExport.createRom": msg({ id: "ui.weaveExport.createRom", message: "Create {format} ROM weave" }),
  "ui.weaveExport.download": msg({ id: "ui.weaveExport.download", message: "Download {format} weave" }),
  "ui.weaveExport.downloadRom": msg({ id: "ui.weaveExport.downloadRom", message: "Download {format} ROM weave" }),
  "ui.weaveExport.includeRom": msg({ id: "ui.weaveExport.includeRom", message: "Include ROM in weave" }),
  "ui.weaveExport.headerNotSaved": msg({
    id: "ui.weaveExport.headerNotSaved",
    message: "Output header changes apply only to this session.",
  }),
  "ui.weaveExport.romDistributionWarning": msg({
    id: "ui.weaveExport.romDistributionWarning",
    message: "Only include a ROM if you have the right to distribute it. Sharing copyrighted ROMs may be illegal.",
  }),
  "ui.weaveExport.outputFilename": msg({
    id: "ui.weaveExport.outputFilename",
    message: "Weave output name (without extension)",
  }),
  "ui.weaveExport.share": msg({ id: "ui.weaveExport.share", message: "Share weave" }),
  "ui.weaveExport.shareTitle": msg({
    id: "ui.weaveExport.shareTitle",
    message: "Share this patch recipe (for patch creators)",
  }),
  "ui.chain.appliesAfter": msg({ id: "ui.chain.appliesAfter", message: "applies after patch {n}" }),
  "ui.chain.differentRom": msg({ id: "ui.chain.differentRom", message: "expected a different ROM" }),
  "ui.chain.expectsFirst": msg({ id: "ui.chain.expectsFirst", message: "expects patch {n} first" }),
  "ui.chain.fixOrder": msg({ id: "ui.chain.fixOrder", message: "Fix order" }),
  "ui.chain.matchesRom": msg({ id: "ui.chain.matchesRom", message: "matches your ROM" }),
  "ui.chain.matchesRomVariant": msg({ id: "ui.chain.matchesRomVariant", message: "matches your ROM ({variant})" }),
  "ui.chain.orderNote": msg({ id: "ui.chain.orderNote", message: "“{patch}” expects “{predecessor}” applied first." }),
  "ui.chain.verifiedDuringWeave": msg({ id: "ui.chain.verifiedDuringWeave", message: "verified during apply" }),
  "ui.channel.beta": msg({ id: "ui.channel.beta", message: "Beta build" }),
  "ui.channel.dev": msg({ id: "ui.channel.dev", message: "Dev build" }),
  "ui.channel.nightly": msg({ id: "ui.channel.nightly", message: "Nightly build" }),
  "ui.channel.preview": msg({ id: "ui.channel.preview", message: "Preview build" }),
  "ui.channel.prPreview": msg({ id: "ui.channel.prPreview", message: "Pull request preview" }),
  "ui.common.close": msg({ id: "ui.common.close", message: "Close" }),
  "ui.common.copy": msg({ id: "ui.common.copy", message: "Copy" }),
  "ui.common.copyDetails": msg({ id: "ui.common.copyDetails", message: "Copy details" }),
  "ui.common.cancel": msg({ id: "ui.common.cancel", message: "Cancel" }),
  "ui.common.dismiss": msg({ id: "ui.common.dismiss", message: "Dismiss" }),
  "ui.common.retry": msg({ id: "ui.common.retry", message: "Retry" }),
  "ui.common.skipToMain": msg({ id: "ui.common.skipToMain", message: "Skip to main content" }),
  "ui.drop.addRom": msg({ id: "ui.drop.addRom", message: "Add a ROM" }),
  "ui.drop.chooseFilesHint": msg({
    id: "ui.drop.chooseFilesHint",
    message: "{page} can't use every file you added. Choose which ones to bring.",
  }),
  "ui.drop.notUsedHere": msg({ id: "ui.drop.notUsedHere", message: "{page} won't use this file" }),
  "ui.drop.openFiles": msg({
    id: "ui.drop.openFiles",
    message: "{count, plural, one {Open # file in {page}} other {Open # files in {page}}}",
  }),
  "ui.drop.applyBeforeTestBody": msg({
    id: "ui.drop.applyBeforeTestBody",
    message: "The Emulator plays a ROM as it is. Apply the patches first, then play the patched result.",
  }),
  "ui.drop.applyBeforeTestTitle": msg({ id: "ui.drop.applyBeforeTestTitle", message: "Apply the patch first?" }),
  "ui.drop.homeChoose": msg({ id: "ui.drop.homeChoose", message: "Choose files" }),
  "ui.drop.addSingle": msg({ id: "ui.drop.addSingle", message: "Add single file" }),
  "ui.drop.chooseSingle": msg({ id: "ui.drop.chooseSingle", message: "Choose single file" }),
  "ui.drop.homeDrop": msg({ id: "ui.drop.homeDrop", message: "or drop files here" }),
  "ui.drop.noteApplyFiles": msg({ id: "ui.drop.noteApplyFiles", message: "Open these files in Apply." }),
  "ui.drop.noteApplyFirst": msg({
    id: "ui.drop.noteApplyFirst",
    message: "Patch first, then play the result.",
  }),
  "ui.drop.noteApplyMixed": msg({ id: "ui.drop.noteApplyMixed", message: "Uses one ROM and asks which to keep." }),
  "ui.drop.noteApplyWeave": msg({ id: "ui.drop.noteApplyWeave", message: "Apply the weave's patches to a ROM." }),
  "ui.drop.noteEditWeave": msg({ id: "ui.drop.noteEditWeave", message: "Edit the patch recipe and share a weave." }),
  "ui.drop.noteCreateMixed": msg({
    id: "ui.drop.noteCreateMixed",
    message: "Combine the patches into one patch for the original ROM.",
  }),
  "ui.drop.noteCreateRoms": msg({ id: "ui.drop.noteCreateRoms", message: "Compare the ROMs to make a patch." }),
  "ui.drop.notePlayWeave": msg({ id: "ui.drop.notePlayWeave", message: "Apply it and play the result." }),
  "ui.drop.noteStayApply": msg({ id: "ui.drop.noteStayApply", message: "Choose one ROM to patch." }),
  "ui.drop.noteStayRomOnly": msg({
    id: "ui.drop.noteStayRomOnly",
    message: "Keep the ROMs here. The patches are ignored.",
  }),
  "ui.drop.noteTestRom": msg({ id: "ui.drop.noteTestRom", message: "Play it as it is." }),
  "ui.drop.noteTestUnpatched": msg({
    id: "ui.drop.noteTestUnpatched",
    message: "Play the ROM unpatched. The patches are left out.",
  }),
  "ui.drop.patchesNeedApplyBody": msg({ id: "ui.drop.patchesNeedApplyBody", message: "{page} doesn't use patches." }),
  "ui.drop.patchesNeedApplyTitle": msg({ id: "ui.drop.patchesNeedApplyTitle", message: "Patches belong in Apply" }),
  "ui.drop.romsMakePatchBody": msg({ id: "ui.drop.romsMakePatchBody", message: "You added ROMs and no patch." }),
  "ui.drop.romsMakePatchTitle": msg({ id: "ui.drop.romsMakePatchTitle", message: "Make a patch from these ROMs?" }),
  "ui.drop.choiceCreate": msg({ id: "ui.drop.choiceCreate", message: "Make a patch" }),
  "ui.drop.choiceConvertSave": msg({ id: "ui.drop.choiceConvertSave", message: "Convert the save" }),
  "ui.drop.choiceEditSave": msg({ id: "ui.drop.choiceEditSave", message: "Edit the save" }),
  "ui.drop.choiceIdentify": msg({ id: "ui.drop.choiceIdentify", message: "Identify it" }),
  "ui.drop.choicePatch": msg({ id: "ui.drop.choicePatch", message: "Patch it" }),
  "ui.drop.choicePlaySave": msg({ id: "ui.drop.choicePlaySave", message: "Play with it" }),
  "ui.drop.choicePlaylist": msg({ id: "ui.drop.choicePlaylist", message: "Make a playlist" }),
  "ui.drop.choiceTrim": msg({ id: "ui.drop.choiceTrim", message: "Trim it" }),
  "ui.drop.choiceUnpack": msg({ id: "ui.drop.choiceUnpack", message: "Unpack it" }),
  "ui.drop.noteConvertSave": msg({
    id: "ui.drop.noteConvertSave",
    message: "Make it load in another emulator or on a flashcart.",
  }),
  "ui.drop.noteConvertShrink": msg({
    id: "ui.drop.noteConvertShrink",
    message: "Make a smaller copy in another format.",
  }),
  "ui.drop.noteConvertUnpack": msg({ id: "ui.drop.noteConvertUnpack", message: "Unpack it, or change its format." }),
  "ui.drop.noteEditSave": msg({ id: "ui.drop.noteEditSave", message: "Change names, money, items, and more." }),
  "ui.drop.noteIdentify": msg({ id: "ui.drop.noteIdentify", message: "Find the game, region, and revision." }),
  "ui.drop.notePatch": msg({
    id: "ui.drop.notePatch",
    message: "Add a translation, fix, or hack.",
  }),
  "ui.drop.notePatchOrCheats": msg({
    id: "ui.drop.notePatchOrCheats",
    message: "Add a translation, fix, hack, or cheat codes.",
  }),
  "ui.drop.notePlaySave": msg({ id: "ui.drop.notePlaySave", message: "Add its ROM and carry on from here." }),
  "ui.drop.notePlaylist": msg({ id: "ui.drop.notePlaylist", message: "Let an emulator change discs." }),
  "ui.drop.noteTrim": msg({ id: "ui.drop.noteTrim", message: "Remove unused padding." }),
  "ui.drop.noteUnpack": msg({ id: "ui.drop.noteUnpack", message: "Take the files out of the archive." }),
  "ui.drop.routeDiscsBody": msg({ id: "ui.drop.routeDiscsBody", message: "They look like the discs of one game." }),
  "ui.drop.routeDiscsTitle": msg({
    id: "ui.drop.routeDiscsTitle",
    message: "What do you want to do with these discs?",
  }),
  "ui.drop.routeSaveBody": msg({
    id: "ui.drop.routeSaveBody",
    message: "Edit it, convert it, or play it with its game.",
  }),
  "ui.drop.routeSaveTitle": msg({ id: "ui.drop.routeSaveTitle", message: "What do you want to do with this save?" }),
  "ui.drop.routeConvert": msg({ id: "ui.drop.routeConvert", message: "Convert" }),
  "ui.drop.routeCreate": msg({ id: "ui.drop.routeCreate", message: "Create Patch" }),
  "ui.drop.routeDiscTitle": msg({ id: "ui.drop.routeDiscTitle", message: "What do you want to do with this disc?" }),
  "ui.drop.routeMixedBody": msg({
    id: "ui.drop.routeMixedBody",
    message: "You added more than one ROM, plus patches. Each page uses only some of them.",
  }),
  "ui.drop.routeMixedTitle": msg({ id: "ui.drop.routeMixedTitle", message: "Where should these go?" }),
  "ui.drop.routeRomBody": msg({ id: "ui.drop.routeRomBody", message: "Your file stays as it is, whatever you pick." }),
  "ui.drop.routeRomTitle": msg({ id: "ui.drop.routeRomTitle", message: "What do you want to do with this ROM?" }),
  "ui.drop.routeTest": msg({ id: "ui.drop.routeTest", message: "Emulate" }),
  "ui.drop.routeWeaveBody": msg({
    id: "ui.drop.routeWeaveBody",
    message: "Play it, apply its patches, or edit the recipe.",
  }),
  "ui.drop.routeWeaveTitle": msg({ id: "ui.drop.routeWeaveTitle", message: "What do you want to do with this weave?" }),
  "ui.drop.stayOn": msg({ id: "ui.drop.stayOn", message: "Stay on {page}" }),
  "ui.drop.noteStayAnyway": msg({ id: "ui.drop.noteStayAnyway", message: "Open it here anyway." }),
  "ui.drop.wrongPageBody": msg({
    id: "ui.drop.wrongPageBody",
    message: "{count, plural, one {This page can't use this file.} other {This page can't use these files.}}",
  }),
  "ui.drop.duplicateBody": msg({
    id: "ui.drop.duplicateBody",
    message: "The selected inputs appear to be the same ROM. Use them as Original and Modified?",
  }),
  "ui.drop.duplicateConfirm": msg({ id: "ui.drop.duplicateConfirm", message: "Use duplicate ROMs" }),
  "ui.create.identicalInputs": msg({
    id: "ui.create.identicalInputs",
    message:
      "Original and Modified have identical contents, so the patch would change nothing. Check that you chose the right files.",
  }),
  "ui.drop.duplicateTitle": msg({ id: "ui.drop.duplicateTitle", message: "Use duplicate ROMs?" }),
  "ui.drop.patchesIgnored": msg({
    id: "ui.drop.patchesIgnored",
    message: "Patches belong in Apply and were ignored.",
  }),
  "ui.drop.opening": msg({ id: "ui.drop.opening", message: "Opening {page}" }),
  "ui.drop.release": msg({ id: "ui.drop.release", message: "Release to add files" }),
  "ui.drop.staging": msg({ id: "ui.drop.staging", message: "Reading files…" }),
  "ui.drop.tap": msg({ id: "ui.drop.tap", message: "Tap to choose files" }),
  "ui.drop.unusedInputs": msg({
    id: "ui.drop.unusedInputs",
    message: "Not used: {names}{count, plural, =0 {} one {, and one more} other {, and # more}}.",
  }),
  "ui.env.threads": msg({ id: "ui.env.threads", message: "threads" }),
  "ui.env.thread": msg({ id: "ui.env.thread", message: "thread" }),
  "ui.find.empty": msg({ id: "ui.find.empty", message: "Nothing matches" }),
  "ui.find.exactMatch": msg({ id: "ui.find.exactMatch", message: "Exact match" }),
  "ui.find.weaveHint": msg({
    id: "ui.find.weaveHint",
    message: "Build patch weaves and optionally apply them.",
  }),
  "ui.find.weavesApplyPatch": msg({ id: "ui.find.weavesApplyPatch", message: "Weave Patches" }),
  "ui.find.cliArchiveHint": msg({
    id: "ui.find.cliArchiveHint",
    message: "The CLI can extract and compress archives.",
  }),
  "ui.find.cliIdentifyAndHashHint": msg({
    id: "ui.find.cliIdentifyAndHashHint",
    message: "The CLI can inspect files and calculate checksums.",
  }),
  "ui.find.cliPatchHint": msg({ id: "ui.find.cliPatchHint", message: "The CLI guide covers this patch command." }),
  "ui.find.cliReferenceHint": msg({ id: "ui.find.cliReferenceHint", message: "The CLI reference lists this command." }),
  "ui.find.cliSetupHint": msg({ id: "ui.find.cliSetupHint", message: "The CLI guide covers installation and setup." }),
  "ui.find.cliTrimRevertHint": msg({
    id: "ui.find.cliTrimRevertHint",
    message: "The CLI can also write a revert marker so a later restore is exact.",
  }),
  "ui.find.kindApp": msg({ id: "ui.find.kindApp", message: "App" }),
  "ui.find.kindGuide": msg({ id: "ui.find.kindGuide", message: "Guide" }),
  "ui.find.kindSetting": msg({ id: "ui.find.kindSetting", message: "Setting" }),
  "ui.find.kindTool": msg({ id: "ui.find.kindTool", message: "Tool" }),
  "ui.find.label": msg({ id: "ui.find.label", message: "Find" }),
  "ui.find.placeholder": msg({
    id: "ui.find.placeholder",
    message: "Find games (by name/checksum), tools, docs, or settings...",
  }),
  "ui.find.resultCount": msg({
    id: "ui.find.resultCount",
    message: "{count, plural, one {# result} other {# results}}",
  }),
  "ui.footer.donate": msg({ id: "ui.footer.donate", message: "Support the project" }),
  "ui.footer.donateShort": msg({ id: "ui.footer.donateShort", message: "Support" }),
  "ui.support.promptLabel": msg({ id: "ui.support.promptLabel", message: "Support ROM Weaver" }),
  "ui.support.promptTitle": msg({ id: "ui.support.promptTitle", message: "Did ROM Weaver save you time?" }),
  "ui.support.promptDetail": msg({
    id: "ui.support.promptDetail",
    message: "I build it in my spare time.",
  }),
  "ui.support.promptDetailShort": msg({
    id: "ui.support.promptDetailShort",
    message: "A star helps others find it. A coffee supports my work.",
  }),
  "ui.support.star": msg({ id: "ui.support.star", message: "Star on GitHub" }),
  "ui.support.coffee": msg({ id: "ui.support.coffee", message: "Buy me a coffee" }),
  "ui.support.coffeeShort": msg({ id: "ui.support.coffeeShort", message: "Coffee" }),
  "ui.support.dialogSubtitle": msg({
    id: "ui.support.dialogSubtitle",
    message: "ROM Weaver is free and maintained by one person. Each of these opens in a new tab.",
  }),
  "ui.support.kofiNote": msg({ id: "ui.support.kofiNote", message: "A one-time tip on Ko-fi. No account needed." }),
  "ui.support.sponsor": msg({ id: "ui.support.sponsor", message: "Sponsor monthly" }),
  "ui.support.sponsorNote": msg({
    id: "ui.support.sponsorNote",
    message: "A monthly amount through GitHub Sponsors. Change or cancel any time.",
  }),
  "ui.support.starNote": msg({
    id: "ui.support.starNote",
    message: "Free, and it helps other people find ROM Weaver.",
  }),
  "ui.support.never": msg({ id: "ui.support.never", message: "Don’t ask" }),
  "ui.footer.about": msg({ id: "ui.footer.about", message: "About" }),
  "ui.footer.privacy": msg({ id: "ui.footer.privacy", message: "Privacy" }),
  "ui.nav.docs": msg({ id: "ui.nav.docs", message: "Docs" }),
  "ui.docs.backToTools": msg({ id: "ui.docs.backToTools", message: "Back to tools" }),
  "ui.nav.short.apply": msg({ id: "ui.nav.short.apply", message: "Apply" }),
  "ui.nav.short.create": msg({ id: "ui.nav.short.create", message: "Create" }),
  "ui.nav.short.weave": msg({ id: "ui.nav.short.weave", message: "Weave" }),
  "ui.nav.short.identify": msg({ id: "ui.nav.short.identify", message: "Identify" }),
  "ui.nav.short.checksum": msg({ id: "ui.nav.short.checksum", message: "Checksum" }),
  "ui.nav.short.compress": msg({ id: "ui.nav.short.compress", message: "Compress" }),
  "ui.nav.short.convert": msg({ id: "ui.nav.short.convert", message: "Convert" }),
  "ui.nav.short.extract": msg({ id: "ui.nav.short.extract", message: "Extract" }),
  "ui.nav.short.trim": msg({ id: "ui.nav.short.trim", message: "Trim" }),
  "ui.nav.short.playlist": msg({ id: "ui.nav.short.playlist", message: "Playlist" }),
  "ui.nav.short.emulator": msg({ id: "ui.nav.short.emulator", message: "Emulator" }),
  "ui.nav.tool.apply": msg({ id: "ui.nav.tool.apply", message: "Apply Patches" }),
  "ui.nav.tool.create": msg({ id: "ui.nav.tool.create", message: "Create Patch" }),
  "ui.nav.tool.ppfUndo": msg({ id: "ui.nav.tool.ppfUndo", message: "PPF undo" }),
  "ui.nav.tool.identify": msg({ id: "ui.nav.tool.identify", message: "Identify ROM" }),
  "ui.nav.tool.checksum": msg({ id: "ui.nav.tool.checksum", message: "Checksum file" }),
  "ui.nav.tool.compress": msg({ id: "ui.nav.tool.compress", message: "Compress files" }),
  "ui.nav.tool.convert": msg({ id: "ui.nav.tool.convert", message: "Convert files" }),
  "ui.nav.tool.extract": msg({ id: "ui.nav.tool.extract", message: "Extract files" }),
  "ui.nav.tool.trim": msg({ id: "ui.nav.tool.trim", message: "Trim ROM" }),
  "ui.nav.tool.playlist": msg({ id: "ui.nav.tool.playlist", message: "Make playlist" }),
  "ui.nav.tool.emulator": msg({ id: "ui.nav.tool.emulator", message: "ROM Emulator" }),
  "ui.nav.tool.saveEditor": msg({ id: "ui.nav.tool.saveEditor", message: "Save Editor" }),
  "ui.nav.tool.applyCheats": msg({ id: "ui.nav.tool.applyCheats", message: "Apply cheats" }),
  "ui.nav.tool.createCheatPatch": msg({ id: "ui.nav.tool.createCheatPatch", message: "Create cheat patch" }),
  "ui.nav.tool.convertSave": msg({ id: "ui.nav.tool.convertSave", message: "Convert save" }),
  "ui.docs.introduction": msg({ id: "ui.docs.introduction", message: "Introduction" }),
  "ui.docs.onThisPage": msg({ id: "ui.docs.onThisPage", message: "On this page" }),
  "ui.docs.partOf": msg({ id: "ui.docs.partOf", message: "{current} of {total}" }),
  "ui.docs.languages": msg({ id: "ui.docs.languages", message: "Languages" }),
  "ui.docs.inEnglish": msg({ id: "ui.docs.inEnglish", message: "{label} (in English)" }),
  "ui.docs.guidePages": msg({ id: "ui.docs.guidePages", message: "Guide pages" }),
  "ui.docs.previous": msg({ id: "ui.docs.previous", message: "Previous" }),
  "ui.docs.next": msg({ id: "ui.docs.next", message: "Next" }),
  "ui.docs.backToTop": msg({ id: "ui.docs.backToTop", message: "Back to top" }),
  "ui.docs.suggestChanges": msg({ id: "ui.docs.suggestChanges", message: "Suggest changes on GitHub" }),
  "ui.docs.breadcrumb": msg({ id: "ui.docs.breadcrumb", message: "Breadcrumb" }),
  "ui.docs.copyCode": msg({ id: "ui.docs.copyCode", message: "Copy code" }),
  "ui.docs.copied": msg({ id: "ui.docs.copied", message: "Copied" }),
  "ui.docs.copyFailed": msg({ id: "ui.docs.copyFailed", message: "Copy failed" }),
  "ui.docs.taskGuides": msg({ id: "ui.docs.taskGuides", message: "Task guides" }),
  "ui.docs.lookUp": msg({ id: "ui.docs.lookUp", message: "Look things up" }),
  "ui.docs.aboutProject": msg({ id: "ui.docs.aboutProject", message: "About the project" }),
  "ui.docs.allDocs": msg({ id: "ui.docs.allDocs", message: "All docs" }),
  "ui.docs.youAreHere": msg({ id: "ui.docs.youAreHere", message: "You are here" }),
  "ui.docs.andMore": msg({ id: "ui.docs.andMore", message: "{names}, and more" }),
  "ui.docs.audienceBrowser": msg({ id: "ui.docs.audienceBrowser", message: "Browser" }),
  "ui.docs.audienceCli": msg({ id: "ui.docs.audienceCli", message: "CLI" }),
  "ui.docs.browserGuideCount": msg({
    id: "ui.docs.browserGuideCount",
    message: "{count, plural, one {# browser guide} other {# browser guides}}",
  }),
  "ui.docs.cliGuideCount": msg({
    id: "ui.docs.cliGuideCount",
    message: "{count, plural, one {# CLI guide} other {# CLI guides}}",
  }),
  "ui.docs.pageCount": msg({ id: "ui.docs.pageCount", message: "{count, plural, one {# page} other {# pages}}" }),
  "ui.docs.showBrowser": msg({ id: "ui.docs.showBrowser", message: "Show browser guides" }),
  "ui.docs.showCli": msg({ id: "ui.docs.showCli", message: "Show CLI guides" }),
  "ui.docs.shelf.start": msg({ id: "ui.docs.shelf.start", message: "Start here" }),
  "ui.docs.shelf.tutorials": msg({ id: "ui.docs.shelf.tutorials", message: "Tutorials" }),
  "ui.docs.shelf.patching": msg({ id: "ui.docs.shelf.patching", message: "Patching & weaves" }),
  "ui.docs.shelf.console": msg({ id: "ui.docs.shelf.console", message: "Patch by console" }),
  "ui.docs.shelf.checks": msg({ id: "ui.docs.shelf.checks", message: "ROM checks" }),
  "ui.docs.shelf.play": msg({ id: "ui.docs.shelf.play", message: "Play & test" }),
  "ui.docs.shelf.conversion": msg({ id: "ui.docs.shelf.conversion", message: "Conversion & files" }),
  "ui.docs.shelf.discs": msg({ id: "ui.docs.shelf.discs", message: "Disc images & playlists" }),
  "ui.docs.shelf.saves": msg({ id: "ui.docs.shelf.saves", message: "Edit saves" }),
  "ui.docs.shelf.saveFiles": msg({ id: "ui.docs.shelf.saveFiles", message: "Create & convert saves" }),
  "ui.docs.shelf.cheats": msg({ id: "ui.docs.shelf.cheats", message: "Cheats" }),
  "ui.docs.shelf.setup": msg({ id: "ui.docs.shelf.setup", message: "Setup & offline" }),
  "ui.docs.shelf.troubleshooting": msg({ id: "ui.docs.shelf.troubleshooting", message: "Troubleshooting" }),
  "ui.docs.shelf.reference": msg({ id: "ui.docs.shelf.reference", message: "Reference" }),
  "ui.docs.shelf.explanation": msg({ id: "ui.docs.shelf.explanation", message: "Explanation" }),
  "ui.docs.shelf.hosting": msg({ id: "ui.docs.shelf.hosting", message: "Hosting" }),
  "ui.docs.shelf.development": msg({ id: "ui.docs.shelf.development", message: "Development" }),
  "ui.docs.shelf.legal": msg({ id: "ui.docs.shelf.legal", message: "Legal" }),
  "ui.notFound.docsCopy": msg({
    id: "ui.notFound.docsCopy",
    message: "This guide may have moved. Browse the docs, or search for it by name.",
  }),
  "ui.notFound.search": msg({ id: "ui.notFound.search", message: "Search" }),
  "ui.create.run": msg({ id: "ui.create.run", message: "Create & download patch" }),
  "ui.select.addArchive": msg({ id: "ui.select.addArchive", message: "Add archive" }),
  "ui.select.addFiles": msg({
    id: "ui.select.addFiles",
    message: "{count, plural, one {Add # file} other {Add # files}}",
  }),
  "ui.select.addPatches": msg({
    id: "ui.select.addPatches",
    message: "{count, plural, one {Add # patch} other {Add # patches}}",
  }),
  "ui.checksum.notAvailable": msg({ id: "ui.checksum.notAvailable", message: "Not available" }),
  "ui.checksum.md5Mismatch": msg({
    id: "ui.checksum.md5Mismatch",
    message:
      "This file does not match the MD5 you entered. The value may be a RetroAchievements hash. Calculate RA to check.",
  }),
  "ui.checksum.compareLabel": msg({ id: "ui.checksum.compareLabel", message: "Compare with an expected checksum" }),
  "ui.checksum.comparePlaceholder": msg({
    id: "ui.checksum.comparePlaceholder",
    message: "Paste a CRC32, MD5, SHA-1, or other checksum",
  }),
  "ui.checksum.compareInvalid": msg({
    id: "ui.checksum.compareInvalid",
    message: "A checksum contains only the digits 0-9 and the letters a-f.",
  }),
  "ui.checksum.autoExtract": msg({ id: "ui.checksum.autoExtract", message: "Auto extract" }),
  "ui.checksum.autoExtractTitle": msg({ id: "ui.checksum.autoExtractTitle", message: "About Auto extract" }),
  "ui.checksum.autoExtractHelp": msg({
    id: "ui.checksum.autoExtractHelp",
    message: "Open archives and containers before calculating checksums. Turn off to checksum the original file.",
  }),
  "ui.checksum.algorithms": msg({ id: "ui.checksum.algorithms", message: "Checksums to calculate" }),
  "ui.checksum.chdCheck": msg({ id: "ui.checksum.chdCheck", message: "Check CHD" }),
  "ui.checksum.chdCheckCancel": msg({ id: "ui.checksum.chdCheckCancel", message: "Cancel CHD check" }),
  "ui.checksum.chdCheckRunning": msg({ id: "ui.checksum.chdCheckRunning", message: "Checking {name}" }),
  "ui.checksum.chdCheckPassed": msg({
    id: "ui.checksum.chdCheckPassed",
    message: "{name} is intact. Its data matches the SHA-1 in its header.",
  }),
  "ui.checksum.chdCheckNotRun": msg({
    id: "ui.checksum.chdCheckNotRun",
    message: "{name} could not be checked. {reason}",
  }),
  "ui.checksum.chdCheckNoSha": msg({
    id: "ui.checksum.chdCheckNoSha",
    message: "{name} can be read, but it stores no SHA-1 to compare its data with.",
  }),
  "ui.checksum.chdCheckFailed": msg({
    id: "ui.checksum.chdCheckFailed",
    message: "{name} failed the check. {reason}",
  }),
  "ui.nav.groupPatches": msg({ id: "ui.nav.groupPatches", message: "Patches" }),
  "ui.nav.groupFiles": msg({ id: "ui.nav.groupFiles", message: "Files" }),
  "ui.nav.groupRoms": msg({ id: "ui.nav.groupRoms", message: "ROMs" }),
  "ui.nav.home": msg({ id: "ui.nav.home", message: "ROM Weaver home" }),
  "ui.nav.homeShort": msg({ id: "ui.nav.homeShort", message: "Home" }),
  "ui.nav.primary": msg({ id: "ui.nav.primary", message: "Workflow" }),
  "ui.console.about": msg({ id: "ui.console.about", message: "About" }),
  "ui.console.aboutDescription": msg({
    id: "ui.console.aboutDescription",
    message: "This build, what's new, and licenses.",
  }),
  "ui.console.aboutTagline": msg({
    id: "ui.console.aboutTagline",
    message: "Patch and compress ROMs on this device. Nothing is uploaded.",
  }),
  "ui.console.advanced": msg({ id: "ui.console.advanced", message: "Advanced" }),
  "ui.console.advancedHint": msg({ id: "ui.console.advancedHint", message: "Codecs, threads, raw file lists" }),
  "ui.console.licenses": msg({ id: "ui.console.licenses", message: "Licenses" }),
  "ui.console.logsDescription": msg({ id: "ui.console.logsDescription", message: "What ROM Weaver did in this tab." }),
  "ui.console.offline": msg({ id: "ui.console.offline", message: "Offline app" }),
  "ui.console.offlineDescription": msg({
    id: "ui.console.offlineDescription",
    message: "Keep ROM Weaver working without a network.",
  }),
  "ui.console.reportIssue": msg({ id: "ui.console.reportIssue", message: "Report an issue" }),
  "ui.console.settingsDescription": msg({
    id: "ui.console.settingsDescription",
    message: "Changes save as you make them.",
  }),
  "ui.console.storage": msg({ id: "ui.console.storage", message: "Saves & storage" }),
  "ui.console.storageDescription": msg({
    id: "ui.console.storageDescription",
    message: "Emulator saves and the files this browser keeps.",
  }),
  "ui.log.dialogLabel": msg({ id: "ui.log.dialogLabel", message: "Diagnostics" }),
  "ui.log.tabLogs": msg({ id: "ui.log.tabLogs", message: "Logs" }),
  "ui.log.tabStatus": msg({ id: "ui.log.tabStatus", message: "Status" }),
  "ui.log.tabStorage": msg({ id: "ui.log.tabStorage", message: "Storage" }),
  "ui.log.tabTest": msg({ id: "ui.log.tabTest", message: "Test" }),
  "ui.log.tabsLabel": msg({ id: "ui.log.tabsLabel", message: "Sections" }),
  "ui.masthead.slogan": msg({
    id: "ui.masthead.slogan",
    message: "A ROM & Patch toolkit",
  }),
  "ui.hero.applyDescription": msg({
    id: "ui.hero.applyDescription",
    message:
      "Apply BPS, IPS, UPS, xdelta, PPF, and other ROM patches online. Open archives, apply patches in order, and choose your output format.",
  }),
  "ui.hero.applyBpsGuide": msg({ id: "ui.hero.applyBpsGuide", message: "Apply a BPS patch" }),
  "ui.hero.applyGuide": msg({ id: "ui.hero.applyGuide", message: "Read the Apply guide" }),
  "ui.hero.applyIpsGuide": msg({ id: "ui.hero.applyIpsGuide", message: "Apply an IPS patch" }),
  "ui.hero.applyUpsGuide": msg({ id: "ui.hero.applyUpsGuide", message: "Apply a UPS patch" }),
  "ui.hero.applyXdeltaGuide": msg({ id: "ui.hero.applyXdeltaGuide", message: "Apply an xdelta patch" }),
  "ui.hero.applyPpfGuide": msg({ id: "ui.hero.applyPpfGuide", message: "Apply a PPF patch" }),
  "ui.hero.cheatsGuide": msg({ id: "ui.hero.cheatsGuide", message: "Read the cheat codes guide" }),
  "ui.hero.checksumGuide": msg({ id: "ui.hero.checksumGuide", message: "Read the Checksum guide" }),
  "ui.hero.weaveDescription": msg({
    id: "ui.hero.weaveDescription",
    message:
      "Add a ROM and its patches, set their order, and save them as a weave: one file with the patches, their order, and checksums, ready for others to apply.",
  }),
  "ui.hero.weaveGuide": msg({ id: "ui.hero.weaveGuide", message: "Read the Weave guide" }),
  "ui.hero.weaveThesis": msg({ id: "ui.hero.weaveThesis", message: "Share patches as one file." }),
  "ui.hero.createDescription": msg({
    id: "ui.hero.createDescription",
    message:
      "Compare original and modified ROMs, or combine ordered patches and cheats into one patch for your original ROM.",
  }),
  "ui.hero.createGuide": msg({ id: "ui.hero.createGuide", message: "Read the Create guide" }),
  "ui.hero.compressBinCueGuide": msg({ id: "ui.hero.compressBinCueGuide", message: "BIN/CUE to CHD guide" }),
  "ui.hero.compressChdGuide": msg({ id: "ui.hero.compressChdGuide", message: "ISO to CHD guide" }),
  "ui.hero.compressGuide": msg({ id: "ui.hero.compressGuide", message: "Read the Compress guide" }),
  "ui.hero.convertGuide": msg({ id: "ui.hero.convertGuide", message: "Read the Convert guide" }),
  "ui.hero.compressRvzGuide": msg({ id: "ui.hero.compressRvzGuide", message: "ISO to RVZ guide" }),
  "ui.hero.compressZ3dsGuide": msg({ id: "ui.hero.compressZ3dsGuide", message: "3DS to Z3DS guide" }),
  "ui.hero.extractChdGuide": msg({ id: "ui.hero.extractChdGuide", message: "CHD to ISO guide" }),
  "ui.hero.extractRvzGuide": msg({ id: "ui.hero.extractRvzGuide", message: "RVZ to ISO guide" }),
  "ui.hero.extractZ3dsGuide": msg({ id: "ui.hero.extractZ3dsGuide", message: "Z3DS to 3DS guide" }),
  "ui.hero.convertCiaGuide": msg({ id: "ui.hero.convertCiaGuide", message: "CIA to CCI guide" }),
  "ui.hero.extractGuide": msg({ id: "ui.hero.extractGuide", message: "Read the Extract guide" }),
  "ui.hero.fixChecksumGuide": msg({ id: "ui.hero.fixChecksumGuide", message: "Fix checksum errors" }),
  "ui.hero.identifyGuide": msg({ id: "ui.hero.identifyGuide", message: "Read the Identify guide" }),
  "ui.hero.patch3dsGuide": msg({ id: "ui.hero.patch3dsGuide", message: "Patch Nintendo 3DS ROMs" }),
  "ui.hero.patchGcWiiGuide": msg({ id: "ui.hero.patchGcWiiGuide", message: "Patch GameCube and Wii games" }),
  "ui.hero.patchPs2Guide": msg({ id: "ui.hero.patchPs2Guide", message: "Patch PS2 games" }),
  "ui.hero.ppfUndoGuide": msg({ id: "ui.hero.ppfUndoGuide", message: "Read the PPF undo guide" }),
  "ui.hero.playlistGuide": msg({ id: "ui.hero.playlistGuide", message: "Read the playlist guide" }),
  "ui.hero.saveGuide": msg({ id: "ui.hero.saveGuide", message: "Read the Save Editor guide" }),
  "ui.hero.saveConvertGuide": msg({ id: "ui.hero.saveConvertGuide", message: "Read the save conversion guide" }),
  "ui.hero.saveConvertThesis": msg({
    id: "ui.hero.saveConvertThesis",
    message: "Convert game saves between emulators and flashcarts.",
  }),
  "ui.hero.saveConvertDescription": msg({
    id: "ui.hero.saveConvertDescription",
    message: "Change a save's file format or size, and join or split Nintendo 64 saves.",
  }),
  "ui.hero.searchChecksumGuide": msg({ id: "ui.hero.searchChecksumGuide", message: "Search by checksum" }),
  "ui.hero.testGuide": msg({ id: "ui.hero.testGuide", message: "Read the Emulator guide" }),
  "ui.hero.trimGuide": msg({ id: "ui.hero.trimGuide", message: "Read the Trim guide" }),
  "ui.hero.extractDescription": msg({
    id: "ui.hero.extractDescription",
    message:
      "Decompress GameCube or Wii RVZ to ISO. Decompress CHD to ISO for DVDs, BIN/CUE for CDs, or GDI with tracks for GD-ROMs. Extract ZIP, 7z, Z3DS, and other supported formats.",
  }),
  "ui.hero.extractThesis": msg({ id: "ui.hero.extractThesis", message: "Extract files from CHD, RVZ, and archives." }),
  "ui.hero.identifyDescription": msg({
    id: "ui.hero.identifyDescription",
    message:
      "Identify a ROM file or paste a CRC32, MD5, or SHA-1 checksum to search the local ROM database. Find known dump names, regions, and revisions. Find games also searches by name or checksum.",
  }),
  "ui.hero.trimDescription": msg({
    id: "ui.hero.trimDescription",
    message:
      "Remove unused padding from Nintendo DS/DSi, Game Boy Advance, Nintendo 3DS, and Xbox XISO images, or pad a trimmed ROM back to full size.",
  }),
  "ui.hero.playlistDescription": msg({
    id: "ui.hero.playlistDescription",
    message: "List every disc of a multi-disc game in an .m3u playlist, so an emulator can change discs.",
  }),
  "ui.hero.toolsDescription": msg({
    id: "ui.hero.toolsDescription",
    message: "Restore the original ROM with a PPF3 patch that includes undo data.",
  }),
  "ui.hero.saveDescription": msg({
    id: "ui.hero.saveDescription",
    message: "Edit a game save in the browser and download it with every checksum recalculated.",
  }),
  "ui.hero.testDescription": msg({
    id: "ui.hero.testDescription",
    message: "Emulate, play, and test local ROMs and patched games in your browser. Open a ROM, ZIP, or 7z file.",
  }),
  "ui.hero.supportedFormats": msg({ id: "ui.hero.supportedFormats", message: "Supported formats" }),
  "ui.hero.createThesis": msg({
    id: "ui.hero.createThesis",
    message: "Create a ROM patch.",
  }),
  "ui.footer.local": msg({
    id: "ui.footer.local",
    message: "On-device. Offline support. No telemetry.",
  }),
  "ui.hero.thesis": msg({ id: "ui.hero.thesis", message: "Online ROM patcher." }),
  "ui.about.applyTitle": msg({ id: "ui.about.applyTitle", message: "About the online ROM patcher" }),
  "ui.about.applyBody1": msg({
    id: "ui.about.applyBody1",
    message:
      "Apply an IPS, BPS, UPS, xdelta, or PPF patch to the ROM it was made for, then download the patched game. You can add a ZIP, 7z, or RAR archive without unpacking it first.",
  }),
  "ui.about.applyBody2": msg({
    id: "ui.about.applyBody2",
    message:
      "A patch only works on the exact ROM its author used. BPS patches record that ROM's checksum, so Properties shows a match or a mismatch before you apply. A mismatch usually means the wrong region or revision, a header, or a copy that is already patched.",
  }),
  "ui.about.applyBody3": msg({
    id: "ui.about.applyBody3",
    message:
      "Add several patches to apply them in order, or add supported cheat codes. Choose a plain file or a compressed output. Your original ROM stays unchanged.",
  }),
  "ui.about.applyCheatsTitle": msg({ id: "ui.about.applyCheatsTitle", message: "About applying cheat codes" }),
  "ui.about.applyCheatsBody1": msg({
    id: "ui.about.applyCheatsBody1",
    message:
      "Write supported cheat codes into a copy of your ROM and download it. The changes are part of the game file, so it needs no cheat engine.",
  }),
  "ui.about.applyCheatsBody2": msg({
    id: "ui.about.applyCheatsBody2",
    message:
      "Pick codes from the built-in list or enter your own. ROM Weaver detects the system and code type, and you can override them, for example to choose the exact GameShark or Action Replay version of a Game Boy Advance code.",
  }),
  "ui.about.applyCheatsBody3": msg({
    id: "ui.about.applyCheatsBody3",
    message:
      "Cheats share the patch order with any IPS, BPS, or other patches you add. To share a set of cheats as a file, create a patch from cheat codes instead.",
  }),
  "ui.about.weaveTitle": msg({ id: "ui.about.weaveTitle", message: "About patch weaves" }),
  "ui.about.weaveBody1": msg({
    id: "ui.about.weaveBody1",
    message:
      "A weave packs several ROM patches into one ZIP or 7z file, together with the order they apply in and the checksums of the ROM they expect. Use it for a release that needs more than one patch.",
  }),
  "ui.about.weaveBody2": msg({
    id: "ui.about.weaveBody2",
    message:
      "Leave the ROM out for a patch-only release, so each player supplies their own copy. Include the ROM only when you may redistribute it, such as your own homebrew.",
  }),
  "ui.about.weaveBody3": msg({
    id: "ui.about.weaveBody3",
    message:
      "Give each patch a name, description, version, and author, and add input or output checks with known CRC32, MD5, SHA-1, or size values.",
  }),
  "ui.about.createTitle": msg({ id: "ui.about.createTitle", message: "About creating ROM patches" }),
  "ui.about.createBody1": msg({
    id: "ui.about.createBody1",
    message:
      "Compare a clean ROM with your edited copy and download the difference as a small patch. Share the patch instead of the game; each player applies it to their own original.",
  }),
  "ui.about.createBody2": msg({
    id: "ui.about.createBody2",
    message:
      "Choose BPS, IPS, UPS, xdelta, PPF, or another supported format. BPS records the checksums of the original and the patched ROM, so players can tell whether they have the right file.",
  }),
  "ui.about.createBody3": msg({
    id: "ui.about.createBody3",
    message: "Create can also combine an ordered set of patches and cheat codes into one patch for the clean ROM.",
  }),
  "ui.about.createCheatsTitle": msg({ id: "ui.about.createCheatsTitle", message: "About cheat code patches" }),
  "ui.about.createCheatsBody1": msg({
    id: "ui.about.createCheatsBody1",
    message:
      "Turn supported cheat codes into a patch file. Applying the patch writes the codes into the ROM, so the game needs no cheat engine.",
  }),
  "ui.about.createCheatsBody2": msg({
    id: "ui.about.createCheatsBody2",
    message:
      "Add the original ROM, pick codes from the built-in list or enter your own, and choose a patch format such as BPS or IPS. Other patches can join the cheats in the same patch.",
  }),
  "ui.about.createCheatsBody3": msg({
    id: "ui.about.createCheatsBody3",
    message:
      "Share the small patch instead of the ROM. To change your own copy straight away, apply cheat codes instead.",
  }),
  "ui.about.checksumTitle": msg({ id: "ui.about.checksumTitle", message: "About the checksum calculator" }),
  "ui.about.checksumBody1": msg({
    id: "ui.about.checksumBody1",
    message:
      "Calculate the CRC32, MD5, and SHA-1 checksums of a ROM or any other file, and add SHA-256 or another algorithm in Options.",
  }),
  "ui.about.checksumBody2": msg({
    id: "ui.about.checksumBody2",
    message:
      "Paste an expected value to compare it with the result. Patch authors and ROM databases publish checksums, so a match confirms that you have the exact file they describe.",
  }),
  "ui.about.checksumBody3": msg({
    id: "ui.about.checksumBody3",
    message:
      "Checksum can hash the files inside an archive too. To find out which game a checksum belongs to, use Identify.",
  }),
  "ui.about.compressTitle": msg({ id: "ui.about.compressTitle", message: "About compressing ROMs and disc images" }),
  "ui.about.convertTitle": msg({ id: "ui.about.convertTitle", message: "About converting ROMs and disc images" }),
  "ui.about.convertBody1": msg({
    id: "ui.about.convertBody1",
    message:
      "Convert raw ROMs and disc images to CHD, RVZ, Z3DS, ZIP, or 7z, or unpack compressed containers back to raw files in one step.",
  }),
  "ui.about.convertBody2": msg({
    id: "ui.about.convertBody2",
    message:
      "Drop a raw ISO, BIN/CUE, GDI, or 3DS file to pick a compressed target format, or drop a CHD, RVZ, Z3DS, WBFS, or archive to extract its raw payload.",
  }),
  "ui.about.convertBody3": msg({
    id: "ui.about.convertBody3",
    message:
      "Everything runs locally in your browser with no uploads. For multi-file archiving or archive entry filtering, use Compress or Extract. To convert game saves, choose Saves above the drop area.",
  }),
  "ui.about.convertSaveTitle": msg({ id: "ui.about.convertSaveTitle", message: "About converting game saves" }),
  "ui.about.convertSaveBody1": msg({
    id: "ui.about.convertSaveBody1",
    message:
      "Emulators and flashcarts store the same save in different file formats. This tool changes the format or size, so a save you made in one can load in another.",
  }),
  "ui.about.convertSaveBody2": msg({
    id: "ui.about.convertSaveBody2",
    message:
      "Turn a DeSmuME DSV or GameShark SP save into a raw SAV and back, join separate Nintendo 64 saves into one Mupen64Plus SRM, or move a PlayStation memory card between DexDrive, PSP, and raw files.",
  }),
  "ui.about.convertSaveBody3": msg({
    id: "ui.about.convertSaveBody3",
    message:
      "It works for any game on the supported systems and keeps the save's contents. To change what is inside a save, use the Save Editor. Emulator save states can't be converted.",
  }),
  "ui.about.compressBody1": msg({
    id: "ui.about.compressBody1",
    message:
      "Compress ISO, BIN/CUE, or GDI disc images to CHD, a format many emulators read directly. A CD or GD-ROM with many tracks becomes one smaller file.",
  }),
  "ui.about.compressBody2": msg({
    id: "ui.about.compressBody2",
    message:
      "Convert GameCube and Wii ISO images to RVZ, the compressed format Dolphin uses, and pack Nintendo 3DS ROMs as Z3DS. ZIP and 7z work for any set of files.",
  }),
  "ui.about.compressBody3": msg({
    id: "ui.about.compressBody3",
    message: "Open Options to change the codec or compression level. To turn CHD or RVZ back into ISO, use Extract.",
  }),
  "ui.about.extractTitle": msg({ id: "ui.about.extractTitle", message: "About extracting CHD, RVZ, and archives" }),
  "ui.about.extractBody1": msg({
    id: "ui.about.extractBody1",
    message:
      "Decompress a CHD to ISO for DVD-based games, to BIN/CUE for CDs, or to GDI with its tracks for Dreamcast GD-ROMs. Convert GameCube and Wii RVZ files back to ISO.",
  }),
  "ui.about.extractBody2": msg({
    id: "ui.about.extractBody2",
    message:
      "Extract also opens ZIP, 7z, and other archives, plus Nintendo 3DS Z3DS, ZCCI, ZCXI, ZCIA, and Z3DSX files. Download one file, or several as a single ZIP.",
  }),
  "ui.about.extractBody3": msg({
    id: "ui.about.extractBody3",
    message:
      "Use it when an emulator, disc tool, or patch needs the uncompressed image. To compress files instead, use Compress.",
  }),
  "ui.about.identifyTitle": msg({ id: "ui.about.identifyTitle", message: "About the ROM identifier" }),
  "ui.about.identifyBody1": msg({
    id: "ui.about.identifyBody1",
    message:
      "Identify a ROM by its checksum. Add a file, or paste a CRC32, MD5, or SHA-1 value, and ROM Weaver searches its local ROM database.",
  }),
  "ui.about.identifyBody2": msg({
    id: "ui.about.identifyBody2",
    message:
      "A match shows the recorded game name, region, and revision, so you can tell whether you have the release a patch or guide asks for.",
  }),
  "ui.about.identifyBody3": msg({
    id: "ui.about.identifyBody3",
    message: "Identify also lists known cheat codes for a matched game, and can pass the ROM straight to Apply.",
  }),
  "ui.about.trimTitle": msg({ id: "ui.about.trimTitle", message: "About trimming ROMs" }),
  "ui.about.trimBody1": msg({
    id: "ui.about.trimBody1",
    message:
      "Nintendo DS, Game Boy Advance, and Nintendo 3DS dumps and Xbox XISO images often carry unused padding. Trim removes it and downloads a smaller copy.",
  }),
  "ui.about.trimBody2": msg({
    id: "ui.about.trimBody2",
    message: "Keep the original for future patches. Trim can also pad a trimmed ROM back to full size.",
  }),
  "ui.about.trimBody3": msg({
    id: "ui.about.trimBody3",
    message:
      "The download defaults to ZIP for DS and GBA ROMs and Z3DS for 3DS ROMs. GameCube and Wii discs cannot be trimmed; convert them to RVZ with Compress instead.",
  }),
  "ui.about.ppfUndoTitle": msg({ id: "ui.about.ppfUndoTitle", message: "About undoing PPF patches" }),
  "ui.about.ppfUndoBody1": msg({
    id: "ui.about.ppfUndoBody1",
    message:
      "A PPF3 patch can store the original bytes it replaces. PPF Undo reads that undo data and restores the ROM as it was before the patch.",
  }),
  "ui.about.ppfUndoBody2": msg({
    id: "ui.about.ppfUndoBody2",
    message:
      "Add the patched ROM and the exact PPF3 patch that changed it. The patch must contain undo data. This tool cannot undo other patches or rebuild bytes the patch did not save.",
  }),
  "ui.about.ppfUndoBody3": msg({
    id: "ui.about.ppfUndoBody3",
    message:
      "PPF patches are common for PlayStation games. Check the restored copy against a known checksum before you patch it again.",
  }),
  "ui.about.playlistTitle": msg({ id: "ui.about.playlistTitle", message: "About M3U playlists" }),
  "ui.about.playlistBody1": msg({
    id: "ui.about.playlistBody1",
    message:
      "An .m3u playlist lists the discs of a multi-disc game in order. Emulators such as RetroArch read it so you can change discs.",
  }),
  "ui.about.playlistBody2": msg({
    id: "ui.about.playlistBody2",
    message:
      "Add the discs of one game. They are ordered by the number in their names, such as Disc 1 or .disc02, and track files such as .bin are left out.",
  }),
  "ui.about.playlistBody3": msg({
    id: "ui.about.playlistBody3",
    message:
      "Download a ZIP of the playlist and the discs, renamed and arranged for your frontend. In Chrome or Edge on a computer you can also save the playlist into the game's folder and rename the discs there. Nothing is uploaded.",
  }),
  "ui.about.saveEditorTitle": msg({ id: "ui.about.saveEditorTitle", message: "About the Save Editor" }),
  "ui.about.saveEditorBody1": msg({
    id: "ui.about.saveEditorBody1",
    message:
      "The Save Editor changes properties in a supported game save, such as a Pokémon, Zelda, or Super Mario World save, and downloads an edited copy. The original file is not changed.",
  }),
  "ui.about.saveEditorBody2": msg({
    id: "ui.about.saveEditorBody2",
    message:
      "Add a raw save or a supported memory card or container file. The editor recognizes the game, blocks editing when its integrity checks fail, and recalculates the checksums of the data you change. It does not edit emulator save states.",
  }),
  "ui.about.saveEditorBody3": msg({
    id: "ui.about.saveEditorBody3",
    message:
      "The Save Editor support page lists every supported game, editable field, and integrity rule. Nothing is uploaded.",
  }),
  "ui.playlist.waitToAdd": msg({
    id: "ui.playlist.waitToAdd",
    message: "Wait for this to finish, then add the files again.",
  }),
  "ui.playlist.openFolder": msg({ id: "ui.playlist.openFolder", message: "Open game folder" }),
  "ui.playlist.gameFolder": msg({ id: "ui.playlist.gameFolder", message: "Game folder" }),
  "ui.playlist.closeFolder": msg({ id: "ui.playlist.closeFolder", message: "Close the folder" }),
  "ui.playlist.removeDisc": msg({ id: "ui.playlist.removeDisc", message: "Remove {name}" }),
  "ui.playlist.refusedDiscs": msg({
    id: "ui.playlist.refusedDiscs",
    message:
      "{count, plural, one {{files} is a disc of another game, so it was not added. A playlist holds the discs of one game.} other {{files} are discs of another game, so they were not added. A playlist holds the discs of one game.}}",
  }),
  "ui.playlist.noteLeftOut": msg({ id: "ui.playlist.noteLeftOut", message: "left out" }),
  "ui.playlist.noteTrack": msg({ id: "ui.playlist.noteTrack", message: "track" }),
  "ui.playlist.noteNotUsed": msg({ id: "ui.playlist.noteNotUsed", message: "not used" }),
  "ui.playlist.noteRenamed": msg({ id: "ui.playlist.noteRenamed", message: "renamed" }),
  "ui.playlist.noteNew": msg({ id: "ui.playlist.noteNew", message: "new" }),
  "ui.playlist.lineCount": msg({
    id: "ui.playlist.lineCount",
    message: "{count, plural, one {# line} other {# lines}}",
  }),
  "ui.playlist.discCount": msg({
    id: "ui.playlist.discCount",
    message: "{count, plural, one {# disc} other {# discs}}",
  }),
  "ui.playlist.canRenameHere": msg({ id: "ui.playlist.canRenameHere", message: "can rename here" }),
  "ui.playlist.preview": msg({ id: "ui.playlist.preview", message: "Preview" }),
  "ui.playlist.formatFolder": msg({ id: "ui.playlist.formatFolder", message: "in folder" }),
  "ui.playlist.rename": msg({ id: "ui.playlist.rename", message: "Rename" }),
  "ui.playlist.renameKeep": msg({ id: "ui.playlist.renameKeep", message: "Keep the names" }),
  "ui.playlist.renameIdentified": msg({
    id: "ui.playlist.renameIdentified",
    message: "Identified title (Disc N)",
  }),
  "ui.playlist.renameGame": msg({ id: "ui.playlist.renameGame", message: "Game name (Disc N)" }),
  "ui.playlist.discs": msg({ id: "ui.playlist.discs", message: "Discs" }),
  "ui.playlist.discsKeep": msg({ id: "ui.playlist.discsKeep", message: "Keep as they are" }),
  "ui.playlist.discsCompress": msg({ id: "ui.playlist.discsCompress", message: "Compress to CHD or RVZ" }),
  "ui.playlist.readoutOn": msg({ id: "ui.playlist.readoutOn", message: "On" }),
  "ui.playlist.readoutOff": msg({ id: "ui.playlist.readoutOff", message: "Off" }),
  "ui.playlist.readoutIdentified": msg({ id: "ui.playlist.readoutIdentified", message: "Identified" }),
  "ui.playlist.readoutAsIs": msg({ id: "ui.playlist.readoutAsIs", message: "As is" }),
  "ui.playlist.readoutCompressed": msg({ id: "ui.playlist.readoutCompressed", message: "CHD/RVZ" }),
  "ui.playlist.readoutInPlace": msg({ id: "ui.playlist.readoutInPlace", message: "In place" }),
  "ui.playlist.layoutFlat": msg({ id: "ui.playlist.layoutFlat", message: "Flat" }),
  "ui.playlist.layoutFolder": msg({ id: "ui.playlist.layoutFolder", message: "Game folder" }),
  "ui.playlist.layoutM3uFolder": msg({ id: "ui.playlist.layoutM3uFolder", message: ".m3u folder" }),
  "ui.playlist.layoutDiscFolders": msg({ id: "ui.playlist.layoutDiscFolders", message: "Folder per disc" }),
  "ui.playlist.layoutFlatWhere": msg({
    id: "ui.playlist.layoutFlatWhere",
    message: "The playlist goes beside the discs, with no folders.",
  }),
  "ui.playlist.layoutFolderWhere": msg({
    id: "ui.playlist.layoutFolderWhere",
    message: "The playlist and the discs go in a folder named after the game.",
  }),
  "ui.playlist.layoutM3uFolderWhere": msg({
    id: "ui.playlist.layoutM3uFolderWhere",
    message: "The playlist and the discs go in a folder named after the playlist, ending in .m3u.",
  }),
  "ui.playlist.layoutDiscFoldersWhere": msg({
    id: "ui.playlist.layoutDiscFoldersWhere",
    message: "Each disc goes in a folder of its own, beside the playlist.",
  }),
  "ui.playlist.layout": msg({ id: "ui.playlist.layout", message: "Layout" }),
  "ui.playlist.zipOnly": msg({
    id: "ui.playlist.zipOnly",
    message: "Applies to a .zip. In the folder the discs stay where they are, in their format.",
  }),
  "ui.playlist.inFolderNote": msg({
    id: "ui.playlist.inFolderNote",
    message:
      "Renaming in the folder keeps each disc in place and in its format, so Discs and Layout apply only to a .zip.",
  }),
  "ui.playlist.infoTitle": msg({ id: "ui.playlist.infoTitle", message: "What each format saves" }),
  "ui.playlist.infoFormats": msg({
    id: "ui.playlist.infoFormats",
    message:
      "A .zip holds the playlist and copies of the discs, renamed after the game, compressed and arranged for your frontend. A .m3u is the playlist alone: put it in the folder that holds the discs.",
  }),
  "ui.playlist.infoInFolder": msg({
    id: "ui.playlist.infoInFolder",
    message:
      "With the game folder open in Chrome or Edge, “in folder” renames the discs where they are instead of copying them.",
  }),
  "ui.playlist.folderTooLarge": msg({
    id: "ui.playlist.folderTooLarge",
    message: '"{folder}" holds more than {max} files. Pick the folder of one game.',
  }),
  "ui.playlist.activityStage": msg({ id: "ui.playlist.activityStage", message: "Make playlist" }),
  "ui.playlist.gameName": msg({ id: "ui.playlist.gameName", message: "Game name" }),
  "ui.playlist.nameCharacters": msg({
    id: "ui.playlist.nameCharacters",
    message: 'A game name cannot contain < > : " / \\ | ? or *.',
  }),
  "ui.playlist.nameSeparators": msg({
    id: "ui.playlist.nameSeparators",
    message: "A game name cannot contain / or \\.",
  }),
  "ui.playlist.nameWindows": msg({ id: "ui.playlist.nameWindows", message: 'Windows reserves the name "{name}".' }),
  "ui.playlist.nameDot": msg({ id: "ui.playlist.nameDot", message: "A game name cannot end with a dot." }),
  "ui.playlist.nameLength": msg({
    id: "ui.playlist.nameLength",
    message: "That game name is too long for a file name.",
  }),
  "ui.playlist.cannotRename": msg({ id: "ui.playlist.cannotRename", message: "Can't rename these discs: {reason}" }),
  "ui.playlist.cannotZip": msg({ id: "ui.playlist.cannotZip", message: "Can't make the ZIP: {reason}" }),
  "ui.playlist.readingSheets": msg({ id: "ui.playlist.readingSheets", message: "Reading the disc sheets…" }),
  "ui.playlist.discNumber": msg({ id: "ui.playlist.discNumber", message: "Disc {n}" }),
  "ui.playlist.supportNote": msg({
    id: "ui.playlist.supportNote",
    message:
      "Saving into a folder, or renaming discs where they are, needs Chrome or Edge on a computer. In any browser, you can download a ZIP with the playlist and the discs.",
  }),
  "ui.playlist.zipCreate": msg({ id: "ui.playlist.zipCreate", message: "Create {fileName}" }),
  "ui.playlist.zipDownloadHint": msg({
    id: "ui.playlist.zipDownloadHint",
    message: "If it did not download, select this button",
  }),
  "ui.playlist.zipCreating": msg({ id: "ui.playlist.zipCreating", message: "Creating {fileName}…" }),
  "ui.playlist.renamingDiscs": msg({ id: "ui.playlist.renamingDiscs", message: "Renaming discs…" }),
  "ui.playlist.renameAndSave": msg({ id: "ui.playlist.renameAndSave", message: "Rename discs and save playlist" }),
  "ui.playlist.saving": msg({ id: "ui.playlist.saving", message: "Saving…" }),
  "ui.playlist.saveToFolder": msg({ id: "ui.playlist.saveToFolder", message: "Save playlist into folder" }),
  "ui.playlist.doneSaved": msg({ id: "ui.playlist.doneSaved", message: "Saved {fileName} in {folder}" }),
  "ui.playlist.doneRenamed": msg({
    id: "ui.playlist.doneRenamed",
    message:
      "{count, plural, one {Renamed # file and saved {fileName} in {folder}} other {Renamed # files and saved {fileName} in {folder}}}",
  }),
  "ui.playlist.doneDownloaded": msg({ id: "ui.playlist.doneDownloaded", message: "Downloaded {fileName}" }),
  "ui.playlist.addDiscs": msg({ id: "ui.playlist.addDiscs", message: "Add discs" }),
  "ui.playlist.dropDiscs": msg({ id: "ui.playlist.dropDiscs", message: "Drop the discs of one game" }),
  "ui.playlist.tapDiscs": msg({ id: "ui.playlist.tapDiscs", message: "Tap to add the discs of one game" }),
  "ui.playlist.dropInfo": msg({
    id: "ui.playlist.dropInfo",
    message: "A playlist lists each disc of a multi-disc game, so an emulator can change discs.",
  }),
  "ui.playlist.discFiles": msg({ id: "ui.playlist.discFiles", message: "Disc files" }),
  "ui.about.testTitle": msg({ id: "ui.about.testTitle", message: "About playing and testing ROMs online" }),
  "ui.about.testBody1": msg({
    id: "ui.about.testBody1",
    message:
      "Play a ROM in your browser with EmulatorJS to check that a game or a fresh patch works. The Emulator runs NES, SNES, Game Boy, GBA, N64, Nintendo DS, Nintendo 3DS, GameCube, Wii, PlayStation, PlayStation 2, PSP, Sega Saturn, and other supported systems.",
  }),
  "ui.about.testBody2": msg({
    id: "ui.about.testBody2",
    message:
      "Open a ROM, ZIP, or 7z file, or send a patched result straight from Apply. Saves stay in your browser, and you can export and restore them.",
  }),
  "ui.about.testBody3": msg({
    id: "ui.about.testBody3",
    message:
      "A game that starts is not proof that it is the exact ROM a patch needs; use Checksum or Identify for that. Dreamcast games need an emulator for that platform.",
  }),
  "ui.hero.testThesis": msg({
    id: "ui.hero.testThesis",
    message: "ROM emulator online: play and test your ROM.",
  }),
  "ui.hero.identifyThesis": msg({
    id: "ui.hero.identifyThesis",
    message: "Identify your ROM.",
  }),
  "ui.hero.playlistThesis": msg({
    id: "ui.hero.playlistThesis",
    message: "Make a disc playlist.",
  }),
  "ui.hero.toolsThesis": msg({
    id: "ui.hero.toolsThesis",
    message: "Undo a PPF patch.",
  }),
  "ui.hero.saveThesis": msg({
    id: "ui.hero.saveThesis",
    message: "Edit trainer names, money, badges, hearts, and gear in a game save.",
  }),
  "ui.hero.trimThesis": msg({
    id: "ui.hero.trimThesis",
    message: "Trim unused space from ROMs.",
  }),
  "ui.identify.searchDisclosure": msg({
    id: "ui.identify.searchDisclosure",
    message: "Identify by checksum or game name",
  }),
  "ui.identify.noMatchBody": msg({
    id: "ui.identify.noMatchBody",
    message:
      "Not in the identification data. Unknown does not mean corrupt: it may be homebrew, modified, or an unlisted revision. Its checksums are below.",
  }),
  "ui.identify.noMatchLink": msg({ id: "ui.identify.noMatchLink", message: "About unknown results" }),
  "ui.identify.noMatchTitle": msg({ id: "ui.identify.noMatchTitle", message: "No match." }),
  "ui.identify.drop": msg({ id: "ui.identify.drop", message: "Drop a ROM to identify it" }),
  "ui.identify.tap": msg({ id: "ui.identify.tap", message: "Tap to add a ROM" }),
  "ui.identify.trySample": msg({
    id: "ui.identify.trySample",
    message: "Try a checksum lookup",
  }),
  "ui.identify.searchRefine": msg({ id: "ui.identify.searchRefine", message: "Not the ROM you meant?" }),
  "ui.identify.searchPlaceholder": msg({
    id: "ui.identify.searchPlaceholder",
    message: "Game, ID, system, or checksum",
  }),
  "ui.identify.search": msg({ id: "ui.identify.search", message: "Search" }),
  "ui.identify.searchAgain": msg({ id: "ui.identify.searchAgain", message: "Search again" }),
  "ui.identify.searching": msg({ id: "ui.identify.searching", message: "Searching…" }),
  "ui.identify.searchAsYouType": msg({
    id: "ui.identify.searchAsYouType",
    message: "Results appear as you type - no need to press Search.",
  }),
  "ui.identify.searchFailed": msg({ id: "ui.identify.searchFailed", message: "The search didn't finish. Try again." }),
  "ui.identify.hashInvalid": msg({
    id: "ui.identify.hashInvalid",
    message: "Enter 8 (CRC32), 32 (MD5), or 40 (SHA-1) hex characters, or a game name.",
  }),
  "ui.identify.hashNoMatch": msg({
    id: "ui.identify.hashNoMatch",
    message: "No ROM in the identification data has this checksum.",
  }),
  "ui.identify.hashUnavailable": msg({
    id: "ui.identify.hashUnavailable",
    message: "The identification data is not available on this device, so this checksum cannot be looked up.",
  }),
  "ui.identify.nameTooShort": msg({
    id: "ui.identify.nameTooShort",
    message: "Enter at least 2 characters of the game name.",
  }),
  "ui.identify.nameNoMatch": msg({
    id: "ui.identify.nameNoMatch",
    message: "No game in the identification data has that name or ID.",
  }),
  "ui.identify.nameUnavailable": msg({
    id: "ui.identify.nameUnavailable",
    message: "The identification data is not available on this device, so names cannot be searched.",
  }),
  "ui.identify.titleResults": msg({ id: "ui.identify.titleResults", message: "Choose the game you need" }),
  "ui.identify.versionResults": msg({
    id: "ui.identify.versionResults",
    message: "Choose the version of {title} for {platform}",
  }),
  "ui.identify.versionResultsList": msg({ id: "ui.identify.versionResultsList", message: "Versions" }),
  "ui.identify.headeredRom": msg({ id: "ui.identify.headeredRom", message: "Headered ROM" }),
  "ui.identify.hideChecksums": msg({ id: "ui.identify.hideChecksums", message: "Hide checksums" }),
  "ui.identify.showChecksums": msg({ id: "ui.identify.showChecksums", message: "Show checksums" }),
  "ui.identify.unheaderedRom": msg({ id: "ui.identify.unheaderedRom", message: "Unheadered ROM" }),
  "ui.identify.versionsBack": msg({ id: "ui.identify.versionsBack", message: "Other games" }),
  "ui.identify.versionsNoMatch": msg({
    id: "ui.identify.versionsNoMatch",
    message: "The platform's data lists no version of this game.",
  }),
  "ui.log.emptyFilter": msg({ id: "ui.log.emptyFilter", message: "No lines match “{q}”" }),
  "ui.log.copyAll": msg({ id: "ui.log.copyAll", message: "Copy all" }),
  "ui.log.filter": msg({ id: "ui.log.filter", message: "Filter" }),
  "ui.log.filterLabel": msg({ id: "ui.log.filterLabel", message: "Filter log" }),
  "ui.log.viewCurrent": msg({ id: "ui.log.viewCurrent", message: "This visit" }),
  "ui.log.viewLabel": msg({ id: "ui.log.viewLabel", message: "Page logs" }),
  "ui.log.viewPrevious": msg({ id: "ui.log.viewPrevious", message: "Last visit" }),
  "ui.output.weaveDiverged": msg({
    id: "ui.output.weaveDiverged",
    message: "Output won't be verified - the patch chain differs from the weave.",
  }),
  "ui.output.differentChain": msg({
    id: "ui.output.differentChain",
    message: "Output won't be verified - the expected output describes a different patch chain.",
  }),
  "ui.output.inputMismatch": msg({
    id: "ui.output.inputMismatch",
    message: "Output won't be verified - an earlier patch doesn't match its input.",
  }),
  "ui.output.outOfOrder": msg({
    id: "ui.output.outOfOrder",
    message: "Output won't be verified - the patches are out of order.",
  }),
  "ui.patch.bulkSelection": msg({ id: "ui.patch.bulkSelection", message: "Default selection" }),
  "ui.patch.bulkSelectionAll": msg({ id: "ui.patch.bulkSelectionAll", message: "Turn all on" }),
  "ui.patch.bulkSelectionOptional": msg({
    id: "ui.patch.bulkSelectionOptional",
    message: "Make all optional",
  }),
  "ui.patch.bulkSelectionUnchanged": msg({
    id: "ui.patch.bulkSelectionUnchanged",
    message: "Leave unchanged",
  }),
  "ui.patch.offCount": msg({
    id: "ui.patch.offCount",
    message:
      "{count, plural, one {# patch is off - turn it on to include it} other {# patches are off - turn them on to include them}}",
  }),
  "ui.related.applyTool": msg({ id: "ui.related.applyTool", message: "Apply tool" }),
  "ui.docs.tools": msg({ id: "ui.docs.tools", message: "Tools for this guide" }),
  "ui.docs.chooseCompressedDisc": msg({ id: "ui.docs.chooseCompressedDisc", message: "Choose a CHD or RVZ file" }),
  "ui.docs.chooseDiscImage": msg({ id: "ui.docs.chooseDiscImage", message: "Choose an ISO or CUE/BIN disc" }),
  "ui.docs.convertPickHint": msg({
    id: "ui.docs.convertPickHint",
    message: "You can also drop it on this page. Your file stays on your device.",
  }),
  "ui.docs.chooseArchive": msg({ id: "ui.docs.chooseArchive", message: "Choose an archive or disc image" }),
  "ui.docs.chooseChecksumFiles": msg({ id: "ui.docs.chooseChecksumFiles", message: "Choose files to checksum" }),
  "ui.docs.chooseIso": msg({ id: "ui.docs.chooseIso", message: "Choose an ISO file" }),
  "ui.docs.chooseNintendo3dsFile": msg({ id: "ui.docs.chooseNintendo3dsFile", message: "Choose a Nintendo 3DS file" }),
  "ui.docs.chooseRomToTrim": msg({ id: "ui.docs.chooseRomToTrim", message: "Choose a ROM to trim" }),
  "ui.docs.chooseRoms": msg({ id: "ui.docs.chooseRoms", message: "Choose ROMs or archives" }),
  "ui.docs.chooseZ3dsFile": msg({ id: "ui.docs.chooseZ3dsFile", message: "Choose a Z3DS file" }),
  "ui.docs.chooseCiaFile": msg({ id: "ui.docs.chooseCiaFile", message: "Choose a CIA file" }),
  "ui.docs.toolApplyCheats": msg({
    id: "ui.docs.toolApplyCheats",
    message: "Apply cheat codes",
  }),
  "ui.docs.toolCreateCheats": msg({
    id: "ui.docs.toolCreateCheats",
    message: "Create a patch from cheat codes",
  }),
  "ui.hero.applyCheatsThesis": msg({
    id: "ui.hero.applyCheatsThesis",
    message: "Apply cheat codes to ROMs",
  }),
  "ui.hero.applyCheatsDescription": msg({
    id: "ui.hero.applyCheatsDescription",
    message: "Add supported cheat codes to your ROM and download the modified game.",
  }),
  "ui.hero.createCheatsThesis": msg({
    id: "ui.hero.createCheatsThesis",
    message: "Create ROM patches from cheat codes",
  }),
  "ui.hero.createCheatsDescription": msg({
    id: "ui.hero.createCheatsDescription",
    message: "Turn supported cheat codes into a patch for your ROM.",
  }),
  "ui.docs.trySample": msg({ id: "ui.docs.trySample", message: "Try with sample files" }),
  "ui.docs.toolApply": msg({ id: "ui.docs.toolApply", message: "Apply ROM patches" }),
  "ui.docs.toolCreate": msg({ id: "ui.docs.toolCreate", message: "Create ROM patches" }),
  "ui.docs.toolWeave": msg({ id: "ui.docs.toolWeave", message: "Weave ROM patches" }),
  "ui.docs.toolChecksum": msg({ id: "ui.docs.toolChecksum", message: "Calculate ROM checksums" }),
  "ui.docs.toolCompress": msg({ id: "ui.docs.toolCompress", message: "Compress files" }),
  "ui.docs.toolConvert": msg({ id: "ui.docs.toolConvert", message: "Convert ROMs and disc images" }),
  "ui.docs.toolConvertSave": msg({ id: "ui.docs.toolConvertSave", message: "Convert a game save" }),
  "ui.docs.toolExtract": msg({ id: "ui.docs.toolExtract", message: "Extract files" }),
  "ui.docs.toolIdentify": msg({ id: "ui.docs.toolIdentify", message: "Identify ROMs" }),
  "ui.docs.toolTest": msg({ id: "ui.docs.toolTest", message: "Play ROMs" }),
  "ui.docs.toolTrim": msg({ id: "ui.docs.toolTrim", message: "Trim ROMs" }),
  "ui.docs.toolPlaylist": msg({ id: "ui.docs.toolPlaylist", message: "Make disc playlists" }),
  "ui.docs.toolSave": msg({ id: "ui.docs.toolSave", message: "Edit game saves" }),
  "ui.docs.toolUndo": msg({ id: "ui.docs.toolUndo", message: "Undo PPF patches" }),
  "ui.related.heading": msg({ id: "ui.related.heading", message: "Related" }),
  "ui.related.hintGuide": msg({ id: "ui.related.hintGuide", message: "Opens the guide" }),
  "ui.related.hintCarriesSelection": msg({
    id: "ui.related.hintCarriesSelection",
    message: "Keeps this selection",
  }),
  "ui.related.hintTool": msg({ id: "ui.related.hintTool", message: "Switches tab" }),
  "ui.related.testTool": msg({ id: "ui.related.testTool", message: "Emulator" }),
  "ui.related.useRomInApply": msg({ id: "ui.related.useRomInApply", message: "Use this ROM in Apply" }),
  "ui.result.clear": msg({ id: "ui.result.clear", message: "Clear" }),
  "ui.result.clearNote": msg({ id: "ui.result.clearNote", message: "Starts over" }),
  "ui.result.combined": msg({ id: "ui.result.combined", message: "Combined" }),
  "ui.result.combinedPatch": msg({ id: "ui.result.combinedPatch", message: "Combined patch" }),
  "ui.result.editSave": msg({ id: "ui.result.editSave", message: "Edit this save" }),
  "ui.result.editSaveShort": msg({ id: "ui.result.editSaveShort", message: "Edit save" }),
  "ui.result.inApply": msg({ id: "ui.result.inApply", message: "In Apply" }),
  "ui.result.inEmulator": msg({ id: "ui.result.inEmulator", message: "In Emulator" }),
  "ui.result.inSaveEditor": msg({ id: "ui.result.inSaveEditor", message: "In Save Editor" }),
  "ui.result.keepsFile": msg({ id: "ui.result.keepsFile", message: "Keeps this file" }),
  "ui.result.keepsFiles": msg({ id: "ui.result.keepsFiles", message: "Keeps the files" }),
  "ui.result.more": msg({ id: "ui.result.more", message: "More with this file" }),
  "ui.result.msu1": msg({ id: "ui.result.msu1", message: "MSU-1 audio pack" }),
  "ui.result.opensApply": msg({ id: "ui.result.opensApply", message: "Opens in Apply" }),
  "ui.result.opensEmulator": msg({ id: "ui.result.opensEmulator", message: "Opens in Emulator" }),
  "ui.result.opensSaveEditor": msg({ id: "ui.result.opensSaveEditor", message: "Opens in Save Editor" }),
  "ui.result.patchedRom": msg({ id: "ui.result.patchedRom", message: "Patched ROM" }),
  "ui.result.playSave": msg({ id: "ui.result.playSave", message: "Play save" }),
  "ui.result.playlist": msg({ id: "ui.result.playlist", message: "RetroArch playlist" }),
  "ui.result.tryWeave": msg({ id: "ui.result.tryWeave", message: "Try the weave" }),
  "ui.result.useFilesInApply": msg({ id: "ui.result.useFilesInApply", message: "Use these in Apply" }),
  "ui.result.useInApply": msg({ id: "ui.result.useInApply", message: "Use in Apply" }),
  "ui.result.viewCheats": msg({ id: "ui.result.viewCheats", message: "View cheats" }),
  "ui.result.viewCheatsNote": msg({ id: "ui.result.viewCheatsNote", message: "Read only" }),
  "ui.result.weaveFile": msg({ id: "ui.result.weaveFile", message: "Weave file" }),
  "ui.result.download": msg({ id: "ui.result.download", message: "Download" }),
  "ui.rom.baseConflict": msg({
    id: "ui.rom.baseConflict",
    message: "These patches expect different ROMs - each patch card shows the one it needs.",
  }),
  "ui.settings.chdCd": msg({ id: "ui.settings.chdCd", message: "CD" }),
  "ui.settings.chdDvd": msg({ id: "ui.settings.chdDvd", message: "DVD" }),
  "ui.settings.codec": msg({ id: "ui.settings.codec", message: "Codec" }),
  "ui.settings.defaults": msg({ id: "ui.settings.defaults", message: "Defaults" }),
  "ui.settings.resetTitle": msg({ id: "ui.settings.resetTitle", message: "Reset settings?" }),
  "ui.settings.resetConfirm": msg({ id: "ui.settings.resetConfirm", message: "Reset settings" }),
  "ui.settings.resetBody": msg({
    id: "ui.settings.resetBody",
    message:
      "Theme, accent, and the settings here return to their defaults. Emulator and server settings stay as they are.",
  }),
  "ui.settings.reset": msg({ id: "ui.settings.reset", message: "Reset" }),
  "ui.settings.rvzBlockSize": msg({ id: "ui.settings.rvzBlockSize", message: "Block size" }),
  "ui.settings.rvzCodec": msg({ id: "ui.settings.rvzCodec", message: "RVZ" }),
  "ui.settings.sevenZipCodec": msg({ id: "ui.settings.sevenZipCodec", message: "7z" }),
  "ui.settings.title": msg({ id: "ui.settings.title", message: "Settings" }),
  "ui.settings.sections": msg({ id: "ui.settings.sections", message: "Settings sections" }),
  "ui.view.simple": msg({ id: "ui.view.simple", message: "Simple" }),
  "ui.view.detailed": msg({ id: "ui.view.detailed", message: "Detailed" }),
  "ui.settings.zipCodec": msg({ id: "ui.settings.zipCodec", message: "ZIP" }),
  "ui.status.doneMsg": msg({ id: "ui.status.doneMsg", message: "ROM Weaver finished in {t}" }),
  "ui.step.apply": msg({ id: "ui.step.apply", message: "Apply" }),
  "ui.step.weave": msg({ id: "ui.step.weave", message: "Weave" }),
  "ui.step.cheats": msg({ id: "ui.step.cheats", message: "Cheats as a Patch" }),
  "ui.step.identify": msg({ id: "ui.step.identify", message: "Identify" }),
  "ui.step.next": msg({ id: "ui.step.next", message: "Next:" }),
  "ui.step.modified": msg({ id: "ui.step.modified", message: "Modified" }),
  "ui.step.original": msg({ id: "ui.step.original", message: "Original" }),
  "ui.step.output": msg({ id: "ui.step.output", message: "Output" }),
  "ui.step.patches": msg({ id: "ui.step.patches", message: "Patches" }),
  "ui.step.patchesCheats": msg({ id: "ui.step.patchesCheats", message: "Patches & Cheats" }),
  "ui.step.rom": msg({ id: "ui.step.rom", message: "ROM" }),
  "ui.theme.toDark": msg({ id: "ui.theme.toDark", message: "Switch to dark theme" }),
  "ui.runtime.active": msg({ id: "ui.runtime.active", message: "Offline active" }),
  "ui.runtime.headerReady": msg({ id: "ui.runtime.headerReady", message: "Ready" }),
  "ui.runtime.headerDownloading": msg({ id: "ui.runtime.headerDownloading", message: "Downloading" }),
  "ui.runtime.headerUpdate": msg({ id: "ui.runtime.headerUpdate", message: "Update" }),
  "ui.runtime.headerDisabled": msg({ id: "ui.runtime.headerDisabled", message: "Disabled" }),
  "ui.runtime.headerUnsupported": msg({ id: "ui.runtime.headerUnsupported", message: "Unsupported" }),
  "ui.runtime.activeDesc": msg({
    id: "ui.runtime.activeDesc",
    message: "The offline copy is ready. While you're online, ROM Weaver may still use the network.",
  }),
  "ui.runtime.disabled": msg({ id: "ui.runtime.disabled", message: "Offline support off" }),
  "ui.runtime.disabledDesc": msg({
    id: "ui.runtime.disabledDesc",
    message:
      "The offline copy is off, so ROM Weaver needs the network on each visit. Patching still runs on this device.",
  }),
  "ui.runtime.installing": msg({ id: "ui.runtime.installing", message: "Saving an offline copy" }),
  "ui.runtime.installingDesc": msg({
    id: "ui.runtime.installingDesc",
    message: "ROM Weaver is being saved in this browser. You can keep using it.",
  }),
  "ui.runtime.installingPercentDesc": msg({
    id: "ui.runtime.installingPercentDesc",
    message: "{percent}% done. You can keep using ROM Weaver.",
  }),
  "ui.runtime.legend": msg({ id: "ui.runtime.legend", message: "What the offline icon can show" }),
  "ui.runtime.downloadDetails": msg({ id: "ui.runtime.downloadDetails", message: "Download details" }),
  "ui.runtime.installingProgress": msg({
    id: "ui.runtime.installingProgress",
    message: "Saving an offline copy: {percent}%",
  }),
  "ui.runtime.installingApp": msg({ id: "ui.runtime.installingApp", message: "Saving the app" }),
  "ui.runtime.installingAppProgress": msg({
    id: "ui.runtime.installingAppProgress",
    message: "Saving the app: {percent}%",
  }),
  "ui.runtime.detailFiles": msg({
    id: "ui.runtime.detailFiles",
    message: "{cached} of {total} files",
  }),
  "ui.runtime.offlineSizes": msg({
    id: "ui.runtime.offlineSizes",
    message: "{compressed} transferred, {uncompressed} stored",
  }),
  "ui.runtime.downloadOffline": msg({ id: "ui.runtime.downloadOffline", message: "Download offline copy" }),
  "ui.runtime.downloadOfflineHint": msg({
    id: "ui.runtime.downloadOfflineHint",
    message: "Downloads remaining files, even with data saver on.",
  }),
  "ui.runtime.downloadRequested": msg({ id: "ui.runtime.downloadRequested", message: "Download requested" }),
  "ui.runtime.downloadUnavailable": msg({
    id: "ui.runtime.downloadUnavailable",
    message: "Offline downloads are unavailable. Reload and try again.",
  }),
  "ui.runtime.removeOffline": msg({ id: "ui.runtime.removeOffline", message: "Remove offline copy" }),
  "ui.runtime.removingOffline": msg({ id: "ui.runtime.removingOffline", message: "Removing offline copy…" }),
  "ui.runtime.offlineDisabled": msg({ id: "ui.runtime.offlineDisabled", message: "Offline copy disabled" }),
  "ui.runtime.offlineDisabledDetail": msg({
    id: "ui.runtime.offlineDisabledDetail",
    message: "Automatic offline downloads are off.",
  }),
  "ui.runtime.removeOfflineHint": msg({
    id: "ui.runtime.removeOfflineHint",
    message: "Removes downloaded app files. Your files, saves, and settings stay on this device.",
  }),
  "ui.runtime.removeUnavailable": msg({
    id: "ui.runtime.removeUnavailable",
    message: "Could not remove the offline copy. Try again.",
  }),
  "ui.runtime.transferred": msg({ id: "ui.runtime.transferred", message: "Transferred {size}" }),
  "ui.runtime.transferredAtLeast": msg({ id: "ui.runtime.transferredAtLeast", message: "Transferred at least {size}" }),
  "ui.runtime.detailEmulatorFile": msg({
    id: "ui.runtime.detailEmulatorFile",
    message: "EmulatorJS: {name}",
  }),
  "ui.runtime.detailIdentifyGroup": msg({
    id: "ui.runtime.detailIdentifyGroup",
    message: "ROM database: {name}",
  }),
  "ui.runtime.ready": msg({ id: "ui.runtime.ready", message: "Offline ready" }),
  "ui.runtime.readyDesc": msg({
    id: "ui.runtime.readyDesc",
    message: "ROM Weaver is cached in this browser for offline use. When you are online, it can fetch newer content.",
  }),
  "ui.runtime.update": msg({ id: "ui.runtime.update", message: "Update available" }),
  "ui.runtime.updateDesc": msg({
    id: "ui.runtime.updateDesc",
    message: "A new version downloaded in the background. Reload to switch.",
  }),
  "ui.status.branch": msg({ id: "ui.status.branch", message: "Branch" }),
  "ui.status.channel": msg({ id: "ui.status.channel", message: "Channel" }),
  "ui.status.commit": msg({ id: "ui.status.commit", message: "Commit" }),
  "ui.status.environment": msg({ id: "ui.status.environment", message: "Environment" }),
  "ui.status.envPwa": msg({ id: "ui.status.envPwa", message: "Installed app (PWA)" }),
  "ui.status.envWeb": msg({ id: "ui.status.envWeb", message: "Browser tab" }),
  "ui.status.about": msg({ id: "ui.status.about", message: "About ROM Weaver, its license, and privacy" }),
  "ui.status.build": msg({ id: "ui.status.build", message: "This build" }),
  "ui.settings.identifyPacks": msg({ id: "ui.settings.identifyPacks", message: "Optional ROM databases" }),
  "ui.settings.identifyPacksNote": msg({
    id: "ui.settings.identifyPacksNote",
    message:
      "Keep these offline. Databases that are off still download when a ROM needs them. Turning one off removes its cached copy.",
  }),
  "ui.settings.identifyPacksFailed": msg({
    id: "ui.settings.identifyPacksFailed",
    message: "Could not change {label}.",
  }),
  "ui.status.cachedFiles": msg({ id: "ui.status.cachedFiles", message: "Cached offline files" }),
  "ui.status.cachedFilesEmpty": msg({ id: "ui.status.cachedFilesEmpty", message: "No offline files are cached." }),
  "ui.status.cachedFilesLoading": msg({ id: "ui.status.cachedFilesLoading", message: "Loading cached files…" }),
  "ui.status.cachedFilesPath": msg({ id: "ui.status.cachedFilesPath", message: "File" }),
  "ui.status.cachedFilesStored": msg({ id: "ui.status.cachedFilesStored", message: "Stored" }),
  "ui.status.cachedFilesTransferred": msg({ id: "ui.status.cachedFilesTransferred", message: "Transferred" }),
  "ui.status.cachedFilesSortBy": msg({ id: "ui.status.cachedFilesSortBy", message: "Sort by {column}" }),
  "ui.status.offline": msg({ id: "ui.status.offline", message: "Offline" }),
  "ui.status.offlineLegend": msg({ id: "ui.status.offlineLegend", message: "What the offline states mean" }),
  "ui.status.pullRequest": msg({ id: "ui.status.pullRequest", message: "Pull request" }),
  "ui.status.version": msg({ id: "ui.status.version", message: "Version" }),
  "ui.theme.toLight": msg({ id: "ui.theme.toLight", message: "Switch to light theme" }),
  "ui.theme.auto": msg({ id: "ui.theme.auto", message: "Auto" }),
  "ui.theme.autoBadge": msg({ id: "ui.theme.autoBadge", message: "A" }),
  "ui.theme.dark": msg({ id: "ui.theme.dark", message: "Dark" }),
  "ui.theme.light": msg({ id: "ui.theme.light", message: "Light" }),
  "ui.theme.matchSystem": msg({ id: "ui.theme.matchSystem", message: "Match system" }),
  "ui.tools.accent": msg({ id: "ui.tools.accent", message: "Accent" }),
  "ui.tools.alpha": msg({ id: "ui.tools.alpha", message: "Alpha" }),
  "ui.tools.beta": msg({ id: "ui.tools.beta", message: "Beta" }),
  "ui.tools.app": msg({ id: "ui.tools.app", message: "App" }),
  "ui.tools.appearance": msg({ id: "ui.tools.appearance", message: "Appearance" }),
  "ui.tools.github": msg({ id: "ui.tools.github", message: "View source on GitHub" }),
  "ui.tools.githubShort": msg({ id: "ui.tools.githubShort", message: "GitHub" }),
  "ui.tools.language": msg({ id: "ui.tools.language", message: "Language" }),
  "ui.tools.log": msg({ id: "ui.tools.log", message: "Log" }),
  "ui.tools.menu": msg({ id: "ui.tools.menu", message: "Menu" }),
  "ui.tools.more": msg({ id: "ui.tools.more", message: "More" }),
  "ui.tools.project": msg({ id: "ui.tools.project", message: "Project" }),
  "ui.tools.theme": msg({ id: "ui.tools.theme", message: "Theme" }),
  "ui.tools.tools": msg({ id: "ui.tools.tools", message: "Menu" }),
  "ui.update.newSinceLastVisit": msg({
    id: "ui.update.newSinceLastVisit",
    message: "{name}, updated since your last visit",
  }),
  "ui.update.ready": msg({ id: "ui.update.ready", message: "Update ready" }),
  "ui.update.readyVersion": msg({ id: "ui.update.readyVersion", message: "v{version} is ready" }),
  "ui.update.reload": msg({ id: "ui.update.reload", message: "Reload" }),
  "ui.update.reloadNow": msg({ id: "ui.update.reloadNow", message: "Reload now" }),
  "ui.update.seeWhatsNew": msg({ id: "ui.update.seeWhatsNew", message: "See what’s new" }),
  "ui.update.whatsNew": msg({ id: "ui.update.whatsNew", message: "What’s new" }),
  "ui.urlSession.corsHint": msg({
    id: "ui.urlSession.corsHint",
    message: "The file host must allow cross-origin downloads (CORS).",
  }),
  "ui.urlSession.error": msg({ id: "ui.urlSession.error", message: "Couldn't download the files from this link" }),
  "ui.urlSession.loading": msg({ id: "ui.urlSession.loading", message: "Loading shared session…" }),
  "ui.urlSession.romKept": msg({ id: "ui.urlSession.romKept", message: "The ROM you added was kept." }),
  "ui.urlSession.romKeptDetail": msg({
    id: "ui.urlSession.romKeptDetail",
    message: "The ROM from this link was not used.",
  }),
  "ui.pausedGame.title": msg({ id: "ui.pausedGame.title", message: "{fileName} is paused in the Emulator." }),
  "ui.pausedGame.detail": msg({
    id: "ui.pausedGame.detail",
    message:
      "Starting another action, or adding more than 1 GiB of files, closes it to free memory. Progress since its last in-game save is lost.",
  }),
  "ui.pausedGame.open": msg({ id: "ui.pausedGame.open", message: "Back to the Emulator" }),
  "ui.settings.section.webapp": msg({ id: "ui.settings.section.webapp", message: "Webapp" }),
  "ui.settings.section.behavior": msg({ id: "ui.settings.section.behavior", message: "Behavior" }),
  "ui.settings.section.compression": msg({ id: "ui.settings.section.compression", message: "Compression" }),
  "ui.settings.section.codecs": msg({ id: "ui.settings.section.codecs", message: "Codecs" }),
  "ui.settings.defaultOption": msg({ id: "ui.settings.defaultOption", message: "{label} (Default)" }),
  "ui.settings.option.byteUnits.decimal": msg({
    id: "ui.settings.option.byteUnits.decimal",
    message: "Decimal (KB, MB, GB)",
  }),
  "ui.settings.option.byteUnits.binary": msg({
    id: "ui.settings.option.byteUnits.binary",
    message: "Binary (KiB, MiB, GiB)",
  }),
  "ui.settings.option.weavePackage.patches": msg({
    id: "ui.settings.option.weavePackage.patches",
    message: "Weave + patches",
  }),
  "ui.settings.option.weavePackage.rom": msg({
    id: "ui.settings.option.weavePackage.rom",
    message: "Weave + ROM + patches",
  }),
  "ui.settings.option.defaultCompression.sevenZipSpecial": msg({
    id: "ui.settings.option.defaultCompression.sevenZipSpecial",
    message: "ROM-specific format, else .7z",
  }),
  "ui.settings.option.defaultCompression.zipSpecial": msg({
    id: "ui.settings.option.defaultCompression.zipSpecial",
    message: "ROM-specific, else raw or .zip",
  }),
  "ui.settings.option.defaultCompression.specialOnly": msg({
    id: "ui.settings.option.defaultCompression.specialOnly",
    message: "ROM-specific format only",
  }),
  "ui.settings.option.defaultCompression.sevenZipOnly": msg({
    id: "ui.settings.option.defaultCompression.sevenZipOnly",
    message: ".7z only",
  }),
  "ui.settings.option.defaultCompression.zipOnly": msg({
    id: "ui.settings.option.defaultCompression.zipOnly",
    message: ".zip only",
  }),
  "ui.settings.option.defaultCompression.none": msg({
    id: "ui.settings.option.defaultCompression.none",
    message: "None",
  }),
  "ui.settings.option.logLevel.error": msg({ id: "ui.settings.option.logLevel.error", message: "Errors" }),
  "ui.settings.option.logLevel.warn": msg({ id: "ui.settings.option.logLevel.warn", message: "Warnings" }),
  "ui.settings.option.postApply.autoShow": msg({
    id: "ui.settings.option.postApply.autoShow",
    message: "Automatically",
  }),
  "ui.settings.option.postApply.show": msg({
    id: "ui.settings.option.postApply.show",
    message: "With a button",
  }),
  "ui.settings.option.postApply.hide": msg({ id: "ui.settings.option.postApply.hide", message: "Never" }),
  "ui.settings.suggestion.byteUnits": msg({
    id: "ui.settings.suggestion.byteUnits",
    message: "Choose decimal or binary units for file sizes.",
  }),
  "ui.settings.suggestion.weavePackage": msg({
    id: "ui.settings.suggestion.weavePackage",
    message: "Choose whether to include the ROM in a shared weave. The Compression type controls its archive format.",
  }),
  "ui.settings.suggestion.emulatorSaveStorage": msg({
    id: "ui.settings.suggestion.emulatorSaveStorage",
    message:
      "Warning: If you turn this off, new save states and in-game saves are not stored. Existing saves remain until you delete them in Storage.",
  }),
  "ui.settings.suggestion.postApplyDownload": msg({
    id: "ui.settings.suggestion.postApplyDownload",
    message: "Choose whether Download runs automatically and whether its button stays visible.",
  }),
  "ui.settings.suggestion.postApplyTest": msg({
    id: "ui.settings.suggestion.postApplyTest",
    message: "Choose whether the Emulator opens automatically and whether its button stays visible.",
  }),
  "ui.settings.suggestion.codecValuesLevels": msg({
    id: "ui.settings.suggestion.codecValuesLevels",
    message: "Valid values: {values}. Optional levels: {levels}",
  }),
  "ui.settings.suggestion.compressionProfile": msg({
    id: "ui.settings.suggestion.compressionProfile",
    message: "Default: Max. zstd levels: {zstd}. Other codec levels: {other}.",
  }),
  "ui.settings.suggestion.defaultCompression": msg({
    id: "ui.settings.suggestion.defaultCompression",
    message:
      'Default: ROM-specific compression such as Z3DS, CHD, RVZ, etc. when available. Otherwise Apply and Create download the bare ROM or patch (choose .zip or .7z in their Options), while Compress, Trim and PPF undo use ZIP. Pick ".zip only" or ".7z only" to archive every download.',
  }),
  "ui.settings.suggestion.detailedView": msg({
    id: "ui.settings.suggestion.detailedView",
    message:
      "Adds Files, Identify, and disc-sheet drawers to every file card, plus timings. Same as the Simple/Detailed switch.",
  }),
  "ui.settings.suggestion.identifiedOutputName": msg({
    id: "ui.settings.suggestion.identifiedOutputName",
    message: "When off, output names derive from the input file name instead.",
  }),
  "ui.settings.section.fileNames": msg({ id: "ui.settings.section.fileNames", message: "File names" }),
  "ui.settings.suggestion.keepFileNames": msg({
    id: "ui.settings.suggestion.keepFileNames",
    message:
      "When on, names keep characters such as : and ?. Windows and SD cards can refuse those files, and your browser may still change a name when it saves a download.",
  }),
  "ui.settings.suggestion.fileNameReplaceChar": msg({
    id: "ui.settings.suggestion.fileNameReplaceChar",
    message:
      "One character to write for each one that Windows or SD cards refuse, such as _ for : or ?. Leave it empty to write a dash for : and a space for the others.",
  }),
  "ui.settings.suggestion.logLevel": msg({
    id: "ui.settings.suggestion.logLevel",
    message: "Default: Trace in development; Info otherwise. Debug and Trace include detailed workflow progress.",
  }),
  "ui.settings.suggestion.rvzBlockSize": msg({
    id: "ui.settings.suggestion.rvzBlockSize",
    message: "Default: {value}",
  }),
  "ui.settings.suggestion.codecLevel": msg({
    id: "ui.settings.suggestion.codecLevel",
    message: "Default: {codec}. Optional level: {codec}[:{range}].",
  }),
  "ui.settings.suggestion.threadsThreaded": msg({
    id: "ui.settings.suggestion.threadsThreaded",
    message: "Valid values: auto, 0-64. Use 0 to disable threaded bundles.",
  }),
  "ui.settings.suggestion.threadsSingle": msg({
    id: "ui.settings.suggestion.threadsSingle",
    message: "Valid values: auto or 1.",
  }),
  "ui.settings.suggestion.zipCodec": msg({
    id: "ui.settings.suggestion.zipCodec",
    message: "Default: {codec}. Valid values: {values}. Optional levels: {levels}. Store does not use a level.",
  }),
  "ui.notFound.heading": msg({ id: "ui.notFound.heading", message: "404: Page not found" }),
  "ui.notFound.label": msg({ id: "ui.notFound.label", message: "That page is not here." }),
  "ui.notFound.copy": msg({
    id: "ui.notFound.copy",
    message: "Check the address, or choose where you want to go next.",
  }),
  "ui.notFound.browseDocs": msg({ id: "ui.notFound.browseDocs", message: "Browse docs" }),
  "ui.loadFailed.title": msg({ id: "ui.loadFailed.title", message: "This page didn’t load" }),
  "ui.loadFailed.copy": msg({
    id: "ui.loadFailed.copy",
    message: "ROM Weaver may have been updated since you opened this tab. Reload to get the latest version.",
  }),
  "ui.loadFailed.dialogTitle": msg({ id: "ui.loadFailed.dialogTitle", message: "This didn’t open" }),
  "ui.loadFailed.guide": msg({ id: "ui.loadFailed.guide", message: "This guide didn’t load." }),
  "ui.loadFailed.settings": msg({ id: "ui.loadFailed.settings", message: "Settings didn’t load." }),
  "ui.loadFailed.retryCopy": msg({
    id: "ui.loadFailed.retryCopy",
    message:
      "Check your connection and try again. If that doesn’t help, reload the page. Reloading removes the files you added.",
  }),
  "ui.cheats.badge.rom": msg({ id: "ui.cheats.badge.rom", message: "ROM cheat" }),
  "ui.cheats.short.unsupported": msg({ id: "ui.cheats.short.unsupported", message: "N/A" }),
  "ui.cheats.delivery.rom": msg({ id: "ui.cheats.delivery.rom", message: "Written into the ROM" }),
  "ui.cheats.delivery.unsupported": msg({
    id: "ui.cheats.delivery.unsupported",
    message: "Can't be written into the ROM",
  }),
  "ui.cheats.unsupportedSystem": msg({
    id: "ui.cheats.unsupportedSystem",
    message: "Cheats are not supported for {platform} yet.",
  }),
  "ui.cheats.unsupportedSystemUnknown": msg({
    id: "ui.cheats.unsupportedSystemUnknown",
    message: "Cheats are not supported for this ROM's system yet.",
  }),
  "ui.cheats.positionReorder": msg({
    id: "ui.cheats.positionReorder",
    message: "Cheat {position}. Drag or use arrow keys to reorder.",
  }),
  "ui.cheats.position": msg({ id: "ui.cheats.position", message: "Cheat {position}" }),
  "ui.cheats.reorder": msg({ id: "ui.cheats.reorder", message: "Reorder cheat" }),
  "ui.cheats.positionTitle": msg({ id: "ui.cheats.positionTitle", message: "Cheat position" }),
  "ui.cheats.creatingPatch": msg({ id: "ui.cheats.creatingPatch", message: "Creating patch…" }),
  "ui.cheats.saveAsPatch": msg({ id: "ui.cheats.saveAsPatch", message: "Save as patch" }),
  "ui.cheats.removeFromStack": msg({ id: "ui.cheats.removeFromStack", message: "Remove {name} from the cheat list" }),
  "ui.cheats.details": msg({ id: "ui.cheats.details", message: "Cheat details" }),
  "ui.cheats.code": msg({ id: "ui.cheats.code", message: "Code" }),
  "ui.cheats.sourceManual": msg({ id: "ui.cheats.sourceManual", message: "Manual entry" }),
  "ui.cheats.sourceLibretro": msg({ id: "ui.cheats.sourceLibretro", message: "Libretro database" }),
  "ui.cheats.manualDescription": msg({ id: "ui.cheats.manualDescription", message: "Manual cheat" }),
  "ui.cheats.classifyFailed": msg({ id: "ui.cheats.classifyFailed", message: "The code could not be classified." }),
  "ui.cheats.addManually": msg({ id: "ui.cheats.addManually", message: "Add code manually" }),
  "ui.cheats.cheatCode": msg({ id: "ui.cheats.cheatCode", message: "Cheat code" }),
  "ui.cheats.codeType": msg({ id: "ui.cheats.codeType", message: "Code type" }),
  "ui.cheats.detectAuto": msg({ id: "ui.cheats.detectAuto", message: "Detect automatically" }),
  "ui.cheats.checkingCode": msg({ id: "ui.cheats.checkingCode", message: "Checking code…" }),
  "ui.cheats.checkCode": msg({ id: "ui.cheats.checkCode", message: "Check code" }),
  "ui.cheats.detected": msg({ id: "ui.cheats.detected", message: "Detected {system}, {type}" }),
  "ui.cheats.addThis": msg({ id: "ui.cheats.addThis", message: "Add this cheat" }),
  "ui.cheats.write": msg({ id: "ui.cheats.write", message: "Write" }),
  "ui.cheats.support": msg({ id: "ui.cheats.support", message: "Support" }),
  "ui.cheats.importWarnings": msg({ id: "ui.cheats.importWarnings", message: "Import warnings" }),
  "ui.cheats.compareFound": msg({ id: "ui.cheats.compareFound", message: "compare {value} found" }),
  "ui.cheats.search": msg({ id: "ui.cheats.search", message: "Search cheats" }),
  "ui.cheats.searchPlaceholder": msg({ id: "ui.cheats.searchPlaceholder", message: "Search by name or code…" }),
  "ui.cheats.codeDetails": msg({ id: "ui.cheats.codeDetails", message: "Code details" }),
  "ui.cheats.addNamed": msg({ id: "ui.cheats.addNamed", message: "Add {name}" }),
  "ui.cheats.noMatch": msg({ id: "ui.cheats.noMatch", message: "No cheats match this search." }),
  "ui.cheats.noneAvailable": msg({ id: "ui.cheats.noneAvailable", message: "No cheats available." }),
  "ui.cheats.addManuallyBelow": msg({ id: "ui.cheats.addManuallyBelow", message: "Add a code manually below." }),
  "ui.cheats.visibleOfTotal": msg({
    id: "ui.cheats.visibleOfTotal",
    message: "{visible} of {count, plural, one {# cheat} other {# cheats}}",
  }),
  "ui.cheats.inStack": msg({ id: "ui.cheats.inStack", message: "{count} in the list" }),
  "ui.cheats.previous": msg({ id: "ui.cheats.previous", message: "Previous" }),
  "ui.cheats.next": msg({ id: "ui.cheats.next", message: "Next" }),
  "ui.cheats.unavailable": msg({ id: "ui.cheats.unavailable", message: "The cheat database is unavailable. {error}" }),
  "ui.cheats.unavailableOffline": msg({
    id: "ui.cheats.unavailableOffline",
    message: "The cheat database is unavailable. Offline access starts after this system loads once. {error}",
  }),
  "ui.cheats.loading": msg({ id: "ui.cheats.loading", message: "Loading this system's cheat database…" }),
  "ui.cheats.classifying": msg({
    id: "ui.cheats.classifying",
    message: "Checking which cheats can be written into the ROM…",
  }),
  "ui.cheats.patchFailed": msg({ id: "ui.cheats.patchFailed", message: "Couldn't create the cheat patch." }),
  "ui.cheats.chooseCodes": msg({
    id: "ui.cheats.chooseCodes",
    message: "Choose codes to write into the ROM at their place in the list.",
  }),
  "ui.cheats.outputSummary": msg({
    id: "ui.cheats.outputSummary",
    message:
      "Patched ROM: includes patches and {count, plural, one {# cheat written into the ROM} other {# cheats written into the ROM}}.",
  }),
  "ui.cheats.choose.system": msg({ id: "ui.cheats.choose.system", message: "Choose a system above." }),
  "ui.cheats.choose.game": msg({ id: "ui.cheats.choose.game", message: "Choose a game above." }),
  "ui.cheats.addTitleGame": msg({ id: "ui.cheats.addTitleGame", message: "Add cheats for {title}" }),
  "ui.cheats.patchCreated": msg({
    id: "ui.cheats.patchCreated",
    message: "Created {fileName} from {count, plural, one {# ROM cheat} other {# ROM cheats}}.",
  }),
  "ui.cheats.browseGames": msg({ id: "ui.cheats.browseGames", message: "Browse games for {platform}" }),
  "ui.cheats.useAutomatic": msg({ id: "ui.cheats.useAutomatic", message: "Use automatic match" }),
  "ui.cheats.unverified": msg({
    id: "ui.cheats.unverified",
    message: "This ROM revision is unverified. These cheats may target different addresses.",
  }),
  "ui.cheats.searchDatabases": msg({ id: "ui.cheats.searchDatabases", message: "Search cheat databases" }),
  "ui.cheats.searchDatabasesPlaceholder": msg({
    id: "ui.cheats.searchDatabasesPlaceholder",
    message: "Search cheat databases by system…",
  }),
  "ui.cheats.gameCount": msg({ id: "ui.cheats.gameCount", message: "{count, plural, one {# game} other {# games}}" }),
  "ui.cheats.cheatCount": msg({
    id: "ui.cheats.cheatCount",
    message: "{count, plural, one {# cheat} other {# cheats}}",
  }),
  "ui.cheats.noDatabaseMatch": msg({
    id: "ui.cheats.noDatabaseMatch",
    message: "No cheat database matches this search.",
  }),
  "ui.cheats.warn.noGameRecord": msg({
    id: "ui.cheats.warn.noGameRecord",
    message:
      "The cheat database has no game record for {title}. Search for another release or browse this system's cheat records below.",
  }),
  "ui.cheats.warn.noMatch": msg({
    id: "ui.cheats.warn.noMatch",
    message:
      "No game in the {platform} cheat database matches this ROM. Identify the game above. A game you choose by hand may not match this ROM's revision.",
  }),
  "ui.cheats.warn.noBakeable": msg({
    id: "ui.cheats.warn.noBakeable",
    message:
      "The cheat database has no cheats that can be written into the ROM for {title}. If this ROM was matched wrongly, identify a different game above.",
  }),
  "ui.cheats.warn.noCheats": msg({
    id: "ui.cheats.warn.noCheats",
    message:
      "The cheat database has no cheats for {title}. If this ROM was matched wrongly, identify a different game above.",
  }),
  "ui.cheats.selectedGame": msg({ id: "ui.cheats.selectedGame", message: "Selected game: {title}." }),
  "ui.cheats.warn.noDatabase": msg({
    id: "ui.cheats.warn.noDatabase",
    message:
      "No cheat database covers {platform}. If this ROM was identified wrongly, identify its game or choose a system below.",
  }),
  "ui.cheats.warn.unidentifiedSystem": msg({
    id: "ui.cheats.warn.unidentifiedSystem",
    message: "The system of this ROM was not identified. Identify its game or choose a system below.",
  }),
  "ui.cheats.choseByHand": msg({ id: "ui.cheats.choseByHand", message: "You chose {platform} by hand." }),
  "ui.cheats.changeGameTitle": msg({ id: "ui.cheats.changeGameTitle", message: "Remove the added cheats?" }),
  "ui.cheats.changeGameBody": msg({
    id: "ui.cheats.changeGameBody",
    message: "Choosing another game removes the cheats that you added from this one. Codes that you typed stay.",
  }),
  "ui.cheats.changeGameConfirm": msg({ id: "ui.cheats.changeGameConfirm", message: "Change game" }),
  "ui.cheats.changeSystem": msg({ id: "ui.cheats.changeSystem", message: "Change system" }),
  "ui.cheats.needRom": msg({
    id: "ui.cheats.needRom",
    message: "Select an original ROM whose system supports cheat codes.",
  }),
  "ui.cheats.kindConflict": msg({
    id: "ui.cheats.kindConflict",
    message: "Create a separate patch for codes with a different code type.",
  }),
  "ui.cheats.checking": msg({ id: "ui.cheats.checking", message: "Checking…" }),
  "ui.cheats.removeCode": msg({ id: "ui.cheats.removeCode", message: "Remove code {code}" }),
  "ui.cheats.pickHint": msg({
    id: "ui.cheats.pickHint",
    message: "Choose codes for this game, or type your own below.",
  }),
  "ui.cheats.typeCodes": msg({ id: "ui.cheats.typeCodes", message: "Type codes" }),
  "ui.cheats.codesPlaceholder": msg({ id: "ui.cheats.codesPlaceholder", message: "One per line or joined with +" }),
  "ui.cheats.mixedSystems": msg({ id: "ui.cheats.mixedSystems", message: "Mixed systems" }),
  "ui.cheats.mixedKinds": msg({ id: "ui.cheats.mixedKinds", message: "Mixed code types" }),
  "ui.cheats.writeCount": msg({
    id: "ui.cheats.writeCount",
    message: "{count, plural, one {# write} other {# writes}}",
  }),
  "ui.cheats.validation.empty": msg({
    id: "ui.cheats.validation.empty",
    message: "Add at least one cheat code to create a patch.",
  }),
  "ui.cheats.validation.checking": msg({ id: "ui.cheats.validation.checking", message: "Checking the cheat codes…" }),
  "ui.cheats.validation.unchecked": msg({
    id: "ui.cheats.validation.unchecked",
    message: "{code} has not been checked yet.",
  }),
  "ui.saves.emulator.none": msg({ id: "ui.saves.emulator.none", message: "none" }),
  "ui.saves.emulator.title": msg({ id: "ui.saves.emulator.title", message: "Emulator saves" }),
  "ui.saves.emulator.description": msg({
    id: "ui.saves.emulator.description",
    message: "Each backup can hold both a save state and an in-game save. Matching to the same ROM is automatic.",
  }),
  "ui.saves.emulator.refresh": msg({ id: "ui.saves.emulator.refresh", message: "Refresh emulator saves" }),
  "ui.saves.emulator.importSave": msg({ id: "ui.saves.emulator.importSave", message: "Import save" }),
  "ui.saves.emulator.importFile": msg({ id: "ui.saves.emulator.importFile", message: "Import {name}" }),
  "ui.saves.emulator.importHint": msg({
    id: "ui.saves.emulator.importHint",
    message: "Choose the file type. Raw saves also need the ROM SHA-1.",
  }),
  "ui.saves.emulator.importReplaces": msg({
    id: "ui.saves.emulator.importReplaces",
    message: "Importing replaces the stored save for {label}, last changed {date}. Export it first to keep it.",
  }),
  "ui.saves.emulator.importReplacesMany": msg({
    id: "ui.saves.emulator.importReplacesMany",
    message: "Importing replaces the stored saves for {count} games. Export all saves first to keep them.",
  }),
  "ui.saves.emulator.imported": msg({
    id: "ui.saves.emulator.imported",
    message: "{count, plural, one {# save imported.} other {# saves imported.}}",
  }),
  "ui.saves.emulator.importFailed": msg({
    id: "ui.saves.emulator.importFailed",
    message: "{count, plural, one {# file} other {# files}} could not be imported: {names}",
  }),
  "ui.saves.emulator.importAddsToCard": msg({
    id: "ui.saves.emulator.importAddsToCard",
    message:
      "Importing adds this save to {label}, last changed {date}, and replaces the same game's save there. Export the card first to keep it.",
  }),
  "ui.saves.emulator.fileType": msg({ id: "ui.saves.emulator.fileType", message: "File type" }),
  "ui.saves.emulator.kindCombined": msg({ id: "ui.saves.emulator.kindCombined", message: "ROM Weaver exported save" }),
  "ui.saves.emulator.kindState": msg({ id: "ui.saves.emulator.kindState", message: "Save state" }),
  "ui.saves.emulator.kindPs2Card": msg({ id: "ui.saves.emulator.kindPs2Card", message: "PS2 memory card" }),
  "ui.saves.emulator.romSha1": msg({ id: "ui.saves.emulator.romSha1", message: "ROM SHA-1" }),
  "ui.saves.emulator.import": msg({ id: "ui.saves.emulator.import", message: "Import" }),
  "ui.saves.emulator.emptyTitle": msg({ id: "ui.saves.emulator.emptyTitle", message: "No emulator saves yet" }),
  "ui.saves.emulator.emptyBody": msg({
    id: "ui.saves.emulator.emptyBody",
    message: "Play a ROM in the Emulator, or import a ROM Weaver save.",
  }),
  "ui.saves.emulator.fingerprint": msg({
    id: "ui.saves.emulator.fingerprint",
    message: "ROM SHA-1 {sha1}",
  }),
  "ui.saves.emulator.sizes": msg({ id: "ui.saves.emulator.sizes", message: "Save state {state}, in-game save {sram}" }),
  "ui.saves.emulator.export": msg({ id: "ui.saves.emulator.export", message: "Export" }),
  "ui.saves.emulator.delete": msg({ id: "ui.saves.emulator.delete", message: "Delete" }),
  "ui.saves.emulator.deleteConfirm": msg({ id: "ui.saves.emulator.deleteConfirm", message: "Delete this save?" }),
  "ui.saves.emulator.deleteBody": msg({
    id: "ui.saves.emulator.deleteBody",
    message:
      "The in-game save and all save states of {label} are deleted from this device. This cannot be undone. Export the save first to keep it.",
  }),
  "ui.saves.emulator.deleteRecent": msg({
    id: "ui.saves.emulator.deleteRecent",
    message: "Its earlier in-game saves are deleted too. An export does not hold them.",
  }),
  "ui.saves.emulator.deleteStopBody": msg({
    id: "ui.saves.emulator.deleteStopBody",
    message: "The place where you stopped {label} is deleted from this device. This cannot be undone.",
  }),
  "ui.saves.emulator.deleteSlotConfirm": msg({
    id: "ui.saves.emulator.deleteSlotConfirm",
    message: "Delete this save state?",
  }),
  "ui.saves.emulator.deleteSlotBody": msg({
    id: "ui.saves.emulator.deleteSlotBody",
    message: "The save state in slot {slot} of {label} is deleted from this device. This cannot be undone.",
  }),
  "ui.saves.generator.gameLabel": msg({ id: "ui.saves.generator.gameLabel", message: "Game for the new save" }),
  "ui.saves.generator.none": msg({ id: "ui.saves.generator.none", message: "No games can generate a fresh save yet." }),
  "ui.saves.generator.loading": msg({ id: "ui.saves.generator.loading", message: "Loading games…" }),
  "ui.saves.browse.tabs": msg({ id: "ui.saves.browse.tabs", message: "Save source" }),
  "ui.saves.browse.drop": msg({ id: "ui.saves.browse.drop", message: "Drop a save" }),
  "ui.saves.browse.find": msg({ id: "ui.saves.browse.find", message: "Find & browse" }),
  "ui.saves.browse.search": msg({ id: "ui.saves.browse.search", message: "Search games" }),
  "ui.saves.browse.system": msg({ id: "ui.saves.browse.system", message: "System" }),
  "ui.saves.browse.allSystems": msg({ id: "ui.saves.browse.allSystems", message: "All systems" }),
  "ui.saves.browse.back": msg({ id: "ui.saves.browse.back", message: "Back to results" }),
  "ui.saves.convert.drop": msg({ id: "ui.saves.convert.drop", message: "Drop a save to convert it" }),
  "ui.saves.convert.tap": msg({ id: "ui.saves.convert.tap", message: "Tap to add a save to convert" }),
  "ui.saves.convert.info": msg({
    id: "ui.saves.convert.info",
    message:
      "Converting never changes the files you add. Add several files only for Nintendo 64 saves. Emulator save states can't be converted.",
  }),
  "ui.saves.convert.target": msg({ id: "ui.saves.convert.target", message: "Convert to" }),
  "ui.saves.convert.layout": msg({ id: "ui.saves.convert.layout", message: "Save format" }),
  "ui.saves.convert.layout.raw": msg({ id: "ui.saves.convert.layout.raw", message: "Raw save" }),
  "ui.saves.convert.layout.dsv": msg({ id: "ui.saves.convert.layout.dsv", message: "DeSmuME (.dsv)" }),
  "ui.saves.convert.layout.sps": msg({ id: "ui.saves.convert.layout.sps", message: "GameShark SP save (.sps)" }),
  "ui.saves.convert.layout.gsv": msg({ id: "ui.saves.convert.layout.gsv", message: "GameShark SP snapshot (.gsv)" }),
  "ui.saves.convert.layout.gme": msg({ id: "ui.saves.convert.layout.gme", message: "DexDrive memory card (.gme)" }),
  "ui.saves.convert.layout.vgs": msg({
    id: "ui.saves.convert.layout.vgs",
    message: "Virtual Game Station card (.mem)",
  }),
  "ui.saves.convert.layout.vmp": msg({ id: "ui.saves.convert.layout.vmp", message: "PSP or PS Vita card (.vmp)" }),
  "ui.saves.convert.layout.n64Srm": msg({
    id: "ui.saves.convert.layout.n64Srm",
    message: "Mupen64Plus combined save (.srm)",
  }),
  "ui.saves.convert.layout.n64Files": msg({
    id: "ui.saves.convert.layout.n64Files",
    message: "Separate Nintendo 64 files",
  }),
  "ui.saves.convert.layout.retroarch": msg({
    id: "ui.saves.convert.layout.retroarch",
    message: "RetroArch save, by system",
  }),
  "ui.saves.convert.layout.mcs": msg({ id: "ui.saves.convert.layout.mcs", message: "PlayStation single saves (.mcs)" }),
  "ui.saves.convert.layout.psv": msg({ id: "ui.saves.convert.layout.psv", message: "PS3 PlayStation saves (.psv)" }),
  "ui.saves.convert.layout.ps2": msg({
    id: "ui.saves.convert.layout.ps2",
    message: "PlayStation 2 memory card (.ps2)",
  }),
  "ui.saves.convert.layout.psu": msg({
    id: "ui.saves.convert.layout.psu",
    message: "PlayStation 2 single saves (.psu)",
  }),
  "ui.saves.convert.layout.gci": msg({ id: "ui.saves.convert.layout.gci", message: "GameCube saves (.gci)" }),
  "ui.saves.convert.layout.saturn32k": msg({
    id: "ui.saves.convert.layout.saturn32k",
    message: "Saturn backup RAM, 32 KiB",
  }),
  "ui.saves.convert.layout.saturn64k": msg({
    id: "ui.saves.convert.layout.saturn64k",
    message: "Saturn backup RAM, 64 KiB dump",
  }),
  "ui.saves.convert.system": msg({ id: "ui.saves.convert.system", message: "System" }),
  "ui.saves.convert.chooseSystem": msg({ id: "ui.saves.convert.chooseSystem", message: "Choose a system" }),
  "ui.saves.convert.system.nes": msg({ id: "ui.saves.convert.system.nes", message: "NES" }),
  "ui.saves.convert.system.snes": msg({ id: "ui.saves.convert.system.snes", message: "Super Nintendo" }),
  "ui.saves.convert.system.gb": msg({ id: "ui.saves.convert.system.gb", message: "Game Boy and Game Boy Color" }),
  "ui.saves.convert.system.gba": msg({ id: "ui.saves.convert.system.gba", message: "Game Boy Advance" }),
  "ui.saves.convert.system.nds": msg({ id: "ui.saves.convert.system.nds", message: "Nintendo DS" }),
  "ui.saves.convert.system.n64": msg({ id: "ui.saves.convert.system.n64", message: "Nintendo 64" }),
  "ui.saves.convert.system.gamecube": msg({ id: "ui.saves.convert.system.gamecube", message: "GameCube" }),
  "ui.saves.convert.system.psx": msg({ id: "ui.saves.convert.system.psx", message: "PlayStation" }),
  "ui.saves.convert.system.ps2": msg({ id: "ui.saves.convert.system.ps2", message: "PlayStation 2" }),
  "ui.saves.convert.system.sms": msg({ id: "ui.saves.convert.system.sms", message: "Master System and Game Gear" }),
  "ui.saves.convert.system.genesis": msg({
    id: "ui.saves.convert.system.genesis",
    message: "Genesis, Mega Drive, and 32X",
  }),
  "ui.saves.convert.system.saturn": msg({ id: "ui.saves.convert.system.saturn", message: "Sega Saturn" }),
  "ui.saves.convert.system.pce": msg({
    id: "ui.saves.convert.system.pce",
    message: "PC Engine and TurboGrafx-16",
  }),
  "ui.saves.convert.system.vb": msg({ id: "ui.saves.convert.system.vb", message: "Virtual Boy" }),
  "ui.saves.convert.system.ngp": msg({
    id: "ui.saves.convert.system.ngp",
    message: "Neo Geo Pocket and Color",
  }),
  "ui.saves.convert.system.ws": msg({
    id: "ui.saves.convert.system.ws",
    message: "WonderSwan and WonderSwan Color",
  }),
  "ui.saves.convert.genesisRom": msg({
    id: "ui.saves.convert.genesisRom",
    message: "Genesis, Mega Drive, or 32X ROM (optional)",
  }),
  "ui.saves.convert.size": msg({ id: "ui.saves.convert.size", message: "Save size" }),
  "ui.saves.convert.keepSize": msg({ id: "ui.saves.convert.keepSize", message: "Keep the current size" }),
  "ui.saves.convert.truncate": msg({ id: "ui.saves.convert.truncate", message: "Cut data that doesn't fit" }),
  "ui.saves.convert.rom": msg({ id: "ui.saves.convert.rom", message: "Game Boy Advance ROM" }),
  "ui.saves.convert.template": msg({ id: "ui.saves.convert.template", message: "Existing save in this format" }),
  "ui.saves.convert.templateOptional": msg({
    id: "ui.saves.convert.templateOptional",
    message: "Existing save in this format (optional)",
  }),
  "ui.saves.convert.chooseFile": msg({ id: "ui.saves.convert.chooseFile", message: "Choose file" }),
  "ui.saves.convert.swapWords": msg({
    id: "ui.saves.convert.swapWords",
    message: "Swap byte order between flashcart and emulator",
  }),
  "ui.saves.convert.splitPaks": msg({ id: "ui.saves.convert.splitPaks", message: "Write one file per Controller Pak" }),
  "ui.saves.editor.selectAll": msg({ id: "ui.saves.editor.selectAll", message: "Select all" }),
  "ui.saves.editor.clearAll": msg({ id: "ui.saves.editor.clearAll", message: "Clear" }),
  "ui.saves.browse.retry": msg({ id: "ui.saves.browse.retry", message: "Retry loading games" }),
  "ui.saves.browse.profile": msg({ id: "ui.saves.browse.profile", message: "Region and card block" }),
  "ui.saves.browse.open": msg({ id: "ui.saves.browse.open", message: "Open" }),
  "ui.saves.browse.noMatch": msg({ id: "ui.saves.browse.noMatch", message: "No games match." }),
  "ui.saves.browse.dropFor": msg({ id: "ui.saves.browse.dropFor", message: "Drop your save for {game}." }),
  "ui.saves.editor.supported.raw": msg({ id: "ui.saves.editor.supported.raw", message: "Raw game saves" }),
  "ui.saves.editor.supported.gamesharkSp": msg({
    id: "ui.saves.editor.supported.gamesharkSp",
    message: "GameShark SP wrappers",
  }),
  "ui.saves.editor.supported.wrappers": msg({
    id: "ui.saves.editor.supported.wrappers",
    message: "Emulator and memory card wrappers",
  }),
  "ui.saves.editor.step.fields": msg({ id: "ui.saves.editor.step.fields", message: "Fields" }),
  "ui.saves.editor.integrity.invalid": msg({
    id: "ui.saves.editor.integrity.invalid",
    message: "Save data is damaged",
  }),
  "ui.saves.editor.integrity.partial": msg({
    id: "ui.saves.editor.integrity.partial",
    message: "Partially recoverable",
  }),
  "ui.saves.editor.integrity.valid": msg({ id: "ui.saves.editor.integrity.valid", message: "Save data checks out" }),
  "ui.saves.editor.integrity.warnings": msg({
    id: "ui.saves.editor.integrity.warnings",
    message: "Valid with warnings",
  }),
  "ui.saves.editor.group.equipment": msg({ id: "ui.saves.editor.group.equipment", message: "Equipment" }),
  "ui.saves.editor.group.hearts": msg({ id: "ui.saves.editor.group.hearts", message: "Health" }),
  "ui.saves.editor.group.inventory": msg({ id: "ui.saves.editor.group.inventory", message: "Inventory" }),
  "ui.saves.editor.group.player": msg({ id: "ui.saves.editor.group.player", message: "Player" }),
  "ui.saves.editor.group.progress": msg({ id: "ui.saves.editor.group.progress", message: "Progress" }),
  "ui.saves.editor.group.resources": msg({ id: "ui.saves.editor.group.resources", message: "Resources" }),
  "ui.saves.editor.group.trainer": msg({ id: "ui.saves.editor.group.trainer", message: "Trainer" }),
  "ui.saves.editor.file": msg({ id: "ui.saves.editor.file", message: "File {n}" }),
  "ui.saves.editor.slot": msg({ id: "ui.saves.editor.slot", message: "Slot {n}" }),
  "ui.saves.editor.countMixed": msg({
    id: "ui.saves.editor.countMixed",
    message: "{editable} editable, {readOnly} read-only",
  }),
  "ui.saves.editor.countEditable": msg({ id: "ui.saves.editor.countEditable", message: "{editable} editable" }),
  "ui.saves.editor.lower": msg({ id: "ui.saves.editor.lower", message: "Lower {label} by {step}" }),
  "ui.saves.editor.raise": msg({ id: "ui.saves.editor.raise", message: "Raise {label} by {step}" }),
  "ui.saves.editor.slider": msg({ id: "ui.saves.editor.slider", message: "{label} slider" }),
  "ui.saves.editor.noDocument": msg({
    id: "ui.saves.editor.noDocument",
    message: "ROM Weaver couldn't read this save.",
  }),
  "ui.saves.editor.invalidInteger": msg({
    id: "ui.saves.editor.invalidInteger",
    message: "Enter a valid integer in the allowed range.",
  }),
  "ui.saves.editor.tooLong": msg({ id: "ui.saves.editor.tooLong", message: "This value is too long." }),
  "ui.saves.editor.chooseListed": msg({
    id: "ui.saves.editor.chooseListed",
    message: "Choose one of the listed values.",
  }),
  "ui.saves.editor.outputGone": msg({
    id: "ui.saves.editor.outputGone",
    message: "The edited save output is no longer available.",
  }),
  "ui.saves.editor.testNone": msg({
    id: "ui.saves.editor.testNone",
    message: "No ROM is loaded in the Emulator. You choose one next.",
  }),
  "ui.saves.editor.testReady": msg({
    id: "ui.saves.editor.testReady",
    message: "Tests with {file}. Make sure it is the game that made this save.",
  }),
  "ui.saves.editor.testMismatch": msg({
    id: "ui.saves.editor.testMismatch",
    message: "{file} does not match this save. You choose another ROM next.",
  }),
  "ui.saves.editor.readOnly": msg({ id: "ui.saves.editor.readOnly", message: "read-only" }),
  "ui.saves.editor.resetField": msg({ id: "ui.saves.editor.resetField", message: "Reset {label}" }),
  "ui.saves.editor.was": msg({ id: "ui.saves.editor.was", message: "Was {value}" }),
  "ui.saves.editor.wasWritten": msg({ id: "ui.saves.editor.wasWritten", message: "Downloaded. Was {value}" }),
  "ui.saves.editor.emulatorSram": msg({ id: "ui.saves.editor.emulatorSram", message: "emulator in-game save" }),
  "ui.saves.editor.emulatorSave": msg({ id: "ui.saves.editor.emulatorSave", message: "Emulator save" }),
  "ui.saves.editor.removeSave": msg({ id: "ui.saves.editor.removeSave", message: "Remove save" }),
  "ui.saves.editor.slotIndex": msg({ id: "ui.saves.editor.slotIndex", message: "slot {slot}, index {index}" }),
  "ui.saves.editor.checkedCopies": msg({
    id: "ui.saves.editor.checkedCopies",
    message: "{count, plural, one {# checked copy} other {# checked copies}}",
  }),
  "ui.saves.editor.chooseFormat": msg({ id: "ui.saves.editor.chooseFormat", message: "Choose the game format" }),
  "ui.saves.editor.chooseFormatHint": msg({
    id: "ui.saves.editor.chooseFormatHint",
    message:
      "{count, plural, one {# game shares} other {# games share}} this save layout, so the file alone cannot tell which one wrote it.",
  }),
  "ui.saves.editor.chooseSlotHint": msg({
    id: "ui.saves.editor.chooseSlotHint",
    message: "This memory card holds {count} saves of this game. Choose one.",
  }),
  "ui.saves.editor.chooseCardHint": msg({
    id: "ui.saves.editor.chooseCardHint",
    message: "This memory card holds {count} saves. Choose one.",
  }),
  "ui.saves.editor.unidentified": msg({
    id: "ui.saves.editor.unidentified",
    message: "The game could not be identified.",
  }),
  "ui.saves.editor.rawSaveSize": msg({ id: "ui.saves.editor.rawSaveSize", message: "Raw save size" }),
  "ui.saves.editor.saveSize": msg({ id: "ui.saves.editor.saveSize", message: "Save size" }),
  "ui.saves.editor.container": msg({ id: "ui.saves.editor.container", message: "Container: {name}" }),
  "ui.saves.editor.potentialFormat": msg({
    id: "ui.saves.editor.potentialFormat",
    message: "Potential format: {name}",
  }),
  "ui.saves.editor.chooseProfileToOpen": msg({
    id: "ui.saves.editor.chooseProfileToOpen",
    message: "Choose a game profile to open the save.",
  }),
  "ui.saves.editor.gameProfile": msg({ id: "ui.saves.editor.gameProfile", message: "Game profile" }),
  "ui.saves.editor.chooseProfile": msg({ id: "ui.saves.editor.chooseProfile", message: "Choose a profile" }),
  "ui.saves.editor.openProfile": msg({ id: "ui.saves.editor.openProfile", message: "Open profile" }),
  "ui.saves.editor.noProfiles": msg({
    id: "ui.saves.editor.noProfiles",
    message: "No supported profiles match this save size.",
  }),
  "ui.saves.editor.chooseGameProfile": msg({ id: "ui.saves.editor.chooseGameProfile", message: "Choose game profile" }),
  "ui.saves.editor.noEmulatorSaves": msg({
    id: "ui.saves.editor.noEmulatorSaves",
    message: "No emulator saves yet. Save a game in the Emulator to open its in-game save here.",
  }),
  "ui.saves.editor.replaceSave": msg({ id: "ui.saves.editor.replaceSave", message: "Replace the save" }),
  "ui.saves.editor.heroLabel": msg({ id: "ui.saves.editor.heroLabel", message: "Drop a game save to edit it" }),
  "ui.saves.editor.heroLabelCoarse": msg({ id: "ui.saves.editor.heroLabelCoarse", message: "Tap to add a game save" }),
  "ui.saves.editor.info": msg({
    id: "ui.saves.editor.info",
    message:
      "Editing never changes the file you add. Use a raw game save, not an emulator save state. A new Pokémon save needs a save made by the game as its template.",
  }),
  "ui.saves.editor.saveFile": msg({ id: "ui.saves.editor.saveFile", message: "Save file" }),
  "ui.saves.editor.pending": msg({ id: "ui.saves.editor.pending", message: "{count} pending" }),
  "ui.saves.editor.slotEdited": msg({ id: "ui.saves.editor.slotEdited", message: "Edited" }),
  "ui.saves.editor.saveFiles": msg({ id: "ui.saves.editor.saveFiles", message: "Save files" }),
  "ui.saves.editor.findProperty": msg({ id: "ui.saves.editor.findProperty", message: "Find a property" }),
  "ui.saves.editor.noMatch": msg({ id: "ui.saves.editor.noMatch", message: "No properties match this search." }),
  "ui.saves.editor.reading": msg({ id: "ui.saves.editor.reading", message: "Reading the save…" }),
  "ui.saves.editor.chooseSupported": msg({
    id: "ui.saves.editor.chooseSupported",
    message: "Choose a supported save to inspect its fields.",
  }),
  "ui.saves.editor.freshReady": msg({
    id: "ui.saves.editor.freshReady",
    message: "The fresh save is ready. Edit its properties or download it.",
  }),
  "ui.saves.editor.noChanges": msg({
    id: "ui.saves.editor.noChanges",
    message: "No changes yet. Edit a field above to build the edited copy.",
  }),
  "ui.saves.editor.previewChanges": msg({
    id: "ui.saves.editor.previewChanges",
    message: "{count, plural, one {# field change} other {# field changes}}, integrity {integrity}",
  }),
  "ui.saves.editor.integrityValid": msg({ id: "ui.saves.editor.integrityValid", message: "valid" }),
  "ui.saves.editor.integrityInvalid": msg({ id: "ui.saves.editor.integrityInvalid", message: "invalid" }),
  "ui.saves.editor.invalidIntegerRange": msg({
    id: "ui.saves.editor.invalidIntegerRange",
    message: "Enter a whole number from {min} to {max}.",
  }),
  "ui.saves.editor.saveStateUnsupported": msg({
    id: "ui.saves.editor.saveStateUnsupported",
    message: "Emulator save states aren't supported. Export the game's battery save (SRAM) from your emulator instead.",
  }),
  "ui.saves.editor.writeEdited": msg({ id: "ui.saves.editor.writeEdited", message: "Write edited copy" }),
  "ui.saves.editor.downloadEdited": msg({ id: "ui.saves.editor.downloadEdited", message: "Download edited copy" }),
  "ui.saves.editor.testInRom": msg({ id: "ui.saves.editor.testInRom", message: "Play with this save" }),
  "ui.saves.editor.chooseRomTest": msg({ id: "ui.saves.editor.chooseRomTest", message: "Choose ROM and test" }),
  "ui.saves.editor.resetAll": msg({ id: "ui.saves.editor.resetAll", message: "Reset all" }),
  "ui.saves.editor.discardTitle": msg({ id: "ui.saves.editor.discardTitle", message: "Discard your edits?" }),
  "ui.saves.editor.discardBody": msg({
    id: "ui.saves.editor.discardBody",
    message: "If you continue, the edits that you made to this save are removed from this page.",
  }),
  "ui.saves.editor.undoReset": msg({ id: "ui.saves.editor.undoReset", message: "Undo reset" }),
  "ui.saves.editor.preview": msg({ id: "ui.saves.editor.preview", message: "Preview changes" }),
  "ui.saves.editor.replaceSram": msg({
    id: "ui.saves.editor.replaceSram",
    message: "Replace the selected in-game save",
  }),
  "ui.saves.editor.replaceWarning": msg({
    id: "ui.saves.editor.replaceWarning",
    message: "This replaces the stored in-game save.",
  }),
  "ui.saves.editor.confirm": msg({ id: "ui.saves.editor.confirm", message: "Confirm" }),
  "ui.saves.editor.undoReplacement": msg({ id: "ui.saves.editor.undoReplacement", message: "Undo replacement" }),
  "ui.apply.weaveTrackChecksSkipped": msg({
    id: "ui.apply.weaveTrackChecksSkipped",
    message:
      "Some weave track checks were skipped because the title database was not available. The weave's own checks still apply.",
  }),
  "ui.hero.patchGbaGuide": msg({ id: "ui.hero.patchGbaGuide", message: "Patch Game Boy Advance ROMs" }),
  "ui.hero.patchSnesGuide": msg({ id: "ui.hero.patchSnesGuide", message: "Patch SNES ROMs" }),
  "ui.hero.patchDsGuide": msg({ id: "ui.hero.patchDsGuide", message: "Patch Nintendo DS ROMs" }),
  "ui.hero.patchPs1Guide": msg({ id: "ui.hero.patchPs1Guide", message: "Patch PlayStation 1 games" }),
  "ui.hero.savePokemonGuide": msg({ id: "ui.hero.savePokemonGuide", message: "Edit Pokémon saves" }),
  "ui.hero.saveZeldaGuide": msg({ id: "ui.hero.saveZeldaGuide", message: "Edit Zelda saves" }),
  "ui.hero.saveGbaGuide": msg({ id: "ui.hero.saveGbaGuide", message: "Edit GBA saves" }),
  "ui.hero.saveMarioGuide": msg({ id: "ui.hero.saveMarioGuide", message: "Edit Mario saves" }),
  "ui.hero.savePs1Guide": msg({ id: "ui.hero.savePs1Guide", message: "Edit PS1 memory card saves" }),
  "ui.hero.saveGamecubeGuide": msg({ id: "ui.hero.saveGamecubeGuide", message: "Edit GameCube saves" }),
  "ui.hero.saveDsGuide": msg({ id: "ui.hero.saveDsGuide", message: "Edit Nintendo DS saves" }),
  "ui.hero.saveN64Guide": msg({ id: "ui.hero.saveN64Guide", message: "Edit Nintendo 64 saves" }),
  "ui.hero.savePs2Guide": msg({ id: "ui.hero.savePs2Guide", message: "Edit PS2 memory card saves" }),
  "ui.hero.saveSnesGuide": msg({ id: "ui.hero.saveSnesGuide", message: "Edit Super Nintendo saves" }),
  "ui.hero.saveSupportGuide": msg({ id: "ui.hero.saveSupportGuide", message: "Save Editor support" }),
  "ui.hero.convertGameSavesGuide": msg({ id: "ui.hero.convertGameSavesGuide", message: "Convert game saves" }),
  "ui.hero.convertWbfsGuide": msg({ id: "ui.hero.convertWbfsGuide", message: "WBFS, GCZ, or WIA to ISO" }),
  "ui.hero.convertEcmGuide": msg({ id: "ui.hero.convertEcmGuide", message: "Decode ECM to BIN" }),
  "ui.hero.convertCsoGuide": msg({ id: "ui.hero.convertCsoGuide", message: "Decompress CSO to ISO" }),
  "ui.hero.extractPbpGuide": msg({ id: "ui.hero.extractPbpGuide", message: "Extract PlayStation PBP" }),
  "ui.hero.mergeBinCueGuide": msg({ id: "ui.hero.mergeBinCueGuide", message: "Merge or split BIN/CUE" }),
  "ui.hero.editHeadersGuide": msg({ id: "ui.hero.editHeadersGuide", message: "Edit ROM headers" }),
  "ui.hero.convertPatchFormatGuide": msg({ id: "ui.hero.convertPatchFormatGuide", message: "Convert patch formats" }),
  "ui.hero.patchFormatsGuide": msg({ id: "ui.hero.patchFormatsGuide", message: "Patch formats" }),
  "ui.hero.raHashGuide": msg({ id: "ui.hero.raHashGuide", message: "Calculate a RetroAchievements hash" }),
  "ui.hero.compressionFormatsGuide": msg({ id: "ui.hero.compressionFormatsGuide", message: "Compression formats" }),
  "ui.hero.emulatorSupportGuide": msg({
    id: "ui.hero.emulatorSupportGuide",
    message: "Supported emulated systems",
  }),
  "ui.hero.playPs2Guide": msg({ id: "ui.hero.playPs2Guide", message: "Play PS2 games" }),
  "ui.hero.playGcWiiGuide": msg({ id: "ui.hero.playGcWiiGuide", message: "Play GameCube and Wii games" }),
  "ui.hero.play3dsGuide": msg({ id: "ui.hero.play3dsGuide", message: "Play Nintendo 3DS ROMs" }),
  "ui.hero.emulatorSavesGuide": msg({
    id: "ui.hero.emulatorSavesGuide",
    message: "Save and back up emulator progress",
  }),
  "ui.hero.playFolderServerGuide": msg({
    id: "ui.hero.playFolderServerGuide",
    message: "Play from a folder or server",
  }),
  "ui.hero.testPatchedGuide": msg({ id: "ui.hero.testPatchedGuide", message: "Test a patched ROM" }),
  "ui.home.guideComparisons": msg({ id: "ui.home.guideComparisons", message: "Compare with other tools" }),
  "ui.home.guidePlayRoms": msg({ id: "ui.home.guidePlayRoms", message: "Play and test ROMs" }),
  "ui.home.guidesEmulating": msg({ id: "ui.home.guidesEmulating", message: "Emulator guides" }),
  "ui.home.guidesSaves": msg({ id: "ui.home.guidesSaves", message: "Save editing guides" }),
  "ui.about.convertChainQuestion": msg({
    id: "ui.about.convertChainQuestion",
    message: "Can Convert turn a CHD directly into an RVZ?",
  }),
  "ui.about.convertChainAnswer": msg({
    id: "ui.about.convertChainAnswer",
    message: "No. Convert does not chain steps. Extract the CHD to ISO first, then convert the ISO to RVZ.",
  }),
  "ui.about.convertSavesQuestion": msg({
    id: "ui.about.convertSavesQuestion",
    message: "Can I convert game saves on the same page?",
  }),
  "ui.about.convertSavesAnswer": msg({
    id: "ui.about.convertSavesAnswer",
    message: "Yes. Select Saves above the drop zone to change a save's format or size.",
  }),
  "ui.about.compressFormatsQuestion": msg({
    id: "ui.about.compressFormatsQuestion",
    message: "What formats can Compress write?",
  }),
  "ui.about.compressFormatsAnswer": msg({
    id: "ui.about.compressFormatsAnswer",
    message:
      "Compress writes ZIP, 7z, CHD, CSO, ZSO, PBP, RVZ, and Z3DS, depending on the added files. A supported input is not necessarily a supported output.",
  }),
  "ui.about.compressUnpackQuestion": msg({
    id: "ui.about.compressUnpackQuestion",
    message: "Can Compress turn a CHD or RVZ back into an ISO?",
  }),
  "ui.about.compressUnpackAnswer": msg({
    id: "ui.about.compressUnpackAnswer",
    message: "No. Use Extract or Convert to unpack CHD, RVZ, or Z3DS files back to raw files.",
  }),
  "ui.about.extractArchivesQuestion": msg({
    id: "ui.about.extractArchivesQuestion",
    message: "What can Extract open?",
  }),
  "ui.about.extractArchivesAnswer": msg({
    id: "ui.about.extractArchivesAnswer",
    message:
      "Extract opens ZIP, 7z, RAR, and other supported archives. It also opens CHD and RVZ discs and Z3DS, ZCCI, ZCXI, ZCIA, and Z3DSX files.",
  }),
  "ui.about.extractDiscQuestion": msg({ id: "ui.about.extractDiscQuestion", message: "What does a CHD extract to?" }),
  "ui.about.extractDiscAnswer": msg({
    id: "ui.about.extractDiscAnswer",
    message:
      "A DVD CHD extracts to ISO, and a CD or GD-ROM CHD to BIN/CUE. Turn on Split BIN by track to get GDI track files for a GD-ROM.",
  }),
  "ui.about.saveEditorGamesQuestion": msg({
    id: "ui.about.saveEditorGamesQuestion",
    message: "Which games can the Save Editor edit?",
  }),
  "ui.about.saveEditorGamesAnswer": msg({
    id: "ui.about.saveEditorGamesAnswer",
    message:
      "It edits supported Pokémon, Zelda, Super Mario, and other game saves. The Save Editor support page lists every game and editable field.",
  }),
  "ui.about.saveEditorStatesQuestion": msg({
    id: "ui.about.saveEditorStatesQuestion",
    message: "Can the Save Editor edit emulator save states?",
  }),
  "ui.about.saveEditorStatesAnswer": msg({
    id: "ui.about.saveEditorStatesAnswer",
    message: "No. Add a raw save or a supported memory card or container file. Emulator save states are not supported.",
  }),
  "ui.about.testSystemsQuestion": msg({
    id: "ui.about.testSystemsQuestion",
    message: "Which systems can I play in the browser?",
  }),
  "ui.about.testSystemsAnswer": msg({
    id: "ui.about.testSystemsAnswer",
    message:
      "The Emulator supports NES, SNES, Game Boy, GBA, and N64. It also supports DS, 3DS, GameCube, and Wii. PlayStation, PlayStation 2, PSP, and Saturn work too, along with several retro systems.",
  }),
  "ui.about.testChecksumQuestion": msg({
    id: "ui.about.testChecksumQuestion",
    message: "Does playing a game prove it is the ROM a patch needs?",
  }),
  "ui.about.testChecksumAnswer": msg({
    id: "ui.about.testChecksumAnswer",
    message: "No. A game that starts is not proof of the exact ROM. Use Checksum or Identify to check that.",
  }),
  "ui.about.identifyLookupQuestion": msg({
    id: "ui.about.identifyLookupQuestion",
    message: "Can Identify tell me which game a file is?",
  }),
  "ui.about.identifyLookupAnswer": msg({
    id: "ui.about.identifyLookupAnswer",
    message:
      "Yes. Add a ROM or archive to match against the local ROM database. Or paste a checksum to search by hash.",
  }),
  "ui.about.identifyEditQuestion": msg({
    id: "ui.about.identifyEditQuestion",
    message: "Does Identify change my ROM or save?",
  }),
  "ui.about.identifyEditAnswer": msg({
    id: "ui.about.identifyEditAnswer",
    message:
      "No. Identify reads the file and shows matches, known cheats, and header controls. It does not change your file.",
  }),
  "ui.about.checksumAlgorithmsQuestion": msg({
    id: "ui.about.checksumAlgorithmsQuestion",
    message: "Which checksums can I calculate?",
  }),
  "ui.about.checksumAlgorithmsAnswer": msg({
    id: "ui.about.checksumAlgorithmsAnswer",
    message:
      "CRC32, MD5, SHA-1, SHA-256, and other algorithms are available. The RetroAchievements (RA) hash works on supported consoles.",
  }),
  "ui.about.checksumArchiveQuestion": msg({
    id: "ui.about.checksumArchiveQuestion",
    message: "Can I checksum a file inside an archive or disc image?",
  }),
  "ui.about.checksumArchiveAnswer": msg({
    id: "ui.about.checksumArchiveAnswer",
    message:
      "Yes. Keep Auto extract checked to hash files inside a ZIP, 7z, or CHD. It also hashes RVZ and other supported containers.",
  }),
  "ui.about.createCheatsQuestion": msg({
    id: "ui.about.createCheatsQuestion",
    message: "Can Create make a patch from cheat codes?",
  }),
  "ui.about.createCheatsAnswer": msg({
    id: "ui.about.createCheatsAnswer",
    message:
      "Yes. Choose Patches & cheats to combine supported cheats and patches. The result is one patch for the original ROM.",
  }),
  "ui.about.trimSystemsQuestion": msg({
    id: "ui.about.trimSystemsQuestion",
    message: "Which systems can Trim shrink?",
  }),
  "ui.about.trimSystemsAnswer": msg({
    id: "ui.about.trimSystemsAnswer",
    message:
      "Trim removes unused padding from Nintendo DS, Game Boy Advance, and Nintendo 3DS ROMs. It also trims Xbox XISO images and pads trimmed ROMs back to full size.",
  }),
  "ui.about.trimRestoreQuestion": msg({
    id: "ui.about.trimRestoreQuestion",
    message: "Can I restore a trimmed ROM exactly?",
  }),
  "ui.about.trimRestoreAnswer": msg({
    id: "ui.about.trimRestoreAnswer",
    message:
      "Browser Trim writes a revert marker for NDS, GBA, and 3DS ROMs. Restore padding rebuilds them exactly. An Xbox XISO cannot be restored.",
  }),
  "ui.about.convertSaveFormatsQuestion": msg({
    id: "ui.about.convertSaveFormatsQuestion",
    message: "Which save formats can I convert?",
  }),
  "ui.about.convertSaveFormatsAnswer": msg({
    id: "ui.about.convertSaveFormatsAnswer",
    message:
      "You can change a save's format or size for any supported game. Formats include DeSmuME DSV, GameShark SP, PlayStation memory cards, and Nintendo 64 saves.",
  }),
  "ui.about.convertSaveEditQuestion": msg({
    id: "ui.about.convertSaveEditQuestion",
    message: "Can Convert change what is inside a save?",
  }),
  "ui.about.convertSaveEditAnswer": msg({
    id: "ui.about.convertSaveEditAnswer",
    message: "No. Convert only changes the file format or size. Use the Save Editor to change a save's contents.",
  }),
  "ui.about.applyCheatsEngineQuestion": msg({
    id: "ui.about.applyCheatsEngineQuestion",
    message: "Do baked cheats need a cheat engine?",
  }),
  "ui.about.applyCheatsEngineAnswer": msg({
    id: "ui.about.applyCheatsEngineAnswer",
    message: "No. The output ROM contains the changes. It works in an emulator without a cheat engine.",
  }),
  "ui.about.applyCheatsManualQuestion": msg({
    id: "ui.about.applyCheatsManualQuestion",
    message: "Can I enter my own cheat codes?",
  }),
  "ui.about.applyCheatsManualAnswer": msg({
    id: "ui.about.applyCheatsManualAnswer",
    message:
      "Yes. Add codes manually and choose the system and code type. Codes that need live game memory cannot be baked into a ROM.",
  }),
  "ui.about.createCheatsCombineQuestion": msg({
    id: "ui.about.createCheatsCombineQuestion",
    message: "Can I combine patches with cheat codes?",
  }),
  "ui.about.createCheatsCombineAnswer": msg({
    id: "ui.about.createCheatsCombineAnswer",
    message:
      "Yes. Add the original ROM, choose cheat codes, and add other patches to the same patch. Apply the finished patch to the clean ROM.",
  }),
  "ui.about.createCheatsShareQuestion": msg({
    id: "ui.about.createCheatsShareQuestion",
    message: "How is this different from Apply cheat codes?",
  }),
  "ui.about.createCheatsShareAnswer": msg({
    id: "ui.about.createCheatsShareAnswer",
    message:
      "Create makes a patch file you can share. Apply writes supported cheat codes straight into your own copy of the ROM.",
  }),
  "ui.about.weaveRomQuestion": msg({ id: "ui.about.weaveRomQuestion", message: "Does a weave include the game ROM?" }),
  "ui.about.weaveRomAnswer": msg({
    id: "ui.about.weaveRomAnswer",
    message:
      "Only if you include it. Leave the ROM out for a patch-only release. Include it when you may redistribute it, such as your own homebrew.",
  }),
  "ui.about.weaveChecksQuestion": msg({ id: "ui.about.weaveChecksQuestion", message: "What can a weave verify?" }),
  "ui.about.weaveChecksAnswer": msg({
    id: "ui.about.weaveChecksAnswer",
    message:
      "Each patch can carry a name, description, version, and author. It can also carry checks with known CRC32, MD5, SHA-1, or size values.",
  }),
  "ui.about.ppfUndoDataQuestion": msg({
    id: "ui.about.ppfUndoDataQuestion",
    message: "Which patches can PPF Undo undo?",
  }),
  "ui.about.ppfUndoDataAnswer": msg({
    id: "ui.about.ppfUndoDataAnswer",
    message: "It needs the patched ROM and the exact PPF3 patch that changed it. That patch must contain undo data.",
  }),
  "ui.about.ppfUndoVerifyQuestion": msg({
    id: "ui.about.ppfUndoVerifyQuestion",
    message: "How do I check the restored copy?",
  }),
  "ui.about.ppfUndoVerifyAnswer": msg({
    id: "ui.about.ppfUndoVerifyAnswer",
    message:
      "Compare it with a known checksum before you patch it again. PPF Undo cannot undo other patch formats or rebuild bytes the patch did not save.",
  }),
  "ui.player.setting.aspectRatio": msg({ id: "ui.player.setting.aspectRatio", message: "Aspect ratio" }),
  "ui.player.aspect.auto": msg({ id: "ui.player.aspect.auto", message: "Automatic (core default)" }),
  "ui.player.aspect.4x3": msg({ id: "ui.player.aspect.4x3", message: "4:3" }),
  "ui.player.aspect.16x9": msg({ id: "ui.player.aspect.16x9", message: "16:9" }),
  "ui.player.aspect.1x1": msg({ id: "ui.player.aspect.1x1", message: "1:1 (square pixels)" }),
  "ui.player.aspect.stretch": msg({ id: "ui.player.aspect.stretch", message: "Stretch to fill" }),
  "ui.player.scope.label": msg({ id: "ui.player.scope.label", message: "Save changes for" }),
  "ui.player.scope.global": msg({ id: "ui.player.scope.global", message: "All games" }),
  "ui.player.scope.system": msg({ id: "ui.player.scope.system", message: "{system}" }),
  "ui.player.scope.game": msg({ id: "ui.player.scope.game", message: "This game" }),
  "ui.player.scope.hint": msg({
    id: "ui.player.scope.hint",
    message: "Volume saves for all games. Core options and cheats save for this game.",
  }),
  "ui.settings.section.emulator": msg({ id: "ui.settings.section.emulator", message: "Emulator" }),
  "ui.settings.emulator.description": msg({
    id: "ui.settings.emulator.description",
    message: "Preferences apply to the browser Emulator and save immediately.",
  }),
  "ui.settings.emulator.scope": msg({ id: "ui.settings.emulator.scope", message: "Scope" }),
  "ui.settings.emulator.scopeGlobal": msg({ id: "ui.settings.emulator.scopeGlobal", message: "All games" }),
  "ui.settings.emulator.scopeSystem": msg({ id: "ui.settings.emulator.scopeSystem", message: "System" }),
  "ui.settings.emulator.scopeGame": msg({ id: "ui.settings.emulator.scopeGame", message: "Game" }),
  "ui.settings.emulator.selectSystem": msg({ id: "ui.settings.emulator.selectSystem", message: "System" }),
  "ui.settings.emulator.selectGame": msg({ id: "ui.settings.emulator.selectGame", message: "Game" }),
  "ui.settings.emulator.noGames": msg({
    id: "ui.settings.emulator.noGames",
    message: "Play a game and save a per-game setting to manage it here.",
  }),
  "ui.settings.emulator.inherit": msg({ id: "ui.settings.emulator.inherit", message: "Inherited ({value})" }),
  "ui.settings.emulator.groupVideoSpeed": msg({ id: "ui.settings.emulator.groupVideoSpeed", message: "Video & speed" }),
  "ui.settings.emulator.groupAudio": msg({ id: "ui.settings.emulator.groupAudio", message: "Audio" }),
  "ui.settings.emulator.groupControls": msg({
    id: "ui.settings.emulator.groupControls",
    message: "Controls & on-screen pad",
  }),
  "ui.settings.emulator.groupCoreOptions": msg({
    id: "ui.settings.emulator.groupCoreOptions",
    message: "Core options",
  }),
  "ui.settings.emulator.audioGlobalNote": msg({
    id: "ui.settings.emulator.audioGlobalNote",
    message: "Volume and mute apply to all games.",
  }),
  "ui.settings.emulator.noCoreOptions": msg({
    id: "ui.settings.emulator.noCoreOptions",
    message: "Play a game for this system once to discover its core options here.",
  }),
  "ui.settings.emulator.savedCoreOptions": msg({
    id: "ui.settings.emulator.savedCoreOptions",
    message: "Saved core options",
  }),
  "ui.settings.emulator.removeOption": msg({ id: "ui.settings.emulator.removeOption", message: "Clear override" }),
  "ui.settings.emulator.resetScope": msg({ id: "ui.settings.emulator.resetScope", message: "Reset {scope}" }),
  "ui.settings.emulator.resetConfirmTitle": msg({
    id: "ui.settings.emulator.resetConfirmTitle",
    message: "Reset emulator settings?",
  }),
  "ui.settings.emulator.resetConfirmBody": msg({
    id: "ui.settings.emulator.resetConfirmBody",
    message: "This clears your emulator preferences for {scope} and restores defaults.",
  }),
  "ui.settings.emulator.resetConfirm": msg({ id: "ui.settings.emulator.resetConfirm", message: "Reset" }),
  "ui.settings.emulator.cheatsCount": msg({
    id: "ui.settings.emulator.cheatsCount",
    message: "{count, plural, one {# saved cheat} other {# saved cheats}}",
  }),
  "ui.settings.emulator.controlsTitle": msg({
    id: "ui.settings.emulator.controlsTitle",
    message: "Keyboard & gamepad bindings",
  }),
  "ui.settings.emulator.padTitle": msg({ id: "ui.settings.emulator.padTitle", message: "On-screen pad" }),
  "ui.settings.emulator.pressKey": msg({ id: "ui.settings.emulator.pressKey", message: "Press a key..." }),
  "ui.saves.emulator.exportSettings": msg({ id: "ui.saves.emulator.exportSettings", message: "Export settings" }),
  "ui.saves.emulator.kindSettings": msg({ id: "ui.saves.emulator.kindSettings", message: "Emulator settings" }),
  "ui.saves.emulator.importedSettings": msg({
    id: "ui.saves.emulator.importedSettings",
    message: "Emulator settings imported.",
  }),
  "ui.saves.emulator.importedSavesAndSettings": msg({
    id: "ui.saves.emulator.importedSavesAndSettings",
    message:
      "{count, plural, one {# save and emulator settings imported.} other {# saves and emulator settings imported.}}",
  }),
  "ui.saves.emulator.importIncludesSettings": msg({
    id: "ui.saves.emulator.importIncludesSettings",
    message: "Includes emulator settings. Existing per-system and per-game overrides for other games are kept.",
  }),
  "ui.saves.emulator.exportAllWithSettings": msg({
    id: "ui.saves.emulator.exportAllWithSettings",
    message: "Export saves & settings",
  }),
};

export { MESSAGES };
