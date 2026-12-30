# Calculate a RetroAchievements hash online

Calculate a ROM's RetroAchievements (RA) hash in your browser. Compare it with the value on the RetroAchievements page. No file leaves your device.

The RA hash is 32 hexadecimal characters, like MD5. It follows a platform rule, not every stored byte. Use [Checksum file](https://rom-weaver.com/file-checksum) to calculate RA. Compare it with the value on the game's RetroAchievements page.

<!-- START doctoc -->
## Table of contents

- [Calculate the RA hash](#calculate-the-ra-hash)
- [Compare with an expected hash](#compare-with-an-expected-hash)
- [If the RA hash is missing](#if-the-ra-hash-is-missing)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Calculate the RA hash

1. Open [Checksum file](https://rom-weaver.com/file-checksum).
2. Add a ROM file to **Input**. Use **Choose files to checksum** on this page, or drop it here. If an archive holds several files, choose the ROM inside it.
3. Under **Options**, in **Checksums to calculate**, select **RA**. CRC32, MD5, and SHA-1 are selected by default; RA is never a default.
4. Leave **Auto extract** checked to open archives and containers. Clear it to checksum the file as stored.
5. Under **Checksums**, wait for the results. If **RA** is still pending, select **Calculate RA**.
6. Read the **RA** row. Select it to copy the 32-character value.

Each added file gets its own result card. A new drop replaces the earlier files. Changing an algorithm does not remove results already calculated. To stop a long calculation, cancel it from the progress bar; previous results stay available.

## Compare with an expected hash

1. Copy the RetroAchievements hash from the game's page on [RetroAchievements](https://retroachievements.org).
2. Paste it into **Compare with an expected checksum** on Checksum file.
3. Read the result under the field. A match names the matching algorithm, for example `Match: the RA of this file.`. If the RA hash also equals a selected MD5, the verdict names MD5.

The field accepts hexadecimal characters and removes an optional `0x` prefix. A 32-character value could be an MD5 or an RA hash. Select **RA** and calculate it first.

If RA is not selected or computed, the value can match an MD5 variant instead. For example, **Header removed** on an NES ROM can match. The notice under the field also tells you to calculate RA. If the value matches no computed MD5, the field shows an error instead: the file does not match the MD5 you entered, and the value may be a RetroAchievements hash. Calculate **RA** to check it.

Compare a RetroAchievements hash with **RA**. Compare a dump database or [Identify a ROM](identify-roms-browser.md) hash with **MD5**. A different MD5 does not mean the ROM is wrong.

The [ROM checksum search](search-rom-checksums-browser.md) treats every 32-character value as MD5. It does not find a game from its RA hash. For per-platform rules and input limits, see the [checksum support reference](../reference/formats.md#checksum-support).

## If the RA hash is missing

| What you see | What to do |
| --- | --- |
| `ra was not computed: no RetroAchievements platform was detected for this input` | The file is not a detected console ROM or disc image. Check that you added the game ROM itself. Do not add a patch, save, text file, or archive with **Auto extract** cleared. |
| `ra was not computed: a streamed disc image cannot be hashed because disc hashing needs a seekable file` | Extract the disc image from the stream or archive first. Then add the extracted `.iso` or disc image to Checksum file. |
| `ra was not computed: <platform> has no disc hash rule`, or `ra was not computed: <platform> has no cartridge hash rule and the file was not read as a disc image` | That platform has no RetroAchievements rule in rom-weaver. A Wii disc, for example, has no disc hash rule. |
| `ra was not computed: the <platform> image did not match its RetroAchievements hash rule` | The file is not a valid image for its detected platform or is damaged. Get a clean dump. |
| The compare field says **Calculate RA** | Select **RA** and calculate it before comparing a 32-character value. |
| A pasted RA hash matches **MD5** with a **Header removed** variant | For NES and similar rules, that variant holds the same bytes as the RA hash. Select **RA** and calculate it to compare the RA row directly. |
| The compare field says **RA could not be calculated for every file** | At least one added file has no RA hash. Remove the other files or check the file's platform and input limits. |

## Check the result

Save [hello-world.nes](https://rom-weaver.com/hello-world.nes), a small homebrew NES ROM. Add it to Checksum file, select **RA**, and select **Calculate RA**.

The RA hash is `1382ef83648c8d89a6ce7d2260657824`, while the whole-file MD5 is `df0e55e0f744b2d9734ef90e4454aa8f`. The RA hash equals the **Header removed** MD5 variant. Both hash the bytes after the 16-byte NES header.

Paste `1382ef83648c8d89a6ce7d2260657824` into **Compare with an expected checksum**. Do this after RA is computed. The page then reads `Match: the RA of this file.`.

Before RA is computed, a paste can match the **Header removed** MD5 variant. If the value came from a dump database, compare it with **MD5**.

[Checksum a file](checksum-roms-browser.md) covers the other algorithms. [Fix a checksum mismatch](fix-checksum-errors.md) covers mismatched patch sources.
