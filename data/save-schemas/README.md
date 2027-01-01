# Save schema source catalog

The application defines its save layouts and editing rules as typed Rust under [`crates/rom-weaver-save/src/schema/catalog/`](../../crates/rom-weaver-save/src/schema/catalog). This directory keeps the source attribution and license for those definitions. It does not contain runtime schema packs.

The default registry includes 2035 profiles. 22 come from the original seven game-family definitions, and 2013 are additional. Existing IDs remain stable, including IDs that end in `-schema`. A profile selects one fixed region, slot, player, or storage variant.

| Original catalog module | Games |
| --- | --- |
| `builtin_pokemon_gen1.rs` | Red, Blue, Yellow |
| `builtin_pokemon_gen2.rs` | Gold, Silver, Crystal |
| `builtin_pokemon_gen3.rs` | Ruby, Sapphire, Emerald, FireRed, LeafGreen |
| `builtin_pokemon_gen4.rs` | Diamond, Pearl, Platinum, HeartGold, SoulSilver |
| `builtin_pokemon_gen5.rs` | Black, White, Black 2, White 2 |
| `builtin_super_mario_world.rs` | Super Mario World |
| `builtin_zelda_alttp.rs` | The Legend of Zelda: A Link to the Past |

| Catalog module | Titles | Profiles | Fields | Creation |
| --- | ---: | ---: | ---: | --- |
| `donkey_kong_country.rs` | 1 | 6 | 672 | Template only |
| `donkey_kong_country_2_diddy_s_kong_quest.rs` | 1 | 3 | 240 | Template only |
| `donkey_kong_country_3_dixie_kong_s_double_trouble.rs` | 1 | 3 | 42 | Template only |
| `final_fantasy_nes.rs` | 1 | 1 | 311 | Template only |
| `mario_party.rs` | 1 | 1 | 219 | Template only |
| `mario_party_2.rs` | 1 | 1 | 284 | Template only |
| `pokemon_generation_i.rs` | 3 | 3 | 1,031 | Template only |
| `pokemon_generation_ii.rs` | 3 | 3 | 1,806 | Template only |
| `secret_of_mana.rs` | 1 | 4 | 52 | Template only |
| `solatorobo_red_the_hunter.rs` | 1 | 1 | 16 | Template only |
| `super_mario_64.rs` | 1 | 4 | 180 | Mario A fresh; other profiles template |
| `super_mario_kart.rs` | 1 | 1 | 364 | Template only |
| `super_mario_rpg.rs` | 1 | 4 | 68 | Template only |
| `super_mario_world.rs` | 1 | 3 | 699 | File 1 fresh; all profiles template |
| `super_metroid.rs` | 1 | 6 | 96 | Template only |
| `wario_land_super_mario_land_3.rs` | 1 | 1 | 210 | Template only |
| `zelda_a_link_to_the_past.rs` | 1 | 3 | 381 | File 1 fresh; all profiles template |
| `f_zero.rs` | 1 | 1 | 663 | Template only |
| `game_and_watch_gallery_3.rs` | 1 | 1 | 47 | Template only |
| `kirbys_adventure.rs` | 1 | 9 | 27 | Template only |
| `actraiser.rs` | 1 | 3 | 126 | Template only |
| `capcom_gba_eeprom.rs` | 2 | 2 | 70 | Template only |
| `chrono_trigger.rs` | 1 | 3 | 324 | Template only |
| `diddy_kong_racing.rs` | 1 | 1 | 589 | Template only |
| `donkey_kong_land.rs` | 1 | 1 | 369 | Template only |
| `f_zero_maximum_velocity.rs` | 1 | 1 | 1938 | Template only |
| `f_zero_x.rs` | 1 | 1 | 874 | Template only |
| `final_fantasy_vi.rs` | 1 | 3 | 993 | Template only |
| `lylat_wars.rs` | 1 | 1 | 601 | Template only |
| `mario_kart_64.rs` | 1 | 1 | 209 | Fresh |
| `mission_impossible.rs` | 1 | 1 | 24 | Template only |
| `mystic_quest_legend.rs` | 1 | 3 | 486 | Template only |
| `pokemon_trading_card_game.rs` | 1 | 1 | 506 | Template only |
| `super_punch_out.rs` | 1 | 8 | 88 | Template only |
| `wario_land_3.rs` | 1 | 1 | 193 | Template only |
| `zelda_oracle_of_ages.rs` | 1 | 3 | 381 | Template only |
| `zelda_oracle_of_seasons.rs` | 1 | 3 | 348 | Template only |
| `sonic_3.rs` | 1 | 3 | 136 | Template only |
| `shining_force.rs` | 1 | 3 | 54 | Template only |
| `soleil.rs` | 1 | 5 | 84 | Template only |
| `castlevania_aria_of_sorrow.rs` | 1 | 1 | 38 | Template only |
| `castlevania_circle_of_the_moon.rs` | 1 | 1 | 96 | Template only |
| `snowboarding_1080.rs` | 1 | 1 | 74 | Template only |
| `wario_land_ii.rs` | 1 | 1 | 208 | Template only |
| `yoshis_story.rs` | 1 | 3 | 39 | Template only |
| `zelda_links_awakening.rs` | 1 | 4 | 288 | Template only |
| **Total** | **51** | **118** | **16,544** | **4 fresh profiles** |

The default registry has 7 fresh profiles:

- the 4 in these modules
- the two original Super Mario World and A Link to the Past definitions
- GoldenEye 007 File 1

Fresh creation uses a verified initializer. Template creation starts from an existing valid save and preserves bytes outside the requested edits and integrity repairs. A profile without an initializer cannot create a fresh save.

The A Link to the Past profiles require a valid primary file. They accept a stale backup and replace it from the repaired primary after an edit. They do not recover a damaged primary from its backup. The Super Mario World profiles require matching primary and backup files.

The GoldenEye 007 profiles accept 512-byte EEPROM saves and copies padded to 2 KiB. Edits repair only the selected file's live record; other records, the header, and trailing padding remain unchanged. They require a valid checksum on that record.

The Super Mario 64 profiles accept 512-byte EEPROM saves and copies padded to 2 KiB. Edits repair both copies of the selected Mario file and both options records. Other Mario files and trailing padding remain unchanged. These profiles require valid primary file and options checksums; they do not recover a damaged primary from its backup.

Integer and packed-decimal fields use the full stored range unless the source proves a narrower storage rule. A game can reject combinations that fit the storage. A definition can also require that the edited result satisfy a rule, such as current quantities not exceeding capacity. An edit passes when its result satisfies the rule, so an edit can repair a save that already breaks it, unless the definition also disables editing for that violation through a document check (A Link to the Past does). An edit whose result still breaks the rule is rejected with that rule's error code and nothing is written; a save that already breaks a rule keeps the rule's code even when a document check also disables editing. Raw numeric options can include states that normal play does not produce.

The Generation I and II definitions use Rust loops and shared constructors for repeated Pokédex fields. Their field IDs and byte locations remain unchanged. Shared choices define `fast` (1), `medium` (3), and `slow` (5). Every Pokémon profile requires a template.

<!-- START doctoc -->
## Table of contents

