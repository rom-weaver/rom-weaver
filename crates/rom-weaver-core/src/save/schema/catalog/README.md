# Save schema sources

The `builtin_*` modules define the full game profiles. The catalog includes layouts adapted from [Game Tools Collection](https://github.com/RyudoSynbios/game-tools-collection/tree/fd8ca0beba05723fcfdb5af83c453ba9bea1221a), revision `fd8ca0beba05723fcfdb5af83c453ba9bea1221a`.

Game Tools Collection is copyright 2024 RyudoSynbios and uses the [MIT License](LICENSE-GAME-TOOLS-COLLECTION). The build includes this attribution in the CLI and browser notices.

F-Zero, Game & Watch Gallery 3, and Kirby's Adventure use revision `75ce8f848b628f202c50daa75d95dda58eb1f3a5` of the same source. Their module comments link the layouts and write rules.

ActRaiser, the two Capcom GBA EEPROM games, Chrono Trigger, Donkey Kong Land, the newer F-Zero games, Final Fantasy VI, Lylat Wars, Mario Kart 64, Mission: Impossible, Mystic Quest Legend, Pokémon Trading Card Game, Super Punch-Out!!, Wario Land 3, and the two Zelda Oracle games use revision [`8fb075e7c130da9e72c3c46ec8efa447a252ad88`](https://github.com/RyudoSynbios/game-tools-collection/tree/8fb075e7c130da9e72c3c46ec8efa447a252ad88). Diddy Kong Racing uses editor offsets from that revision and checksum rules from [DavidSM64/Diddy-Kong-Racing](https://github.com/DavidSM64/Diddy-Kong-Racing/blob/1339ad6304118207b342fe8669c500efb91969df/src/save_data.c). The Chrono Trigger slot checksum follows the game's own routine in [dscotton/ct_disassembly](https://github.com/dscotton/ct_disassembly/blob/eeae27acdb6565e96d1d796a3d60792c250c0aa1/bank_FF.asm#L1301-L1322), which chains the carry of each add into the next and drops the last one. Their module comments link the exact source directories.

ActRaiser, Chrono Trigger, Donkey Kong Country, Donkey Kong Country 2: Diddy's Kong Quest, Final Fantasy VI, Mystic Quest Legend, and Super Punch-Out!! also use revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd) for their added fields and write rules; Chrono Trigger keeps its original slot checksum rule (the later upstream checksum change is not applied). The two Donkey Kong Country modules' original counter layouts come from revision `fd8ca0beba05723fcfdb5af83c453ba9bea1221a`. Their module comments link both directories.

Sonic 3, Shining Force, and Soleil also use Game Tools Collection revision [`8fb075e7c130da9e72c3c46ec8efa447a252ad88`](https://github.com/RyudoSynbios/game-tools-collection/tree/8fb075e7c130da9e72c3c46ec8efa447a252ad88). Sonic 3 checksum and block rules follow [jcfields/sonic3-save-editor](https://gitlab.com/jcfields/sonic3-save-editor/-/blob/8b740b670ff8e46f7c35ff8fac98169efccfe3b9/save%20format.md).

The Game Tools Collection profiles named above require explicit selection. Many modules described below are recognized without one. [Games by platform](../../../../../../docs/reference/save-editor.md#games-by-platform) marks each game. Seven profiles can create a fresh save:

- Super Mario World: the original definition and File 1
- A Link to the Past: the original definition and File 1
- Super Mario 64 Mario A
- Mario Kart 64
- GoldenEye 007 File 1

Every other profile needs a game-made template. Their definitions expose only the fields whose write and integrity rules are implemented. Omitted game data is not editable.

The Castlevania GBA, 1080° Snowboarding, Wario Land II, Yoshi's Story, and Link's Awakening modules also use revision `75ce8f848b628f202c50daa75d95dda58eb1f3a5`. Their module comments and the [source catalog](../../../../../../data/save-schemas/README.md) identify the layouts and write rules.

The Game Boy and Game Boy Color deepenings (Donkey Kong Land, Game & Watch Gallery 3, Pokémon Trading Card Game, the two Zelda Oracle games, Wario Land II, and Wario Land 3) and the F-Zero: Maximum Velocity deepening add editable fields from revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Their upstream templates are unchanged since the earlier revisions, so the new fields reuse the layouts those revisions describe; each module comment links both revisions. The Oracle of Seasons module also corrects the health, heart piece, and rupee offsets, which previously used the Oracle of Ages positions.

The additional handheld, Nintendo 64, PlayStation, and PC Engine definitions use Game Tools Collection revision [`6f5d8064050eec83eb4f2a910743c121a70655c9`](https://github.com/RyudoSynbios/game-tools-collection/tree/6f5d8064050eec83eb4f2a910743c121a70655c9). Their module comments pin the field layouts and write rules. The [source catalog](../../../../../../data/save-schemas/README.md#additional-save-editors) lists accepted variants and exact editing scope, including supplementary Ocarina of Time and Final Fantasy VIII integrity sources.

CTR: Crash Team Racing, Gran Turismo, Tomb Raider II Starring Lara Croft, and Tony Hawk's Skateboarding use Game Tools Collection revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Their module comments link the exact `saveEditor` directories, which define the field layouts, checksum ranges, and linked writes. Gran Turismo's five-block file chain follows the [PlayStation memory card directory format](https://psx-spx.consoledev.net/controllersandmemorycards/#memory-card-data-format).

The Mystical Ninja 2 Starring Goemon module uses Game Tools Collection revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Its module comment links the exact `saveEditor` directory for the Japanese SRAM layout, linked unlock writes, and CRC rule. The Japanese cartridge-SRAM layout is one profile set; the USA and Europe Controller Pak profiles are described below.

The Mystical Ninja Starring Goemon module uses Game Tools Collection revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/mystical-ninja-starring-goemon/saveEditor). Its module comment links the exact `saveEditor` directory. It covers the note layout, location writes, fortune-doll totals, character flags, and CRC rule.

The Diddy Kong Racing, F-Zero X, Lylat Wars, Mario Kart 64, Mario Party, Mario Party 2, and Mission: Impossible modules also expose the later fields of their templates at Game Tools Collection revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Those templates are identical at that revision and at the revisions named above, so the earlier layout and checksum links remain valid. Each module comment links the exact directory.

The Fire Emblem: The Blazing Blade, Azure Dreams, and Castlevania: Portrait of Ruin modules use Game Tools Collection revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Their module comments link the exact source directories. The Portrait of Ruin editor in `castlevania_ds.rs` computes the FIPS 180-4 SHA-1 of each covered range and keeps whichever digest variant the save already stores. Upstream's routine hashes only the whole 32-bit words of a range whose length is not a multiple of 4 (the 0xce9-byte slot range), which equals the plain hash of the range with its trailing bytes zeroed. Validation accepts either form, and an edit rewrites the form the template stored (plain when both match).

GoldenEye 007, Banjo-Tooie, Donkey Kong 64, and Pokémon Snap use Game Tools Collection revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). The GoldenEye and Banjo-Tooie modules share `rare_eeprom.rs`, as does Banjo-Kazooie (which folds the two words together); its checksum follows [bryc/rare-n64-chksm](https://github.com/bryc/rare-n64-chksm) as ported at that revision. Their module comments link the exact `saveEditor` directories, and the [source catalog](../../../../../../data/save-schemas/README.md#additional-save-editors) lists their editing scope.

The PlayStation role-playing definitions for Final Fantasy IX, Final Fantasy Tactics, Kagero: Deception II, Resident Evil, and Silent Hill use Game Tools Collection revision [`15d71340c3f1717745139c2e0774510cd37dfbdd`](https://github.com/RyudoSynbios/game-tools-collection/tree/15d71340c3f1717745139c2e0774510cd37dfbdd). Their module comments link the exact source directory for each game. The Final Fantasy IX checksum is CRC-16/MCRF4XX from the [CRC catalogue](https://reveng.sourceforge.io/crc-catalogue/16.htm#crc.cat.crc-16-mcrf4xx).

Chrono Cross uses Game Tools Collection revision [`40a7dbc6b3b34c05e06141f5312acacc8efbf434`](https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/chrono-cross/saveEditor). That revision defines its packed payload, preview copies, and checksum.

Tony Hawk's Pro Skater 2 uses the layout and linked writes of [thps2-save-editor](https://github.com/ShuaLyons/thps2-save-editor/tree/1a08592fa4ed202aa0b7729ca51cd7128945e6db). That project is copyright 2026 shualyons and uses the [MIT License](LICENSE-THPS2-SAVE-EDITOR). Its module comment links the independent sources that confirm them.

Yu-Gi-Oh! Forbidden Memories follows the save format described by the [memories-decomp](https://github.com/krystalgamer/memories-decomp/tree/364cba0e6cfb6718970b605383ddc8b9c2ddf26a) sources. No code is copied from that project.

Ogre Battle 64 uses the save layout and item names of [LordlyCaliber](https://github.com/rempred/LordlyCaliber/tree/c3a5055763ba54bf2858d54bcc9a1bc397f6aca7). That project is copyright 2026 rempred and uses the [MIT License](LICENSE-LORDLY-CALIBER).

EarthBound uses item names from [Oh-Mother-Earthbound-Save-File-Editor](https://github.com/clickysteve/Oh-Mother-Earthbound-Save-File-Editor/tree/6087a2fb4a5cc16df1892b257ab947ba55fc3c1e). That project is copyright 2026 Steve Blythe and uses the [MIT License](LICENSE-OH-MOTHER-EARTHBOUND). The save format was checked against the [ebsrc](https://github.com/Herringway/ebsrc/tree/9cecf0f0cc3c603873fef561abecf9801ddca419) disassembly. No code is copied from it.

Secret of Evermore follows the save format documented by [soesrame](https://github.com/jdratlif/soesrame/tree/00a1c444a2674aaf643b6d054dec086added44f9) and [RAMsettaStone.SoE](https://github.com/CleanCodeX/RAMsettaStone.SoE/tree/98284d03617d7143c6945d9315db2e3abf6982da). No code is copied from either project.

Stranded Kids, Gex 64, Phantasy Star, and Golden Axe Warrior share revision [`40a7dbc6b3b34c05e06141f5312acacc8efbf434`](https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates) of the same source. None has a fresh generation.

The Phantasy Star format was checked against two disassemblies, [psrp](https://github.com/maxim-zhao/psrp/tree/27ff4fc0a6d3f65d841c2d28e961b8866ffb1700/disassembly) and [ps1disasm](https://github.com/sung3r/ps1disasm/tree/8efc4110adcf1a81c70d40522016393ba6f6b5ae). Golden Axe Warrior was checked against [goldenaxe](https://github.com/spamkenny02-commits/goldenaxe/tree/d8cbef3c9e8ac634e2d2f36e2c6cd5652c4ba5ef). No code is copied from these projects.

The Legend of Zelda follows facts from [lozsrame](https://github.com/jdratlif/lozsrame/tree/24b5d0f1b25f1f06cdcf0d1d90cde3e6e76b42f6) and [zelda1-disassembly](https://github.com/aldonunez/zelda1-disassembly/tree/50a1c869a8d8e2eb8b5b60acea325f44b4341762). No code is copied.

Dragon Warrior follows facts from [dwsrame](https://github.com/jdratlif/dwsrame/tree/8cac8c24e33bc6ff400acd6991b60d7748d2e128) and [dragon-warrior-disassembly](https://github.com/nmikstas/dragon-warrior-disassembly/tree/ebe6a13da77a3593c67300f54d95ed49c23effc2). No code is copied.

Final Fantasy Tactics Advance follows facts from [ffta-editor](https://github.com/fanha99/ffta-editor/tree/b6b48da0289ac0dab7c2c5f2b48c625aac26fd29) and [ffta-tool](https://github.com/izaac/ffta-tool/tree/1f44973391616cebcab3b1cebef6f4121671265e). No code is copied.

Tactics Ogre: The Knight of Lodis follows facts from [totkol](https://github.com/jiangzhengwenjz/totkol/tree/49567c614e581e83030234da5274dd964e267349), [tactics-kol-editor](https://github.com/drkninja64/tactics-kol-editor/tree/a36a3c340f160e352bfb80cb7785ac249c0e1045), and [Soren Kanzaki's character hacking guide](https://web.archive.org/web/20251120120158id_/https://gamefaqs.gamespot.com/gba/468482-tactics-ogre-the-knight-of-lodis/faqs/17186). No code is copied.

Fire Emblem: The Sacred Stones follows facts from [fireemblem8u](https://github.com/FireEmblemUniverse/fireemblem8u/tree/9b69898c1e27fa9e17283372aeb46b6bd160ee17). Its class limits were checked against the [published table](https://serenesforest.net/the-sacred-stones/classes/maximum-stats/). No code is copied.

Metroid Fusion follows facts from [mf](https://github.com/metroidret/mf/tree/0a550c45e963108982a7a277fed301ed3d9b94ba), and Metroid: Zero Mission from [mzm](https://github.com/metroidret/mzm/tree/900e72e58684add737110a9244e75a71128e6d42). No code is copied.

Kirby & The Amazing Mirror follows facts from [katam](https://github.com/jiangzhengwenjz/katam/tree/f88eeeec5425c9d356f4374737670aefa4ac9559). No code is copied.

Mega Man Battle Network 1 to 3 follow facts from [MMBNSaveEditor](https://github.com/vgperson/MMBNSaveEditor/tree/3611239b68a4d9bf7f34ec10655df981bb7ab299). No code is copied.

Pokémon Mystery Dungeon: Red Rescue Team follows facts from [pmd-red](https://github.com/pret/pmd-red/tree/b75098a56b72cf6f9cfb5f544269ab2557170501). No code is copied.

Zelda II: The Adventure of Link follows the game code as disassembled in [z2disassembly](https://github.com/FiendsOfTheElements/z2disassembly/tree/c4c3a4c7d4156b41f54f726dc40644d45812ad29). Its slot offsets agree with [z2se](https://github.com/jdratlif/z2se/tree/0c070aacf521ff674934a0448e093f63ad186664). No code is copied.

Ultima: Quest of the Avatar follows facts from [hack4u](https://github.com/jdratlif/hack4u/tree/bdc243643d6568e456c27b5dbc822fe4b46d4cba). No code is copied.

Phantasy Star II follows facts from [SEGA_ps2_disasm](https://github.com/jon13doe/SEGA_ps2_disasm/tree/9a83e6afd4e0592a310392fde9c0d43724c7485a), and Phantasy Star IV from [ps4disasm](https://github.com/squidfeatures/ps4disasm/tree/8a658314850904c6888969f90177779845133a7e). No code is copied.

Dragon Warrior III follows facts from [DragonWarrior3](https://github.com/zeromus/DragonWarrior3/tree/b35d5fd). No code is copied.

Dragon Warrior IV follows facts from [DW4_Disassembly](https://github.com/JEschete/DW4_Disassembly/tree/bbcf840) and the [Data Crystal RAM map](https://datacrystal.tcrf.net/wiki/Dragon_Warrior_IV/RAM_map). No code is copied.

Final Fantasy III (Famicom) follows facts from [ff3](https://github.com/everything8215/ff3/tree/1acef8117120ff891003de249b1a74bc8d94d674). No code is copied.

Final Fantasy II (Famicom) follows facts from [ff2](https://github.com/everything8215/ff2/tree/8d26190877e02151c57fd9124a7831377ab0d57b) and [SaveForge](https://github.com/Noxxionmurph/SaveForge/tree/4b04cbff5cc2019023c7a4a60942d227f71dec0c). No code is copied.

EarthBound Beginnings follows facts from [mother](https://github.com/Nathan-R-Og/mother/tree/e62bf5c433d13baf28e196e30fd951256c373dd3) and the [Data Crystal RAM map](https://datacrystal.tcrf.net/wiki/EarthBound_Beginnings/RAM_map). No code is copied.

Crystalis follows facts from [crystalisdisassembly](https://github.com/crystalisdisassembly/crystalisdisassembly/tree/b049e8be6238b6b790dd0ffdae41dd1d6048b9b2) and [crystalis-randomizer](https://github.com/crystalis-randomizer/crystalis-randomizer/tree/497731dfe666fd51f6e6335d8dcd67385c0b696b). No code is copied.

Landstalker follows facts from [landstalker_disasm](https://github.com/lordmir/landstalker_disasm/tree/2193834022afcdf646c4c4083c4b33aa20ced31a) and [LSUSDISASM](https://github.com/LandstalkerCentral/LSUSDISASM/tree/09099fe72a1de8012518d0891bcf3893dc196b88). No code is copied.

Shining in the Darkness follows facts from [SITDDISASM](https://github.com/ShiningForceCentral/SITDDISASM/tree/d790e3c8ac2d9c723266140ea9c6cdabf4a602df) and [ShiningEditor](https://github.com/Fuindin/ShiningEditor/tree/57a87b9ce25e2adabd5783d01cf5a5558642bd45). No code is copied.

Sword of Vermilion follows facts from [sword-of-vermilion-disassembly](https://github.com/RAMPKORV/sword-of-vermilion-disassembly/tree/95cb975454ba5be5358dafbb926d8c89f5bacb00). No code is copied.

Shining Force CD follows facts from [ShiningEditor](https://github.com/Fuindin/ShiningEditor/tree/57a87b9ce25e2adabd5783d01cf5a5558642bd45). The Sega CD block encoding is ported from [buram](https://github.com/superctr/buram/tree/98c27a650be9c8f8e35271f44f5d127ba450edb6) under its [MIT license](LICENSE-BURAM).

Shining Force II follows facts from [SF2DISASM](https://github.com/ShiningForceCentral/SF2DISASM/tree/921163e4912b1d5c1239a46f51c4df848d393a1b). No code is copied.

Super Mario 64 DS follows facts from [sm64ds-decomp](https://github.com/tangosdev/sm64ds-decomp/tree/3d7a941a1a6ac1c88f5b706ec2a058fdc69b65f0). New Super Mario Bros. follows facts from [NSMB-Code-Reference](https://github.com/MammaMiaTeam/NSMB-Code-Reference/tree/f0d558928cc0ba879c0f7f822251788773e89254), [New-Super-Mario-Bros-Save-Editor](https://github.com/newluigidev/New-Super-Mario-Bros-Save-Editor/tree/3d7360e), and [nsmbds](https://github.com/tylzars/nsmbds/tree/64a58d0c1b11c236cf0486a13df0820d34dfa0da). No code is copied.

Sonic the Hedgehog CD follows the [save format notes](https://github.com/jcfieldsdev/sonic-cd-save-editor/blob/e43b4ac93d0b3975acf645f259424314e002c067/CD%20save%20format.md) of sonic-cd-save-editor. The backup RAM directory follows facts from [save-file-converter](https://github.com/euan-forrester/save-file-converter/tree/cbb550b59068227c7b53bb055e3c1e2d5b0531d2). No code is copied.

Pikmin follows facts from [pikmin](https://github.com/projectPiki/pikmin/tree/9a2163626a269ae7c699fc195cf91a5ca791044d) and Pikmin 2 from [pikmin2](https://github.com/projectPiki/pikmin2/tree/33278d4d1bae66b2acad12e02b9dfb9e84350285). Mario Kart: Double Dash!! follows its [decompilation](https://github.com/doldecomp/mkdd/tree/0c3baef1ba96867f4ebbcdde02f7a43624224a85). No code is copied.

Mario Party 4 follows facts from [marioparty4](https://github.com/mariopartyrd/marioparty4/tree/5b01c79b4910525e3fc5aa312eddd6d014e7f337), and Mario Party 5 from [marioparty5](https://github.com/mariopartyrd/marioparty5/tree/721f6ce7d0faf2f70f75e744665b060d184442dd). No code is copied.

Tales of Symphonia follows facts from [SymphoniaSaveEdit](https://github.com/Meth962/SymphoniaSaveEdit/tree/476214d31bdc610ebf77ea443e0c6cb1eb40aeb0), and Animal Crossing from [ac-decomp](https://github.com/ACreTeam/ac-decomp/tree/986dce2514c2d4a2ba5fefb75360fa3e4f3a04c0). No code is copied.

Mario Party 6 follows facts from [marioparty6](https://github.com/mariopartyrd/marioparty6/tree/a56adea71eb0d6f5b16ee7cef80a9111adec9636), and Super Monkey Ball from [smb-decomp](https://github.com/camthesaxman/smb-decomp/tree/5cd6ffccf3f8508231c7cd9cce5b722be4465a2b). No code is copied.

Pokémon Colosseum, Pokémon XD, and Pokémon Box follow facts from [PKHeX](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98). No code is copied.

Sonic Adventure and Sonic Adventure DX follow [Robert Hart's format notes](https://rnhart.net/articles/sa-savefile.htm), [mcrecover](https://github.com/GerbilSoft/mcrecover/tree/6d87d5fc626d62dfa80bf4f5319a7c581348db32), and [SASave](https://github.com/sonicretro/sa_tools/tree/38d0c72d205d189d7978da57d7fbb005b4b363a3). No code is copied.

Star Fox Adventures follows facts from [SFA-Decomp](https://github.com/zcanann/SFA-Decomp/tree/0c78175e0e339e2acf0ee2c9631c93c745075c6a), and Wave Race: Blue Storm from [wrbs-decomp](https://github.com/stuffed9/wrbs-decomp/tree/ea9b3586b5e47b93be7570286ebd75f8e097d625). No code is copied.

The Legend of Zelda: Four Swords Adventures follows facts from [fsa](https://github.com/sh1ftmaker/fsa/tree/149e2d9990acaa898074eb3afae0f925060b040e). Phantasy Star Online follows facts from [newserv](https://github.com/fuzziqersoftware/newserv/tree/4443ae975a291571f0cb8c5a99912eeaa2381d42). No code is copied.

The Pokémon Mystery Dungeon: Explorers games follow facts from [SkyEditor](https://github.com/evandixon/SkyEditor.SaveEditor/tree/b351a59), [universal-save-editor](https://github.com/Lucasifium/universal-save-editor/tree/eb1c3d35b489c04e5fcd05b004aba149c754f937), [pmdsky-debug](https://github.com/UsernameFodder/pmdsky-debug/tree/f26d4835ffb3db4a27298b1fbbf260737b5ab239), and [pmd-sky](https://github.com/pret/pmd-sky/tree/0952645cc9ef21b19945f9c1fd36499704dabd81). Blue Rescue Team follows pmd-red for its layout. SkyEditor gives its USA and Europe differences and character codes. No code is copied.

Dragon Quest IX follows facts from the [DQIX editor](https://github.com/DQIX/editor/tree/890f35e) and [dq9-rust](https://github.com/FabLrc/dq9-rust/tree/c0feeb2). No code is copied.

Etrian Odyssey and Etrian Odyssey II follow facts from the [Etrian Odyssey save converter](https://github.com/Herdemus/etrian-odyssey-ds-to-hd/releases/tag/V1.5). No code is copied.

Mario & Luigi: Bowser's Inside Story follows facts from [Cheatoglobin](https://github.com/MnL-Modding/Cheatoglobin/tree/daa427311f50995b6cc2cff5fa96cf867157fb9a). No code is copied.

WWE SmackDown vs. Raw 2010 follows facts from [svr2010-nds-save-editor](https://github.com/lynchreborn/svr2010-nds-save-editor/tree/7579b2a7dfe1bf57ce3dd79799b13474917c00b7). No code is copied.

Tomodachi Collection follows facts from [tomocolle](https://github.com/manta89640/tomocolle/tree/fdf19a6). No code is copied.

Final Fantasy Tactics A2 follows facts from [ffta2-tool](https://github.com/izaac/ffta2-tool/tree/defcc7d2f873bf83e9635f2370059b13a32ff4b9). No code is copied.

Dragon Quest IV and V (Nintendo DS) follow facts from [DQIV-DECOMP](https://github.com/GoldieLeGenie/DQIV-DECOMP/tree/ab3676c), [DQV-DECOMP](https://github.com/GoldieLeGenie/DQV-DECOMP/tree/16e6a94), and [dq4-immigrant-editor](https://github.com/IvanFerrel/dq4-immigrant-editor/tree/b097c49). No code is copied.

Dragon Quest Monsters: Joker follows facts from [dqmjse](https://github.com/axx1611/dqmjse/tree/0ee8f84e9f43740e644bfa9315b6a76315a3d981), [dqmj1_save_editor](https://github.com/ExcaliburZero/dqmj1_save_editor/tree/013b80f), and [dqmj1_rom_editor](https://github.com/ExcaliburZero/dqmj1_rom_editor/tree/f5b4710). No code is copied.

Dragon Quest Monsters: Joker 2 Professional follows facts from [DQMJ2Pro_Translation](https://github.com/saneezore07/DQMJ2Pro_Translation/tree/65b5bc99d9bdb12d8b399795abc108a01fa6cf55), [dqmj2p-save-editor](https://github.com/ovcr-Darktooth/dqmj2p-save-editor/tree/1f6f27d), and [dqmj2_save_files](https://github.com/ExcaliburZero/dqmj2_save_files/tree/61c0a2a7003065dd869ec77526cb118d1f181f7e). No code is copied.

The Legend of Zelda: Spirit Tracks follows facts from [st](https://github.com/zeldaret/st/tree/1ef177200ad1bcedba7c09ec745eb6da05e113c0). No code is copied.

Animal Crossing: Wild World follows facts from [acww-decomp](https://github.com/banatic/acww-decomp/tree/8d1504cbf76b1397771aef792abbc79409c4c641), [leaflet-wild-world](https://github.com/oddnebula/leaflet-wild-world/tree/f36f9e6a3030d86f24ed49c1cc7c93a9c1be6ea3), [ACSE](https://github.com/Cuyler36/ACSE/tree/23563b168f4afd705aa3b48da807978644c715df), and [WildEdit](https://github.com/Universal-Team/WildEdit/tree/b584943b2bd23ede9ab306dc4e3565ecc8d24167). No code is copied.

Mario Kart DS follows facts from [mkds-re](https://github.com/XorTroll/mkds-re/tree/4124540cfc0526f4febed62fe3227518f0f64f47) and [MKDS-Save-Editor](https://github.com/SuuperW/MKDS-Save-Editor/tree/fb5ee28c75e3c133ee8b836447d610dd901955f2). No code is copied.

For Nintendo DS, Final Fantasy III follows facts from [Thundaga](https://github.com/ff3saveedit/Thundaga/tree/f1c105734a8d0708b3eb2778c7959d150ce482d5). Final Fantasy IV follows [Final-Fantasy-4-DS-Save-Editor](https://github.com/KFenole/Final-Fantasy-4-DS-Save-Editor/tree/06bf0e0a02c0aef4619bb534409e2ea25e1fd51d). Chrono Trigger follows [ChronoTrigger](https://github.com/turtle-insect/ChronoTrigger/tree/c8330043ff458b2722a545db6d705729c5d86aaa). No code is copied.

Mega Man Battle Network 4 to 6 follow facts from [tango](https://github.com/tangobattle/tango/tree/b387dc3ec9e8b3d9d4f01d423afda70a78607dbe), [MMBNSaveEditor](https://github.com/vgperson/MMBNSaveEditor/tree/3611239b68a4d9bf7f34ec10655df981bb7ab299), and [exe6edit-mod](https://github.com/Prof9/exe6edit-mod/tree/5b39c4938aece3392712cf482f82e4b0367ba3e7). No code is copied.

Pokémon Pinball and Pokémon Pinball: Ruby & Sapphire follow facts from [pokepinball](https://github.com/pret/pokepinball/tree/9b67d9afaba83e02d5d238c29868db4142b3037d) and [pokepinballrs](https://github.com/pret/pokepinballrs/tree/eefd21836d6ca8fa74edd40c45b318f6e06d24af). No code is copied.

Final Fantasy IV and V follow facts from [ff4](https://github.com/everything8215/ff4/tree/a360e2ea7ddc0dc5223bea1db74ebd1a9967280b) and [ff5](https://github.com/everything8215/ff5/tree/997c87d1d8fdff2c142d91050fe400b6cb293905). No code is copied.

Seiken Densetsu 3 follows facts from [snessum](https://github.com/mikearnos/snessum/tree/5c2d71fcfc989b407f79c01eccdbae6034436824) and [sd3save_editor](https://github.com/rrooij/sd3save_editor/tree/aa100500a325bc1db4d82c27b0cd2c388545a889). No code is copied.

Lufia & The Fortress of Doom follows facts from [SNES-SRM-Checksum-Fix](https://github.com/mogue/SNES-SRM-Checksum-Fix/tree/202ac478c6bd04de176f4973da0a3df47e31bcff) and [Super Famicom Development Wiki](https://wiki.superfamicom.org/lufia-and-the-fortress-of-doom). No code is copied.

Yoshi's Island follows facts from [yoshisisland-disassembly](https://github.com/brunovalads/yoshisisland-disassembly/tree/fb79f7994fb19146de35c02fb98fee8af5877372). No code is copied.

Metroid II follows facts from [M2RoS](https://github.com/alex-west/M2RoS/tree/031aea34cb1a6c6aae0f27b55dd2a6fe7c36b810). No code is copied.

Dragon Warrior Monsters follows facts from [DWM_RE](https://github.com/jbperr/DWM_RE/tree/d39d073d3127ed4c06bc5bd3989ef9f8adb44d58). No code is copied.

Perfect Dark follows facts from [perfect_dark](https://github.com/n64decomp/perfect_dark/tree/169ed48bdcbfb3b568b028bd5bebb27680073514). No code is copied.

Kirby 64 follows facts from [kirby64](https://github.com/farisawan-2000/kirby64/tree/2844ceae4b9e61c56176851038bdb90fd26513e7), [kirby64_decomp](https://github.com/JR3DFUL/kirby64_decomp/tree/ea8acdc001187851a574135358843292117b7fe1), and [k64cs-project](https://github.com/shygoo/k64cs-project/tree/f81346f08d84e17021bc7871f408666891a18807). No code is copied.

Knuckles' Chaotix follows the game code as disassembled in [chaotix](https://github.com/sonicretro/chaotix/tree/46300f42849ba83f440d4d7e06e70e5c88bb0674). Act and time-of-day names also follow [chaotix-save-editor](https://github.com/jcfieldsdev/chaotix-save-editor/tree/08326f7f3bf7d3e9e571f9448831d24d60353700). No code is copied from either project.

Final Fantasy Crystal Chronicles uses the save layout and artifact names of [ffcc-gci](https://github.com/ailequal/ffcc-gci/tree/c729209f03de86bec95cf11b01bb2a830347b491). That project is copyright 2026 Elia Pari and uses the [MIT License](LICENSE-FFCC-GCI).

Blast Corps uses revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/blast-corps/saveEditor) of the same source. It accepts 512-byte EEPROM saves and has no fresh generation.

Crash Bandicoot and Tales of Phantasia use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates) of the same source. Crash Bandicoot has three icon-frame variants per block and region. Tales of Phantasia is the Japan release and edits a subset of fields. Neither has fresh generation.

Tekken 2 and Tekken 3 use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates) of the same source. Their 0x200-byte payload is stored with a chained byte cipher, which `ps1_tekken_obfuscated.rs` decodes and re-encodes through the runtime byte codec. The payload checksum is the negated byte sum of the decoded bytes after the first.

Shining Force III (scenarios 1 to 3) and Shining the Holy Ark use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates) of the same source. `saturn_backup_ram.rs` ports the backup RAM file reader from that revision's `src/lib/utils/common/saturn/backupRam.ts`. It accepts only internal backup RAM: 32 KiB, or 64 KiB with data on odd bytes. It does not guess internal versus external RAM from the zero-block count. It writes only the file's data bytes. Scenario 3 exposes gold and playtime only.

Castlevania (Nintendo 64, Europe and USA) and The Legend of Zelda: Majora's Mask (Europe and USA, core fields) use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates) of the same source. Castlevania Japan is not ported because its layout and linked-write offsets disagree upstream. Majora's Mask falls back to the main area when the owl-save checksum is invalid. Upstream selects the owl area by signature alone.

Holy Magic Century, Rayman 2, and Micro Machines 64 Turbo use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates) of the same source and read their saves from Controller Pak notes. The shared Controller Pak slot mechanism joins one note per slot. Holy Magic Century omits the spirit and chest flags because they exceed the 4096-field limit. The note sizes for Rayman 2 and Micro Machines 64 Turbo are inferred from the upstream layout.

The Mystical Ninja 2 USA and Europe and Blast Corps Controller Pak profiles use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates) of the same source. The Mystical Ninja 2 note sizes are inferred from the slot layout. Blast Corps exposes the general and level fields and rewrites the level flag words on medal edits; the per-level pak times are not ported.

The GameCube, PlayStation 2, Dreamcast, Wii, PSP, Nintendo 3DS, and PC modules use revision [`ea24938c403e5e6b54a14d701b791f654080faa5`](https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5). Each module comment links its `saveEditor` directory, and the [source catalog](../../../../../../data/save-schemas/README.md#gamecube-playstation-2-and-other-platform-profiles) lists the modules, profile counts, and accepted storage. These profiles require explicit selection or container recognition and a game-made template.

Fire Emblem: Path of Radiance and the GameCube versions of Ocarina of Time and Majora's Mask use revision [`40a7dbc6b3b34c05e06141f5312acacc8efbf434`](https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434) of the same source. The other GameCube games credited above use their own sources.

Crash Bandicoot 2 follows facts from [PSDX](https://github.com/giuse94/PSDX/blob/bc99b5ba6921d5ee466fff0291519e2b6f8b4a31/PSDX/PsxSaveData.cs) and [tonyhax](https://github.com/socram8888/tonyhax/blob/6c9d18ccbdfd3ffc3dc5f0eb373a50600199e208/entrypoints/fix-crash-checksum.sh). No code is copied.

Jak and Daxter and Jak II follow facts from [jak-project](https://github.com/open-goal/jak-project/tree/042158f89b86d971186c1dce94d6b03ef32ee180). No code is copied.

Ratchet & Clank, Going Commando, and Up Your Arsenal follow facts from [slimseditor](https://github.com/RatchetModding/slimseditor/tree/e4cd47d2bb65566dca66799669f2672fd7a5f395). No code is copied.

Persona 3 and Persona 3 FES follow facts from [Game Tools Collection](https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/shin-megami-tensei-persona-3/saveEditor) and [Izanagi](https://github.com/Raikaru/Izanagi/blob/049379852c3a907620a32a30885af4ca30ef40dc/src/platform/memcard/save_image.c). No code is copied.

Persona 4 follows facts from [Izanagi](https://github.com/Raikaru/Izanagi/tree/049379852c3a907620a32a30885af4ca30ef40dc). No code is copied.

Breath of Fire III follows facts from [bof3-save-editor](https://github.com/glitch-in-the-herring/bof3-save-editor/tree/7c93fd3ef7328eae119594aaf1ed20e81a177e85/src/utils). No code is copied.

Breath of Fire IV follows facts from [bof4-save-editor](https://github.com/glitch-in-the-herring/bof4-save-editor/tree/94b37a85af64c3a7a28d265afbc3efefcd5e4343). No code is copied.

Mario Kart 7, Final Fantasy Explorers, and Rhythm Heaven Megamix follow facts from [savegame-editors](https://github.com/marcrobledo/savegame-editors/tree/2afd6b7). No code is copied.

The Legend of Zelda: A Link Between Worlds follows facts from [TLOZ-A-Link-Between-Worlds-Save-Editor](https://github.com/Brionjv/TLOZ-A-Link-Between-Worlds-Save-Editor/blob/6b9dcc9/TLOZ-A-Link-Between-Worlds-Save-Editor/Form1.vb). No code is copied.

Dragon Quest VII (3DS) follows facts from [DQ7](https://github.com/turtle-insect/DQ7/tree/f42b058/DQ7). No code is copied.

Animal Crossing: New Leaf follows facts from [acnl-editor](https://github.com/marcrobledo/acnl-editor/tree/4db2946/js) and [ACSE](https://github.com/Cuyler36/ACSE/tree/23563b1/ACSE.Core). No code is copied.

Kid Icarus: Uprising follows facts from [savegame-editors](https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/kid-icarus-uprising/kid-icarus-uprising.js), [Kid-Icarus-Uprising-Save-Editor](https://github.com/GolyBidoof/Kid-Icarus-Uprising-Save-Editor/blob/e055e44e94/Form1.cs), and [KIUEdit](https://github.com/SchuyBlu/KIUEdit/blob/362eaa531b/src/file.c). No code is copied.

Kirby's Blowout Blast follows facts from [KirbysBlowoutBlastSaveEditor](https://github.com/Xzonn/KirbysBlowoutBlastSaveEditor/blob/195bb6f6a3/KBB_Save_Editor.cs), [Kirby-Blowout-Blast-Save-Editor](https://github.com/newluigidev/Kirby-Blowout-Blast-Save-Editor/blob/90e8fdc563/Form1.cs), and [savegame-editors](https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/kirbys-blowout-blast/kirbys-blowout-blast.js). No code is copied.

Pokémon X, Y, Omega Ruby, and Alpha Sapphire follow facts from [PKHeX](https://github.com/kwsch/PKHeX/tree/3937423/PKHeX.Core/Saves). No code is copied.
