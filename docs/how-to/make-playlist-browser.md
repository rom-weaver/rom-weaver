# Make an M3U playlist for multi-disc games

Create an M3U file so RetroArch and other emulators can change between the discs of a multi-disc game.

In Output, a `.zip` holds the playlist and discs, and a `.m3u` only the playlist. Chrome and Edge on a computer can also save into the game's folder. For a RetroArch `.lpl` playlist of a system's games, see [Make a RetroArch playlist](identify-roms-browser.md#make-a-retroarch-playlist).

<!-- START doctoc -->
## Table of contents

- [Download the playlist and discs as a ZIP](#download-the-playlist-and-discs-as-a-zip)
- [Download the playlist alone](#download-the-playlist-alone)
- [Save it into the game's folder](#save-it-into-the-games-folder)
- [Rename the discs](#rename-the-discs)

<!-- END doctoc -->

<a id="download-a-playlist"></a>

<a id="download-the-discs-as-a-zip"></a>

## Download the playlist and discs as a ZIP

The page has two steps: **Inputs** and **Output**. The ZIP holds the playlist and copies of the discs. The discs you picked are not changed.

The ZIP also holds the track files their `.cue` or `.gdi` sheets name. A LibCrypt `.sbi` that shares a disc's name goes in too. Other files in the folder are left out.

1. Open [Make playlist](https://rom-weaver.com/create-m3u-playlist).
2. In **Inputs**, drop the discs of one game, with the track files their sheets name. You can also drop the folder that holds them, or select **Open game folder** (right of the step title). Chrome and Edge can also rename the discs and save into that folder; other browsers only read the files. A playlist holds one game. If you add a disc of another game, the page leaves it out and says so.
3. Check the disc list. Each disc is a card in playlist order, marked `Disc N` with its size. When **Rename** renames the discs, `N` is the number each disc takes, and the cards follow those numbers. Discs are ordered by the number in names such as `Disc 1`, `(Disc 2)`, and `.disc02`. Track files such as `.bin` are not listed as discs of their own. Select **Add discs** to add more discs; select the remove button on a card to leave that disc out.
4. In **Output**, type a **Game name** for the playlist and ZIP, or keep the suggestion. The page suggests the title [Identify](identify-roms-browser.md) finds for the first disc. Otherwise it uses the first disc's file name, minus its disc number and extension. `Game (Disc 1).cue` suggests `Game`. Discs named only by number, such as `Disc 1.cue`, give no name, so type one.
5. Keep the format on **.zip**, which is the default, and open **Options**.
6. Choose how the ZIP names the discs in **Rename**. **Game name (Disc N)** is the default; the list shows **Identified title (Disc N)** when the name came from Identify. A disc keeps the number in its name, and the playlist follows those numbers. Each `.cue` or `.gdi` in the ZIP is rewritten to name its renamed track files. **Keep the names** leaves the file names as they are.
7. Choose the **Layout** your frontend reads. The line under the fields describes the choice:
   - **Flat** (RetroArch, Batocera, Recalbox): the playlist and discs side by side.
   - **Game folder** (MinUI, muOS): a `<game>` folder that holds the playlist and discs.
   - **.m3u folder** (ES-DE, RetroDECK): a `<game>.m3u` folder that holds the playlist and discs.
   - **Folder per disc** (igir): the playlist beside one folder for each disc.
8. Choose what happens to the discs in **Discs**. **Compress to CHD or RVZ** is the default. CHD is the Compressed Hunks of Data format, and RVZ is the Dolphin disc format. A GameCube or Wii disc becomes the `.rvz` that [Compress](convert-to-rvz-browser.md) makes with default settings. Each other `.cue`, `.gdi`, or `.iso` becomes the `.chd` that [Compress](convert-to-chd-browser.md) makes. The playlist lists the compressed files without their tracks. Compressing takes longer than copying. Choose **Keep as they are** to copy the discs unchanged.

   A `.chd` or `.rvz` disc is copied as it is. A disc that cannot be compressed holds the download, and the page says why.
9. Open **Preview** to see the files the ZIP will hold. Files that are renamed or compressed carry a note.
10. Select **Create `<game>.zip`**. A progress bar shows the percentage, which rises once from 0 to 100 across the ZIP. With compression on, it also covers each disc it compresses. Select **Cancel** to stop; no ZIP is saved.
11. When the write ends, the browser saves the ZIP and the button becomes **Download `<game>.zip`** with the file's size. If the browser did not save it, which can happen in an installed iOS web app, select that button.
12. Unzip it where your frontend reads games.

Changing the format, name, or any option hides a finished ZIP's download. Make it again.

In subfolders, **Flat** moves each disc to the top of the ZIP. Its playlist then lists bare file names.

Most emulators name save files after the playlist. Saves made while playing one disc directly keep that disc's name, so rename them to match the playlist.

The ZIP is stored without compression. Building it needs free browser storage about the size of the discs. With compression on, it also needs room for the compressed discs. If storage runs out, the page reports it and removes the partial ZIP.

The finished ZIP stays in storage, even after a changed choice takes its download button away. Making another ZIP, opening other files or a folder in place of the discs, removing the last disc, or reloading the page frees it. Until then, the page asks before you leave or reload it.

## Download the playlist alone

Use this when the discs are already where your frontend reads them.

1. Add the discs and type the **Game name** as in the ZIP steps.
2. Choose the **.m3u** format. It has no Options.
3. Open **Preview** to see the playlist file and its line count.
4. Select the download button, which shows `<game>.m3u` and its size. Put the file in the folder that holds the discs.

## Save it into the game's folder

The **in folder** format needs Chrome or Edge on a computer, the game's folder opened, and every disc in that folder itself. Other browsers do not list it; download the ZIP or the `.m3u` instead.

This format changes the folder you open. **Keep the names** only adds the playlist. **Rename discs and save playlist** renames your original disc and track files and rewrites their `.cue` or `.gdi` sheets. To leave the originals untouched, choose **Keep the names** or download the ZIP, which renames copies. [When your original files change](../explanation/local-first.md#when-your-original-files-change) explains the difference.

1. Select **Open game folder**, or drop the game's folder on the page. Allow the browser to change files in that folder when it asks. The folder shows as one card. Its **Files** list marks discs `Disc N`, tracks `track`, and other files `not used`. **can rename here** appears when the browser can write the folder.
2. In **Output**, choose **in folder** as the format.
3. Choose **Rename** > **Keep the names** and select **Save playlist into folder**. To rename the discs as well, see [Rename the discs](#rename-the-discs).

**Discs** and **Layout** do not apply in the folder: the discs stay where they are, in their format. Your choice there is kept for the **.zip** format.

The playlist is saved next to the folder's other files. It never replaces a file that already has its name, even one that differs only in upper and lower case.

## Rename the discs

Renaming the files in the folder needs all of these:

- Chrome or Edge on a computer.
- The game's folder opened, with every disc in that folder itself.
- The **in folder** format.

In every other case, **Rename** renames copies in the ZIP instead. See [Download the playlist and discs as a ZIP](#download-the-playlist-and-discs-as-a-zip).

1. Open the game's folder as in [Save it into the game's folder](#save-it-into-the-games-folder), and choose **in folder**.
2. Type the **Game name**.
3. Keep **Rename** on **Game name (Disc N)**, which is the default. The Preview marks each file's new name, `<game> (Disc N)`, as renamed. Each disc keeps the number in its name, and discs without one take the lowest unused numbers.
4. Select **Rename discs and save playlist**, and allow the browser to change files in that folder when it asks. With **Keep the names**, the button reads **Save playlist into folder** and saves only the playlist.

Track files are renamed with their disc, and each `.cue` or `.gdi` is rewritten to name its renamed tracks. A file that shares a disc's name, such as a LibCrypt `.sbi` beside a PlayStation `.cue`, is renamed with it. Other files in the folder stay as they are.

Before renaming, the page checks the folder again. Nothing is renamed when:

- a disc and its track files are not all in the folder itself;
- two discs have the same number in their names;
- a disc is an `.mds` image (which can name its `.mdf` internally);
- another file already has one of the new names;
- a file changed after the list was shown.

<a id="recover-an-interrupted-rename"></a>

If a rename fails partway, the page puts the files back under their old names and names any file it could not. Keep the tab open until the rename finishes. If the tab closes during a rename, the folder can be left half renamed:

- some files keep a temporary name such as `ff7.disc01.rw-1a2b3c4d-0.bin`, which is the old name `ff7.disc01.bin` with `.rw-` and a code added;
- some files already have their new name;
- a `.cue` can still name its old track files;
- the playlist can be empty.

Rename the files by hand until each `.cue` names its track files as they are, delete an empty playlist, and then make the playlist again.
