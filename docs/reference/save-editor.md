# Save Editor support

The Save Editor changes persistent game save files across supported platforms and recalculates checksums; it does not edit emulator save states.

<!-- START doctoc -->
## Table of contents

- [Supported games](#supported-games)
- [Games by platform](#games-by-platform)
  - [Nintendo Entertainment System](#nintendo-entertainment-system)
  - [Super Nintendo](#super-nintendo)
  - [Game Boy](#game-boy)
  - [Game Boy Color](#game-boy-color)
  - [Game Boy Advance](#game-boy-advance)
  - [Nintendo 64](#nintendo-64)
  - [Nintendo DS](#nintendo-ds)
  - [Nintendo GameCube](#nintendo-gamecube)
  - [Nintendo Wii](#nintendo-wii)
  - [Nintendo 3DS](#nintendo-3ds)
  - [Sega Master System](#sega-master-system)
  - [Sega Genesis](#sega-genesis)
  - [Sega CD](#sega-cd)
  - [Sega 32X](#sega-32x)
  - [Sega Saturn](#sega-saturn)
  - [Sega Dreamcast](#sega-dreamcast)
  - [PC Engine CD](#pc-engine-cd)
  - [PlayStation 2](#playstation-2)
  - [PlayStation](#playstation)
  - [PlayStation Portable](#playstation-portable)
  - [PC (Steam)](#pc-steam)
- [Editable fields](#editable-fields)
- [Read-only fields](#read-only-fields)
- [Recognition](#recognition)
- [Integrity rules](#integrity-rules)
- [Save generation](#save-generation)
- [Built-in schema catalog](#built-in-schema-catalog)
- [Save containers](#save-containers)
- [Save conversion](#save-conversion)
  - [RetroArch saves](#retroarch-saves)
- [Physical save formats](#physical-save-formats)
- [Unsupported data](#unsupported-data)

<!-- END doctoc -->

## Supported games

| Game                                    | Platform         | Input             | Recognition limit                                       |
| --------------------------------------- | ---------------- | ----------------- | ------------------------------------------------------- |
| Pokémon Red                             | Game Boy         | Raw 32 KiB SRAM   | Shares its layout with Blue                             |
| Pokémon Blue                            | Game Boy         | Raw 32 KiB SRAM   | Shares its layout with Red                              |
| Pokémon Yellow                          | Game Boy         | Raw 32 KiB SRAM   | Uses the stored starter marker                          |
| Pokémon Gold                            | Game Boy Color   | Raw 32 KiB SRAM   | Shares its layout with Silver                           |
| Pokémon Silver                          | Game Boy Color   | Raw 32 KiB SRAM   | Shares its layout with Gold                             |
| Pokémon Crystal                         | Game Boy Color   | Raw 32 KiB SRAM   | English retail layout                                   |
| Pokémon Ruby                            | Game Boy Advance | Raw 128 KiB Flash | Shares its layout with Sapphire                         |
| Pokémon Sapphire                        | Game Boy Advance | Raw 128 KiB Flash | Shares its layout with Ruby                             |
| Pokémon Emerald                         | Game Boy Advance | Raw 128 KiB Flash | English retail layout                                   |
| Pokémon FireRed                         | Game Boy Advance | Raw 128 KiB Flash | Shares its layout with LeafGreen                        |
| Pokémon LeafGreen                       | Game Boy Advance | Raw 128 KiB Flash | Shares its layout with FireRed                          |
| Pokémon Diamond                         | Nintendo DS      | Raw 512 KiB save  | Uses the Diamond/Pearl block layout and profile version |
| Pokémon Pearl                           | Nintendo DS      | Raw 512 KiB save  | Uses the Diamond/Pearl block layout and profile version |
| Pokémon Platinum                        | Nintendo DS      | Raw 512 KiB save  | Uses the Platinum block layout and profile version      |
| Pokémon HeartGold                       | Nintendo DS      | Raw 512 KiB save  | The profile version selects the title                   |
| Pokémon SoulSilver                      | Nintendo DS      | Raw 512 KiB save  | The profile version selects the title                   |
| Pokémon Black                           | Nintendo DS      | Raw 512 KiB save  | Stored version and Black/White block checksums          |
| Pokémon White                           | Nintendo DS      | Raw 512 KiB save  | Stored version and Black/White block checksums          |
| Pokémon Black 2                         | Nintendo DS      | Raw 512 KiB save  | Stored version and sequel block checksums               |
| Pokémon White 2                         | Nintendo DS      | Raw 512 KiB save  | Stored version and sequel block checksums               |
| Super Mario World                       | Super Nintendo   | Raw 2 KiB SRAM    | Needs a valid primary or backup file checksum           |
| The Legend of Zelda: A Link to the Past | Super Nintendo   | Raw 8 KiB SRAM    | Needs a valid file marker and checksum                  |

The Pokémon handlers cover the English layouts named above. A matching file size alone does not prove support.

The default registry also includes 2013 additional profiles. [Games by platform](#games-by-platform) lists the titles they cover. The [catalog](../../data/save-schemas/README.md) lists their profile counts, exact editable scope, accepted physical variants, and creation support.

## Games by platform

Every title in the default registry, as reported by `save list-games`. A profile is one fixed slot, region, player, or storage variant. **Automatic recognition** says whether a save opens without a game selection. A paired layout, such as Red and Blue, asks which of its two games the save is from. A title marked **No** needs **Choose game profile**.

### Nintendo Entertainment System

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Crystalis | 1 | Yes |
| Dragon Warrior III | 1 | Yes |
| Dragon Warrior IV | 1 | Yes |
| Dragon Warrior | 1 | Yes |
| EarthBound Beginnings / Mother | 1 | Yes |
| Final Fantasy II (Famicom) | 2 | Yes |
| Final Fantasy III (Famicom) | 1 | Yes |
| Final Fantasy | 1 | No |
| Kirby's Adventure | 9 | No |
| The Legend of Zelda | 1 | Yes |
| Ultima: Quest of the Avatar | 1 | Yes |
| Zelda II: The Adventure of Link | 1 | Yes |

The Dragon Warrior and The Legend of Zelda profiles cover the USA cartridges. Neither save records its region, so a save from another cartridge with the same layout is also recognized. The Famicom Disk System version of The Legend of Zelda uses another format and is not supported.

Dragon Warrior does not store the level or the base stats. The game computes the level from the experience, and the stats from the level and the name, so a new name can change the stats.

The Dragon Warrior III and IV profiles cover the USA cartridges. The Famicom versions are not recognized.

The Famicom Final Fantasy games and EarthBound Beginnings also keep a working copy. The editor changes only the save slots. An edit shows after that slot is loaded.

Crystalis and EarthBound Beginnings are untested with a real save.

The Zelda II and Ultima profiles cover the USA cartridges. The Famicom Disk System version of Zelda II is not supported. Zelda II stores no checksum. After the game is finished, its containers, items, and keys are read-only. The game resets them when it loads the file.

### Super Nintendo

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| ActRaiser | 3 | No |
| Chrono Trigger | 3 | No |
| Donkey Kong Country 2: Diddy's Kong Quest | 3 | No |
| Donkey Kong Country 3: Dixie Kong's Double Trouble! | 3 | No |
| Donkey Kong Country | 6 | No |
| EarthBound | 3 | No |
| F-Zero | 1 | No |
| Final Fantasy IV / Final Fantasy II (SNES) | 1 | Yes |
| Final Fantasy V (SNES) | 1 | Yes |
| Final Fantasy VI | 3 | No |
| Lufia & The Fortress of Doom | 1 | Yes |
| Mystic Quest Legend | 3 | No |
| Secret of Evermore | 8 | No |
| Secret of Mana | 4 | No |
| Seiken Densetsu 3 / Trials of Mana (SNES) | 1 | Yes |
| Super Mario Kart | 1 | No |
| Super Mario RPG: Legend of the Seven Stars | 4 | No |
| Super Mario World 2: Yoshi's Island | 1 | Yes |
| Super Mario World | 4 | Yes |
| Super Metroid | 6 | No |
| Super Punch-Out!! | 8 | No |
| The Legend of Zelda: A Link to the Past | 4 | Yes |

Final Fantasy IV covers the Japanese version and the USA version, which is titled Final Fantasy II. The USA version is untested.

The Final Fantasy IV, Final Fantasy V, Lufia, Seiken Densetsu 3, and Yoshi's Island profiles hold every slot of a save. A new level does not change the other values.

### Game Boy

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Donkey Kong Land | 1 | No |
| Game Boy Camera | 1 | No |
| Metroid II: Return of Samus | 1 | Yes |
| Pokémon Blue | 2 | Asks: Blue or Red |
| Pokémon Red | 2 | Asks: Red or Blue |
| Pokémon Yellow | 2 | Yes |
| The Legend of Zelda: Link's Awakening | 2 | No |
| Wario Land: Super Mario Land 3 | 1 | No |

### Game Boy Color

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Azure Dreams | 1 | No |
| Dragon Warrior Monsters | 1 | Yes |
| Game & Watch Gallery 3 | 1 | No |
| Pokémon Crystal | 2 | Yes |
| Pokémon Gold | 2 | Asks: Gold or Silver |
| Pokémon Pinball | 1 | Yes |
| Pokémon Silver | 2 | Asks: Silver or Gold |
| Pokémon Trading Card Game | 1 | No |
| Stranded Kids | 6 | Yes |
| The Legend of Zelda: Link's Awakening | 2 | No |
| The Legend of Zelda: Oracle of Ages | 3 | No |
| The Legend of Zelda: Oracle of Seasons | 3 | No |
| Wario Land 3 | 1 | No |
| Wario Land II | 1 | No |

### Game Boy Advance

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Advance Wars | 1 | No |
| Castlevania: Aria of Sorrow | 1 | No |
| Castlevania: Circle of the Moon | 1 | No |
| Castlevania: Harmony of Dissonance | 1 | No |
| F-Zero: Maximum Velocity | 1 | No |
| Final Fantasy Tactics Advance | 1 | Yes |
| Final Fight One | 1 | No |
| Fire Emblem: The Blazing Blade | 1 | No |
| Fire Emblem: The Sacred Stones | 1 | Yes |
| Golden Sun | 3 | No |
| Golden Sun: The Lost Age | 3 | No |
| Kingdom Hearts: Chain of Memories | 1 | No |
| Kirby & The Amazing Mirror | 1 | Yes |
| Konami Krazy Racers | 1 | No |
| Kuru Kuru Kururin | 1 | No |
| Mega Man Battle Network 2 | 1 | Yes |
| Mega Man Battle Network 3 | 1 | Yes |
| Mega Man Battle Network 4 | 1 | Yes |
| Mega Man Battle Network 5 | 1 | Yes |
| Mega Man Battle Network 6 | 1 | Yes |
| Mega Man Battle Network | 1 | Yes |
| Metroid Fusion | 1 | Yes |
| Metroid: Zero Mission | 1 | Yes |
| Pokémon Emerald | 1 | Yes |
| Pokémon FireRed | 1 | Asks: FireRed or LeafGreen |
| Pokémon LeafGreen | 1 | Asks: LeafGreen or FireRed |
| Pokémon Mystery Dungeon: Red Rescue Team | 1 | Yes |
| Pokémon Pinball: Ruby & Sapphire | 1 | Yes |
| Pokémon Ruby | 1 | Asks: Ruby or Sapphire |
| Pokémon Sapphire | 1 | Asks: Sapphire or Ruby |
| Sonic Advance 2 | 1 | No |
| Sonic Advance 3 | 1 | No |
| Sonic Advance | 1 | No |
| Super Street Fighter II Turbo Revival | 1 | No |
| Tactics Ogre: The Knight of Lodis | 1 | Yes |
| The Legend of Zelda: The Minish Cap | 1 | No |
| Wario Land 4 | 1 | No |
| WarioWare, Inc.: Minigame Mania | 1 | No |

Final Fantasy Tactics Advance covers the USA and Europe versions; the Japanese version uses another save layout and is not recognized. Fire Emblem: The Sacred Stones covers Europe, USA, and Japan. Tactics Ogre: The Knight of Lodis covers the USA version. The save of a Japanese copy of The Knight of Lodis cannot be told apart and is untested.

These three games keep a suspended battle or chapter in a separate copy. An edit changes the save slots only, so a resumed battle keeps its earlier values.

Metroid Fusion, Metroid: Zero Mission, and Kirby & The Amazing Mirror cover Europe, USA, and Japan. Each file has a backup copy, and an edit writes both. When one copy is damaged, the editor reads the other. A file that holds no progress is not shown.

Story events, doors, rooms, and collected tanks or chests stay unchanged. In Zero Mission, three items stay inactive until Samus is fully powered. They are Plasma Beam, Space Jump, and Gravity Suit.

Pokémon Mystery Dungeon: Red Rescue Team covers the USA version. The Japanese version uses another save layout and is not recognized. The European version is untested.

The game keeps two copies of its save, and an edit writes both. Recruited Pokémon, the toolbox, jobs, and story progress stay unchanged.

Mega Man Battle Network 1 to 6 cover Europe, USA, and Japan. The third game covers White Version and Blue Version. The European Blue Version is untested.

An edit cannot leave HP above the maximum HP. It cannot leave a subchip above what the save can hold. Chips, folders, items, and story progress stay unchanged.

Battle Network 2 hides HP and maximum HP while Hub Style, which halves them, is equipped. Battle Network 3 to 6 show maximum HP as read-only, because the Navi Customizer sets it.

### Nintendo 64

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| 1080° Snowboarding | 1 | No |
| Banjo-Kazooie | 3 | No |
| Banjo-Tooie | 3 | No |
| Blast Corps | 9 | Yes |
| Bomberman 64 | 3 | No |
| Castlevania | 8 | Yes |
| Diddy Kong Racing | 1 | No |
| Donkey Kong 64 | 3 | No |
| F-Zero X | 1 | No |
| Gex 64: Enter the Gecko | 2 | Yes |
| GoldenEye 007 | 4 | No |
| Holy Magic Century | 5 | Yes |
| Kirby 64: The Crystal Shards | 1 | Yes |
| Lylat Wars / Star Fox 64 | 1 | No |
| Mario Kart 64 | 1 | No |
| Mario Party 2 | 1 | No |
| Mario Party | 1 | No |
| Micro Machines 64 Turbo | 2 | Yes |
| Mission: Impossible | 1 | No |
| Mystical Ninja 2 Starring Goemon | 12 | Yes |
| Mystical Ninja Starring Goemon | 3 | No |
| Ogre Battle 64: Person of Lordly Caliber | 2 | Yes |
| Paper Mario | 4 | No |
| Perfect Dark | 4 | Yes |
| Pokémon Snap | 2 | No |
| Rayman 2: The Great Escape | 2 | Yes |
| Super Mario 64 | 4 | No |
| Super Smash Bros | 1 | No |
| The Legend of Zelda: Majora's Mask | 2 | Yes |
| The Legend of Zelda: Ocarina of Time | 3 | No |
| Yoshi's Story | 3 | No |

Perfect Dark has one cartridge-save profile and three Controller Pak note profiles, one per region. Kirby 64 and the Perfect Dark cartridge save are untested with a real save.

### Nintendo DS

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Animal Crossing: Wild World | 1 | Yes |
| Castlevania: Dawn of Sorrow | 1 | No |
| Castlevania: Order of Ecclesia | 1 | No |
| Castlevania: Portrait of Ruin | 1 | No |
| Chrono Trigger (Nintendo DS) | 1 | Yes |
| Dragon Quest IV: Chapters of the Chosen | 2 | Yes |
| Dragon Quest IX: Sentinels of the Starry Skies | 1 | Yes |
| Dragon Quest Monsters: Joker 2 Professional | 1 | Yes |
| Dragon Quest Monsters: Joker | 2 | Yes |
| Dragon Quest V: Hand of the Heavenly Bride | 1 | Yes |
| Etrian Odyssey II: Heroes of Lagaard | 1 | Yes |
| Etrian Odyssey | 1 | Yes |
| Final Fantasy III (Nintendo DS) | 1 | Yes |
| Final Fantasy IV (Nintendo DS) | 1 | Yes |
| Final Fantasy Tactics A2: Grimoire of the Rift | 2 | Yes |
| Mario & Luigi: Bowser's Inside Story | 1 | Yes |
| Mario Kart DS | 1 | Yes |
| New Super Mario Bros. | 1 | Yes |
| Pokémon Black 2 | 1 | Yes |
| Pokémon Black | 1 | Yes |
| Pokémon Diamond | 1 | Yes |
| Pokémon HeartGold | 1 | Yes |
| Pokémon Mystery Dungeon: Blue Rescue Team | 2 | Yes |
| Pokémon Mystery Dungeon: Explorers of Sky | 1 | Yes |
| Pokémon Mystery Dungeon: Explorers of Time / Darkness | 1 | Yes |
| Pokémon Pearl | 1 | Yes |
| Pokémon Platinum | 1 | Yes |
| Pokémon SoulSilver | 1 | Yes |
| Pokémon White 2 | 1 | Yes |
| Pokémon White | 1 | Yes |
| Solatorobo: Red the Hunter | 1 | No |
| Sonic Rush | 1 | No |
| Super Mario 64 DS | 1 | Yes |
| The Legend of Zelda: Spirit Tracks | 1 | Yes |
| Tomodachi Collection | 1 | Yes |
| WWE SmackDown vs. Raw 2010 (Nintendo DS) | 1 | Yes |

Automatically recognized games, except Pokémon Generation IV and V, accept saves of these sizes, raw or in a [container](#save-containers):

- Bowser's Inside Story, New Super Mario Bros., SmackDown vs. Raw 2010, and Super Mario 64 DS: 8 KiB.
- Chrono Trigger, Etrian Odyssey, Final Fantasy III, Final Fantasy IV, and Joker 2 Professional: 64 KiB.
- Dragon Quest IV and V: 64 KiB, or padded to 256 KiB.
- Final Fantasy Tactics A2: 64 KiB or 512 KiB. Each size has its own profile.
- Dragon Quest IX: 64 KiB, or padded to 256 KiB or 512 KiB.
- The Mystery Dungeon Explorers games: 128 KiB, or padded to 256 KiB or 512 KiB.
- Animal Crossing: Wild World, Dragon Quest Monsters: Joker, Etrian Odyssey II, and Mario Kart DS: 256 KiB.
- Blue Rescue Team: 256 KiB, or padded to 512 KiB.
- Tomodachi Collection: 512 KiB.
- Spirit Tracks: 1 MiB.

Action Replay `.dst` files are not supported.

Animal Crossing: Wild World and Blue Rescue Team cover the USA and Europe versions. Japanese Final Fantasy IV and Animal Crossing: Wild World saves use other layouts. They are not recognized. Dragon Quest IV has two profiles: one for USA and Europe, and one for Japan. Dragon Quest Monsters: Joker also has two such profiles. The monster names tell them apart. When the names fit both, both profiles are offered. Joker 2 Professional and Tomodachi Collection were sold only in Japan. The Japanese versions of the other games are untested, except Dragon Quest V.

### Nintendo GameCube

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| 007: Agent Under Fire (GameCube) | 1 | Yes |
| Animal Crossing | 1 | Yes |
| Final Fantasy Crystal Chronicles (GameCube) | 1 | Yes |
| Fire Emblem: Path of Radiance | 1 | Yes |
| Luigi's Mansion | 1 | Yes |
| Mario Kart: Double Dash!! | 1 | Yes |
| Mario Party 4 | 1 | Yes |
| Mario Party 5 | 1 | Yes |
| Mario Party 6 | 1 | Yes |
| Paper Mario: The Thousand-Year Door | 1 | Yes |
| Phantasy Star Online Episode I & II | 1 | Yes |
| Pikmin 2 | 1 | Yes |
| Pikmin | 1 | Yes |
| Pokémon Box: Ruby & Sapphire | 1 | Yes |
| Pokémon Colosseum | 1 | Yes |
| Pokémon XD: Gale of Darkness | 1 | Yes |
| Resident Evil Zero | 3 | Yes |
| Skies of Arcadia Legends | 1 | Yes |
| Sonic Adventure 2: Battle | 1 | Yes |
| Sonic Adventure DX | 1 | Yes |
| SoulCalibur II (GameCube) | 3 | Yes |
| Star Fox Adventures | 1 | Yes |
| Super Mario Sunshine | 1 | Yes |
| Super Monkey Ball | 1 | Yes |
| Super Smash Bros. Melee | 1 | Yes |
| Tales of Symphonia | 1 | Yes |
| The Legend of Zelda: Four Swords Adventures | 1 | Yes |
| The Legend of Zelda: Majora's Mask (GameCube) | 2 | Yes |
| The Legend of Zelda: Ocarina of Time (GameCube) | 6 | Yes |
| The Legend of Zelda: Ocarina of Time Master Quest (GameCube) | 3 | Yes |
| The Legend of Zelda: The Wind Waker | 1 | Yes |
| The Legend of Zelda: Twilight Princess (GameCube) | 1 | Yes |
| TimeSplitters 2 (GameCube) | 1 | Yes |
| Wave Race: Blue Storm | 1 | Yes |

These GameCube games accept only some regions:

- Animal Crossing, Mario Party 5, Pikmin, and Pokémon Box: Europe and USA.
- Mario Party 4, Mario Party 6, and Pikmin 2: USA.
- Super Monkey Ball: USA and Japan.
- Tales of Symphonia: USA, Germany, and Japan.

GameCube Ocarina of Time covers the disc it shares with Master Quest and the Collector's Edition. GameCube Majora's Mask covers the Collector's Edition. The original The Legend of Zelda and Zelda II from the Collector's Edition are not supported.

Some GameCube games keep older copies of a save. When the newest copy is damaged, the editor opens the newest valid one. It gives no warning. In Pikmin and Pikmin 2, a file with no valid copy is not shown.

### Nintendo Wii

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Dragon Ball Z: Budokai Tenkaichi 2 (Wii) | 2 | No |
| Muramasa: The Demon Blade | 1 | Yes |
| Super Mario Galaxy | 1 | Yes |
| Super Mario Galaxy 2 | 1 | Yes |
| Super Smash Bros. Brawl | 2 | No |
| The Legend of Zelda: Twilight Princess (Wii) | 1 | No |

### Nintendo 3DS

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Animal Crossing: New Leaf | 2 | Yes |
| Dragon Quest VII: Fragments of the Forgotten Past | 1 | Yes |
| Final Fantasy Explorers | 1 | No |
| Kid Icarus: Uprising | 1 | No |
| Kirby's Blowout Blast | 1 | No |
| Mario Kart 7 | 1 | Yes |
| Pokémon Omega Ruby and Alpha Sapphire | 1 | Yes |
| Pokémon X and Y | 1 | Yes |
| Rhythm Heaven Megamix | 1 | No |
| The Legend of Zelda: A Link Between Worlds | 1 | Yes |
| Theatrhythm Final Fantasy Curtain Call | 1 | No |

Nintendo 3DS profiles edit decrypted save files.

Pokémon X, Y, Omega Ruby, and Alpha Sapphire leave boxes, the party, the Pokédex, and items unchanged.

Animal Crossing: New Leaf leaves names and items unchanged. Kid Icarus: Uprising leaves weapons and records unchanged. Final Fantasy Explorers leaves items and equipment unchanged.

### Sega Master System

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Golden Axe Warrior | 1 | Yes |
| Phantasy Star | 10 | No |

A Phantasy Star save does not record its region. With the other region's profile, the save name shows other characters or the save does not open.

### Sega Genesis

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Landstalker: The Treasures of King Nole | 5 | Yes |
| Phantasy Star II | 3 | Yes |
| Phantasy Star IV | 4 | Yes |
| Shining Force II | 2 | Yes |
| Shining Force | 3 | No |
| Shining in the Darkness | 4 | Yes |
| Soleil | 5 | No |
| Sonic 3 | 3 | No |
| Sword of Vermilion | 4 | Yes |

Each profile of an automatically recognized game covers one save layout. The editor selects it.

The editor refuses a file whose empty end was cut off. The 8,240-byte Landstalker file that the Gens emulator writes does open.

### Sega CD

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Shining Force CD | 3 | Yes |
| Sonic the Hedgehog CD | 2 | Yes |

The editor finds Sonic CD and Shining Force CD saves in the backup RAM directory. Saves from other games in the same file do not change.

### Sega 32X

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Knuckles' Chaotix | 2 | Yes |

### Sega Saturn

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Shining Force III | 4 | Yes |
| Shining the Holy Ark | 9 | Yes |

### Sega Dreamcast

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Marvel vs. Capcom 2: New Age of Heroes | 1 | Yes |
| Sonic Adventure | 1 | Yes |

A memory card image that holds both games opens Marvel vs. Capcom 2.

### PC Engine CD

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Castlevania: Rondo of Blood | 1 | No |

### PlayStation 2

Each profile edits one file of a save. For .hack, it edits the system file joined with the twelve slot files. Containers are a memory card (`.ps2`, with or without ECC error-correction codes), `.psu`, and a PS2 `.psv`. A card, `.psu`, or `.psv` is rewritten in place. A card's ECC is recomputed. A PS2 `.psv` keeps its stored signature, which this editor cannot recompute. An edited file therefore needs re-signing, and the editor warns about it.

An unselected container lists every catalog game that has a complete save in it. A single match opens without a choice. A card that holds one game in several slot directories lists one candidate per directory, as `GAME_ID@DIRECTORY`. `--game GAME_ID@DIRECTORY` selects that directory. A plain `GAME_ID` selects the first. An unknown directory is an error that lists the available ones.

| Game | Profiles |
| --- | ---: |
| .hack//Infection | 2 |
| .hack//Mutation | 2 |
| .hack//Outbreak | 2 |
| .hack//Quarantine | 1 |
| 007: Agent Under Fire | 1 |
| Dead or Alive 2 | 1 |
| Devil May Cry | 11 |
| Dragon Ball Z: Budokai Tenkaichi 2 | 1 |
| Dragon Quest: Journey of the Cursed King | 1 |
| Final Fantasy X | 1 |
| Grandia II | 1 |
| Jak and Daxter: The Precursor Legacy | 1 |
| Jak II | 1 |
| Kingdom Hearts II | 1 |
| Kingdom Hearts | 1 |
| Persona 3 FES | 2 |
| Persona 3 | 2 |
| Persona 4 | 1 |
| Ratchet & Clank | 1 |
| Ratchet & Clank: Going Commando | 1 |
| Ratchet & Clank: Up Your Arsenal | 1 |
| Shin Megami Tensei: Lucifer's Call | 1 |
| SoulCalibur II | 4 |
| The Bouncer | 1 |
| TimeSplitters 2 | 1 |

Jak and Ratchet & Clank cover Europe and USA. Persona 3 and Persona 3 FES cover Europe, USA, Japan, and Korea. Persona 4 covers USA.

Persona 3, Persona 3 FES, and Persona 4 leave names, personas, skills, items, social links, and the date unchanged. Jak edits only the newer bank. Ratchet & Clank leaves unlock flags and gadgets unchanged.

### PlayStation

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Breath of Fire III | 30 | Yes |
| Breath of Fire IV | 45 | Yes |
| Castlevania: Symphony of the Night | 60 | No |
| Chrono Cross | 30 | No |
| Crash Bandicoot 2: Cortex Strikes Back | 45 | No |
| Crash Bandicoot | 135 | No |
| CTR: Crash Team Racing | 45 | No |
| Final Fantasy IX | 105 | No |
| Final Fantasy Tactics | 30 | No |
| Final Fantasy VII | 105 | No |
| Final Fantasy VIII | 105 | No |
| Gran Turismo | 33 | No |
| Grandia | 75 | No |
| Kagero: Deception II | 45 | No |
| Rayman | 45 | No |
| Resident Evil Director's Cut | 75 | No |
| Resident Evil | 75 | No |
| Silent Hill | 45 | No |
| Tales of Phantasia | 15 | No |
| Tekken 2 | 45 | Yes |
| Tekken 3 | 45 | Yes |
| Tekken | 45 | No |
| Tomb Raider II Starring Lara Croft | 90 | No |
| Tony Hawk's Pro Skater 2 | 30 | No |
| Tony Hawk's Skateboarding | 45 | No |
| Yu-Gi-Oh! Forbidden Memories | 105 | No |

Breath of Fire III covers Europe and USA. Breath of Fire IV and Crash Bandicoot 2 cover Europe, USA, and Japan.

Breath of Fire III and IV leave names, stats, skills, items, and masters unchanged. Crash Bandicoot 2 leaves gems, crystals, and options unchanged.

### PlayStation Portable

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Dissidia 012 Duodecim Final Fantasy | 2 | Yes |
| Half-Minute Hero | 1 | Yes |

### PC (Steam)

| Game | Profiles | Automatic recognition |
| --- | ---: | --- |
| Rogue Legacy (manor file) | 1 | No |

## Editable fields

| Family                    | Fields                                                                                                                                                                                                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pokémon Generation I      | Trainer name, rival name, Trainer ID, occupied bag/PC item IDs and quantities, money, coins, play time, text speed, battle options, eight badges, and all 151 Pokédex owned/seen flags; Yellow adds Pikachu friendship, Pikachu Beach score, sound, and printer brightness |
| Pokémon Generation II     | Trainer name, Trainer ID, money, stored money, coins, play time, options, inventory, 16 badges, and all 251 Pokédex owned/seen flags                                                                                                                                       |
| Pokémon Generation III    | Trainer name, both Trainer IDs, gender, money, coins, play time including frames, options, bag and PC item IDs/quantities, eight badges, and all 386 Pokédex owned/seen flags; Emerald adds Battle Points                                                                  |
| Pokémon Generation IV     | Both Trainer IDs, gender, money, coins, play time, Battle Points, and badges (eight in Diamond/Pearl/Platinum, 16 in HeartGold/SoulSilver)                                                                                                                                 |
| Pokémon Generation V      | Trainer name, both Trainer IDs, gender, money, play time, Battle Points, eight badges, and inventory item IDs/quantities                                                                                                                                                   |
| Super Mario World         | Each file's 96 level flag bytes, 120 event flags, both players' submaps, animations, coordinates and tile pointers, four Switch Palaces, and exit count                                                                                                                    |
| Zelda: A Link to the Past | Player name, resources, health, equipment, inventory, bottles, magic, capacity upgrades, dungeon maps/compasses/keys, and progression for each file                                                                                                                        |

The Zelda resource fields cover rupees, bombs, and arrows. Its equipment fields cover swords, shields, armor, and gloves.

Generation I and II names accept up to seven supported game characters. The escapes `{` and `}` represent the PK and MN glyphs; each uses one game character.

Generation I and II item-list edits cover occupied slots. Generation II also exposes quantities for all 50 TMs and seven HMs, including zero. Key items have no stored quantity. Adding, removing, or reordering their item-list slots remains unsupported.

Generation III inventory fields include empty slots. Each slot has an item ID and quantity. Adding an item requires both values. Clearing a slot uses zero for both values. Item IDs use each game's numeric item table; a numeric ID does not prove that the item belongs in that pocket.

The Generation III slot counts, including PC storage, are 216 for Ruby/Sapphire, 236 for Emerald, and 216 for FireRed/LeafGreen. PC quantities remain unencrypted. Bag quantities retain the game's encryption.

Generation III owned flags also set all three seen copies. Clearing a seen flag also clears its owned flag. Previews include these related changes. Conflicting explicit assignments are rejected.

GoldenEye 007 best times mark easier unset difficulties as cleared, and clearing a time resets those markers. Setting Wide or Cinema screen mode clears the other; the 16:9 ratio option is independent. Previews include these related changes.

Numeric fields expose the ranges in `save export-schema`. A representable value does not establish a playable combination of progression flags, inventory, or player coordinates.

Zelda dungeon fields cover all 14 dungeon entries. Progression includes the game state, map icon, spawn point, saved world, and named story flags. A file name contains at most six supported ASCII characters.

## Read-only fields

| Family                 | Fields                                         |
| ---------------------- | ---------------------------------------------- |
| Pokémon Generation I   | Current PC box and formatted play-time summary |
| Pokémon Generation II  | Formatted play-time summary                    |
| Pokémon Generation III | Formatted play-time summary and security key   |
| Pokémon Generation IV  | Formatted play-time summary                    |

## Recognition

Recognition returns `recognized`, `ambiguous`, or `unsupported`. An ambiguous result needs an explicit game choice.

Red and Blue remain ambiguous without a selected game. The same rule applies to Gold/Silver, Ruby/Sapphire, and FireRed/LeafGreen.

Generation IV uses the block layout and stored game version after both save-block checks pass. Generation V checks the stored version and every primary block checksum, including the checksum table. Zelda uses its file marker and checksum. Super Mario World checks the file checksum and its backup.

## Integrity rules

- Generation I checks its complemented byte checksum, packed-decimal values, and inventory markers. Edits preserve the box storage and other bytes outside the edited fields and checksum.
- Generation II checks primary and backup additive checksums. Edits need both copies to pass.
- Generation III checks all 14 sections. It changes only the active slot and each affected section checksum.
- Generation IV checks redundant copies, block footers, counters, signatures, sizes, and CRC-16 (cyclic redundancy check) checksums.
- Generation V repairs each changed block checksum, its table entry, and the checksum table itself. Other bytes, including backup storage, stay unchanged. Invalid primary checksums block editing.
- Super Mario World rewrites both copies of each edited file and preserves unedited files. One valid copy can repair its damaged twin.
- Zelda checks three primary files and their duplicate copies. It rewrites both copies only for an edited file.
- A schema that verifies a game checksum reports integrity `valid`. A schema with no game checksum reports a `checksums_absent` warning.

Every write starts from a copy. The handler reparses the result before it returns the edited bytes.

Generation III chooses the newest complete valid slot. Each slot has 14 sections with IDs, signatures, counters, and checksums. An empty backup slot permits editing with a warning and stays empty. A damaged backup slot blocks editing, even if the active slot passes. No complete valid slot means no editable save.

Procedure: [How to use the online game save editor](../how-to/edit-gen3-saves.md).

## Save generation

Some profiles support fresh generation. They belong to these games:

- Super Mario World
- The Legend of Zelda: A Link to the Past
- Super Mario 64
- Mario Kart 64
- GoldenEye 007

The catalog has fresh generation for these profiles:

- Super Mario World (original definition)
- File 1 of Super Mario World
- A Link to the Past (original definition)
- File 1 of A Link to the Past
- Super Mario 64 Mario A
- Mario Kart 64
- GoldenEye 007 File 1

Every other catalog profile requires a template.

Super Mario World and A Link to the Past each have two generation choices that write identical bytes. The browser shows one card per game, with one button per file of a multi-file save (**File 1**, **File 2**, and so on). A game that has only per-file profiles shows its name and those buttons:

| Browser choice | Game ID                                                              | Editable properties                                                                                                      |
| -------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Game card      | `super-mario-world`, `zelda-a-link-to-the-past`                      | Every file in the save. Zelda shows named equipment, inventory, and progress choices.                                    |
| File 1 button  | `super-mario-world-schema`, `zelda-a-link-to-the-past-file-1-schema` | File 1 and its backup; other files are preserved. Zelda shows raw numeric codes and raw name glyphs instead of choices.  |

For Super Mario World the two choices expose the same 233 properties in File 1. The properties differ only for Zelda: 122 against 127.

Super Mario World starts with one file at Yoshi's House, the original initial movement flags, a matching backup, and two empty slots.

The Zelda save follows the original file initialization. Its image contains one file named `LINK`, three hearts, no acquired equipment, a valid backup, and two empty file slots. Its bytes follow the original game's file initialization. The browser shows only editable properties for a fresh save; the full document retains its read-only metadata.

Fresh Pokémon generation is unavailable because structure and checksum checks do not prove a playable game state. Earlier generated Pokémon files may pass those checks while missing game initialization data. Pokémon templates require a save made by the matching game. Direct Rust handler calls enforce the same generation capability; synthetic Pokémon initializers remain test-only.

Template generation supports every editable registry entry. It validates an existing save, applies optional field assignments, and writes a separate file. Without assignments, the output is byte-identical to the template. Container wrappers are retained. A template cannot be the output path.

`save list-games` reports the game definitions and the IDs that support fresh generation. `save create` requires an output path unless it runs with `--dry-run`.

Procedures: [Create saves in the browser](../how-to/create-game-saves-browser.md) and [Create saves with the CLI](../how-to/create-game-saves-cli.md).

## Built-in schema catalog

The application includes every supported game definition in its default registry. The catalog contains 2035 profiles. They are the original Pokémon, Super Mario World, and A Link to the Past definitions and 2013 additional profiles. Existing IDs remain stable, including IDs that end in `-schema`. The catalog and its profile counts are in [`data/save-schemas/README.md`](../../data/save-schemas/README.md).

The original game families retain automatic recognition. These additional families are also recognized without a game selection, by their Controller Pak note serial, Saturn backup RAM file name, FlashRAM signature and checksum, save signature, save checksums, or PS1 card block:

- Super Nintendo: Final Fantasy IV, Final Fantasy V, Lufia & The Fortress of Doom, Seiken Densetsu 3, and Yoshi's Island.
- Game Boy: Metroid II: Return of Samus.
- Game Boy Color: Dragon Warrior Monsters, Pokémon Pinball, and Stranded Kids.
- Game Boy Advance: Final Fantasy Tactics Advance, Fire Emblem: The Sacred Stones, Kirby & The Amazing Mirror, Mega Man Battle Network 1 to 6, Metroid Fusion, Metroid: Zero Mission, Pokémon Mystery Dungeon: Red Rescue Team, Pokémon Pinball: Ruby & Sapphire, and Tactics Ogre: The Knight of Lodis.
- Nintendo 64: Blast Corps (Controller Pak), Castlevania, Gex 64: Enter the Gecko, Holy Magic Century, Kirby 64: The Crystal Shards, Micro Machines 64 Turbo, Mystical Ninja 2 Starring Goemon, Ogre Battle 64: Person of Lordly Caliber, Perfect Dark, Rayman 2: The Great Escape, and The Legend of Zelda: Majora's Mask.
- Nintendo Entertainment System: Crystalis, Dragon Warrior, Dragon Warrior III, Dragon Warrior IV, EarthBound Beginnings, Final Fantasy II and III (Famicom), The Legend of Zelda, Ultima: Quest of the Avatar, and Zelda II: The Adventure of Link.
- Nintendo DS: Animal Crossing: Wild World, Chrono Trigger, Dragon Quest IV, Dragon Quest IX, Dragon Quest Monsters: Joker, Dragon Quest Monsters: Joker 2 Professional, Dragon Quest V, Etrian Odyssey I and II, Final Fantasy III, Final Fantasy IV, Final Fantasy Tactics A2, The Legend of Zelda: Spirit Tracks, Mario & Luigi: Bowser's Inside Story, Mario Kart DS, New Super Mario Bros., Pokémon Mystery Dungeon: Blue Rescue Team, Pokémon Mystery Dungeon: Explorers of Sky and Explorers of Time / Darkness, Super Mario 64 DS, Tomodachi Collection, and WWE SmackDown vs. Raw 2010.
- Sega Genesis: Landstalker, Phantasy Star II, Phantasy Star IV, Shining Force II, Shining in the Darkness, and Sword of Vermilion.
- Sega CD: Shining Force CD and Sonic the Hedgehog CD.
- Sega 32X: Knuckles' Chaotix.
- Sega Master System: Golden Axe Warrior.
- Sega Saturn: Shining Force III and Shining the Holy Ark.
- PlayStation: Breath of Fire III, Breath of Fire IV, Tekken 2, and Tekken 3.
- Nintendo 3DS: Animal Crossing: New Leaf, Dragon Quest VII: Fragments of the Forgotten Past, Mario Kart 7, Pokémon Omega Ruby and Alpha Sapphire, Pokémon X and Y, and The Legend of Zelda: A Link Between Worlds.

GameCube, PSP, and Dreamcast titles marked **Yes** in [Games by platform](#games-by-platform) are recognized unselected. So are Super Mario Galaxy, Super Mario Galaxy 2, and Muramasa: The Demon Blade on Wii. They are recognized by game and maker code or by signature and checksums. Super Smash Bros. Brawl, Twilight Princess (Wii), and Budokai Tenkaichi 2 (Wii) need a game selection. A PlayStation 2 card, `.psu`, or `.psv` is recognized by the save files it holds. Final Fantasy Explorers, Kid Icarus: Uprising, Kirby's Blowout Blast, Rhythm Heaven Megamix, Theatrhythm Curtain Call, and Rogue Legacy have no signature and need a game selection.

A file can hold several slots of one game, such as two filled Shining the Holy Ark files, both Majora's Mask files, or two GameCube Ocarina of Time files. It recognizes as ambiguous between those slot profiles. Every other additional profile requires explicit game selection.

A profile represents one fixed slot, player, region, or storage variant. Profile count is not title count. The browser shows one card per title; a title with several regions or card blocks lists them in a **Region and card block** select beside an **Open** button. A compatible physical format or save size does not make an unrecognized game editable.

Controller Pak (`.mpk`) files are accepted for the games that list a Controller Pak size. The editor reads that game's note from the pak. The pak can be a 32 KiB pak or any of the four paks of a 128 KiB Mupen64Plus set. Edits go back into the same pages. Every other pak byte stays unchanged. A pak without that note, or with several, is rejected.

Some games keep each save slot in its own note. Rayman 2 and Micro Machines 64 Turbo use up to three same-serial notes, Blast Corps and Ogre Battle 64 four, and Gex 64 and Holy Magic Century up to sixteen. Rayman 2, Micro Machines 64 Turbo, Ogre Battle 64, Gex 64, and Holy Magic Century reject a pak with more notes than slots. Mystical Ninja 2 and Castlevania keep their slots in regions of one note.

Shining Force III (scenarios 1 to 3) and Shining the Holy Ark read one internal Sega Saturn backup RAM file. The image is 32 KiB, or 64 KiB with data on odd bytes. The profile names the file by text its name contains. When several files match, each is one slot, ordered by name; a slot with no file is rejected. Edits change only that slot's file data bytes, and every other backup RAM byte stays unchanged. External cartridge RAM and raw emulator hook files are not accepted.

Tekken 2 and Tekken 3 store their payload obfuscated with a chained byte cipher. The editor decodes it before reading fields, verifies the checksum on the decoded bytes, and encodes it again on output.

The built-in definitions use the shared storage, layout, checksum, recovery, and text engines. Game-specific Rust callbacks implement rules that need conditional fields, checked arithmetic, or linked writes. The CLI and browser use the same registry and editing engine.

Adding or changing a game definition requires an application update. The CLI does not load layout packs, and the browser does not import them. `save export-schema` exports the fields of an inspected save for user interfaces and automation. Its JSON output is not an importable game definition.

Integer and packed-decimal fields use their stored range unless a definition sets a narrower constraint. A stored value or combination can still be invalid during play. Link’s Awakening, Final Fantasy VI, Chrono Trigger, ActRaiser, and Mystic Quest Legend accept an edit when its result keeps every quantity within its stored capacity, so an edit can repair a save that already exceeds one. An edit whose result still exceeds a capacity is rejected with that rule's error code and writes nothing. Unknown numeric choice values appear as `raw:<decimal>` and survive unrelated edits.

## Save containers

The editor removes these wrappers before recognition and puts them back on output. The wrapper metadata survives unchanged. If the container has a checksum, the editor updates it to match the changed save.

| Container                         | Extensions     | Layout                                                      | Checksum             |
| --------------------------------- | -------------- | ----------------------------------------------------------- | -------------------- |
| GameShark SP save (SharkPortSave) | `.sps`, `.xps` | Length-prefixed strings, a 28-byte game block, the raw save | Recomputed on output |
| GameShark SP snapshot             | `.gsv`         | 1072-byte header, then the raw save: 128 KiB, or the size its save type gives in a shorter file. EEPROM saves have each 8 bytes reversed | None                 |
| DeSmuME save                      | `.dsv`         | Raw save, then a 122-byte footer                            | None                 |
| DexDrive memory card              | `.gme`         | 3904-byte header, 128 KiB raw card                          | None                 |
| Virtual Game Station memory card  | `.mem`, `.vgs` | 64-byte header, 128 KiB raw card                            | None                 |
| PS3 PlayStation save              | `.psv`         | 132-byte header, one save of 8 KiB blocks                   | Recomputed on output |
| Dreamcast VMU (Visual Memory Unit) | `.bin`, `.dci` | 128 KiB VMU image, or a single-file export with reversed words | File CRC checksum recomputed |
| GameCube card file                | `.gci`         | 0x40-byte directory entry, then 0x2000-byte blocks          | None                 |
| PSP PlayStation memory card       | `.vmp`         | 128-byte header, 128 KiB raw card                           | Recomputed on output |
| PS2 memory card                   | `.ps2`         | 8 MiB card, with or without ECC                             | ECC recomputed       |
| PS2 PowerSave                     | `.psu`         | 512-byte entry headers, one save                            | None                 |
| PS2 save export                   | `.psv`         | One PS2 save, saved type 2                                  | Not recomputed; warns |
| PS2 Action Replay MAX save        | `.max`         | LZARI-packed files of one save                              | Written as `.psu`    |
| PS2 CodeBreaker save              | `.cbs`         | Encrypted, zlib-packed files of one save                    | Written as `.psu`    |
| PS2 SharkPort or X-Port save      | `.sps`, `.xps` | One save, with a header for each file                       | Written as `.psu`    |
| PlayStation single save           | `.mcs`, `.ps1` | 128-byte card directory frame, one save of 8 KiB blocks     | None                 |
| PlayStation Action Replay save    | `.psx`         | 54-byte header, one save of 8 KiB blocks                    | None                 |
| Action Replay DS save             | `.duc`, `.dss` | 500-byte or 164-byte header, the raw save                   | None                 |
| GameCube GameShark save           | `.gcs`         | 336-byte header, then 0x2000-byte blocks                    | None                 |
| GameCube MaxDrive save            | `.sav`         | 192-byte header, then 0x2000-byte blocks                    | None                 |
| GameCube memory card              | `.raw`, `.gcp` | 512 KiB to 16 MiB card with several games' saves            | None for save data   |
| Nintendo 64 DexDrive Controller Pak | `.n64`       | 4160-byte header, one pak or four                             | None                 |
| RetroArch compressed save         | `.srm`         | `#RZIPv` header, zlib or Zstandard chunks                   | Compressed again     |
| no$gba save                       | `.sav`         | 80-byte header, the raw save as it is or run-length packed  | A packed save is written unpacked |
| Save with a clock record          | `.sav`, `.srm` | Raw save, then a 16, 44, or 48-byte real-time clock record  | None                 |

A `.psv`, `.mcs`, `.ps1`, or `.psx` opens as a 128 KiB card with the save in block 1, and only the save's blocks go back into the file. The `.psv` and `.vmp` signatures are salted HMAC-SHA1 values that the editor recomputes with the keys the PS3 and PSP use. A signature that does not match produces a warning.

A GameShark SP checksum that does not match produces a warning, not a rejection. A DeSmuME footer whose padded size disagrees with the file produces a warning.

A cut or damaged file of a listed container is an error in a conversion, never a raw save.

The editor reads the three PS2 cheat device exports and writes the edited save as a `.psu`, which PS2 emulators and save tools import. The `container` details of `save identify` name the extension to write as `output_extension`.

A game edits its own file on a GameCube memory card, and every other save on the card stays unchanged.

`save identify` reports the container under `container`, the raw save size under `save_size`, and the file size under `file_size`.

## Save conversion

`save convert` and [Convert save](https://rom-weaver.com/convert-save) in the browser app write a save in another layout. Conversion reads the file layout only, so it takes saves from games that have no editor. The Save Editor's output step also lists the layouts of the edited save's system.

| Target | `--format` | Browser name | Source | Output |
| --- | --- | --- | --- | --- |
| Raw save | `raw` | Raw save | A raw save, or any [container](#save-containers) that holds one, except PS2 and Dreamcast files | The save chip's bytes |
| DeSmuME save | `dsv` | DeSmuME (.dsv) | As for raw, at 512 bytes, 8 KiB, 32 KiB, 64 KiB, or a power of two from 256 KiB to 64 MiB | Raw save and a 122-byte footer |
| GameShark SP save | `sps` | GameShark SP save (.sps) | As for raw, at 32, 64, or 128 KiB, and the game's ROM | SharkPortSave with a new checksum |
| GameShark SP snapshot | `gsv` | GameShark SP snapshot (.gsv) | As for raw, and an existing `.gsv` | The existing file's header and the new save |
| DexDrive memory card | `gme` | DexDrive memory card (.gme) | A 128 KiB PlayStation card, raw or wrapped | Card with a DexDrive header |
| Virtual Game Station memory card | `vgs` | Virtual Game Station card (.mem) | A 128 KiB PlayStation card, raw or wrapped | Card with a 64-byte header |
| PSP PlayStation memory card | `vmp` | PSP or PS Vita card (.vmp) | A 128 KiB PlayStation card, raw or wrapped | Signed card |
| Mupen64Plus combined save | `n64-srm` | Mupen64Plus combined save (.srm) | Separate Nintendo 64 files, or another combined save | 296,960-byte `.srm` |
| Separate Nintendo 64 files | `n64-files` | Separate Nintendo 64 files | A combined save, or separate files | `.eep`, `.mpk`, `.sra`, and `.fla` |
| PlayStation single saves | `mcs` | PlayStation single saves (.mcs) | A PlayStation card or single save, raw or wrapped | One `.mcs` for each save |
| PS3 PlayStation saves | `psv` | PS3 PlayStation saves (.psv) | A PlayStation card or single save, raw or wrapped | One signed `.psv` for each save |
| PlayStation 2 memory card | `ps2` | PlayStation 2 memory card (.ps2) | A PS2 card, `.psu`, `.psv`, `.max`, `.cbs`, `.sps`, or `.xps` | 8 MiB card with ECC |
| PlayStation 2 single saves | `psu` | PlayStation 2 single saves (.psu) | As for `ps2` | One `.psu` for each save |
| GameCube saves | `gci` | GameCube saves (.gci) | A GameCube card, `.gci`, `.gcs`, or MaxDrive `.sav` | One `.gci` for each save |
| Saturn backup RAM | `saturn-32k` | Saturn backup RAM, 32 KiB | Internal backup RAM of either size | 32 KiB |
| Saturn backup RAM bus dump | `saturn-64k` | Saturn backup RAM, 64 KiB dump | Internal backup RAM of either size | 64 KiB, with data on odd bytes |
| RetroArch save | `retroarch` | RetroArch save, by system | Any save of the chosen system | The file that system's RetroArch core reads |

The options change the result. The browser has no fill byte option.

| Option | Browser name | Targets | Effect |
| --- | --- | --- | --- |
| `--system SYSTEM` | System | `retroarch` | Names the system, and is required. The [RetroArch table](#retroarch-saves) lists the values. |
| `--size SIZE` | Save size | `raw` and the single-file emulator formats: `dsv`, `sps`, `gsv`, `gme`, `vgs`, `vmp` | Pads or trims the raw save before it is wrapped. Accepts bytes, or `K` and `M` suffixes, up to 128 MiB. |
| `--fill BYTE` | None | As for `--size` | The hexadecimal byte that pads a save. The default is `ff`. |
| `--truncate` | Cut data that doesn't fit | With a size | Lets a smaller size cut bytes that hold data. |
| `--swap-words` | Swap byte order between flashcart and emulator | `raw`, `n64-srm`, `n64-files`, `retroarch` for Nintendo 64 | Reverses each 32-bit word. The Nintendo 64 targets swap SRAM and FlashRAM only. |
| `--split-paks` | Write one file per Controller Pak | `n64-files` | Writes `-1.mpk` to `-4.mpk`, 32 KiB each, in place of one 128 KiB `.mpk`. |
| `--rom FILE` | Game Boy Advance ROM, or Genesis ROM | `sps`, `retroarch` for Genesis | Supplies the game name that emulators check on import, or how the Genesis save chip is wired. |
| `--template FILE` | Existing save in this format | `dsv`, `sps`, `gsv`, `gme`, `vgs`, `vmp`, `n64-srm`, `ps2`, `retroarch` for Nintendo 64 and PS2 | Copies the header or footer of an existing file. For a Nintendo 64 save, keeps its bytes for each device without a source file. For a PS2 card, adds the saves to that card. The CLI alone takes one for `sps`. |

- A smaller size removes a tail of `00` or `ff` bytes. Any other tail is an error unless cutting data is allowed.
- A round trip returns the raw save's bytes. A wrapper's own header or footer comes back byte for byte only from a template.
- A new `.dsv` names one of DeSmuME's save chip types. DeSmuME has no 128 KiB type.
- An `.sps` holds at least 64 KiB, so a 32 KiB save is padded and reported with a warning.
- A `.psv`, `.mcs`, or `.psx` source becomes a card that holds only that save.
- A target that writes one file for each save writes a single file when the source holds one save. Otherwise the CLI writes them into a folder, and the browser packs them into a ZIP.
- `-1.mpk` to `-4.mpk` at the end of a 32 KiB pak file's name put it in that slot. Paks without a number fill the free slots in order.
- A save added to a PS2 card replaces the one with the same directory name.
- A save with a damaged block chain is left out of a split PlayStation or GameCube card, with a warning.
- A raw save keeps its clock record. Any other single-file target drops it with a warning.
- `.eep`, `.sra`, `.fla`, and `.mpk` name their Nintendo 64 device. For any other extension, the size and the Controller Pak checksum decide.
- A combined save marks each device it lacks as blank: `ff` bytes for EEPROM, SRAM, and FlashRAM, and a formatted Controller Pak. Splitting writes no file for a blank device. RetroArch gives each pak a random serial number, so its own `.srm` files always give an `.mpk`.
- A 512-byte `.eep` is padded to the 2 KiB that Mupen64Plus uses, and splitting returns 2 KiB.
- Dreamcast VMU files, Saturn cartridge RAM, and emulator save states have no conversion. Neither have PSP, Nintendo 3DS, and Wii saves, which are folders of several files.

### RetroArch saves

The `retroarch` target writes what each system's RetroArch core reads. The browser's ROM Emulator runs the same cores and uses this conversion for a save that you drop on it.

| `--system` | System | Core save |
| --- | --- | --- |
| `nes`, `snes`, `gb`, `gba`, `sms` | NES, Super Nintendo, Game Boy and Game Boy Color, Game Boy Advance, Master System and Game Gear | Raw save, `.srm` |
| `nds` | Nintendo DS | Raw save, `.sav` |
| `n64` | Nintendo 64 | 296,960-byte Mupen64Plus save, `.srm` |
| `psx` | PlayStation | Raw 128 KiB card, `.srm` |
| `ps2` | PlayStation 2 | 8 MiB card with ECC, `.ps2` |
| `gamecube` | GameCube | One `.gci` for each save |
| `genesis` | Genesis and Mega Drive | Save RAM at its cartridge addresses, `.srm` |
| `saturn` | Sega Saturn | 64 KiB backup RAM bus dump, `.srm` |

- Mupen64Plus stores SRAM and FlashRAM with each 32-bit word reversed. For most games that the editor recognizes, the conversion finds the byte order from the data. Otherwise it keeps the bytes and warns; swap the words if the game finds no save.
- Some Genesis cartridges wire the save chip to every second byte. With the ROM, a save with its bytes back to back is spread over those addresses. Without the ROM, or when its header does not describe the save chip, the bytes are kept with a warning. A ROM with an `.smd` copier header or in an archive is not read.
- The Atari Lynx and Atari 7800 cores read no `.srm`, so they have no conversion.
- A wrapper of another system is an error. A raw save does not name its system, so it is not checked.

[Convert saves in the browser](../how-to/convert-game-saves-browser.md) and [from the CLI](../how-to/convert-game-saves-cli.md) give the procedures.

## Physical save formats

An unsupported save still gets a physical format guess from its raw size. The report lists every format below that matches, under `potential_formats`. A size match alone does not prove the platform. A format with a signature check sorts first and sets `signature_checked`.

| Platform                         | Formats                                                                                                             | Signature                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Game Boy and Game Boy Color      | Battery SRAM 512 B (MBC2), 2 KiB, 8 KiB, 32 KiB, 128 KiB                                                            | None                                                  |
| Game Boy Advance                 | EEPROM 512 B, EEPROM 8 KiB, SRAM 32 KiB, Flash 64 KiB, Flash 128 KiB                                                | None                                                  |
| Nintendo Entertainment System    | Battery WRAM 8 KiB                                                                                                  | None                                                  |
| Super Nintendo                   | Battery SRAM 2 KiB, 8 KiB, 32 KiB, 64 KiB, 128 KiB                                                                  | None                                                  |
| Nintendo 64                      | EEPROM 512 B, EEPROM 2 KiB, SRAM 32 KiB, FlashRAM 128 KiB, Controller Pak 32 KiB, Mupen64Plus Controller Pak set 128 KiB, Mupen64Plus combined save 290 KiB | None                                                  |
| Nintendo DS                      | 512 B, 8 KiB, 64 KiB, 128 KiB, 256 KiB, 512 KiB, 1 MiB, 8 MiB, 32 MiB                                               | None                                                  |
| Sega Genesis and Mega Drive      | Cartridge SRAM 8 KiB, 8,240 B, 16 KiB, 32 KiB, 64 KiB                                                               | None                                                  |
| Sega CD and Mega-CD | Internal backup RAM 8 KiB, internal backup RAM with a 64 KiB RAM cartridge, RAM cartridge 512 KiB | `SEGA_CD_ROM` near the end of the backup RAM |
| Sega Master System and Game Gear | Cartridge SRAM 8 KiB, 32 KiB                                                                                        | None                                                  |
| Sony PlayStation                 | Memory card 128 KiB                                                                                                 | `MC` at offset 0                                      |
| Sony PlayStation 2               | Memory card 8 MiB, 8 MiB with ECC                                                                                   | `Sony PS2 Memory Card Format ` at offset 0             |
| Nintendo GameCube                | Memory card file (`.gci`) of 1 to 5, 7, 9, 11, 12, 15, 17, 19, 21, 22, 27, 43, 48, 57, or 59 blocks                             | Alphanumeric game code and a valid directory entry    |
| PC Engine / TurboGrafx-CD         | Backup RAM 2 KiB | `HUBM` at offset 0 |
| Sega Saturn                      | Internal backup RAM 32 KiB, 64 KiB (16-bit dump)                                                                    | `BackUpRam Format` header, contiguous or on odd bytes |

The Mupen64Plus Controller Pak set is Mupen64Plus' own `.mpk`: four 32 KiB Controller Paks, 131,072 bytes in total. The Mupen64Plus combined save is the libretro core's `.srm`: EEPROM, four Controller Paks, SRAM, then FlashRAM, 296,960 bytes in total. Both are also opened as saves. A game edits only its own window of the file. That window is its EEPROM, the pak holding its note, SRAM, or FlashRAM, including word-swapped SRAM and FlashRAM. Every other byte of the file stays unchanged. PSP saves are per-game directories and have no entry.

## Unsupported data

Pokémon generations after V remain unsupported. These saves have no editor:

- variable-length or serialized PC formats (Bloodstained, Octopath Traveler, and similar)
- Final Fantasy VII Remake and Rebirth (over 8 MiB)
- the Rogue Legacy player file
- Fire Emblem: Path of Radiance
- the Sonic Adventure 2: Battle Chao file

Each Zelda game offers only the fields and physical variants that the catalog lists. In Generation I to V games, the editor does not change party Pokémon or box contents. In Pokémon Colosseum and Pokémon XD, it changes friendship, effort values, and individual values of party Pokémon. Generation IV and V Pokédex data and Generation IV inventory remain unsupported.

Fields absent from a game's schema have no editing path; this is not unrestricted byte editing.

A physical format match or a removed container does not make a save editable. Only games in the built-in registry have an editor. The browser editor rejects files with emulator save-state extensions such as `.state`, `.st0`, and `.ss0`; export the battery save instead.
