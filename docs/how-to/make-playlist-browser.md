# Make an M3U playlist in the browser

Use Make playlist to list every disc of a multi-disc game in an `.m3u` file. An emulator such as RetroArch uses it to change discs. In any browser, download a ZIP of the playlist and discs. Choose a layout and renaming to suit your frontend. Chrome and Edge on a computer can also save the playlist into the game's folder. They can rename the discs where they are.

<!-- START doctoc -->
## Table of contents

- [Download the playlist and discs as a ZIP](#download-the-playlist-and-discs-as-a-zip)
- [Save it into the game's folder](#save-it-into-the-games-folder)
- [Rename the discs](#rename-the-discs)

<!-- END doctoc -->

<a id="download-a-playlist"></a>

<a id="download-the-discs-as-a-zip"></a>

## Download the playlist and discs as a ZIP

The ZIP works in every browser. It holds the playlist and copies of the discs. The discs you picked are not changed.

The ZIP also holds the track files their `.cue` or `.gdi` sheets name. A LibCrypt `.sbi` that shares a disc's name goes in too. Other files in the folder are left out.

1. Open [Make playlist](https://rom-weaver.com/create-m3u-playlist).
2. Drop the discs of one game, with the track files their sheets name, or select **Open game folder** and pick the folder that holds them.
3. Check the disc list. Discs are ordered by the number in names such as `Disc 1`, `(Disc 2)`, and `.disc02`. Track files such as `.bin` are not listed as discs of their own.
4. Type a **Game name** for the playlist and ZIP, or keep the first disc's name. Discs named only by number, such as `Disc 1.cue`, give no name, so type one.
5. To rename the discs, turn on **Rename the discs to `<game>` (Disc N)**. Each `.cue` or `.gdi` in the ZIP is rewritten to name its renamed track files.
6. Choose the **Layout** your frontend reads:
   - **Beside the discs** (RetroArch, Batocera, Recalbox): the playlist and discs side by side.
   - **In a game folder** (MinUI, muOS): a `<game>` folder that holds the playlist and discs.
   - **In a .m3u folder** (ES-DE, RetroDECK): a `<game>.m3u` folder that holds the playlist and discs.
   - **One folder per disc** (igir): the playlist beside one folder for each disc.
7. To compress the discs, turn on **Compress the discs (CHD, or RVZ for GameCube and Wii)**. A GameCube or Wii disc becomes the `.rvz` that [Compress](convert-to-rvz-browser.md) makes with default settings. Each other `.cue`, `.gdi`, or `.iso` becomes the `.chd` that [Compress](convert-to-chd-browser.md) makes. The playlist lists the compressed files without their tracks. Compressing takes longer than copying.

   A `.chd` or `.rvz` disc is copied as it is. A disc that cannot be compressed holds the download, and the page says why.
8. Select **Create `<game>.zip`**. The button's percentage rises once from 0 to 100 across the ZIP. With **Compress the discs (CHD, or RVZ for GameCube and Wii)** on, it also covers each disc it compresses. Select **Cancel** to stop; no ZIP is saved.
9. When the write ends, the browser saves the ZIP. If it did not, which can happen in an installed iOS web app, select **Download `<game>.zip`**.
10. Unzip it where your frontend reads games.

When the folder holds discs of more than one game, choose the game in the **Game** list.

In subfolders, **Beside the discs** moves each disc to the top of the ZIP. Its playlist then lists bare file names. A playlist saved with **Save into folder** keeps the subfolders. Each of its lines includes the subfolder.

Most emulators name save files after the playlist. Saves made while playing one disc directly keep that disc's name, so rename them to match the playlist.

The ZIP is stored without compression. Building it needs free browser storage about the size of the discs. With **Compress the discs (CHD, or RVZ for GameCube and Wii)** on, it also needs room for the compressed discs. If storage runs out, the page reports it and removes the partial ZIP.

The finished ZIP stays in storage. Making another ZIP, adding other discs, or reloading the page frees it. Until then, the page asks before you leave or reload it.

## Save it into the game's folder

Saving into a folder needs Chrome or Edge on a computer. Other browsers show **Save into folder** disabled; download the ZIP instead.

1. Select **Open game folder** and pick the game's folder.
2. Select **Save into folder**, and allow the browser to change files in that folder when it asks.

The playlist is saved next to the folder's other files. It never replaces a file that already has its name, even one that differs only in upper and lower case.

## Rename the discs

Renaming the files in the folder needs all of these:

- Chrome or Edge on a computer.
- The game's folder opened, with every disc in that folder itself.
- The **Beside the discs** layout.
- **Compress the discs (CHD, or RVZ for GameCube and Wii)** turned off.

In every other case, **Rename the discs** renames copies in the ZIP instead. See [Download the playlist and discs as a ZIP](#download-the-playlist-and-discs-as-a-zip).

1. Select **Open game folder** and pick the game's folder.
2. Type the **Game name**.
3. Turn on **Rename the discs to `<game>` (Disc N)**. The list shows each file's new name, `<game> (Disc N)` in playlist order.
4. Select **Rename discs and save playlist**, and allow the browser to change files in that folder when it asks. Select **Create `<game>.zip`** instead to leave the files as they are.

Track files are renamed with their disc, and each `.cue` or `.gdi` is rewritten to name its renamed tracks. A file that shares a disc's name, such as a LibCrypt `.sbi` beside a PlayStation `.cue`, is renamed with it. Other files in the folder stay as they are.

Before renaming, the page checks the folder again. Nothing is renamed when:

- a disc and its track files are not all in the folder itself;
- the disc numbers in the names do not run from 1 to the number of discs;
- a disc is an `.mds` image (which can name its `.mdf` internally);
- another file already has one of the new names;
- a file changed after the list was shown.

If a rename fails partway, the page puts the files back under their old names and names any file it could not. Keep the tab open until the rename finishes. If the tab closes during a rename, the folder can be left half renamed:

- some files keep a temporary name such as `ff7.disc01.rw-1a2b3c4d-0.bin`, which is the old name `ff7.disc01.bin` with `.rw-` and a code added;
- some files already have their new name;
- a `.cue` can still name its old track files;
- the playlist can be empty.

Rename the files by hand until each `.cue` names its track files as they are, delete an empty playlist, and then make the playlist again.
