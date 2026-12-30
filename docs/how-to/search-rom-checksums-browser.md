# Search ROM checksums: CRC32, MD5, SHA-1

Use rom-weaver's ROM hash checker to look up a ROM by CRC32, MD5, or SHA-1 checksum without adding a file.

To identify a file, use [Identify a ROM by checksum](identify-roms-browser.md). To calculate or compare hashes, use [Calculate ROM checksums](checksum-roms-browser.md).

<a id="search-rom-checksums-in-the-browser"></a>

<a id="rom-hashchecksum-checker-crc32-md5-sha-1"></a>

<!-- START doctoc -->
## Table of contents

- [Look up an existing hash](#look-up-an-existing-hash)
- [Search by game name](#search-by-game-name)
  - [Find the ROM a patch needs](#find-the-rom-a-patch-needs)
- [Check your file against a result](#check-your-file-against-a-result)

<!-- END doctoc -->

## Look up an existing hash

1. Open a fresh [Identify page](https://rom-weaver.com/identify-rom).
2. Paste your hash into **Identify by checksum or game name**.
3. Wait for the lookup to finish.
4. Select a release, even for a single result.
5. Read the expected ROM's **Checks**. Its **Simple** header shows the console and identification status. Switch to **Detailed** for its **Identify** drawer.

Paste the hexadecimal value without an algorithm label or `0x` prefix. Either letter case works.

| Algorithm | Hash length |
| --- | --- |
| CRC32 | 8 hexadecimal characters |
| MD5 | 32 hexadecimal characters |
| SHA-1 | 40 hexadecimal characters |

For SHA-256 and other hashes, use [Checksum](checksum-roms-browser.md). This lookup does not support them.

The lookup treats every 32-character value as an MD5. A RetroAchievements (RA) hash has the same length but covers different bytes, so it does not find the game. Paste the MD5 instead. [Checksum a file](checksum-roms-browser.md) calculates the MD5. It adds the RA hash when rom-weaver detects a console that RetroAchievements supports.

You can also paste a hash into the **Find games (by name/checksum), tools, docs, or settings...** search. On a computer, it is in the top bar. On a phone, it is at the bottom of **Menu**. Select a game to open its details in Identify.

## Search by game name

1. Enter a game name in **Identify by checksum or game name**.
2. Select the game, then its release.
3. Read the expected checksums. In **Detailed** view, open **Identify** for region and revision where available.

The same box finds a game by its ID. `SLUS-00594` is a disc serial, and `BPEE` is a Game Boy Advance code. A match shows the ID beside the console and lists the releases that carry it. Not every release has a recorded ID. Search by name if an ID finds nothing.

A multi-disc game is listed once for each release, with its disc numbers. The expected ROM card shows the checksums of every disc. When a checksum or game ID named one disc, that disc is marked. Discs that the database does not number stay separate.

With [your own server](play-roms-from-folder-or-server.md#play-roms-from-your-own-server) set up, the game's card also has **On your server**. It lists the server's ROMs and patches that match the game's name.

Press **Escape** to close the results and keep your search text. Press an arrow key or click the search box to reopen them.

Select **Try a checksum lookup** in the empty search box, then choose the matching Tetris release.

### Find the ROM a patch needs

Apply has the same search. Use **Identify by checksum or game name** below its empty drop zone, or in **ROM**, to see the checksums and size of the release you need. The search is hidden when a weave or patch already names its ROM.

## Check your file against a result

Add your ROM to compare it with the selected release. A matching name does not confirm its revision.

A checksum can match several releases. Inspect the candidates before selecting one.

No match does not prove corruption. Modified ROMs, homebrew, and unlisted releases may lack identification records.

If data cannot load, check your connection and retry. See [Identify sources](../explanation/identify-sources.md) for coverage and offline requirements.

Search returns records, not game downloads. Identification runs locally; your file stays in the browser.
