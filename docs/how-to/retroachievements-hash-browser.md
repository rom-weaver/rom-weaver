# Calculate a RetroAchievements hash online

Calculate a ROM's RetroAchievements (RA) hash in your browser and compare it with the hash shown on RetroAchievements. No file leaves your device.

The RA hash is 32 hexadecimal characters, like MD5, but it follows a platform rule rather than hashing every byte as stored. Use [Checksum file](https://rom-weaver.com/file-checksum) to calculate RA and compare it with the value on the game's RetroAchievements page.

<!-- START doctoc -->
## Table of contents

- [Calculate the RA hash](#calculate-the-ra-hash)
- [Compare with an expected hash](#compare-with-an-expected-hash)
- [Why RA differs from MD5](#why-ra-differs-from-md5)
- [Platform and input limits](#platform-and-input-limits)
- [If the RA hash is missing](#if-the-ra-hash-is-missing)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Calculate the RA hash

1. Open [Checksum file](https://rom-weaver.com/file-checksum).
2. Add a ROM file, choose it with **Choose files to checksum** on this page, or drop it here. If an archive holds several files, choose the ROM inside it.
3. Under **Options**, in **Checksums to calculate**, select **RA**. CRC32, MD5, and SHA-1 are selected by default; RA is never a default.
4. Leave **Auto extract** checked to open archives and containers, or clear it to checksum the original file as stored.
5. Under **Checksums**, wait for the results. If **RA** is still pending, select **Calculate RA**.
6. Read the **RA** row. Select it to copy the 32-character value.

Each added file gets its own result card, and a new drop replaces the earlier files. Changing an algorithm does not remove results already calculated. To stop a long calculation, cancel it from the progress bar; previous results stay available.

## Compare with an expected hash

1. Copy the RetroAchievements hash from the game's page on [RetroAchievements](https://retroachievements.org).
2. Paste it into **Compare with an expected checksum** on Checksum file.
3. Read the result under the field. A match names the matching algorithm, for example `Match: the RA of this file.`; if the RA hash also equals a selected MD5, the verdict names MD5.

The field accepts hexadecimal characters and removes an optional `0x` prefix. A 32-character value could be an MD5 or an RA hash, so select **RA** and calculate it first. If RA is not selected or computed, a 32-character value can instead match an MD5 variant, such as **Header removed** on an NES ROM, or the notice under the field tells you to calculate RA. Neither result calls the value wrong.

Compare a hash from RetroAchievements with **RA**, and a hash from a dump database or [Identify a ROM](identify-roms-browser.md) with **MD5**. The [ROM checksum search](search-rom-checksums-browser.md) treats every 32-character value as MD5, so it does not find a game from its RA hash.

## Why RA differs from MD5

MD5 hashes every byte of the file as stored; with **Auto extract** on, that means the ROM inside an archive or container. The RA hash is also an MD5 digest, but RetroAchievements computes it over platform-specific bytes:

- Some cartridge rules remove a header before hashing. For NES and FDS images that is the 16-byte iNES or FDS header. A 512-byte copier header is removed from SNES and PC Engine images when present, and Lynx and Atari 7800 rules remove their own headers.
- The Nintendo 64 rule converts the image to big-endian `z64` byte order before hashing.
- The Nintendo DS rule hashes selected header, code, and icon ranges instead of the whole file.
- Disc rules hash a boot executable or other data named by the platform rule, such as the boot file on PlayStation discs, rather than every sector of the image.

The RA hash and MD5 therefore usually differ for the same ROM even when both files are identical. A different MD5 does not show that the ROM is wrong. Compare the RA value with RetroAchievements, and compare MD5 with your dump database or patch author's notes.

## Platform and input limits

RA needs a console that rom-weaver detects and RetroAchievements supports. Cartridge rules other than Nintendo DS read only the first 64 MiB of the file, after removing any recognized header, so the hash covers those bytes. Nintendo DS reads its header and selected ranges by offset; file input has no 64 MiB cap. Some platforms have no rule at all: for example, Wii game data is encrypted, so a Wii disc has no RA hash.

Disc hashing needs a seekable file. A disc image inside a single-file stream, such as a `.iso.gz` file, cannot get an RA hash; extract it first, then checksum the `.iso`. A streamed Nintendo DS image over 512 MiB is skipped. With **Auto extract** checked, an archive can ask you to select its file again; clear it to hash the archive itself, which has no RA hash.

The [checksum support reference](../reference/formats.md#checksum-support) lists these limits and the default cartridge header handling.

## If the RA hash is missing

| What you see | What to do |
| --- | --- |
| `ra was not computed: no RetroAchievements platform was detected for this input` | The file is not a detected console ROM or disc image. Check that you added the game ROM itself, not a patch, save, text file, or archive with **Auto extract** cleared. |
| `ra was not computed: a streamed disc image cannot be hashed because disc hashing needs a seekable file` | Extract the disc image from the stream or archive first, then add the extracted `.iso` or disc image to Checksum file. |
| `ra was not computed: <platform> has no disc hash rule`, or `ra was not computed: <platform> has no cartridge hash rule and the file was not read as a disc image` | That platform has no RetroAchievements rule in rom-weaver. A Wii disc, for example, has no disc hash rule. |
| `ra was not computed: the <platform> image did not match its RetroAchievements hash rule` | The file is not a valid image for its detected platform or is damaged. Get a clean dump. |
| The compare field says **Calculate RA** | Select **RA** and calculate it before comparing a 32-character value. |
| A pasted RA hash matches **MD5** with a **Header removed** variant | For NES and similar header-stripped rules, that variant holds the same bytes as the RA hash. Select **RA** and calculate it to compare the RA row directly. |
| The compare field says **RA could not be calculated for every file** | At least one added file has no RA hash. Remove the other files or check the file's platform and input limits. |

## Check the result

Save [hello-world.nes](https://rom-weaver.com/hello-world.nes), a small homebrew NES ROM. Add it to Checksum file, select **RA**, and select **Calculate RA**. The RA hash is `1382ef83648c8d89a6ce7d2260657824`, while the whole-file MD5 is `df0e55e0f744b2d9734ef90e4454aa8f`. The RA hash equals the **Header removed** MD5 variant because both hash the bytes after the 16-byte NES header.

Paste `1382ef83648c8d89a6ce7d2260657824` into **Compare with an expected checksum** after RA is computed and the page reads `Match: the RA of this file.` If you paste it before RA is computed, it can match the **Header removed** MD5 variant instead. If the value came from a dump database, compare it with **MD5**. [Checksum a file](checksum-roms-browser.md) covers the other algorithms, and [Fix a checksum mismatch](fix-checksum-errors.md) covers mismatched patch sources.