- [Additional save editors](#additional-save-editors)
- [Sources and attribution](#sources-and-attribution)
- [Additional handheld and Nintendo 64 profiles](#additional-handheld-and-nintendo-64-profiles)
- [GameCube, PlayStation 2, and other platform profiles](#gamecube-playstation-2-and-other-platform-profiles)

<!-- END doctoc -->


## Additional save editors

These profiles require a game-made template. [Games by platform](../../docs/reference/save-editor.md#games-by-platform) shows which games are recognized without a game selection.

The profiles expose only the fields listed here. Checksums and structural validation do not establish that a synthetic save is playable. Nor do they establish that an arbitrary combination of field values is.

| Games | Profiles | Accepted storage | Editable scope |
| --- | ---: | --- | --- |
| Sonic Advance, Sonic Advance 2, Sonic Advance 3 | 3 | Raw 64 KiB GBA Flash | Emerald, character, and menu unlock flags; selected rotating record only |
| Wario Land 4 | 1 | Raw 32 KiB GBA SRAM, or its first 8 KiB, Europe/USA | Difficulty, medals, stored money, and the Super Hard Mode unlock in occupied files |
| Konami Krazy Racers | 1 | Raw 32 KiB GBA SRAM, or its first 8 KiB, Europe/USA | Coins, item quantities, and character unlocks in occupied files |
| WarioWare, Inc.: Minigame Mania | 1 | Raw 32 KiB GBA SRAM, or its first 8 KiB | Gender and independently stored high scores |
| Castlevania: Harmony of Dissonance | 1 | Raw 32 KiB GBA SRAM | Gold, experience, level, maximum HP and MP; linked gold and level previews |
| Advance Wars | 1 | Raw 64 KiB GBA Flash, or padded to 128 KiB | Points and coins in the selected system record |
| Golden Sun, Golden Sun: The Lost Age | 6 | Raw 64 KiB GBA Flash, or padded to 128 KiB | Gold with its preview and step count; fixed file profiles |
| Kuru Kuru Kururin | 1 | Raw 32 KiB GBA SRAM | Rank, difficulty, and independent unlocks; selected section only |
| The Legend of Zelda: The Minish Cap | 1 | Raw 8 KiB GBA EEPROM with reversed eight-byte words | Mysterious Shell quantities in occupied files |
| Sonic Rush | 1 | Raw 8 KiB DS save | Independently stored menu fields in the selected rotating record |
| Castlevania: Dawn of Sorrow, Castlevania: Order of Ecclesia | 2 | Raw 8 KiB DS save | Gold in occupied files; Dawn of Sorrow also exposes mode unlocks |
| Game Boy Camera | 1 | Raw 128 KiB Game Boy SRAM | Packed-decimal record counts and Space Fever II/Ball high scores; photo data preserved |
| Kingdom Hearts: Chain of Memories | 1 | Raw 32 KiB GBA SRAM | Shared Riku Story/Link unlock and title-screen choice/switch |
| Bomberman 64 | 3 | Canonical 512 B N64 EEPROM, or padded to 2 KiB | Playtime, hard difficulty, and Rainbow Palace; fixed slot profiles |
| Super Smash Bros | 1 | Canonical 32 KiB N64 SRAM | Independent unlocks and arcade score/bonus fields |
| Paper Mario | 4 | 128 KiB N64 FlashRAM, canonical or word-swapped | Coins, Star Pieces, and Star Points; newest occupied record for each file |
| The Legend of Zelda: Ocarina of Time | 3 | Canonical 32 KiB N64 SRAM | Death count and rupees in the basic wallet range, 0–99; primary/backup recovery and paired writes |
| Banjo-Kazooie | 3 | Canonical 512 B N64 EEPROM, or padded to 2 KiB | Eggs, red feathers, and gold feathers; fixed file profiles |
| GoldenEye 007 | 4 | Canonical 512 B N64 EEPROM, or padded to 2 KiB | Mission times with their cleared markers, cheats, and options; fixed file profiles |
| Banjo-Tooie | 3 | Canonical 2 KiB N64 EEPROM | Egg, feather, honeycomb, glowbo, and other inventory counters; fixed file profiles |
| Donkey Kong 64 | 3 | Canonical 2 KiB N64 EEPROM | Health, characters, basic moves, coins, banana fairies, battle crowns, boss keys, and locks; fixed file profiles |
| Pokémon Snap | 2 | 128 KiB N64 FlashRAM, canonical or word-swapped | Challenge scores, furthest unlocked course with its mirrored word, and control options; Europe/USA/Australia and Japan profiles |
| Mystical Ninja Starring Goemon | 3 | Controller Pak note, or a raw 3,840-byte note | Location, character roster and powers, items, castles, fortune dolls, and visited places in each occupied slot; CRC repair per slot; Europe, USA, and Japan profiles |
| Mystical Ninja 2 Starring Goemon, Japan | 4 | Canonical 32 KiB N64 SRAM | Sound in the options record; location, character roster, powers, costumes, and per-player stats in each occupied slot; CRC repair per record |
| Mystical Ninja 2 Starring Goemon, Europe/USA | 8 | Controller Pak note (raw 0x700 or 0x800 bytes, or 32 KiB pak) | Sound and, in Europe, language in the options record; the Japan slot fields in each occupied slot; CRC repair per record |
| Blast Corps, EEPROM | 1 | Canonical 512 B N64 EEPROM | Name, money, time attack, current level, scientists, vehicles, level medals, communication points, and clear times; derived progression, clear-time words, and checksum rewritten |
| Blast Corps, Controller Pak | 8 | Four Controller Pak notes, one per slot, Europe/USA or Japan | Name, money, time attack, current level, scientists, vehicles, level medals, and communication points; derived progression and the level's flag words rewritten; per-level times not exposed |
| Kirby 64: The Crystal Shards | 1 | Three files in a 512-byte or 2 KiB N64 EEPROM | Crystal shards; file checksum |
| Perfect Dark | 4 | 2 KiB N64 EEPROM, or a Controller Pak note for Europe, USA, or Japan | Agent names and best mission times; file checksums |
| Castlevania (Nintendo 64) | 8 | Game note (nine pages, ND3E/ND3P) in a 32 KiB Controller Pak, Europe/USA; no EEPROM exists | Difficulty, character, costume, time, location, health, jewels, gold, endings, unlockables, and items in each of four slots; slot checksums repaired; Japan not supported |
| The Legend of Zelda: Majora's Mask | 2 | 128 KiB N64 FlashRAM, Europe/USA, canonical or word-swapped dumps | Core fields in two files: rupees, health, magic, equipment, items, masks, bottles, songs, owl statues, and Bombers' Notebook; checksum repaired in the selected main or owl area |
| Holy Magic Century | 5 | Controller Pak notes (raw 8 KiB or 32 KiB pak), Europe/USA/Japan/France/Germany | Playtime, stats, elements, experience, location, inventory, and defeated bosses in each of 16 note slots; spirit and chest flags not exposed; no checksum |
| Rayman 2: The Great Escape | 2 | Up to three 256-byte Controller Pak notes (raw 0x300 or 32 KiB pak), Europe/USA | Level, health, power fists, lums, cages, masks, best times, and options per slot; both checksum words repaired |
| Micro Machines 64 Turbo | 2 | Up to three 2 KiB Controller Pak notes (raw 0x1800 or 32 KiB pak), Europe/USA | Character, races, wins, progressions, challenge results, record times, and vehicle levels and stats per slot; masked region decoded; no checksum |
| Shining Force III | 4 | Internal Sega Saturn backup RAM, 32 KiB or 64 KiB interleaved; one profile per scenario and file slot | Gold, playtime, and the first 20 (scenario 1) or 40 (scenario 2) party members' level, experience, HP, MP, and stats; scenario 3 exposes gold and playtime only; byte-sum checksum repaired |
| Shining the Holy Ark | 9 | Internal Sega Saturn backup RAM, 32 KiB or 64 KiB interleaved | Gold, playtime, and the eight party members' HP, MP, and stats; byte-sum checksum repaired |
| Tekken | 45 | Single-block save in a raw 128 KiB PS1 card | Difficulty and character unlocks |
| Tekken 2 | 45 | Single-block save in a raw 128 KiB PS1 card, Europe/USA/Japan | Character unlock and defeated flags, survivor and usage records, and options and key presets; obfuscated payload decoded, checksum repaired |
| Tekken 3 | 45 | Single-block save in a raw 128 KiB PS1 card, Europe/Australia/USA/Japan | Character, costume, and mode unlocks, arcade completion, Tekken Force, survivor and usage records, and options and key presets; obfuscated payload decoded, checksum repaired |
| Breath of Fire III | 30 | Single-block save in a raw 128 KiB PS1 card, Europe/USA | Zenny, and each character level, experience, HP, and AP; block checksum |
| Breath of Fire IV | 45 | Single-block save in a raw 128 KiB PS1 card, Europe/USA/Japan | Zenny, game points, and each character level, experience, HP, and AP; block checksum |
| Crash Bandicoot | 135 | Single-block save in a raw 128 KiB PS1 card, Europe/USA/Japan; one profile for each of three icon frame counts | Level progress counter, gems, the two bonus-level keys, and effects and music volume; save preview and block checksum repaired |
| Crash Bandicoot 2: Cortex Strikes Back | 45 | Single-block save in a raw 128 KiB PS1 card, Europe/USA/Japan | Name, lives, wumpa fruit, and Aku Aku masks in four slots; block checksum |
| Tales of Phantasia | 15 | Single-block save in a raw 128 KiB PS1 card, Japan | New Game +, gald, max hits, playtime, remaining steps, distance traveled, GROOVY Arche high score, options, window colors, and button mapping; both checksums and the save preview repaired. Party, inventory, artes, titles, cooking, and monster book not exposed |
| Rayman | 45 | Single-block save in a raw 128 KiB PS1 card | Lives and Tings |
| Castlevania: Symphony of the Night | 60 | Single-block save in a raw 128 KiB PS1 card | Gold with its preview and experience |
| Grandia | 75 | Single-block save in a raw 128 KiB PS1 card | Gold pieces |
| Final Fantasy VII | 105 | Single-block save in a raw 128 KiB PS1 card | Gil with its preview and GP |
| Final Fantasy VIII | 105 | Single-block save in a raw 128 KiB PS1 card | Squall/Laguna gil with the active preview |
| CTR: Crash Team Racing | 45 | Single-block save in a raw 128 KiB PS1 card | Character, level, and Scrapbook unlocks; in-use Adventure slots' character, location, and world doors; sound and vibration options; 16-bit polynomial-remainder checksum repaired |
| Gran Turismo | 33 | Five contiguous-block save in a raw 128 KiB PS1 card | Playtime seconds, credits, and days; combined sum/CRC repaired |
| Tomb Raider II Starring Lara Croft | 90 | Single-block save in a raw 128 KiB PS1 card | Progression, level unlocks and secrets, and options; checksum repaired |
| Tony Hawk's Skateboarding | 45 | Single-block save in a raw 128 KiB PS1 card | Per-character tape masks and competition medals with the tape counter, best scores, and options; checksum repaired |
| Tony Hawk's Pro Skater 2 | 30 | Single-block career save in a raw 128 KiB PS1 card | Per-skater cash, career total, goals, medals, cash icons, decks, and stats; high scores, gaps, cheats, and created skater names; no game checksum |
| Final Fantasy IX | 105 | Single-block save in a raw 128 KiB PS1 card | Gil with its preview and playtime ticks; block CRC-16 |
| Final Fantasy Tactics | 30 | Single-block save in a raw 128 KiB PS1 card | War funds and playtime seconds; 60-chunk parity checksum |
| Chrono Cross | 30 | Single-block save in a raw 128 KiB PS1 card | Gold and playtime with their previews; each character's HP, max HP, and stats with the linked copies; byte-sum checksum |
| Yu-Gi-Oh! Forbidden Memories | 105 | Single-block save in a raw 128 KiB PS1 card | Starchips, 40 deck slots, and trunk card counts in both save copies; CRC-16 seals |
| EarthBound | 3 | US slots in a raw 8 KiB SNES save | Money; pet and food names; names, levels, HP, PP, stats, and unequipped items of the four heroes; stored items; and options; both checksums of each slot copy |
| Final Fantasy IV / Final Fantasy II (SNES) | 1 | Four slots in a raw 8 KiB SNES save | Gil, and each party member's level, HP, MP, experience, and base stats; slot checksum |
| Final Fantasy V (SNES) | 1 | Four slots in a raw 8 KiB SNES save | Gil, and each character's level, experience, HP, and MP; slot checksum |
| Lufia & The Fortress of Doom | 1 | Three files in a raw 8 KiB SNES save | Gold, and each party member's level, HP, and MP; file checksum |
| Seiken Densetsu 3 / Trials of Mana (SNES) | 1 | Three slots in a raw 8 KiB SNES save | Luc, and each party member's level, HP, and MP; slot checksum |
| Super Mario World 2: Yoshi's Island | 1 | Three files, each with a backup copy, in a raw 32 KiB or 64 KiB SNES save | Lives and the high score of each open stage; file checksums |
| Secret of Evermore | 8 | US and Europe slots in a raw 8 KiB SNES save | Names, HP, levels, money, weapons, alchemy, charms, ingredients, items, armor, ammunition, and trade goods; slot checksum |
| Stranded Kids | 6 | Europe/USA and Japan slots in a raw 32 KiB Game Boy Color save | Names, day, life, hunger, water, fatigue, carried items, and visited areas; slot checksum and menu preview |
| Dragon Warrior Monsters | 1 | One save in a raw 8 KiB Game Boy Color save | Gold, bank gold, and each farm monster's nickname, level, experience, HP, MP, and stats; save checksum |
| Pokémon Pinball | 1 | One save with backup copies, in a raw 8 KiB Game Boy Color save | The Pokédex state of each Pokémon; block checksums |
| Metroid II: Return of Samus | 1 | Three slots in a raw 8 KiB Game Boy save | Health, energy tanks, missiles, beam, items, and play time; no checksum |
| Gex 64: Enter the Gecko | 2 | Europe and USA notes in a Controller Pak | Lives and 74 remotes in up to 16 saves; password key |
| Phantasy Star | 10 | Export and Japan slots in a raw Master System save of 8188, 8192, or 32768 bytes | Save name, mesetas, inventory, and the level, experience, HP, MP, and equipment of living party members; no checksum |
| Golden Axe Warrior | 1 | Three slots in a raw Master System save of 8191, 8192, or 32768 bytes | Name, health, magic, horns, keys, weapons, armor, items, and crystals; no checksum |
| Knuckles' Chaotix | 2 | Three slots in a raw 32X save of 512 or 1024 bytes | Acts, character, time of day, special stage, score, and play time in used slots; two copies with checksums |
| Ogre Battle 64: Person of Lordly Caliber | 2 | USA: two slots in a 32 KiB SRAM save, or notes in a Controller Pak | Goth, chaos frame, character names, levels, experience, and equipment counts; slot checksums and name copies |
| The Legend of Zelda | 1 | USA: three slots in a raw 8 KiB NES save | Name, hearts, rupees, keys, bombs, equipment, items, triforce pieces, compasses, maps, death count, and quest; slot checksum |
| Dragon Warrior | 1 | USA: three slots in a raw 8 KiB NES save | Name, experience, gold, HP, MP, magic keys, herbs, items, equipment, message speed, and quest progress; all ten copies of each slot with checksums |
| Dragon Warrior III | 1 | USA: three logs in a raw 8 KiB NES save | Gold, vault gold, and each character's name, level, experience, HP, MP, and five stats; log checksum |
| Dragon Warrior IV | 1 | USA: three logs in a raw 8 KiB NES save | Hero name, gold, vault gold, casino coins, small medals, and each character's level, experience, HP, MP, and five stats; log checksum |
| Final Fantasy Tactics Advance | 1 | Europe/USA: two slots in raw 64 KiB GBA flash | Gil, hero and clan names, clan level, item counts, and the level, experience, HP, MP, and stats of each unit; slot CRC-32 |
| Tactics Ogre: The Knight of Lodis | 1 | USA: three slots in raw 64 KiB GBA flash | Goth, and the name, level, experience, HP, MP, stats, element, and alignment of each character; slot CRC-32 |
| Fire Emblem: The Sacred Stones | 1 | Europe/USA/Japan: three slots in a raw 32 KiB GBA SRAM save, or a 64 KiB dump of it | Gold, and the level, experience, maximum HP, and stats of each unit; slot checksum |
| Metroid Fusion | 1 | Europe/USA/Japan: three files, each with a backup copy, in a raw 32 KiB GBA SRAM save, or a 64 KiB dump of it | Energy, missiles, power bombs, beams, missile upgrades, suits, moves, and game time; file checksum |
| Metroid: Zero Mission | 1 | Europe/USA/Japan: three files, each with a backup copy, in a raw 32 KiB GBA SRAM save, or a 64 KiB dump of it | Energy, missiles, super missiles, power bombs, beams, suits, moves, and game time; file checksum |
| Kirby & The Amazing Mirror | 1 | Europe/USA/Japan: three files, each with a backup copy, in a raw 32 KiB GBA SRAM save, or a 64 KiB dump of it | Mirror Shards, maps, spray paints, Sound Player, and music sheets; file checksum |
| Mega Man Battle Network | 1 | Europe/USA/Japan: one save in raw 32 KiB GBA SRAM, or a 64 KiB dump of it | HP, maximum HP, zenny, and Mega Buster upgrades; save checksum |
| Mega Man Battle Network 2 | 1 | Europe/USA/Japan: one save in raw 32 KiB GBA SRAM, or a 64 KiB dump of it | HP, maximum HP, zenny, Mega Buster upgrades, Regular Memory, and subchips; save checksum |
| Mega Man Battle Network 3 | 1 | Europe/USA/Japan: one White Version or Blue Version save in raw 32 KiB GBA SRAM, or a 64 KiB dump of it | HP, zenny, BugFrags, and subchips; save checksum |
| Mega Man Battle Network 4 | 1 | Europe/USA/Japan: one save in raw 32 KiB GBA SRAM, or a 64 KiB dump of it | HP, zenny, BugFrags, and Regular Memory; save checksum |
| Mega Man Battle Network 5 | 1 | Europe/USA/Japan: one save in raw 32 KiB GBA SRAM, or a 64 KiB dump of it | HP, zenny, BugFrags, and Regular Memory; save checksum |
| Mega Man Battle Network 6 | 1 | Europe/USA/Japan: one save in raw 32 KiB GBA SRAM, or a 64 KiB dump of it | HP, zenny, BugFrags, and Regular Memory; save checksum |
| Pokémon Pinball: Ruby & Sapphire | 1 | One save with a backup copy, in raw 32 KiB GBA SRAM or a 64 KiB dump of it | The Pokédex state of each Pokémon; save checksum |
| Pokémon Mystery Dungeon: Red Rescue Team | 1 | USA: one save, stored twice, in raw 128 KiB GBA flash | Money, money in the bank, rescue rank points, storage item counts, and friend areas; save checksum |
| Zelda II: The Adventure of Link | 1 | USA: three slots, each stored twice, in a raw 8 KiB NES save | Name, levels, spells, techniques, containers, items, and keys; no checksum |
| Ultima: Quest of the Avatar | 1 | USA: three slots in a raw 8 KiB NES save | Name, virtues, runes, stones, spells, herbs, gold, supplies, quest items, and each character's level, HP, MP, stats, and experience; four check bytes for each slot, one in the slot and three in a shared table |
| Final Fantasy III (Famicom) | 1 | Three slots in a raw 8 KiB NES save | Gil, capacity points, and each character's level, experience, HP, five stats, and job levels; slot check byte |
| Final Fantasy II (Famicom) | 2 | Four slots in a raw 8 KiB NES save, or in the 32 KiB save of Final Fantasy I & II | Gil, and each character's HP, MP, base stats, and weapon, shield, and evasion levels; slot check byte |
| EarthBound Beginnings / Mother | 1 | Three slots in a raw 8 KiB NES save | Cash, bank money, and each character's level, experience, HP, PP, and five stats; slot check word |
| Crystalis | 1 | Two slots, each stored twice, in a raw 8 KiB NES save | Level, experience, money, HP, and MP; copy comparison, no checksum |
| Phantasy Star II | 3 | Four slots, each with a backup, in packed 8 KiB, odd-byte 16 KiB, or odd-byte 64 KiB SRAM | Meseta and each character's experience, HP, TP, and base stats; block checksum |
| Phantasy Star IV | 4 | Up to three slots in odd-byte or packed 8 KiB, odd-byte 16 KiB, or odd-byte 64 KiB SRAM | Meseta and each character's experience, HP, TP, and base stats; slot checksum |
| Shining Force II | 2 | Two slots in odd-byte 16 KiB SRAM, a 64 KiB dump of it, or packed 8 KiB SRAM | Gold, caravan items, and each character's name, level, experience, HP, MP, and base stats; slot checksum |
| Landstalker: The Treasures of King Nole | 5 | Four slots in packed 8 KiB, odd-byte 8,240 bytes, 16 KiB, 32 KiB, or 64 KiB SRAM | Gold, health, item counts, and equipment; slot checksum |
| Shining in the Darkness | 4 | Three slots in packed 8 KiB, or odd-byte 16 KiB, 32 KiB, or 64 KiB SRAM | Gold, and each hero's experience, HP, MP, attack, speed, luck, and IQ; slot checksum |
| Sword of Vermilion | 4 | Three slots, each with a backup, in packed 8 KiB, or odd-byte 16 KiB, 32 KiB, or 64 KiB SRAM | Kims, experience, HP, MP, and five stats; slot checksum |
| Sonic the Hedgehog CD | 2 | One save in 8 KiB Sega CD backup RAM, alone or followed by a 64 KiB RAM cartridge, or in a 512 KiB RAM cartridge | Current round, completed zones, good futures, Time Stones, next special stage, default initials, and time attack records; no checksum |
| Shining Force CD | 3 | Up to five save files in 8 KiB Sega CD backup RAM, alone or followed by a 64 KiB RAM cartridge, or in a 512 KiB RAM cartridge | Gold, and each character's experience, HP, MP, and base stats; block CRCs and parity |
| Super Mario 64 DS | 1 | Three files, each stored twice, in a raw 8 KiB Nintendo DS save | Unlocked characters, and the stars, coin record, and cannon of each main course; file checksum |
| New Super Mario Bros. | 1 | Three files, each stored twice, in a raw 8 KiB Nintendo DS save | Lives, coins, power-up, stored item, and Star Coins spent; file checksum |
| Animal Crossing: Wild World | 1 | USA/Europe: one town, stored twice, in a raw 256 KiB Nintendo DS save | House loan, and each resident's wallet and savings; town checksum |
| Pokémon Mystery Dungeon: Blue Rescue Team | 2 | USA, and Europe: one save, stored twice, in a raw 256 KiB Nintendo DS save, or padded to 512 KiB | Team name, money, money in the bank, rescue rank points, storage item counts, and friend areas; save checksum |
| Pokémon Mystery Dungeon: Explorers of Sky, Pokémon Mystery Dungeon: Explorers of Time / Darkness | 2 | One save, stored twice, in a raw 128 KiB Nintendo DS save, or padded to 256 KiB or 512 KiB | Team name, money, money in the bank, and rank points; save checksum |
| Dragon Quest IX: Sentinels of the Starry Skies | 1 | An adventure log and a quick save in a raw 64 KiB Nintendo DS save, or padded to 256 KiB or 512 KiB | Gold, gold in the bank, mini medals, and each character's name, skill points, levels, and experience; slot checksums |
| The Legend of Zelda: Spirit Tracks | 1 | Two files, each block stored twice, in a raw 1 MiB Nintendo DS save | Name, rupees, arrows, bombs, potions, and treasures; block checksum |
| Mario Kart DS | 1 | One encrypted save in a raw 256 KiB Nintendo DS save | Nickname, unlocks, Grand Prix ranks, and mission ranks; section checksums |
| Final Fantasy III (Nintendo DS) | 1 | Three slots in a raw 64 KiB Nintendo DS save | Gil, and each character's level, experience, HP, maximum HP, and job levels; slot checksum |
| Final Fantasy IV (Nintendo DS) | 1 | Three slots in a raw 64 KiB Nintendo DS save | Gil, and each character's level, experience, HP, MP, and five stats; slot checksum |
| Chrono Trigger (Nintendo DS) | 1 | Three slots in a raw 64 KiB Nintendo DS save | Gold, Silver Points, cat food, and the names of the characters and the Epoch; slot checksum |
| Dragon Quest IV: Chapters of the Chosen | 2 | USA/Europe, and Japan: three logs and a quick save in a raw 64 KiB Nintendo DS save, or padded to 256 KiB | Gold and casino coins of each chapter, gold in the bank, mini medals, and each character's experience, HP, MP, and attributes; log checksum |
| Dragon Quest V: Hand of the Heavenly Bride | 1 | Three logs and a quick save in a raw 64 KiB Nintendo DS save, or padded to 256 KiB | Gold, gold in the bank, casino coins, and each story character's experience, HP, MP, and attributes; log checksum |
| Dragon Quest Monsters: Joker | 2 | One adventure log and one quick save in a raw 256 KiB Nintendo DS save | Gold, gold in the bank, and each monster's experience, skill points, maximum HP and MP, and attributes; save and monster checksums |
| Dragon Quest Monsters: Joker 2 Professional | 1 | One save in a raw 64 KiB Nintendo DS save | Gold, gold in the bank, and each monster's experience, skill points, and four attributes; header and data checksums |
| Etrian Odyssey | 1 | One save, stored twice, in a raw 64 KiB Nintendo DS save | Money, guild name, and each character's name, level, experience, skill points, boost gauge, HP, and TP; data checksum |
| Etrian Odyssey II: Heroes of Lagaard | 1 | One save, stored twice, in a raw 256 KiB Nintendo DS save | Money; data checksum |
| Final Fantasy Tactics A2: Grimoire of the Rift | 2 | Two slots in a raw 64 KiB Nintendo DS save, or a 512 KiB save | Gil, clan points, and each member's level, experience, speed, maximum HP, and attributes; slot checksum |
| Mario & Luigi: Bowser's Inside Story | 1 | Two files, each stored twice, in a raw 8 KiB Nintendo DS save | Coins, item counts, and the stats, level, and experience of Mario, Luigi, and Bowser; file checksum |
| Tomodachi Collection | 1 | Japan: one save in a raw 512 KiB Nintendo DS save | Each islander's level, level meter, and fullness; block checksums |
| WWE SmackDown vs. Raw 2010 (Nintendo DS) | 1 | One save in a raw 8 KiB Nintendo DS save | Card collection, and the brand and attributes of the three Original wrestlers; block checksums |
| Kagero: Deception II | 45 | Single-block save in a raw 128 KiB PS1 card | Clear count, slain enemies, Ark, total Ark, playtime frames, and endings; per-frame checksums |
| Resident Evil | 150 | Single-block save in a raw 128 KiB PS1 card | Health, ink ribbons used, playtime ticks, poison, and special unlocks; original and Director's Cut releases, no game checksum |
| Silent Hill | 45 | Single-block save in a raw 128 KiB PS1 card | Health, game clear count, continues, and saves in each populated slot with its preview; xor checksums |
| Castlevania: Rondo of Blood | 1 | Raw 2 KiB PC Engine BRAM, Japan; first record must be DRACULA X | Money and death count in occupied slots |
| Fire Emblem: The Blazing Blade | 1 | Raw 32 KiB GBA SRAM, Europe/USA/Japan | Funds, playtime, and difficulty in valid slots; Lyn's Tale clear |
| Azure Dreams | 1 | Raw 8 KiB Game Boy Color save, Europe/USA/Japan | Playtime, adventures, and funds in initialized slots, with save preview copies |
| Castlevania: Portrait of Ruin | 1 | Raw 64 KiB DS save, Europe/USA/Japan | Gold, difficulty, playtime, and cleared marker in initialized slots, with save preview copies |

Nintendo 64 saves also open from the files emulators write. A Mupen64Plus `.mpk` is four 32 KiB Controller Paks back to back. A libretro Mupen64Plus-Next `.srm` is 296,960 bytes: EEPROM (0x800), four Controller Paks, SRAM (0x8000), and FlashRAM (0x20000) ([`libretro_memory.h`](https://github.com/libretro/mupen64plus-libretro-nx/blob/develop/libretro/libretro_memory.h)). A profile reads and writes only its own device's bytes, in the first pak that holds its note. Every other byte stays as it was. A 32 KiB `.sra` with byte-reversed 32-bit words is read and written back in that order. This applies when it is not valid as stored.

The additional save editors table lists 134 rows and 1,780 profiles. The preceding catalog table describes the original 118 additional profiles.

Each PS1 profile selects a product code, region, and card block (1 to 15). It validates allocation metadata and supports only a complete single-block game save. Gran Turismo is the only multi-block profile. It accepts only five contiguous, ascending blocks. Other multi-block saves and PC ports remain unsupported.

The existing container layer opens and preserves card wrappers and exports. These are DexDrive and Virtual Game Station card wrappers, and PS3 `.psv` and PSP `.vmp` exports. A PS3 `.psv` export of a single-block save opens like the card wrappers.

Mystical Ninja 2 Starring Goemon covers the Japanese cartridge-SRAM layout from [Game Tools Collection revision `15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/mystical-ninja-2-starring-goemon/saveEditor). This module's Japan profiles cover only that layout. The USA and Europe Controller Pak profiles follow [revision `ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/mystical-ninja-2-starring-goemon/saveEditor); the note sizes (0x700 raw, 0x800 padded) are inferred from the slot layout, and other note sizes are rejected. Mystical Ninja Starring Goemon is covered separately.

The Sega Saturn profiles read one named file from internal backup RAM: a 32 KiB image, or a 64 KiB image that stores each byte on an odd offset. The image needs four `BackUpRam Format` header copies. The profile matches files whose names contain its name text; each match is one slot, in name order, and a slot with no file is rejected. An edit rewrites only that slot's file data bytes; interleave padding and other files stay unchanged. External cartridge RAM and raw emulator hook files are not accepted. Shining Force III scenario 3 omits the party because its member records extend past the checksummed range.

Tekken 2 and Tekken 3 store the 0x200-byte payload with a chained byte cipher. The editor decodes it before validation and field access, checks the byte-sum checksum on the decoded data, and encodes the edited bytes on output.

Rayman 2 and Micro Machines 64 Turbo accept up to three same-serial Controller Pak notes, one per slot. Micro Machines 64 Turbo adds a per-slot byte key over part of each note, which the editor removes and reapplies. Holy Magic Century keeps 16 slots of 512 bytes, one per note. Holy Magic Century and Micro Machines 64 Turbo have no checksum in their layout, so a size-correct raw image cannot be rejected on content; the game is selected explicitly.

Mystical Ninja Starring Goemon covers the Controller Pak note layout from [Game Tools Collection revision `ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/mystical-ninja-starring-goemon/saveEditor). A profile reads the game's note from a 32 KiB Controller Pak and writes edits back into the same pages. It also accepts a raw note of 3,840 bytes.

The PlayStation role-playing batch adds five titles and 375 profiles. The Silent Hill profiles omit the options section, which the game copies into every Silent Hill block. They expose only populated slots, in the order the game lists them. Resident Evil excludes the Windows port.

In the tables, *canonical* means the console's big-endian byte order. Nintendo 64 EEPROM and Controller Pak saves open only in that order. A 32 KiB SRAM or 128 KiB FlashRAM file also opens with each 32-bit word reversed. The SRAM and FlashRAM in a libretro `.srm` open in either order. An edit keeps the file's order. The Minish Cap profile accepts only its stated EEPROM word order. Regional boundaries and omitted fields are recorded in each profile's description.

Most definitions derive from [Game Tools Collection revision `6f5d8064050eec83eb4f2a910743c121a70655c9`](https://github.com/RyudoSynbios/game-tools-collection/tree/6f5d8064050eec83eb4f2a910743c121a70655c9); Mystical Ninja 2 Starring Goemon, CTR: Crash Team Racing, Gran Turismo, Tomb Raider II Starring Lara Croft, Tony Hawk's Skateboarding, and the five PlayStation role-playing titles (Final Fantasy IX, Final Fantasy Tactics, Kagero: Deception II, Resident Evil, and Silent Hill) derive from [revision `15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Tekken 2, Tekken 3, Shining Force III, Shining the Holy Ark, Castlevania (Nintendo 64), The Legend of Zelda: Majora's Mask, Holy Magic Century, Rayman 2, Micro Machines 64 Turbo, and the Mystical Ninja 2 and Blast Corps Controller Pak profiles derive from [revision `ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5). Each catalog module links its exact source directory. Ocarina of Time backup and checksum behavior follows [zeldaret/oot revision `52a510f379afd143aaa0375be9f1e190369572e1`](https://github.com/zeldaret/oot/blob/52a510f379afd143aaa0375be9f1e190369572e1/src/code/z_sram.c). Final Fantasy VIII's CRC lookup variant follows [Hyne revision `54cc50dc133897b9db45f9deab5167e9d14de0fc`](https://github.com/myst6re/hyne/blob/54cc50dc133897b9db45f9deab5167e9d14de0fc/src/SaveData.cpp); its last table entry differs from the standard CCITT table. Final Fantasy IX's block CRC is CRC-16/MCRF4XX, checked against the [CRC catalogue](https://reveng.sourceforge.io/crc-catalogue/16.htm#crc.cat.crc-16-mcrf4xx).

The Fire Emblem: The Blazing Blade, Azure Dreams, and Castlevania: Portrait of Ruin definitions derive from [Game Tools Collection revision `15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Their edits repair each slot's checksum and every save preview copy. Fire Emblem uses a 16-bit word sum and XOR. Azure Dreams uses the complemented byte sum, and Portrait of Ruin a SHA-1 digest. Portrait of Ruin accepts the raw 64 KiB save. The container layer preserves a DeSmuME .dsv footer. It does not accept DUC wrappers, Action Replay headers, or the Castlevania collection save.

## Sources and attribution

Super Mario 64 EEPROM sizes and backup behavior follow n64decomp/sm64 [`save_file.h`](https://github.com/n64decomp/sm64/blob/master/src/game/save_file.h) and [`save_file.c`](https://github.com/n64decomp/sm64/blob/master/src/game/save_file.c). Game-over reload restores the backup file and options records.

The Super Mario World layouts and initializer follow [SMWDisX `rammap.asm`](https://github.com/IsoFrieze/SMWDisX/blob/30643c7595a7d097d731de69476f8059c7cf98c3/rammap.asm), [`bank_00.asm`](https://github.com/IsoFrieze/SMWDisX/blob/30643c7595a7d097d731de69476f8059c7cf98c3/bank_00.asm), and [`bank_04.asm`](https://github.com/IsoFrieze/SMWDisX/blob/30643c7595a7d097d731de69476f8059c7cf98c3/bank_04.asm). The last source defines the event bit order.

The Generation I layouts follow [pret/pokered](https://github.com/pret/pokered/tree/a1a22aaf84d1675bcdbaeb194592379d586d838e) and [PKHeX `SAV1Offsets.cs`](https://github.com/kwsch/PKHeX/blob/e0e63bc87837ad2d9c8f8fda4efdbf5f2933db08/PKHeX.Core/Saves/Substructures/Gen12/SAV1Offsets.cs). The Generation II layouts follow [pret/pokegold](https://github.com/pret/pokegold/blob/656583c939d30f920a316177311a502dd222b57c5/layout.link), [pret/pokecrystal](https://github.com/pret/pokecrystal/blob/7a7881d0d62e0ddbd82dcf10e7116807487ac651/layout.link), and [PKHeX `SAV2Offsets.cs`](https://github.com/kwsch/PKHeX/blob/e0e63bc87837ad2d9c8f8fda4efdbf5f2933db08/PKHeX.Core/Saves/Substructures/Gen12/SAV2Offsets.cs). The A Link to the Past layouts follow [jpdasm `symbols_sram.asm`](https://github.com/spannerisms/jpdasm/blob/d078addd79e888c0d048fe5250d2c665ccf61628/symbols_sram.asm) and [zelda3 `select_file.c`](https://github.com/snesrev/zelda3/blob/fbbb3f967a51fafe642e6140d0753979e73b4090/src/select_file.c).

The other definitions derive from Game Tools Collection commit [`fd8ca0beba05723fcfdb5af83c453ba9bea1221a`](https://github.com/RyudoSynbios/game-tools-collection/tree/fd8ca0beba05723fcfdb5af83c453ba9bea1221a):

| Titles                         | Layout                                                                                                                                                                                                                                                                                                                                                                           | Integrity and write rules                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Donkey Kong Country            | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/donkey-kong-country/saveEditor/template.ts)                                                                                                                                                                                                | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/donkey-kong-country/saveEditor/utils.ts)                                                                                                                                                                                          |
| Donkey Kong Country 2          | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/donkey-kong-country-2-diddy-s-kong-quest/saveEditor/template.ts)                                                                                                                                                                           | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/donkey-kong-country-2-diddy-s-kong-quest/saveEditor/utils.ts)                                                                                                                                                                     |
| Donkey Kong Country 3          | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/donkey-kong-country-3-dixie-kong-s-double-trouble/saveEditor/template.ts)                                                                                                                                                                  | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/donkey-kong-country-3-dixie-kong-s-double-trouble/saveEditor/utils.ts)                                                                                                                                                            |
| Final Fantasy                  | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/final-fantasy/saveEditor/template.ts)                                                                                                                                                                                                      | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/final-fantasy/saveEditor/utils.ts)                                                                                                                                                                                                |
| Mario Party and Mario Party 2  | [Mario Party `template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/mario-party/saveEditor/template.ts), [Mario Party 2 `template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/mario-party-2/saveEditor/template.ts) | [Mario Party `utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/mario-party/saveEditor/utils.ts), [Mario Party 2 `utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/mario-party-2/saveEditor/utils.ts) |
| Secret of Mana                 | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/secret-of-mana/saveEditor/template.ts)                                                                                                                                                                                                     | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/secret-of-mana/saveEditor/utils.ts)                                                                                                                                                                                               |
| Solatorobo: Red the Hunter     | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/solatorobo-red-the-hunter/saveEditor/template.ts)                                                                                                                                                                                          | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/solatorobo-red-the-hunter/saveEditor/utils.ts)                                                                                                                                                                                    |
| Super Mario 64                 | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-mario-64/saveEditor/template.ts)                                                                                                                                                                                                     | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-mario-64/saveEditor/utils.ts)                                                                                                                                                                                               |
| Super Mario Kart               | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-mario-kart/saveEditor/template.ts)                                                                                                                                                                                                   | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-mario-kart/saveEditor/utils.ts)                                                                                                                                                                                             |
| Super Mario RPG                | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-mario-rpg-legend-of-the-seven-stars/saveEditor/template.ts)                                                                                                                                                                          | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-mario-rpg-legend-of-the-seven-stars/saveEditor/utils.ts)                                                                                                                                                                    |
| Super Metroid                  | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-metroid/saveEditor/template.ts)                                                                                                                                                                                                      | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/super-metroid/saveEditor/utils.ts)                                                                                                                                                                                                |
| Wario Land: Super Mario Land 3 | [`template.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/wario-land-super-mario-land-3/saveEditor/template.ts)                                                                                                                                                                                      | [`utils.ts`](https://github.com/RyudoSynbios/game-tools-collection/blob/fd8ca0beba05723fcfdb5af83c453ba9bea1221a/src/lib/templates/wario-land-super-mario-land-3/saveEditor/utils.ts)                                                                                                                                                                                |

Game Tools Collection is copyright 2024 RyudoSynbios and is used under the [MIT License](LICENSE-GAME-TOOLS-COLLECTION).

The catalog uses the shared schema engine and native callbacks. Adding or changing a definition requires an application update.

F-Zero, Game & Watch Gallery 3, and Kirby's Adventure derive from Game Tools Collection revision `75ce8f848b628f202c50daa75d95dda58eb1f3a5`:

| Title | Layout and write rules | Supported edits |
| --- | --- | --- |
| F-Zero | [Source](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/f-zero/saveEditor) | Master Class unlocks, best laps, ranked times, and cars; three league checksums repaired. |
| Game & Watch Gallery 3 | Sources: [`75ce8f8`](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/game-and-watch-gallery-3/saveEditor), [`15d7134`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/game-and-watch-gallery-3/saveEditor) | Game unlocks, Very Hard mode flags, the 35 high scores (one decimal digit per byte), and the suspended game's score and misses; additive checksum repaired. |
| Kirby's Adventure | [Source](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/kirby-s-adventure/saveEditor) | Current level in three slots and three region layouts; animation bytes and slot checksums repaired. Door and progression edits omitted. |

These profiles require explicit selection and a game-made template. F-Zero accepts 2 KiB raw SRAM; the other two games accept 8 KiB. Edits preserve unrelated bytes.

The additional handheld, Nintendo 64, and SNES profiles also require explicit selection and a game-made template. Their editable scope is limited to these fields:

| Titles | Editable scope |
| --- | --- |
| ActRaiser | Master HP, level with its derived experience value, MP, lives, magic, and equipped magic; items; Angel HP and SP; area and Death Heim progression; act scores; and options, in separate Europe, USA, and Japan profiles. Names and city statistics omitted |
| Final Fight One | Opponents defeated, options, character colors, and character/color values in five ranking records |
| Super Street Fighter II Turbo Revival | VS points, options, and 13 challenge times |
| Chrono Trigger | Gold, save count, Millennial Fair counters, options, button mapping, and party formation in each of three slots; each character's level, experience, tech points, HP, MP, element, and equipment codes; and the New Game+ unlock that all slots share. The first inventory item code is read-only. Inventory, techs, base stats, locations, and progression omitted |
| Diddy Kong Racing | Adventure Two mode, Wizpig amulet pieces, balloons, name letters, lobby, world race, boss, and T.T. challenge progress, keys, trophies, event and Taj flags in three occupied slots (progress edits recalculate balloon, amulet, and boss counters); unlock flags and options with their nibble checksum; and best time and lap frames with name letters for 47 vehicle records |
| Donkey Kong Land | Progression, current level, playtime, bomb and boulder flags, 34 unlocked levels, and 80 visited level and bonus-room flags in three slots |
| F-Zero: Maximum Velocity | Championship clear counts, unlocks, unlocked machine count, options, 16 circuit clears, 160 machine/difficulty/series clears, and 231 ranking times with machines per slot |
| F-Zero X | Four cup progression values, the Death Race time, five option flags, 600 cup unlock flags, and best lap, place times, and place names in 24 Time Attack records, each with its own checksum (a place name is editable only once that place has a time in the source save; machine, color, and speed-ratio floats are not editable) |
| Final Fantasy VI | Money, steps, play time, battle speed, current party group, and airship in each slot; and each character's level, HP, MP, experience, base stats, party group, and status flags. The location code is read-only. Names, equipment, espers, spells, inventory, and progression omitted |
| Lylat Wars / Star Fox 64 | Played, completion, and medal flags for 15 planets, sound and language options, and the ten ranking records (name, Arwings, completed missions, and per-mission planet, hits, allies, and medal) |
| Mario Kart 64 | Mario GP trophies for four cups in four classes, sound mode, and five placings plus the best lap (character and time) for 16 Time Trial courses, with best-record mirrors and all checksums |
| Mario Party | Coins, stars, items, board records, Mini-Game House and Island state, minigame records, language, and sound; Koopa Troopa space is not editable |
| Mario Party 2 | Coins, unlocks, board play counts, Mini-Game Land flags with the Driver's Ed unlock rule, Mini-Game Coaster saves, records, language, and sound |
| Mission: Impossible | Music, sound-effects, audio-mode, screen-ratio, controller configuration, and aiming-mode options in four records; mission location is not editable |
| Mystic Quest Legend | Money, location code, play time, options, item slots, key items, and battlefield rounds in each slot; and the hero's and companion's level, experience, HP, magic points, stats, status, and weapon, armor, and spell ownership. Names, equipment slots, and colors omitted |
| Pokémon Trading Card Game | Playtime, position, location with both preview copies, eight Master Medals with their total, config, Challenge Machine records, 15 mail slots, and the 228-card album (copies and collection flags with the save-preview album count). Names and decks omitted |
| Super Punch-Out!! | Total losses, losses in each circuit, and four button mappings in eight profiles; wins and championship progression are read-only |
| Wario Land 3 | Coins, language, encoded day/night, the first eight sequential power upgrades, events, 100 treasures with the treasure counter, musical coins, Time Attack times, and golf records |
| The Legend of Zelda: Oracle of Ages and Oracle of Seasons | Mode, linked ID, death count, health, maximum health, heart pieces, rupees, bombchus, Gasha seeds, equipment levels, flute, tradable item, ring box level, message speed, slates (Ages), ore chunks and current season (Seasons), key item, essence, seed, tune/season, and warp flags, and small keys and dungeon items in three slots per title. Rings, item slots, ammunition seed counts, names, and location omitted |

These definitions derive from [Game Tools Collection commit `8fb075e7c130da9e72c3c46ec8efa447a252ad88`](https://github.com/RyudoSynbios/game-tools-collection/tree/8fb075e7c130da9e72c3c46ec8efa447a252ad88). Diddy Kong Racing also uses the checksum rules in [DavidSM64/Diddy-Kong-Racing `save_data.c`](https://github.com/DavidSM64/Diddy-Kong-Racing/blob/1339ad6304118207b342fe8669c500efb91969df/src/save_data.c). The deepened Diddy Kong Racing, F-Zero X, Lylat Wars, Mario Kart 64, Mario Party, Mario Party 2, and Mission: Impossible fields follow [Game Tools Collection commit `15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Those seven templates are identical at the earlier and later revisions. The Mario Kart 64 checksums' second byte wraps at 256 like the game ([mk64 decomp `src/save.c`](https://github.com/n64decomp/mk64/blob/master/src/save.c)), not like Game Tools Collection, which carries the overflow into the first byte. Chrono Trigger slot checksums follow the game's own routine in [dscotton/ct_disassembly `bank_FF.asm`](https://github.com/dscotton/ct_disassembly/blob/eeae27acdb6565e96d1d796a3d60792c250c0aa1/bank_FF.asm#L1301-L1322).

The Game Boy and Game Boy Color deepenings (Donkey Kong Land, Game & Watch Gallery 3, Pokémon Trading Card Game, the two Zelda Oracle games, Wario Land II, and Wario Land 3) and the F-Zero: Maximum Velocity deepening also use [Game Tools Collection revision `15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd) for their added fields. Their upstream templates match the earlier revisions. The Oracle of Seasons profiles now use the Seasons offsets for health, heart pieces, and rupees; they previously used the Oracle of Ages offsets.

The Genesis definitions accept only their listed odd-byte SRAM dump sizes. They do not accept a contiguous logical save or an arbitrary padded dump.

| Title | Accepted file sizes | Editable scope |
| --- | --- | --- |
| Sonic 3 | 604 B, 980 B, or 64 KiB | Character, zone, next special stage, and emerald count in six Sonic 3 slots; character, zone, lives, and continues in eight Sonic 3 & Knuckles slots when that block is present |
| Shining Force | 16,381 B, 16,382 B, or 64 KiB | Chapter, gold, and the hero's level, experience, maximum HP, and current HP in each present slot |
| Soleil (Crusader of Centy) | 512 B, 4,608 B, 8,704 B, 12,800 B, or 64 KiB | Current and maximum health, Malins, two equipped animals, and location in each present slot |

The Genesis field offsets derive from [Game Tools Collection commit `8fb075e7c130da9e72c3c46ec8efa447a252ad88`](https://github.com/RyudoSynbios/game-tools-collection/tree/8fb075e7c130da9e72c3c46ec8efa447a252ad88). The Sonic 3 checksum and block layout also follow [jcfields/sonic3-save-editor `save format.md`](https://gitlab.com/jcfields/sonic3-save-editor/-/blob/8b740b670ff8e46f7c35ff8fac98169efccfe3b9/save%20format.md).

The GoldenEye 007, Banjo-Tooie, Donkey Kong 64, and Pokémon Snap editors use [Game Tools Collection revision `15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Their module comments link the exact `saveEditor` directories:

- [GoldenEye 007](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/goldeneye-007/saveEditor): five 0x60-byte EEPROM records; a 64-bit Rare checksum over bytes 8 through 0x5f. As the game's [`fileValidateSaves`](https://github.com/n64decomp/007/blob/c4356466796c697dfd298010b9bed261f9ed8c6a/src/game/file2.c#L478-L594) does, the editor skips records with a bad checksum and keeps the first live copy of the file unless a later copy holds the next two-bit save generation.
- [Banjo-Tooie](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/banjo-tooie/saveEditor): four 0x1c0-byte records marked `KHJC`; the same Rare checksum over bytes 0 through 0x1b7. Only counters stored before offset 0xa6 are exposed because later fields shift by version.
- [Donkey Kong 64](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/donkey-kong-64/saveEditor): four 0x1ac-byte records; CRC-32 over bytes 0 through 0x1a7. As the game's loader in [`saveFile.c`](https://gitlab.com/dk64_decomp/dk64/-/blob/589fef8f140f6d4dfa001ecd7f9c014188a38872/src/global_asm/saveFile.c#L590-697) does, the editor selects the in-use record tagged for the file with a valid CRC and the highest 24-bit save count, the later record on a tie. Counters and per-level flags in the word-swapped bit stream are not exposed.
- [Pokémon Snap](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/pokemon-snap/saveEditor): a four-word MD4 state over big-endian words at the start of the FlashRAM; the Japan profile uses a shorter hashed range and four-byte-earlier option offsets. Photos, names, and item and menu unlocks are not exposed.

The Rare checksum follows [bryc/rare-n64-chksm](https://github.com/bryc/rare-n64-chksm). The remaining Nintendo 64 Controller Pak games in that revision are not implemented, and Majora's Mask exposes only the core fields listed in the table.

## Additional handheld and Nintendo 64 profiles

These six editors use Game Tools Collection revision `75ce8f848b628f202c50daa75d95dda58eb1f3a5`. All require explicit selection and an existing save.

| Game | Supported edits | Storage and integrity |
| --- | --- | --- |
| Castlevania: Aria of Sorrow | Level, experience, HP, MP, stats, gold, playtime, and mode unlocks | Raw 32 KiB GBA SRAM; edits update level and gold preview copies. Empty slots cannot be edited. |
| Castlevania: Circle of the Moon | Level, experience, HP, MP, hearts, bonus pickups, equipment, and playtime | Raw 32 KiB GBA SRAM; edits repair the selected slot checksum. Empty slots stay unchanged. |
| 1080° Snowboarding | Progression, course unlocks, tricks, contest scores, and audio | 32 KiB SRAM; edits preserve canonical or byte-swapped word order and repair section checksums, the master checksum, and linked contest totals. |
| Wario Land II | Progression, stage coins, total coins, Flagman D.D high score, 50 stage unlock/clear flags with hidden ending bits, 50 treasures, 50 picture panels, and the final-chapter best time (a byte that is not valid BCD reads as its raw value until a valid time is written) | Raw 32 KiB SRAM; the editor selects the newest section and repairs its checksum. A damaged newest section is rejected. |
| Yoshi's Story | Black and White Yoshi unlocks, audio, and regional continuation fields and language | Canonical 2 KiB EEPROM; separate Europe, USA, and Japan profiles repair the rolling checksum. Japan omits continuation and language fields. |
| The Legend of Zelda: Link's Awakening | Health, rupees, deaths, resource quantities, key items, and instruments | Raw 8 KiB GB or 32 KiB GBC SRAM; separate layouts and release markers. Empty slots cannot be edited. |

The source directories contain each game's `template.ts` layout and `utils.ts` write rules:

- [Aria of Sorrow](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/castlevania-aria-of-sorrow/saveEditor)
- [Circle of the Moon](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/castlevania-circle-of-the-moon/saveEditor)
- [1080° Snowboarding](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/1080-snowboarding/saveEditor)
- [Wario Land II](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/wario-land-ii/saveEditor) and [at `15d7134`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd/src/lib/templates/wario-land-ii/saveEditor)
- [Yoshi's Story](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/yoshi-s-story/saveEditor)
- [Link's Awakening](https://github.com/RyudoSynbios/game-tools-collection/tree/75ce8f848b628f202c50daa75d95dda58eb1f3a5/src/lib/templates/legend-of-zelda-the-link-s-awakening/saveEditor)

Link's Awakening stores no checksum in these layouts. Its write path also follows [LADX-Disassembly `SaveGameToFile`](https://github.com/zladx/LADX-Disassembly/blob/2a5c2c0d6df93a54df81ae9e1fe28b5c2fd60d03/src/code/bank1.asm) and [SRAM definitions](https://github.com/zladx/LADX-Disassembly/blob/2a5c2c0d6df93a54df81ae9e1fe28b5c2fd60d03/src/constants/memory/sram.asm).

## GameCube, PlayStation 2, and other platform profiles

These 115 profiles cover:

- 34 GameCube titles (46 profiles)
- 25 PlayStation 2 titles (43 profiles)
- 22 titles on Dreamcast, Wii, PlayStation Portable (PSP), Nintendo 3DS, and PC (26 profiles)

Every profile requires a game-made template; none has a fresh initializer. Final Fantasy Crystal Chronicles follows [ffcc-gci](https://github.com/ailequal/ffcc-gci/tree/c729209f03de86bec95cf11b01bb2a830347b491) (copyright 2026 Elia Pari, MIT License). It edits gil and adds artifacts for each character, for Europe and USA. While a character visits another memory card, the artifacts at home and the gil of the visiting copy are read-only. All other layouts and checksum rules are adapted from Game Tools Collection (copyright 2024 RyudoSynbios, MIT License) revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5). Each module comment links its `saveEditor` directory.

| Platform | Modules | Titles | Profiles | Accepted storage |
| --- | --- | ---: | ---: | --- |
| GameCube | `gamecube_card.rs` (shared runtime), `luigi_s_mansion.rs`, `super_mario_sunshine.rs`, `resident_evil_zero.rs`, `sonic_adventure_2_battle.rs`, `soulcalibur_ii_gamecube.rs`, `timesplitters_2_gamecube.rs`, `super_smash_bros_melee.rs`, `agent_under_fire_gamecube.rs`, `zelda_twilight_princess_gamecube.rs`, `paper_mario_the_thousand_year_door.rs`, `skies_of_arcadia_legends.rs`, `zelda_wind_waker.rs`, `final_fantasy_crystal_chronicles.rs`, `pikmin_slots.rs` (shared by both Pikmin games), `pikmin.rs`, `pikmin_2.rs`, `mario_kart_double_dash.rs`, `mario_party_gamecube.rs` (three titles), `tales_of_symphonia.rs`, `gamecube_current_copy.rs` (shared copy choice), `animal_crossing.rs`, `fire_emblem_path_of_radiance.rs`, `zelda_gamecube_emulated.rs` (three titles), `wave_race_blue_storm.rs`, `zelda_four_swords_adventures.rs`, `phantasy_star_online.rs`, `pokemon_gamecube.rs` (shared by Colosseum and XD), `pokemon_colosseum.rs`, `pokemon_xd.rs`, `pokemon_box.rs`, `super_monkey_ball.rs`, `sonic_adventure.rs` (also Dreamcast), `star_fox_adventures.rs` | 34 | 46 | One `.gci`, `.gcs`, or MaxDrive `.sav` file, or a `.raw` or `.gcp` memory card image |
| PlayStation 2 | `ps2_checksum.rs` (shared checksums), `ps2_slots.rs` (shared slot support), `persona_records.rs` (shared Persona records), `ps2_dot_hack.rs`, `ps2_007_agent_under_fire.rs`, `ps2_dead_or_alive_2.rs`, `ps2_devil_may_cry.rs`, `ps2_dragon_ball_z_budokai_tenkaichi_2.rs`, `ps2_dragon_quest_the_journey_of_the_cursed_king.rs`, `ps2_final_fantasy_x.rs`, `ps2_grandia_ii.rs`, `ps2_jak.rs` (two titles), `ps2_kingdom_hearts.rs`, `ps2_kingdom_hearts_ii.rs`, `ps2_persona_3.rs` (two titles), `ps2_persona_4.rs`, `ps2_ratchet_and_clank.rs` (three titles), `ps2_shin_megami_tensei_lucifer_s_call.rs`, `ps2_soulcalibur_ii.rs`, `ps2_the_bouncer.rs`, `ps2_timesplitters_2.rs` | 25 | 43 | One save file from an 8 MiB `.ps2` card (with or without ECC), a `.psu`, or a PS2 `.psv` |
| Dreamcast | `marvel_vs_capcom_2_new_age_of_heroes.rs`, `sonic_adventure.rs` | 2 | 2 | The game file of a 128 KiB VMU `.bin` or a `.dci` |
| Wii | `super_mario_galaxy.rs` (two titles), `super_smash_bros_brawl.rs`, `muramasa_the_demon_blade.rs`, `legend_of_zelda_the_twilight_princess_wii.rs`, `dragon_ball_z_budokai_tenkaichi_2_wii.rs` | 6 | 8 | One plain save file |
| PSP | `half_minute_hero.rs`, `dissidia_012_duodecim_final_fantasy.rs` | 2 | 3 | One plain save file |
| Nintendo 3DS | `animal_crossing_new_leaf.rs`, `dragon_quest_vii.rs`, `final_fantasy_explorers.rs`, `kid_icarus_uprising.rs`, `kirbys_blowout_blast.rs`, `legend_of_zelda_a_link_between_worlds.rs`, `mario_kart_7.rs`, `pokemon_3ds.rs` (two pairs), `rhythm_heaven_megamix.rs`, `theatrhythm_final_fantasy_curtain_call.rs` | 11 | 12 | One plain save file |
| PC (Steam) | `rogue_legacy.rs` (manor file) | 1 | 1 | One plain save file |

A GameCube card image can hold several saves of one game. The editor opens and edits only the first, and warns about the others.

The profiles expose only these fields. Checksums are repaired where the game has one.

| Platform | Game | Profiles | Editable scope |
| --- | --- | ---: | --- |
| GameCube | 007: Agent Under Fire (GameCube) | 1 | High score and sound effects volume |
| GameCube | Animal Crossing | 1 | Each resident's wallet, post office savings, and house debt, and the town fruit; a resident who is away is read-only |
| GameCube | Final Fantasy Crystal Chronicles (GameCube) | 1 | Each character's gil, and artifacts to add |
| GameCube | Fire Emblem: Path of Radiance | 1 | Gold and bonus experience in each used slot; level, experience, stat bonuses, weapon ranks, and weapon and item uses of the first units in the roster, up to 12 or the first gap |
| GameCube | Luigi's Mansion | 1 | Health, money, coins, bills, gold bars, and New Game+ count in each used slot |
| GameCube | Mario Kart: Double Dash!! (Europe and USA) | 1 | Kart, character, and feature unlocks, Grand Prix results, Time Trial records, and the record name |
| GameCube | Mario Party 4 | 1 | Board records, total stars, unlocks, and rumble |
| GameCube | Mario Party 5 (USA) | 1 | Board records, total stars, unlocks, and rumble in each file |
| GameCube | Mario Party 6 | 1 | Star Bank stars, board play counts, and rumble in each file |
| GameCube | Paper Mario: The Thousand-Year Door | 1 | Coins, level, Star Points, Star Pieces, Shine Sprites, Piantas, and shop points in each used slot |
| GameCube | Phantasy Star Online Episode I & II | 1 | Each character's meseta, bank meseta, and section ID |
| GameCube | Pikmin | 1 | Day and the Pikmin stored in the Onions in each played file |
| GameCube | Pikmin 2 | 1 | Pokos, sprays, and stored Pikmin in each file |
| GameCube | Pokémon Box: Ruby & Sapphire | 1 | Box names, wallpapers, and the open box |
| GameCube | Pokémon Colosseum | 1 | Money, Poké Coupons, the bag, and the party's friendship, effort values, and individual values in the newest slot |
| GameCube | Pokémon XD: Gale of Darkness | 1 | Money, Poké Coupons, the bag, and the party's friendship, effort values, and individual values in the newest slot |
| GameCube | Resident Evil Zero | 3 | Rebecca's and Billy's health, and playtime |
| GameCube | Skies of Arcadia Legends | 1 | Playtime, gold, Swashbuckler rating, and each character's level and experience |
| GameCube | Sonic Adventure 2: Battle | 1 | Lives and total rings in the main save |
| GameCube | Sonic Adventure DX | 1 | Lives, Action Stage records, Metal Sonic records, and Black Market rings in the main save |
| GameCube | SoulCalibur II (GameCube) | 3 | Gold and clear count |
| GameCube | Star Fox Adventures | 1 | Fox's health, magic, scarabs, and Bafomdads in each used slot, and the unlocked cheats |
| GameCube | Super Mario Sunshine | 1 | Lives in each used slot |
| GameCube | Super Monkey Ball | 1 | Minigame unlocks, extra continues, Play Points, practice floors, and high scores |
| GameCube | Super Smash Bros. Melee | 1 | VS record counters and coin statistics |
| GameCube | Tales of Symphonia (USA) | 1 | Gald, GRADE, each character's level and experience, and item counts |
| GameCube | The Legend of Zelda: Four Swords Adventures | 1 | Cleared levels and stored fairies in each file |
| GameCube | The Legend of Zelda: Majora's Mask (GameCube) | 2 | Core progress, equipment, quantities, items, masks, bottles, songs, and owl statues in one file |
| GameCube | The Legend of Zelda: Ocarina of Time (GameCube) | 6 | Death count and 0–99 rupees in one file |
| GameCube | The Legend of Zelda: Ocarina of Time Master Quest (GameCube) | 3 | Death count and 0–99 rupees in one file |
| GameCube | The Legend of Zelda: The Wind Waker | 1 | Death count in each used slot |
| GameCube | The Legend of Zelda: Twilight Princess (GameCube) | 1 | Death count and slingshot seeds in each used slot |
| GameCube | TimeSplitters 2 (GameCube) | 1 | The profile's game, kill, loss, and destruction counters |
| GameCube | Wave Race: Blue Storm | 1 | Championship progress, career points, rumble, and volumes in each slot |
| PlayStation 2 | .hack//Infection | 2 | Progression, parody mode, the Twilight Bracelet, and each party member's experience and money in the used slots |
| PlayStation 2 | .hack//Mutation | 2 | As for .hack//Infection |
| PlayStation 2 | .hack//Outbreak | 2 | As for .hack//Infection |
| PlayStation 2 | .hack//Quarantine | 1 | As for .hack//Infection |
| PlayStation 2 | 007: Agent Under Fire | 1 | Current mission, rewards, high scores, and medals in eight slots, and the shared options |
| PlayStation 2 | Dead or Alive 2 | 1 | Playtime, points, games played, and character and menu unlocks |
| PlayStation 2 | Devil May Cry | 11 | Orbs, clear count, style counters, difficulty, and character in one slot file; character and Easy Automatic unlocks in the system file |
| PlayStation 2 | Dragon Ball Z: Budokai Tenkaichi 2 | 1 | Zeni and character unlocks |
| PlayStation 2 | Dragon Quest: Journey of the Cursed King | 1 | Gold, casino tokens, mini medals given, and battle statistics |
| PlayStation 2 | Final Fantasy X | 1 | Gil and Blitzball wins |
| PlayStation 2 | Grandia II | 1 | Gold, special coins, magic coins, and character stats |
| PlayStation 2 | Jak and Daxter: The Precursor Legacy | 1 | Precursor orbs, power cells, and scout flies in each used file |
| PlayStation 2 | Jak II | 1 | Precursor orbs, skull gems, dark eco, and ammunition in each used file |
| PlayStation 2 | Kingdom Hearts | 1 | Munny and difficulty |
| PlayStation 2 | Kingdom Hearts II | 1 | Munny, difficulty, and bonus level |
| PlayStation 2 | Persona 3 | 2 | Yen, social stats, and levels, experience, HP, and SP |
| PlayStation 2 | Persona 3 FES | 2 | Yen, social stats, and levels, experience, HP, and SP |
| PlayStation 2 | Persona 4 | 1 | Yen, social stats, and levels, experience, HP, and SP |
| PlayStation 2 | Ratchet & Clank | 1 | Bolts and ammunition in each used slot |
| PlayStation 2 | Ratchet & Clank: Going Commando | 1 | Bolts, raritanium, and ammunition in each used slot |
| PlayStation 2 | Ratchet & Clank: Up Your Arsenal | 1 | Bolts and weapon experience in each used slot |
| PlayStation 2 | Shin Megami Tensei: Lucifer's Call | 1 | Macca, difficulty, playtime, Amala Network unlock, and memory options |
| PlayStation 2 | SoulCalibur II | 4 | Gold and clear count |
| PlayStation 2 | The Bouncer | 1 | Playtime, bouncer points, and stage, character, and costume unlocks in each used slot |
| PlayStation 2 | TimeSplitters 2 | 1 | Each profile's game, kill, loss, and destruction counters |
| Dreamcast | Marvel vs. Capcom 2: New Age of Heroes | 1 | Level, experience, points, stage, and playtime |
| Dreamcast | Sonic Adventure | 1 | Lives and Action Stage records in each used slot |
| Wii | Dragon Ball Z: Budokai Tenkaichi 2 (Wii) | 2 | Zeni |
| Wii | Muramasa: The Demon Blade | 1 | Playtime and save date in each used slot |
| Wii | Super Mario Galaxy | 1 | Star Bits, deaths, and Luma counts for six galaxies in each used slot |
| Wii | Super Mario Galaxy 2 | 1 | Star Bits, coins, deaths, and Hungry Luma count in each used slot, and stashed Star Bits |
| Wii | Super Smash Bros. Brawl | 2 | Coins and Target Smash!! level in `autosv0.bin`; Subspace Emissary high scores in `advsv0.bin` |
| Wii | The Legend of Zelda: Twilight Princess (Wii) | 1 | Death count in each used slot |
| PSP | Dissidia 012 Duodecim Final Fantasy | 2 | Playtime, Gil, PP, KP, and rate-up item quantities |
| PSP | Half-Minute Hero | 1 | Gold, playtime, and Hero 30 clear count and playtime |
| Nintendo 3DS | Animal Crossing: New Leaf | 2 | Each player's wallet, savings, loan, and island medals; Welcome amiibo adds MEOW coupons |
| Nintendo 3DS | Dragon Quest VII: Fragments of the Forgotten Past | 1 | Gold, banked gold, casino coins, mini medals, and each character's level, experience, HP, and MP |
| Nintendo 3DS | Final Fantasy Explorers | 1 | Gil and CP |
| Nintendo 3DS | Kid Icarus: Uprising | 1 | Held hearts, and hearts offered to Palutena and Viridi |
| Nintendo 3DS | Kirby's Blowout Blast | 1 | amiibo statues, and each played stage's best score and medal |
| Nintendo 3DS | Mario Kart 7 | 1 | Coins, StreetPass tags, online wins and losses, and VR points |
| Nintendo 3DS | Pokémon Omega Ruby and Alpha Sapphire | 1 | Money, Battle Points, and Poké Miles |
| Nintendo 3DS | Pokémon X and Y | 1 | Money, Battle Points, and Poké Miles |
| Nintendo 3DS | Rhythm Heaven Megamix | 1 | Coins, Flow Balls, and food items |
| Nintendo 3DS | The Legend of Zelda: A Link Between Worlds | 1 | Rupees, health, monster parts, and Lost Maiamai found |
| Nintendo 3DS | Theatrhythm Final Fantasy Curtain Call | 1 | Rhythmia and playtime in each used profile |
| PC (Steam) | Rogue Legacy (manor file) | 1 | Manor upgrade levels, and NPC and class unlocks |

Shared code: `checked_file.rs` serves the Wii, PSP, Dreamcast, 3DS, and PC modules, and `soulcalibur_ii_cipher.rs` and `timesplitters_2_counters.rs` serve both platforms of those two games.

The GameCube profiles recognize a `.gci` by its game and maker code. The Wii, PSP, and Dreamcast profiles recognize a file by its signature and checksums. Brawl, Twilight Princess (Wii), and Budokai Tenkaichi 2 (Wii) have no signature. Rogue Legacy and Theatrhythm Curtain Call have neither, so they need a game selection. On a PS2 card, `.psu`, or `.psv` the editor offers each catalog game that has a complete save; a game with several slot directories lists one candidate per directory, as `GAME_ID@DIRECTORY`.

A PS2 `.psv` keeps its stored signature. The editor cannot recompute it, so an edit warns that the file needs re-signing. A schema that verifies a checksum reports its integrity as valid; one with no game checksum warns `checksums_absent`.

Not supported:

- variable-length or serialized PC saves (Bloodstained, Octopath Traveler, and similar)
- Final Fantasy VII Remake and Rebirth (over 8 MiB)
- the Rogue Legacy player file
- the Sonic Adventure 2: Battle Chao file
