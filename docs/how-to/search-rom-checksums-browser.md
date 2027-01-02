# Search ROM checksums: CRC32, MD5, SHA-1

Check a ROM hash by CRC32, MD5, or SHA-1 against local game databases. Look up a game without adding a ROM file. Files stay private.

To identify a file you already have, use [Identify a ROM by checksum](identify-roms-browser.md). To calculate or compare hashes for a file, use [Calculate ROM checksums](checksum-roms-browser.md).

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
2. Select **Search by checksum or game name**. Search opens with an **Identify** label in its box.
3. Paste your hash and wait for the lookup to finish. Only an exact match counts.
4. Select a release, even if only one result appears. Each result shows the checksum you searched. Some NES releases list both a headered and an unheadered ROM. Those also say which one your hash matched.
5. Read the expected ROM's **Properties**. The **Simple** header shows the console and match status; use the **Simple / Detailed** switch at the top of the panel (or in **Settings**) to turn on **Detailed** view for the **Identify** section.

Paste the hash on its own or as your source shows it, such as `CRC32: 0x46DF91AD`. Uppercase, lowercase, and a grouped MD5 or SHA-1 all work. Paste one hash at a time.

| Algorithm | Hash length |
| --- | --- |
| CRC32 | 8 characters |
| MD5 | 32 characters |
| SHA-1 | 40 characters |

For SHA-256 and other hashes, use [Checksum](checksum-roms-browser.md). This lookup does not support them.

RetroAchievements (RA) hashes are also 32 characters long, so this search treats them as MD5 and will not find the game. Use [Checksum](checksum-roms-browser.md) to calculate **RA** instead, or paste the game's MD5 here.

You can also paste a hash into the **Find games (by name/checksum), tools, docs, or settings...** search in the top bar (or at the bottom of **Menu** on a phone). Select a game to open its details in Identify.

To start from the [home page](https://rom-weaver.com/), select **Search by checksum or game name** below **Choose files**. Pick a release, then choose **Patch it** to open Apply or **Identify it** to open Identify. To leave without choosing, close the question.

To search only one page's games, start with `identify:`, `apply:`, or `cheats:`. To search games for any page, start with `games:`. You are then asked whether to patch or identify the one you pick. To search everything again, select the page label in the box. You can also press **Backspace** in the empty box.

Apply and Cheats take a picked game directly only without a ROM. They also need no patch or weave that says which ROM it needs. Otherwise, Find asks first. **Replace the ROM** removes the ROM and any cheats, keeps your patches, and uses the game. Find does not offer it when a patch or weave says which ROM it needs. **Reset and use it** clears the page and uses the game. **Keep what I have** changes nothing.

## Search by game name

1. Select **Search by checksum or game name** and enter a game name.
2. Select the game, then choose its release. **Other games** returns to the list. **Show more** adds more games to a long list.
3. Read the expected checksums. Switch to **Detailed** view at the top of the panel (or in **Settings**) and open **Identify** for region and revision details.

The same box finds a game by its ID, such as a disc serial (`SLUS-00594`) or a Game Boy Advance code (`BPEE`). A match shows the ID beside the console and lists the releases that carry it. Search by name if an ID finds nothing, since not every release has a recorded ID.

A multi-disc game is listed once for each release, with its disc numbers. The expected ROM card shows the checksums of every disc and marks any disc matched by your checksum or ID. Discs that the database does not number stay separate.

With [your own server](play-roms-from-folder-or-server.md#play-roms-from-your-own-server) set up, the game's card also includes **On your server**. It lists matching ROMs and patches from your server.

Select **×** once to clear your text, and again to close search. **Escape** closes it at once.

No hash handy? Select **Try a checksum lookup** beside it. Then choose the matching Tetris release.

### Find the ROM a patch needs

Apply has the same search. Select **Search by checksum or game name** below the empty file box or inside **ROM**. It looks up the checksums and size of the release a patch needs. The search is hidden when a patch or [weave](../explanation/bundles.md) (patch bundle) already names its ROM.

## Check your file against a result

Add your ROM to compare it with the selected release. A matching name does not confirm its revision.

A checksum can match several releases. Inspect the candidates before selecting one.

No match does not prove corruption. Modified ROMs, homebrew, and unlisted releases may lack identification records.

If data cannot load, check your connection and retry. See [Identify sources](../explanation/identify-sources.md) for coverage and offline requirements.

Search returns records, not game downloads. Identification runs locally; your file stays in the browser.
