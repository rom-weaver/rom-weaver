# Calculate a RetroAchievements hash online

Calculate a ROM's RetroAchievements (RA) hash in your browser. Compare it with the value on the RetroAchievements page. No file leaves your device.

The RA hash is a 32-character code, like an MD5 checksum. Unlike a standard MD5, RetroAchievements skips extra cartridge headers or unused disc sectors depending on the console, so its hash usually differs from the file's MD5. Use [Checksum file](https://rom-weaver.com/file-checksum) to calculate **RA** and compare it with the game's RetroAchievements page.

<!-- START doctoc -->
## Table of contents

- [Calculate the RA hash](#calculate-the-ra-hash)
- [Compare with an expected hash](#compare-with-an-expected-hash)
- [If the RA hash is missing](#if-the-ra-hash-is-missing)

<!-- END doctoc -->

## Calculate the RA hash

1. Open [Checksum file](https://rom-weaver.com/file-checksum).
2. Under **Options** (below **Input** on the page), select **RA** in **Checksums to calculate**. Selecting **RA** before adding your file avoids having to run a second calculation afterward.
3. Leave **Auto extract** checked to open archives and disc containers (such as ZIP, 7z, or CHD), or clear it to hash the file as stored.
4. Under **Input**, drop a ROM onto the page or select **Choose files to checksum**. If an archive holds several files, choose the ROM inside it.
5. Wait for **Checksums** to finish. If you turned on **RA** after adding the file, select **Calculate RA**.
6. Read the **RA** row and select it to copy the 32-character value.

Each added file gets its own result card, and a new drop replaces the earlier files. Changing an algorithm does not erase results already calculated. To stop a long calculation, cancel it from the progress bar.

## Compare with an expected hash

1. Copy the RetroAchievements hash from the game's page on [RetroAchievements](https://retroachievements.org).
2. Paste it into **Compare with an expected checksum** on Checksum file.
3. Read the result under the field. A match names the matching algorithm, such as `Match: the RA of this file.` (or MD5 if both hashes happen to be identical).

The field accepts letters and numbers and removes an optional `0x` prefix. Because an RA hash and an MD5 are both 32 characters long, select and calculate **RA** before comparing.

If **RA** is not calculated yet, the value can match an alternate MD5 form instead—such as **Header removed** on an NES ROM (which hashes the game without its 16-byte NES file header). If nothing matches, a notice tells you to calculate **RA** to check whether the pasted value is a RetroAchievements hash.

Compare a RetroAchievements hash with **RA**, and a hash from a ROM catalog (such as No-Intro or Redump) or [Identify a ROM](identify-roms-browser.md) with **MD5**. A different MD5 does not mean your ROM is wrong.

The [ROM checksum search](search-rom-checksums-browser.md) treats every 32-character value as MD5 and will not find a game from its RA hash. For per-platform rules and input limits, see the [checksum support reference](../reference/formats.md#checksum-support).

## If the RA hash is missing

| What you see | What to do |
| --- | --- |
| `ra was not computed: no RetroAchievements platform was detected for this input` | The file is not a detected console ROM or disc image. Make sure you added the game ROM itself, not a patch, save, text file, or an archive with **Auto extract** cleared. |
| `ra was not computed: a streamed disc image cannot be hashed because disc hashing needs a seekable file` | Extract the disc image from a single-file wrapper (such as `.gz`, `.xz`, or `.zst`) or archive first, then add the extracted `.iso` or disc image. |
| `ra was not computed: <platform> has no disc hash rule`, or `ra was not computed: <platform> has no cartridge hash rule and the file was not read as a disc image` | That console has no RetroAchievements hash rule in ROM Weaver (for example, Wii discs). |
| `ra was not computed: the <platform> image did not match its RetroAchievements hash rule` | The file is damaged or not a valid image for that console. Try a clean, unmodified copy of the game. |
| The compare field says **Calculate RA** | Select **RA** and calculate it before comparing a 32-character value. |
| A pasted RA hash matches **MD5** with a **Header removed** variant | For NES and similar consoles, that variant covers the same bytes as the RA hash. Select and calculate **RA** to compare the **RA** row directly. |
| The compare field says **RA could not be calculated for every file** | At least one added file has no RA hash. Remove the other files or check the platform limits above. |

To practice with a sample ROM, follow [Your first patch in the browser](../tutorials/first-patch.md). For other checksum algorithms, see [Checksum a file](checksum-roms-browser.md); for mismatched patch sources, see [Fix a checksum mismatch](fix-checksum-errors.md).
